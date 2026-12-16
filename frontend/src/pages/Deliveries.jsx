import { useEffect, useRef, useState } from 'react';
import { api } from '../api';
import { playBeep } from '../utils/sound';
import { getCachedStoreSettings } from '../utils/storeSettings';

const STATUS_LABELS = {
  placed: 'New Order',
  accepted: 'Accepted',
  packed: 'Packed',
  out_for_delivery: 'Out for Delivery',
  delivered: 'Delivered',
  cancelled: 'Cancelled',
};

const NEXT_STATUS = {
  placed: { next: 'accepted', label: '✅ Accept Order' },
  accepted: { next: 'packed', label: '📦 Mark Packed' },
  packed: { next: 'out_for_delivery', label: '🛵 Out for Delivery' },
  out_for_delivery: { next: 'delivered', label: '🎉 Mark Delivered' },
};

const emptyForm = {
  customer_name: '',
  customer_phone: '',
  delivery_address: '',
  landmark: '',
  items_summary: '',
  total_amount: '',
  delivery_fee: '0',
  payment_status: 'cod',
  driver_name: '',
  driver_phone: '',
  note: '',
};

export default function Deliveries() {
  const store = getCachedStoreSettings();
  const [orders, setOrders] = useState([]);
  const [statusFilter, setStatusFilter] = useState('all');
  const [q, setQ] = useState('');
  const [form, setForm] = useState(emptyForm);
  const [editingDriver, setEditingDriver] = useState(null);
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');
  const prevPlacedRef = useRef(0);

  const load = async (silent = false) => {
    const qs = new URLSearchParams();
    if (statusFilter !== 'all') qs.set('status', statusFilter);
    if (q.trim()) qs.set('q', q.trim());
    const data = await api(`/deliveries?${qs.toString()}`);
    const newPlaced = data.filter(o => o.status === 'placed').length;
    if (silent && newPlaced > prevPlacedRef.current) {
      playBeep('ok');
      setMsg(`🔔 New online order received! (${newPlaced} waiting to accept)`);
    }
    prevPlacedRef.current = newPlaced;
    setOrders(data);
  };

  useEffect(() => {
    load().catch(e => setErr(e.message));
  }, [statusFilter]);

  useEffect(() => {
    const t = setInterval(() => load(true).catch(() => {}), 15000);
    return () => clearInterval(t);
  }, [statusFilter, q]);

  useEffect(() => {
    const t = setTimeout(() => load().catch(() => {}), 250);
    return () => clearTimeout(t);
  }, [q]);

  const createOrder = async (e) => {
    e.preventDefault();
    setErr(''); setMsg('');
    try {
      const created = await api('/deliveries', {
        method: 'POST',
        body: JSON.stringify({
          ...form,
          total_amount: Number(form.total_amount || 0),
          delivery_fee: Number(form.delivery_fee || 0),
        }),
      });
      setMsg(`Delivery order ${created.tracking_code} created!`);
      setForm(emptyForm);
      load();
    } catch (ex) {
      setErr(ex.message);
    }
  };

  const updateOrder = async (id, patch) => {
    setErr(''); setMsg('');
    try {
      await api(`/deliveries/${id}`, {
        method: 'PUT',
        body: JSON.stringify(patch),
      });
      setMsg('Delivery order updated.');
      setEditingDriver(null);
      load();
    } catch (ex) {
      setErr(ex.message);
    }
  };

  const trackingUrl = (code) => `${window.location.origin}/track/${code}`;

  const copyTracking = (code) => {
    const url = trackingUrl(code);
    navigator.clipboard?.writeText(url).catch(() => {});
    setMsg(`Tracking link copied: ${url}`);
  };

  const shareWhatsApp = (o) => {
    const phone = (o.customer_phone || '').replace(/\D/g, '');
    const fullPhone = phone.length === 10 ? `91${phone}` : phone;
    const text = [
      `Hello ${o.customer_name},`,
      `Your order from *${store.store_name}* (${o.tracking_code}) is currently: *${STATUS_LABELS[o.status] || o.status}*.`,
      `Total: ₹${(Number(o.total_amount) + Number(o.delivery_fee)).toFixed(2)} (${o.payment_status.toUpperCase()})`,
      o.driver_name ? `Delivery Boy: ${o.driver_name}${o.driver_phone ? ` (${o.driver_phone})` : ''}` : '',
      `Track live status: ${trackingUrl(o.tracking_code)}`,
    ].filter(Boolean).join('\n');
    window.open(`https://wa.me/${fullPhone}?text=${encodeURIComponent(text)}`, '_blank');
  };

  const counts = {
    placed: orders.filter(o => o.status === 'placed').length,
    packed: orders.filter(o => o.status === 'packed').length,
    out: orders.filter(o => o.status === 'out_for_delivery').length,
    delivered: orders.filter(o => o.status === 'delivered').length,
  };

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h2>Online Delivery &amp; Order Tracking</h2>
          <p className="muted">Create home delivery orders, assign delivery staff, and share live tracking links with customers</p>
        </div>
        <div className="row gap" style={{ flexWrap: 'wrap' }}>
          <a className="btn btn-primary" href="/" target="_blank" rel="noreferrer">
            🛒 Customer Storefront
          </a>
          <button
            type="button"
            className="btn"
            onClick={() => {
              const url = window.location.origin;
              navigator.clipboard?.writeText(url).catch(() => {});
              setMsg(`Customer Storefront link copied: ${url}`);
            }}
          >
            🔗 Copy Store Link
          </button>
          <a className="btn" href="/track" target="_blank" rel="noreferrer">
            🔍 Public Tracker
          </a>
        </div>
      </div>

      {err && <div className="error mb">{err}</div>}
      {msg && <div className="success mb">{msg}</div>}

      <div className="cards mb">
        <div className="card stat"><div className="stat-label">🆕 Placed</div><div className="stat-value">{counts.placed}</div></div>
        <div className="card stat"><div className="stat-label">📦 Packed</div><div className="stat-value">{counts.packed}</div></div>
        <div className="card stat"><div className="stat-label">🛵 Out for Delivery</div><div className="stat-value">{counts.out}</div></div>
        <div className="card stat"><div className="stat-label">✅ Delivered</div><div className="stat-value">{counts.delivered}</div></div>
      </div>

      <div className="card mb">
        <div className="row between center-v mb" style={{ flexWrap: 'wrap', gap: 10 }}>
          <h3 style={{ margin: 0 }}>📦 All Online &amp; Delivery Orders ({orders.length})</h3>
          <div className="row gap" style={{ flexWrap: 'wrap' }}>
            <input className="search" placeholder="Search tracking code, customer, phone..." value={q} onChange={e => setQ(e.target.value)} />
            <select value={statusFilter} onChange={e => setStatusFilter(e.target.value)}>
              <option value="all">All Statuses</option>
              <option value="placed">New Orders (To Accept)</option>
              <option value="accepted">Accepted</option>
              <option value="packed">Packed</option>
              <option value="out_for_delivery">Out for Delivery</option>
              <option value="delivered">Delivered</option>
              <option value="cancelled">Cancelled</option>
            </select>
          </div>
        </div>

        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Tracking</th>
                <th>Customer &amp; Address</th>
                <th>Items</th>
                <th>Amount</th>
                <th>Status</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {orders.length === 0 && <tr><td colSpan="6" className="muted center">No delivery orders found</td></tr>}
              {orders.map(o => {
                const next = NEXT_STATUS[o.status];
                const grand = Number(o.total_amount || 0) + Number(o.delivery_fee || 0);
                return (
                  <tr key={o.id}>
                    <td>
                      <div className="mono"><strong>{o.tracking_code}</strong></div>
                      <div className="tiny muted">{new Date(o.created_at).toLocaleString()}</div>
                      {o.driver_name && <div className="tiny">🛵 {o.driver_name}</div>}
                    </td>
                    <td>
                      <strong>{o.customer_name}</strong> <span className="tiny mono muted">({o.customer_phone})</span>
                      <div className="tiny muted">{o.delivery_address}{o.landmark ? ` • ${o.landmark}` : ''}</div>
                    </td>
                    <td className="tiny" style={{ maxWidth: 260 }}>{o.items_summary || '-'}</td>
                    <td>
                      <strong>₹ {grand.toFixed(2)}</strong>
                      <div className="tiny muted" style={{ textTransform: 'uppercase' }}>{o.payment_status}</div>
                    </td>
                    <td>
                      <span className={`pill ${o.status === 'delivered' ? 'paid' : o.status === 'cancelled' ? 'cancelled' : 'warn'}`}>
                        {STATUS_LABELS[o.status] || o.status}
                      </span>
                    </td>
                    <td>
                      <div className="row gap" style={{ flexWrap: 'wrap' }}>
                        {next && (
                          <button className="btn btn-primary btn-sm" onClick={() => updateOrder(o.id, { status: next.next })}>
                            {next.label}
                          </button>
                        )}
                        {o.status !== 'delivered' && o.status !== 'cancelled' && (
                          <button
                            className="btn btn-sm"
                            style={{ color: 'var(--danger)' }}
                            onClick={() => {
                              if (confirm(`Cancel order ${o.tracking_code}?`)) {
                                updateOrder(o.id, { status: 'cancelled' });
                              }
                            }}
                          >
                            ✕ Cancel
                          </button>
                        )}
                        <button className="btn btn-sm" onClick={() => setEditingDriver({ id: o.id, driver_name: o.driver_name, driver_phone: o.driver_phone, payment_status: o.payment_status })}>
                          🛵 Driver
                        </button>
                        <button className="btn btn-sm" onClick={() => shareWhatsApp(o)} title="Send tracking link on WhatsApp">
                          💬 WhatsApp
                        </button>
                        <button className="btn btn-sm" onClick={() => copyTracking(o.tracking_code)} title="Copy Tracking Link">
                          🔗 Link
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      <div className="card">
        <h3>➕ Create Manual Delivery Order</h3>
        <form className="form" onSubmit={createOrder}>
          <div className="grid-form">
            <label>
              Customer Name
              <input value={form.customer_name} onChange={e => setForm({ ...form, customer_name: e.target.value })} placeholder="e.g. Karthik" required />
            </label>
            <label>
              Customer Phone
              <input value={form.customer_phone} onChange={e => setForm({ ...form, customer_phone: e.target.value })} placeholder="10-digit mobile" required />
            </label>
          </div>
          <label>
            Delivery Address
            <textarea rows="2" value={form.delivery_address} onChange={e => setForm({ ...form, delivery_address: e.target.value })} placeholder="Door No, Street, Area" required />
          </label>
          <div className="grid-form">
            <label>
              Landmark (Optional)
              <input value={form.landmark} onChange={e => setForm({ ...form, landmark: e.target.value })} placeholder="Near temple / bus stop" />
            </label>
            <label>
              Payment Status
              <select value={form.payment_status} onChange={e => setForm({ ...form, payment_status: e.target.value })}>
                <option value="cod">Cash on Delivery (COD)</option>
                <option value="paid">Paid Online / UPI</option>
                <option value="upi_pending">UPI on Delivery</option>
              </select>
            </label>
          </div>
          <label>
            Items / Bill Summary
            <input value={form.items_summary} onChange={e => setForm({ ...form, items_summary: e.target.value })} placeholder="e.g. 5kg Ponni Rice, 2L Oil (Bill #104)" />
          </label>
          <div className="grid-form">
            <label>
              Order Amount (₹)
              <input type="number" step="0.01" min="0" value={form.total_amount} onChange={e => setForm({ ...form, total_amount: e.target.value })} placeholder="0.00" required />
            </label>
            <label>
              Delivery Fee (₹)
              <input type="number" step="0.01" min="0" value={form.delivery_fee} onChange={e => setForm({ ...form, delivery_fee: e.target.value })} placeholder="0" />
            </label>
          </div>
          <div className="grid-form">
            <label>
              Delivery Staff Name (Optional)
              <input value={form.driver_name} onChange={e => setForm({ ...form, driver_name: e.target.value })} placeholder="e.g. Suresh" />
            </label>
            <label>
              Delivery Staff Phone (Optional)
              <input value={form.driver_phone} onChange={e => setForm({ ...form, driver_phone: e.target.value })} placeholder="10-digit mobile" />
            </label>
          </div>
          <button className="btn btn-primary" type="submit" style={{ alignSelf: 'flex-start' }}>Create Delivery Order</button>
        </form>
      </div>

      {editingDriver && (
        <div className="modal-backdrop" onClick={() => setEditingDriver(null)}>
          <div className="modal" onClick={e => e.stopPropagation()}>
            <h3 style={{ marginTop: 0 }}>Assign Delivery Staff &amp; Payment</h3>
            <div className="form">
              <label>
                Delivery Staff Name
                <input value={editingDriver.driver_name} onChange={e => setEditingDriver({ ...editingDriver, driver_name: e.target.value })} />
              </label>
              <label>
                Delivery Staff Phone
                <input value={editingDriver.driver_phone} onChange={e => setEditingDriver({ ...editingDriver, driver_phone: e.target.value })} />
              </label>
              <label>
                Payment Status
                <select value={editingDriver.payment_status} onChange={e => setEditingDriver({ ...editingDriver, payment_status: e.target.value })}>
                  <option value="cod">Cash on Delivery (COD)</option>
                  <option value="paid">Paid</option>
                  <option value="upi_pending">UPI on Delivery</option>
                </select>
              </label>
              <div className="row gap mt" style={{ justifyContent: 'flex-end' }}>
                <button className="btn" onClick={() => setEditingDriver(null)}>Cancel</button>
                <button
                  className="btn btn-primary"
                  onClick={() => updateOrder(editingDriver.id, {
                    driver_name: editingDriver.driver_name,
                    driver_phone: editingDriver.driver_phone,
                    payment_status: editingDriver.payment_status,
                  })}
                >
                  Save
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
