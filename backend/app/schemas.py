from datetime import datetime
from typing import Optional, List
from pydantic import BaseModel


class Token(BaseModel):
    access_token: str
    token_type: str = "bearer"
    user: dict


class LoginRequest(BaseModel):
    username: str
    password: str


class UserCreate(BaseModel):
    name: str
    username: str
    password: str
    role: str = "cashier"


class UserOut(BaseModel):
    id: int
    name: str
    username: str
    role: str
    active: bool

    class Config:
        from_attributes = True


class CategoryIn(BaseModel):
    name: str


class CategoryOut(CategoryIn):
    id: int

    class Config:
        from_attributes = True


class ProductIn(BaseModel):
    name: str
    tamil_name: Optional[str] = None
    image_url: Optional[str] = None
    barcode: Optional[str] = None
    category_id: Optional[int] = None
    unit: str = "pcs"
    cost_price: float = 0
    mrp: float = 0
    sell_price: float = 0
    gst_percent: float = 0
    stock_qty: float = 0
    reorder_level: float = 5
    active: bool = True


class ProductOut(ProductIn):
    id: int
    created_at: datetime

    class Config:
        from_attributes = True


class StockAdjustIn(BaseModel):
    product_id: int
    change_qty: float
    movement_type: str = "adjustment"
    reference: Optional[str] = None
    note: Optional[str] = None


class StockMovementOut(BaseModel):
    id: int
    product_id: int
    product_name: Optional[str] = None
    product_barcode: Optional[str] = None
    change_qty: float
    movement_type: str
    reference: Optional[str]
    note: Optional[str]
    created_at: datetime

    class Config:
        from_attributes = True


class SaleItemIn(BaseModel):
    product_id: int
    qty: float
    unit_price: Optional[float] = None


class SaleCreate(BaseModel):
    customer_name: Optional[str] = None
    customer_phone: Optional[str] = None
    discount: float = 0
    paid_amount: float = 0
    payment_mode: str = "cash"
    cash_amount: float = 0
    upi_amount: float = 0
    card_amount: float = 0
    credit_amount: float = 0
    items: List[SaleItemIn]


class SaleItemOut(BaseModel):
    id: int
    product_id: int
    product_name: str
    tamil_name: Optional[str] = None
    barcode: Optional[str]
    qty: float
    mrp: float = 0
    unit_price: float
    gst_percent: float
    line_total: float

    class Config:
        from_attributes = True


class SaleOut(BaseModel):
    id: int
    bill_no: str
    customer_name: Optional[str]
    customer_phone: Optional[str]
    subtotal: float
    discount: float
    tax: float
    total: float
    paid_amount: float
    payment_mode: str
    cash_amount: float = 0
    upi_amount: float = 0
    card_amount: float = 0
    credit_amount: float = 0
    status: str
    created_at: datetime
    items: List[SaleItemOut]

    class Config:
        from_attributes = True


class ExpenseIn(BaseModel):
    category: str
    amount: float
    note: Optional[str] = None
    incurred_on: Optional[datetime] = None


class ExpenseOut(ExpenseIn):
    id: int
    created_at: datetime

    class Config:
        from_attributes = True


class DashboardSummary(BaseModel):
    today_sales: float
    today_bills: int
    month_sales: float
    low_stock_count: int
    total_products: int
    month_expenses: float
    month_profit_estimate: float


class CustomerIn(BaseModel):
    name: str
    phone: str
    whatsapp_opt_in: bool = True


class CustomerOut(BaseModel):
    id: int
    name: str
    phone: str
    total_spent: float
    visit_count: int
    whatsapp_opt_in: bool
    last_visit_at: Optional[datetime] = None
    created_at: datetime

    class Config:
        from_attributes = True


class WhatsAppSettingsIn(BaseModel):
    store_name: str = "VK Malligai Kadai"
    owner_phone: str = ""
    provider: str = "demo"
    api_token: str = ""
    phone_number_id: str = ""
    enable_purchase_greeting: bool = True
    enable_low_stock_alert: bool = True
    greeting_template: str
    low_stock_template: str


class WhatsAppSettingsOut(WhatsAppSettingsIn):
    id: int
    updated_at: Optional[datetime] = None

    class Config:
        from_attributes = True


class WhatsAppLogOut(BaseModel):
    id: int
    recipient_phone: str
    recipient_name: Optional[str] = None
    message_type: str
    message_body: str
    status: str
    provider: str
    error_message: Optional[str] = None
    reference: Optional[str] = None
    created_at: datetime

    class Config:
        from_attributes = True


class WhatsAppTestIn(BaseModel):
    phone: str
    message: str


class OfferCampaignIn(BaseModel):
    title: str
    message: str
    target_audience: str = "opt_in"  # opt_in, all, vip


class OfferCampaignOut(BaseModel):
    id: int
    title: str
    message: str
    target_audience: str
    sent_count: int
    failed_count: int
    created_at: datetime

    class Config:
        from_attributes = True


class PurchaseRecordIn(BaseModel):
    product_id: int
    supplier_name: Optional[str] = None
    qty: float
    purchase_rate: float
    invoice_no: Optional[str] = None
    note: Optional[str] = None


class PurchaseRecordOut(BaseModel):
    id: int
    product_id: int
    product_name: Optional[str] = None
    supplier_name: Optional[str] = None
    qty: float
    purchase_rate: float
    total_cost: float
    invoice_no: Optional[str] = None
    note: Optional[str] = None
    created_at: datetime

    class Config:
        from_attributes = True


class TopProductOut(BaseModel):
    product_id: int
    product_name: str
    barcode: Optional[str] = None
    total_qty_sold: float
    total_revenue: float
    est_profit: float
    current_stock: float
    latest_purchase_rate: float


class EvolutionConfigIn(BaseModel):
    api_url: str = "http://localhost:8080"
    api_key: str = ""
    instance_name: str = "vk_malligai"
    upi_id: str = ""


class EvolutionConfigOut(EvolutionConfigIn):
    id: int

    class Config:
        from_attributes = True


class CreditPaymentIn(BaseModel):
    customer_id: int
    amount: float
    note: Optional[str] = None


class CreditCustomerSummary(BaseModel):
    customer_id: int
    name: str
    phone: str
    balance_due: float
    last_txn_at: Optional[datetime] = None


class CreditTransactionOut(BaseModel):
    id: int
    customer_id: int
    customer_name: Optional[str] = None
    amount: float
    txn_type: str
    reference: Optional[str] = None
    note: Optional[str] = None
    created_at: datetime

    class Config:
        from_attributes = True


class ExpiryBatchIn(BaseModel):
    product_id: int
    batch_no: Optional[str] = None
    qty: float
    expiry_date: datetime
    note: Optional[str] = None


class ExpiryBatchOut(BaseModel):
    id: int
    product_id: int
    product_name: Optional[str] = None
    batch_no: Optional[str] = None
    qty: float
    expiry_date: datetime
    days_left: int
    note: Optional[str] = None

    class Config:
        from_attributes = True


class SupplierComparisonOut(BaseModel):
    product_id: int
    product_name: str
    best_supplier: str
    lowest_rate: float
    latest_rate: float
    highest_rate: float
    records_count: int


class DailyRevenueRow(BaseModel):
    date: str
    bills: int
    gross_sales: float
    discounts: float
    tax: float
    cash: float
    upi: float
    card: float
    credit: float
    expenses: float
    est_profit: float


class DailyClosingIn(BaseModel):
    closing_date: Optional[str] = None
    opening_cash: float = 0
    actual_cash: float = 0
    note: Optional[str] = None


class DailyClosingOut(BaseModel):
    id: int
    closing_date: str
    opening_cash: float
    expected_cash: float
    actual_cash: float
    difference: float
    note: Optional[str] = None
    closed_by_name: Optional[str] = None
    created_at: datetime


class CashierCollectionRow(BaseModel):
    user_id: Optional[int] = None
    cashier_name: str
    bills: int
    total_sales: float
    cash: float
    upi: float
    card: float
    credit: float


class SlowMovingProductOut(BaseModel):
    product_id: int
    product_name: str
    barcode: Optional[str] = None
    stock_qty: float
    unit: str
    stock_value: float
    qty_sold_period: float
    last_sold_at: Optional[datetime] = None


class SupplierIn(BaseModel):
    name: str
    phone: Optional[str] = None
    gstin: Optional[str] = None
    address: Optional[str] = None
    note: Optional[str] = None


class SupplierOut(SupplierIn):
    id: int
    balance_due: float = 0
    created_at: datetime

    class Config:
        from_attributes = True


class SupplierTxnIn(BaseModel):
    supplier_id: int
    amount: float
    txn_type: str = "bill"  # bill, payment
    invoice_no: Optional[str] = None
    note: Optional[str] = None


class SupplierTxnOut(BaseModel):
    id: int
    supplier_id: int
    supplier_name: Optional[str] = None
    amount: float
    txn_type: str
    invoice_no: Optional[str] = None
    note: Optional[str] = None
    created_at: datetime

    class Config:
        from_attributes = True
