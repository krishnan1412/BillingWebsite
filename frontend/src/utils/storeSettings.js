import { api } from '../api';

const STORAGE_KEY = 'vk_store_settings';

export const DEFAULT_STORE_SETTINGS = {
  store_name: 'VK Malligai Kadai',
  store_name_tamil: 'வி.கே. மளிகை கடை',
  tagline: 'Department Store & Groceries',
  address: '',
  phone: '',
  gstin: '',
  upi_id: '',
  receipt_footer: 'Thank you for shopping with us! Visit again.',
  site_url: '',
  shop_open_hour: 7,
  shop_close_hour: 22,
  delivery_fee: 0,
  free_delivery_min: 500,
  bot_enabled: true,
  bot_welcome_text:
    '🙏 Welcome to {store_name}! / வணக்கம்!\nHow can we help you today?\n\nPlease choose your language / மொழியைத் தேர்ந்தெடுக்கவும்:\n*1* — English\n*2* — தமிழ் (Tamil)',
};

export function getCachedStoreSettings() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_STORE_SETTINGS;
    return { ...DEFAULT_STORE_SETTINGS, ...JSON.parse(raw) };
  } catch {
    return DEFAULT_STORE_SETTINGS;
  }
}

export async function fetchStoreSettings() {
  try {
    const data = await api('/settings');
    const merged = { ...DEFAULT_STORE_SETTINGS, ...data };
    localStorage.setItem(STORAGE_KEY, JSON.stringify(merged));
    window.dispatchEvent(new CustomEvent('store-settings-updated', { detail: merged }));
    return merged;
  } catch {
    return getCachedStoreSettings();
  }
}

export function saveCachedStoreSettings(data) {
  const merged = { ...DEFAULT_STORE_SETTINGS, ...data };
  localStorage.setItem(STORAGE_KEY, JSON.stringify(merged));
  window.dispatchEvent(new CustomEvent('store-settings-updated', { detail: merged }));
  return merged;
}
