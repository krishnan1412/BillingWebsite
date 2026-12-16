import { useEffect, useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { clearAuth, getUser } from '../api';
import { fetchStoreSettings, getCachedStoreSettings } from '../utils/storeSettings';

export default function Layout() {
  const user = getUser();
  const nav = useNavigate();
  const location = useLocation();
  const [store, setStore] = useState(getCachedStoreSettings);
  const [menuOpen, setMenuOpen] = useState(false);
  const [theme, setTheme] = useState(() => localStorage.getItem('vk_theme') || 'light');

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    localStorage.setItem('vk_theme', theme);
  }, [theme]);

  useEffect(() => {
    setMenuOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    fetchStoreSettings().then(setStore);
    const onUpdate = (e) => setStore(e.detail || getCachedStoreSettings());
    window.addEventListener('store-settings-updated', onUpdate);
    return () => window.removeEventListener('store-settings-updated', onUpdate);
  }, []);

  const toggleTheme = () => setTheme(t => (t === 'dark' ? 'light' : 'dark'));
  const logout = () => { clearAuth(); nav('/login'); };

  return (
    <div className="app">
      <header className="mobile-topbar no-print">
        <button className="btn-icon" type="button" onClick={() => setMenuOpen(v => !v)} aria-label="Toggle menu">
          ☰
        </button>
        <div className="mobile-brand">
          <img src="/logo.svg" alt={store.store_name} style={{ width: 28, height: 28, borderRadius: 8 }} />
          <span>{store.store_name}</span>
        </div>
        <button className="btn-icon" type="button" onClick={toggleTheme} title="Toggle Dark / Light Theme">
          {theme === 'dark' ? '☀️' : '🌙'}
        </button>
      </header>

      {menuOpen && <div className="sidebar-backdrop no-print" onClick={() => setMenuOpen(false)} />}

      <aside className={`sidebar no-print ${menuOpen ? 'open' : ''}`}>
        <div className="brand">
          <img src="/logo.svg" alt={store.store_name} style={{ width: 44, height: 44, borderRadius: 12, flexShrink: 0 }} />
          <div style={{ minWidth: 0, flex: 1 }}>
            <div className="brand-name">{store.store_name}</div>
            <div className="brand-sub">{store.tagline || 'Department Store'}</div>
          </div>
          <button
            className="btn-icon desktop-only"
            type="button"
            onClick={toggleTheme}
            title={theme === 'dark' ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
          >
            {theme === 'dark' ? '☀️' : '🌙'}
          </button>
        </div>

        <nav className="nav">
          <NavLink to="/admin" end>Dashboard</NavLink>
          <NavLink to="/admin/billing">Billing / POS</NavLink>
          <NavLink to="/admin/deliveries">Online Delivery</NavLink>
          <NavLink to="/admin/products">Products &amp; Inventory</NavLink>
          <NavLink to="/admin/stock-ledger">Stock In / Out</NavLink>
          <NavLink to="/admin/customers">Customers</NavLink>
          <NavLink to="/admin/suppliers">Suppliers &amp; Bills</NavLink>
          {user?.role === 'admin' && (
            <>
              <NavLink to="/admin/whatsapp">WhatsApp Automation</NavLink>
              <NavLink to="/admin/accounts">Accounts &amp; Profit</NavLink>
              <NavLink to="/admin/settings">Store Settings</NavLink>
            </>
          )}
          <a href="/" target="_blank" rel="noreferrer" style={{ marginTop: 8, border: '1px solid rgba(255,255,255,0.2)', textAlign: 'center' }}>
            🛒 View Customer Store ↗
          </a>
        </nav>

        <div className="sidebar-foot">
          <div className="userbox">
            <div className="user-name">{user?.name || 'User'}</div>
            <div className="user-role">{user?.role || ''}</div>
          </div>
          <button className="btn btn-ghost" onClick={logout}>Logout</button>
        </div>
      </aside>

      <main className="main">
        <div className="main-content">
          <Outlet />
        </div>
        <footer className="app-footer no-print">
          © {new Date().getFullYear()} {store.store_name} • Created by <strong>Nizhal Technologies</strong>
        </footer>
      </main>
    </div>
  );
}
