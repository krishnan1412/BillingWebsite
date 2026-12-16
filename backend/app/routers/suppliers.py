from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session
from sqlalchemy import func
from ..db import get_db
from .. import models, schemas
from ..auth import get_current_user

router = APIRouter(prefix="/api/suppliers", tags=["suppliers"])


def _supplier_balance(db: Session, supplier_id: int) -> float:
    bal = (
        db.query(func.coalesce(func.sum(models.SupplierTransaction.amount), 0.0))
        .filter(models.SupplierTransaction.supplier_id == supplier_id)
        .scalar()
        or 0.0
    )
    return round(float(bal), 2)


@router.get("", response_model=list[schemas.SupplierOut])
def list_suppliers(db: Session = Depends(get_db), _=Depends(get_current_user)):
    rows = db.query(models.Supplier).order_by(models.Supplier.name.asc()).all()
    out = []
    for s in rows:
        out.append(schemas.SupplierOut(
            id=s.id,
            name=s.name,
            phone=s.phone,
            gstin=s.gstin,
            address=s.address,
            note=s.note,
            balance_due=_supplier_balance(db, s.id),
            created_at=s.created_at,
        ))
    return out


@router.post("", response_model=schemas.SupplierOut)
def create_supplier(payload: schemas.SupplierIn, db: Session = Depends(get_db), _=Depends(get_current_user)):
    name = payload.name.strip()
    if not name:
        raise HTTPException(status_code=400, detail="Supplier name is required")
    if db.query(models.Supplier).filter(func.lower(models.Supplier.name) == name.lower()).first():
        raise HTTPException(status_code=400, detail="Supplier with this name already exists")
    obj = models.Supplier(
        name=name,
        phone=payload.phone,
        gstin=payload.gstin,
        address=payload.address,
        note=payload.note,
    )
    db.add(obj)
    db.commit()
    db.refresh(obj)
    return schemas.SupplierOut(
        id=obj.id,
        name=obj.name,
        phone=obj.phone,
        gstin=obj.gstin,
        address=obj.address,
        note=obj.note,
        balance_due=0.0,
        created_at=obj.created_at,
    )


@router.delete("/{supplier_id}")
def delete_supplier(supplier_id: int, db: Session = Depends(get_db), _=Depends(get_current_user)):
    obj = db.query(models.Supplier).get(supplier_id)
    if not obj:
        raise HTTPException(status_code=404, detail="Supplier not found")
    db.query(models.SupplierTransaction).filter(models.SupplierTransaction.supplier_id == supplier_id).delete()
    db.delete(obj)
    db.commit()
    return {"message": "Supplier deleted"}


@router.get("/transactions", response_model=list[schemas.SupplierTxnOut])
def list_supplier_transactions(supplier_id: int | None = None, limit: int = 100, db: Session = Depends(get_db), _=Depends(get_current_user)):
    q = db.query(models.SupplierTransaction)
    if supplier_id:
        q = q.filter(models.SupplierTransaction.supplier_id == supplier_id)
    rows = q.order_by(models.SupplierTransaction.created_at.desc()).limit(limit).all()
    return [
        schemas.SupplierTxnOut(
            id=r.id,
            supplier_id=r.supplier_id,
            supplier_name=r.supplier.name if r.supplier else None,
            amount=round(r.amount or 0, 2),
            txn_type=r.txn_type,
            invoice_no=r.invoice_no,
            note=r.note,
            created_at=r.created_at,
        )
        for r in rows
    ]


@router.post("/transactions", response_model=schemas.SupplierTxnOut)
def add_supplier_transaction(payload: schemas.SupplierTxnIn, db: Session = Depends(get_db), user=Depends(get_current_user)):
    sup = db.query(models.Supplier).get(payload.supplier_id)
    if not sup:
        raise HTTPException(status_code=404, detail="Supplier not found")
    amt = abs(float(payload.amount or 0))
    if amt <= 0:
        raise HTTPException(status_code=400, detail="Amount must be greater than 0")
    signed_amt = -amt if payload.txn_type == "payment" else amt
    obj = models.SupplierTransaction(
        supplier_id=sup.id,
        amount=round(signed_amt, 2),
        txn_type=payload.txn_type,
        invoice_no=payload.invoice_no,
        note=payload.note,
        created_by=user.id,
    )
    db.add(obj)
    db.commit()
    db.refresh(obj)
    return schemas.SupplierTxnOut(
        id=obj.id,
        supplier_id=obj.supplier_id,
        supplier_name=sup.name,
        amount=round(obj.amount, 2),
        txn_type=obj.txn_type,
        invoice_no=obj.invoice_no,
        note=obj.note,
        created_at=obj.created_at,
    )


@router.post("/import-bill-csv")
def import_supplier_bill_csv(payload: dict, db: Session = Depends(get_db), user=Depends(get_current_user)):
    import csv
    import io

    supplier_id = payload.get("supplier_id")
    invoice_no = str(payload.get("invoice_no") or "").strip()
    csv_text = str(payload.get("csv_text") or "").lstrip("\ufeff").strip()
    if not csv_text:
        raise HTTPException(status_code=400, detail="Supplier bill CSV is empty")

    sup = db.query(models.Supplier).get(int(supplier_id)) if supplier_id else None
    reader = csv.DictReader(io.StringIO(csv_text))
    if not reader.fieldnames:
        raise HTTPException(status_code=400, detail="CSV header row is missing")

    def _f(val, default=0.0):
        try:
            s = str(val or "").strip()
            return float(s) if s != "" else default
        except Exception:
            return default

    updated = 0
    created = 0
    bill_total = 0.0

    for raw in reader:
        row = {(k or "").strip().lower(): (v or "").strip() for k, v in raw.items()}
        name = row.get("name") or row.get("product_name") or row.get("item") or ""
        barcode = row.get("barcode") or None
        qty = _f(row.get("qty") or row.get("quantity") or row.get("stock_qty"), 0.0)
        if (not name and not barcode) or qty <= 0:
            continue

        rate = _f(row.get("purchase_rate") or row.get("cost_price") or row.get("rate"), 0.0)
        mrp = _f(row.get("mrp"), 0.0)
        sell = _f(row.get("sell_price") or row.get("price"), mrp or rate)
        unit = row.get("unit") or "pcs"

        prod = None
        if barcode:
            prod = db.query(models.Product).filter(models.Product.barcode == barcode).first()
        if not prod and name:
            prod = db.query(models.Product).filter(models.Product.name.ilike(name)).first()

        if prod:
            prod.stock_qty = round(float(prod.stock_qty or 0) + qty, 3)
            if rate > 0:
                prod.cost_price = rate
            if mrp > 0:
                prod.mrp = mrp
            if sell > 0:
                prod.sell_price = sell
            updated += 1
        else:
            prod = models.Product(
                name=name or barcode,
                barcode=barcode,
                unit=unit,
                cost_price=rate,
                mrp=mrp or sell,
                sell_price=sell,
                gst_percent=_f(row.get("gst_percent") or row.get("gst"), 0.0),
                stock_qty=qty,
                reorder_level=5,
                active=True,
            )
            db.add(prod)
            db.flush()
            created += 1

        line_cost = round(qty * rate, 2)
        bill_total += line_cost
        db.add(models.StockMovement(
            product_id=prod.id,
            change_qty=qty,
            movement_type="purchase",
            reference=invoice_no or (sup.name if sup else "supplier-bill"),
            note=f"Supplier bill import ({sup.name if sup else 'Supplier'})",
            created_by=user.id,
        ))
        db.add(models.PurchaseRecord(
            product_id=prod.id,
            supplier_name=sup.name if sup else "Supplier",
            qty=qty,
            purchase_rate=rate,
            total_cost=line_cost,
            invoice_no=invoice_no or None,
            note="Imported from supplier bill CSV",
            created_by=user.id,
        ))

    if sup and bill_total > 0:
        db.add(models.SupplierTransaction(
            supplier_id=sup.id,
            amount=round(bill_total, 2),
            txn_type="bill",
            invoice_no=invoice_no or None,
            note=f"Imported bill ({created} new, {updated} restocked)",
            created_by=user.id,
        ))

    db.commit()
    return {
        "created": created,
        "updated": updated,
        "bill_total": round(bill_total, 2),
        "message": f"Supplier bill imported: {updated} products restocked, {created} new products added (Total ₹{bill_total:.2f}).",
    }


@router.post("/parse-bill-image")
def parse_supplier_bill_image(payload: dict, _=Depends(get_current_user)):
    """Extract line items from a supplier bill photo (PNG/JPG base64 data URL) using Gemini Vision or OCR fallback."""
    import json
    import re
    import urllib.request
    import urllib.parse
    from ..config import settings as app_settings

    data_url = str(payload.get("image_data") or "").strip()
    if not data_url:
        raise HTTPException(status_code=400, detail="Please upload a bill image (PNG/JPG).")

    mime = "image/jpeg"
    b64_data = data_url
    if "," in data_url and data_url.startswith("data:"):
        header, b64_data = data_url.split(",", 1)
        m = re.search(r"data:([^;]+);base64", header)
        if m:
            mime = m.group(1)

    # 1) Best accuracy: Gemini Vision API (if GEMINI_API_KEY is set in backend/.env)
    api_key = (app_settings.gemini_api_key or "").strip()
    if api_key:
        try:
            url = f"https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key={urllib.parse.quote(api_key)}"
            prompt = (
                "Extract all purchased product line items from this Indian wholesale/supplier bill image. "
                "Return ONLY valid JSON with this exact shape: "
                '{"invoice_no": "", "items": [{"name": "Product Name", "qty": 1, "unit": "pcs", "purchase_rate": 0, "mrp": 0, "sell_price": 0}]}. '
                "Use numbers for qty, purchase_rate, mrp, sell_price. If mrp or sell_price is not shown, set them to 0."
            )
            body = json.dumps({
                "contents": [{
                    "parts": [
                        {"text": prompt},
                        {"inline_data": {"mime_type": mime, "data": b64_data}},
                    ]
                }],
                "generationConfig": {"responseMimeType": "application/json"},
            }).encode("utf-8")
            req = urllib.request.Request(url, data=body, headers={"Content-Type": "application/json"}, method="POST")
            with urllib.request.urlopen(req, timeout=25) as resp:
                res = json.loads(resp.read().decode("utf-8"))
                raw_txt = res["candidates"][0]["content"]["parts"][0]["text"]
                parsed = json.loads(raw_txt)
                items = parsed.get("items") or []
                return {"ok": True, "engine": "gemini", "invoice_no": parsed.get("invoice_no") or "", "items": items}
        except Exception as e:
            pass

    # 2) Free OCR fallback: OCR.space public API (works without API key for printed bills)
    try:
        form_data = urllib.parse.urlencode({
            "apikey": "helloworld",
            "base64Image": f"data:{mime};base64,{b64_data}",
            "isTable": "true",
            "OCREngine": "2",
        }).encode("utf-8")
        req = urllib.request.Request("https://api.ocr.space/parse/image", data=form_data, method="POST")
        with urllib.request.urlopen(req, timeout=25) as resp:
            ocr = json.loads(resp.read().decode("utf-8"))
            parsed_text = ""
            for pr in ocr.get("ParsedResults") or []:
                parsed_text += "\n" + (pr.get("ParsedText") or "")
            items = []
            for line in parsed_text.splitlines():
                clean = line.strip()
                if len(clean) < 4:
                    continue
                nums = re.findall(r"\d+(?:\.\d+)?", clean)
                if len(nums) >= 2:
                    name_part = re.sub(r"[\d.,₹/]+", " ", clean).strip()
                    name_part = re.sub(r"\s+", " ", name_part)
                    if len(name_part) >= 2 and not any(w in name_part.lower() for w in ("total", "gst", "tax", "invoice", "date", "bill", "phone", "subtotal")):
                        qty = float(nums[0])
                        rate = float(nums[1]) if len(nums) >= 2 else 0.0
                        if qty > 0 and qty <= 10000:
                            items.append({
                                "name": name_part[:120],
                                "qty": qty,
                                "unit": "pcs",
                                "purchase_rate": rate,
                                "mrp": 0,
                                "sell_price": 0,
                            })
            if items:
                return {"ok": True, "engine": "ocr", "invoice_no": "", "items": items}
    except Exception:
        pass

    return {
        "ok": True,
        "engine": "manual",
        "invoice_no": "",
        "items": [{"name": "", "qty": 1, "unit": "pcs", "purchase_rate": 0, "mrp": 0, "sell_price": 0}],
        "note": "Could not auto-read text from this image. Add GEMINI_API_KEY in backend/.env for 99% accurate bill scanning, or fill the rows below.",
    }


@router.post("/apply-bill-items")
def apply_supplier_bill_items(payload: dict, db: Session = Depends(get_db), user=Depends(get_current_user)):
    supplier_id = payload.get("supplier_id")
    invoice_no = str(payload.get("invoice_no") or "").strip()
    items = payload.get("items") or []
    if not items:
        raise HTTPException(status_code=400, detail="No bill items to apply")

    sup = db.query(models.Supplier).get(int(supplier_id)) if supplier_id else None
    updated = 0
    created = 0
    bill_total = 0.0

    for it in items:
        name = str(it.get("name") or "").strip()
        qty = float(it.get("qty") or 0)
        if not name or qty <= 0:
            continue
        rate = float(it.get("purchase_rate") or 0)
        mrp = float(it.get("mrp") or 0)
        sell = float(it.get("sell_price") or 0) or mrp or rate
        unit = str(it.get("unit") or "pcs").strip() or "pcs"

        prod = db.query(models.Product).filter(models.Product.name.ilike(name)).first()
        if prod:
            prod.stock_qty = round(float(prod.stock_qty or 0) + qty, 3)
            if rate > 0:
                prod.cost_price = rate
            if mrp > 0:
                prod.mrp = mrp
            if sell > 0:
                prod.sell_price = sell
            updated += 1
        else:
            prod = models.Product(
                name=name,
                unit=unit,
                cost_price=rate,
                mrp=mrp or sell,
                sell_price=sell,
                gst_percent=0,
                stock_qty=qty,
                reorder_level=5,
                active=True,
            )
            db.add(prod)
            db.flush()
            created += 1

        line_cost = round(qty * rate, 2)
        bill_total += line_cost
        db.add(models.StockMovement(
            product_id=prod.id,
            change_qty=qty,
            movement_type="purchase",
            reference=invoice_no or (sup.name if sup else "supplier-bill-photo"),
            note=f"Supplier bill photo ({sup.name if sup else 'Supplier'})",
            created_by=user.id,
        ))
        db.add(models.PurchaseRecord(
            product_id=prod.id,
            supplier_name=sup.name if sup else "Supplier",
            qty=qty,
            purchase_rate=rate,
            total_cost=line_cost,
            invoice_no=invoice_no or None,
            note="Scanned from supplier bill image",
            created_by=user.id,
        ))

    if sup and bill_total > 0:
        db.add(models.SupplierTransaction(
            supplier_id=sup.id,
            amount=round(bill_total, 2),
            txn_type="bill",
            invoice_no=invoice_no or None,
            note=f"Bill photo ({created} new, {updated} restocked)",
            created_by=user.id,
        ))

    db.commit()
    return {
        "created": created,
        "updated": updated,
        "bill_total": round(bill_total, 2),
        "message": f"Stock updated from bill! {updated} products restocked, {created} new products added (Total ₹{bill_total:.2f}).",
    }
