import { useEffect, useState } from 'react';
import { api } from '../api';

export default function WhatsApp() {
  const [tab, setTab] = useState('offers');
  const [settings, setSettings] = useState(null);
  const [evo, setEvo] = useState({ api_url: 'http://localhost:8080', api_key: '', instance_name: 'vk_malligai', upi_id: '' });
  const [campaigns, setCampaigns] = useState([]);
  const [logs, setLogs] = useState([]);
  const [logFilter, setLogFilter] = useState('');
  const [offerForm, setOfferForm] = useState({
    title: '',
    target_audience: 'opt_in',
    message: 'வணக்கம் {customer_name}! 🎉 Special Offer at VK Malligai Kadai!\nGet 10% OFF on fresh groceries & staples this weekend. Visit us today!',
  });
  const [testForm, setTestForm] = useState({ phone: '', message: 'வணக்கம்! Hello from VK Malligai Kadai — WhatsApp automation is active.' });
  const [bridge, setBridge] = useState(null);
  const [bridgeLoading, setBridgeLoading] = useState(false);
  const [botRules, setBotRules] = useState([]);
  const [ruleForm, setRuleForm] = useState({ keywords: '', reply_text: '' });
  const [orderLinkPhone, setOrderLinkPhone] = useState('');
  const [botTestMsg, setBotTestMsg] = useState('Hi');
  const [botTestReply, setBotTestReply] = useState('');
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');

  const loadBridgeStatus = () => {
    api('/whatsapp/bridge/status').then(setBridge).catch(() => {});
  };

  const connectBridge = async (forceFresh = false) => {
    setBridgeLoading(true);
    setErr('');
    try {
      const data = await api(`/whatsapp/bridge/connect?force_fresh=${forceFresh}`, { method: 'POST' });
      setBridge(data);
    } catch (e) {
      setErr(e.message);
    } finally {
      setBridgeLoading(false);
    }
  };

  const disconnectBridge = async () => {
    if (!confirm('Disconnect WhatsApp session from the bridge?')) return;
    setBridgeLoading(true);
    try {
      const data = await api('/whatsapp/bridge/disconnect', { method: 'POST' });
      setBridge(data);
      setMsg('WhatsApp disconnected.');
    } catch (e) {
      setErr(e.message);
    } finally {
      setBridgeLoading(false);
    }
  };

  const loadAll = () => {
    api('/whatsapp/settings').then(setSettings).catch(() => {});
    api('/whatsapp/evolution').then(setEvo).catch(() => {});
    api('/whatsapp/campaigns').then(setCampaigns).catch(() => {});
    api(`/whatsapp/logs${logFilter ? `?message_type=${logFilter}` : ''}`).then(setLogs).catch(() => {});
    api('/whatsapp/bot-rules').then(setBotRules).catch(() => {});
    loadBridgeStatus();
  };

  const addBotRule = async (e) => {
    e.preventDefault();
    setErr(''); setMsg('');
    try {
      await api('/whatsapp/bot-rules', { method: 'POST', body: JSON.stringify(ruleForm) });
      setRuleForm({ keywords: '', reply_text: '' });
      setMsg('Custom auto-reply rule added!');
      api('/whatsapp/bot-rules').then(setBotRules).catch(() => {});
    } catch (ex) {
      setErr(ex.message);
    }
  };

  const sendOrderLinkNow = async (e) => {
    e.preventDefault();
    setErr(''); setMsg('');
    if (!orderLinkPhone.trim()) return;
    try {
      const link = window.location.origin;
      const body = `🙏 வணக்கம்! Order fresh groceries online from *${settings?.store_name || 'VK Malligai Kadai'}*:\n🛒 ${link}\n\nBrowse all products with photos & live prices and order for fast home delivery!`;
      const res = await api('/whatsapp/test', {
        method: 'POST',
        body: JSON.stringify({ phone: orderLinkPhone.trim(), message: body }),
      });
      setMsg(`Order link sent to +${res.recipient_phone} (${res.status.toUpperCase()})`);
      setOrderLinkPhone('');
      loadAll();
    } catch (ex) {
      setErr(ex.message);
    }
  };

  const testBotFlow = async (e) => {
    e.preventDefault();
    setErr('');
    try {
      const res = await api('/whatsapp/incoming', {
        method: 'POST',
        body: JSON.stringify({ phone: '919999999999', message: botTestMsg, dry_run: true }),
      });
      setBotTestReply(res.replied ? res.reply : '(No matching rule for this message — add a custom rule below!)');
    } catch (ex) {
      setErr(ex.message);
    }
  };

  const deleteBotRule = async (id) => {
    if (!confirm('Delete this auto-reply rule?')) return;
    setErr(''); setMsg('');
    try {
      await api(`/whatsapp/bot-rules/${id}`, { method: 'DELETE' });
      setMsg('Auto-reply rule deleted.');
      api('/whatsapp/bot-rules').then(setBotRules).catch(() => {});
    } catch (ex) {
      setErr(ex.message);
    }
  };

  useEffect(() => { loadAll(); }, [logFilter]);

  useEffect(() => {
    if (!bridge || bridge.connected || !bridge.qrDataUrl) return;
    const t = setInterval(loadBridgeStatus, 3000);
    return () => clearInterval(t);
  }, [bridge?.connected, bridge?.qrDataUrl]);

  const saveSettings = async (e) => {
    e.preventDefault();
    setErr(''); setMsg('');
    try {
      const updated = await api('/whatsapp/settings', { method: 'PUT', body: JSON.stringify(settings) });
      const updatedEvo = await api('/whatsapp/evolution', { method: 'PUT', body: JSON.stringify(evo) });
      setSettings(updated);
      setEvo(updatedEvo);
      setMsg('WhatsApp & Evolution API settings saved.');
    } catch (e) {
      setErr(e.message);
    }
  };

  const sendOffer = async (e) => {
    e.preventDefault();
    setErr(''); setMsg('');
    try {
      const c = await api('/whatsapp/campaigns', { method: 'POST', body: JSON.stringify(offerForm) });
      setMsg(`Offer "${c.title}" sent to ${c.sent_count} customer(s).`);
      setOfferForm({ ...offerForm, title: '' });
      loadAll();
    } catch (e) {
      setErr(e.message);
    }
  };

  const sendTest = async (e) => {
    e.preventDefault();
    setErr(''); setMsg('');
    try {
      const res = await api('/whatsapp/test', { method: 'POST', body: JSON.stringify(testForm) });
      setMsg(`Test message status: ${res.status.toUpperCase()} (+${res.recipient_phone})`);
      loadAll();
    } catch (e) {
      setErr(e.message);
    }
  };

  const triggerLowStock = async () => {
    setErr(''); setMsg('');
    try {
      const res = await api('/whatsapp/low-stock-alert', { method: 'POST' });
      setMsg(res.message);
      loadAll();
    } catch (e) {
      setErr(e.message);
    }
  };

  const triggerEodSummary = async () => {
    setErr(''); setMsg('');
    try {
      const res = await api('/whatsapp/eod-summary', { method: 'POST' });
      setMsg(res.message);
      loadAll();
    } catch (e) {
      setErr(e.message);
    }
  };

  const triggerExpiryAlert = async () => {
    setErr(''); setMsg('');
    try {
      const res = await api('/whatsapp/expiry-alert', { method: 'POST' });
      setMsg(res.message);
      loadAll();
    } catch (e) {
      setErr(e.message);
    }
  };

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h2>WhatsApp Automation (Evolution API / Meta)</h2>
          <p className="muted">Purchase greetings, special offers, low-stock/out-of-stock alerts, EOD summary & credit reminders</p>
        </div>
        <div className="row gap" style={{ flexWrap: 'wrap' }}>
          <button className="btn btn-primary btn-sm" onClick={triggerEodSummary}>📊 Send EOD Summary</button>
          <button className="btn btn-accent btn-sm" onClick={triggerLowStock}>⚠️ Low-Stock Alert</button>
          <button className="btn btn-sm" onClick={triggerExpiryAlert}>⏰ Expiry Alert</button>
        </div>
      </div>

      <div className="tabs">
        <button className={`tab ${tab === 'offers' ? 'active' : ''}`} onClick={() => setTab('offers')}>Special Offers Broadcast</button>
        <button className={`tab ${tab === 'bot' ? 'active' : ''}`} onClick={() => setTab('bot')}>🤖 Auto-Reply Bot ({botRules.length})</button>
        <button className={`tab ${tab === 'settings' ? 'active' : ''}`} onClick={() => setTab('settings')}>Settings &amp; Templates</button>
        <button className={`tab ${tab === 'logs' ? 'active' : ''}`} onClick={() => setTab('logs')}>Message Logs ({logs.length})</button>
      </div>

      {err && <div className="error mb">{err}</div>}
      {msg && <div className="success mb">{msg}</div>}

      <div className="card mb">
        <div className="row between center-v" style={{ flexWrap: 'wrap', gap: 12 }}>
          <div>
            <h3 style={{ margin: 0 }}>📱 WhatsApp Bridge Connection (QR Link)</h3>
            <div className="tiny muted" style={{ marginTop: 4 }}>
              {bridge?.connected
                ? `Connected as +${bridge.linkedNumber || bridge.studioPhone} (Session: ${bridge.sessionId})`
                : 'Scan the QR code with WhatsApp → Linked Devices → Link a Device'}
            </div>
          </div>
          <div className="row gap center-v" style={{ flexWrap: 'wrap' }}>
            <span className={`pill ${bridge?.connected ? 'paid' : 'warn'}`}>
              {bridge?.connected ? '🟢 Connected' : bridge?.status === 'qr' ? '📷 Scan QR' : '🔴 Not Connected'}
            </span>
            {!bridge?.connected ? (
              <button type="button" className="btn btn-primary btn-sm" disabled={bridgeLoading} onClick={() => connectBridge(false)}>
                {bridgeLoading ? 'Loading QR...' : '📲 Show QR Code'}
              </button>
            ) : (
              <button type="button" className="btn btn-sm" disabled={bridgeLoading} onClick={disconnectBridge}>
                Disconnect
              </button>
            )}
            <button type="button" className="btn btn-sm" disabled={bridgeLoading} onClick={loadBridgeStatus}>
              🔄 Refresh
            </button>
          </div>
        </div>
        {!bridge?.connected && bridge?.qrDataUrl && (
          <div style={{ textAlign: 'center', marginTop: 16, padding: 16, background: '#fff', borderRadius: 12, border: '1px dashed var(--line)', maxWidth: 320 }}>
            <img src={bridge.qrDataUrl} alt="WhatsApp QR Code" style={{ width: 240, height: 240, display: 'block', margin: '0 auto' }} />
            <div className="tiny" style={{ color: '#111', marginTop: 8, fontWeight: 700 }}>
              Open WhatsApp on your phone → Menu (⋮) → Linked Devices → Link a Device → Scan this QR
            </div>
          </div>
        )}
        {bridge?.lastError && <div className="error mt">{bridge.lastError}</div>}
      </div>

      {tab === 'bot' && (
        <>
          <div className="grid-2 mb">
            <div className="card">
              <h3>🛒 Send Online Order Link to Customer</h3>
              <p className="tiny muted mb">Send your live online shopping website link directly to any customer on WhatsApp.</p>
              <form className="row gap" onSubmit={sendOrderLinkNow}>
                <input
                  style={{ flex: 1 }}
                  value={orderLinkPhone}
                  onChange={e => setOrderLinkPhone(e.target.value)}
                  placeholder="Customer 10-digit WhatsApp number"
                  required
                />
                <button className="btn btn-primary" type="submit">💬 Send Order Link</button>
              </form>
            </div>

            <div className="card">
              <h3>🧪 Test Auto-Reply Bot Flow</h3>
              <p className="tiny muted mb">Test what your bot replies when a customer sends Hi, 1, 2, A, B, C, or your custom keywords.</p>
              <form className="row gap" onSubmit={testBotFlow}>
                <input
                  style={{ flex: 1 }}
                  value={botTestMsg}
                  onChange={e => setBotTestMsg(e.target.value)}
                  placeholder="Type Hi, 1, 2, A, B, offer..."
                  required
                />
                <button className="btn btn-accent" type="submit">Test Reply</button>
              </form>
              {botTestReply && (
                <div className="mt" style={{ padding: 12, borderRadius: 10, background: 'var(--card-subtle)', border: '1px solid var(--line)', whiteSpace: 'pre-line', fontSize: 13 }}>
                  {botTestReply}
                </div>
              )}
            </div>
          </div>

          <div className="grid-2">
          <div className="card">
            <h3>Add Custom Question &amp; Auto-Reply</h3>
            <p className="tiny muted mb">
              Add unlimited custom Q&amp;A rules (English or தமிழ்). When a customer sends any matching keyword, the bot replies automatically!
            </p>
            <form className="form" onSubmit={addBotRule}>
              <label>
                Customer Question / Keywords (comma-separated)
                <input
                  value={ruleForm.keywords}
                  onChange={e => setRuleForm({ ...ruleForm, keywords: e.target.value })}
                  placeholder="e.g. offer, discount, deal, ஆஃபர்"
                  required
                />
              </label>
              <label>
                Auto-Reply Message
                <textarea
                  rows="4"
                  value={ruleForm.reply_text}
                  onChange={e => setRuleForm({ ...ruleForm, reply_text: e.target.value })}
                  placeholder="e.g. 🎉 Today's Offer at {store_name}: 10% OFF on Rice & Oil! Order now: {site_url}"
                  required
                />
                <span className="tiny muted">Supports {'{store_name}'} and {'{site_url}'}.</span>
              </label>
              <button className="btn btn-primary" type="submit">+ Add Auto-Reply Rule</button>
            </form>
          </div>

          <div className="card">
            <h3>Active Custom Bot Rules ({botRules.length})</h3>
            <div className="table-wrap">
              <table>
                <thead>
                  <tr><th>Keywords</th><th>Auto-Reply</th><th></th></tr>
                </thead>
                <tbody>
                  {botRules.length === 0 && (
                    <tr><td colSpan="3" className="muted center">No custom rules yet — add your first Q&amp;A on the left!</td></tr>
                  )}
                  {botRules.map(r => (
                    <tr key={r.id}>
                      <td><strong>{r.keywords}</strong></td>
                      <td className="tiny" style={{ whiteSpace: 'pre-line' }}>{r.reply_text}</td>
                      <td>
                        <button type="button" className="btn-link danger tiny" onClick={() => deleteBotRule(r.id)}>Delete</button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
        </>
      )}

      {tab === 'offers' && (
        <div className="grid-2">
          <div className="card">
            <h3>Create & Send Special Offer</h3>
            <form className="form" onSubmit={sendOffer}>
              <label>
                Campaign Title
                <input value={offerForm.title} onChange={e => setOfferForm({ ...offerForm, title: e.target.value })} placeholder="e.g. Pongal Mega Offer / Weekend Sale" required />
              </label>
              <label>
                Target Customers
                <select value={offerForm.target_audience} onChange={e => setOfferForm({ ...offerForm, target_audience: e.target.value })}>
                  <option value="opt_in">Subscribed Customers (Opt-in)</option>
                  <option value="all">All Customers</option>
                  <option value="vip">VIP Customers (Spent ₹2,000+)</option>
                </select>
              </label>
              <label>
                WhatsApp Message (use {'{customer_name}'} for personalization)
                <textarea rows="5" value={offerForm.message} onChange={e => setOfferForm({ ...offerForm, message: e.target.value })} required />
              </label>
              <button className="btn btn-primary btn-block" type="submit">Send Offer Broadcast</button>
            </form>
          </div>

          <div className="card">
            <h3>Past Offer Campaigns</h3>
            <div className="table-wrap">
              <table>
                <thead>
                  <tr><th>Title</th><th>Audience</th><th>Sent</th><th>Date</th></tr>
                </thead>
                <tbody>
                  {campaigns.length === 0 && <tr><td colSpan="4" className="muted center">No campaigns sent yet</td></tr>}
                  {campaigns.map(c => (
                    <tr key={c.id}>
                      <td><strong>{c.title}</strong></td>
                      <td><span className="pill">{c.target_audience}</span></td>
                      <td><span className="pill sent">{c.sent_count} sent</span></td>
                      <td className="tiny muted">{new Date(c.created_at).toLocaleDateString()}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {tab === 'settings' && settings && (
        <div className="grid-2">
          <div className="card">
            <h3>WhatsApp Provider & Automation Rules</h3>
            <form className="form" onSubmit={saveSettings}>
              <div className="grid-form">
                <label>
                  Store Name
                  <input value={settings.store_name} onChange={e => setSettings({ ...settings, store_name: e.target.value })} required />
                </label>
                <label>
                  Owner WhatsApp Number (for Low-Stock Alerts)
                  <input value={settings.owner_phone} onChange={e => setSettings({ ...settings, owner_phone: e.target.value })} placeholder="e.g. 9876543210" />
                </label>
              </div>

              <label>
                Provider Mode
                <select value={settings.provider} onChange={e => setSettings({ ...settings, provider: e.target.value })}>
                  <option value="evolution_api">Evolution API (Self-Hosted / Free WhatsApp API)</option>
                  <option value="demo">Demo / Sandbox Mode (Logs messages locally for testing)</option>
                  <option value="meta_cloud">Meta WhatsApp Cloud API (Official)</option>
                </select>
              </label>

              {settings.provider === 'evolution_api' && (
                <div className="form" style={{ background: 'var(--card-subtle)', padding: 14, borderRadius: 12, border: '1px solid var(--line)' }}>
                  <div className="tiny" style={{ fontWeight: 700, color: 'var(--brand)' }}>Evolution API Configuration</div>
                  <div className="grid-form">
                    <label>
                      Evolution API URL
                      <input value={evo.api_url} onChange={e => setEvo({ ...evo, api_url: e.target.value })} placeholder="http://localhost:8080" />
                    </label>
                    <label>
                      Instance Name
                      <input value={evo.instance_name} onChange={e => setEvo({ ...evo, instance_name: e.target.value })} placeholder="vk_malligai" />
                    </label>
                  </div>
                  <label>
                    Evolution API Key
                    <input type="password" value={evo.api_key} onChange={e => setEvo({ ...evo, api_key: e.target.value })} placeholder="Your Evolution apikey" />
                  </label>
                </div>
              )}

              <label>
                Store UPI ID (included in Credit / Kadan WhatsApp Reminders)
                <input value={evo.upi_id} onChange={e => setEvo({ ...evo, upi_id: e.target.value })} placeholder="e.g. vkmalligai@okicici" />
              </label>

              {settings.provider === 'meta_cloud' && (
                <div className="grid-form">
                  <label>
                    Meta Phone Number ID
                    <input value={settings.phone_number_id} onChange={e => setSettings({ ...settings, phone_number_id: e.target.value })} placeholder="From Meta Developer Portal" />
                  </label>
                  <label>
                    Meta Permanent Access Token
                    <input type="password" value={settings.api_token} onChange={e => setSettings({ ...settings, api_token: e.target.value })} placeholder="EAAG..." />
                  </label>
                </div>
              )}

              <label className="check">
                <input type="checkbox" checked={settings.enable_purchase_greeting} onChange={e => setSettings({ ...settings, enable_purchase_greeting: e.target.checked })} />
                Auto-send Purchase Greeting & Bill Summary to Customer after Checkout
              </label>

              <label className="check">
                <input type="checkbox" checked={settings.enable_low_stock_alert} onChange={e => setSettings({ ...settings, enable_low_stock_alert: e.target.checked })} />
                Auto-send Low-Stock Alert to Owner when stock hits reorder level
              </label>

              <label>
                Purchase Greeting Template
                <textarea rows="4" value={settings.greeting_template} onChange={e => setSettings({ ...settings, greeting_template: e.target.value })} />
              </label>

              <label>
                Owner Low-Stock Alert Template
                <textarea rows="4" value={settings.low_stock_template} onChange={e => setSettings({ ...settings, low_stock_template: e.target.value })} />
              </label>

              <button className="btn btn-primary btn-block" type="submit">Save Settings</button>
            </form>
          </div>

          <div className="card">
            <h3>Send Test WhatsApp Message</h3>
            <p className="tiny muted mb">Verify your configuration or demo message logging before going live.</p>
            <form className="form" onSubmit={sendTest}>
              <label>
                Recipient Mobile Number
                <input value={testForm.phone} onChange={e => setTestForm({ ...testForm, phone: e.target.value })} placeholder="e.g. 9876543210" required />
              </label>
              <label>
                Message
                <textarea rows="4" value={testForm.message} onChange={e => setTestForm({ ...testForm, message: e.target.value })} required />
              </label>
              <button className="btn btn-primary btn-block" type="submit">Send Test Message</button>
            </form>
          </div>
        </div>
      )}

      {tab === 'logs' && (
        <div className="card">
          <div className="row between center-v mb">
            <h3 style={{ margin: 0 }}>WhatsApp Delivery Logs</h3>
            <select value={logFilter} onChange={e => setLogFilter(e.target.value)} style={{ width: 200 }}>
              <option value="">All Message Types</option>
              <option value="purchase_greeting">Purchase Greetings</option>
              <option value="special_offer">Special Offers</option>
              <option value="low_stock_alert">Low-Stock Alerts</option>
              <option value="test">Test Messages</option>
            </select>
          </div>
          <div className="table-wrap">
            <table>
              <thead>
                <tr><th>Time</th><th>Recipient</th><th>Type</th><th>Message</th><th>Status</th></tr>
              </thead>
              <tbody>
                {logs.length === 0 && <tr><td colSpan="5" className="muted center">No WhatsApp messages logged yet</td></tr>}
                {logs.map(l => (
                  <tr key={l.id}>
                    <td className="tiny muted">{new Date(l.created_at).toLocaleString()}</td>
                    <td>
                      <strong>{l.recipient_name || 'Recipient'}</strong>
                      <div className="tiny mono muted">+{l.recipient_phone}</div>
                    </td>
                    <td><span className="pill">{l.message_type.replace('_', ' ')}</span></td>
                    <td className="tiny" style={{ whiteSpace: 'pre-line', maxWidth: 380 }}>{l.message_body}</td>
                    <td>
                      <span className={`pill ${l.status}`}>{l.status}</span>
                      {l.error_message && <div className="tiny" style={{ color: 'var(--danger)' }}>{l.error_message}</div>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
