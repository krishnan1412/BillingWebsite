from datetime import datetime, timedelta
from typing import Optional
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session
from sqlalchemy import func
from ..db import get_db
from .. import models, schemas
from ..auth import get_current_user

router = APIRouter(prefix="/api/accounts", tags=["accounts"])


@router.get("/dashboard", response_model=schemas.DashboardSummary)
def dashboard(db: Session = Depends(get_db), _=Depends(get_current_user)):
    now = datetime.utcnow()
    start_today = datetime(now.year, now.month, now.day)
    start_month = datetime(now.year, now.month, 1)

    today_sales = db.query(func.coalesce(func.sum(models.Sale.total), 0.0)).filter(models.Sale.created_at >= start_today, models.Sale.status != "cancelled").scalar() or 0.0
    today_bills = db.query(func.count(models.Sale.id)).filter(models.Sale.created_at >= start_today, models.Sale.status != "cancelled").scalar() or 0
    month_sales = db.query(func.coalesce(func.sum(models.Sale.total), 0.0)).filter(models.Sale.created_at >= start_month, models.Sale.status != "cancelled").scalar() or 0.0
    month_expenses = db.query(func.coalesce(func.sum(models.Expense.amount), 0.0)).filter(models.Expense.incurred_on >= start_month).scalar() or 0.0
    low_stock_count = db.query(func.count(models.Product.id)).filter(models.Product.active == True, models.Product.stock_qty <= models.Product.reorder_level).scalar() or 0
    total_products = db.query(func.count(models.Product.id)).filter(models.Product.active == True).scalar() or 0

    # rough profit estimate: sum((sell-cost)*qty) for month sales
    month_profit = 0.0
    rows = (
        db.query(models.SaleItem.qty, models.SaleItem.unit_price, models.Product.cost_price)
        .join(models.Sale, models.Sale.id == models.SaleItem.sale_id)
        .join(models.Product, models.Product.id == models.SaleItem.product_id)
        .filter(models.Sale.created_at >= start_month, models.Sale.status != "cancelled")
        .all()
    )
    for qty, sell, cost in rows:
        month_profit += ((sell or 0) - (cost or 0)) * (qty or 0)

    return {
        "today_sales": round(today_sales, 2),
        "today_bills": today_bills,
        "month_sales": round(month_sales, 2),
        "low_stock_count": low_stock_count,
        "total_products": total_products,
        "month_expenses": round(month_expenses, 2),
        "month_profit_estimate": round(month_profit - month_expenses, 2),
    }


@router.get("/expenses", response_model=list[schemas.ExpenseOut])
def list_expenses(db: Session = Depends(get_db), _=Depends(get_current_user)):
    return db.query(models.Expense).order_by(models.Expense.incurred_on.desc()).limit(200).all()


@router.post("/expenses", response_model=schemas.ExpenseOut)
def add_expense(payload: schemas.ExpenseIn, db: Session = Depends(get_db), user=Depends(get_current_user)):
    data = payload.model_dump()
    if not data.get("incurred_on"):
        data["incurred_on"] = datetime.utcnow()
    obj = models.Expense(**data, created_by=user.id)
    db.add(obj)
    db.commit()
    db.refresh(obj)
    return obj


@router.get("/top-products", response_model=list[schemas.TopProductOut])
def top_products(limit: int = 15, db: Session = Depends(get_db), _=Depends(get_current_user)):
    rows = (
        db.query(
            models.Product.id,
            models.Product.name,
            models.Product.barcode,
            models.Product.stock_qty,
            models.Product.cost_price,
            func.coalesce(func.sum(models.SaleItem.qty), 0.0).label("total_qty_sold"),
            func.coalesce(func.sum(models.SaleItem.line_total), 0.0).label("total_revenue"),
            func.coalesce(func.sum((models.SaleItem.unit_price - models.Product.cost_price) * models.SaleItem.qty), 0.0).label("est_profit"),
        )
        .join(models.SaleItem, models.SaleItem.product_id == models.Product.id)
        .join(models.Sale, models.Sale.id == models.SaleItem.sale_id)
        .filter(models.Sale.status != "cancelled")
        .group_by(models.Product.id)
        .order_by(func.sum(models.SaleItem.qty).desc())
        .limit(limit)
        .all()
    )
    return [
        schemas.TopProductOut(
            product_id=r.id,
            product_name=r.name,
            barcode=r.barcode,
            total_qty_sold=round(r.total_qty_sold or 0.0, 2),
            total_revenue=round(r.total_revenue or 0.0, 2),
            est_profit=round(r.est_profit or 0.0, 2),
            current_stock=round(r.stock_qty or 0.0, 2),
            latest_purchase_rate=round(r.cost_price or 0.0, 2),
        )
        for r in rows
    ]


@router.get("/gst-report")
def gst_report(db: Session = Depends(get_db), _=Depends(get_current_user)):
    now = datetime.utcnow()
    start_month = datetime(now.year, now.month, 1)
    rows = (
        db.query(
            models.SaleItem.gst_percent,
            func.coalesce(func.sum(models.SaleItem.qty * models.SaleItem.unit_price), 0.0).label("taxable"),
            func.coalesce(func.sum(models.SaleItem.line_total), 0.0).label("gross"),
            func.count(models.SaleItem.id).label("items_count"),
        )
        .join(models.Sale, models.Sale.id == models.SaleItem.sale_id)
        .filter(models.Sale.created_at >= start_month, models.Sale.status != "cancelled")
        .group_by(models.SaleItem.gst_percent)
        .order_by(models.SaleItem.gst_percent.asc())
        .all()
    )
    out = []
    for r in rows:
        taxable = round(r.taxable or 0.0, 2)
        gross = round(r.gross or 0.0, 2)
        total_tax = round(max(0.0, gross - taxable), 2)
        half = round(total_tax / 2.0, 2)
        out.append({
            "gst_percent": r.gst_percent or 0.0,
            "items_count": r.items_count,
            "taxable_value": taxable,
            "cgst": half,
            "sgst": half,
            "total_tax": total_tax,
            "gross_total": gross,
        })
    return out


def _sale_payment_split(s: models.Sale):
    mode = (s.payment_mode or "cash").lower()
    if mode == "split" or ((s.cash_amount or 0) + (s.upi_amount or 0) + (s.card_amount or 0) + (s.credit_amount or 0)) > 0:
        return (
            float(s.cash_amount or 0),
            float(s.upi_amount or 0),
            float(s.card_amount or 0),
            float(s.credit_amount or 0),
        )
    tot = float(s.total or 0)
    if mode == "upi":
        return (0.0, tot, 0.0, 0.0)
    if mode == "card":
        return (0.0, 0.0, tot, 0.0)
    if mode == "credit":
        paid = float(s.paid_amount or 0)
        return (paid, 0.0, 0.0, max(0.0, tot - paid))
    return (tot, 0.0, 0.0, 0.0)


@router.get("/daily-revenue", response_model=list[schemas.DailyRevenueRow])
def daily_revenue(
    days: int = 30,
    start_date: Optional[str] = None,
    end_date: Optional[str] = None,
    db: Session = Depends(get_db),
    _=Depends(get_current_user),
):
    now = datetime.utcnow()
    if start_date:
        start_dt = datetime.strptime(start_date[:10], "%Y-%m-%d")
    else:
        start_dt = datetime(now.year, now.month, now.day) - timedelta(days=max(1, days) - 1)
    if end_date:
        end_dt = datetime.strptime(end_date[:10], "%Y-%m-%d") + timedelta(days=1)
    else:
        end_dt = datetime(now.year, now.month, now.day) + timedelta(days=1)

    buckets = {}
    cur = start_dt
    while cur < end_dt:
        key = cur.strftime("%Y-%m-%d")
        buckets[key] = {
            "date": key,
            "bills": 0,
            "gross_sales": 0.0,
            "discounts": 0.0,
            "tax": 0.0,
            "cash": 0.0,
            "upi": 0.0,
            "card": 0.0,
            "credit": 0.0,
            "expenses": 0.0,
            "margin": 0.0,
        }
        cur += timedelta(days=1)

    sales = (
        db.query(models.Sale)
        .filter(models.Sale.created_at >= start_dt, models.Sale.created_at < end_dt, models.Sale.status != "cancelled")
        .all()
    )
    for s in sales:
        key = s.created_at.strftime("%Y-%m-%d")
        if key not in buckets:
            continue
        b = buckets[key]
        b["bills"] += 1
        b["gross_sales"] += float(s.total or 0)
        b["discounts"] += float(s.discount or 0)
        b["tax"] += float(s.tax or 0)
        c, u, cd, cr = _sale_payment_split(s)
        b["cash"] += c
        b["upi"] += u
        b["card"] += cd
        b["credit"] += cr

    item_rows = (
        db.query(models.Sale.created_at, models.SaleItem.qty, models.SaleItem.unit_price, models.Product.cost_price)
        .join(models.Sale, models.Sale.id == models.SaleItem.sale_id)
        .join(models.Product, models.Product.id == models.SaleItem.product_id)
        .filter(models.Sale.created_at >= start_dt, models.Sale.created_at < end_dt, models.Sale.status != "cancelled")
        .all()
    )
    for created_at, qty, sell, cost in item_rows:
        key = created_at.strftime("%Y-%m-%d")
        if key in buckets:
            buckets[key]["margin"] += ((sell or 0) - (cost or 0)) * (qty or 0)

    exps = (
        db.query(models.Expense)
        .filter(models.Expense.incurred_on >= start_dt, models.Expense.incurred_on < end_dt)
        .all()
    )
    for e in exps:
        dt = e.incurred_on or e.created_at
        key = dt.strftime("%Y-%m-%d")
        if key in buckets:
            buckets[key]["expenses"] += float(e.amount or 0)

    result = []
    for key in sorted(buckets.keys(), reverse=True):
        b = buckets[key]
        result.append(schemas.DailyRevenueRow(
            date=b["date"],
            bills=b["bills"],
            gross_sales=round(b["gross_sales"], 2),
            discounts=round(b["discounts"], 2),
            tax=round(b["tax"], 2),
            cash=round(b["cash"], 2),
            upi=round(b["upi"], 2),
            card=round(b["card"], 2),
            credit=round(b["credit"], 2),
            expenses=round(b["expenses"], 2),
            est_profit=round(b["margin"] - b["expenses"], 2),
        ))
    return result


@router.get("/eod-closing", response_model=list[schemas.DailyClosingOut])
def list_eod_closings(limit: int = 30, db: Session = Depends(get_db), _=Depends(get_current_user)):
    rows = db.query(models.DailyClosing).order_by(models.DailyClosing.closing_date.desc()).limit(limit).all()
    return [
        schemas.DailyClosingOut(
            id=r.id,
            closing_date=r.closing_date,
            opening_cash=round(r.opening_cash or 0, 2),
            expected_cash=round(r.expected_cash or 0, 2),
            actual_cash=round(r.actual_cash or 0, 2),
            difference=round(r.difference or 0, 2),
            note=r.note,
            closed_by_name=r.user.name if r.user else None,
            created_at=r.created_at,
        )
        for r in rows
    ]


@router.post("/eod-closing", response_model=schemas.DailyClosingOut)
def save_eod_closing(payload: schemas.DailyClosingIn, db: Session = Depends(get_db), user=Depends(get_current_user)):
    cdate = (payload.closing_date or datetime.utcnow().strftime("%Y-%m-%d"))[:10]
    start_dt = datetime.strptime(cdate, "%Y-%m-%d")
    end_dt = start_dt + timedelta(days=1)

    sales = (
        db.query(models.Sale)
        .filter(models.Sale.created_at >= start_dt, models.Sale.created_at < end_dt, models.Sale.status != "cancelled")
        .all()
    )
    cash_sales = sum(_sale_payment_split(s)[0] for s in sales)
    day_expenses = (
        db.query(func.coalesce(func.sum(models.Expense.amount), 0.0))
        .filter(models.Expense.incurred_on >= start_dt, models.Expense.incurred_on < end_dt)
        .scalar()
        or 0.0
    )
    expected_cash = round(float(payload.opening_cash or 0) + cash_sales - float(day_expenses), 2)
    actual_cash = round(float(payload.actual_cash or 0), 2)
    diff = round(actual_cash - expected_cash, 2)

    obj = db.query(models.DailyClosing).filter(models.DailyClosing.closing_date == cdate).first()
    if obj:
        obj.opening_cash = payload.opening_cash
        obj.expected_cash = expected_cash
        obj.actual_cash = actual_cash
        obj.difference = diff
        obj.note = payload.note
        obj.closed_by = user.id
    else:
        obj = models.DailyClosing(
            closing_date=cdate,
            opening_cash=payload.opening_cash,
            expected_cash=expected_cash,
            actual_cash=actual_cash,
            difference=diff,
            note=payload.note,
            closed_by=user.id,
        )
        db.add(obj)
    db.commit()
    db.refresh(obj)
    return schemas.DailyClosingOut(
        id=obj.id,
        closing_date=obj.closing_date,
        opening_cash=round(obj.opening_cash or 0, 2),
        expected_cash=round(obj.expected_cash or 0, 2),
        actual_cash=round(obj.actual_cash or 0, 2),
        difference=round(obj.difference or 0, 2),
        note=obj.note,
        closed_by_name=user.name,
        created_at=obj.created_at,
    )


@router.get("/cashier-collection", response_model=list[schemas.CashierCollectionRow])
def cashier_collection(date: Optional[str] = None, db: Session = Depends(get_db), _=Depends(get_current_user)):
    cdate = (date or datetime.utcnow().strftime("%Y-%m-%d"))[:10]
    start_dt = datetime.strptime(cdate, "%Y-%m-%d")
    end_dt = start_dt + timedelta(days=1)

    sales = (
        db.query(models.Sale)
        .filter(models.Sale.created_at >= start_dt, models.Sale.created_at < end_dt, models.Sale.status != "cancelled")
        .all()
    )
    by_user = {}
    for s in sales:
        uid = s.created_by
        name = s.user.name if s.user else "Unknown"
        if uid not in by_user:
            by_user[uid] = {"user_id": uid, "cashier_name": name, "bills": 0, "total_sales": 0.0, "cash": 0.0, "upi": 0.0, "card": 0.0, "credit": 0.0}
        b = by_user[uid]
        b["bills"] += 1
        b["total_sales"] += float(s.total or 0)
        c, u, cd, cr = _sale_payment_split(s)
        b["cash"] += c
        b["upi"] += u
        b["card"] += cd
        b["credit"] += cr

    return [
        schemas.CashierCollectionRow(
            user_id=v["user_id"],
            cashier_name=v["cashier_name"],
            bills=v["bills"],
            total_sales=round(v["total_sales"], 2),
            cash=round(v["cash"], 2),
            upi=round(v["upi"], 2),
            card=round(v["card"], 2),
            credit=round(v["credit"], 2),
        )
        for v in sorted(by_user.values(), key=lambda x: x["total_sales"], reverse=True)
    ]


@router.get("/slow-moving", response_model=list[schemas.SlowMovingProductOut])
def slow_moving_products(days: int = 30, limit: int = 30, db: Session = Depends(get_db), _=Depends(get_current_user)):
    since = datetime.utcnow() - timedelta(days=max(1, days))
    products = db.query(models.Product).filter(models.Product.active == True, models.Product.stock_qty > 0).all()

    sold_map = {}
    rows = (
        db.query(
            models.SaleItem.product_id,
            func.coalesce(func.sum(models.SaleItem.qty), 0.0),
            func.max(models.Sale.created_at),
        )
        .join(models.Sale, models.Sale.id == models.SaleItem.sale_id)
        .filter(models.Sale.created_at >= since, models.Sale.status != "cancelled")
        .group_by(models.SaleItem.product_id)
        .all()
    )
    for pid, q, last_dt in rows:
        sold_map[pid] = (float(q or 0), last_dt)

    out = []
    for p in products:
        q_sold, last_dt = sold_map.get(p.id, (0.0, None))
        if q_sold <= 2:
            out.append(schemas.SlowMovingProductOut(
                product_id=p.id,
                product_name=p.name,
                barcode=p.barcode,
                stock_qty=round(p.stock_qty or 0, 2),
                unit=p.unit or "pcs",
                stock_value=round((p.stock_qty or 0) * (p.cost_price or p.sell_price or 0), 2),
                qty_sold_period=round(q_sold, 2),
                last_sold_at=last_dt,
            ))
    out.sort(key=lambda x: (x.qty_sold_period, -x.stock_value))
    return out[:limit]


@router.get("/z-report")
def z_report(date: Optional[str] = None, db: Session = Depends(get_db), _=Depends(get_current_user)):
    target = (date or datetime.utcnow().strftime("%Y-%m-%d")).strip()
    try:
        dt = datetime.strptime(target, "%Y-%m-%d")
    except ValueError:
        raise HTTPException(status_code=400, detail="Invalid date format, use YYYY-MM-DD")
    start_dt = datetime(dt.year, dt.month, dt.day)
    end_dt = start_dt + timedelta(days=1)

    sales = (
        db.query(models.Sale)
        .filter(models.Sale.created_at >= start_dt, models.Sale.created_at < end_dt)
        .all()
    )
    valid_sales = [s for s in sales if s.status != "cancelled"]
    cancelled_count = len(sales) - len(valid_sales)

    gross_sales = sum(float(s.total or 0) for s in valid_sales)
    discounts = sum(float(s.discount or 0) for s in valid_sales)
    tax = sum(float(s.tax or 0) for s in valid_sales)

    cash_total = 0.0
    upi_total = 0.0
    card_total = 0.0
    credit_total = 0.0
    for s in valid_sales:
        if s.payment_mode == "split" or any((s.cash_amount, s.upi_amount, s.card_amount, s.credit_amount)):
            cash_total += float(s.cash_amount or 0)
            upi_total += float(s.upi_amount or 0)
            card_total += float(s.card_amount or 0)
            credit_total += float(s.credit_amount or 0)
        elif s.payment_mode == "cash":
            cash_total += float(s.total or 0)
        elif s.payment_mode == "upi":
            upi_total += float(s.total or 0)
        elif s.payment_mode == "card":
            card_total += float(s.total or 0)
        elif s.payment_mode == "credit":
            credit_total += float(s.total or 0)

    expenses_total = (
        db.query(func.coalesce(func.sum(models.Expense.amount), 0.0))
        .filter(models.Expense.incurred_on >= start_dt, models.Expense.incurred_on < end_dt)
        .scalar()
        or 0.0
    )

    closing = db.query(models.DailyClosing).filter(models.DailyClosing.closing_date == target).first()
    opening_cash = float(closing.opening_cash or 0) if closing else 0.0
    expected_cash = opening_cash + cash_total - float(expenses_total)
    actual_cash = float(closing.actual_cash) if closing else None
    difference = round(actual_cash - expected_cash, 2) if actual_cash is not None else None

    return {
        "date": target,
        "bills_count": len(valid_sales),
        "cancelled_bills": cancelled_count,
        "gross_sales": round(gross_sales, 2),
        "discounts": round(discounts, 2),
        "tax": round(tax, 2),
        "cash": round(cash_total, 2),
        "upi": round(upi_total, 2),
        "card": round(card_total, 2),
        "credit": round(credit_total, 2),
        "expenses": round(float(expenses_total), 2),
        "opening_cash": round(opening_cash, 2),
        "expected_cash": round(expected_cash, 2),
        "actual_cash": round(actual_cash, 2) if actual_cash is not None else None,
        "difference": difference,
        "note": closing.note if closing else "",
    }
