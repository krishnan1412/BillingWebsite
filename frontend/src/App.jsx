import { Navigate, Route, Routes } from 'react-router-dom';
import Layout from './components/Layout';
import Login from './pages/Login';
import Dashboard from './pages/Dashboard';
import Billing from './pages/Billing';
import Products from './pages/Products';
import StockLedger from './pages/StockLedger';
import Customers from './pages/Customers';
import WhatsApp from './pages/WhatsApp';
import Accounts from './pages/Accounts';
import Suppliers from './pages/Suppliers';
import Settings from './pages/Settings';
import Deliveries from './pages/Deliveries';
import TrackOrder from './pages/TrackOrder';
import OnlineOrder from './pages/OnlineOrder';
import { getToken } from './api';

function Protected({ children }) {
  if (!getToken()) return <Navigate to="/login" replace />;
  return children;
}

export default function App() {
  return (
    <Routes>
      {/* Public Customer E-Commerce Website */}
      <Route path="/" element={<OnlineOrder />} />
      <Route path="/order" element={<Navigate to="/" replace />} />
      <Route path="/track" element={<TrackOrder />} />
      <Route path="/track/:code" element={<TrackOrder />} />
      <Route path="/login" element={<Login />} />

      {/* Protected Staff / Admin POS & Management */}
      <Route path="/admin" element={<Protected><Layout /></Protected>}>
        <Route index element={<Dashboard />} />
        <Route path="billing" element={<Billing />} />
        <Route path="deliveries" element={<Deliveries />} />
        <Route path="products" element={<Products />} />
        <Route path="stock-ledger" element={<StockLedger />} />
        <Route path="customers" element={<Customers />} />
        <Route path="suppliers" element={<Suppliers />} />
        <Route path="whatsapp" element={<WhatsApp />} />
        <Route path="accounts" element={<Accounts />} />
        <Route path="settings" element={<Settings />} />
      </Route>

      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
