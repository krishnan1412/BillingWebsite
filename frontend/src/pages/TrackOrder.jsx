import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { api } from '../api';
import { fetchStoreSettings, getCachedStoreSettings } from '../utils/storeSettings';

const STEPS = [
  { key: 'placed', label: 'Placed', icon: '📝' },
  { key: 'accepted', label: 'Accepted', icon: '✅' },
  { key: 'packed', label: 'Packed', icon: '📦' },
  { key: 'out_for_delivery', label: 'On the Way', icon: '🛵' },
  { key: 'delivered', label: 'Delivered', icon: '🎉' },
];

export default function TrackOrder() {
  const { code: routeCode } = useParams();
  const [store, setStore] = useState(getCachedStoreSettings);
  const [code, setCode] = useState(routeCode || '');
  const [order, setOrder] = useState(null);
  const [err, setErr] = useState('');
  const [loading, setLoading] = useState(false);

  const lookup = async (targetCode) => {
    const clean = (targetCode || '').trim().toUpperCase();
    if (!clean) return;
    setErr('');
    setLoading(true);
    try {
      const data = await api(`/deliveries/track/${encodeURIComponent(clean)}`);
      setOrder(data);
    } catch (e) {
      setOrder(null);
      setErr(e.message || 'Order not found');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchStoreSettings().then(setStore);
    if (routeCode) lookup(routeCode);
  }, [routeCode]);

  // Auto-refresh live tracking every 15s while order is active
  useEffect(() => {
    if (!order || order.status === 'delivered' || order.status === 'cancelled') return;
    const t = setInterval(() => {
      api(`/deliveries/track/${encodeURIComponent(order.tracking_code)}`).then(setOrder).catch(() => {});
    }, 15000);
    return () => clearInterval(t);
  }, [order?.tracking_code, order?.status]);

  const currentStepIdx = order ? STEPS.findIndex(s => s.key === order.status) : -1;

  return (
    <div className="login-page">
      <div className="login-card" style={{ width: 'min(540px, 100%)' }}>
        <div className="login-brand">
          <img src="/logo.svg" alt={store.store_name} style={{ width: 52, height: 52, borderRadius: 14, marginBottom: 8 }} />
          <h1>{store.store_name}</h1>
          <p>Live Online Delivery Tracker</p>
        </div>

        <form
          className="scan-row mb"
          onSubmit={(e) => {
            e.preventDefault();
            lookup(code);
          }}
        >
          <input
            className="scan-input"
            value={code}
            onChange={e => setCode(e.target.value)}
            placeholder="Enter Tracking Code (e.g. DEL-20261215-001)"
            required
          />
          <button className="btn btn-primary" type="submit" disabled={loading}>
            {loading ? 'Checking...' : 'Track'}
          </button>
        </form>

        {err && <div className="error mb">{err}</div>}

        {order && (
          <div className="card" style={{ padding: 16 }}>
            <div className="row between center-v mb" style={{ flexWrap: 'wrap', gap: 8 }}>
              <div>
                <div className="tiny muted">Tracking Code</div>
                <strong className="mono" style={{ fontSize: 16 }}>{order.tracking_code}</strong>
              </div>
              <span className={`pill ${order.status === 'delivered' ? 'paid' : order.status === 'cancelled' ? 'cancelled' : 'warn'}`}>
                {order.status.replace(/_/g, ' ')}
              </span>
            </div>

            {order.status !== 'cancelled' && (
              <div className="track-steps">
                {STEPS.map((st, idx) => {
                  const done = currentStepIdx >= idx;
                  return (
                    <div
                      key={st.key}
                      style={{
                        textAlign: 'center',
                        padding: '10px 6px',
                        borderRadius: 10,
                        border: `1px solid ${done ? 'var(--brand)' : 'var(--line)'}`,
                        background: done ? 'var(--brand-soft)' : 'transparent',
                        opacity: done ? 1 : 0.55,
                      }}
                    >
                      <div style={{ fontSize: 20 }}>{st.icon}</div>
                      <div className="tiny" style={{ fontWeight: 700, marginTop: 4 }}>{st.label}</div>
                    </div>
                  );
                })}
              </div>
            )}

            <div className="totals">
              <div><span>Customer</span><strong>{order.customer_name}</strong></div>
              <div><span>Address</span><span style={{ textAlign: 'right' }}>{order.delivery_address}</span></div>
              {order.items_summary && <div><span>Items</span><span style={{ textAlign: 'right' }}>{order.items_summary}</span></div>}
              <div>
                <span>Total Amount</span>
                <strong>₹ {(Number(order.total_amount || 0) + Number(order.delivery_fee || 0)).toFixed(2)} ({order.payment_status.toUpperCase()})</strong>
              </div>
              {order.driver_name && (
                <div>
                  <span>Delivery Staff</span>
                  <span>
                    <strong>{order.driver_name}</strong>
                    {order.driver_phone && (
                      <> • <a href={`tel:${order.driver_phone}`} style={{ color: 'var(--brand)', fontWeight: 700 }}>📞 {order.driver_phone}</a></>
                    )}
                  </span>
                </div>
              )}
            </div>

            {store.phone && (
              <div className="center tiny muted mt">
                Need help? Call {store.store_name}: <a href={`tel:${store.phone}`} style={{ color: 'var(--brand)', fontWeight: 700 }}>{store.phone}</a>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
