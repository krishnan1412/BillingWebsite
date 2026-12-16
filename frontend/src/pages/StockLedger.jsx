import { useEffect, useState } from 'react';
import { api } from '../api';

export default function StockLedger() {
  const [tab, setTab] = useState('purchases');
  const [products, setProducts] = useState([]);
  const [movements, setMovements] = useState([]);
  const [purchases, setPurchases] = useState([]);
  const [suppliers, setSuppliers] = useState([]);
  const [expiries, setExpiries] = useState([]);
  const [lowItems, setLowItems] = useState([]);
  const [filterType, setFilterType] = useState('');
  const [expiryForm, setExpiryForm] = useState({ product_id: '', batch_no: '', qty: '', expiry_date: '', note: '' });
  const [purchaseForm, setPurchaseForm] = useState({
    product_id: '',
    supplier_name: '',
    qty: '',
    purchase_rate: '',
    invoice_no: '',
    note: '',
  });
  const [form, setForm] = useState({
    product_id: '',
    direction: 'out',
    qty: '',
    movement_type: 'damage',
    reference: '',
    note: '',
  });
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');

  const load = () => {
    api('/products').then(setProducts).catch(() => {});
    api(`/stock/movements${filterType ? `?movement_type=${filterType}` : ''}`).then(setMovements).catch(() => {});
    api('/stock/purchases').then(setPurchases).catch(() => {});
    api('/stock/supplier-comparison').then(setSuppliers).catch(() => {});
    api('/stock/expiry').then(setExpiries).catch(() => {});
    api('/stock/low').then(setLowItems).catch(() => {});
  };

  useEffect(() => { load(); }, [filterType]);

  const submitPurchase = async (e) => {
    e.preventDefault();
    setErr(''); setMsg('');
    if (!purchaseForm.product_id || !purchaseForm.qty || !purchaseForm.purchase_rate) {
      setErr('Select a product and enter quantity and purchase rate.');
      return;
    }
    try {
      await api('/stock/purchases', {
        method: 'POST',
        body: JSON.stringify({
          product_id: Number(purchaseForm.product_id),
          supplier_name: purchaseForm.supplier_name || null,
          qty: Number(purchaseForm.qty),
          purchase_rate: Number(purchaseForm.purchase_rate),
          invoice_no: purchaseForm.invoice_no || null,
          note: purchaseForm.note || null,
        }),
      });
      setMsg('Purchase recorded! Stock updated and purchase rate saved for future reference.');
      setPurchaseForm({ product_id: '', supplier_name: '', qty: '', purchase_rate: '', invoice_no: '', note: '' });
      load();
    } catch (e) {
      setErr(e.message);
    }
  };

  const submitAdjust = async (e) => {
    e.preventDefault();
    setErr(''); setMsg('');
    if (!form.product_id || !form.qty || Number(form.qty) <= 0) {
      setErr('Select a product and enter a valid quantity.');
      return;
    }
    const signedQty = form.direction === 'out' ? -Math.abs(Number(form.qty)) : Math.abs(Number(form.qty));
    try {
      await api('/stock/adjust', {
        method: 'POST',
        body: JSON.stringify({
          product_id: Number(form.product_id),
          change_qty: signedQty,
          movement_type: form.movement_type,
          reference: form.reference || null,
          note: form.note || null,
        }),
      });
      setMsg(`Stock ${form.direction === 'in' ? 'In' : 'Out'} recorded successfully.`);
      setForm({ product_id: '', direction: 'out', qty: '', movement_type: 'damage', reference: '', note: '' });
      load();
    } catch (e) {
      setErr(e.message);
    }
  };

  const submitExpiry = async (e) => {
    e.preventDefault();
    setErr(''); setMsg('');
    try {
      await api('/stock/expiry', {
        method: 'POST',
        body: JSON.stringify({
          product_id: Number(expiryForm.product_id),
          batch_no: expiryForm.batch_no || null,
          qty: Number(expiryForm.qty),
          expiry_date: new Date(expiryForm.expiry_date).toISOString(),
          note: expiryForm.note || null,
        }),
      });
      setMsg('Expiry batch tracked successfully.');
      setExpiryForm({ product_id: '', batch_no: '', qty: '', expiry_date: '', note: '' });
      load();
    } catch (e) {
      setErr(e.message);
    }
  };

  const triggerOwnerAlert = async () => {
    setErr(''); setMsg('');
    try {
      const res = await api('/whatsapp/low-stock-alert', { method: 'POST' });
      setMsg(res.message);
    } catch (e) {
      setErr(e.message);
    }
  };

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h2>Stock In / Out & Purchase Rates</h2>
          <p className="muted">Track supplier purchase rates for future reference and monitor every stock-in / stock-out movement</p>
        </div>
        {lowItems.length > 0 && (
          <button className="btn btn-accent" onClick={triggerOwnerAlert}>
            Send Low-Stock WhatsApp Alert ({lowItems.length})
          </button>
        )}
      </div>

      <div className="tabs">
        <button className={`tab ${tab === 'purchases' ? 'active' : ''}`} onClick={() => setTab('purchases')}>
          Stock In & Purchase Rate Tracker
        </button>
        <button className={`tab ${tab === 'suppliers' ? 'active' : ''}`} onClick={() => setTab('suppliers')}>
          Supplier Price Comparison
        </button>
        <button className={`tab ${tab === 'expiry' ? 'active' : ''}`} onClick={() => setTab('expiry')}>
          Expiry Alerts ({expiries.filter(x => x.days_left <= 15).length})
        </button>
        <button className={`tab ${tab === 'ledger' ? 'active' : ''}`} onClick={() => setTab('ledger')}>
          All Stock Movements (In / Out)
        </button>
      </div>

      {err && <div className="error mb">{err}</div>}
      {msg && <div className="success mb">{msg}</div>}

      {tab === 'purchases' && (
        <div className="grid-2">
          <div className="card">
            <h3 style={{ marginTop: 0 }}>Purchase Rate History (Future Reference)</h3>
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Date</th>
                    <th>Product</th>
                    <th>Supplier</th>
                    <th>Qty</th>
                    <th>Purchase Rate</th>
                    <th>Total Cost</th>
                  </tr>
                </thead>
                <tbody>
                  {purchases.length === 0 && (
                    <tr><td colSpan="6" className="muted center">No supplier purchases recorded yet</td></tr>
                  )}
                  {purchases.map(p => (
                    <tr key={p.id}>
                      <td className="tiny muted">{new Date(p.created_at).toLocaleDateString()}</td>
                      <td>
                        <strong>{p.product_name || `#${p.product_id}`}</strong>
                        {p.invoice_no && <div className="tiny mono muted">Inv: {p.invoice_no}</div>}
                      </td>
                      <td>{p.supplier_name || '—'}</td>
                      <td><span className="pill in">+{p.qty}</span></td>
                      <td><strong>₹ {Number(p.purchase_rate).toFixed(2)}</strong></td>
                      <td>₹ {Number(p.total_cost).toFixed(2)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="card">
            <h3>Record Supplier Purchase (Stock IN)</h3>
            <form className="form" onSubmit={submitPurchase}>
              <label>
                Product
                <select value={purchaseForm.product_id} onChange={e => setPurchaseForm({ ...purchaseForm, product_id: e.target.value })} required>
                  <option value="">-- Select Product --</option>
                  {products.map(p => (
                    <option key={p.id} value={p.id}>
                      {p.name} (Stock: {p.stock_qty} | Last Rate: ₹{p.cost_price})
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Supplier / Wholesale Name
                <input value={purchaseForm.supplier_name} onChange={e => setPurchaseForm({ ...purchaseForm, supplier_name: e.target.value })} placeholder="e.g. Sri Murugan Traders" />
              </label>
              <div className="grid-form">
                <label>
                  Quantity Purchased
                  <input type="number" min="0.01" step="0.01" value={purchaseForm.qty} onChange={e => setPurchaseForm({ ...purchaseForm, qty: e.target.value })} placeholder="e.g. 50" required />
                </label>
                <label>
                  Purchase Rate per Unit (₹)
                  <input type="number" min="0" step="0.01" value={purchaseForm.purchase_rate} onChange={e => setPurchaseForm({ ...purchaseForm, purchase_rate: e.target.value })} placeholder="e.g. 42.50" required />
                </label>
              </div>
              <label>
                Supplier Invoice No
                <input value={purchaseForm.invoice_no} onChange={e => setPurchaseForm({ ...purchaseForm, invoice_no: e.target.value })} placeholder="Optional bill number" />
              </label>
              <label>
                Note
                <input value={purchaseForm.note} onChange={e => setPurchaseForm({ ...purchaseForm, note: e.target.value })} placeholder="Optional remarks" />
              </label>
              <button className="btn btn-primary btn-block" type="submit">Save Purchase & Update Stock</button>
            </form>
          </div>
        </div>
      )}

      {tab === 'suppliers' && (
        <div className="card">
          <h3 style={{ marginTop: 0 }}>🏆 Smart Restock — Supplier Price Comparison</h3>
          <p className="tiny muted mb">Automatically compares all recorded purchases to highlight the cheapest supplier for each product.</p>
          <div className="table-wrap">
            <table>
              <thead>
                <tr><th>Product</th><th>Best (Cheapest) Supplier</th><th>Lowest Rate</th><th>Latest Rate</th><th>Highest Rate</th><th>Purchases</th></tr>
              </thead>
              <tbody>
                {suppliers.length === 0 && <tr><td colSpan="6" className="muted center">Record supplier purchases to compare rates</td></tr>}
                {suppliers.map(s => (
                  <tr key={s.product_id}>
                    <td><strong>{s.product_name}</strong></td>
                    <td><span className="pill paid">{s.best_supplier}</span></td>
                    <td style={{ color: 'var(--brand)', fontWeight: 800 }}>₹ {Number(s.lowest_rate).toFixed(2)}</td>
                    <td>₹ {Number(s.latest_rate).toFixed(2)}</td>
                    <td className="muted">₹ {Number(s.highest_rate).toFixed(2)}</td>
                    <td>{s.records_count}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'expiry' && (
        <div className="grid-2">
          <div className="card">
            <h3 style={{ marginTop: 0 }}>⏰ Product Expiry & Batch Tracker</h3>
            <div className="table-wrap">
              <table>
                <thead>
                  <tr><th>Product</th><th>Batch</th><th>Qty</th><th>Expiry Date</th><th>Status</th></tr>
                </thead>
                <tbody>
                  {expiries.length === 0 && <tr><td colSpan="5" className="muted center">No expiry batches tracked yet</td></tr>}
                  {expiries.map(b => (
                    <tr key={b.id} className={b.days_left <= 15 ? 'low' : ''}>
                      <td><strong>{b.product_name || `#${b.product_id}`}</strong></td>
                      <td className="mono tiny">{b.batch_no || '—'}</td>
                      <td>{b.qty}</td>
                      <td>{new Date(b.expiry_date).toLocaleDateString()}</td>
                      <td>
                        <span className={`pill ${b.days_left < 0 ? 'out' : b.days_left <= 15 ? 'warn' : 'in'}`}>
                          {b.days_left < 0 ? 'EXPIRED' : `${b.days_left} days left`}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="card">
            <h3>Add Expiry Batch</h3>
            <form className="form" onSubmit={submitExpiry}>
              <label>
                Product
                <select value={expiryForm.product_id} onChange={e => setExpiryForm({ ...expiryForm, product_id: e.target.value })} required>
                  <option value="">-- Select Product --</option>
                  {products.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
                </select>
              </label>
              <div className="grid-form">
                <label>
                  Batch No
                  <input value={expiryForm.batch_no} onChange={e => setExpiryForm({ ...expiryForm, batch_no: e.target.value })} placeholder="e.g. B-2026-01" />
                </label>
                <label>
                  Quantity
                  <input type="number" min="0.01" step="0.01" value={expiryForm.qty} onChange={e => setExpiryForm({ ...expiryForm, qty: e.target.value })} required />
                </label>
              </div>
              <label>
                Expiry Date
                <input type="date" value={expiryForm.expiry_date} onChange={e => setExpiryForm({ ...expiryForm, expiry_date: e.target.value })} required />
              </label>
              <label>
                Note
                <input value={expiryForm.note} onChange={e => setExpiryForm({ ...expiryForm, note: e.target.value })} placeholder="Optional shelf / rack note" />
              </label>
              <button className="btn btn-primary btn-block" type="submit">Track Expiry Batch</button>
            </form>
          </div>
        </div>
      )}

      {tab === 'ledger' && (
        <div className="grid-2">
          <div className="card">
            <div className="row between center-v mb">
              <h3 style={{ margin: 0 }}>Stock Movement History</h3>
              <select value={filterType} onChange={e => setFilterType(e.target.value)} style={{ width: 180 }}>
                <option value="">All Movements</option>
                <option value="purchase">Purchase (In)</option>
                <option value="sale">Sale (Out)</option>
                <option value="return">Customer Return (In)</option>
                <option value="damage">Damage / Expiry (Out)</option>
                <option value="adjustment">Manual Adjustment</option>
                <option value="opening">Opening Stock</option>
              </select>
            </div>
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Date & Time</th>
                    <th>Product</th>
                    <th>Type</th>
                    <th>Qty</th>
                    <th>Ref / Note</th>
                  </tr>
                </thead>
                <tbody>
                  {movements.length === 0 && (
                    <tr><td colSpan="5" className="muted center">No stock movements recorded yet</td></tr>
                  )}
                  {movements.map(m => (
                    <tr key={m.id}>
                      <td className="tiny muted">{new Date(m.created_at).toLocaleString()}</td>
                      <td>
                        <strong>{m.product_name || `#${m.product_id}`}</strong>
                        {m.product_barcode && <div className="tiny mono muted">{m.product_barcode}</div>}
                      </td>
                      <td><span className={`pill ${m.change_qty >= 0 ? 'in' : 'out'}`}>{m.movement_type}</span></td>
                      <td>
                        <strong style={{ color: m.change_qty >= 0 ? '#1f6a50' : '#a63a3a' }}>
                          {m.change_qty >= 0 ? `+${m.change_qty}` : m.change_qty}
                        </strong>
                      </td>
                      <td className="tiny">
                        {m.reference && <span className="mono">{m.reference}</span>}
                        {m.note && <div className="muted">{m.note}</div>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="card">
            <h3>Manual Stock Out / Adjustment</h3>
            <form className="form" onSubmit={submitAdjust}>
              <label>
                Product
                <select value={form.product_id} onChange={e => setForm({ ...form, product_id: e.target.value })} required>
                  <option value="">-- Select Product --</option>
                  {products.map(p => (
                    <option key={p.id} value={p.id}>
                      {p.name} (Current: {p.stock_qty} {p.unit})
                    </option>
                  ))}
                </select>
              </label>

              <div className="grid-form">
                <label>
                  Direction
                  <select
                    value={form.direction}
                    onChange={e => {
                      const dir = e.target.value;
                      setForm({ ...form, direction: dir, movement_type: dir === 'in' ? 'return' : 'damage' });
                    }}
                  >
                    <option value="out">Stock OUT (-)</option>
                    <option value="in">Stock IN (+)</option>
                  </select>
                </label>
                <label>
                  Reason / Type
                  <select value={form.movement_type} onChange={e => setForm({ ...form, movement_type: e.target.value })}>
                    {form.direction === 'in' ? (
                      <>
                        <option value="return">Customer Return</option>
                        <option value="adjustment">Manual Restock</option>
                      </>
                    ) : (
                      <>
                        <option value="damage">Damage / Expiry</option>
                        <option value="adjustment">Internal Use / Loss</option>
                      </>
                    )}
                  </select>
                </label>
              </div>

              <label>
                Quantity
                <input type="number" min="0.01" step="0.01" value={form.qty} onChange={e => setForm({ ...form, qty: e.target.value })} placeholder="e.g. 5" required />
              </label>
              <label>
                Reference / Note
                <input value={form.note} onChange={e => setForm({ ...form, note: e.target.value })} placeholder="Reason for adjustment" />
              </label>
              <button className="btn btn-primary btn-block" type="submit">
                Save {form.direction === 'in' ? 'Stock In' : 'Stock Out'}
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
