import json
import re
import urllib.request
import urllib.error
from datetime import datetime, timedelta
from sqlalchemy.orm import Session
from .. import models
from ..config import settings as app_settings


def normalize_phone(phone: str) -> str:
    digits = re.sub(r"\D", "", phone or "")
    if len(digits) == 10:
        return f"91{digits}"
    return digits


def get_or_create_settings(db: Session) -> models.WhatsAppSettings:
    settings = db.query(models.WhatsAppSettings).first()
    if not settings:
        settings = models.WhatsAppSettings()
        db.add(settings)
        db.commit()
        db.refresh(settings)
    return settings


def get_or_create_evolution_config(db: Session) -> models.EvolutionConfig:
    cfg = db.query(models.EvolutionConfig).first()
    if not cfg:
        cfg = models.EvolutionConfig()
        db.add(cfg)
        db.commit()
        db.refresh(cfg)
    return cfg


def _render_template(template: str, **kwargs) -> str:
    result = template
    for k, v in kwargs.items():
        result = result.replace(f"{{{k}}}", str(v))
    return result


def send_whatsapp_message(
    db: Session,
    phone: str,
    message: str,
    message_type: str,
    recipient_name: str | None = None,
    reference: str | None = None,
) -> models.WhatsAppLog:
    settings = get_or_create_settings(db)
    normalized = normalize_phone(phone)

    status = "simulated"
    error_message = None

    env_bridge_ready = bool((app_settings.whatsapp_bridge_url or "").strip())
    env_evo_ready = bool(
        (app_settings.evolution_api_url or "").strip()
        and (app_settings.evolution_api_key or "").strip()
        and (app_settings.evolution_instance_name or "").strip()
    )
    active_provider = "whatsapp_bridge" if env_bridge_ready else ("evolution_api" if env_evo_ready else settings.provider)

    if not normalized:
        status = "failed"
        error_message = "Invalid or empty phone number"
    elif active_provider == "whatsapp_bridge":
        base = (app_settings.whatsapp_bridge_url or "").strip().rstrip("/")
        ep = (app_settings.whatsapp_bridge_endpoint or "/send").strip()
        if not ep.startswith("/"):
            ep = "/" + ep
        secret = (app_settings.whatsapp_bridge_secret or "").strip()
        session_id = (app_settings.whatsapp_bridge_session_id or "default").strip()

        # Auto-detect an already-connected session on the bridge if default isn't linked
        try:
            h_req = urllib.request.Request(f"{base}/health", method="GET")
            with urllib.request.urlopen(h_req, timeout=8) as h_resp:
                h_data = json.loads(h_resp.read().decode("utf-8"))
                sessions_list = h_data.get("sessions") or []
                match_sid = next((s for s in sessions_list if s.get("sessionId") == session_id and s.get("connected")), None)
                if not match_sid:
                    any_conn = next((s for s in sessions_list if s.get("connected") and s.get("sessionId")), None)
                    if any_conn:
                        session_id = any_conn["sessionId"]
        except Exception:
            pass

        payload = json.dumps({
            "sessionId": session_id,
            "phone": normalized,
            "number": normalized,
            "to": normalized,
            "message": message,
            "text": message,
        }).encode("utf-8")
        headers = {
            "Content-Type": "application/json",
            "X-Session-Id": session_id,
        }
        if secret:
            headers["X-Api-Key"] = secret
            headers["Authorization"] = f"Bearer {secret}"

        candidates = []
        for path in (ep, "/send", "/api/sendText"):
            if path not in candidates:
                candidates.append(path)

        for path in candidates:
            url = f"{base}{path}"
            req = urllib.request.Request(url, data=payload, headers=headers, method="POST")
            try:
                with urllib.request.urlopen(req, timeout=25) as resp:
                    if 200 <= resp.status < 300:
                        status = "sent"
                        error_message = None
                        break
                    else:
                        status = "failed"
                        error_message = f"HTTP {resp.status}"
                        break
            except urllib.error.HTTPError as e:
                status = "failed"
                try:
                    body_err = e.read().decode("utf-8")[:500]
                except Exception:
                    body_err = str(e)
                error_message = body_err
                if e.code == 404:
                    continue
                break
            except Exception as e:
                status = "failed"
                error_message = str(e)[:500]
                break
    elif active_provider == "evolution_api":
        evo = get_or_create_evolution_config(db)
        api_url = (app_settings.evolution_api_url or evo.api_url or "").strip()
        api_key = (app_settings.evolution_api_key or evo.api_key or "").strip()
        instance_name = (app_settings.evolution_instance_name or evo.instance_name or "").strip()
        if not api_url or not api_key or not instance_name:
            status = "failed"
            error_message = "Evolution API URL, API Key, or Instance Name is not configured in .env"
        else:
            url = f"{api_url.rstrip('/')}/message/sendText/{instance_name}"
            payload = json.dumps({
                "number": normalized,
                "text": message,
            }).encode("utf-8")
            req = urllib.request.Request(
                url,
                data=payload,
                headers={
                    "apikey": api_key,
                    "Content-Type": "application/json",
                },
                method="POST",
            )
            try:
                with urllib.request.urlopen(req, timeout=12) as resp:
                    if 200 <= resp.status < 300:
                        status = "sent"
                    else:
                        status = "failed"
                        error_message = f"HTTP {resp.status}"
            except urllib.error.HTTPError as e:
                status = "failed"
                try:
                    error_message = e.read().decode("utf-8")[:500]
                except Exception:
                    error_message = str(e)
            except Exception as e:
                status = "failed"
                error_message = str(e)[:500]
    elif settings.provider == "meta_cloud":
        if not settings.api_token or not settings.phone_number_id:
            status = "failed"
            error_message = "Meta Cloud API token or Phone Number ID is not configured"
        else:
            url = f"https://graph.facebook.com/v20.0/{settings.phone_number_id}/messages"
            payload = json.dumps({
                "messaging_product": "whatsapp",
                "to": normalized,
                "type": "text",
                "text": {"body": message},
            }).encode("utf-8")
            req = urllib.request.Request(
                url,
                data=payload,
                headers={
                    "Authorization": f"Bearer {settings.api_token}",
                    "Content-Type": "application/json",
                },
                method="POST",
            )
            try:
                with urllib.request.urlopen(req, timeout=10) as resp:
                    if 200 <= resp.status < 300:
                        status = "sent"
                    else:
                        status = "failed"
                        error_message = f"HTTP {resp.status}"
            except urllib.error.HTTPError as e:
                status = "failed"
                try:
                    error_message = e.read().decode("utf-8")[:500]
                except Exception:
                    error_message = str(e)
            except Exception as e:
                status = "failed"
                error_message = str(e)[:500]
    else:
        status = "simulated"

    log = models.WhatsAppLog(
        recipient_phone=normalized or (phone or ""),
        recipient_name=recipient_name,
        message_type=message_type,
        message_body=message,
        status=status,
        provider=settings.provider,
        error_message=error_message,
        reference=reference,
    )
    db.add(log)
    db.commit()
    db.refresh(log)
    return log


def send_purchase_greeting(db: Session, sale: models.Sale) -> models.WhatsAppLog | None:
    if not sale.customer_phone:
        return None
    settings = get_or_create_settings(db)
    if not settings.enable_purchase_greeting:
        return None

    item_lines = []
    for it in (sale.items or []):
        pname = it.product_name or "Item"
        item_lines.append(f"• {pname} x {it.qty:g} = ₹{float(it.line_total or 0):.2f}")
    items_list = "\n".join(item_lines)

    body = _render_template(
        settings.greeting_template,
        store_name=settings.store_name,
        customer_name=sale.customer_name or "Valued Customer",
        bill_no=sale.bill_no,
        total=f"{sale.total:.2f}",
        items_count=len(sale.items),
        items_list=items_list,
    )
    if items_list and "{items_list}" not in (settings.greeting_template or ""):
        body = f"{body}\n\n*Items Purchased:*\n{items_list}"
    return send_whatsapp_message(
        db=db,
        phone=sale.customer_phone,
        message=body,
        message_type="purchase_greeting",
        recipient_name=sale.customer_name or "Customer",
        reference=sale.bill_no,
    )


def check_and_alert_low_stock(db: Session, products: list[models.Product], force: bool = False) -> list[models.WhatsAppLog]:
    settings = get_or_create_settings(db)
    if not settings.enable_low_stock_alert and not force:
        return []
    owner_phone = (app_settings.whatsapp_owner_phone or settings.owner_phone or "").strip()
    if not owner_phone:
        store = db.query(models.StoreSettings).first()
        if store and store.phone:
            owner_phone = store.phone.strip()
    if not owner_phone:
        return []

    logs: list[models.WhatsAppLog] = []
    cutoff = datetime.utcnow() - timedelta(hours=6)

    for product in products:
        if not product or not product.active:
            continue
        qty = float(product.stock_qty or 0)
        reorder = float(product.reorder_level or 0)
        threshold = max(reorder, 4.0)
        if qty > threshold:
            continue

        is_out = qty <= 0
        msg_type = "out_of_stock_alert" if is_out else "low_stock_alert"
        ref = f"product:{product.id}:qty:{qty:g}"
        if not force and not is_out:
            recent = (
                db.query(models.WhatsAppLog)
                .filter(
                    models.WhatsAppLog.message_type == "low_stock_alert",
                    models.WhatsAppLog.reference == ref,
                    models.WhatsAppLog.created_at >= cutoff,
                )
                .first()
            )
            if recent:
                continue

        if is_out:
            body = (
                f"🚨 OUT OF STOCK ALERT - {settings.store_name}\n"
                f"Product: {product.name}\n"
                f"Remaining Stock: 0 {product.unit or 'pcs'}\n"
                f"This item is completely sold out. Please restock immediately!"
            )
        else:
            body = _render_template(
                settings.low_stock_template,
                store_name=settings.store_name,
                product_name=product.name,
                stock_qty=qty,
                unit=product.unit or "pcs",
                reorder_level=reorder,
            )
        log = send_whatsapp_message(
            db=db,
            phone=owner_phone,
            message=body,
            message_type=msg_type,
            recipient_name="Store Owner",
            reference=ref,
        )
        logs.append(log)

    return logs
