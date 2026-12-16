from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session, joinedload
from sqlalchemy import func
from ..db import get_db
from .. import models, schemas
from ..auth import get_current_user
from ..services.whatsapp import normalize_phone, get_or_create_settings, get_or_create_evolution_config, send_whatsapp_message

router = APIRouter(prefix="/api/customers", tags=["customers"])


@router.get("", response_model=list[schemas.CustomerOut])
def list_customers(q: str = "", db: Session = Depends(get_db), _=Depends(get_current_user)):
    query = db.query(models.Customer)
    if q:
        like = f"%{q}%"
        query = query.filter((models.Customer.name.ilike(like)) | (models.Customer.phone.ilike(like)))
    return query.order_by(models.Customer.last_visit_at.desc().nullslast(), models.Customer.created_at.desc()).limit(300).all()


@router.get("/by-phone/{phone}", response_model=schemas.CustomerOut)
def get_by_phone(phone: str, db: Session = Depends(get_db), _=Depends(get_current_user)):
    norm = normalize_phone(phone)
    c = db.query(models.Customer).filter((models.Customer.phone == norm) | (models.Customer.phone == phone)).first()
    if not c:
        raise HTTPException(status_code=404, detail="Customer not found")
    return c


@router.post("", response_model=schemas.CustomerOut)
def create_customer(payload: schemas.CustomerIn, db: Session = Depends(get_db), _=Depends(get_current_user)):
    norm = normalize_phone(payload.phone)
    if not norm:
        raise HTTPException(status_code=400, detail="Valid phone number is required")
    exists = db.query(models.Customer).filter(models.Customer.phone == norm).first()
    if exists:
        raise HTTPException(status_code=400, detail="Customer with this phone already exists")
    c = models.Customer(name=payload.name, phone=norm, whatsapp_opt_in=payload.whatsapp_opt_in)
    db.add(c)
    db.commit()
    db.refresh(c)
    return c


@router.put("/{customer_id}", response_model=schemas.CustomerOut)
def update_customer(customer_id: int, payload: schemas.CustomerIn, db: Session = Depends(get_db), _=Depends(get_current_user)):
    c = db.query(models.Customer).get(customer_id)
    if not c:
        raise HTTPException(status_code=404, detail="Customer not found")
    norm = normalize_phone(payload.phone)
    if norm != c.phone:
        exists = db.query(models.Customer).filter(models.Customer.phone == norm, models.Customer.id != customer_id).first()
        if exists:
            raise HTTPException(status_code=400, detail="Another customer already uses this phone")
        c.phone = norm
    c.name = payload.name
    c.whatsapp_opt_in = payload.whatsapp_opt_in
    db.commit()
    db.refresh(c)
    return c


@router.get("/credit/summary", response_model=list[schemas.CreditCustomerSummary])
def credit_summary(db: Session = Depends(get_db), _=Depends(get_current_user)):
    rows = (
        db.query(
            models.Customer.id,
            models.Customer.name,
            models.Customer.phone,
            func.coalesce(func.sum(models.CreditTransaction.amount), 0.0).label("balance"),
            func.max(models.CreditTransaction.created_at).label("last_txn_at"),
        )
        .join(models.CreditTransaction, models.CreditTransaction.customer_id == models.Customer.id)
        .group_by(models.Customer.id)
        .having(func.sum(models.CreditTransaction.amount) > 0.01)
        .order_by(func.sum(models.CreditTransaction.amount).desc())
        .all()
    )
    return [
        schemas.CreditCustomerSummary(
            customer_id=r.id,
            name=r.name,
            phone=r.phone,
            balance_due=round(r.balance or 0.0, 2),
            last_txn_at=r.last_txn_at,
        )
        for r in rows
    ]


@router.get("/credit/transactions", response_model=list[schemas.CreditTransactionOut])
def credit_transactions(customer_id: int | None = None, db: Session = Depends(get_db), _=Depends(get_current_user)):
    q = db.query(models.CreditTransaction).options(joinedload(models.CreditTransaction.customer))
    if customer_id:
        q = q.filter(models.CreditTransaction.customer_id == customer_id)
    rows = q.order_by(models.CreditTransaction.created_at.desc()).limit(200).all()
    return [
        schemas.CreditTransactionOut(
            id=r.id,
            customer_id=r.customer_id,
            customer_name=r.customer.name if r.customer else None,
            amount=r.amount,
            txn_type=r.txn_type,
            reference=r.reference,
            note=r.note,
            created_at=r.created_at,
        )
        for r in rows
    ]


@router.post("/credit/payment", response_model=schemas.CreditTransactionOut)
def record_credit_payment(payload: schemas.CreditPaymentIn, db: Session = Depends(get_db), user=Depends(get_current_user)):
    c = db.query(models.Customer).get(payload.customer_id)
    if not c:
        raise HTTPException(status_code=404, detail="Customer not found")
    if payload.amount <= 0:
        raise HTTPException(status_code=400, detail="Payment amount must be greater than 0")
    txn = models.CreditTransaction(
        customer_id=c.id,
        amount=-abs(round(payload.amount, 2)),
        txn_type="payment",
        note=payload.note or "Credit payment received",
        created_by=user.id,
    )
    db.add(txn)
    db.commit()
    db.refresh(txn)
    return schemas.CreditTransactionOut(
        id=txn.id,
        customer_id=txn.customer_id,
        customer_name=c.name,
        amount=txn.amount,
        txn_type=txn.txn_type,
        reference=txn.reference,
        note=txn.note,
        created_at=txn.created_at,
    )


@router.post("/credit/{customer_id}/remind")
def send_credit_reminder(customer_id: int, db: Session = Depends(get_db), _=Depends(get_current_user)):
    c = db.query(models.Customer).get(customer_id)
    if not c:
        raise HTTPException(status_code=404, detail="Customer not found")
    balance = (
        db.query(func.coalesce(func.sum(models.CreditTransaction.amount), 0.0))
        .filter(models.CreditTransaction.customer_id == c.id)
        .scalar()
        or 0.0
    )
    if balance <= 0:
        raise HTTPException(status_code=400, detail="No pending balance for this customer")

    settings = get_or_create_settings(db)
    evo = get_or_create_evolution_config(db)
    upi_line = f"\nUPI ID: {evo.upi_id}" if evo.upi_id else ""
    body = (
        f"வணக்கம் {c.name} / Hello {c.name} 🙏\n"
        f"Friendly reminder from {settings.store_name}: Your pending credit (Kadan) balance is ₹{balance:.2f}.{upi_line}\n"
        f"Please clear at your convenience. Thank you!"
    )
    log = send_whatsapp_message(
        db=db,
        phone=c.phone,
        message=body,
        message_type="credit_reminder",
        recipient_name=c.name,
        reference=f"credit:{c.id}",
    )
    return {"status": log.status, "message": f"Payment reminder sent to {c.name} ({log.status})."}
