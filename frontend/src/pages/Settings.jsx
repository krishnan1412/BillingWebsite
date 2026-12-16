import { useEffect, useState } from 'react';
import { api } from '../api';
import { DEFAULT_STORE_SETTINGS, fetchStoreSettings, saveCachedStoreSettings } from '../utils/storeSettings';

export default function Settings() {
  const [form, setForm] = useState(DEFAULT_STORE_SETTINGS);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');

  useEffect(() => {
    fetchStoreSettings().then(setForm);
  }, []);

  const save = async (e) => {
    e.preventDefault();
    setErr('');
    setMsg('');
    setSaving(true);
    try {
      const updated = await api('/settings', {
        method: 'PUT',
        body: JSON.stringify(form),
      });
      saveCachedStoreSettings(updated);
      setForm(updated);
      setMsg('Store settings saved! Receipts, sidebar, and UPI QR are now updated.');
    } catch (e) {
      setErr(e.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h2>Store Settings</h2>
          <p className="muted">White-label your shop name, receipt header/footer, GSTIN, and UPI QR ID</p>
        </div>
      </div>

      {err && <div className="error mb">{err}</div>}
      {msg && <div className="success mb">{msg}</div>}

      <div className="card" style={{ maxWidth: 760 }}>
        <form className="form" onSubmit={save}>
          <div className="grid-form">
            <label>
              Store Name (English)
              <input
                value={form.store_name}
                onChange={e => setForm({ ...form, store_name: e.target.value })}
                placeholder="e.g. VK Malligai Kadai"
                required
              />
            </label>
            <label>
              Store Name (Tamil / தமிழ்)
              <input
                value={form.store_name_tamil}
                onChange={e => setForm({ ...form, store_name_tamil: e.target.value })}
                placeholder="e.g. வி.கே. மளிகை கடை"
              />
            </label>
          </div>

          <div className="grid-form">
            <label>
              Tagline / Subtitle
              <input
                value={form.tagline}
                onChange={e => setForm({ ...form, tagline: e.target.value })}
                placeholder="Department Store & Groceries"
              />
            </label>
            <label>
              Phone Number
              <input
                value={form.phone}
                onChange={e => setForm({ ...form, phone: e.target.value })}
                placeholder="e.g. +91 98765 43210"
              />
            </label>
          </div>

          <label>
            Shop Address (printed on bills)
            <input
              value={form.address}
              onChange={e => setForm({ ...form, address: e.target.value })}
              placeholder="e.g. 12 Main Road, Chennai - 600001"
            />
          </label>

          <div className="grid-form">
            <label>
              GSTIN (Optional)
              <input
                value={form.gstin}
                onChange={e => setForm({ ...form, gstin: e.target.value })}
                placeholder="e.g. 33ABCDE1234F1Z5"
              />
            </label>
            <label>
              UPI ID (for Live Payment QR on Billing & Bills)
              <input
                value={form.upi_id}
                onChange={e => setForm({ ...form, upi_id: e.target.value })}
                placeholder="e.g. vkmalligai@okicici"
              />
            </label>
          </div>

          <label>
            Receipt Footer Message
            <input
              value={form.receipt_footer}
              onChange={e => setForm({ ...form, receipt_footer: e.target.value })}
              placeholder="Thank you for shopping with us! Visit again."
            />
          </label>

          <hr className="sep" />
          <h3 style={{ margin: '4px 0' }}>🤖 WhatsApp Auto-Reply Bot Settings</h3>

          <label className="check">
            <input
              type="checkbox"
              checked={form.bot_enabled !== false}
              onChange={e => setForm({ ...form, bot_enabled: e.target.checked })}
            />
            Enable WhatsApp Auto-Reply Bot (replies to Hi, English/Tamil, Online Shopping, Track Delivery)
          </label>

          <label>
            Online Storefront URL (sent in WhatsApp bot &amp; tracking links)
            <input
              value={form.site_url || ''}
              onChange={e => setForm({ ...form, site_url: e.target.value })}
              placeholder="e.g. https://vkmalligai.com"
            />
          </label>

          <div className="grid-form">
            <label>
              Shop Open Hour (24h, e.g. 7 = 7 AM)
              <input
                type="number"
                min="0"
                max="23"
                value={form.shop_open_hour ?? 7}
                onChange={e => setForm({ ...form, shop_open_hour: Number(e.target.value) })}
              />
            </label>
            <label>
              Shop Close Hour (24h, e.g. 22 = 10 PM)
              <input
                type="number"
                min="1"
                max="24"
                value={form.shop_close_hour ?? 22}
                onChange={e => setForm({ ...form, shop_close_hour: Number(e.target.value) })}
              />
            </label>
          </div>

          <div className="grid-form">
            <label>
              Online Delivery Fee (₹, 0 = Free)
              <input
                type="number"
                min="0"
                step="1"
                value={form.delivery_fee ?? 0}
                onChange={e => setForm({ ...form, delivery_fee: Number(e.target.value) })}
              />
            </label>
            <label>
              Free Delivery Above (₹)
              <input
                type="number"
                min="0"
                step="10"
                value={form.free_delivery_min ?? 500}
                onChange={e => setForm({ ...form, free_delivery_min: Number(e.target.value) })}
              />
            </label>
          </div>

          <label>
            Bot Welcome Message (sent when customer messages "Hi")
            <textarea
              rows="5"
              value={form.bot_welcome_text || ''}
              onChange={e => setForm({ ...form, bot_welcome_text: e.target.value })}
              placeholder="🙏 Welcome to {store_name}! ..."
            />
            <span className="tiny muted">Supports {'{store_name}'} and {'{site_url}'} placeholders.</span>
          </label>

          <div className="row gap mt">
            <button className="btn btn-primary" type="submit" disabled={saving}>
              {saving ? 'Saving...' : 'Save Store Settings'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
