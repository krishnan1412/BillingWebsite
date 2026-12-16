import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api';

export default function Dashboard() {
  const [d, setD] = useState(null);
  const [lowItems, setLowItems] = useState([]);
  const [topProducts, setTopProducts] = useState([]);
  const [dailyRev, setDailyRev] = useState([]);
  const [expiring, setExpiring] = useState([]);
  const [logs, setLogs] = useState([]);
  const [netInfo, setNetInfo] = useState(null);
  const [showPhoneModal, setShowPhoneModal] = useState(false);
  const [alertMsg, setAlertMsg] = useState('');
  const [err, setErr] = useState('');

  useEffect(() => {
    api('/accounts/dashboard').then(setD).catch(e => setErr(e.message));
    api('/stock/low').then(setLowItems).catch(() => {});
    api('/accounts/top-products?limit=8').then(setTopProducts).catch(() => {});
    api('/accounts/daily-revenue?days=7').then(setDailyRev).catch(() => {});
    api('/stock/expiry').then(rows => setExpiring(rows.filter(b => b.days_left <= 15))).catch(() => {});
    api('/whatsapp/logs?limit=5').then(setLogs).catch(() => {});
    api('/backup/network-info').then(setNetInfo).catch(() => {});
  }, []);

  const sendLowStockAlert = async () => {
    setAlertMsg(''); setErr('');
    try {
      const res = await api('/whatsapp/low-stock-alert', { method: 'POST' });
      setAlertMsg(res.message);
      api('/whatsapp/logs?limit=5').then(setLogs).catch(() => {});
    } catch (e) {
      setErr(e.message);
    }
  };

  if (err && !d) return <div className="page"><p className="error">{err}</p></div>;
  if (!d) return <div className="page"><p>Loading dashboard...</p></div>;

  const cards = [
    ['Today Sales', `₹ ${d.today_sales.toFixed(2)}`, `${d.today_bills} bill(s) today`],
    ['Month Sales', `₹ ${d.month_sales.toFixed(2)}`, 'Current month revenue'],
    ['Month Profit (est.)', `₹ ${d.month_profit_estimate.toFixed(2)}`, `Expenses: ₹ ${d.month_expenses.toFixed(2)}`],
    ['Low Stock Alerts', d.low_stock_count, `Out of ${d.total_products} products`],
  ];

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h2>Store Dashboard</h2>
          <p className="muted">Live overview of VK Malligai Kadai billing, inventory, and WhatsApp automation</p>
        </div>
        <div className="row gap">
          <Link to="/admin/billing" className="btn btn-primary">+ New Bill</Link>
          <Link to="/admin/stock-ledger" className="btn">Stock In / Out</Link>
          <button className="btn" onClick={() => setShowPhoneModal(true)}>📱 Connect Phone</button>
        </div>
      </div>

      {err && <div className="error mb">{err}</div>}
      {alertMsg && <div className="success mb">{alertMsg}</div>}

      {lowItems.length > 0 && (
        <div className="alert-banner">
          <div>
            <strong>⚠️ {lowItems.length} item(s) are running low on stock!</strong>
            <div className="tiny muted">
              {lowItems.slice(0, 4).map(p => `${p.name} (${p.stock_qty} ${p.unit})`).join(' • ')}
              {lowItems.length > 4 ? ` +${lowItems.length - 4} more` : ''}
            </div>
          </div>
          <div className="row gap">
            <button className="btn btn-accent btn-sm" onClick={sendLowStockAlert}>Notify Owner on WhatsApp</button>
            <Link to="/admin/suppliers" className="btn btn-sm">Restock (Suppliers)</Link>
          </div>
        </div>
      )}

      {expiring.length > 0 && (
        <div className="alert-banner">
          <div>
            <strong>⏰ {expiring.length} batch(es) expiring within 15 days!</strong>
            <div className="tiny muted">
              {expiring.slice(0, 4).map(b => `${b.product_name} (${b.days_left < 0 ? 'EXPIRED' : `${b.days_left}d left`})`).join(' • ')}
            </div>
          </div>
          <Link to="/admin/stock-ledger" className="btn btn-sm">View Expiry Batches</Link>
        </div>
      )}

      <div className="cards">
        {cards.map(([label, value, sub]) => (
          <div className="card stat" key={label}>
            <div className="stat-label">{label}</div>
            <div className="stat-value">{value}</div>
            <div className="stat-sub">{sub}</div>
          </div>
        ))}
      </div>

      {dailyRev.length > 0 && (
        <div className="card mt">
          <div className="row between center-v mb">
            <div>
              <h3 style={{ margin: 0 }}>📈 Last 7 Days Revenue</h3>
              <div className="tiny muted">Daily sales trend — view full breakdown & EOD cash closing in Accounts</div>
            </div>
            <Link to="/admin/accounts" className="btn-link">Full Daily Report →</Link>
          </div>
          <div style={{ display: 'flex', alignItems: 'flex-end', gap: 10, height: 110, padding: '8px 4px 2px' }}>
            {[...dailyRev].reverse().map(r => {
              const maxVal = Math.max(1, ...dailyRev.map(x => x.gross_sales || 0));
              const pct = Math.max(6, Math.round((r.gross_sales / maxVal) * 100));
              return (
                <div key={r.date} style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 4 }}>
                  <div className="tiny muted" style={{ fontSize: 11 }}>{r.gross_sales > 0 ? `₹${Math.round(r.gross_sales)}` : '₹0'}</div>
                  <div style={{ width: '100%', maxWidth: 44, height: `${pct}%`, background: r.gross_sales > 0 ? 'var(--brand)' : 'var(--line)', borderRadius: '6px 6px 2px 2px' }} />
                  <div className="tiny muted">{r.date.slice(5)}</div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      <div className="card mt">
        <div className="row between center-v mb">
          <div>
            <h3 style={{ margin: 0 }}>🔥 Top-Selling Products</h3>
            <div className="tiny muted">Highest moving items ranked by quantity sold, revenue, and profit</div>
          </div>
          <Link to="/admin/stock-ledger" className="btn-link">Purchase Rates →</Link>
        </div>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>#</th>
                <th>Product</th>
                <th>Qty Sold</th>
                <th>Total Revenue</th>
                <th>Est. Profit</th>
                <th>Purchase Rate</th>
                <th>Stock Left</th>
              </tr>
            </thead>
            <tbody>
              {topProducts.length === 0 && (
                <tr><td colSpan="7" className="muted center">Complete a few bills to see top-selling products</td></tr>
              )}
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

      <div className="grid-2 mt">
        <div className="card">
          <div className="row between center-v mb">
            <h3 style={{ margin: 0 }}>Low Stock Items</h3>
            <Link to="/admin/products" className="btn-link">Manage Inventory →</Link>
          </div>
          <div className="table-wrap">
            <table>
              <thead><tr><th>Product</th><th>Remaining</th><th>Reorder Level</th></tr></thead>
              <tbody>
                {lowItems.length === 0 && <tr><td colSpan="3" className="muted center">All products are well stocked</td></tr>}
                {lowItems.slice(0, 6).map(p => (
                  <tr key={p.id} className="low">
                    <td><strong>{p.name}</strong></td>
                    <td><span className="pill out">{p.stock_qty} {p.unit}</span></td>
                    <td className="muted">{p.reorder_level} {p.unit}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="card">
          <div className="row between center-v mb">
            <h3 style={{ margin: 0 }}>Recent WhatsApp Activity</h3>
            <Link to="/admin/whatsapp" className="btn-link">Open WhatsApp →</Link>
          </div>
          <div className="table-wrap">
            <table>
              <thead><tr><th>Recipient</th><th>Type</th><th>Status</th></tr></thead>
              <tbody>
                {logs.length === 0 && <tr><td colSpan="3" className="muted center">No WhatsApp messages sent yet</td></tr>}
                {logs.map(l => (
                  <tr key={l.id}>
                    <td>
                      <strong>{l.recipient_name || 'Recipient'}</strong>
                      <div className="tiny mono muted">+{l.recipient_phone}</div>
                    </td>
                    <td className="tiny">{l.message_type.replace('_', ' ')}</td>
                    <td><span className={`pill ${l.status}`}>{l.status}</span></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {showPhoneModal && (
        <div className="modal-backdrop" onClick={() => setShowPhoneModal(false)}>
          <div className="modal" onClick={e => e.stopPropagation()}>
            <h3 style={{ marginTop: 0 }}>📱 Connect Mobile Phone (Live Sync)</h3>
            <p className="tiny muted">
              Connect your phone to the same Wi-Fi as this PC and open the link below in Chrome/Safari. All bills, stock, cash/UPI, and reports sync live automatically:
            </p>
            <div style={{ background: 'var(--card-subtle)', padding: 14, borderRadius: 10, textAlign: 'center', fontWeight: 800, fontSize: 16, border: '1px solid var(--line)' }} className="mono">
              {netInfo?.mobile_url || 'http://localhost:8000'}
            </div>
            <p className="tiny muted mt">
              Tip: On your phone browser, tap <b>Add to Home Screen</b> to install VK Malligai Kadai as a mobile app icon.
            </p>
            <div className="row mt" style={{ justifyContent: 'flex-end' }}>
              <button className="btn btn-primary" onClick={() => setShowPhoneModal(false)}>Done</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
