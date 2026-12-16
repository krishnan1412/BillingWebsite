import { useEffect, useState } from 'react';
import { api, getToken } from '../api';
import { getCachedStoreSettings } from '../utils/storeSettings';

export default function Accounts() {
  const [zReport, setZReport] = useState(null);
  const [zDate, setZDate] = useState(new Date().toISOString().slice(0, 10));
  const store = getCachedStoreSettings();
  const [summary, setSummary] = useState(null);
  const [expenses, setExpenses] = useState([]);
  const [sales, setSales] = useState([]);
  const [topProducts, setTopProducts] = useState([]);
  const [gstRows, setGstRows] = useState([]);
  const [users, setUsers] = useState([]);
  const [userForm, setUserForm] = useState({ name: '', username: '', password: '', role: 'cashier' });
  const [backups, setBackups] = useState([]);
  const [form, setForm] = useState({ category:'', amount:'', note:'', incurred_on:'' });
  const [dailyRev, setDailyRev] = useState([]);
  const [revDays, setRevDays] = useState(14);
  const [revStart, setRevStart] = useState('');
  const [revEnd, setRevEnd] = useState('');
  const [closings, setClosings] = useState([]);
  const [eodForm, setEodForm] = useState({ closing_date: new Date().toISOString().slice(0, 10), opening_cash: '', actual_cash: '', note: '' });
  const [cashierDate, setCashierDate] = useState(new Date().toISOString().slice(0, 10));
  const [cashiers, setCashiers] = useState([]);
  const [slowItems, setSlowItems] = useState([]);
  const [err, setErr] = useState('');
  const [msg, setMsg] = useState('');

  const loadDailyRev = async (days = revDays, sDate = revStart, eDate = revEnd) => {
    const qs = sDate && eDate ? `start_date=${sDate}&end_date=${eDate}` : `days=${days}`;
    const rows = await api(`/accounts/daily-revenue?${qs}`);
    setDailyRev(rows);
  };

  const load = async () => {
    const [d, e, s, tp, gst] = await Promise.all([
      api('/accounts/dashboard'),
      api('/accounts/expenses'),
      api('/sales?limit=20'),
      api('/accounts/top-products?limit=50'),
      api('/accounts/gst-report'),
    ]);
    setSummary(d); setExpenses(e); setSales(s); setTopProducts(tp); setGstRows(gst);
    loadDailyRev().catch(() => {});
    api('/accounts/eod-closing').then(setClosings).catch(() => {});
    api(`/accounts/cashier-collection?date=${cashierDate}`).then(setCashiers).catch(() => {});
    api('/accounts/slow-moving?days=30').then(setSlowItems).catch(() => {});
    api('/backup/list').then(setBackups).catch(() => {});
    api('/auth/users').then(setUsers).catch(() => {});
  };
  useEffect(()=>{ load().catch(e=>setErr(e.message)); },[]);

  const saveEod = async (ev) => {
    ev.preventDefault(); setErr(''); setMsg('');
    try {
      await api('/accounts/eod-closing', {
        method: 'POST',
        body: JSON.stringify({
          closing_date: eodForm.closing_date,
          opening_cash: Number(eodForm.opening_cash || 0),
          actual_cash: Number(eodForm.actual_cash || 0),
          note: eodForm.note || null,
        }),
      });
      setMsg(`EOD Cash Closing saved for ${eodForm.closing_date}.`);
      setEodForm({ ...eodForm, actual_cash: '', note: '' });
      api('/accounts/eod-closing').then(setClosings).catch(() => {});
    } catch (e) { setErr(e.message); }
  };

  const sendEodWhatsApp = async () => {
    setErr(''); setMsg('');
    try {
      const res = await api('/whatsapp/eod-summary', { method: 'POST' });
      setMsg(res.message);
    } catch (e) { setErr(e.message); }
  };

  const exportDailyCsv = () => {
    const headers = ['Date', 'Bills', 'Gross Sales', 'Discounts', 'Tax', 'Cash', 'UPI', 'Card', 'Credit', 'Expenses', 'Est Profit'];
    const rows = dailyRev.map(r => [
      r.date, r.bills, r.gross_sales.toFixed(2), r.discounts.toFixed(2), r.tax.toFixed(2),
      r.cash.toFixed(2), r.upi.toFixed(2), r.card.toFixed(2), r.credit.toFixed(2),
      r.expenses.toFixed(2), r.est_profit.toFixed(2),
    ]);
    const csv = [headers.join(','), ...rows.map(r => r.join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `VK_Daily_Revenue_${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const addStaff = async (ev) => {
    ev.preventDefault(); setErr(''); setMsg('');
    try {
      await api('/auth/users', { method: 'POST', body: JSON.stringify(userForm) });
      setMsg(`Staff user "${userForm.username}" created.`);
      setUserForm({ name: '', username: '', password: '', role: 'cashier' });
      api('/auth/users').then(setUsers).catch(() => {});
    } catch (e) { setErr(e.message); }
  };

  const deleteStaff = async (u) => {
    if (!confirm(`Remove staff account "${u.username}"?`)) return;
    setErr(''); setMsg('');
    try {
      await api(`/auth/users/${u.id}`, { method: 'DELETE' });
      setMsg(`Staff user "${u.username}" removed.`);
      api('/auth/users').then(setUsers).catch(() => {});
    } catch (e) { setErr(e.message); }
  };

  const exportGstCsv = () => {
    const headers = ['GST %', 'Line Items', 'Taxable Value (INR)', 'CGST (INR)', 'SGST (INR)', 'Total Tax (INR)', 'Gross Total (INR)'];
    const rows = gstRows.map(g => [
      `${g.gst_percent}%`,
      g.items_count,
      g.taxable_value.toFixed(2),
      g.cgst.toFixed(2),
      g.sgst.toFixed(2),
      g.total_tax.toFixed(2),
      g.gross_total.toFixed(2),
    ]);
    const csv = [headers.join(','), ...rows.map(r => r.join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `VK_Monthly_GST_Report_${new Date().toISOString().slice(0, 7)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const createBackup = async () => {
    setErr(''); setMsg('');
    try {
      const res = await api('/backup/create', { method: 'POST' });
      setMsg(res.message);
      api('/backup/list').then(setBackups).catch(() => {});
    } catch (e) { setErr(e.message); }
  };

  const downloadBackup = async () => {
    setErr(''); setMsg('');
    try {
      const res = await fetch(`http://${window.location.hostname}:8000/api/backup/download`, {
        headers: { Authorization: `Bearer ${getToken()}` },
      });
      if (!res.ok) throw new Error('Download failed');
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `VK_Malligai_Backup_${new Date().toISOString().slice(0, 10)}.db`;
      a.click();
      URL.revokeObjectURL(url);
      setMsg('Backup file downloaded! Save it safely to a pendrive or Google Drive.');
    } catch (e) { setErr(e.message); }
  };

  const restoreSnapshot = async (filename) => {
    if (!confirm(`Restore database from "${filename}"? Current data will be backed up automatically first.`)) return;
    setErr(''); setMsg('');
    try {
      const res = await api(`/backup/restore/${encodeURIComponent(filename)}`, { method: 'POST' });
      setMsg(res.message);
      load();
    } catch (e) { setErr(e.message); }
  };

  const uploadRestore = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!confirm(`Restore database from uploaded file "${file.name}"?`)) return;
    setErr(''); setMsg('');
    try {
      const fd = new FormData();
      fd.append('file', file);
      const res = await fetch(`http://${window.location.hostname}:8000/api/backup/upload`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${getToken()}` },
        body: fd,
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.detail || 'Restore failed');
      setMsg(data.message);
      load();
    } catch (e) { setErr(e.message); }
    e.target.value = '';
  };

  const exportHighSellingCsv = () => {
    const headers = ['Rank', 'Product', 'Barcode', 'Qty Sold', 'Total Revenue (INR)', 'Est Profit (INR)', 'Purchase Rate (INR)', 'Stock Left'];
    const rows = topProducts.map((p, i) => [
      i + 1,
      `"${(p.product_name || '').replace(/"/g, '""')}"`,
      p.barcode || '',
      p.total_qty_sold,
      p.total_revenue.toFixed(2),
      p.est_profit.toFixed(2),
      p.latest_purchase_rate.toFixed(2),
      p.current_stock,
    ]);
    const csv = [headers.join(','), ...rows.map(r => r.join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `VK_High_Selling_Report_${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const add = async (ev) => {
    ev.preventDefault(); setErr(''); setMsg('');
    try {
      await api('/accounts/expenses', { method:'POST', body: JSON.stringify({ ...form, amount:Number(form.amount), incurred_on: form.incurred_on ? new Date(form.incurred_on).toISOString() : null }) });
      setForm({ category:'', amount:'', note:'', incurred_on:'' }); setMsg('Expense added'); load();
    } catch(e){ setErr(e.message); }
  };

  const paymentTotals = dailyRev.reduce(
    (acc, r) => {
      acc.cash += Number(r.cash || 0);
      acc.upi += Number(r.upi || 0);
      acc.card += Number(r.card || 0);
      acc.credit += Number(r.credit || 0);
      return acc;
    },
    { cash: 0, upi: 0, card: 0, credit: 0 }
  );
  const maxDailySales = Math.max(1, ...dailyRev.map(r => r.gross_sales || 0));

  const openZReport = async (dateStr = zDate) => {
    setErr('');
    try {
      const data = await api(`/accounts/z-report?date=${encodeURIComponent(dateStr)}`);
      setZReport(data);
    } catch (e) {
      setErr(e.message);
    }
  };

  return (
    <div className="page">
      <div className="page-head">
        <div><h2>Accounts & Reports</h2><p className="muted">Sales, payment mode breakdown (Cash / UPI / Card / Credit), expenses & profit</p></div>
        <div className="row gap">
          <input type="date" value={zDate} onChange={e => setZDate(e.target.value)} />
          <button type="button" className="btn btn-primary" onClick={() => openZReport(zDate)}>
            🖨️ Day-End Z-Report
          </button>
        </div>
      </div>
      {err && <div className="error mb">{err}</div>}
      {msg && <div className="success mb">{msg}</div>}

      {summary && (
        <div className="cards">
          <div className="card stat"><div className="stat-label">Month Sales</div><div className="stat-value">₹ {summary.month_sales.toFixed(2)}</div></div>
          <div className="card stat"><div className="stat-label">Month Expenses</div><div className="stat-value">₹ {summary.month_expenses.toFixed(2)}</div></div>
          <div className="card stat"><div className="stat-label">Profit (est.)</div><div className="stat-value">₹ {summary.month_profit_estimate.toFixed(2)}</div><div className="stat-sub">Sales margin minus expenses</div></div>
          <div className="card stat"><div className="stat-label">Today Sales</div><div className="stat-value">₹ {summary.today_sales.toFixed(2)}</div></div>
        </div>
      )}

      <div className="cards mt">
        <div className="card stat"><div className="stat-label">💵 Cash Collected</div><div className="stat-value">₹ {paymentTotals.cash.toFixed(2)}</div><div className="stat-sub">Selected period Cash</div></div>
        <div className="card stat"><div className="stat-label">📱 UPI / GPay / PhonePe</div><div className="stat-value">₹ {paymentTotals.upi.toFixed(2)}</div><div className="stat-sub">Selected period UPI</div></div>
        <div className="card stat"><div className="stat-label">💳 Card Payments</div><div className="stat-value">₹ {paymentTotals.card.toFixed(2)}</div><div className="stat-sub">Selected period Card</div></div>
        <div className="card stat"><div className="stat-label">📒 Credit (Kadan)</div><div className="stat-value">₹ {paymentTotals.credit.toFixed(2)}</div><div className="stat-sub">Selected period Credit</div></div>
      </div>

      <div className="card mt">
        <div className="row between center-v mb" style={{ flexWrap: 'wrap', gap: 10 }}>
          <div>
            <h3 style={{ margin: 0 }}>📈 Daily Revenue Tracker</h3>
            <div className="tiny muted">Day-by-day sales, payment split (Cash/UPI/Card/Credit), expenses & estimated profit</div>
          </div>
          <div className="row gap" style={{ flexWrap: 'wrap' }}>
            {[7, 14, 30].map(d => (
              <button
                key={d}
                className={`btn btn-sm ${revDays === d && !revStart ? 'btn-primary' : ''}`}
                onClick={() => { setRevDays(d); setRevStart(''); setRevEnd(''); loadDailyRev(d, '', ''); }}
              >
                {d}D
              </button>
            ))}
            <input type="date" value={revStart} onChange={e => setRevStart(e.target.value)} style={{ padding: '4px 8px', fontSize: 12 }} />
            <input type="date" value={revEnd} onChange={e => setRevEnd(e.target.value)} style={{ padding: '4px 8px', fontSize: 12 }} />
            <button className="btn btn-sm" onClick={() => loadDailyRev(revDays, revStart, revEnd)} disabled={!revStart || !revEnd}>Apply</button>
            <button className="btn btn-sm" onClick={exportDailyCsv} disabled={dailyRev.length === 0}>⬇ CSV</button>
            <button className="btn btn-accent btn-sm" onClick={sendEodWhatsApp}>📲 WhatsApp EOD</button>
          </div>
        </div>

        {dailyRev.length > 0 && (
          <div style={{ display: 'flex', alignItems: 'flex-end', gap: 6, height: 140, padding: '12px 6px 4px', borderBottom: '1px solid var(--line)', marginBottom: 14, overflowX: 'auto' }}>
            {[...dailyRev].reverse().map(r => {
              const pct = Math.max(4, Math.round((r.gross_sales / maxDailySales) * 100));
              return (
                <div key={r.date} style={{ flex: '1 0 26px', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 4 }} title={`${r.date}: ₹${r.gross_sales.toFixed(2)} (${r.bills} bills)`}>
                  <div className="tiny muted" style={{ fontSize: 10 }}>{r.gross_sales > 0 ? `₹${Math.round(r.gross_sales)}` : ''}</div>
                  <div style={{ width: '100%', maxWidth: 32, height: `${pct}%`, background: r.gross_sales > 0 ? 'var(--brand)' : 'var(--line)', borderRadius: '6px 6px 2px 2px', minHeight: 4 }} />
                  <div className="tiny muted" style={{ fontSize: 10 }}>{r.date.slice(5)}</div>
                </div>
              );
            })}
          </div>
        )}

        <div className="table-wrap">
          <table>
            <thead>
              <tr><th>Date</th><th>Bills</th><th>Gross Sales</th><th>Cash</th><th>UPI</th><th>Card</th><th>Credit</th><th>Expenses</th><th>Est. Profit</th></tr>
            </thead>
            <tbody>
              {dailyRev.length === 0 && <tr><td colSpan="9" className="muted center">No daily data</td></tr>}
              {dailyRev.map(r => (
                <tr key={r.date}>
                  <td className="mono"><strong>{r.date}</strong></td>
                  <td>{r.bills}</td>
                  <td><strong>₹ {r.gross_sales.toFixed(2)}</strong></td>
                  <td>₹ {r.cash.toFixed(2)}</td>
                  <td>₹ {r.upi.toFixed(2)}</td>
                  <td>₹ {r.card.toFixed(2)}</td>
                  <td>₹ {r.credit.toFixed(2)}</td>
                  <td className="muted">₹ {r.expenses.toFixed(2)}</td>
                  <td style={{ color: r.est_profit >= 0 ? '#1f6a50' : '#b42318', fontWeight: 700 }}>₹ {r.est_profit.toFixed(2)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="grid-2 mt">
        <div className="card">
          <h3>🧾 End-of-Day (EOD) Cash Drawer Closing</h3>
          <form onSubmit={saveEod} className="form">
            <label>Date <input type="date" value={eodForm.closing_date} onChange={e => setEodForm({ ...eodForm, closing_date: e.target.value })} required /></label>
            <label>Opening Cash (₹) <input type="number" step="0.01" value={eodForm.opening_cash} onChange={e => setEodForm({ ...eodForm, opening_cash: e.target.value })} placeholder="Morning cash in drawer" required /></label>
            <label>Actual Cash Counted (₹) <input type="number" step="0.01" value={eodForm.actual_cash} onChange={e => setEodForm({ ...eodForm, actual_cash: e.target.value })} placeholder="Night cash counted" required /></label>
            <label>Note <input value={eodForm.note} onChange={e => setEodForm({ ...eodForm, note: e.target.value })} placeholder="Optional remarks" /></label>
            <button className="btn btn-primary" type="submit">Save Day Closing</button>
          </form>
        </div>
        <div className="card">
          <h3>Recent EOD Cash Closings</h3>
          <div className="table-wrap">
            <table>
              <thead><tr><th>Date</th><th>Opening</th><th>Expected</th><th>Actual</th><th>Diff</th></tr></thead>
              <tbody>
                {closings.length === 0 && <tr><td colSpan="5" className="muted center">No EOD closings recorded yet</td></tr>}
                {closings.map(c => (
                  <tr key={c.id}>
                    <td className="mono">{c.closing_date}</td>
                    <td>₹ {c.opening_cash.toFixed(2)}</td>
                    <td>₹ {c.expected_cash.toFixed(2)}</td>
                    <td><strong>₹ {c.actual_cash.toFixed(2)}</strong></td>
                    <td style={{ color: c.difference < 0 ? '#b42318' : '#1f6a50', fontWeight: 700 }}>
                      {c.difference >= 0 ? '+' : ''}₹ {c.difference.toFixed(2)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      <div className="grid-2 mt">
        <div className="card">
          <div className="row between center-v mb">
            <h3 style={{ margin: 0 }}>👤 Cashier-wise Daily Collection</h3>
            <input
              type="date"
              value={cashierDate}
              onChange={e => { setCashierDate(e.target.value); api(`/accounts/cashier-collection?date=${e.target.value}`).then(setCashiers).catch(() => {}); }}
              style={{ padding: '4px 8px', fontSize: 12 }}
            />
          </div>
          <div className="table-wrap">
            <table>
              <thead><tr><th>Cashier</th><th>Bills</th><th>Total</th><th>Cash</th><th>UPI</th><th>Credit</th></tr></thead>
              <tbody>
                {cashiers.length === 0 && <tr><td colSpan="6" className="muted center">No bills on {cashierDate}</td></tr>}
                {cashiers.map((c, idx) => (
                  <tr key={idx}>
                    <td><strong>{c.cashier_name}</strong></td>
                    <td>{c.bills}</td>
                    <td><strong>₹ {c.total_sales.toFixed(2)}</strong></td>
                    <td>₹ {c.cash.toFixed(2)}</td>
                    <td>₹ {c.upi.toFixed(2)}</td>
                    <td>₹ {c.credit.toFixed(2)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="card">
          <h3 style={{ marginTop: 0 }}>🐢 Slow-Moving / Dead Stock (30 Days)</h3>
          <div className="tiny muted mb">In-stock items with 2 or fewer units sold in the last 30 days</div>
          <div className="table-wrap">
            <table>
              <thead><tr><th>Product</th><th>Stock</th><th>Value</th><th>Sold (30d)</th></tr></thead>
              <tbody>
                {slowItems.length === 0 && <tr><td colSpan="4" className="muted center">All stocked items are moving well!</td></tr>}
                {slowItems.slice(0, 12).map(s => (
                  <tr key={s.product_id}>
                    <td><strong>{s.product_name}</strong></td>
                    <td>{s.stock_qty} {s.unit}</td>
                    <td>₹ {s.stock_value.toFixed(2)}</td>
                    <td><span className="pill out">{s.qty_sold_period}</span></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      <div className="grid-2 mt">
        <div className="card">
          <h3>Add expense</h3>
          <form onSubmit={add} className="form">
            <label>Category <input value={form.category} onChange={e=>setForm({...form,category:e.target.value})} placeholder="Rent, EB, salary, transport..." required /></label>
            <label>Amount (₹) <input type="number" step="0.01" min="0" value={form.amount} onChange={e=>setForm({...form,amount:e.target.value})} required /></label>
            <label>Date <input type="datetime-local" value={form.incurred_on} onChange={e=>setForm({...form,incurred_on:e.target.value})} /></label>
            <label>Note <input value={form.note} onChange={e=>setForm({...form,note:e.target.value})} /></label>
            <button className="btn btn-primary" type="submit">Add expense</button>
          </form>
        </div>
        <div className="card">
          <h3>Recent expenses</h3>
          <div className="table-wrap">
            <table>
              <thead><tr><th>Date</th><th>Category</th><th>Note</th><th>Amount</th></tr></thead>
              <tbody>
                {expenses.length===0 && <tr><td colSpan="4" className="muted center">No expenses</td></tr>}
                {expenses.map(e => (
                  <tr key={e.id}>
                    <td>{new Date(e.incurred_on || e.created_at).toLocaleDateString()}</td>
                    <td>{e.category}</td>
                    <td>{e.note || '-'}</td>
                    <td>₹ {Number(e.amount).toFixed(2)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      <div className="card mt">
        <div className="row between center-v mb">
          <div>
            <h3 style={{ margin: 0 }}>🔥 High-Selling Products Report</h3>
            <div className="tiny muted">Ranked by quantity sold, revenue, and estimated profit</div>
          </div>
          <div className="row gap">
            <button className="btn btn-sm" onClick={exportHighSellingCsv} disabled={topProducts.length === 0}>
              ⬇ Export Excel / CSV
            </button>
          </div>
        </div>
        <div className="table-wrap">
          <table>
            <thead>
              <tr><th>Rank</th><th>Product</th><th>Qty Sold</th><th>Total Revenue</th><th>Est. Profit</th><th>Purchase Rate</th><th>Stock Left</th></tr>
            </thead>
            <tbody>
              {topProducts.length === 0 && <tr><td colSpan="7" className="muted center">No sales data yet</td></tr>}
              {topProducts.map((p, i) => (
                <tr key={p.product_id}>
                  <td><strong>#{i + 1}</strong></td>
                  <td>
                    <strong>{p.product_name}</strong>
                    {p.barcode && <div className="tiny mono muted">{p.barcode}</div>}
                  </td>
                  <td><span className="pill paid">{p.total_qty_sold}</span></td>
                  <td><strong>₹ {Number(p.total_revenue).toFixed(2)}</strong></td>
                  <td style={{ color: 'var(--brand)', fontWeight: 700 }}>₹ {Number(p.est_profit).toFixed(2)}</td>
                  <td className="muted">₹ {Number(p.latest_purchase_rate).toFixed(2)}</td>
                  <td><span className={`pill ${p.current_stock <= 5 ? 'out' : 'in'}`}>{p.current_stock}</span></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="card mt">
        <div className="row between center-v mb">
          <div>
            <h3 style={{ margin: 0 }}>🧾 Monthly GST Report (CA / Auditor Export)</h3>
            <div className="tiny muted">Current month sales grouped by GST slab (CGST + SGST split)</div>
          </div>
          <button className="btn btn-sm" onClick={exportGstCsv} disabled={gstRows.length === 0}>
            ⬇ Export GST CSV
          </button>
        </div>
        <div className="table-wrap">
          <table>
            <thead>
              <tr><th>GST Slab</th><th>Items</th><th>Taxable Value</th><th>CGST</th><th>SGST</th><th>Total GST</th><th>Gross Total</th></tr>
            </thead>
            <tbody>
              {gstRows.length === 0 && <tr><td colSpan="7" className="muted center">No sales this month</td></tr>}
              {gstRows.map(g => (
                <tr key={g.gst_percent}>
                  <td><strong>{g.gst_percent}%</strong></td>
                  <td>{g.items_count}</td>
                  <td>₹ {g.taxable_value.toFixed(2)}</td>
                  <td>₹ {g.cgst.toFixed(2)}</td>
                  <td>₹ {g.sgst.toFixed(2)}</td>
                  <td><strong>₹ {g.total_tax.toFixed(2)}</strong></td>
                  <td><strong>₹ {g.gross_total.toFixed(2)}</strong></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="grid-2 mt">
        <div className="card">
          <h3>👥 Staff / Cashier Logins</h3>
          <p className="tiny muted mb">Cashiers can do Billing & Stock but cannot view Profit, Expenses, WhatsApp Settings, or Backups.</p>
          <div className="table-wrap">
            <table>
              <thead><tr><th>Name</th><th>Username</th><th>Role</th><th></th></tr></thead>
              <tbody>
                {users.map(u => (
                  <tr key={u.id}>
                    <td><strong>{u.name}</strong></td>
                    <td className="mono">{u.username}</td>
                    <td><span className={`pill ${u.role === 'admin' ? 'paid' : 'simulated'}`}>{u.role}</span></td>
                    <td>
                      {u.username !== 'admin' && (
                        <button className="btn-link danger tiny" onClick={() => deleteStaff(u)}>Remove</button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
        <div className="card">
          <h3>Create Cashier / Staff Account</h3>
          <form className="form" onSubmit={addStaff}>
            <label>Full Name <input value={userForm.name} onChange={e => setUserForm({ ...userForm, name: e.target.value })} placeholder="e.g. Ravi (Counter 1)" required /></label>
            <label>Username <input value={userForm.username} onChange={e => setUserForm({ ...userForm, username: e.target.value })} placeholder="e.g. cashier1" required /></label>
            <label>Password <input type="password" value={userForm.password} onChange={e => setUserForm({ ...userForm, password: e.target.value })} placeholder="Set password" required /></label>
            <label>Role
              <select value={userForm.role} onChange={e => setUserForm({ ...userForm, role: e.target.value })}>
                <option value="cashier">Cashier (Billing & Inventory only)</option>
                <option value="admin">Admin (Full Owner Access)</option>
              </select>
            </label>
            <button className="btn btn-primary" type="submit">Create Staff Login</button>
          </form>
        </div>
      </div>

      <div className="card mt">
        <div className="row between center-v mb" style={{ flexWrap: 'wrap', gap: 10 }}>
          <div>
            <h3 style={{ margin: 0 }}>💾 Data Backup & Restore</h3>
            <div className="tiny muted">Protect against accidental deletion — download to pendrive/Drive or restore any snapshot in 1 click</div>
          </div>
          <div className="row gap" style={{ flexWrap: 'wrap' }}>
            <button className="btn btn-primary btn-sm" onClick={createBackup}>+ Create Safety Backup</button>
            <button className="btn btn-accent btn-sm" onClick={downloadBackup}>⬇ Download Backup (.db)</button>
            <label className="btn btn-sm" style={{ cursor: 'pointer', margin: 0 }}>
              ⬆ Restore from File
              <input type="file" accept=".db" onChange={uploadRestore} style={{ display: 'none' }} />
            </label>
          </div>
        </div>
        <div className="table-wrap">
          <table>
            <thead><tr><th>Backup File</th><th>Date & Time</th><th>Size</th><th>Action</th></tr></thead>
            <tbody>
              {backups.length === 0 && <tr><td colSpan="4" className="muted center">No local backups yet. Click "Create Safety Backup" to save your first snapshot.</td></tr>}
              {backups.map(b => (
                <tr key={b.filename}>
                  <td className="mono"><strong>{b.filename}</strong></td>
                  <td className="tiny muted">{new Date(b.created_at).toLocaleString()}</td>
                  <td className="tiny">{b.size_kb} KB</td>
                  <td><button className="btn btn-sm" onClick={() => restoreSnapshot(b.filename)}>Restore</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="card mt">
        <h3>Recent sales (ledger)</h3>
        <div className="table-wrap">
          <table>
            <thead><tr><th>Bill</th><th>Date</th><th>Customer</th><th>Payment</th><th>Status</th><th>Total</th><th>Paid</th></tr></thead>
            <tbody>
              {sales.length===0 && <tr><td colSpan="7" className="muted center">No sales</td></tr>}
              {sales.map(s => (
                <tr key={s.id}>
                  <td className="mono">{s.bill_no}</td>
                  <td>{new Date(s.created_at).toLocaleString()}</td>
                  <td>{s.customer_name || '-'}</td>
                  <td>{s.payment_mode}</td>
                  <td><span className={`pill ${s.status}`}>{s.status}</span></td>
                  <td>₹ {s.total.toFixed(2)}</td>
                  <td>₹ {s.paid_amount.toFixed(2)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
      {zReport && (
        <div className="modal-backdrop" onClick={() => setZReport(null)}>
          <div className="modal" onClick={e => e.stopPropagation()}>
            <div className="receipt" style={{ maxWidth: 320, margin: '0 auto' }}>
              <h3>{store.store_name}</h3>
              <div className="center tiny">DAY-END CASH REGISTER (Z-REPORT)</div>
              <div className="center tiny">Date: <strong>{zReport.date}</strong></div>
              <div className="receipt-line" />
              <div className="row between"><span>Total Bills</span><strong>{zReport.bills_count}</strong></div>
              <div className="row between"><span>Cancelled Bills</span><span>{zReport.cancelled_bills}</span></div>
              <div className="row between"><span>Gross Sales</span><strong>₹ {zReport.gross_sales.toFixed(2)}</strong></div>
              <div className="row between"><span>Discounts</span><span>- ₹ {zReport.discounts.toFixed(2)}</span></div>
              <div className="row between"><span>GST Collected</span><span>₹ {zReport.tax.toFixed(2)}</span></div>
              <div className="receipt-line" />
              <div className="row between"><span>Cash Sales</span><span>₹ {zReport.cash.toFixed(2)}</span></div>
              <div className="row between"><span>UPI Sales</span><span>₹ {zReport.upi.toFixed(2)}</span></div>
              <div className="row between"><span>Card Sales</span><span>₹ {zReport.card.toFixed(2)}</span></div>
              <div className="row between"><span>Credit / Due</span><span>₹ {zReport.credit.toFixed(2)}</span></div>
              <div className="receipt-line" />
              <div className="row between"><span>Opening Cash</span><span>₹ {zReport.opening_cash.toFixed(2)}</span></div>
              <div className="row between"><span>Day Expenses</span><span>- ₹ {zReport.expenses.toFixed(2)}</span></div>
              <div className="row between" style={{ fontWeight: 800, marginTop: 4 }}>
                <span>Expected Drawer Cash</span>
                <span>₹ {zReport.expected_cash.toFixed(2)}</span>
              </div>
              {zReport.actual_cash !== null && (
                <>
                  <div className="row between"><span>Actual Counted Cash</span><span>₹ {zReport.actual_cash.toFixed(2)}</span></div>
                  <div className="row between" style={{ fontWeight: 700 }}>
                    <span>Variance</span>
                    <span>₹ {zReport.difference.toFixed(2)}</span>
                  </div>
                </>
              )}
              {zReport.note && <div className="tiny muted mt">Note: {zReport.note}</div>}
              <div className="receipt-line" />
              <div className="center tiny">Printed: {new Date().toLocaleString()}</div>
            </div>
            <div className="row gap mt no-print" style={{ justifyContent: 'flex-end' }}>
              <button className="btn" onClick={() => setZReport(null)}>Close</button>
              <button className="btn btn-primary" onClick={() => window.print()}>Print Z-Report</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
