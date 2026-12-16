import { useEffect, useState } from 'react';
import { api } from '../api';

export default function Suppliers() {
  const [suppliers, setSuppliers] = useState([]);
  const [txns, setTxns] = useState([]);
  const [lowStock, setLowStock] = useState([]);
  const [billImport, setBillImport] = useState({ supplier_id: '', invoice_no: '' });
  const [billPreview, setBillPreview] = useState(null); // { image, items: [...] }
  const [parsingBill, setParsingBill] = useState(false);
  const [restockSupId, setRestockSupId] = useState('');
  const [form, setForm] = useState({ name: '', phone: '', gstin: '', address: '', note: '' });
  const [txnForm, setTxnForm] = useState({ supplier_id: '', txn_type: 'bill', amount: '', invoice_no: '', note: '' });
  const [err, setErr] = useState('');
  const [msg, setMsg] = useState('');

  const load = async () => {
    const [s, t, prods] = await Promise.all([
      api('/suppliers'),
      api('/suppliers/transactions?limit=50'),
      api('/products'),
    ]);
    setSuppliers(s);
    setTxns(t);
    setLowStock((prods || []).filter(p => p.active && Number(p.stock_qty || 0) <= Number(p.reorder_level || 5)));
  };
  useEffect(() => { load().catch(e => setErr(e.message)); }, []);

  const downloadSampleBillCsv = () => {
    const sample = [
      'name,barcode,qty,unit,purchase_rate,mrp,sell_price',
      'Ponni Rice 1kg,8901234567890,25,kg,52,65,60',
      'Sunflower Oil 1L,8901234567891,20,ltr,118,145,135',
    ].join('\n');
    const blob = new Blob([sample], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'supplier_bill_sample.csv';
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleBillImageUpload = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setErr(''); setMsg('');
    setParsingBill(true);
    const reader = new FileReader();
    reader.onload = async () => {
      try {
        const image_data = reader.result;
        const res = await api('/suppliers/parse-bill-image', {
          method: 'POST',
          body: JSON.stringify({ image_data }),
        });
        if (res.invoice_no && !billImport.invoice_no) {
          setBillImport(prev => ({ ...prev, invoice_no: res.invoice_no }));
        }
        setBillPreview({ image: image_data, items: res.items || [] });
        if (res.note) setMsg(res.note);
        else setMsg(`Extracted ${res.items?.length || 0} item(s) from bill photo (${res.engine}). Verify and click Confirm & Update Stock!`);
      } catch (ex) {
        setErr(ex.message);
      } finally {
        setParsingBill(false);
      }
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const applyScannedBill = async () => {
    if (!billPreview?.items?.length) return;
    setErr(''); setMsg('');
    try {
      const res = await api('/suppliers/apply-bill-items', {
        method: 'POST',
        body: JSON.stringify({
          supplier_id: billImport.supplier_id ? Number(billImport.supplier_id) : null,
          invoice_no: billImport.invoice_no,
          items: billPreview.items,
        }),
      });
      setMsg(res.message);
      setBillPreview(null);
      setBillImport(prev => ({ ...prev, invoice_no: '' }));
      load();
    } catch (ex) {
      setErr(ex.message);
    }
  };

  const handleImportBillCsv = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setErr(''); setMsg('');
    try {
      const csv_text = await file.text();
      const res = await api('/suppliers/import-bill-csv', {
        method: 'POST',
        body: JSON.stringify({
          supplier_id: billImport.supplier_id ? Number(billImport.supplier_id) : null,
          invoice_no: billImport.invoice_no,
          csv_text,
        }),
      });
      setMsg(res.message);
      setBillImport({ ...billImport, invoice_no: '' });
      load();
    } catch (ex) {
      setErr(ex.message);
    }
    e.target.value = '';
  };

  const sendRestockWhatsApp = () => {
    if (lowStock.length === 0) return;
    const sup = suppliers.find(s => String(s.id) === String(restockSupId));
    const phone = (sup?.phone || '').replace(/\D/g, '');
    const waPhone = phone.length === 10 ? `91${phone}` : phone;
    const lines = [
      `📦 *RESTOCK PURCHASE ORDER*${sup ? ` — ${sup.name}` : ''}`,
      `Date: ${new Date().toLocaleDateString()}`,
      '',
      ...lowStock.map((p, i) => `${i + 1}. ${p.name} (Left: ${p.stock_qty} ${p.unit || 'pcs'})`),
      '',
      'Please confirm availability & delivery time.',
    ].join('\n');
    const base = waPhone ? `https://wa.me/${waPhone}` : 'https://wa.me/';
    window.open(`${base}?text=${encodeURIComponent(lines)}`, '_blank');
  };

  const addSupplier = async (e) => {
    e.preventDefault(); setErr(''); setMsg('');
    try {
      await api('/suppliers', { method: 'POST', body: JSON.stringify(form) });
      setForm({ name: '', phone: '', gstin: '', address: '', note: '' });
      setMsg('Supplier added.');
      load();
    } catch (ex) { setErr(ex.message); }
  };

  const addTxn = async (e) => {
    e.preventDefault(); setErr(''); setMsg('');
    try {
      await api('/suppliers/transactions', {
        method: 'POST',
        body: JSON.stringify({
          supplier_id: Number(txnForm.supplier_id),
          txn_type: txnForm.txn_type,
          amount: Number(txnForm.amount),
          invoice_no: txnForm.invoice_no || null,
          note: txnForm.note || null,
        }),
      });
      setTxnForm({ supplier_id: txnForm.supplier_id, txn_type: 'bill', amount: '', invoice_no: '', note: '' });
      setMsg(txnForm.txn_type === 'payment' ? 'Supplier payment recorded.' : 'Purchase bill recorded.');
      load();
    } catch (ex) { setErr(ex.message); }
  };

  const removeSupplier = async (s) => {
    if (!confirm(`Delete supplier "${s.name}" and its ledger?`)) return;
    setErr(''); setMsg('');
    try {
      await api(`/suppliers/${s.id}`, { method: 'DELETE' });
      setMsg(`Supplier "${s.name}" removed.`);
      load();
    } catch (ex) { setErr(ex.message); }
  };

  const totalDue = suppliers.reduce((acc, s) => acc + Math.max(0, Number(s.balance_due || 0)), 0);

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h2>Suppliers & Purchase Bills</h2>
          <p className="muted">Track wholesalers, purchase invoices, and pending supplier payments</p>
        </div>
        <div className="card stat" style={{ padding: '10px 18px' }}>
          <div className="stat-label">Total Payable to Suppliers</div>
          <div className="stat-value" style={{ fontSize: 20 }}>₹ {totalDue.toFixed(2)}</div>
        </div>
      </div>

      {err && <div className="error mb">{err}</div>}
      {msg && <div className="success mb">{msg}</div>}

      <div className="grid-2 mb">
        <div className="card">
          <h3>📸 Upload Supplier Bill Photo (PNG / JPG) → Auto-Update Stock</h3>
          <p className="tiny muted mb">Upload a photo of your supplier's bill — items, quantities, and rates are extracted automatically so you can verify &amp; update stock in 1 click!</p>
          <div className="form">
            <div className="grid-form">
              <label>
                Supplier (Optional)
                <select value={billImport.supplier_id} onChange={e => setBillImport({ ...billImport, supplier_id: e.target.value })}>
                  <option value="">-- Select Supplier --</option>
                  {suppliers.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
                </select>
              </label>
              <label>
                Invoice / Bill No
                <input value={billImport.invoice_no} onChange={e => setBillImport({ ...billImport, invoice_no: e.target.value })} placeholder="e.g. INV-2026-01" />
              </label>
            </div>
            <div className="row gap" style={{ flexWrap: 'wrap' }}>
              <label className="btn btn-primary" style={{ cursor: 'pointer', margin: 0 }}>
                {parsingBill ? '⏳ Scanning Bill Photo...' : '📸 Upload Bill Photo (PNG / JPG)'}
                <input type="file" accept="image/*" style={{ display: 'none' }} disabled={parsingBill} onChange={handleBillImageUpload} />
              </label>
              <label className="btn" style={{ cursor: 'pointer', margin: 0 }}>
                📥 CSV
                <input type="file" accept=".csv,text/csv" style={{ display: 'none' }} onChange={handleImportBillCsv} />
              </label>
              <button type="button" className="btn btn-sm" onClick={downloadSampleBillCsv}>📄 Sample CSV</button>
            </div>

            {billPreview && (
              <div className="mt" style={{ border: '1px solid var(--line)', borderRadius: 12, padding: 12, background: 'var(--card-subtle)' }}>
                <div className="row between center-v mb" style={{ gap: 8 }}>
                  <strong>Extracted Bill Items ({billPreview.items.length})</strong>
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() => setBillPreview(prev => ({
                      ...prev,
                      items: [...prev.items, { name: '', qty: 1, unit: 'pcs', purchase_rate: 0, mrp: 0, sell_price: 0 }],
                    }))}
                  >
                    + Add Row
                  </button>
                </div>
                <div className="table-wrap">
                  <table>
                    <thead>
                      <tr><th>Product Name</th><th>Qty</th><th>Unit</th><th>Cost ₹</th><th>Sell ₹</th><th></th></tr>
                    </thead>
                    <tbody>
                      {billPreview.items.map((it, idx) => (
                        <tr key={idx}>
                          <td>
                            <input
                              value={it.name}
                              onChange={e => setBillPreview(prev => ({
                                ...prev,
                                items: prev.items.map((r, i) => i === idx ? { ...r, name: e.target.value } : r),
                              }))}
                              placeholder="Product name"
                              style={{ minWidth: 140, padding: '6px 8px' }}
                            />
                          </td>
                          <td>
                            <input
                              type="number"
                              step="0.05"
                              value={it.qty}
                              onChange={e => setBillPreview(prev => ({
                                ...prev,
                                items: prev.items.map((r, i) => i === idx ? { ...r, qty: e.target.value } : r),
                              }))}
                              style={{ width: 68, padding: '6px 8px' }}
                            />
                          </td>
                          <td>
                            <input
                              value={it.unit || 'pcs'}
                              onChange={e => setBillPreview(prev => ({
                                ...prev,
                                items: prev.items.map((r, i) => i === idx ? { ...r, unit: e.target.value } : r),
                              }))}
                              style={{ width: 58, padding: '6px 8px' }}
                            />
                          </td>
                          <td>
                            <input
                              type="number"
                              step="0.01"
                              value={it.purchase_rate}
                              onChange={e => setBillPreview(prev => ({
                                ...prev,
                                items: prev.items.map((r, i) => i === idx ? { ...r, purchase_rate: e.target.value } : r),
                              }))}
                              style={{ width: 78, padding: '6px 8px' }}
                            />
                          </td>
                          <td>
                            <input
                              type="number"
                              step="0.01"
                              value={it.sell_price}
                              onChange={e => setBillPreview(prev => ({
                                ...prev,
                                items: prev.items.map((r, i) => i === idx ? { ...r, sell_price: e.target.value } : r),
                              }))}
                              style={{ width: 78, padding: '6px 8px' }}
                            />
                          </td>
                          <td>
                            <button
                              type="button"
                              className="btn-link danger tiny"
                              onClick={() => setBillPreview(prev => ({ ...prev, items: prev.items.filter((_, i) => i !== idx) }))}
                            >
                              ✕
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <div className="row gap mt" style={{ justifyContent: 'flex-end' }}>
                  <button type="button" className="btn btn-sm" onClick={() => setBillPreview(null)}>Cancel</button>
                  <button type="button" className="btn btn-primary btn-sm" onClick={applyScannedBill}>✅ Confirm &amp; Update Stock</button>
                </div>
              </div>
            )}
          </div>
        </div>

        <div className="card">
          <h3>⚠️ Low-Stock Restock List ({lowStock.length})</h3>
          {lowStock.length === 0 ? (
            <p className="muted tiny">All products are well stocked right now.</p>
          ) : (
            <>
              <div className="row gap mb" style={{ flexWrap: 'wrap' }}>
                <select style={{ flex: 1 }} value={restockSupId} onChange={e => setRestockSupId(e.target.value)}>
                  <option value="">-- Pick Supplier to WhatsApp --</option>
                  {suppliers.map(s => <option key={s.id} value={s.id}>{s.name} {s.phone ? `(${s.phone})` : ''}</option>)}
                </select>
                <button type="button" className="btn btn-primary btn-sm" onClick={sendRestockWhatsApp}>
                  💬 Send Restock on WhatsApp
                </button>
              </div>
              <div className="table-wrap" style={{ maxHeight: 150 }}>
                <table>
                  <thead><tr><th>Product</th><th>Stock Left</th><th>Reorder</th></tr></thead>
                  <tbody>
                    {lowStock.slice(0, 10).map(p => (
                      <tr key={p.id}>
                        <td><strong>{p.name}</strong></td>
                        <td style={{ color: 'var(--danger)', fontWeight: 700 }}>{p.stock_qty} {p.unit}</td>
                        <td className="tiny muted">{p.reorder_level}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>
      </div>

      <div className="grid-2">
        <div className="card">
          <h3>Add New Supplier / Wholesaler</h3>
          <form onSubmit={addSupplier} className="form">
            <label>Supplier Name <input value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} placeholder="e.g. Sri Murugan Traders" required /></label>
            <div className="grid-form">
              <label>Phone <input value={form.phone} onChange={e => setForm({ ...form, phone: e.target.value })} placeholder="9876543210" /></label>
              <label>GSTIN (Optional) <input value={form.gstin} onChange={e => setForm({ ...form, gstin: e.target.value })} placeholder="33AAAAA0000A1Z5" /></label>
            </div>
            <label>Address <input value={form.address} onChange={e => setForm({ ...form, address: e.target.value })} placeholder="Market / City" /></label>
            <label>Note <input value={form.note} onChange={e => setForm({ ...form, note: e.target.value })} placeholder="Items supplied (rice, oil, spices...)" /></label>
            <button className="btn btn-primary" type="submit">Save Supplier</button>
          </form>
        </div>

        <div className="card">
          <h3>Record Purchase Bill / Payment</h3>
          <form onSubmit={addTxn} className="form">
            <label>
              Supplier
              <select value={txnForm.supplier_id} onChange={e => setTxnForm({ ...txnForm, supplier_id: e.target.value })} required>
                <option value="">Select supplier...</option>
                {suppliers.map(s => <option key={s.id} value={s.id}>{s.name} (Due: ₹{s.balance_due.toFixed(2)})</option>)}
              </select>
            </label>
            <div className="grid-form">
              <label>
                Entry Type
                <select value={txnForm.txn_type} onChange={e => setTxnForm({ ...txnForm, txn_type: e.target.value })}>
                  <option value="bill">Purchase Bill (+ Due)</option>
                  <option value="payment">Payment Made (- Due)</option>
                </select>
              </label>
              <label>Amount (₹) <input type="number" step="0.01" min="1" value={txnForm.amount} onChange={e => setTxnForm({ ...txnForm, amount: e.target.value })} required /></label>
            </div>
            <label>Invoice / Ref No <input value={txnForm.invoice_no} onChange={e => setTxnForm({ ...txnForm, invoice_no: e.target.value })} placeholder="e.g. INV-2026-014" /></label>
            <label>Note <input value={txnForm.note} onChange={e => setTxnForm({ ...txnForm, note: e.target.value })} placeholder="e.g. Paid via UPI / Cash" /></label>
            <button className="btn btn-primary" type="submit">Record Entry</button>
          </form>
        </div>
      </div>

      <div className="card mt">
        <h3>Suppliers Directory & Balances</h3>
        <div className="table-wrap">
          <table>
            <thead><tr><th>Supplier</th><th>Phone</th><th>GSTIN</th><th>Note</th><th>Balance Due</th><th></th></tr></thead>
            <tbody>
              {suppliers.length === 0 && <tr><td colSpan="6" className="muted center">No suppliers added yet</td></tr>}
              {suppliers.map(s => (
                <tr key={s.id}>
                  <td><strong>{s.name}</strong>{s.address && <div className="tiny muted">{s.address}</div>}</td>
                  <td className="mono">{s.phone || '-'}</td>
                  <td className="mono tiny">{s.gstin || '-'}</td>
                  <td className="tiny muted">{s.note || '-'}</td>
                  <td>
                    <span className={`pill ${s.balance_due > 0 ? 'out' : 'paid'}`}>
                      ₹ {Number(s.balance_due).toFixed(2)}
                    </span>
                  </td>
                  <td><button className="btn-link danger tiny" onClick={() => removeSupplier(s)}>Delete</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="card mt">
        <h3>Recent Supplier Ledger</h3>
        <div className="table-wrap">
          <table>
            <thead><tr><th>Date</th><th>Supplier</th><th>Type</th><th>Invoice</th><th>Note</th><th>Amount</th></tr></thead>
            <tbody>
              {txns.length === 0 && <tr><td colSpan="6" className="muted center">No supplier transactions yet</td></tr>}
              {txns.map(t => (
                <tr key={t.id}>
                  <td className="tiny muted">{new Date(t.created_at).toLocaleString()}</td>
                  <td><strong>{t.supplier_name}</strong></td>
                  <td><span className={`pill ${t.txn_type === 'payment' ? 'paid' : 'out'}`}>{t.txn_type}</span></td>
                  <td className="mono tiny">{t.invoice_no || '-'}</td>
                  <td className="tiny muted">{t.note || '-'}</td>
                  <td style={{ fontWeight: 700, color: t.amount < 0 ? '#1f6a50' : '#b42318' }}>
                    {t.amount < 0 ? '-' : '+'}₹ {Math.abs(t.amount).toFixed(2)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
