import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api, setAuth } from '../api';
import { fetchStoreSettings, getCachedStoreSettings } from '../utils/storeSettings';

export default function Login() {
  const [store, setStore] = useState(getCachedStoreSettings);
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPass, setShowPass] = useState(false);
  const [err, setErr] = useState('');
  const [loading, setLoading] = useState(false);
  const nav = useNavigate();

  useEffect(() => {
    fetchStoreSettings().then(setStore);
  }, []);

  const submit = async (e) => {
    e.preventDefault();
    setErr('');
    setLoading(true);
    try {
      const data = await api('/auth/login', {
        method: 'POST',
        body: JSON.stringify({ username: username.trim(), password }),
      });
      setAuth(data.access_token, data.user);
      nav('/admin');
    } catch (e) {
      setErr(e.message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="login-dark-shell">
      {/* Decorative floating status cards (desktop only) */}
      <div className="login-float-card lf-1">
        <span className="lf-dot green" />
        <div>
          <div className="lf-title">POS Billing Counter</div>
          <div className="lf-sub">Barcode &amp; UPI QR ready</div>
        </div>
        <span className="lf-badge ok">Live</span>
      </div>

      <div className="login-float-card lf-2">
        <span className="lf-dot purple" />
        <div>
          <div className="lf-title">WhatsApp Automation</div>
          <div className="lf-sub">Auto-reply &amp; low-stock alerts</div>
        </div>
        <span className="lf-badge info">Active</span>
      </div>

      <div className="login-float-card lf-3">
        <span className="lf-dot amber" />
        <div>
          <div className="lf-title">Online Orders</div>
          <div className="lf-sub">Live delivery tracking</div>
        </div>
        <span className="lf-badge warn">Sync</span>
      </div>

      <div className="login-float-card lf-4">
        <span className="lf-dot pink" />
        <div>
          <div className="lf-title">Inventory &amp; Stock</div>
          <div className="lf-sub">Auto-deducted in real time</div>
        </div>
        <span className="lf-badge ok">Secure</span>
      </div>

      <div className="login-dark-card">
        <div className="login-dark-brand">
          <div className="login-logo-box">
            <img src="/logo.svg" alt={store.store_name} style={{ width: 34, height: 34, borderRadius: 8 }} />
          </div>
          <div>
            <div className="login-brand-title">
              {store.store_name} <span>POS</span>
            </div>
            <div className="login-brand-sub">{(store.tagline || 'STORE & INVENTORY MANAGEMENT').toUpperCase()}</div>
          </div>
        </div>

        <h1 className="login-heading">Welcome back</h1>
        <p className="login-subheading">Sign in to manage billing, inventory, and deliveries.</p>

        <form onSubmit={submit} className="login-dark-form" autoComplete="off">
          <label>
            <span>Username</span>
            <div className="login-input-wrap">
              <span className="login-input-icon">👤</span>
              <input
                value={username}
                onChange={e => setUsername(e.target.value)}
                placeholder="Enter your username"
                autoComplete="username"
                required
              />
            </div>
          </label>

          <label>
            <span>Password</span>
            <div className="login-input-wrap">
              <span className="login-input-icon">🔒</span>
              <input
                type={showPass ? 'text' : 'password'}
                value={password}
                onChange={e => setPassword(e.target.value)}
                placeholder="Enter your password"
                autoComplete="current-password"
                required
              />
              <button
                type="button"
                className="login-eye-btn"
                onClick={() => setShowPass(v => !v)}
                title={showPass ? 'Hide password' : 'Show password'}
              >
                {showPass ? '🙈' : '👁️'}
              </button>
            </div>
          </label>

          {err && <div className="error">{err}</div>}

          <button className="login-submit-btn" type="submit" disabled={loading}>
            {loading ? 'Signing in...' : 'Sign in to workspace →'}
          </button>
        </form>

        <div className="login-dark-footer">
          <Link to="/" style={{ color: '#a78bfa', fontWeight: 600 }}>← Back to Customer Store</Link>
        </div>
        <div className="login-dark-secure">
          🛡️ Secure workspace • Created by <strong>Nizhal Technologies</strong>
        </div>
      </div>
    </div>
  );
}
