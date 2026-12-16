import csv
import io
import json
import urllib.parse
import urllib.request
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from sqlalchemy.orm import Session
from ..db import get_db
from .. import models, schemas
from ..auth import get_current_user, require_admin

router = APIRouter(prefix="/api/products", tags=["products"])

GROCERY_TA_DICT = {
    "rice": "அரிசி",
    "ponni": "பொன்னி",
    "milk": "பால்",
    "biscuit": "பிஸ்கட்",
    "sugar": "சர்க்கரை",
    "salt": "உப்பு",
    "oil": "எண்ணெய்",
    "dal": "பருப்பு",
    "toor": "துவரம்",
    "urad": "உளுந்து",
    "tea": "டீ தூள்",
    "coffee": "காபி",
    "soap": "சோப்பு",
    "shampoo": "ஷாம்பு",
    "wheat": "கோதுமை",
    "flour": "மாவு",
    "atta": "கோதுமை மாவு",
    "chilli": "மிளகாய்",
    "turmeric": "மஞ்சள்",
    "tamarind": "புளி",
    "onion": "வெங்காயம்",
    "tomato": "தக்காளி",
    "potato": "உருளைக்கிழங்கு",
    "noodles": "நூடுல்ஸ்",
    "butter": "வெண்ணெய்",
    "ghee": "நெய்",
    "curd": "தயிர்",
    "water": "தண்ணீர்",
    "juice": "ஜூஸ்",
}


def _translate_en_to_ta(text: str) -> str:
    clean = (text or "").strip()
    if not clean:
        return ""
    try:
        url = f"https://api.mymemory.translated.net/get?q={urllib.parse.quote(clean)}&langpair=en|ta"
        req = urllib.request.Request(url, headers={"User-Agent": "VK-Malligai-Kadai/1.0"})
        with urllib.request.urlopen(req, timeout=3) as resp:
            data = json.loads(resp.read().decode("utf-8"))
            translated = (data.get("responseData") or {}).get("translatedText") or ""
            if translated and translated.lower() != clean.lower():
                return translated
    except Exception:
        pass
    # Local grocery dictionary fallback
    words = clean.split()
    out = [GROCERY_TA_DICT.get(w.lower(), w) for w in words]
    return " ".join(out)


@router.get("/translate")
def translate_to_tamil(text: str, _=Depends(get_current_user)):
    return {"english": text, "tamil": _translate_en_to_ta(text)}


@router.get("/lookup-external/{barcode}")
def lookup_external_barcode(barcode: str, _=Depends(get_current_user)):
    code = (barcode or "").strip()
    name = ""
    brand = ""
    image_url = ""
    try:
        url = f"https://world.openfoodfacts.org/api/v2/product/{urllib.parse.quote(code)}.json?fields=product_name,brands,quantity,image_front_small_url,image_url"
        req = urllib.request.Request(url, headers={"User-Agent": "VK-Malligai-Kadai/1.0"})
        with urllib.request.urlopen(req, timeout=3) as resp:
            data = json.loads(resp.read().decode("utf-8"))
            if data.get("status") == 1 and data.get("product"):
                prod = data["product"]
                brand = (prod.get("brands") or "").split(",")[0].strip()
                pname = (prod.get("product_name") or "").strip()
                qty = (prod.get("quantity") or "").strip()
                parts = [p for p in [brand, pname, qty] if p and p.lower() not in (pname.lower() if p == brand else "")]
                name = " ".join(parts).strip() or pname
                image_url = (prod.get("image_front_small_url") or prod.get("image_url") or "").strip()
    except Exception:
        pass

    tamil_name = _translate_en_to_ta(name) if name else ""
    return {"barcode": code, "found": bool(name), "name": name, "tamil_name": tamil_name, "image_url": image_url}


def _find_online_image(name: str) -> str:
    q = (name or "").strip()
    if not q:
        return ""
    # 1) Try Open Food Facts product search (great for packaged groceries)
    try:
        url = (
            "https://world.openfoodfacts.org/cgi/search.pl?"
            f"search_terms={urllib.parse.quote(q)}&search_simple=1&action=process&json=1&page_size=5"
        )
        req = urllib.request.Request(url, headers={"User-Agent": "VK-Malligai-Kadai/1.0"})
        with urllib.request.urlopen(req, timeout=3) as resp:
            data = json.loads(resp.read().decode("utf-8"))
            for prod in data.get("products") or []:
                img = (prod.get("image_front_small_url") or prod.get("image_small_url") or prod.get("image_url") or "").strip()
                if img:
                    return img
    except Exception:
        pass
    # 2) Fallback: Wikimedia Commons image search (works for ANY item: Mouse, Pendrive, Rice, Oil, Soap, etc.)
    try:
        wiki_url = (
            "https://commons.wikimedia.org/w/api.php?action=query&generator=search"
            f"&gsrsearch={urllib.parse.quote(q)}&gsrnamespace=6&gsrlimit=6"
            "&prop=imageinfo&iiprop=url|mime&iiurlwidth=400&format=json"
        )
        req = urllib.request.Request(wiki_url, headers={"User-Agent": "VK-Malligai-Kadai/1.0"})
        with urllib.request.urlopen(req, timeout=4) as resp:
            data = json.loads(resp.read().decode("utf-8"))
            pages = (data.get("query") or {}).get("pages") or {}
            for page in pages.values():
                infos = page.get("imageinfo") or []
                if infos:
                    mime = (infos[0].get("mime") or "").lower()
                    thumb = (infos[0].get("thumburl") or infos[0].get("url") or "").strip()
                    if thumb and mime.startswith("image/"):
                        return thumb
    except Exception:
        pass
    return ""


@router.get("/auto-image")
def auto_fetch_product_image(name: str, _=Depends(get_current_user)):
    img = _find_online_image(name)
    return {"found": bool(img), "image_url": img}


@router.post("/auto-fill-images")
def auto_fill_missing_images(db: Session = Depends(get_db), _=Depends(get_current_user)):
    missing = (
        db.query(models.Product)
        .filter((models.Product.image_url == None) | (models.Product.image_url == ""))
        .limit(50)
        .all()
    )
    updated = 0
    for p in missing:
        img = _find_online_image(p.name)
        if img:
            p.image_url = img
            updated += 1
    db.commit()
    return {"updated": updated, "checked": len(missing)}


@router.get("/categories", response_model=list[schemas.CategoryOut])
def list_categories(db: Session = Depends(get_db), _=Depends(get_current_user)):
    return db.query(models.Category).order_by(models.Category.name).all()


@router.post("/categories", response_model=schemas.CategoryOut)
def create_category(payload: schemas.CategoryIn, db: Session = Depends(get_db), _=Depends(require_admin)):
    if db.query(models.Category).filter(models.Category.name == payload.name).first():
        raise HTTPException(status_code=400, detail="Category already exists")
    obj = models.Category(name=payload.name)
    db.add(obj)
    db.commit()
    db.refresh(obj)
    return obj


@router.get("", response_model=list[schemas.ProductOut])
def list_products(q: str = "", db: Session = Depends(get_db), _=Depends(get_current_user)):
    query = db.query(models.Product)
    if q:
        like = f"%{q}%"
        query = query.filter(
            (models.Product.name.ilike(like))
            | (models.Product.tamil_name.ilike(like))
            | (models.Product.barcode.ilike(like))
        )
    return query.order_by(models.Product.name).limit(500).all()


@router.get("/barcode/{barcode}", response_model=schemas.ProductOut)
def get_by_barcode(barcode: str, db: Session = Depends(get_db), _=Depends(get_current_user)):
    p = db.query(models.Product).filter(models.Product.barcode == barcode, models.Product.active == True).first()
    if not p:
        raise HTTPException(status_code=404, detail="Product not found for barcode")
    return p


@router.post("", response_model=schemas.ProductOut)
def create_product(payload: schemas.ProductIn, db: Session = Depends(get_db), _=Depends(get_current_user)):
    if payload.barcode:
        exists = db.query(models.Product).filter(models.Product.barcode == payload.barcode).first()
        if exists:
            raise HTTPException(status_code=400, detail="Barcode already exists")
    p = models.Product(**payload.model_dump())
    db.add(p)
    db.commit()
    db.refresh(p)
    if p.stock_qty:
        db.add(models.StockMovement(product_id=p.id, change_qty=p.stock_qty, movement_type="opening", note="Opening stock"))
        db.commit()
    return p


@router.put("/{product_id}", response_model=schemas.ProductOut)
def update_product(product_id: int, payload: schemas.ProductIn, db: Session = Depends(get_db), _=Depends(get_current_user)):
    p = db.query(models.Product).get(product_id)
    if not p:
        raise HTTPException(status_code=404, detail="Product not found")
    if payload.barcode and payload.barcode != p.barcode:
        exists = db.query(models.Product).filter(models.Product.barcode == payload.barcode, models.Product.id != product_id).first()
        if exists:
            raise HTTPException(status_code=400, detail="Barcode already exists")
    for k, v in payload.model_dump().items():
        setattr(p, k, v)
    db.commit()
    db.refresh(p)
    return p


@router.delete("/{product_id}")
def delete_product(product_id: int, db: Session = Depends(get_db), _=Depends(require_admin)):
    p = db.query(models.Product).get(product_id)
    if not p:
        raise HTTPException(status_code=404, detail="Product not found")
    db.delete(p)
    db.commit()
    return {"ok": True}


class CsvImportIn(BaseModel):
    csv_text: str


def _to_float(val, default=0.0):
    try:
        s = str(val or "").strip()
        return float(s) if s != "" else default
    except Exception:
        return default


@router.post("/import-csv")
def import_products_csv(payload: CsvImportIn, db: Session = Depends(get_db), _=Depends(get_current_user)):
    text_data = (payload.csv_text or "").lstrip("\ufeff").strip()
    if not text_data:
        raise HTTPException(status_code=400, detail="CSV file is empty")

    reader = csv.DictReader(io.StringIO(text_data))
    if not reader.fieldnames:
        raise HTTPException(status_code=400, detail="CSV header row is missing")

    created = 0
    updated = 0
    skipped = 0
    errors = []

    cat_cache = {c.name.lower(): c.id for c in db.query(models.Category).all()}

    for row_idx, raw_row in enumerate(reader, start=2):
        row = {(k or "").strip().lower(): (v or "").strip() for k, v in raw_row.items()}
        name = row.get("name") or row.get("product_name") or ""
        if not name:
            skipped += 1
            errors.append(f"Row {row_idx}: missing name")
            continue

        barcode = row.get("barcode") or None
        cat_name = row.get("category") or ""
        cat_id = None
        if cat_name:
            key = cat_name.lower()
            if key not in cat_cache:
                new_cat = models.Category(name=cat_name)
                db.add(new_cat)
                db.flush()
                cat_cache[key] = new_cat.id
            cat_id = cat_cache[key]

        sell_price = _to_float(row.get("sell_price") or row.get("price"), 0.0)
        mrp = _to_float(row.get("mrp"), sell_price) or sell_price
        cost_price = _to_float(row.get("cost_price") or row.get("purchase_price"), 0.0)
        gst_percent = _to_float(row.get("gst_percent") or row.get("gst"), 0.0)
        stock_qty = _to_float(row.get("stock_qty") or row.get("stock"), 0.0)
        reorder_level = _to_float(row.get("reorder_level"), 5.0)
        unit = row.get("unit") or "pcs"
        tamil_name = row.get("tamil_name") or None

        existing = None
        if barcode:
            existing = db.query(models.Product).filter(models.Product.barcode == barcode).first()
        if not existing:
            existing = db.query(models.Product).filter(models.Product.name == name).first()

        if existing:
            existing.name = name
            if tamil_name:
                existing.tamil_name = tamil_name
            if cat_id is not None:
                existing.category_id = cat_id
            existing.unit = unit
            existing.cost_price = cost_price
            existing.mrp = mrp
            existing.sell_price = sell_price
            existing.gst_percent = gst_percent
            existing.stock_qty = stock_qty
            existing.reorder_level = reorder_level
            existing.active = True
            updated += 1
        else:
            db.add(
                models.Product(
                    name=name,
                    tamil_name=tamil_name,
                    barcode=barcode,
                    category_id=cat_id,
                    unit=unit,
                    cost_price=cost_price,
                    mrp=mrp,
                    sell_price=sell_price,
                    gst_percent=gst_percent,
                    stock_qty=stock_qty,
                    reorder_level=reorder_level,
                    active=True,
                )
            )
            created += 1

    db.commit()
    return {"created": created, "updated": updated, "skipped": skipped, "errors": errors[:15]}
