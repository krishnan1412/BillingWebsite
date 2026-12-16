import sys
from pathlib import Path
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from fastapi.responses import FileResponse
from sqlalchemy import inspect, text
from .db import Base, engine, SessionLocal
from . import models
from .auth import hash_password
from .routers import auth, products, stock, sales, accounts, customers, whatsapp, backup, suppliers, settings, deliveries

app = FastAPI(title="VK Malligai Kadai API")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.middleware("http")
async def add_security_headers(request, call_next):
    response = await call_next(request)
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["X-Frame-Options"] = "DENY"
    response.headers["Referrer-Policy"] = "strict-origin-when-cross-origin"
    response.headers["X-XSS-Protection"] = "1; mode=block"
    return response

app.include_router(auth.router)
app.include_router(products.router)
app.include_router(stock.router)
app.include_router(sales.router)
app.include_router(accounts.router)
app.include_router(customers.router)
app.include_router(whatsapp.router)
app.include_router(backup.router)
app.include_router(suppliers.router)
app.include_router(settings.router)
app.include_router(deliveries.router)


@app.on_event("startup")
def on_startup():
    Base.metadata.create_all(bind=engine)
    # Safe column migration for existing databases
    inspector = inspect(engine)
    with engine.begin() as conn:
        prod_cols = {c["name"] for c in inspector.get_columns("products")}
        if "tamil_name" not in prod_cols:
            conn.execute(text("ALTER TABLE products ADD COLUMN tamil_name VARCHAR(150)"))
        if "mrp" not in prod_cols:
            conn.execute(text("ALTER TABLE products ADD COLUMN mrp FLOAT DEFAULT 0"))
        if "image_url" not in prod_cols:
            conn.execute(text("ALTER TABLE products ADD COLUMN image_url TEXT"))
        si_cols = {c["name"] for c in inspector.get_columns("sale_items")}
        if "tamil_name" not in si_cols:
            conn.execute(text("ALTER TABLE sale_items ADD COLUMN tamil_name VARCHAR(150)"))
        if "mrp" not in si_cols:
            conn.execute(text("ALTER TABLE sale_items ADD COLUMN mrp FLOAT DEFAULT 0"))
        sale_cols = {c["name"] for c in inspector.get_columns("sales")}
        for col in ("cash_amount", "upi_amount", "card_amount", "credit_amount"):
            if col not in sale_cols:
                conn.execute(text(f"ALTER TABLE sales ADD COLUMN {col} FLOAT DEFAULT 0"))
        if "store_settings" in inspector.get_table_names():
            ss_cols = {c["name"] for c in inspector.get_columns("store_settings")}
            if "site_url" not in ss_cols:
                conn.execute(text("ALTER TABLE store_settings ADD COLUMN site_url VARCHAR(255) DEFAULT ''"))
            if "shop_open_hour" not in ss_cols:
                conn.execute(text("ALTER TABLE store_settings ADD COLUMN shop_open_hour INTEGER DEFAULT 7"))
            if "shop_close_hour" not in ss_cols:
                conn.execute(text("ALTER TABLE store_settings ADD COLUMN shop_close_hour INTEGER DEFAULT 22"))
            if "delivery_fee" not in ss_cols:
                conn.execute(text("ALTER TABLE store_settings ADD COLUMN delivery_fee FLOAT DEFAULT 0"))
            if "free_delivery_min" not in ss_cols:
                conn.execute(text("ALTER TABLE store_settings ADD COLUMN free_delivery_min FLOAT DEFAULT 500"))
            if "bot_enabled" not in ss_cols:
                conn.execute(text("ALTER TABLE store_settings ADD COLUMN bot_enabled BOOLEAN DEFAULT 1"))
            if "bot_welcome_text" not in ss_cols:
                conn.execute(text("ALTER TABLE store_settings ADD COLUMN bot_welcome_text TEXT DEFAULT ''"))

    db = SessionLocal()
    try:
        if not db.query(models.User).filter(models.User.username == "admin").first():
            db.add(models.User(name="Administrator", username="admin", password_hash=hash_password("admin123"), role=models.Role.admin))
            db.commit()
        if not db.query(models.WhatsAppSettings).first():
            db.add(models.WhatsAppSettings())
            db.commit()
        if not db.query(models.StoreSettings).first():
            db.add(models.StoreSettings())
            db.commit()
    finally:
        db.close()


@app.get("/api/health")
def health():
    return {"message": "VK Malligai Kadai API running"}


_MEIPASS = getattr(sys, "_MEIPASS", None)
FRONTEND_DIST = (Path(_MEIPASS) / "frontend" / "dist") if _MEIPASS else (Path(__file__).resolve().parent.parent.parent / "frontend" / "dist")
if FRONTEND_DIST.exists():
    app.mount("/assets", StaticFiles(directory=str(FRONTEND_DIST / "assets")), name="assets")

    @app.get("/{full_path:path}")
    def serve_spa(full_path: str):
        candidate = FRONTEND_DIST / full_path
        if full_path and candidate.exists() and candidate.is_file():
            return FileResponse(str(candidate))
        return FileResponse(str(FRONTEND_DIST / "index.html"))
else:
    @app.get("/")
    def root():
        return {"message": "VK Malligai Kadai API running"}
