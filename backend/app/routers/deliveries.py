from datetime import datetime
from typing import Optional
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from sqlalchemy.orm import Session
from ..db import get_db
from .. import models
from ..auth import get_current_user
from ..config import settings as app_settings
from ..services.whatsapp import send_whatsapp_message, check_and_alert_low_stock

router = APIRouter(prefix="/api/deliveries", tags=["deliveries"])

VALID_STATUSES = {"placed", "accepted", "packed", "out_for_delivery", "delivered", "cancelled"}


def _send_tracking_whatsapp(db: Session, obj: models.DeliveryOrder, notify_owner: bool = False):
    try:
        store = db.query(models.StoreSettings).first()
        sname = store.store_name if store else "VK Malligai Kadai"
        site = ((store.site_url if store and store.site_url else None) or app_settings.site_url or "http://localhost:8000").rstrip("/")
        track_url = f"{site}/track/{obj.tracking_code}"
        grand = float(obj.total_amount or 0) + float(obj.delivery_fee or 0)

        if obj.customer_phone:
            msg = (
                f"🎉 Thank you for ordering from *{sname}*, {obj.customer_name}!\n"
                f"Order ID: *{obj.tracking_code}*\n"
                f"Items: {obj.items_summary}\n"
                f"Total: ₹{grand:.2f} ({obj.payment_status.upper()})\n\n"
                f"🛵 *Track your live delivery here:*\n{track_url}"
            )
            send_whatsapp_message(
                db=db,
                phone=obj.customer_phone,
                message=msg,
                message_type="delivery_tracking",
                recipient_name=obj.customer_name,
                reference=obj.tracking_code,
            )

        if notify_owner:
            owner_phone = (app_settings.whatsapp_owner_phone or (store.phone if store else "") or "").strip()
            if owner_phone:
                owner_msg = (
                    f"🔔 *NEW ONLINE ORDER — {sname}*\n"
                    f"Order ID: *{obj.tracking_code}*\n"
                    f"Customer: {obj.customer_name} ({obj.customer_phone})\n"
                    f"Address: {obj.delivery_address}{f' ({obj.landmark})' if obj.landmark else ''}\n"
                    f"Items: {obj.items_summary}\n"
                    f"Total: *₹{grand:.2f}* ({obj.payment_status.upper()})\n\n"
                    f"Open Admin → Online Delivery to Accept & Pack!"
                )
                send_whatsapp_message(
                    db=db,
                    phone=owner_phone,
                    message=owner_msg,
                    message_type="new_online_order",
                    recipient_name="Store Owner",
                    reference=f"owner:{obj.tracking_code}",
                )
    except Exception:
        pass


class DeliveryCreateIn(BaseModel):
    sale_id: Optional[int] = None
    customer_name: str
    customer_phone: str
    delivery_address: str
    landmark: str = ""
    items_summary: str = ""
    total_amount: float = 0
    delivery_fee: float = 0
    payment_status: str = "cod"
    driver_name: str = ""
    driver_phone: str = ""
    note: str = ""


class DeliveryUpdateIn(BaseModel):
    status: Optional[str] = None
    payment_status: Optional[str] = None
    driver_name: Optional[str] = None
    driver_phone: Optional[str] = None
    delivery_address: Optional[str] = None
    landmark: Optional[str] = None
    note: Optional[str] = None


class DeliveryOut(BaseModel):
    id: int
    tracking_code: str
    sale_id: Optional[int] = None
    customer_name: str
    customer_phone: str
    delivery_address: str
    landmark: str
    items_summary: str
    total_amount: float
    delivery_fee: float
    payment_status: str
    driver_name: str
    driver_phone: str
    status: str
    note: str
    created_at: datetime
    updated_at: Optional[datetime] = None
    delivered_at: Optional[datetime] = None

    class Config:
        from_attributes = True


def _next_tracking_code(db: Session) -> str:
    prefix = f"DEL-{datetime.utcnow().strftime('%Y%m%d')}-"
    count = db.query(models.DeliveryOrder).filter(models.DeliveryOrder.tracking_code.like(f"{prefix}%")).count()
    return f"{prefix}{count + 1:03d}"


@router.get("", response_model=list[DeliveryOut])
def list_deliveries(status: str = "", q: str = "", db: Session = Depends(get_db), _=Depends(get_current_user)):
    query = db.query(models.DeliveryOrder)
    if status and status != "all":
        query = query.filter(models.DeliveryOrder.status == status)
    if q:
        like = f"%{q.strip()}%"
        query = query.filter(
            (models.DeliveryOrder.tracking_code.ilike(like))
            | (models.DeliveryOrder.customer_name.ilike(like))
            | (models.DeliveryOrder.customer_phone.ilike(like))
            | (models.DeliveryOrder.driver_name.ilike(like))
        )
    return query.order_by(models.DeliveryOrder.created_at.desc()).limit(200).all()


@router.post("", response_model=DeliveryOut)
def create_delivery(payload: DeliveryCreateIn, db: Session = Depends(get_db), _=Depends(get_current_user)):
    code = _next_tracking_code(db)
    obj = models.DeliveryOrder(
        tracking_code=code,
        sale_id=payload.sale_id,
        customer_name=payload.customer_name.strip(),
        customer_phone=payload.customer_phone.strip(),
        delivery_address=payload.delivery_address.strip(),
        landmark=(payload.landmark or "").strip(),
        items_summary=(payload.items_summary or "").strip(),
        total_amount=float(payload.total_amount or 0),
        delivery_fee=float(payload.delivery_fee or 0),
        payment_status=(payload.payment_status or "cod").strip(),
        driver_name=(payload.driver_name or "").strip(),
        driver_phone=(payload.driver_phone or "").strip(),
        status="placed",
        note=(payload.note or "").strip(),
    )
    db.add(obj)
    db.commit()
    db.refresh(obj)
    _send_tracking_whatsapp(db, obj, notify_owner=True)
    return obj


@router.put("/{delivery_id}", response_model=DeliveryOut)
def update_delivery(delivery_id: int, payload: DeliveryUpdateIn, db: Session = Depends(get_db), _=Depends(get_current_user)):
    obj = db.query(models.DeliveryOrder).get(delivery_id)
    if not obj:
        raise HTTPException(status_code=404, detail="Delivery order not found")
    data = payload.model_dump(exclude_unset=True)
    if "status" in data:
        if data["status"] not in VALID_STATUSES:
            raise HTTPException(status_code=400, detail="Invalid delivery status")
        if data["status"] == "delivered" and not obj.delivered_at:
            obj.delivered_at = datetime.utcnow()
    old_status = obj.status
    for k, v in data.items():
        if v is not None:
            setattr(obj, k, v.strip() if isinstance(v, str) else v)
    db.commit()
    db.refresh(obj)
    if "status" in data and data["status"] != old_status and obj.customer_phone:
        try:
            store = db.query(models.StoreSettings).first()
            sname = store.store_name if store else "VK Malligai Kadai"
            site = ((store.site_url if store and store.site_url else None) or app_settings.site_url or "http://localhost:8000").rstrip("/")
            labels = {
                "accepted": "✅ Order Accepted — we are preparing your items!",
                "packed": "📦 Order Packed — ready for dispatch!",
                "out_for_delivery": "🛵 Out for Delivery — your order is on the way!",
                "delivered": "🎉 Order Delivered — thank you for shopping with us!",
                "cancelled": "❌ Order Cancelled — please contact the store for details.",
            }
            status_msg = labels.get(obj.status, f"Order status updated: {obj.status}")
            driver_line = f"\nDelivery Staff: {obj.driver_name} ({obj.driver_phone})" if (obj.status == "out_for_delivery" and obj.driver_name) else ""
            msg = (
                f"*{sname}* — Order *{obj.tracking_code}*\n"
                f"{status_msg}{driver_line}\n"
                f"Track live: {site}/track/{obj.tracking_code}"
            )
            send_whatsapp_message(
                db=db,
                phone=obj.customer_phone,
                message=msg,
                message_type="delivery_status",
                recipient_name=obj.customer_name,
                reference=f"{obj.tracking_code}:{obj.status}",
            )
        except Exception:
            pass
    return obj


@router.delete("/{delivery_id}")
def delete_delivery(delivery_id: int, db: Session = Depends(get_db), _=Depends(get_current_user)):
    obj = db.query(models.DeliveryOrder).get(delivery_id)
    if not obj:
        raise HTTPException(status_code=404, detail="Delivery order not found")
    db.delete(obj)
    db.commit()
    return {"ok": True}


@router.get("/track/{tracking_code}", response_model=DeliveryOut)
def track_order_public(tracking_code: str, db: Session = Depends(get_db)):
    code = (tracking_code or "").strip().upper()
    obj = db.query(models.DeliveryOrder).filter(models.DeliveryOrder.tracking_code == code).first()
    if not obj:
        raise HTTPException(status_code=404, detail="Order not found. Please check your tracking code.")
    return obj


@router.get("/public-catalog")
def public_catalog(q: str = "", db: Session = Depends(get_db)):
    query = db.query(models.Product).filter(models.Product.active == True)
    if q.strip():
        like = f"%{q.strip()}%"
        query = query.filter(
            (models.Product.name.ilike(like))
            | (models.Product.tamil_name.ilike(like))
        )
    products = query.order_by(models.Product.name).limit(2000).all()
    categories = db.query(models.Category).order_by(models.Category.name).all()
    return {
        "categories": [{"id": c.id, "name": c.name} for c in categories],
        "products": [
            {
                "id": p.id,
                "name": p.name,
                "tamil_name": p.tamil_name or "",
                "image_url": p.image_url or "",
                "category_id": p.category_id,
                "unit": p.unit or "pcs",
                "mrp": float(p.mrp or p.sell_price or 0),
                "sell_price": float(p.sell_price or 0),
                "stock_qty": float(p.stock_qty or 0),
            }
            for p in products
        ],
    }


class PublicOrderItemIn(BaseModel):
    product_id: int
    qty: float


class PublicOrderIn(BaseModel):
    customer_name: str
    customer_phone: str
    delivery_address: str
    landmark: str = ""
    payment_status: str = "cod"
    note: str = ""
    items: list[PublicOrderItemIn]


@router.post("/public-order", response_model=DeliveryOut)
def create_public_whatsapp_order(payload: PublicOrderIn, db: Session = Depends(get_db)):
    if not payload.items:
        raise HTTPException(status_code=400, detail="Please add at least one product to your order.")

    summary_parts = []
    total = 0.0
    affected_products = []
    # First validate stock availability for every item
    validated_items = []
    for item in payload.items:
        if item.qty <= 0:
            continue
        p = db.query(models.Product).get(item.product_id)
        if not p or not p.active:
            continue
        avail = float(p.stock_qty or 0)
        if avail <= 0:
            raise HTTPException(status_code=400, detail=f'"{p.name}" is currently out of stock.')
        if float(item.qty) > avail + 1e-6:
            raise HTTPException(
                status_code=400,
                detail=f'Only {avail:g} {p.unit or "pcs"} of "{p.name}" left in stock.',
            )
        validated_items.append((p, float(item.qty)))

    if not validated_items:
        raise HTTPException(status_code=400, detail="No valid products found in order.")

    code = _next_tracking_code(db)
    for p, qty in validated_items:
        line = float(p.sell_price or 0) * qty
        total += line
        summary_parts.append(f"{p.name} x {qty:g} {p.unit or ''} (₹{line:.2f})".strip())
        p.stock_qty = round(max(0.0, float(p.stock_qty or 0) - qty), 3)
        affected_products.append(p)
        db.add(models.StockMovement(
            product_id=p.id,
            change_qty=-qty,
            movement_type="online_order",
            reference=code,
            note=f"Online order by {payload.customer_name.strip()}",
        ))

    store_cfg = db.query(models.StoreSettings).first()
    base_fee = float(store_cfg.delivery_fee or 0) if store_cfg else 0.0
    free_min = float(store_cfg.free_delivery_min or 0) if store_cfg else 0.0
    applied_fee = 0.0 if (base_fee <= 0 or (free_min > 0 and total >= free_min)) else round(base_fee, 2)

    obj = models.DeliveryOrder(
        tracking_code=code,
        customer_name=payload.customer_name.strip(),
        customer_phone=payload.customer_phone.strip(),
        delivery_address=payload.delivery_address.strip(),
        landmark=(payload.landmark or "").strip(),
        items_summary=", ".join(summary_parts),
        total_amount=round(total, 2),
        delivery_fee=applied_fee,
        payment_status=(payload.payment_status or "cod").strip(),
        status="placed",
        note=(payload.note or "Ordered via Online Storefront").strip(),
    )
    db.add(obj)
    db.commit()
    db.refresh(obj)
    _send_tracking_whatsapp(db, obj, notify_owner=True)
    try:
        check_and_alert_low_stock(db, affected_products)
    except Exception:
        pass
    return obj
