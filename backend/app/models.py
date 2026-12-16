from datetime import datetime
from sqlalchemy import Column, Integer, String, Float, DateTime, ForeignKey, Boolean, Enum, Text
from sqlalchemy.orm import relationship
from .db import Base
import enum


class Role(str, enum.Enum):
    admin = "admin"
    cashier = "cashier"


class User(Base):
    __tablename__ = "users"
    id = Column(Integer, primary_key=True, index=True)
    name = Column(String(100), nullable=False)
    username = Column(String(50), unique=True, index=True, nullable=False)
    password_hash = Column(String(255), nullable=False)
    role = Column(Enum(Role), default=Role.cashier, nullable=False)
    active = Column(Boolean, default=True)
    created_at = Column(DateTime, default=datetime.utcnow)


class Category(Base):
    __tablename__ = "categories"
    id = Column(Integer, primary_key=True)
    name = Column(String(100), unique=True, nullable=False)
    products = relationship("Product", back_populates="category")


class Product(Base):
    __tablename__ = "products"
    id = Column(Integer, primary_key=True, index=True)
    name = Column(String(150), nullable=False, index=True)
    tamil_name = Column(String(150), nullable=True)
    image_url = Column(Text, nullable=True)
    barcode = Column(String(64), unique=True, index=True, nullable=True)
    category_id = Column(Integer, ForeignKey("categories.id"), nullable=True)
    unit = Column(String(20), default="pcs")
    cost_price = Column(Float, default=0)
    mrp = Column(Float, default=0)
    sell_price = Column(Float, default=0)
    gst_percent = Column(Float, default=0)
    stock_qty = Column(Float, default=0)
    reorder_level = Column(Float, default=5)
    active = Column(Boolean, default=True)
    created_at = Column(DateTime, default=datetime.utcnow)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)

    category = relationship("Category", back_populates="products")


class StockMovement(Base):
    __tablename__ = "stock_movements"
    id = Column(Integer, primary_key=True)
    product_id = Column(Integer, ForeignKey("products.id"), nullable=False, index=True)
    change_qty = Column(Float, nullable=False)  # +in, -out
    movement_type = Column(String(30), nullable=False)  # purchase, sale, adjustment, return
    reference = Column(String(100), nullable=True)
    note = Column(Text, nullable=True)
    created_by = Column(Integer, ForeignKey("users.id"), nullable=True)
    created_at = Column(DateTime, default=datetime.utcnow)

    product = relationship("Product")
    user = relationship("User")


class Sale(Base):
    __tablename__ = "sales"
    id = Column(Integer, primary_key=True, index=True)
    bill_no = Column(String(40), unique=True, index=True, nullable=False)
    customer_name = Column(String(120), nullable=True)
    customer_phone = Column(String(30), nullable=True)
    subtotal = Column(Float, default=0)
    discount = Column(Float, default=0)
    tax = Column(Float, default=0)
    total = Column(Float, default=0)
    paid_amount = Column(Float, default=0)
    payment_mode = Column(String(30), default="cash")  # cash, upi, card, credit, split
    cash_amount = Column(Float, default=0)
    upi_amount = Column(Float, default=0)
    card_amount = Column(Float, default=0)
    credit_amount = Column(Float, default=0)
    status = Column(String(20), default="paid")  # paid, due, cancelled
    created_by = Column(Integer, ForeignKey("users.id"), nullable=True)
    created_at = Column(DateTime, default=datetime.utcnow)

    items = relationship("SaleItem", back_populates="sale", cascade="all, delete-orphan")
    user = relationship("User")


class SaleItem(Base):
    __tablename__ = "sale_items"
    id = Column(Integer, primary_key=True)
    sale_id = Column(Integer, ForeignKey("sales.id"), nullable=False, index=True)
    product_id = Column(Integer, ForeignKey("products.id"), nullable=False)
    product_name = Column(String(150), nullable=False)
    tamil_name = Column(String(150), nullable=True)
    barcode = Column(String(64), nullable=True)
    qty = Column(Float, nullable=False)
    mrp = Column(Float, default=0)
    unit_price = Column(Float, nullable=False)
    gst_percent = Column(Float, default=0)
    line_total = Column(Float, nullable=False)

    sale = relationship("Sale", back_populates="items")
    product = relationship("Product")


class Expense(Base):
    __tablename__ = "expenses"
    id = Column(Integer, primary_key=True)
    category = Column(String(80), nullable=False)
    amount = Column(Float, nullable=False)
    note = Column(Text, nullable=True)
    incurred_on = Column(DateTime, default=datetime.utcnow)
    created_by = Column(Integer, ForeignKey("users.id"), nullable=True)
    created_at = Column(DateTime, default=datetime.utcnow)


class Customer(Base):
    __tablename__ = "customers"
    id = Column(Integer, primary_key=True, index=True)
    name = Column(String(120), nullable=False)
    phone = Column(String(30), unique=True, index=True, nullable=False)
    total_spent = Column(Float, default=0)
    visit_count = Column(Integer, default=0)
    whatsapp_opt_in = Column(Boolean, default=True)
    last_visit_at = Column(DateTime, nullable=True)
    created_at = Column(DateTime, default=datetime.utcnow)


class CreditTransaction(Base):
    __tablename__ = "credit_transactions"
    id = Column(Integer, primary_key=True, index=True)
    customer_id = Column(Integer, ForeignKey("customers.id"), nullable=False, index=True)
    amount = Column(Float, nullable=False)  # +due added, -payment received
    txn_type = Column(String(20), nullable=False)  # credit_sale, payment
    reference = Column(String(80), nullable=True)
    note = Column(Text, nullable=True)
    created_by = Column(Integer, ForeignKey("users.id"), nullable=True)
    created_at = Column(DateTime, default=datetime.utcnow)

    customer = relationship("Customer")


class EvolutionConfig(Base):
    __tablename__ = "evolution_config"
    id = Column(Integer, primary_key=True)
    api_url = Column(String(255), default="http://localhost:8080", nullable=False)
    api_key = Column(Text, default="", nullable=False)
    instance_name = Column(String(100), default="vk_malligai", nullable=False)
    upi_id = Column(String(120), default="", nullable=False)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)


class ExpiryBatch(Base):
    __tablename__ = "expiry_batches"
    id = Column(Integer, primary_key=True, index=True)
    product_id = Column(Integer, ForeignKey("products.id"), nullable=False, index=True)
    batch_no = Column(String(80), nullable=True)
    qty = Column(Float, nullable=False)
    expiry_date = Column(DateTime, nullable=False, index=True)
    note = Column(Text, nullable=True)
    created_at = Column(DateTime, default=datetime.utcnow)

    product = relationship("Product")


class WhatsAppSettings(Base):
    __tablename__ = "whatsapp_settings"
    id = Column(Integer, primary_key=True)
    store_name = Column(String(150), default="VK Malligai Kadai", nullable=False)
    owner_phone = Column(String(30), default="", nullable=False)
    provider = Column(String(30), default="demo", nullable=False)  # demo, meta_cloud
    api_token = Column(Text, default="", nullable=False)
    phone_number_id = Column(String(80), default="", nullable=False)
    enable_purchase_greeting = Column(Boolean, default=True, nullable=False)
    enable_low_stock_alert = Column(Boolean, default=True, nullable=False)
    greeting_template = Column(
        Text,
        default=(
            "Thank you for shopping at {store_name}, {customer_name}! 🙏\n"
            "Bill No: {bill_no}\n"
            "Items: {items_count} | Total Paid: ₹{total}\n"
            "Visit us again for fresh groceries & daily offers!"
        ),
        nullable=False,
    )
    low_stock_template = Column(
        Text,
        default=(
            "⚠️ LOW STOCK ALERT - {store_name}\n"
            "Product: {product_name}\n"
            "Remaining Stock: {stock_qty} {unit} (Reorder Level: {reorder_level} {unit})\n"
            "Please restock soon."
        ),
        nullable=False,
    )
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)


class WhatsAppLog(Base):
    __tablename__ = "whatsapp_logs"
    id = Column(Integer, primary_key=True, index=True)
    recipient_phone = Column(String(30), nullable=False, index=True)
    recipient_name = Column(String(120), nullable=True)
    message_type = Column(String(40), nullable=False, index=True)  # purchase_greeting, special_offer, low_stock_alert, test
    message_body = Column(Text, nullable=False)
    status = Column(String(20), default="simulated", nullable=False)  # sent, simulated, failed
    provider = Column(String(30), default="demo", nullable=False)
    error_message = Column(Text, nullable=True)
    reference = Column(String(100), nullable=True, index=True)
    created_at = Column(DateTime, default=datetime.utcnow)


class BotAutoReply(Base):
    __tablename__ = "bot_auto_replies"
    id = Column(Integer, primary_key=True, index=True)
    keywords = Column(String(255), nullable=False)  # comma-separated, e.g. "offer, discount, deal"
    reply_text = Column(Text, nullable=False)
    active = Column(Boolean, default=True, nullable=False)
    created_at = Column(DateTime, default=datetime.utcnow)


class OfferCampaign(Base):
    __tablename__ = "offer_campaigns"
    id = Column(Integer, primary_key=True, index=True)
    title = Column(String(150), nullable=False)
    message = Column(Text, nullable=False)
    target_audience = Column(String(30), default="opt_in", nullable=False)  # opt_in, all, vip
    sent_count = Column(Integer, default=0)
    failed_count = Column(Integer, default=0)
    created_by = Column(Integer, ForeignKey("users.id"), nullable=True)
    created_at = Column(DateTime, default=datetime.utcnow)


class PurchaseRecord(Base):
    __tablename__ = "purchase_records"
    id = Column(Integer, primary_key=True, index=True)
    product_id = Column(Integer, ForeignKey("products.id"), nullable=False, index=True)
    supplier_name = Column(String(120), nullable=True)
    qty = Column(Float, nullable=False)
    purchase_rate = Column(Float, nullable=False)
    total_cost = Column(Float, nullable=False)
    invoice_no = Column(String(80), nullable=True)
    note = Column(Text, nullable=True)
    created_by = Column(Integer, ForeignKey("users.id"), nullable=True)
    created_at = Column(DateTime, default=datetime.utcnow)

    product = relationship("Product")


class DailyClosing(Base):
    __tablename__ = "daily_closings"
    id = Column(Integer, primary_key=True, index=True)
    closing_date = Column(String(10), unique=True, index=True, nullable=False)  # YYYY-MM-DD
    opening_cash = Column(Float, default=0)
    expected_cash = Column(Float, default=0)
    actual_cash = Column(Float, default=0)
    difference = Column(Float, default=0)
    note = Column(Text, nullable=True)
    closed_by = Column(Integer, ForeignKey("users.id"), nullable=True)
    created_at = Column(DateTime, default=datetime.utcnow)

    user = relationship("User")


class Supplier(Base):
    __tablename__ = "suppliers"
    id = Column(Integer, primary_key=True, index=True)
    name = Column(String(150), unique=True, index=True, nullable=False)
    phone = Column(String(30), nullable=True)
    gstin = Column(String(30), nullable=True)
    address = Column(Text, nullable=True)
    note = Column(Text, nullable=True)
    created_at = Column(DateTime, default=datetime.utcnow)


class SupplierTransaction(Base):
    __tablename__ = "supplier_transactions"
    id = Column(Integer, primary_key=True, index=True)
    supplier_id = Column(Integer, ForeignKey("suppliers.id"), nullable=False, index=True)
    amount = Column(Float, nullable=False)  # +bill, -payment
    txn_type = Column(String(20), nullable=False)  # bill, payment
    invoice_no = Column(String(80), nullable=True)
    note = Column(Text, nullable=True)
    created_by = Column(Integer, ForeignKey("users.id"), nullable=True)
    created_at = Column(DateTime, default=datetime.utcnow)

    supplier = relationship("Supplier")


class StoreSettings(Base):
    __tablename__ = "store_settings"
    id = Column(Integer, primary_key=True)
    store_name = Column(String(150), default="VK Malligai Kadai", nullable=False)
    store_name_tamil = Column(String(150), default="வி.கே. மளிகை கடை", nullable=False)
    tagline = Column(String(150), default="Department Store & Groceries", nullable=False)
    address = Column(Text, default="", nullable=False)
    phone = Column(String(40), default="", nullable=False)
    gstin = Column(String(40), default="", nullable=False)
    upi_id = Column(String(120), default="", nullable=False)
    receipt_footer = Column(String(255), default="Thank you for shopping with us! Visit again.", nullable=False)
    site_url = Column(String(255), default="", nullable=False)
    shop_open_hour = Column(Integer, default=7, nullable=False)
    shop_close_hour = Column(Integer, default=22, nullable=False)
    delivery_fee = Column(Float, default=0.0, nullable=False)
    free_delivery_min = Column(Float, default=500.0, nullable=False)
    bot_enabled = Column(Boolean, default=True, nullable=False)
    bot_welcome_text = Column(
        Text,
        default="🙏 Welcome to {store_name}! / வணக்கம்!\nHow can we help you today?\n\nPlease choose your language / மொழியைத் தேர்ந்தெடுக்கவும்:\n*1* — English\n*2* — தமிழ் (Tamil)",
        nullable=False,
    )
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)


class DeliveryOrder(Base):
    __tablename__ = "delivery_orders"
    id = Column(Integer, primary_key=True, index=True)
    tracking_code = Column(String(40), unique=True, index=True, nullable=False)
    sale_id = Column(Integer, ForeignKey("sales.id"), nullable=True)
    customer_name = Column(String(120), nullable=False)
    customer_phone = Column(String(30), nullable=False)
    delivery_address = Column(Text, nullable=False)
    landmark = Column(String(150), default="", nullable=False)
    items_summary = Column(Text, default="", nullable=False)
    total_amount = Column(Float, default=0)
    delivery_fee = Column(Float, default=0)
    payment_status = Column(String(30), default="cod", nullable=False)  # cod, paid, upi_pending
    driver_name = Column(String(100), default="", nullable=False)
    driver_phone = Column(String(30), default="", nullable=False)
    status = Column(String(30), default="placed", nullable=False)  # placed, packed, out_for_delivery, delivered, cancelled
    note = Column(Text, default="", nullable=False)
    created_at = Column(DateTime, default=datetime.utcnow)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)
    delivered_at = Column(DateTime, nullable=True)
