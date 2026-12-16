import { useEffect, useState } from 'react';
import { api } from '../api';

export default function Customers() {
  const [tab, setTab] = useState('directory');
  const [customers, setCustomers] = useState([]);
  const [creditList, setCreditList] = useState([]);
  const [creditTxns, setCreditTxns] = useState([]);
  const [q, setQ] = useState('');
  const [form, setForm] = useState({ name: '', phone: '', whatsapp_opt_in: true });
  const [payForm, setPayForm] = useState({ customer_id: '', amount: '', note: '' });
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');

  const load = (search = q) => {
    api(`/customers${search ? `?q=${encodeURIComponent(search)}` : ''}`).then(setCustomers).catch(() => {});
    api('/customers/credit/summary').then(setCreditList).catch(() => {});
    api('/customers/credit/transactions').then(setCreditTxns).catch(() => {});
  };

  useEffect(() => { load(); }, []);

  const submit = async (e) => {
    e.preventDefault();
    setErr(''); setMsg('');
    try {
      await api('/customers', { method: 'POST', body: JSON.stringify(form) });
      setMsg('Customer added successfully.');
      setForm({ name: '', phone: '', whatsapp_opt_in: true });
      load();
    } catch (e) {
      setErr(e.message);
    }
  };

  const submitPayment = async (e) => {
    e.preventDefault();
    setErr(''); setMsg('');
    try {
      await api('/customers/credit/payment', {
        method: 'POST',
        body: JSON.stringify({
          customer_id: Number(payForm.customer_id),
          amount: Number(payForm.amount),
          note: payForm.note || null,
        }),
      });
      setMsg('Credit payment recorded!');
      setPayForm({ customer_id: '', amount: '', note: '' });
      load();
    } catch (e) {
      setErr(e.message);
    }
  };

  const sendReminder = async (customerId) => {
    setErr(''); setMsg('');
    try {
      const res = await api(`/customers/credit/${customerId}/remind`, { method: 'POST' });
      setMsg(res.message);
    } catch (e) {
      setErr(e.message);
    }
  };

  const toggleOptIn = async (c) => {
    try {
      await api(`/customers/${c.id}`, {
        method: 'PUT',
        body: JSON.stringify({ name: c.name, phone: c.phone, whatsapp_opt_in: !c.whatsapp_opt_in }),
      });
      load();
    } catch (e) {
      setErr(e.message);
    }
  };

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h2>Customers & Credit (Kadan) Ledger</h2>
          <p className="muted">Manage customer contacts, track monthly credit balances, and send WhatsApp due reminders</p>
        </div>
        {tab === 'directory' && (
          <input
            className="search"
            placeholder="Search name or phone..."
            value={q}
            onChange={e => { setQ(e.target.value); load(e.target.value); }}
          />
        )}
      </div>

      <div className="tabs">
        <button className={`tab ${tab === 'directory' ? 'active' : ''}`} onClick={() => setTab('directory')}>
          Customer Directory ({customers.length})
        </button>
        <button className={`tab ${tab === 'credit' ? 'active' : ''}`} onClick={() => setTab('credit')}>
          Credit / Kadan Ledger ({creditList.length} due)
        </button>
      </div>

      {err && <div className="error mb">{err}</div>}
      {msg && <div className="success mb">{msg}</div>}

      {tab === 'directory' && (
        <div className="grid-2">
          <div className="card">
            <div className="table-wrap">
              <table>
                <thead>
                  <tr><th>Customer</th><th>WhatsApp Phone</th><th>Visits</th><th>Total Spent</th><th>Offer Opt-In</th></tr>
                </thead>
                <tbody>
                  {customers.length === 0 && (
                    <tr><td colSpan="5" className="muted center">No customers yet. Add one or bill with a phone number.</td></tr>
                  )}
                  {customers.map(c => (
                    <tr key={c.id}>
                      <td>
                        <strong>{c.name}</strong>
                        {c.last_visit_at && <div className="tiny muted">Last visit: {new Date(c.last_visit_at).toLocaleDateString()}</div>}
                      </td>
                      <td className="mono">+{c.phone}</td>
                      <td>{c.visit_count}</td>
                      <td><strong>₹ {Number(c.total_spent || 0).toFixed(2)}</strong></td>
                      <td>
                        <button
                          className={`pill ${c.whatsapp_opt_in ? 'paid' : 'cancelled'}`}
                          style={{ border: 'none', cursor: 'pointer' }}
                          onClick={() => toggleOptIn(c)}
                        >
                          {c.whatsapp_opt_in ? 'Subscribed' : 'Opted Out'}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="card">
            <h3>Add Customer</h3>
            <form className="form" onSubmit={submit}>
              <label>
                Customer Name (Tamil / English)
                <input value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} placeholder="e.g. Karthik / கார்த்திக்" required />
              </label>
              <label>
                WhatsApp Mobile Number
                <input value={form.phone} onChange={e => setForm({ ...form, phone: e.target.value })} placeholder="10-digit mobile e.g. 9876543210" required />
              </label>
              <label className="check">
                <input type="checkbox" checked={form.whatsapp_opt_in} onChange={e => setForm({ ...form, whatsapp_opt_in: e.target.checked })} />
                Receive special offers & greetings on WhatsApp
              </label>
              <button className="btn btn-primary btn-block" type="submit">Add Customer</button>
            </form>
          </div>
        </div>
      )}

      {tab === 'credit' && (
        <div className="grid-2">
          <div className="card">
            <h3 style={{ marginTop: 0 }}>Pending Credit (Kadan) Balances</h3>
            <div className="table-wrap">
              <table>
                <thead>
                  <tr><th>Customer</th><th>Phone</th><th>Balance Due</th><th>Action</th></tr>
                </thead>
                <tbody>
                  {creditList.length === 0 && (
                    <tr><td colSpan="4" className="muted center">No pending credit balances. Credit bills appear here automatically.</td></tr>
                  )}
                  {creditList.map(c => (
                    <tr key={c.customer_id}>
                      <td><strong>{c.name}</strong></td>
                      <td className="mono">+{c.phone}</td>
                      <td><strong style={{ color: 'var(--danger)' }}>₹ {Number(c.balance_due).toFixed(2)}</strong></td>
                      <td>
                        <button className="btn btn-accent btn-sm" onClick={() => sendReminder(c.customer_id)}>
                          WhatsApp Reminder
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <hr className="sep" />
            <h4>Recent Credit & Payment History</h4>
            <div className="table-wrap">
              <table>
                <thead><tr><th>Date</th><th>Customer</th><th>Type</th><th>Amount</th><th>Note</th></tr></thead>
                <tbody>
                  {creditTxns.length === 0 && <tr><td colSpan="5" className="muted center">No transactions yet</td></tr>}
                  {creditTxns.slice(0, 15).map(t => (
                    <tr key={t.id}>
                      <td className="tiny muted">{new Date(t.created_at).toLocaleDateString()}</td>
                      <td><strong>{t.customer_name || `#${t.customer_id}`}</strong></td>
                      <td><span className={`pill ${t.amount < 0 ? 'paid' : 'due'}`}>{t.txn_type.replace('_', ' ')}</span></td>
                      <td style={{ fontWeight: 700, color: t.amount < 0 ? '#1f6a50' : '#a63a3a' }}>
                        {t.amount < 0 ? `-₹${Math.abs(t.amount).toFixed(2)}` : `+₹${t.amount.toFixed(2)}`}
                      </td>
                      <td className="tiny muted">{t.note || t.reference || '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="card">
            <h3>Receive Credit Payment</h3>
            <form className="form" onSubmit={submitPayment}>
              <label>
                Customer
                <select value={payForm.customer_id} onChange={e => setPayForm({ ...payForm, customer_id: e.target.value })} required>
                  <option value="">-- Select Customer with Due --</option>
                  {creditList.map(c => (
                    <option key={c.customer_id} value={c.customer_id}>
                      {c.name} (Due: ₹{Number(c.balance_due).toFixed(2)})
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Amount Received (₹)
                <input type="number" min="0.01" step="0.01" value={payForm.amount} onChange={e => setPayForm({ ...payForm, amount: e.target.value })} placeholder="e.g. 500" required />
              </label>
              <label>
                Note (Cash / UPI)
                <input value={payForm.note} onChange={e => setPayForm({ ...payForm, note: e.target.value })} placeholder="e.g. Paid via GPay" />
              </label>
              <button className="btn btn-primary btn-block" type="submit">Record Payment</button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
