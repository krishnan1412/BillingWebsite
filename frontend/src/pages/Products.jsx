import { useEffect, useRef, useState } from 'react';
import { Html5Qrcode, Html5QrcodeSupportedFormats } from 'html5-qrcode';
import { api } from '../api';
import { playBeep } from '../utils/sound';

const empty = { name:'', tamil_name:'', image_url:'', barcode:'', category_id:'', unit:'pcs', cost_price:0, mrp:0, sell_price:0, gst_percent:0, stock_qty:0, reorder_level:5, active:true };

export default function Products() {
  const [products, setProducts] = useState([]);
  const [categories, setCategories] = useState([]);
  const [q, setQ] = useState('');
  const [form, setForm] = useState(empty);
  const [editing, setEditing] = useState(null);
  const [catName, setCatName] = useState('');
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');
  const [adjust, setAdjust] = useState({ product_id:'', change_qty:0, movement_type:'purchase', note:'' });
  const [labelProduct, setLabelProduct] = useState(null);
  const [cameraOpen, setCameraOpen] = useState(false);
  const [photoCamOpen, setPhotoCamOpen] = useState(false);
  const [fetchingImg, setFetchingImg] = useState(false);
  const scannerRef = useRef(null);
  const videoRef = useRef(null);
  const streamRef = useRef(null);

  const load = async () => {
    const [p, c] = await Promise.all([api(`/products?q=${encodeURIComponent(q)}`), api('/products/categories')]);
    setProducts(p); setCategories(c);
  };
  useEffect(() => { load().catch(e=>setErr(e.message)); }, []);
  useEffect(() => { const t=setTimeout(()=>load().catch(()=>{}), 250); return ()=>clearTimeout(t); }, [q]);

  const save = async (e) => {
    e.preventDefault(); setErr(''); setMsg('');
    if (/^\d{6,}$/.test((form.name || '').trim())) {
      handleScannedBarcode(form.name.trim());
      return;
    }
    const sell = Number(form.sell_price || 0);
    if (sell <= 0) {
      setErr('Please enter a Selling Price greater than ₹0 before saving.');
      return;
    }
    const mrpVal = Number(form.mrp || 0) || sell;
    const payload = {
      ...form,
      tamil_name: form.tamil_name || null,
      image_url: form.image_url || null,
      category_id: form.category_id ? Number(form.category_id) : null,
      cost_price: Number(form.cost_price || 0),
      mrp: mrpVal,
      sell_price: sell,
      gst_percent: Number(form.gst_percent || 0),
      stock_qty: Number(form.stock_qty || 0),
      reorder_level: Number(form.reorder_level || 0),
    };
    try {
      if (editing) { await api(`/products/${editing}`, { method:'PUT', body: JSON.stringify(payload) }); setMsg('Product updated'); }
      else { await api('/products', { method:'POST', body: JSON.stringify(payload) }); setMsg('Product added'); }
      setForm(empty); setEditing(null); load();
    } catch (e) { setErr(e.message); }
  };

  const edit = (p) => { setEditing(p.id); setForm({ name:p.name, tamil_name:p.tamil_name||'', image_url:p.image_url||'', barcode:p.barcode||'', category_id:p.category_id||'', unit:p.unit||'pcs', cost_price:p.cost_price, mrp:p.mrp||p.sell_price, sell_price:p.sell_price, gst_percent:p.gst_percent, stock_qty:p.stock_qty, reorder_level:p.reorder_level, active:p.active }); window.scrollTo({top:0,behavior:'smooth'}); };
  const remove = async (id) => { if(!confirm('Delete this product?')) return; try { await api(`/products/${id}`, {method:'DELETE'}); load(); } catch(e){ setErr(e.message); } };
  const addCategory = async () => { if(!catName.trim()) return; try { await api('/products/categories', {method:'POST', body:JSON.stringify({name:catName.trim()})}); setCatName(''); load(); } catch(e){ setErr(e.message); } };
  const doAdjust = async (e) => {
    e.preventDefault(); setErr(''); setMsg('');
    try {
      await api('/stock/adjust', {method:'POST', body: JSON.stringify({ ...adjust, product_id:Number(adjust.product_id), change_qty:Number(adjust.change_qty) })});
      setMsg('Stock updated'); setAdjust({ product_id:'', change_qty:0, movement_type:'purchase', note:'' }); load();
    } catch(e){ setErr(e.message); }
  };

  const downloadSampleCsv = () => {
    const sample = [
      'name,tamil_name,barcode,category,unit,cost_price,mrp,sell_price,gst_percent,stock_qty,reorder_level',
      'Ponni Rice 1kg,பொன்னி அரிசி 1kg,8901234567890,Groceries,kg,52,65,60,0,50,10',
      'Sunflower Oil 1L,சூரியகாந்தி எண்ணெய் 1L,8901234567891,Oils,ltr,118,145,135,5,30,5',
    ].join('\n');
    const blob = new Blob([sample], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'products_sample_import.csv';
    a.click();
    URL.revokeObjectURL(url);
  };

  const exportProductsCsv = () => {
    const headers = ['name', 'tamil_name', 'barcode', 'unit', 'cost_price', 'mrp', 'sell_price', 'gst_percent', 'stock_qty', 'reorder_level'];
    const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const rows = products.map(p => headers.map(h => esc(p[h])).join(','));
    const csv = [headers.join(','), ...rows].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `products_export_${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImportCsv = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setErr(''); setMsg('');
    try {
      const csv_text = await file.text();
      const res = await api('/products/import-csv', {
        method: 'POST',
        body: JSON.stringify({ csv_text }),
      });
      setMsg(`CSV Import complete: ${res.created} created, ${res.updated} updated, ${res.skipped} skipped.`);
      load();
    } catch (ex) {
      setErr(ex.message);
    }
    e.target.value = '';
  };

  const handleScannedBarcode = async (code) => {
    const clean = (code || '').trim();
    if (!clean) return;
    setErr(''); setMsg('');
    try {
      const existing = await api(`/products/barcode/${encodeURIComponent(clean)}`);
      playBeep('ok');
      edit(existing);
      setMsg(`Loaded existing product "${existing.name}" (${clean}) for editing.`);
    } catch {
      playBeep('ok');
      setEditing(null);
      let ext = { name: '', tamil_name: '' };
      try {
        ext = await api(`/products/lookup-external/${encodeURIComponent(clean)}`);
      } catch {}
      setForm({
        ...empty,
        barcode: clean,
        name: ext.name || '',
        tamil_name: ext.tamil_name || '',
        image_url: ext.image_url || '',
      });
      setMsg(`New barcode ${clean} scanned! Enter price & stock and click Add product.`);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  const stopCamera = async () => {
    if (scannerRef.current) {
      try { await scannerRef.current.stop(); } catch {}
      try { scannerRef.current.clear(); } catch {}
      scannerRef.current = null;
    }
    setCameraOpen(false);
  };

  const startCameraScan = () => {
    setErr('');
    setCameraOpen(true);
    setTimeout(async () => {
      try {
        const html5Qr = new Html5Qrcode('product-camera-reader', {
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
        scannerRef.current = html5Qr;
        await html5Qr.start(
          { facingMode: 'environment' },
          { fps: 12, qrbox: { width: 260, height: 140 } },
          async (decodedText) => {
            await stopCamera();
            handleScannedBarcode(decodedText);
          },
          () => {}
        );
      } catch (e) {
        setErr('Camera access failed. Please allow camera permission or use a USB scanner.');
        setCameraOpen(false);
      }
    }, 100);
  };

  const autoFetchImage = async (productName) => {
    const qName = (productName || form.name || '').trim();
    if (!qName) return;
    setFetchingImg(true);
    setErr('');
    try {
      const r = await api(`/products/auto-image?name=${encodeURIComponent(qName)}`);
      if (r.found && r.image_url) {
        setForm(prev => ({ ...prev, image_url: r.image_url }));
        setMsg('Product image auto-fetched from online! You can Remove or Retake if not good.');
      } else {
        setErr('No online image found for this name — you can Upload or Take Photo with Camera.');
      }
    } catch (ex) {
      setErr(ex.message);
    } finally {
      setFetchingImg(false);
    }
  };

  const stopPhotoCamera = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach(t => t.stop());
      streamRef.current = null;
    }
    setPhotoCamOpen(false);
  };

  const startPhotoCamera = async () => {
    setErr('');
    setPhotoCamOpen(true);
    setTimeout(async () => {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: 'environment' },
          audio: false,
        });
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play();
        }
      } catch {
        setErr('Camera access failed. Please allow camera permission or use Upload.');
        setPhotoCamOpen(false);
      }
    }, 80);
  };

  const capturePhoto = () => {
    const video = videoRef.current;
    if (!video || !video.videoWidth) return;
    const max = 420;
    const scale = Math.min(1, max / Math.max(video.videoWidth, video.videoHeight));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(video.videoWidth * scale);
    canvas.height = Math.round(video.videoHeight * scale);
    canvas.getContext('2d').drawImage(video, 0, 0, canvas.width, canvas.height);
    setForm(prev => ({ ...prev, image_url: canvas.toDataURL('image/jpeg', 0.8) }));
    stopPhotoCamera();
    setMsg('Photo captured! Click Add/Update product to save.');
  };

  useEffect(() => () => { stopCamera(); stopPhotoCamera(); }, []);

  const handleImageUpload = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const max = 420;
        const scale = Math.min(1, max / Math.max(img.width, img.height));
        const canvas = document.createElement('canvas');
        canvas.width = Math.round(img.width * scale);
        canvas.height = Math.round(img.height * scale);
        canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
        setForm(prev => ({ ...prev, image_url: canvas.toDataURL('image/jpeg', 0.78) }));
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  return (
    <div className="page">
      <div className="page-head">
        <div><h2>Products & Stock</h2><p className="muted">Manage items, barcodes, bulk CSV import/export, and inventory</p></div>
        <div className="row gap" style={{ flexWrap: 'wrap' }}>
          <button type="button" className="btn btn-primary" onClick={startCameraScan}>📷 Scan Barcode (Camera)</button>
          <button
            type="button"
            className="btn btn-accent"
            disabled={fetchingImg}
            onClick={async () => {
              setFetchingImg(true); setErr(''); setMsg('');
              try {
                const res = await api('/products/auto-fill-images', { method: 'POST' });
                setMsg(`Auto-fetched images for ${res.updated} of ${res.checked} products!`);
                load();
              } catch (ex) { setErr(ex.message); }
              finally { setFetchingImg(false); }
            }}
          >
            {fetchingImg ? '⏳ Fetching...' : '✨ Auto-Fill Missing Images'}
          </button>
          <label className="btn" style={{ cursor: 'pointer', margin: 0 }}>
            📥 Import CSV
            <input type="file" accept=".csv,text/csv" style={{ display: 'none' }} onChange={handleImportCsv} />
          </label>
          <button type="button" className="btn" onClick={downloadSampleCsv}>📄 Sample CSV</button>
          <button type="button" className="btn" onClick={exportProductsCsv}>📤 Export CSV</button>
        </div>
      </div>
      {err && <div className="error mb">{err}</div>}
      {msg && <div className="success mb">{msg}</div>}

      <div className="grid-2">
        <div className="card">
          <h3>{editing ? 'Edit product' : 'Add product'}</h3>
          <form onSubmit={save} className="form grid-form">
            <label>
              Name (English / தமிழ்)
              <input
                value={form.name}
                onChange={e=>setForm({...form,name:e.target.value})}
                onKeyDown={e => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    if (/^\d{6,}$/.test((form.name || '').trim())) {
                      handleScannedBarcode(form.name.trim());
                    }
                  }
                }}
                onBlur={() => {
                  if (form.name.trim() && !/^\d{6,}$/.test(form.name.trim()) && !form.image_url) autoFetchImage(form.name);
                }}
                placeholder="e.g. Ponni Rice 1kg"
                required
              />
            </label>
            <label>
              Tamil Name (தமிழ் பெயர்)
              <div className="row gap">
                <input style={{ flex: 1 }} value={form.tamil_name} onChange={e=>setForm({...form,tamil_name:e.target.value})} placeholder="e.g. பொன்னி அரிசி 1kg" />
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={async () => {
                    if (!form.name.trim()) return;
                    try {
                      const r = await api(`/products/translate?text=${encodeURIComponent(form.name)}`);
                      setForm(prev => ({ ...prev, tamil_name: r.tamil || prev.tamil_name }));
                    } catch {}
                  }}
                >
                  🌐 தமிழ்
                </button>
              </div>
            </label>
            <label>
              Barcode (USB / Barcode-to-PC / Camera scan)
              <div className="row gap">
                <input
                  style={{ flex: 1 }}
                  value={form.barcode}
                  onChange={e=>setForm({...form,barcode:e.target.value})}
                  onKeyDown={e => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleScannedBarcode(form.barcode);
                    }
                  }}
                  placeholder="Scan barcode & Enter..."
                />
                <button type="button" className="btn btn-sm" onClick={startCameraScan} title="Scan using Webcam or Phone Camera">📷</button>
              </div>
            </label>
            <label>
              Product Photo (Auto-download / Upload / Retake)
              <div className="row gap center-v" style={{ flexWrap: 'wrap' }}>
                <input style={{ flex: 1, minWidth: 140 }} value={form.image_url} onChange={e=>setForm({...form,image_url:e.target.value})} placeholder="Auto-fetched or paste URL" />
                <button type="button" className="btn btn-sm" disabled={fetchingImg} onClick={() => autoFetchImage(form.name)} title="Auto-download image from online">
                  {fetchingImg ? '⏳...' : '✨ Auto'}
                </button>
                <button type="button" className="btn btn-sm" onClick={startPhotoCamera} title="Take / Retake Photo using Camera">
                  📸 Take
                </button>
                <label className="btn btn-sm" style={{ cursor: 'pointer', margin: 0 }}>
                  🖼️ Upload
                  <input type="file" accept="image/*" style={{ display: 'none' }} onChange={handleImageUpload} />
                </label>
              </div>
              {form.image_url && (
                <div className="row gap center-v" style={{ marginTop: 6 }}>
                  <img src={form.image_url} alt="Preview" style={{ width: 72, height: 72, objectFit: 'cover', borderRadius: 8, border: '1px solid var(--line)' }} />
                  <div className="row gap" style={{ flexWrap: 'wrap' }}>
                    <button type="button" className="btn btn-sm" onClick={startPhotoCamera}>📸 Retake</button>
                    <button type="button" className="btn btn-sm" style={{ color: 'var(--danger)' }} onClick={() => setForm(prev => ({ ...prev, image_url: '' }))}>🗑️ Remove</button>
                  </div>
                </div>
              )}
            </label>
            <label>Category
              <select value={form.category_id} onChange={e=>setForm({...form,category_id:e.target.value})}>
                <option value="">None</option>
                {categories.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </label>
            <label>
              Sell By / Unit
              <select value={form.unit} onChange={e=>setForm({...form,unit:e.target.value})}>
                <optgroup label="Quantity (Count)">
                  <option value="pcs">pcs (Piece / Quantity)</option>
                  <option value="pkt">pkt (Packet)</option>
                  <option value="box">box (Box)</option>
                  <option value="bottle">bottle (Bottle)</option>
                  <option value="dozen">dozen (Dozen)</option>
                </optgroup>
                <optgroup label="Measured (Weight / Volume)">
                  <option value="kg">kg (Measured Weight - Kilogram)</option>
                  <option value="g">g (Grams)</option>
                  <option value="ltr">ltr (Measured Volume - Litre)</option>
                  <option value="ml">ml (Millilitre)</option>
                </optgroup>
              </select>
            </label>
            <label>Purchase / Cost Price (₹) <input type="number" step="0.01" value={form.cost_price} onChange={e=>setForm({...form,cost_price:e.target.value})} /></label>
            <label>Actual Price / MRP (₹) <input type="number" step="0.01" value={form.mrp} onChange={e=>setForm({...form,mrp:e.target.value})} placeholder="Actual MRP" /></label>
            <label>Offer / Selling Price (₹) <input type="number" step="0.01" value={form.sell_price} onChange={e=>setForm({...form,sell_price:e.target.value})} placeholder="Offer price" /></label>
            <label>GST % <input type="number" step="0.01" value={form.gst_percent} onChange={e=>setForm({...form,gst_percent:e.target.value})} /></label>
            <label>Reorder level <input type="number" step="0.01" value={form.reorder_level} onChange={e=>setForm({...form,reorder_level:e.target.value})} /></label>
            {!editing && <label>Opening stock <input type="number" step="0.01" value={form.stock_qty} onChange={e=>setForm({...form,stock_qty:e.target.value})} /></label>}
            <label className="check"><input type="checkbox" checked={form.active} onChange={e=>setForm({...form,active:e.target.checked})} /> Active</label>
            <div className="row gap">
              <button className="btn btn-primary" type="submit">{editing ? 'Update' : 'Add product'}</button>
              {editing && <button type="button" className="btn" onClick={()=>{setEditing(null); setForm(empty);}}>Cancel</button>}
            </div>
          </form>
          <hr className="sep" />
          <h4>Add category</h4>
          <div className="row gap">
            <input placeholder="Category name" value={catName} onChange={e=>setCatName(e.target.value)} />
            <button className="btn" onClick={addCategory} type="button">Add</button>
          </div>
        </div>

        <div className="card">
          <h3>Stock adjustment / purchase in</h3>
          <form onSubmit={doAdjust} className="form">
            <label>Product
              <select value={adjust.product_id} onChange={e=>setAdjust({...adjust,product_id:e.target.value})} required>
                <option value="">Select product</option>
                {products.map(p=><option key={p.id} value={p.id}>{p.name} ({p.stock_qty} {p.unit})</option>)}
              </select>
            </label>
            <label>Quantity change (+in / -out) <input type="number" step="0.01" value={adjust.change_qty} onChange={e=>setAdjust({...adjust,change_qty:e.target.value})} required /></label>
            <label>Type
              <select value={adjust.movement_type} onChange={e=>setAdjust({...adjust,movement_type:e.target.value})}>
                <option value="purchase">Purchase In</option>
                <option value="adjustment">Adjustment</option>
                <option value="return">Return</option>
                <option value="damage">Damage/Loss</option>
              </select>
            </label>
            <label>Note <input value={adjust.note} onChange={e=>setAdjust({...adjust,note:e.target.value})} /></label>
            <button className="btn btn-primary" type="submit">Apply</button>
          </form>
          <p className="muted tiny mt">Tip: use negative quantity for damage/loss. Billing automatically reduces stock.</p>
        </div>
      </div>

      <div className="card mt">
        <div className="row between center-v">
          <h3>Product list</h3>
          <input className="search" placeholder="Search name or barcode..." value={q} onChange={e=>setQ(e.target.value)} />
        </div>
        <div className="table-wrap">
          <table>
            <thead><tr><th>Name</th><th>Barcode</th><th>Price</th><th>GST</th><th>Stock</th><th>Reorder</th><th></th></tr></thead>
            <tbody>
              {products.length===0 && <tr><td colSpan="7" className="muted center">No products</td></tr>}
              {products.map(p => (
                <tr key={p.id} className={p.stock_qty <= p.reorder_level ? 'low' : ''}>
                  <td>{p.name}<div className="tiny muted">{p.unit} {(!p.active) && '• inactive'}</div></td>
                  <td className="mono">{p.barcode || '-'}</td>
                  <td>₹ {Number(p.sell_price).toFixed(2)}</td>
                  <td>{p.gst_percent}%</td>
                  <td><b>{p.stock_qty}</b></td>
                  <td>{p.reorder_level}</td>
                  <td className="actions">
                    <button className="btn-link" onClick={() => setLabelProduct(p)}>🏷️ Label</button>
                    <button className="btn-link" onClick={()=>edit(p)}>Edit</button>
                    <button className="btn-link danger" onClick={()=>remove(p.id)}>Delete</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {labelProduct && (
        <div className="modal-backdrop" onClick={() => setLabelProduct(null)}>
          <div className="modal" onClick={e => e.stopPropagation()}>
            <div className="receipt" style={{ border: '2px solid #183a30', borderRadius: 10, padding: 16, textAlign: 'center' }}>
              <div style={{ fontWeight: 800, fontSize: 14 }}>VK MALLIGAI KADAI</div>
              <div style={{ fontSize: 16, fontWeight: 700, margin: '6px 0 2px' }}>{labelProduct.name}</div>
              {labelProduct.tamil_name && <div style={{ fontSize: 13, color: '#444', marginBottom: 4 }}>{labelProduct.tamil_name}</div>}
              <div style={{ fontSize: 18, fontWeight: 800, color: '#183a30' }}>
                Price: ₹{Number(labelProduct.sell_price).toFixed(2)} / {labelProduct.unit || 'pcs'}
                {Number(labelProduct.mrp || 0) > Number(labelProduct.sell_price || 0) && (
                  <span style={{ fontSize: 12, color: '#666', marginLeft: 6, textDecoration: 'line-through' }}>
                    MRP ₹{Number(labelProduct.mrp).toFixed(2)}
                  </span>
                )}
              </div>
              <div style={{ margin: '12px auto 4px', display: 'flex', justifyContent: 'center', gap: 2, height: 42 }}>
                {(labelProduct.barcode || `VK${String(labelProduct.id).padStart(6, '0')}`).split('').map((ch, i) => (
                  <span
                    key={i}
                    style={{
                      display: 'inline-block',
                      width: (ch.charCodeAt(0) % 3) + 2,
                      height: '100%',
                      background: '#111',
                    }}
                  />
                ))}
              </div>
              <div className="mono" style={{ letterSpacing: 2, fontWeight: 700 }}>
                {labelProduct.barcode || `VK${String(labelProduct.id).padStart(6, '0')}`}
              </div>
            </div>
            <div className="row gap mt no-print" style={{ justifyContent: 'flex-end' }}>
              <button className="btn" onClick={() => setLabelProduct(null)}>Close</button>
              <button className="btn btn-primary" onClick={() => window.print()}>Print Sticker</button>
            </div>
          </div>
        </div>
      )}
      {cameraOpen && (
        <div className="modal-backdrop" onClick={stopCamera}>
          <div className="modal" onClick={e => e.stopPropagation()}>
            <h3 style={{ marginTop: 0 }}>📷 Scan Product Barcode</h3>
            <p className="tiny muted" style={{ marginBottom: 10 }}>
              Point your webcam or phone camera at the barcode. Existing products will open for editing; new barcodes will auto-fill for adding.
            </p>
            <div id="product-camera-reader" style={{ width: '100%', borderRadius: 12, overflow: 'hidden' }} />
            <div className="row mt" style={{ justifyContent: 'flex-end' }}>
              <button className="btn" onClick={stopCamera}>Close Camera</button>
            </div>
          </div>
        </div>
      )}
      {photoCamOpen && (
        <div className="modal-backdrop" onClick={stopPhotoCamera}>
          <div className="modal" onClick={e => e.stopPropagation()}>
            <h3 style={{ marginTop: 0 }}>📸 Take / Retake Product Photo</h3>
            <video ref={videoRef} playsInline muted style={{ width: '100%', borderRadius: 12, background: '#000' }} />
            <div className="row gap mt" style={{ justifyContent: 'flex-end' }}>
              <button type="button" className="btn" onClick={stopPhotoCamera}>Cancel</button>
              <button type="button" className="btn btn-primary" onClick={capturePhoto}>📸 Capture Photo</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
