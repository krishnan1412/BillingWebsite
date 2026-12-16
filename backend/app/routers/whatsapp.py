from datetime import datetime, timedelta
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session
from sqlalchemy import func
from ..db import get_db
from .. import models, schemas
from ..auth import get_current_user
from ..services.whatsapp import (
    get_or_create_settings,
    get_or_create_evolution_config,
    send_whatsapp_message,
    check_and_alert_low_stock,
)

router = APIRouter(prefix="/api/whatsapp", tags=["whatsapp"])


@router.get("/settings", response_model=schemas.WhatsAppSettingsOut)
def get_settings(db: Session = Depends(get_db), _=Depends(get_current_user)):
    return get_or_create_settings(db)


@router.put("/settings", response_model=schemas.WhatsAppSettingsOut)
def update_settings(payload: schemas.WhatsAppSettingsIn, db: Session = Depends(get_db), _=Depends(get_current_user)):
    settings = get_or_create_settings(db)
    for k, v in payload.model_dump().items():
        setattr(settings, k, v)
    db.commit()
    db.refresh(settings)
    return settings


@router.get("/evolution", response_model=schemas.EvolutionConfigOut)
def get_evolution(db: Session = Depends(get_db), _=Depends(get_current_user)):
    return get_or_create_evolution_config(db)


@router.put("/evolution", response_model=schemas.EvolutionConfigOut)
def update_evolution(payload: schemas.EvolutionConfigIn, db: Session = Depends(get_db), _=Depends(get_current_user)):
    cfg = get_or_create_evolution_config(db)
    for k, v in payload.model_dump().items():
        setattr(cfg, k, v)
    db.commit()
    db.refresh(cfg)
    return cfg


@router.post("/eod-summary")
def send_eod_summary(db: Session = Depends(get_db), _=Depends(get_current_user)):
    settings = get_or_create_settings(db)
    if not settings.owner_phone:
        raise HTTPException(status_code=400, detail="Please configure the Owner WhatsApp Number in Settings first.")

    now = datetime.utcnow()
    start_today = datetime(now.year, now.month, now.day)
    sales = db.query(models.Sale).filter(models.Sale.created_at >= start_today, models.Sale.status != "cancelled").all()

    total_sales = sum(s.total or 0 for s in sales)
    by_mode = {"cash": 0.0, "upi": 0.0, "card": 0.0, "credit": 0.0}
    for s in sales:
        m = (s.payment_mode or "cash").lower()
        if m == "split" or ((s.cash_amount or 0) + (s.upi_amount or 0) + (s.card_amount or 0) + (s.credit_amount or 0)) > 0:
            by_mode["cash"] += float(s.cash_amount or 0)
            by_mode["upi"] += float(s.upi_amount or 0)
            by_mode["card"] += float(s.card_amount or 0)
            by_mode["credit"] += float(s.credit_amount or 0)
        else:
            by_mode[m] = by_mode.get(m, 0.0) + (s.total or 0)

    low_count = db.query(func.count(models.Product.id)).filter(
        models.Product.active == True, models.Product.stock_qty <= models.Product.reorder_level
    ).scalar() or 0
    expiring_cutoff = now + timedelta(days=15)
    expiring_count = db.query(func.count(models.ExpiryBatch.id)).filter(
        models.ExpiryBatch.expiry_date <= expiring_cutoff
    ).scalar() or 0

    body = (
        f"📊 DAILY EOD SUMMARY - {settings.store_name}\n"
        f"Date: {now.strftime('%d %b %Y')}\n"
        f"Total Bills: {len(sales)} | Total Sales: ₹{total_sales:.2f}\n"
        f"• Cash: ₹{by_mode['cash']:.2f}\n"
        f"• UPI: ₹{by_mode['upi']:.2f}\n"
        f"• Card: ₹{by_mode['card']:.2f}\n"
        f"• Credit (Kadan): ₹{by_mode['credit']:.2f}\n"
        f"Low Stock Items: {low_count} | Expiring Soon (15d): {expiring_count}"
    )
    log = send_whatsapp_message(
        db=db,
        phone=settings.owner_phone,
        message=body,
        message_type="eod_summary",
        recipient_name="Store Owner",
        reference=f"eod:{now.strftime('%Y%m%d')}",
    )
    return {"status": log.status, "message": f"Daily EOD Summary sent to owner ({log.status})."}


@router.post("/kadan-reminder/{customer_id}")
def send_kadan_reminder(customer_id: int, db: Session = Depends(get_db), _=Depends(get_current_user)):
    customer = db.query(models.Customer).get(customer_id)
    if not customer:
        raise HTTPException(status_code=404, detail="Customer not found")
    bal = (
        db.query(func.coalesce(func.sum(models.CreditTransaction.amount), 0.0))
        .filter(models.CreditTransaction.customer_id == customer_id)
        .scalar()
        or 0.0
    )
    if bal <= 0.01:
        raise HTTPException(status_code=400, detail="This customer has no pending credit balance.")
    settings = get_or_create_settings(db)
    body = (
        f"🙏 Vanakkam {customer.name},\n"
        f"Gentle reminder from {settings.store_name}: your pending credit (Kadan) balance is ₹{bal:.2f}.\n"
        f"Kindly settle at your convenience. Thank you for your continued support!"
    )
    log = send_whatsapp_message(
        db=db,
        phone=customer.phone,
        message=body,
        message_type="kadan_reminder",
        recipient_name=customer.name,
        reference=f"kadan:{customer.id}",
    )
    return {"status": log.status, "message": f"Kadan reminder sent to {customer.name} ({log.status})."}


@router.post("/expiry-alert")
def send_expiry_alert(db: Session = Depends(get_db), _=Depends(get_current_user)):
    settings = get_or_create_settings(db)
    if not settings.owner_phone:
        raise HTTPException(status_code=400, detail="Please configure the Owner WhatsApp Number in Settings first.")

    now = datetime.utcnow()
    cutoff = now + timedelta(days=15)
    batches = (
        db.query(models.ExpiryBatch)
        .filter(models.ExpiryBatch.expiry_date <= cutoff)
        .order_by(models.ExpiryBatch.expiry_date.asc())
        .all()
    )
    if not batches:
        return {"sent": 0, "message": "No items expiring within 15 days."}

    lines = [f"⏰ EXPIRY ALERT - {settings.store_name}"]
    for b in batches[:10]:
        days = (b.expiry_date - now).days
        pname = b.product.name if b.product else f"Product #{b.product_id}"
        status_txt = "EXPIRED" if days < 0 else f"{days}d left"
        lines.append(f"• {pname} (Qty: {b.qty}) - {b.expiry_date.strftime('%d %b %Y')} [{status_txt}]")
    body = "\n".join(lines)

    log = send_whatsapp_message(
        db=db,
        phone=settings.owner_phone,
        message=body,
        message_type="expiry_alert",
        recipient_name="Store Owner",
        reference=f"expiry:{now.strftime('%Y%m%d')}",
    )
    return {"sent": 1, "status": log.status, "message": f"Expiry alert sent to owner ({len(batches)} batch(es))."}


@router.post("/test", response_model=schemas.WhatsAppLogOut)
def send_test(payload: schemas.WhatsAppTestIn, db: Session = Depends(get_db), _=Depends(get_current_user)):
    return send_whatsapp_message(
        db=db,
        phone=payload.phone,
        message=payload.message,
        message_type="test",
        recipient_name="Test Recipient",
        reference="manual-test",
    )


@router.post("/low-stock-alert")
def trigger_low_stock_alerts(db: Session = Depends(get_db), _=Depends(get_current_user)):
    settings = get_or_create_settings(db)
    if not settings.owner_phone:
        raise HTTPException(status_code=400, detail="Please configure the Owner WhatsApp Number in Settings first.")
    low_products = (
        db.query(models.Product)
        .filter(models.Product.active == True, models.Product.stock_qty <= models.Product.reorder_level)
        .order_by(models.Product.stock_qty.asc())
        .all()
    )
    if not low_products:
        return {"sent": 0, "message": "All products are well stocked."}
    logs = check_and_alert_low_stock(db, low_products, force=True)
    return {"sent": len(logs), "message": f"Sent {len(logs)} low-stock alert(s) to owner."}


@router.get("/logs", response_model=list[schemas.WhatsAppLogOut])
def list_logs(message_type: str | None = None, limit: int = 100, db: Session = Depends(get_db), _=Depends(get_current_user)):
    q = db.query(models.WhatsAppLog)
    if message_type:
        q = q.filter(models.WhatsAppLog.message_type == message_type)
    return q.order_by(models.WhatsAppLog.created_at.desc()).limit(limit).all()


@router.get("/campaigns", response_model=list[schemas.OfferCampaignOut])
def list_campaigns(db: Session = Depends(get_db), _=Depends(get_current_user)):
    return db.query(models.OfferCampaign).order_by(models.OfferCampaign.created_at.desc()).limit(50).all()


@router.post("/campaigns", response_model=schemas.OfferCampaignOut)
def create_and_send_campaign(payload: schemas.OfferCampaignIn, db: Session = Depends(get_db), user=Depends(get_current_user)):
    q = db.query(models.Customer)
    if payload.target_audience == "opt_in":
        q = q.filter(models.Customer.whatsapp_opt_in == True)
    elif payload.target_audience == "vip":
        q = q.filter(models.Customer.whatsapp_opt_in == True, models.Customer.total_spent >= 2000)

    customers = q.all()
    campaign = models.OfferCampaign(
        title=payload.title,
        message=payload.message,
        target_audience=payload.target_audience,
        created_by=user.id,
    )
    db.add(campaign)
    db.commit()
    db.refresh(campaign)

    sent_count = 0
    failed_count = 0
    for c in customers:
        personalized = payload.message.replace("{customer_name}", c.name or "Customer")
        log = send_whatsapp_message(
            db=db,
            phone=c.phone,
            message=personalized,
            message_type="special_offer",
            recipient_name=c.name,
            reference=f"campaign:{campaign.id}",
        )
        if log.status in ("sent", "simulated"):
            sent_count += 1
        else:
            failed_count += 1

    campaign.sent_count = sent_count
    campaign.failed_count = failed_count
    db.commit()
    db.refresh(campaign)
    return campaign


def _call_bridge(method: str, path: str, body: dict | None = None):
    import json
    import urllib.request
    import urllib.error
    from ..config import settings as app_settings

    base = (app_settings.whatsapp_bridge_url or "").strip().rstrip("/")
    if not base:
        raise HTTPException(status_code=400, detail="WHATSAPP_BRIDGE_URL is not configured in backend/.env")
    secret = (app_settings.whatsapp_bridge_secret or "").strip()
    session_id = (app_settings.whatsapp_bridge_session_id or "default").strip()
    headers = {"Content-Type": "application/json", "X-Session-Id": session_id}
    if secret:
        headers["X-Api-Key"] = secret
        headers["Authorization"] = f"Bearer {secret}"
    url = f"{base}{path}"
    data = json.dumps({**(body or {}), "sessionId": session_id}).encode("utf-8") if method == "POST" else None
    req = urllib.request.Request(url, data=data, headers=headers, method=method)
    try:
        with urllib.request.urlopen(req, timeout=25) as resp:
            return json.loads(resp.read().decode("utf-8"))
    except urllib.error.HTTPError as e:
        try:
            detail = e.read().decode("utf-8")[:400]
        except Exception:
            detail = str(e)
        raise HTTPException(status_code=e.code, detail=detail)
    except Exception as e:
        raise HTTPException(status_code=502, detail=f"Bridge unreachable: {e}")


@router.get("/bridge/status")
def bridge_status(_=Depends(get_current_user)):
    from ..config import settings as app_settings
    sid = (app_settings.whatsapp_bridge_session_id or "default").strip()
    data = _call_bridge("GET", f"/status?sessionId={sid}")
    if not data.get("connected"):
        try:
            health = _call_bridge("GET", "/health")
            for s in health.get("sessions") or []:
                if s.get("connected") and s.get("sessionId"):
                    return _call_bridge("GET", f"/status?sessionId={s['sessionId']}")
        except Exception:
            pass
    return data


@router.post("/bridge/connect")
def bridge_connect(force_fresh: bool = False, _=Depends(get_current_user)):
    return _call_bridge("POST", "/connect", {"forceFresh": force_fresh})


@router.post("/bridge/disconnect")
def bridge_disconnect(_=Depends(get_current_user)):
    return _call_bridge("POST", "/disconnect", {})


@router.get("/bot-rules")
def list_bot_rules(db: Session = Depends(get_db), _=Depends(get_current_user)):
    rows = db.query(models.BotAutoReply).order_by(models.BotAutoReply.id.desc()).all()
    return [{"id": r.id, "keywords": r.keywords, "reply_text": r.reply_text, "active": r.active} for r in rows]


@router.post("/bot-rules")
def create_bot_rule(payload: dict, db: Session = Depends(get_db), _=Depends(get_current_user)):
    kw = str(payload.get("keywords") or "").strip()
    rep = str(payload.get("reply_text") or "").strip()
    if not kw or not rep:
        raise HTTPException(status_code=400, detail="Keywords and reply text are required")
    obj = models.BotAutoReply(keywords=kw, reply_text=rep, active=True)
    db.add(obj)
    db.commit()
    db.refresh(obj)
    return {"id": obj.id, "keywords": obj.keywords, "reply_text": obj.reply_text, "active": obj.active}


@router.delete("/bot-rules/{rule_id}")
def delete_bot_rule(rule_id: int, db: Session = Depends(get_db), _=Depends(get_current_user)):
    obj = db.query(models.BotAutoReply).get(rule_id)
    if not obj:
        raise HTTPException(status_code=404, detail="Rule not found")
    db.delete(obj)
    db.commit()
    return {"ok": True}


_BOT_LANG: dict[str, str] = {}
_BOT_RECENT: dict[str, datetime] = {}


@router.post("/incoming")
def incoming_whatsapp_bot(payload: dict, db: Session = Depends(get_db)):
    """Interactive Bilingual (English / Tamil) WhatsApp Auto-Reply Bot."""
    from datetime import timedelta
    from ..config import settings as app_settings

    raw_phone = str(payload.get("phone") or payload.get("from") or payload.get("sender") or "").split("@")[0]
    text = str(payload.get("message") or payload.get("text") or payload.get("body") or "").strip()
    if not raw_phone or not text:
        return {"ok": False, "replied": False}

    lower = text.lower()
    if not payload.get("dry_run"):
        dedup_key = f"{raw_phone}:{lower}"
        now_utc = datetime.utcnow()
        last_ts = _BOT_RECENT.get(dedup_key)
        if last_ts and (now_utc - last_ts).total_seconds() < 15:
            return {"ok": True, "replied": True, "duplicate_skipped": True}
        _BOT_RECENT[dedup_key] = now_utc
    store = db.query(models.StoreSettings).first()
    if store and store.bot_enabled is False:
        return {"ok": True, "replied": False}
    sname_en = store.store_name if store else "VK Malligai Kadai"
    sname_ta = (store.store_name_tamil if store and store.store_name_tamil else sname_en)
    site = ((store.site_url if store and store.site_url else None) or app_settings.site_url or "http://localhost:8000").rstrip("/")
    owner_ph = (store.phone if store and store.phone else app_settings.whatsapp_owner_phone or "").strip()
    addr = (store.address if store and store.address else "").strip()
    open_hr = store.shop_open_hour if (store and store.shop_open_hour is not None) else app_settings.shop_open_hour
    close_hr = store.shop_close_hour if (store and store.shop_close_hour is not None) else app_settings.shop_close_hour

    # IST current hour (UTC + 5:30)
    ist_now = datetime.utcnow() + timedelta(hours=5, minutes=30)
    is_open = open_hr <= ist_now.hour < close_hr
    close12 = close_hr - 12 if close_hr > 12 else close_hr
    open_en = f"🟢 OPEN NOW ({open_hr}:00 AM – {close12}:00 PM)" if is_open else f"🔴 CLOSED NOW (Opens at {open_hr}:00 AM)"
    open_ta = f"🟢 இப்போது திறந்துள்ளது ({open_hr}:00 AM – {close12}:00 PM)" if is_open else f"🔴 இப்போது மூடப்பட்டுள்ளது (காலை {open_hr}:00 மணிக்கு திறக்கும்)"

    lang = _BOT_LANG.get(raw_phone, "en")
    reply = ""

    # 0) Check custom Q&A rules added in WhatsApp Automation first
    custom_rules = db.query(models.BotAutoReply).filter(models.BotAutoReply.active == True).all()
    for rule in custom_rules:
        kws = [k.strip().lower() for k in (rule.keywords or "").split(",") if k.strip()]
        if any(k in lower for k in kws):
            reply = (rule.reply_text or "").replace("{store_name}", sname_en).replace("{site_url}", site)
            break

    # 1) Greeting -> Ask English or Tamil
    if reply:
        pass
    elif any(w in lower for w in ("hi", "hello", "hey", "vanakkam", "வணக்கம்", "menu", "start")):
        custom_welcome = (store.bot_welcome_text or "").strip() if store else ""
        if custom_welcome:
            reply = custom_welcome.replace("{store_name}", sname_en).replace("{site_url}", site)
        else:
            reply = (
                f"🙏 *Welcome to {sname_en}!* / வணக்கம்!\n"
                f"How can we help you today?\n\n"
                f"Please choose your language / மொழியைத் தேர்ந்தெடுக்கவும்:\n"
                f"*1* — English\n"
                f"*2* — தமிழ் (Tamil)"
            )
    # 2) Language Selection -> Show Main Menu
    elif lower in ("1", "english", "en"):
        _BOT_LANG[raw_phone] = "en"
        reply = (
            f"Welcome to *{sname_en}*! How can we help you?\n"
            f"Shop Status: {open_en}\n\n"
            f"Please reply with:\n"
            f"*A* — 🛒 Online Shopping (Browse & Order)\n"
            f"*B* — 🛵 Track My Delivery\n"
            f"*C* — 🏪 Shop Open / Timings & Address\n"
            f"*D* — 📞 Contact Shop Owner"
        )
    elif lower in ("2", "tamil", "ta", "தமிழ்"):
        _BOT_LANG[raw_phone] = "ta"
        reply = (
            f"வணக்கம்! *{sname_ta}* உங்களுக்கு எவ்வாறு உதவலாம்?\n"
            f"கடை நிலை: {open_ta}\n\n"
            f"கீழ்கண்ட எழுத்தை அனுப்பவும்:\n"
            f"*A* — 🛒 ஆன்லைன் ஷாப்பிங் (பொருட்கள் & ஆர்டர்)\n"
            f"*B* — 🛵 டெலிவரி டிராக்கிங் (Track Order)\n"
            f"*C* — 🏪 கடை திறந்த நேரம் & முகவரி\n"
            f"*D* — 📞 கடை உரிமையாளரை தொடர்பு கொள்ள"
        )
    # 3) Option A: Online Shopping
    elif lower in ("a", "order", "buy", "purchase", "shop") or any(w in lower for w in ("online", "shopping", "order", "purchase", "buy", "catalog", "price")):
        if lang == "ta":
            reply = (
                f"🛒 *{sname_ta} ஆன்லைன் ஷாப்பிங்:*\n{site}\n\n"
                f"அனைத்து பொருட்கள் மற்றும் விலைகளை பார்த்து உடனே ஆர்டர் செய்யலாம்!"
            )
        else:
            reply = (
                f"🛒 *Online Shopping — {sname_en}:*\n{site}\n\n"
                f"Browse all products with photos & live prices, add to cart, and order for fast home delivery!"
            )
    # 4) Option B: Track Delivery
    elif lower in ("b", "track") or any(w in lower for w in ("track", "delivery", "status", "where")):
        digits = "".join(c for c in raw_phone if c.isdigit())[-10:]
        latest = (
            db.query(models.DeliveryOrder)
            .filter(models.DeliveryOrder.customer_phone.like(f"%{digits}"))
            .order_by(models.DeliveryOrder.created_at.desc())
            .first()
            if digits
            else None
        )
        if latest:
            st = latest.status.replace("_", " ").upper()
            amt = float(latest.total_amount or 0) + float(latest.delivery_fee or 0)
            if lang == "ta":
                reply = (
                    f"🛵 *உங்கள் ஆர்டர் ({latest.tracking_code}):*\n"
                    f"நிலை: *{st}*\nதொகை: ₹{amt:.2f}\n"
                    f"டிராக்கிங் லிங்க்: {site}/track/{latest.tracking_code}"
                )
            else:
                reply = (
                    f"🛵 *Your Latest Order ({latest.tracking_code}):*\n"
                    f"Status: *{st}*\nTotal: ₹{amt:.2f}\n"
                    f"Live Tracking Link: {site}/track/{latest.tracking_code}"
                )
        else:
            reply = (
                f"🛵 *டெலிவரி டிராக்கிங்:*\n{site}/track\nஉங்கள் Tracking Code-ஐ உள்ளிட்டு நிலையை பார்க்கலாம்."
                if lang == "ta"
                else f"🛵 *Track Your Delivery:*\n{site}/track\nEnter your Tracking Code (e.g. DEL-...) to check live status."
            )
    # 5) Option C: Shop Open / Timings / Address
    elif lower in ("c", "open", "time") or any(w in lower for w in ("open", "close", "timing", "time", "address", "location")):
        if lang == "ta":
            reply = (
                f"🏪 *{sname_ta}*\nநிலை: {open_ta}"
                + (f"\n📍 முகவரி: {addr}" if addr else "")
                + (f"\n📞 போன்: {owner_ph}" if owner_ph else "")
                + f"\n\n🛒 ஆன்லைன் ஆர்டர்: {site}"
            )
        else:
            reply = (
                f"🏪 *{sname_en}*\nStatus: {open_en}"
                + (f"\n📍 Address: {addr}" if addr else "")
                + (f"\n📞 Phone: {owner_ph}" if owner_ph else "")
                + f"\n\n🛒 Order Online anytime: {site}"
            )
    # 6) Option D: Contact Owner
    elif lower in ("d", "contact", "call", "owner", "help"):
        if lang == "ta":
            reply = f"📞 *{sname_ta} தொடர்பு:*\nஎங்களை அழைக்க: {owner_ph or 'கடையில் தொடர்பு கொள்ளவும்'}\nநாங்கள் விரைவில் உங்களுக்கு பதிலளிப்போம்!"
        else:
            reply = f"📞 *Contact {sname_en}:*\nCall / WhatsApp us at: {owner_ph or 'Our store counter'}\nWe will reply to you shortly!"
    else:
        return {"ok": True, "replied": False}

    if payload.get("dry_run"):
        return {"ok": True, "replied": True, "reply": reply}

    if payload.get("bridge_direct"):
        log = models.WhatsAppLog(
            recipient_phone=raw_phone,
            recipient_name="Customer",
            message_type="auto_reply",
            message_body=reply,
            status="sent",
            provider="whatsapp_bridge",
            reference=f"bot:{lower[:20]}",
        )
        db.add(log)
        db.commit()
        return {"ok": True, "replied": True, "reply": reply}

    log = send_whatsapp_message(
        db=db,
        phone=raw_phone,
        message=reply,
        message_type="auto_reply",
        recipient_name="Customer",
        reference=f"bot:{lower[:20]}",
    )
    return {"ok": True, "replied": True, "status": log.status, "reply": reply}
