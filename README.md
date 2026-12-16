# VK Malligai Kadai

Department store management app for **VK Malligai Kadai** (billing, barcode scan, stock inventory, accounts).

## Stack
- Frontend: React (Vite)
- Backend: Python FastAPI
- Database: PostgreSQL

## Features
- Login (JWT) with default admin seeding
- Dashboard: today/month sales, profit estimate, low-stock count
- Billing / POS: barcode scan (USB scanner or manual entry), cart, GST, discount, payment mode, bill history
- Products & Stock: product master with barcode, category, cost/sell/GST, stock adjustment (purchase/return/damage), low-stock highlight
- Accounts: expense entry, recent expenses, sales ledger, monthly profit estimate

## Setup

### 1) Database (PostgreSQL)
Create a database:
```sql
CREATE DATABASE vk_malligai_kadai;
```

### 2) Backend
```powershell
cd backend
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
Copy-Item .env.example .env
# edit .env with your Postgres password if needed
uvicorn app.main:app --reload --port 8000
```
API runs at `http://localhost:8000` (docs at `/docs`).

Default admin (auto-created on first run):
- username: `admin`
- password: `admin123`

### 3) Frontend
```powershell
cd frontend
npm install
npm run dev
```
App runs at `http://localhost:5173`.

## Barcode scanning
The Billing page has a focused barcode input. Most USB barcode scanners act as a keyboard: scan the code and it will type the barcode + Enter, which adds the item to the bill automatically. You can also type a barcode manually.

## Notes
- Change `SECRET_KEY` in `backend/.env` for production.
- Profit is an estimate: `(sell_price - cost_price) * qty` minus recorded expenses.
- For production, serve the frontend build behind a proper host and restrict CORS.
