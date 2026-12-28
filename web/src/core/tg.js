// Zero-dependency Telegram Mini App bridge.
// Gracefully degrades to a silent no-op outside Telegram (plain web / offline / Node).

const TWA_SCRIPT_URL = 'https://telegram.org/js/telegram-web-app.js';

function hasWindow() {
  return typeof window !== 'undefined';
}

function urlLooksLikeTelegram() {
  if (!hasWindow()) return false;
  const h = window.location?.hash || '';
  const s = window.location?.search || '';
  return h.includes('tgWebAppData=') || s.includes('tgWebAppData=');
}

function loadScriptDeferred(src) {
  return new Promise((resolve) => {
    if (typeof document === 'undefined' || !document.head) {
      resolve(false);
      return;
    }
    const existing = document.querySelector(`script[src="${src}"]`);
    if (existing) {
      resolve(true);
      return;
    }
    const el = document.createElement('script');
    el.src = src;
    el.async = true;
    el.defer = true;
    el.onload = () => resolve(true);
    el.onerror = () => resolve(false);
    document.head.appendChild(el);
  });
}

export function getWebApp() {
  if (!hasWindow()) return null;
  return window.Telegram?.WebApp || null;
}

export function isTelegramContext() {
  const wa = getWebApp();
  if (wa && (wa.initData || wa.initDataUnsafe?.user)) return true;
  return urlLooksLikeTelegram();
}

export function isServerlessAvailable() {
  const wa = getWebApp();
  return Boolean(wa?.initData && typeof wa?.Serverless?.call === 'function');
}

export async function initTelegram() {
  // Never load third-party scripts on plain web. Only load deferred inside a Telegram launch URL.
  if (!getWebApp() && urlLooksLikeTelegram()) {
    await loadScriptDeferred(TWA_SCRIPT_URL);
  }
  const wa = getWebApp();
  if (wa) {
    try {
      wa.ready?.();
      wa.expand?.();
    } catch {
      /* ignore host quirks */
    }
  }
  return {
    available: isServerlessAvailable(),
    inTelegram: isTelegramContext(),
    call: callEndpoint,
    me: tgMe,
    runStart: tgRunStart,
    runEnd: tgRunEnd,
    leaderboard: tgLeaderboard,
    metaBuy: tgMetaBuy,
    shopInvoice: tgShopInvoice,
    openInvoice: tgOpenInvoice,
  };
}

export function callEndpoint(name, input = {}) {
  return new Promise((resolve, reject) => {
    const wa = getWebApp();
    if (!wa?.initData || typeof wa?.Serverless?.call !== 'function') {
      reject(new Error('TELEGRAM_UNAVAILABLE'));
      return;
    }
    try {
      wa.Serverless.call(name, input, (err, result) => {
        if (err) {
          const e = new Error(err.message || 'ENDPOINT_ERROR');
          e.type = err.type;
          e.parameters = err.parameters;
          reject(e);
          return;
        }
        resolve(result);
      });
    } catch (e) {
      reject(e);
    }
  });
}

export const tgMe = (scope = 'weekly') => callEndpoint('me', { scope });
export const tgRunStart = ({ mode = 'normal', heroId = 'rostam' } = {}) => callEndpoint('runStart', { mode, heroId });
export const tgRunEnd = (payload) => callEndpoint('runEnd', payload);
export const tgLeaderboard = ({ scope = 'weekly', mode = 'normal' } = {}) => callEndpoint('leaderboard', { scope, mode });
export const tgMetaBuy = (id) => callEndpoint('metaBuy', { id });
export const tgShopInvoice = (item) => callEndpoint('shopInvoice', { item });

export function tgOpenInvoice(url) {
  return new Promise((resolve) => {
    const wa = getWebApp();
    if (!wa || typeof wa.openInvoice !== 'function' || !url) {
      resolve('unavailable');
      return;
    }
    try {
      wa.openInvoice(url, (status) => resolve(status || 'closed'));
    } catch {
      resolve('failed');
    }
  });
}
