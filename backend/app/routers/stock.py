from datetime import datetime
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session, joinedload
from ..db import get_db
from .. import models, schemas
from ..auth import get_current_user
from ..services.whatsapp import check_and_alert_low_stock

router = APIRouter(prefix="/api/stock", tags=["stock"])


@router.post("/adjust", response_model=schemas.StockMovementOut)
def adjust_stock(payload: schemas.StockAdjustIn, db: Session = Depends(get_db), user=Depends(get_current_user)):
    product = db.query(models.Product).get(payload.product_id)
    if not product:
        raise HTTPException(status_code=404, detail="Product not found")
    new_qty = (product.stock_qty or 0) + payload.change_qty
    if new_qty < 0:
        raise HTTPException(status_code=400, detail="Insufficient stock")
    product.stock_qty = new_qty
    mv = models.StockMovement(
        product_id=product.id,
        change_qty=payload.change_qty,
        movement_type=payload.movement_type,
        reference=payload.reference,
        note=payload.note,
        created_by=user.id,
    )
    db.add(mv)
    db.commit()
    db.refresh(mv)

    if payload.change_qty < 0:
        try:
            check_and_alert_low_stock(db, [product])
        except Exception:
            pass

    return schemas.StockMovementOut(
        id=mv.id,
        product_id=mv.product_id,
        product_name=product.name,
        product_barcode=product.barcode,
        change_qty=mv.change_qty,
        movement_type=mv.movement_type,
        reference=mv.reference,
        note=mv.note,
        created_at=mv.created_at,
    )


@router.get("/low", response_model=list[schemas.ProductOut])
def low_stock(db: Session = Depends(get_db), _=Depends(get_current_user)):
    return db.query(models.Product).filter(models.Product.active == True, models.Product.stock_qty <= models.Product.reorder_level).order_by(models.Product.stock_qty.asc()).all()


@router.get("/movements", response_model=list[schemas.StockMovementOut])
def movements(product_id: int | None = None, movement_type: str | None = None, db: Session = Depends(get_db), _=Depends(get_current_user)):
    q = db.query(models.StockMovement).options(joinedload(models.StockMovement.product))
    if product_id:
        q = q.filter(models.StockMovement.product_id == product_id)
    if movement_type:
        q = q.filter(models.StockMovement.movement_type == movement_type)
    rows = q.order_by(models.StockMovement.created_at.desc()).limit(250).all()
    return [
        schemas.StockMovementOut(
            id=r.id,
            product_id=r.product_id,
            product_name=r.product.name if r.product else None,
            product_barcode=r.product.barcode if r.product else None,
            change_qty=r.change_qty,
            movement_type=r.movement_type,
            reference=r.reference,
            note=r.note,
            created_at=r.created_at,
        )
        for r in rows
    ]


@router.post("/purchases", response_model=schemas.PurchaseRecordOut)
def record_purchase(payload: schemas.PurchaseRecordIn, db: Session = Depends(get_db), user=Depends(get_current_user)):
    product = db.query(models.Product).get(payload.product_id)
    if not product:
        raise HTTPException(status_code=404, detail="Product not found")
    if payload.qty <= 0 or payload.purchase_rate < 0:
        raise HTTPException(status_code=400, detail="Quantity must be > 0 and purchase rate >= 0")

    total_cost = round(payload.qty * payload.purchase_rate, 2)
    rec = models.PurchaseRecord(
        product_id=product.id,
        supplier_name=payload.supplier_name,
        qty=payload.qty,
        purchase_rate=payload.purchase_rate,
        total_cost=total_cost,
        invoice_no=payload.invoice_no,
        note=payload.note,
        created_by=user.id,
    )
    product.stock_qty = (product.stock_qty or 0) + payload.qty
    product.cost_price = payload.purchase_rate

    mv = models.StockMovement(
        product_id=product.id,
        change_qty=payload.qty,
        movement_type="purchase",
        reference=payload.invoice_no,
        note=f"Supplier: {payload.supplier_name or 'N/A'} @ ₹{payload.purchase_rate:.2f}" + (f" ({payload.note})" if payload.note else ""),
        created_by=user.id,
    )
    db.add(rec)
    db.add(mv)
    db.commit()
    db.refresh(rec)
    return schemas.PurchaseRecordOut(
        id=rec.id,
        product_id=rec.product_id,
        product_name=product.name,
        supplier_name=rec.supplier_name,
        qty=rec.qty,
        purchase_rate=rec.purchase_rate,
        total_cost=rec.total_cost,
        invoice_no=rec.invoice_no,
        note=rec.note,
        created_at=rec.created_at,
    )


@router.get("/purchases", response_model=list[schemas.PurchaseRecordOut])
def list_purchases(product_id: int | None = None, db: Session = Depends(get_db), _=Depends(get_current_user)):
    q = db.query(models.PurchaseRecord).options(joinedload(models.PurchaseRecord.product))
    if product_id:
        q = q.filter(models.PurchaseRecord.product_id == product_id)
    rows = q.order_by(models.PurchaseRecord.created_at.desc()).limit(200).all()
    return [
        schemas.PurchaseRecordOut(
            id=r.id,
            product_id=r.product_id,
            product_name=r.product.name if r.product else None,
            supplier_name=r.supplier_name,
            qty=r.qty,
            purchase_rate=r.purchase_rate,
            total_cost=r.total_cost,
            invoice_no=r.invoice_no,
            note=r.note,
            created_at=r.created_at,
        )
        for r in rows
    ]


@router.get("/supplier-comparison", response_model=list[schemas.SupplierComparisonOut])
def supplier_comparison(db: Session = Depends(get_db), _=Depends(get_current_user)):
    rows = (
        db.query(models.PurchaseRecord)
        .options(joinedload(models.PurchaseRecord.product))
        .order_by(models.PurchaseRecord.created_at.desc())
        .all()
    )
    grouped: dict[int, list[models.PurchaseRecord]] = {}
    for r in rows:
        grouped.setdefault(r.product_id, []).append(r)

    result = []
    for pid, recs in grouped.items():
        best = min(recs, key=lambda x: x.purchase_rate)
        highest = max(recs, key=lambda x: x.purchase_rate)
        latest = recs[0]
        result.append(schemas.SupplierComparisonOut(
            product_id=pid,
            product_name=latest.product.name if latest.product else f"Product #{pid}",
            best_supplier=best.supplier_name or "Unknown Supplier",
            lowest_rate=round(best.purchase_rate, 2),
            latest_rate=round(latest.purchase_rate, 2),
            highest_rate=round(highest.purchase_rate, 2),
            records_count=len(recs),
        ))
    result.sort(key=lambda x: x.product_name)
    return result


@router.post("/expiry", response_model=schemas.ExpiryBatchOut)
def add_expiry_batch(payload: schemas.ExpiryBatchIn, db: Session = Depends(get_db), _=Depends(get_current_user)):
    product = db.query(models.Product).get(payload.product_id)
    if not product:
        raise HTTPException(status_code=404, detail="Product not found")
    batch = models.ExpiryBatch(
        product_id=product.id,
        batch_no=payload.batch_no,
        qty=payload.qty,
        expiry_date=payload.expiry_date,
        note=payload.note,
    )
    db.add(batch)
    db.commit()
    db.refresh(batch)
    days_left = (batch.expiry_date - datetime.utcnow()).days
    return schemas.ExpiryBatchOut(
        id=batch.id,
        product_id=batch.product_id,
        product_name=product.name,
        batch_no=batch.batch_no,
        qty=batch.qty,
        expiry_date=batch.expiry_date,
        days_left=days_left,
        note=batch.note,
    )


@router.get("/expiry", response_model=list[schemas.ExpiryBatchOut])
def list_expiry_batches(db: Session = Depends(get_db), _=Depends(get_current_user)):
    now = datetime.utcnow()
    rows = (
        db.query(models.ExpiryBatch)
        .options(joinedload(models.ExpiryBatch.product))
        .order_by(models.ExpiryBatch.expiry_date.asc())
        .limit(200)
        .all()
    )
    return [
        schemas.ExpiryBatchOut(
            id=r.id,
            product_id=r.product_id,
            product_name=r.product.name if r.product else None,
            batch_no=r.batch_no,
            qty=r.qty,
            expiry_date=r.expiry_date,
            days_left=(r.expiry_date - now).days,
            note=r.note,
        )
        for r in rows
    ]
