import { detectPlatform } from './pwaInstall';

// Identificador propio de este teléfono para la app instalada.
// Se genera una vez y queda guardado; el administrador aprueba cada teléfono.
const DEVICE_KEY = 'vm_device_id';

export function getDeviceId(): string {
  try {
    const saved = localStorage.getItem(DEVICE_KEY);
    if (saved && /^[A-Za-z0-9_-]{16,64}$/.test(saved)) return saved;
    const bytes = new Uint8Array(24);
    crypto.getRandomValues(bytes);
    const id = Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
    localStorage.setItem(DEVICE_KEY, id);
    return id;
  } catch {
    return '';
  }
}

/** true solo si la página corre como app instalada (no en una pestaña del navegador). */
export function isInstalledApp(): boolean {
  if (typeof window === 'undefined') return false;
  return window.matchMedia('(display-mode: standalone)').matches
    || window.matchMedia('(display-mode: fullscreen)').matches
    || (window.navigator as any).standalone === true;
}

export function deviceLabel(): string {
  const ua = navigator.userAgent || '';
  const p = detectPlatform();
  let model = 'Computador';
  if (/iPad/i.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)) model = 'iPad';
  else if (/iPhone/i.test(ua)) model = 'iPhone';
  else if (p === 'android') {
    const m = ua.match(/Android[^;]*;\s*([^;)]+?)(?:\sBuild|\))/);
    model = m && m[1] && !/^wv$|^K$/i.test(m[1].trim()) ? `Android · ${m[1].trim()}` : 'Android';
  }
  return model;
}
