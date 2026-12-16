import { useEffect, useMemo, useRef, useState } from 'react';
import { Html5Qrcode, Html5QrcodeSupportedFormats } from 'html5-qrcode';
import { api } from '../api';
import UpiQr from '../components/UpiQr';
import { playBeep } from '../utils/sound';
import { fetchStoreSettings, getCachedStoreSettings } from '../utils/storeSettings';

export default function Billing() {
  const [store, setStore] = useState(getCachedStoreSettings);
  const [barcode, setBarcode] = useState('');
  const [cameraOpen, setCameraOpen] = useState(false);
  const [scanHint, setScanHint] = useState('Scanning... Hold barcode steady 15-25cm from camera in good light.');
  const [quickAdd, setQuickAdd] = useState(null);
  const [manualItem, setManualItem] = useState({ name: '', qty: '1', unit: 'kg', price: '' });
  const [showQr, setShowQr] = useState(false);
  const scannerRef = useRef(null);
  const hintTimerRef = useRef(null);
  const barcodeInputRef = useRef(null);
  const searchInputRef = useRef(null);
  const [searchQ, setSearchQ] = useState('');
  const [searchResults, setSearchResults] = useState([]);
  const [items, setItems] = useState([]);
  const [customer, setCustomer] = useState({ name: '', phone: '' });
  const [discount, setDiscount] = useState(0);
  const [paid, setPaid] = useState('');
  const [mode, setMode] = useState('cash');
  const [splitPay, setSplitPay] = useState({ cash: '', upi: '', card: '', credit: '' });
  const [thermalWidth, setThermalWidth] = useState('80mm'); // '58mm' or '80mm'
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');
  const [recent, setRecent] = useState([]);
  const [receiptSale, setReceiptSale] = useState(null);
  const [billLang, setBillLang] = useState('both'); // 'en', 'ta', 'both'
  const [heldBills, setHeldBills] = useState(() => {
    try { return JSON.parse(localStorage.getItem('vk_held_bills') || '[]'); } catch { return []; }
  });

  const saveHeld = (list) => {
    setHeldBills(list);
    localStorage.setItem('vk_held_bills', JSON.stringify(list));
  };

  const holdCurrentBill = () => {
    if (items.length === 0) { setErr('Cart is empty — nothing to hold.'); return; }
    const entry = {
      id: Date.now(),
      label: customer.name || customer.phone || `Customer #${heldBills.length + 1}`,
      time: new Date().toLocaleTimeString(),
      items,
      customer,
      discount,
      mode,
    };
    saveHeld([entry, ...heldBills]);
    setItems([]); setCustomer({ name: '', phone: '' }); setDiscount(0); setPaid('');
    setMsg(`Bill parked for "${entry.label}". You can bill the next customer now.`);
  };

  const resumeHeldBill = (entry) => {
    setItems(entry.items || []);
    setCustomer(entry.customer || { name: '', phone: '' });
    setDiscount(entry.discount || 0);
    setMode(entry.mode || 'cash');
    saveHeld(heldBills.filter(b => b.id !== entry.id));
    setMsg(`Resumed held bill for "${entry.label}".`);
  };

  const discardHeldBill = (id) => {
    saveHeld(heldBills.filter(b => b.id !== id));
  };

  const cancelBill = async (sale) => {
    if (!confirm(`Cancel & return Bill ${sale.bill_no} (₹${Number(sale.total).toFixed(2)})? Items will be added back to stock.`)) return;
    setErr(''); setMsg('');
    try {
      await api(`/sales/${sale.id}/cancel`, { method: 'POST' });
      setMsg(`Bill ${sale.bill_no} cancelled and stock restored.`);
      loadRecent();
    } catch (e) { setErr(e.message); }
  };

  const loadRecent = () => api('/sales?limit=10').then(setRecent).catch(() => {});
  useEffect(() => {
    loadRecent();
    fetchStoreSettings().then(setStore);
  }, []);

  const addManualLooseItem = async (e) => {
    e.preventDefault();
    const cleanName = (manualItem.name || '').trim();
    const qtyVal = Math.max(0.05, Number(manualItem.qty || 1));
    const priceVal = Number(manualItem.price || 0);
    if (!cleanName || priceVal <= 0) {
      setErr('Enter item name and price (> ₹0) for manual grocery entry.');
      return;
    }
    setErr(''); setMsg('');
    try {
      const existingList = await api(`/products?q=${encodeURIComponent(cleanName)}`);
      let prod = existingList.find(p => p.name.toLowerCase() === cleanName.toLowerCase());
      if (!prod) {
        prod = await api('/products', {
          method: 'POST',
          body: JSON.stringify({
            name: cleanName,
            unit: manualItem.unit || 'kg',
            cost_price: 0,
            mrp: priceVal,
            sell_price: priceVal,
            gst_percent: 0,
            stock_qty: 100,
            reorder_level: 5,
            active: true,
          }),
        });
      }
      setItems(prev => [
        ...prev,
        {
          product_id: prod.id,
          name: prod.name,
          tamil_name: prod.tamil_name || '',
          barcode: prod.barcode || '',
          unit: manualItem.unit || prod.unit || 'kg',
          qty: qtyVal,
          mrp: priceVal,
          unit_price: priceVal,
          gst_percent: prod.gst_percent || 0,
          stock_qty: prod.stock_qty,
        },
      ]);
      playBeep('ok');
      setManualItem({ name: '', qty: '1', unit: manualItem.unit, price: '' });
    } catch (ex) {
      setErr(ex.message);
    }
  };

  const addProductToCart = (p) => {
    setItems(prev => {
      const i = prev.findIndex(x => x.product_id === p.id);
      if (i >= 0) {
        const copy = [...prev];
        copy[i] = { ...copy[i], qty: Number(copy[i].qty) + 1 };
        return copy;
      }
      return [
        ...prev,
        {
          product_id: p.id,
          name: p.name,
          tamil_name: p.tamil_name || '',
          barcode: p.barcode || '',
          unit: p.unit || 'pcs',
          qty: 1,
          mrp: p.mrp || p.sell_price,
          unit_price: p.sell_price,
          gst_percent: p.gst_percent,
          stock_qty: p.stock_qty,
        },
      ];
    });
  };

  const addByBarcodeValue = async (code) => {
    const clean = (code || '').trim();
    if (!clean) return;
    setErr(''); setMsg('');
    try {
      const p = await api(`/products/barcode/${encodeURIComponent(clean)}`);
      addProductToCart(p);
      playBeep('ok');
      setBarcode('');
      setTimeout(() => barcodeInputRef.current?.focus(), 20);
    } catch {
      playBeep('err');
      // Unknown barcode: auto-lookup product name from Open Food Facts + auto-translate to Tamil
      let ext = { name: '', tamil_name: '' };
      try {
        ext = await api(`/products/lookup-external/${encodeURIComponent(clean)}`);
      } catch {}
      setQuickAdd({
        barcode: clean,
        name: ext.name || '',
        tamil_name: ext.tamil_name || '',
        unit: 'pcs',
        cost_price: '',
        mrp: '',
        sell_price: '',
        stock_qty: 10,
        reorder_level: 5,
      });
      setBarcode('');
    }
  };

  const saveQuickAdd = async (e) => {
    e.preventDefault();
    setErr(''); setMsg('');
    try {
      const sell = Number(quickAdd.sell_price || 0);
      const mrp = Number(quickAdd.mrp || 0) || sell;
      const created = await api('/products', {
        method: 'POST',
        body: JSON.stringify({
          name: quickAdd.name,
          tamil_name: quickAdd.tamil_name || null,
          barcode: quickAdd.barcode,
          unit: quickAdd.unit || 'pcs',
          cost_price: Number(quickAdd.cost_price || 0),
          mrp,
          sell_price: sell,
          gst_percent: 0,
          stock_qty: Number(quickAdd.stock_qty || 10),
          reorder_level: Number(quickAdd.reorder_level || 5),
          active: true,
        }),
      });
      addProductToCart(created);
      setMsg(`New product "${created.name}" saved & added to bill!`);
      setQuickAdd(null);
    } catch (e) {
      setErr(e.message);
    }
  };

  const addByBarcode = async (e) => {
    e?.preventDefault();
    await addByBarcodeValue(barcode);
  };

  const stopCamera = async () => {
    if (hintTimerRef.current) {
      clearTimeout(hintTimerRef.current);
      hintTimerRef.current = null;
    }
    if (scannerRef.current) {
      try {
        await scannerRef.current.stop();
        scannerRef.current.clear();
      } catch {}
      scannerRef.current = null;
    }
    setCameraOpen(false);
  };

  const startCameraScan = () => {
    setErr('');
    setScanHint('Scanning... Hold barcode steady 15–25cm from camera in good light.');
    setCameraOpen(true);
    hintTimerRef.current = setTimeout(() => {
      setScanHint('⚠️ Barcode not clear yet — move slightly back, keep it flat & well-lit, or type the code manually.');
    }, 4500);
    setTimeout(async () => {
      try {
        const scanner = new Html5Qrcode('camera-barcode-reader', {
          formatsToSupport: [
            Html5QrcodeSupportedFormats.EAN_13,
            Html5QrcodeSupportedFormats.EAN_8,
            Html5QrcodeSupportedFormats.UPC_A,
            Html5QrcodeSupportedFormats.UPC_E,
            Html5QrcodeSupportedFormats.CODE_128,
            Html5QrcodeSupportedFormats.CODE_39,
            Html5QrcodeSupportedFormats.QR_CODE,
          ],
          verbose: false,
        });
        scannerRef.current = scanner;
        await scanner.start(
          { facingMode: 'environment' },
          { fps: 12, qrbox: { width: 280, height: 150 }, aspectRatio: 1.5 },
          (decodedText) => {
            stopCamera();
            addByBarcodeValue(decodedText);
          },
          () => {}
        );
      } catch (e) {
        stopCamera();
        setErr('Could not access camera. Please allow camera permission in your browser. (' + (e?.message || e) + ')');
      }
    }, 150);
  };

  const handleProductSearch = async (val) => {
    setSearchQ(val);
    if (!val.trim()) {
      setSearchResults([]);
      return;
    }
    try {
      const res = await api(`/products?q=${encodeURIComponent(val.trim())}`);
      setSearchResults(res.slice(0, 8));
    } catch {
      setSearchResults([]);
    }
  };

  const lookupCustomerByPhone = async (phone) => {
    const digits = phone.replace(/\D/g, '');
    if (digits.length < 10) return;
    try {
      const c = await api(`/customers/by-phone/${encodeURIComponent(digits)}`);
      if (c && c.name && !customer.name) {
        setCustomer(prev => ({ ...prev, name: c.name }));
      }
    } catch {
      // New customer
    }
  };

  const updateItem = (idx, patch) => setItems(prev => prev.map((it, i) => (i === idx ? { ...it, ...patch } : it)));
  const removeItem = (idx) => setItems(prev => prev.filter((_, i) => i !== idx));

  const totals = useMemo(() => {
    let subtotal = 0, tax = 0, itemSavings = 0;
    for (const it of items) {
      const qty = Number(it.qty || 0);
      const price = Number(it.unit_price || 0);
      const mrp = Number(it.mrp || price);
      const base = qty * price;
      subtotal += base;
      tax += base * (Number(it.gst_percent || 0) / 100);
      if (mrp > price) itemSavings += (mrp - price) * qty;
    }
    const disc = Number(discount || 0);
    const total = subtotal + tax - disc;
    return { subtotal, tax, total: Math.max(0, total), saved: Math.max(0, itemSavings + disc) };
  }, [items, discount]);

  const computedPaid = useMemo(() => {
    if (mode === 'split') {
      return Number(splitPay.cash || 0) + Number(splitPay.upi || 0) + Number(splitPay.card || 0);
    }
    if (mode === 'credit') {
      return paid === '' ? 0 : Math.max(0, Number(paid || 0));
    }
    return paid === '' ? totals.total : Math.max(0, Number(paid || 0));
  }, [mode, splitPay, paid, totals.total]);

  const balanceDue = Math.max(0, Number((totals.total - computedPaid).toFixed(2)));
  const changeReturn = Math.max(0, Number((computedPaid - totals.total).toFixed(2)));

  const submit = async () => {
    setErr(''); setMsg('');
    if (items.length === 0) { setErr('Add at least one item to generate a bill.'); return; }
    try {
      const payload = {
        customer_name: customer.name || null,
        customer_phone: customer.phone || null,
        discount: Number(discount || 0),
        paid_amount: computedPaid,
        payment_mode: mode,
        cash_amount: mode === 'split' ? Number(splitPay.cash || 0) : 0,
        upi_amount: mode === 'split' ? Number(splitPay.upi || 0) : 0,
        card_amount: mode === 'split' ? Number(splitPay.card || 0) : 0,
        credit_amount: mode === 'split' ? (Number(splitPay.credit || 0) || balanceDue) : balanceDue,
        items: items.map(it => ({ product_id: it.product_id, qty: Number(it.qty), unit_price: Number(it.unit_price) })),
      };
      const sale = await api('/sales', { method: 'POST', body: JSON.stringify(payload) });
      setMsg(
        `Bill ${sale.bill_no} saved (₹${sale.total.toFixed(2)} • ${sale.status.toUpperCase()}).` +
        (sale.customer_phone ? ' WhatsApp greeting queued.' : '')
      );
      setReceiptSale(sale);
      setItems([]); setCustomer({ name: '', phone: '' }); setDiscount(0); setPaid(''); setMode('cash'); setSplitPay({ cash: '', upi: '', card: '', credit: '' });
      loadRecent();
    } catch (e) {
      setErr(e.message);
    }
  };

  // Global POS keyboard shortcuts: F2 Save/Print, F4 Hold, F8 Search, F9 Barcode, Esc Close/Clear
  useEffect(() => {
    const onKeyDown = (e) => {
      if (e.key === 'F2') {
        e.preventDefault();
        if (receiptSale) window.print();
        else submit();
      } else if (e.key === 'F4') {
        e.preventDefault();
        holdCurrentBill();
      } else if (e.key === 'F8') {
        e.preventDefault();
        searchInputRef.current?.focus();
      } else if (e.key === 'F9') {
        e.preventDefault();
        barcodeInputRef.current?.focus();
      } else if (e.key === 'Escape') {
        if (quickAdd) setQuickAdd(null);
        else if (receiptSale) setReceiptSale(null);
        else setBarcode('');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h2>Billing / POS Counter</h2>
          <p className="muted">Scan barcode or search product by name. Shortcuts: <strong>F2</strong> Save/Print • <strong>F4</strong> Hold • <strong>F8</strong> Search • <strong>F9</strong> Barcode</p>
        </div>
      </div>

      {heldBills.length > 0 && (
        <div className="alert-banner">
          <div>
            <strong>⏸ Held Bills ({heldBills.length})</strong>
            <div className="tiny muted">Click Resume when the customer returns to the counter</div>
          </div>
          <div className="row gap" style={{ flexWrap: 'wrap' }}>
            {heldBills.map(hb => (
              <div key={hb.id} className="row gap center-v" style={{ background: 'var(--card)', padding: '6px 10px', borderRadius: 10, border: '1px solid var(--line)' }}>
                <span className="tiny"><strong>{hb.label}</strong> ({hb.items.length} items)</span>
                <button className="btn btn-primary btn-sm" onClick={() => resumeHeldBill(hb)}>Resume</button>
                <button className="btn-link danger tiny" onClick={() => discardHeldBill(hb.id)}>✕</button>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="grid-2">
        <div className="card">
          <div className="grid-form mb">
            <form onSubmit={addByBarcode} className="scan-row">
              <input
                ref={barcodeInputRef}
                className="scan-input"
                autoFocus
                placeholder="Scan barcode & Enter... (F9)"
                value={barcode}
                onChange={e => setBarcode(e.target.value)}
              />
              <button className="btn btn-primary" type="submit">Add</button>
              <button className="btn" type="button" onClick={startCameraScan} title="Scan using Camera">📷</button>
            </form>

            <div className="dropdown">
              <input
                ref={searchInputRef}
                style={{ width: '100%', padding: '14px 12px' }}
                placeholder="Or search product by name... (F8)"
                value={searchQ}
                onChange={e => handleProductSearch(e.target.value)}
              />
              {searchResults.length > 0 && (
                <div className="dropdown-menu">
                  {searchResults.map(p => (
                    <div
                      key={p.id}
                      className="dropdown-item"
                      onClick={() => {
                        addProductToCart(p);
                        setSearchQ('');
                        setSearchResults([]);
                      }}
                    >
                      <div>
                        <strong>{p.name}</strong>
                        <div className="tiny muted">Stock: {p.stock_qty} {p.unit}</div>
                      </div>
                      <strong>₹ {Number(p.sell_price).toFixed(2)}</strong>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {err && <div className="error mt">{err}</div>}
          {msg && <div className="success mt">{msg}</div>}

          <form
            onSubmit={addManualLooseItem}
            className="row gap mt"
            style={{ flexWrap: 'wrap', background: 'var(--card-subtle)', padding: 10, borderRadius: 10, border: '1px solid var(--line)', alignItems: 'center' }}
          >
            <span className="tiny" style={{ fontWeight: 700, color: 'var(--brand)' }}>🥬 Quick Veg / Loose:</span>
            <input
              style={{ flex: '2 1 130px', padding: '7px 10px' }}
              placeholder="Item (e.g. Tomato, Onion)"
              value={manualItem.name}
              onChange={e => setManualItem({ ...manualItem, name: e.target.value })}
            />
            <input
              type="number"
              step="0.05"
              min="0.05"
              style={{ width: 72, padding: '7px 8px' }}
              placeholder="Qty"
              value={manualItem.qty}
              onChange={e => setManualItem({ ...manualItem, qty: e.target.value })}
            />
            <select
              style={{ width: 76, padding: '7px 6px' }}
              value={manualItem.unit}
              onChange={e => setManualItem({ ...manualItem, unit: e.target.value })}
            >
              <option value="kg">kg</option>
              <option value="g">g</option>
              <option value="pcs">pcs</option>
              <option value="ltr">ltr</option>
            </select>
            <input
              type="number"
              step="0.01"
              min="0.01"
              style={{ width: 88, padding: '7px 8px' }}
              placeholder="Rate (₹)"
              value={manualItem.price}
              onChange={e => setManualItem({ ...manualItem, price: e.target.value })}
            />
            <button type="submit" className="btn btn-primary btn-sm">+ Add</button>
          </form>

          <div className="table-wrap mt">
            <table>
              <thead>
                <tr><th>Item</th><th>Qty</th><th>Price</th><th>GST%</th><th>Line</th><th></th></tr>
              </thead>
              <tbody>
                {items.length === 0 && <tr><td colSpan="6" className="muted center">No items in cart</td></tr>}
                {items.map((it, idx) => {
                  const base = Number(it.qty) * Number(it.unit_price);
                  const line = base + base * (Number(it.gst_percent) / 100);
                  const unitLower = (it.unit || 'pcs').toLowerCase();
                  const isWeight = ['kg', 'g', 'gram', 'grams'].includes(unitLower);
                  const isVolume = ['ltr', 'l', 'litre', 'ml'].includes(unitLower);
                  const isMeasured = isWeight || isVolume;
                  const presets = isVolume
                    ? [['100ml', 0.1], ['250ml', 0.25], ['500ml', 0.5], ['1L', 1]]
                    : [['100g', 0.1], ['250g', 0.25], ['500g', 0.5], ['1kg', 1]];
                  return (
                    <tr key={idx}>
                      <td>
                        <strong>{it.name}</strong>
                        <div className="tiny muted">
                          {isMeasured ? '⚖️ Measured' : '📦 Qty'} ({it.unit || 'pcs'}) • Stock: {it.stock_qty} {it.barcode ? `• ${it.barcode}` : ''}
                        </div>
                      </td>
                      <td>
                        <input
                          className="cell-input"
                          type="number"
                          min={isMeasured ? '0.05' : '1'}
                          step={isMeasured ? '0.05' : '1'}
                          value={it.qty}
                          onChange={e => updateItem(idx, { qty: e.target.value })}
                        />
                        {isMeasured ? (
                          <div className="row" style={{ gap: 3, marginTop: 4, flexWrap: 'wrap' }}>
                            {presets.map(([lbl, val]) => (
                              <button
                                key={lbl}
                                type="button"
                                className="btn-link tiny"
                                style={{ padding: '1px 4px', border: '1px solid var(--line)', borderRadius: 4, fontSize: 10 }}
                                onClick={() => updateItem(idx, { qty: val })}
                              >
                                {lbl}
                              </button>
                            ))}
                          </div>
                        ) : (
                          <div className="row" style={{ gap: 4, marginTop: 4 }}>
                            <button
                              type="button"
                              className="btn-link tiny"
                              style={{ padding: '1px 7px', border: '1px solid var(--line)', borderRadius: 4, fontSize: 11 }}
                              onClick={() => updateItem(idx, { qty: Math.max(1, Number(it.qty) - 1) })}
                            >
                              −
                            </button>
                            <button
                              type="button"
                              className="btn-link tiny"
                              style={{ padding: '1px 7px', border: '1px solid var(--line)', borderRadius: 4, fontSize: 11 }}
                              onClick={() => updateItem(idx, { qty: Number(it.qty) + 1 })}
                            >
                              +
                            </button>
                          </div>
                        )}
                      </td>
                      <td><input className="cell-input" type="number" min="0" step="0.01" value={it.unit_price} onChange={e => updateItem(idx, { unit_price: e.target.value })} /></td>
                      <td>{it.gst_percent}%</td>
                      <td><strong>₹ {line.toFixed(2)}</strong></td>
                      <td><button className="btn-link danger" onClick={() => removeItem(idx)}>Remove</button></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>

        <div className="card">
          <h3>Checkout & Customer</h3>
          <div className="form">
            <label>
              Customer WhatsApp Phone (Optional — leave blank to just print bill)
              <input
                value={customer.phone}
                onChange={e => setCustomer({ ...customer, phone: e.target.value })}
                onBlur={e => lookupCustomerByPhone(e.target.value)}
                placeholder="Optional: 10-digit mobile for WhatsApp"
              />
            </label>
            <label>
              Customer Name
              <input value={customer.name} onChange={e => setCustomer({ ...customer, name: e.target.value })} placeholder="Walk-in Customer" />
            </label>
            <div className="grid-form">
              <label>
                Discount (₹)
                <input type="number" min="0" step="0.01" value={discount} onChange={e => setDiscount(e.target.value)} />
              </label>
              <label>
                Payment Mode
                <select
                  value={mode}
                  onChange={e => {
                    const nextMode = e.target.value;
                    setMode(nextMode);
                    if (nextMode === 'credit') setPaid('0');
                    else if (paid === '0') setPaid('');
                  }}
                >
                  <option value="cash">Cash</option>
                  <option value="upi">UPI / GPay / PhonePe</option>
                  <option value="card">Card</option>
                  <option value="credit">Credit / Due</option>
                  <option value="split">Split (Cash + UPI + Card + Credit)</option>
                </select>
              </label>
            </div>
            {mode === 'split' ? (
              <div className="grid-form" style={{ background: 'var(--card-subtle)', padding: 10, borderRadius: 10, border: '1px solid var(--line)' }}>
                <label>Cash (₹) <input type="number" min="0" step="0.01" value={splitPay.cash} onChange={e => setSplitPay({ ...splitPay, cash: e.target.value })} placeholder="0" /></label>
                <label>UPI (₹) <input type="number" min="0" step="0.01" value={splitPay.upi} onChange={e => setSplitPay({ ...splitPay, upi: e.target.value })} placeholder="0" /></label>
                <label>Card (₹) <input type="number" min="0" step="0.01" value={splitPay.card} onChange={e => setSplitPay({ ...splitPay, card: e.target.value })} placeholder="0" /></label>
                <label>Credit (₹) <input type="number" min="0" step="0.01" value={splitPay.credit} onChange={e => setSplitPay({ ...splitPay, credit: e.target.value })} placeholder="0" /></label>
              </div>
            ) : (
              <label>
                Amount Paid (₹) {mode === 'credit' ? '(0 for Full Credit/Due)' : '(leave blank for full amount)'}
                <input type="number" min="0" step="0.01" value={paid} onChange={e => setPaid(e.target.value)} placeholder={mode === 'credit' ? '0.00' : totals.total.toFixed(2)} />
              </label>
            )}
          </div>

          <div className="totals">
            <div><span>Subtotal</span><span>₹ {totals.subtotal.toFixed(2)}</span></div>
            <div><span>GST / Tax</span><span>₹ {totals.tax.toFixed(2)}</span></div>
            <div><span>Discount</span><span>- ₹ {Number(discount || 0).toFixed(2)}</span></div>
            <div className="grand"><strong>Grand Total</strong><strong>₹ {totals.total.toFixed(2)}</strong></div>
            <div><span>Amount Paid</span><strong>₹ {computedPaid.toFixed(2)}</strong></div>
            {balanceDue > 0 && (
              <div style={{ color: 'var(--danger)', fontWeight: 800 }}>
                <span>Balance Due (Credit)</span>
                <span>₹ {balanceDue.toFixed(2)}</span>
              </div>
            )}
            {changeReturn > 0 && (
              <div style={{ color: 'var(--brand)', fontWeight: 800 }}>
                <span>Change to Return</span>
                <span>₹ {changeReturn.toFixed(2)}</span>
              </div>
            )}
            {totals.saved > 0 && (
              <div className="success" style={{ marginTop: 8, textAlign: 'center', fontWeight: 800 }}>
                🎉 You Saved: ₹ {totals.saved.toFixed(2)}
              </div>
            )}
          </div>

          <div className="row gap mt">
            <button className="btn btn-primary" style={{ flex: 1, padding: '13px 16px' }} onClick={submit}>
              {customer.phone.trim() ? 'Complete Bill, Print & Send WhatsApp (F2)' : 'Complete Bill & Print Receipt (F2)'}
            </button>
            <button className="btn" type="button" onClick={holdCurrentBill} title="Park this cart for a moment (F4)">
              ⏸ Hold (F4)
            </button>
            {store.upi_id && totals.total > 0 && (
              <button className="btn" type="button" onClick={() => setShowQr(v => !v)} title="Show UPI Payment QR">
                📱 QR
              </button>
            )}
          </div>

          {store.upi_id && totals.total > 0 && (mode === 'upi' || mode === 'split' || showQr) && (
            <div className="mt">
              <UpiQr
                upiId={store.upi_id}
                storeName={store.store_name}
                amount={mode === 'split' && Number(splitPay.upi) > 0 ? Number(splitPay.upi) : totals.total}
                note="Bill Payment"
              />
            </div>
          )}
        </div>
      </div>

      <div className="card mt">
        <h3>Recent Bills</h3>
        <div className="table-wrap">
          <table>
            <thead>
              <tr><th>Bill No</th><th>Customer</th><th>Payment</th><th>Total</th><th>Status</th><th>Date</th><th>Receipt</th></tr>
            </thead>
            <tbody>
              {recent.length === 0 && <tr><td colSpan="7" className="muted center">No bills yet</td></tr>}
              {recent.map(s => (
                <tr key={s.id}>
                  <td className="mono"><strong>{s.bill_no}</strong></td>
                  <td>
                    {s.customer_name || 'Walk-in'}
                    {s.customer_phone && <div className="tiny mono muted">+{s.customer_phone}</div>}
                  </td>
                  <td style={{ textTransform: 'uppercase' }}>{s.payment_mode}</td>
                  <td><strong>₹ {Number(s.total).toFixed(2)}</strong></td>
                  <td><span className={`pill ${s.status}`}>{s.status}</span></td>
                  <td className="tiny muted">{new Date(s.created_at).toLocaleString()}</td>
                  <td className="actions">
                    <button className="btn btn-sm" onClick={() => setReceiptSale(s)}>Print</button>{' '}
                    {s.status !== 'cancelled' && (
                      <button className="btn-link danger tiny" onClick={() => cancelBill(s)}>Return</button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {cameraOpen && (
        <div className="modal-backdrop" onClick={stopCamera}>
          <div className="modal" onClick={e => e.stopPropagation()}>
            <h3 style={{ marginTop: 0 }}>📷 Camera Barcode Scanner</h3>
            <p className="tiny muted" style={{ marginBottom: 10 }}>{scanHint}</p>
            <div id="camera-barcode-reader" style={{ width: '100%', borderRadius: 12, overflow: 'hidden' }} />
            <div className="row mt" style={{ justifyContent: 'flex-end' }}>
              <button className="btn" onClick={stopCamera}>Close Camera</button>
            </div>
          </div>
        </div>
      )}

      {quickAdd && (
        <div className="modal-backdrop" onClick={() => setQuickAdd(null)}>
          <div className="modal" onClick={e => e.stopPropagation()}>
            <h3 style={{ marginTop: 0 }}>✨ New Barcode Scanned — Quick Add Product</h3>
            <p className="tiny muted">Barcode <span className="mono"><strong>{quickAdd.barcode}</strong></span> is not in your catalog yet. Enter its details to save and add to this bill.</p>
            <form className="form" onSubmit={saveQuickAdd}>
              <label>
                Product Name (English)
                <input autoFocus value={quickAdd.name} onChange={e => setQuickAdd({ ...quickAdd, name: e.target.value })} placeholder="e.g. Ponni Rice 1kg" required />
              </label>
              <label>
                Tamil Name (தமிழ் பெயர் - Optional)
                <div className="row gap">
                  <input style={{ flex: 1 }} value={quickAdd.tamil_name} onChange={e => setQuickAdd({ ...quickAdd, tamil_name: e.target.value })} placeholder="e.g. பொன்னி அரிசி 1kg" />
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={async () => {
                      if (!quickAdd.name.trim()) return;
                      try {
                        const r = await api(`/products/translate?text=${encodeURIComponent(quickAdd.name)}`);
                        setQuickAdd(prev => ({ ...prev, tamil_name: r.tamil || prev.tamil_name }));
                      } catch {}
                    }}
                  >
                    🌐 தமிழ்
                  </button>
                </div>
              </label>
              <div className="grid-form">
                <label>
                  Actual Price / MRP (₹)
                  <input type="number" step="0.01" value={quickAdd.mrp} onChange={e => setQuickAdd({ ...quickAdd, mrp: e.target.value })} placeholder="e.g. 75" required />
                </label>
                <label>
                  Offer / Sell Price (₹)
                  <input type="number" step="0.01" value={quickAdd.sell_price} onChange={e => setQuickAdd({ ...quickAdd, sell_price: e.target.value })} placeholder="e.g. 65" required />
                </label>
              </div>
              <div className="grid-form">
                <label>
                  Purchase Rate (₹)
                  <input type="number" step="0.01" value={quickAdd.cost_price} onChange={e => setQuickAdd({ ...quickAdd, cost_price: e.target.value })} placeholder="e.g. 55" />
                </label>
                <label>
                  Opening Stock
                  <input type="number" step="0.01" value={quickAdd.stock_qty} onChange={e => setQuickAdd({ ...quickAdd, stock_qty: e.target.value })} required />
                </label>
              </div>
              <div className="row gap mt" style={{ justifyContent: 'flex-end' }}>
                <button type="button" className="btn" onClick={() => setQuickAdd(null)}>Cancel</button>
                <button type="submit" className="btn btn-primary">Save & Add to Bill</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {receiptSale && (() => {
        const itemSavings = receiptSale.items.reduce((acc, it) => {
          const mrp = Number(it.mrp || it.unit_price || 0);
          const price = Number(it.unit_price || 0);
          return acc + (mrp > price ? (mrp - price) * Number(it.qty || 0) : 0);
        }, 0);
        const totalSaved = itemSavings + Number(receiptSale.discount || 0);
        const isTa = billLang === 'ta';
        const isBoth = billLang === 'both';
        const itemLabel = (it) => {
          if (isTa) return it.tamil_name || it.product_name;
          if (isBoth && it.tamil_name) return `${it.product_name} (${it.tamil_name})`;
          return it.product_name;
        };
        return (
          <div className="modal-backdrop" onClick={() => setReceiptSale(null)}>
            <div className="modal" onClick={e => e.stopPropagation()}>
              <div className="row gap mb no-print" style={{ justifyContent: 'center' }}>
                <button className={`btn btn-sm ${billLang === 'en' ? 'btn-primary' : ''}`} onClick={() => setBillLang('en')}>English Bill</button>
                <button className={`btn btn-sm ${billLang === 'ta' ? 'btn-primary' : ''}`} onClick={() => setBillLang('ta')}>தமிழ் பில்</button>
                <button className={`btn btn-sm ${billLang === 'both' ? 'btn-primary' : ''}`} onClick={() => setBillLang('both')}>Both (EN + தமிழ்)</button>
                <button className={`btn btn-sm ${thermalWidth === '58mm' ? 'btn-accent' : ''}`} onClick={() => setThermalWidth('58mm')}>58mm</button>
                <button className={`btn btn-sm ${thermalWidth === '80mm' ? 'btn-accent' : ''}`} onClick={() => setThermalWidth('80mm')}>80mm</button>
              </div>
              <div className="receipt" style={{ maxWidth: thermalWidth === '58mm' ? 220 : 302, margin: '0 auto', fontSize: thermalWidth === '58mm' ? 11 : 13 }}>
                <h3>
                  {isTa
                    ? (store.store_name_tamil || store.store_name)
                    : isBoth && store.store_name_tamil
                    ? `${store.store_name} / ${store.store_name_tamil}`
                    : store.store_name}
                </h3>
                <div className="center tiny">{isTa ? 'மளிகை மற்றும் வீட்டு உபயோக பொருட்கள்' : (store.tagline || 'Department Store & Groceries')}</div>
                {store.address && <div className="center tiny">{store.address}</div>}
                {(store.phone || store.gstin) && (
                  <div className="center tiny">
                    {store.phone ? `Ph: ${store.phone}` : ''}{store.phone && store.gstin ? ' • ' : ''}{store.gstin ? `GSTIN: ${store.gstin}` : ''}
                  </div>
                )}
                <div className="receipt-line" />
                <div className="row between">
                  <span>{isTa ? 'பில் எண்' : 'Bill'}: {receiptSale.bill_no}</span>
                  <span>{new Date(receiptSale.created_at).toLocaleDateString()}</span>
                </div>
                {receiptSale.customer_name && <div>{isTa ? 'வாடிக்கையாளர்' : 'Customer'}: {receiptSale.customer_name}</div>}
                {receiptSale.customer_phone && <div>{isTa ? 'தொலைபேசி' : 'Phone'}: +{receiptSale.customer_phone}</div>}
                <div className="receipt-line" />
                {receiptSale.items.map(it => (
                  <div key={it.id} style={{ marginBottom: 6 }}>
                    <div className="row between">
                      <span>{itemLabel(it)} x {it.qty}</span>
                      <span>₹{Number(it.line_total).toFixed(2)}</span>
                    </div>
                    {Number(it.mrp || 0) > Number(it.unit_price || 0) && (
                      <div className="tiny muted">
                        MRP: ₹{Number(it.mrp).toFixed(2)} → Offer: ₹{Number(it.unit_price).toFixed(2)}
                      </div>
                    )}
                  </div>
                ))}
                <div className="receipt-line" />
                <div className="row between"><span>{isTa ? 'கூட்டுத்தொகை' : 'Subtotal'}</span><span>₹{Number(receiptSale.subtotal).toFixed(2)}</span></div>
                <div className="row between"><span>{isTa ? 'ஜி.எஸ்.டி (GST)' : 'GST'}</span><span>₹{Number(receiptSale.tax).toFixed(2)}</span></div>
                {Number(receiptSale.discount) > 0 && (
                  <div className="row between"><span>{isTa ? 'தள்ளுபடி' : 'Discount'}</span><span>-₹{Number(receiptSale.discount).toFixed(2)}</span></div>
                )}
                <div className="row between" style={{ fontSize: 16, fontWeight: 800, marginTop: 6 }}>
                  <span>{isTa ? 'மொத்த தொகை' : isBoth ? 'TOTAL / மொத்தம்' : 'TOTAL'}</span>
                  <span>₹{Number(receiptSale.total).toFixed(2)}</span>
                </div>
                {totalSaved > 0 && (
                  <div style={{ marginTop: 8, padding: '6px 8px', border: '1px dashed #1f6a50', textAlign: 'center', fontWeight: 800 }}>
                    {isTa
                      ? `🎉 நீங்கள் சேமித்த தொகை: ₹${totalSaved.toFixed(2)}`
                      : isBoth
                      ? `🎉 You Saved / நீங்கள் சேமித்தது: ₹${totalSaved.toFixed(2)}`
                      : `🎉 You Saved: ₹${totalSaved.toFixed(2)}`}
                  </div>
                )}
                {store.upi_id && Number(receiptSale.total) > 0 && (
                  <div style={{ marginTop: 8 }}>
                    <UpiQr
                      upiId={store.upi_id}
                      storeName={store.store_name}
                      amount={Number(receiptSale.total)}
                      size={thermalWidth === '58mm' ? 108 : 132}
                      note={receiptSale.bill_no}
                    />
                  </div>
                )}
                <div className="receipt-line" />
                <div className="center tiny">
                  {isTa ? 'நன்றி! மீண்டும் வருக!' : (store.receipt_footer || 'Thank you for shopping with us!')}
                </div>
              </div>
              <div className="row gap mt no-print" style={{ justifyContent: 'flex-end' }}>
                <button className="btn" onClick={() => setReceiptSale(null)}>Close</button>
                <button className="btn btn-primary" onClick={() => window.print()}>
                  {isTa ? 'பில் அச்சிடு' : 'Print Receipt'}
                </button>
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
}
