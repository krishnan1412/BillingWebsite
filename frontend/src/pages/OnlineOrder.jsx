import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api';
import UpiQr from '../components/UpiQr';
import { fetchStoreSettings, getCachedStoreSettings } from '../utils/storeSettings';

const SAVED_PROFILE_KEY = 'vk_customer_delivery_profile';
const MY_ORDERS_KEY = 'vk_customer_my_orders';

function loadMyOrders() {
  try {
    const raw = localStorage.getItem(MY_ORDERS_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

function loadSavedProfile() {
  try {
    const raw = localStorage.getItem(SAVED_PROFILE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || !parsed.customer_name) return null;
    // Migrate legacy single-address profile to multi-address list
    if (!Array.isArray(parsed.addresses)) {
      const first = parsed.delivery_address
        ? [{ id: 'addr-1', label: 'Home', address: parsed.delivery_address, landmark: parsed.landmark || '' }]
        : [];
      return {
        customer_name: parsed.customer_name,
        customer_phone: parsed.customer_phone || '',
        payment_status: parsed.payment_status || 'cod',
        addresses: first,
        defaultAddressId: first[0]?.id || '',
      };
    }
    return parsed;
  } catch {
    return null;
  }
}

export default function OnlineOrder() {
  const [store, setStore] = useState(getCachedStoreSettings);
  const [theme, setTheme] = useState(() => localStorage.getItem('vk_theme') || 'light');

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    localStorage.setItem('vk_theme', theme);
  }, [theme]);
  const [products, setProducts] = useState([]);
  const [categories, setCategories] = useState([]);
  const [selectedCat, setSelectedCat] = useState('');
  const [q, setQ] = useState('');
  const [cart, setCart] = useState({}); // { productId: qty }
  const [view, setView] = useState('shop'); // 'shop' | 'cart' | 'orders'
  const [myOrders, setMyOrders] = useState(loadMyOrders);
  const initialSaved = useMemo(() => loadSavedProfile(), []);
  const [savedAddresses, setSavedAddresses] = useState(() => initialSaved?.addresses || []);
  const [selectedAddrId, setSelectedAddrId] = useState(() => initialSaved?.defaultAddressId || initialSaved?.addresses?.[0]?.id || '');
  const [addrLabel, setAddrLabel] = useState('Home');
  const [hasSavedProfile, setHasSavedProfile] = useState(Boolean(initialSaved));
  const defaultAddr = useMemo(() => {
    const list = initialSaved?.addresses || [];
    return list.find(a => a.id === initialSaved?.defaultAddressId) || list[0] || null;
  }, [initialSaved]);
  const [form, setForm] = useState(() => ({
    customer_name: initialSaved?.customer_name || '',
    customer_phone: initialSaved?.customer_phone || '',
    delivery_address: defaultAddr?.address || '',
    landmark: defaultAddr?.landmark || '',
    payment_status: initialSaved?.payment_status || 'cod',
    note: '',
  }));

  const persistProfile = (nextAddresses, nextDefaultId, nextForm = form) => {
    try {
      localStorage.setItem(SAVED_PROFILE_KEY, JSON.stringify({
        customer_name: nextForm.customer_name,
        customer_phone: nextForm.customer_phone,
        payment_status: nextForm.payment_status,
        addresses: nextAddresses,
        defaultAddressId: nextDefaultId || nextAddresses[0]?.id || '',
      }));
      setSavedAddresses(nextAddresses);
      setHasSavedProfile(Boolean(nextForm.customer_name));
    } catch {}
  };

  const selectSavedAddress = (addr) => {
    setSelectedAddrId(addr.id);
    setForm(prev => ({ ...prev, delivery_address: addr.address, landmark: addr.landmark || '' }));
  };

  const addCurrentAsNewAddress = () => {
    const cleanAddr = (form.delivery_address || '').trim();
    if (!cleanAddr) return;
    const exists = savedAddresses.find(a => a.address.trim().toLowerCase() === cleanAddr.toLowerCase());
    if (exists) {
      selectSavedAddress(exists);
      return;
    }
    const newEntry = {
      id: `addr-${Date.now()}`,
      label: (addrLabel || 'Other').trim(),
      address: cleanAddr,
      landmark: (form.landmark || '').trim(),
    };
    const nextList = [...savedAddresses, newEntry];
    const defId = savedAddresses.length === 0 ? newEntry.id : (selectedAddrId || nextList[0].id);
    setSelectedAddrId(newEntry.id);
    persistProfile(nextList, defId);
  };

  const removeSavedAddress = (id) => {
    const nextList = savedAddresses.filter(a => a.id !== id);
    const nextDef = nextList[0]?.id || '';
    setSelectedAddrId(nextDef);
    persistProfile(nextList, nextDef);
    if (nextList[0]) {
      setForm(prev => ({ ...prev, delivery_address: nextList[0].address, landmark: nextList[0].landmark || '' }));
    }
  };
  const [placedOrder, setPlacedOrder] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  const [err, setErr] = useState('');

  useEffect(() => {
    fetchStoreSettings().then(setStore);
    api('/deliveries/public-catalog')
      .then(data => {
        setProducts(data.products || []);
        setCategories(data.categories || []);
      })
      .catch(e => setErr(e.message));
  }, []);

  const filtered = useMemo(() => {
    const term = q.trim().toLowerCase();
    return products.filter(p => {
      if (selectedCat && String(p.category_id) !== String(selectedCat)) return false;
      if (term && !p.name.toLowerCase().includes(term) && !(p.tamil_name || '').toLowerCase().includes(term)) return false;
      return true;
    });
  }, [products, selectedCat, q]);

  const setQty = (id, delta) => {
    const prod = products.find(x => String(x.id) === String(id));
    const maxStock = Number(prod?.stock_qty ?? 0);
    setCart(prev => {
      const rawNext = Number((Number(prev[id] || 0) + delta).toFixed(2));
      const capped = Math.min(maxStock, Math.max(0, rawNext));
      const copy = { ...prev };
      if (capped <= 0) delete copy[id];
      else copy[id] = capped;
      return copy;
    });
  };

  const setExactQty = (id, val) => {
    const prod = products.find(x => String(x.id) === String(id));
    const maxStock = Number(prod?.stock_qty ?? 0);
    const capped = Math.min(maxStock, Math.max(0, val));
    setCart(prev => {
      const copy = { ...prev };
      if (capped <= 0) delete copy[id];
      else copy[id] = capped;
      return copy;
    });
  };

  const cartItems = useMemo(() => {
    return Object.entries(cart)
      .map(([id, qty]) => {
        const p = products.find(x => String(x.id) === String(id));
        return p ? { ...p, qty } : null;
      })
      .filter(Boolean);
  }, [cart, products]);

  const total = useMemo(
    () => cartItems.reduce((sum, it) => sum + Number(it.sell_price) * Number(it.qty), 0),
    [cartItems]
  );
  const baseFee = Number(store.delivery_fee || 0);
  const freeMin = Number(store.free_delivery_min || 0);
  const appliedFee = baseFee <= 0 || (freeMin > 0 && total >= freeMin) ? 0 : baseFee;
  const grandTotal = total + appliedFee;
  const freeRemaining = baseFee > 0 && freeMin > 0 ? Math.max(0, freeMin - total) : 0;
  const totalCount = useMemo(
    () => cartItems.reduce((sum, it) => sum + Number(it.qty), 0),
    [cartItems]
  );

  const reorderPastOrder = (ord) => {
    const nextCart = {};
    for (const it of ord.items || []) {
      const prod = products.find(p => String(p.id) === String(it.id));
      if (prod && prod.stock_qty > 0) {
        nextCart[prod.id] = Math.min(prod.stock_qty, Number(it.qty || 1));
      }
    }
    setCart(nextCart);
    setView('cart');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const openWhatsAppWithOrder = (order) => {
    const shopPhone = (store.phone || '').replace(/\D/g, '');
    const waPhone = shopPhone.length === 10 ? `91${shopPhone}` : shopPhone;
    const trackUrl = `${window.location.origin}/track/${order.tracking_code}`;
    const lines = [
      `🛒 *NEW ONLINE ORDER - ${store.store_name}*`,
      `Order ID: *${order.tracking_code}*`,
      `Customer: ${order.customer_name} (${order.customer_phone})`,
      `Address: ${order.delivery_address}${order.landmark ? ` (${order.landmark})` : ''}`,
      `Payment: ${order.payment_status.toUpperCase()}`,
      ``,
      `*Items:*`,
      ...cartItems.map(it => `• ${it.name} x ${it.qty} ${it.unit} = ₹${(it.sell_price * it.qty).toFixed(2)}`),
      ``,
      `*Total: ₹${Number(order.total_amount).toFixed(2)}*`,
      order.note ? `Note: ${order.note}` : '',
      `Track Order: ${trackUrl}`,
    ].filter(Boolean).join('\n');

    const base = waPhone ? `https://wa.me/${waPhone}` : 'https://wa.me/';
    window.open(`${base}?text=${encodeURIComponent(lines)}`, '_blank');
  };

  const placeOrder = async (e) => {
    e.preventDefault();
    setErr('');
    if (cartItems.length === 0) {
      setErr('Please add at least one product to your cart.');
      return;
    }
    setSubmitting(true);
    try {
      const order = await api('/deliveries/public-order', {
        method: 'POST',
        body: JSON.stringify({
          ...form,
          items: cartItems.map(it => ({ product_id: it.id, qty: it.qty })),
        }),
      });
      const cleanAddr = (form.delivery_address || '').trim();
      let nextList = [...savedAddresses];
      let chosenId = selectedAddrId;
      if (cleanAddr && !nextList.some(a => a.address.trim().toLowerCase() === cleanAddr.toLowerCase())) {
        const entry = {
          id: `addr-${Date.now()}`,
          label: nextList.length === 0 ? 'Home' : (addrLabel || 'Other').trim(),
          address: cleanAddr,
          landmark: (form.landmark || '').trim(),
        };
        nextList.push(entry);
        if (!chosenId) chosenId = entry.id;
      }
      persistProfile(nextList, nextList[0]?.id || chosenId, form);
      const savedEntry = {
        tracking_code: order.tracking_code,
        date: new Date().toLocaleString(),
        total: Number(order.total_amount || 0) + Number(order.delivery_fee || 0),
        items: cartItems.map(it => ({ id: it.id, name: it.name, qty: it.qty, unit: it.unit, price: it.sell_price })),
      };
      const updatedOrders = [savedEntry, ...myOrders].slice(0, 15);
      setMyOrders(updatedOrders);
      try { localStorage.setItem(MY_ORDERS_KEY, JSON.stringify(updatedOrders)); } catch {}
      setPlacedOrder({ ...order, _items: cartItems });
      setCart({});
      setView('shop');
      api('/deliveries/public-catalog').then(data => setProducts(data.products || [])).catch(() => {});
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (ex) {
      setErr(ex.message);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="store-shell">
      <header className="store-header">
        <div className="row between center-v" style={{ width: '100%', padding: '0 4px', gap: 12, flexWrap: 'wrap' }}>
          <div className="row gap center-v">
            <img src="/logo.svg" alt={store.store_name} style={{ width: 40, height: 40, borderRadius: 10 }} />
            <div>
              <div style={{ fontWeight: 800, fontSize: 17, lineHeight: 1.15 }}>{store.store_name}</div>
              <div style={{ fontSize: 11, color: 'var(--sidebar-muted)' }}>
                {store.tagline || 'Fresh Groceries & Home Delivery'}
              </div>
            </div>
          </div>
          <div className="row gap center-v" style={{ flexWrap: 'wrap' }}>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={() => { setView(v => (v === 'cart' ? 'shop' : 'cart')); window.scrollTo({ top: 0, behavior: 'smooth' }); }}
            >
              {view === 'cart' ? '← Add More Products' : `🛒 Cart (${totalCount})`}
            </button>
            {myOrders.length > 0 && (
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => { setView(v => (v === 'orders' ? 'shop' : 'orders')); window.scrollTo({ top: 0, behavior: 'smooth' }); }}
              >
                📦 My Orders ({myOrders.length})
              </button>
            )}
            <Link className="btn btn-ghost btn-sm" to="/track">🔍 Track Order</Link>
            <button
              type="button"
              className="btn-icon"
              onClick={() => setTheme(t => (t === 'dark' ? 'light' : 'dark'))}
              title="Toggle Dark / Light Theme"
            >
              {theme === 'dark' ? '☀️' : '🌙'}
            </button>
          </div>
        </div>
      </header>

      <div className="store-wrap">
        <div className="card mb store-hero">
          <div className="row between center-v" style={{ flexWrap: 'wrap', gap: 12 }}>
            <div>
              <h2 style={{ margin: 0, color: '#fff', fontSize: 22 }}>
                Fresh Groceries Delivered to Your Doorstep 🛒
              </h2>
              <p style={{ margin: '6px 0 0', opacity: 0.92, fontSize: 13 }}>
                Live stock &amp; prices • Instant UPI QR or Cash on Delivery
                {store.phone ? ` • Call: ${store.phone}` : ''}
              </p>
            </div>
            <span className="pill" style={{ background: 'rgba(255,255,255,0.18)', color: '#fff' }}>
              🔒 Secured Online Ordering
            </span>
          </div>
        </div>

      {err && <div className="error mb">{err}</div>}

      {placedOrder && (
        <div className="card mb" style={{ borderColor: 'var(--brand)', background: 'var(--brand-soft)' }}>
          <h3 style={{ marginTop: 0 }}>🎉 Order Placed Successfully!</h3>
          <p style={{ margin: '6px 0' }}>
            Your Tracking Code is <strong className="mono">{placedOrder.tracking_code}</strong>. Total: <strong>₹ {Number(placedOrder.total_amount).toFixed(2)}</strong>
          </p>
          <div className="row gap mt" style={{ flexWrap: 'wrap' }}>
            <Link className="btn btn-primary" to={`/track/${placedOrder.tracking_code}`}>
              🛵 Track Live Status
            </Link>
            <button className="btn" type="button" onClick={() => openWhatsAppWithOrder(placedOrder)}>
              💬 Send Copy on WhatsApp (Optional)
            </button>
            <button className="btn" type="button" onClick={() => setPlacedOrder(null)}>
              Order More Items
            </button>
          </div>
        </div>
      )}

      {view === 'orders' ? (
        <div className="card">
          <div className="row between center-v mb" style={{ flexWrap: 'wrap', gap: 10 }}>
            <h3 style={{ margin: 0 }}>📦 My Past Orders ({myOrders.length})</h3>
            <button type="button" className="btn btn-primary btn-sm" onClick={() => setView('shop')}>
              ← Back to Shop
            </button>
          </div>
          {myOrders.length === 0 ? (
            <p className="muted tiny">You haven't placed any orders on this device yet.</p>
          ) : (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr><th>Order ID</th><th>Date</th><th>Items</th><th>Total</th><th>Actions</th></tr>
                </thead>
                <tbody>
                  {myOrders.map(o => (
                    <tr key={o.tracking_code}>
                      <td className="mono"><strong>{o.tracking_code}</strong></td>
                      <td className="tiny muted">{o.date}</td>
                      <td className="tiny">{(o.items || []).map(i => `${i.name} × ${i.qty}`).join(', ')}</td>
                      <td><strong>₹ {Number(o.total || 0).toFixed(2)}</strong></td>
                      <td>
                        <div className="row gap">
                          <button type="button" className="btn btn-primary btn-sm" onClick={() => reorderPastOrder(o)}>
                            🔁 Re-Order
                          </button>
                          <Link className="btn btn-sm" to={`/track/${o.tracking_code}`}>🛵 Track</Link>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      ) : view === 'shop' ? (
        <div className="card">
          <div className="row between center-v mb" style={{ flexWrap: 'wrap', gap: 10 }}>
            <h3 style={{ margin: 0 }}>Browse Products ({filtered.length})</h3>
            <input
              style={{ flex: '1 1 220px', maxWidth: 360 }}
              placeholder="🔍 Search rice, oil, soap, தமிழ்..."
              value={q}
              onChange={e => setQ(e.target.value)}
            />
          </div>

          {categories.length > 0 && (
            <div className="cat-pills">
              <button type="button" className={`cat-pill ${selectedCat === '' ? 'active' : ''}`} onClick={() => setSelectedCat('')}>
                All Items
              </button>
              {categories.map(c => (
                <button
                  key={c.id}
                  type="button"
                  className={`cat-pill ${String(selectedCat) === String(c.id) ? 'active' : ''}`}
                  onClick={() => setSelectedCat(String(c.id))}
                >
                  {c.name}
                </button>
              ))}
            </div>
          )}

          <div className="store-grid">
            {filtered.length === 0 && <div className="muted tiny">No products found.</div>}
            {filtered.map(p => {
              const qty = cart[p.id] || 0;
              const saveAmt = p.mrp > p.sell_price ? p.mrp - p.sell_price : 0;
              const outOfStock = p.stock_qty <= 0;
              const unitLower = (p.unit || 'pcs').toLowerCase();
              const isMeasured = ['kg', 'g', 'ltr', 'l', 'ml'].includes(unitLower);
              const step = isMeasured ? 0.25 : 1;
              return (
                <div key={p.id} className="product-card" style={{ opacity: outOfStock ? 0.6 : 1 }}>
                  <div>
                    <div className="product-thumb">
                      {p.image_url ? (
                        <img src={p.image_url} alt={p.name} loading="lazy" />
                      ) : (
                        <div style={{ fontSize: 38, opacity: 0.4 }}>🛒</div>
                      )}
                      {saveAmt > 0 && (
                        <span
                          className="pill paid"
                          style={{ position: 'absolute', top: 6, left: 6, fontSize: 10, padding: '2px 7px', background: 'var(--brand)', color: '#fff' }}
                        >
                          Save ₹{saveAmt.toFixed(0)}
                        </span>
                      )}
                    </div>
                    <div style={{ fontWeight: 700, fontSize: 14, marginTop: 8, lineHeight: 1.25 }}>{p.name}</div>
                    {p.tamil_name && <div className="tiny muted" style={{ marginTop: 2 }}>{p.tamil_name}</div>}
                    <div className="row gap center-v" style={{ marginTop: 6, flexWrap: 'wrap' }}>
                      <strong style={{ color: 'var(--brand)', fontSize: 16 }}>₹ {p.sell_price.toFixed(2)}</strong>
                      {p.mrp > p.sell_price && (
                        <span className="tiny muted" style={{ textDecoration: 'line-through' }}>₹ {p.mrp.toFixed(2)}</span>
                      )}
                      <span className="tiny muted">/ {p.unit}</span>
                    </div>
                    {outOfStock ? (
                      <div className="tiny" style={{ color: 'var(--danger)', marginTop: 4, fontWeight: 700 }}>Out of Stock</div>
                    ) : p.stock_qty <= 5 ? (
                      <div className="tiny" style={{ color: '#b45309', marginTop: 4, fontWeight: 700 }}>
                        ⚠️ Only {p.stock_qty} {p.unit} left!
                      </div>
                    ) : null}
                  </div>
                  {outOfStock ? (
                    <button type="button" className="btn btn-sm" disabled>Unavailable</button>
                  ) : qty === 0 ? (
                    isMeasured ? (
                      <div className="row gap" style={{ flexWrap: 'wrap' }}>
                        {[['250g', 0.25], ['500g', 0.5], ['1kg', 1]].map(([lbl, val]) => (
                          <button
                            key={lbl}
                            type="button"
                            className="btn btn-primary btn-sm"
                            style={{ flex: 1, padding: '6px 4px', fontSize: 12 }}
                            disabled={val > p.stock_qty}
                            onClick={() => setExactQty(p.id, val)}
                          >
                            +{unitLower.startsWith('l') ? lbl.replace('g', 'ml').replace('1kml', '1L') : lbl}
                          </button>
                        ))}
                      </div>
                    ) : (
                      <button type="button" className="btn btn-primary btn-sm" onClick={() => setQty(p.id, 1)}>
                        + Add to Cart
                      </button>
                    )
                  ) : (
                    <div className="row between center-v" style={{ background: 'var(--brand-soft)', borderRadius: 8, padding: '4px 6px' }}>
                      <button type="button" className="btn btn-sm" onClick={() => setQty(p.id, -step)}>−</button>
                      <strong>{qty} {p.unit}</strong>
                      <button
                        type="button"
                        className="btn btn-primary btn-sm"
                        disabled={qty + step > p.stock_qty + 1e-6}
                        title={qty + step > p.stock_qty + 1e-6 ? `Max ${p.stock_qty} ${p.unit} available` : 'Add more'}
                        onClick={() => setQty(p.id, step)}
                      >
                        +
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      ) : (
        <div className="cart-layout" id="order-checkout-box">
          <div className="card">
            <div className="row between center-v mb" style={{ flexWrap: 'wrap', gap: 10 }}>
              <h3 style={{ margin: 0 }}>🛒 Your Cart ({cartItems.length})</h3>
              <button type="button" className="btn btn-sm" onClick={() => setView('shop')}>
                ← Add More Products
              </button>
            </div>
            {cartItems.length === 0 ? (
              <p className="muted tiny">Your cart is empty. Click "Add More Products" to browse items.</p>
            ) : (
              <div>
                {cartItems.map(it => {
                  const unitLower = (it.unit || 'pcs').toLowerCase();
                  const step = ['kg', 'g', 'ltr', 'l', 'ml'].includes(unitLower) ? 0.25 : 1;
                  return (
                    <div key={it.id} className="cart-item-row">
                      <div style={{ minWidth: 0, flex: 1 }}>
                        <div style={{ fontWeight: 700, fontSize: 14 }}>{it.name}</div>
                        <div className="tiny muted">₹ {it.sell_price.toFixed(2)} / {it.unit}</div>
                      </div>
                      <div className="row center-v" style={{ gap: 6 }}>
                        <button type="button" className="btn btn-sm" onClick={() => setQty(it.id, -step)}>−</button>
                        <strong style={{ minWidth: 38, textAlign: 'center', fontSize: 13 }}>{it.qty}</strong>
                        <button
                          type="button"
                          className="btn btn-primary btn-sm"
                          disabled={it.qty + step > it.stock_qty + 1e-6}
                          onClick={() => setQty(it.id, step)}
                        >
                          +
                        </button>
                      </div>
                      <strong style={{ minWidth: 74, textAlign: 'right' }}>₹ {(it.sell_price * it.qty).toFixed(2)}</strong>
                    </div>
                  );
                })}
                <div className="totals" style={{ marginTop: 12 }}>
                  <div><span>Items Subtotal</span><span>₹ {total.toFixed(2)}</span></div>
                  {baseFee > 0 && (
                    <div>
                      <span>Delivery Fee</span>
                      <span>{appliedFee === 0 ? <strong style={{ color: 'var(--brand)' }}>FREE 🎉</strong> : `₹ ${appliedFee.toFixed(2)}`}</span>
                    </div>
                  )}
                  <div className="grand">
                    <strong>Grand Total</strong>
                    <strong>₹ {grandTotal.toFixed(2)}</strong>
                  </div>
                  {freeRemaining > 0 && (
                    <div className="success tiny" style={{ textAlign: 'center', marginTop: 6 }}>
                      🚚 Add <strong>₹ {freeRemaining.toFixed(2)}</strong> more for <strong>FREE Delivery</strong>!
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>

          <div className="card">
            <div className="row between center-v mb" style={{ gap: 8 }}>
              <h3 style={{ margin: 0 }}>📍 Delivery &amp; Payment</h3>
            {hasSavedProfile && (
              <button
                type="button"
                className="btn-link tiny"
                onClick={() => {
                  localStorage.removeItem(SAVED_PROFILE_KEY);
                  setHasSavedProfile(false);
                  setSavedAddresses([]);
                  setSelectedAddrId('');
                  setForm({ customer_name: '', customer_phone: '', delivery_address: '', landmark: '', payment_status: 'cod', note: '' });
                }}
              >
                Clear Saved
              </button>
            )}
          </div>
          {hasSavedProfile && (
            <div className="success mb tiny" style={{ padding: '7px 10px' }}>
              ✅ Your saved name, phone &amp; address are pre-filled automatically.
            </div>
          )}
          <form className="form" onSubmit={placeOrder}>
            <label>
              Your Name
              <input value={form.customer_name} onChange={e => setForm({ ...form, customer_name: e.target.value })} placeholder="Full name" required />
            </label>
            <label>
              Mobile / WhatsApp Number
              <input value={form.customer_phone} onChange={e => setForm({ ...form, customer_phone: e.target.value })} placeholder="10-digit mobile number" required />
            </label>
            {savedAddresses.length > 0 && (
              <div>
                <div className="tiny muted" style={{ fontWeight: 700, marginBottom: 6 }}>Saved Addresses (tap to select):</div>
                <div className="row gap" style={{ flexWrap: 'wrap' }}>
                  {savedAddresses.map((a, idx) => (
                    <div
                      key={a.id}
                      className="row center-v"
                      style={{
                        gap: 6,
                        padding: '5px 10px',
                        borderRadius: 999,
                        border: `1px solid ${selectedAddrId === a.id ? 'var(--brand)' : 'var(--line)'}`,
                        background: selectedAddrId === a.id ? 'var(--brand-soft)' : 'var(--card-subtle)',
                        cursor: 'pointer',
                        fontSize: 12,
                      }}
                      onClick={() => selectSavedAddress(a)}
                    >
                      <strong>{idx === 0 ? '⭐ ' : '📍 '}{a.label}</strong>
                      <span className="muted" style={{ maxWidth: 110, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{a.address}</span>
                      <button
                        type="button"
                        className="btn-link danger tiny"
                        style={{ padding: 0, lineHeight: 1 }}
                        onClick={(ev) => { ev.stopPropagation(); removeSavedAddress(a.id); }}
                        title="Remove address"
                      >
                        ✕
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}
            <label>
              Delivery Address
              <textarea rows="2" value={form.delivery_address} onChange={e => setForm({ ...form, delivery_address: e.target.value })} placeholder="Door No, Street, Area" required />
            </label>
            <div className="row gap center-v" style={{ flexWrap: 'wrap' }}>
              <select style={{ width: 120, padding: '6px 8px', fontSize: 12 }} value={addrLabel} onChange={e => setAddrLabel(e.target.value)}>
                <option value="Home">🏠 Home</option>
                <option value="Office">🏢 Office</option>
                <option value="Shop">🏪 Shop</option>
                <option value="Other">📍 Other</option>
              </select>
              <button type="button" className="btn btn-sm" onClick={addCurrentAsNewAddress}>
                + Save This Address
              </button>
            </div>
            <div className="grid-form">
              <label>
                Landmark (Optional)
                <input value={form.landmark} onChange={e => setForm({ ...form, landmark: e.target.value })} placeholder="Near temple / school" />
              </label>
              <label>
                Payment Mode
                <select value={form.payment_status} onChange={e => setForm({ ...form, payment_status: e.target.value })}>
                  <option value="cod">Cash on Delivery</option>
                  {store.upi_id && <option value="paid">Pay Now via UPI QR (GPay / PhonePe)</option>}
                  <option value="upi_pending">UPI on Delivery</option>
                </select>
              </label>
            </div>
            {store.upi_id && total > 0 && (form.payment_status === 'paid' || form.payment_status === 'upi_pending') && (
              <div style={{ marginTop: 4 }}>
                <UpiQr
                  upiId={store.upi_id}
                  storeName={store.store_name}
                  amount={grandTotal}
                  size={160}
                  note="Online Order"
                />
                <a
                  className="btn btn-accent btn-block"
                  style={{ marginTop: 8 }}
                  href={`upi://pay?pa=${encodeURIComponent(store.upi_id)}&pn=${encodeURIComponent(store.store_name)}&am=${grandTotal.toFixed(2)}&cu=INR&tn=Online+Order`}
                >
                  📱 Pay ₹{grandTotal.toFixed(2)} in GPay / PhonePe
                </a>
              </div>
            )}
            <label>
              Delivery Note (Optional)
              <input value={form.note} onChange={e => setForm({ ...form, note: e.target.value })} placeholder="e.g. Call before arriving" />
            </label>
            <button className="btn btn-primary btn-block" type="submit" disabled={submitting || cartItems.length === 0}>
              {submitting ? 'Placing Order...' : '✅ Place Online Order'}
            </button>
          </form>
          </div>
        </div>
      )}
      {view === 'shop' && cartItems.length > 0 && (
        <div
          style={{
            position: 'fixed',
            bottom: 14,
            left: '50%',
            transform: 'translateX(-50%)',
            width: 'min(540px, calc(100% - 24px))',
            background: 'linear-gradient(135deg, #4c1d95, #7c3aed)',
            color: '#fff',
            padding: '12px 18px',
            borderRadius: 16,
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            boxShadow: '0 12px 30px rgba(0,0,0,0.32)',
            zIndex: 90,
          }}
        >
          <div>
            <strong>{totalCount} item{totalCount > 1 ? 's' : ''}</strong> • <strong>₹ {total.toFixed(2)}</strong>
          </div>
          <button
            type="button"
            className="btn btn-accent btn-sm"
            onClick={() => { setView('cart'); window.scrollTo({ top: 0, behavior: 'smooth' }); }}
          >
            Go to Cart →
          </button>
        </div>
      )}
      </div>
    </div>
  );
}
