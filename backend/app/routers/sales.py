from datetime import datetime
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session
from ..db import get_db
from .. import models, schemas
from ..auth import get_current_user
from ..services.whatsapp import normalize_phone, send_purchase_greeting, check_and_alert_low_stock

router = APIRouter(prefix="/api/sales", tags=["sales"])


def _bill_no(db: Session) -> str:
    today = datetime.utcnow().strftime("%Y%m%d")
    count = db.query(models.Sale).filter(models.Sale.bill_no.like(f"VK-{today}-%")).count() + 1
    return f"VK-{today}-{count:04d}"


@router.post("", response_model=schemas.SaleOut)
def create_sale(payload: schemas.SaleCreate, db: Session = Depends(get_db), user=Depends(get_current_user)):
    if not payload.items:
        raise HTTPException(status_code=400, detail="No items in sale")

    sale = models.Sale(
        bill_no=_bill_no(db),
        customer_name=payload.customer_name,
        customer_phone=payload.customer_phone,
        discount=payload.discount or 0,
        paid_amount=payload.paid_amount or 0,
        payment_mode=payload.payment_mode,
        created_by=user.id,
    )
    subtotal = 0.0
    tax_total = 0.0
    affected_products = []

    for item in payload.items:
        product = db.query(models.Product).get(item.product_id)
        if not product:
            raise HTTPException(status_code=404, detail=f"Product {item.product_id} not found")
        if (product.stock_qty or 0) < item.qty:
            raise HTTPException(status_code=400, detail=f"Insufficient stock for {product.name}")
        price = item.unit_price if item.unit_price is not None else (product.sell_price or 0)
        line_base = price * item.qty
        line_tax = line_base * ((product.gst_percent or 0) / 100.0)
        line_total = line_base + line_tax
        subtotal += line_base
        tax_total += line_tax

        sale.items.append(models.SaleItem(
            product_id=product.id,
            product_name=product.name,
            tamil_name=product.tamil_name,
            barcode=product.barcode,
            qty=item.qty,
            mrp=product.mrp or price,
            unit_price=price,
            gst_percent=product.gst_percent or 0,
            line_total=round(line_total, 2),
        ))
        product.stock_qty = (product.stock_qty or 0) - item.qty
        affected_products.append(product)
        db.add(models.StockMovement(
            product_id=product.id,
            change_qty=-item.qty,
            movement_type="sale",
            reference=sale.bill_no,
            note="Sale billing",
            created_by=user.id,
        ))

    sale.subtotal = round(subtotal, 2)
    sale.tax = round(tax_total, 2)
    sale.total = round(subtotal + tax_total - (sale.discount or 0), 2)

    mode = (payload.payment_mode or "cash").lower()
    if mode == "split":
        sale.cash_amount = round(max(0.0, float(payload.cash_amount or 0)), 2)
        sale.upi_amount = round(max(0.0, float(payload.upi_amount or 0)), 2)
        sale.card_amount = round(max(0.0, float(payload.card_amount or 0)), 2)
        sale.credit_amount = round(max(0.0, float(payload.credit_amount or 0)), 2)
        paid_now = round(sale.cash_amount + sale.upi_amount + sale.card_amount, 2)
        sale.paid_amount = paid_now
        sale.status = "paid" if (sale.credit_amount <= 0.01 and paid_now >= sale.total - 0.01) else "due"
    else:
        if sale.paid_amount >= sale.total:
            sale.status = "paid"
            sale.paid_amount = sale.total if mode != "credit" else sale.paid_amount
        else:
            sale.status = "due"
        if mode == "cash":
            sale.cash_amount = sale.paid_amount
            sale.credit_amount = max(0.0, round(sale.total - sale.paid_amount, 2))
        elif mode == "upi":
            sale.upi_amount = sale.paid_amount
            sale.credit_amount = max(0.0, round(sale.total - sale.paid_amount, 2))
        elif mode == "card":
            sale.card_amount = sale.paid_amount
            sale.credit_amount = max(0.0, round(sale.total - sale.paid_amount, 2))
        elif mode == "credit":
            sale.cash_amount = sale.paid_amount
            sale.credit_amount = max(0.0, round(sale.total - sale.paid_amount, 2))

    # Auto-save or update customer profile when phone is provided
    customer = None
    if payload.customer_phone:
        norm_phone = normalize_phone(payload.customer_phone)
        if norm_phone:
            sale.customer_phone = norm_phone
            customer = db.query(models.Customer).filter(models.Customer.phone == norm_phone).first()
            if customer:
                if payload.customer_name:
                    customer.name = payload.customer_name
                customer.total_spent = round((customer.total_spent or 0) + sale.total, 2)
                customer.visit_count = (customer.visit_count or 0) + 1
                customer.last_visit_at = datetime.utcnow()
            else:
                customer = models.Customer(
                    name=payload.customer_name or "Walk-in Customer",
                    phone=norm_phone,
                    total_spent=sale.total,
                    visit_count=1,
                    whatsapp_opt_in=True,
                    last_visit_at=datetime.utcnow(),
                )
                db.add(customer)
                db.flush()

    due_amount = round(sale.total - (sale.paid_amount or 0), 2)
    is_due_bill = sale.payment_mode == "credit" or due_amount > 0.01

    # If no phone was entered but the bill has a due/credit amount, still record customer & due by name
    if not customer and is_due_bill:
        cname = (payload.customer_name or "Walk-in Credit").strip()
        customer = db.query(models.Customer).filter(models.Customer.name.ilike(cname)).first()
        if customer:
            customer.total_spent = round((customer.total_spent or 0) + sale.total, 2)
            customer.visit_count = (customer.visit_count or 0) + 1
            customer.last_visit_at = datetime.utcnow()
        else:
            slug = "".join(ch for ch in cname.upper() if ch.isalnum())[:12] or "WALKIN"
            placeholder_phone = f"DUE-{slug}-{int(datetime.utcnow().timestamp()) % 10000}"
            customer = models.Customer(
                name=cname,
                phone=placeholder_phone,
                total_spent=sale.total,
                visit_count=1,
                whatsapp_opt_in=False,
                last_visit_at=datetime.utcnow(),
            )
            db.add(customer)
            db.flush()

    if customer and is_due_bill:
        credit_amt = sale.total if sale.payment_mode == "credit" and (sale.paid_amount or 0) == 0 else max(0.0, due_amount)
        if credit_amt > 0:
            db.add(models.CreditTransaction(
                customer_id=customer.id,
                amount=credit_amt,
                txn_type="credit_sale",
                reference=sale.bill_no,
                note=f"Bill {sale.bill_no} ({sale.payment_mode})",
                created_by=user.id,
            ))

    db.add(sale)
    db.commit()
    db.refresh(sale)

    # Trigger WhatsApp automations (purchase greeting + owner low-stock alert)
    try:
        send_purchase_greeting(db, sale)
        check_and_alert_low_stock(db, affected_products)
    except Exception:
        pass

    return sale


@router.get("", response_model=list[schemas.SaleOut])
def list_sales(limit: int = 100, db: Session = Depends(get_db), _=Depends(get_current_user)):
    return db.query(models.Sale).order_by(models.Sale.created_at.desc()).limit(limit).all()


@router.get("/{sale_id}", response_model=schemas.SaleOut)
def get_sale(sale_id: int, db: Session = Depends(get_db), _=Depends(get_current_user)):
    sale = db.query(models.Sale).get(sale_id)
    if not sale:
        raise HTTPException(status_code=404, detail="Sale not found")
    return sale


@router.post("/{sale_id}/cancel", response_model=schemas.SaleOut)
def cancel_sale(sale_id: int, db: Session = Depends(get_db), user=Depends(get_current_user)):
    sale = db.query(models.Sale).get(sale_id)
    if not sale:
        raise HTTPException(status_code=404, detail="Sale not found")
    if sale.status == "cancelled":
        raise HTTPException(status_code=400, detail="Bill is already cancelled")

    for it in sale.items:
        product = db.query(models.Product).get(it.product_id)
        if product:
            product.stock_qty = (product.stock_qty or 0) + it.qty
            db.add(models.StockMovement(
                product_id=product.id,
                change_qty=it.qty,
                movement_type="return",
                reference=sale.bill_no,
                note="Bill cancelled / customer return",
                created_by=user.id,
            ))

    sale.status = "cancelled"
    db.commit()
    db.refresh(sale)
    return sale
