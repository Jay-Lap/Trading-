// Shared helpers for the market tabs. The browser talks to Binance's PUBLIC futures endpoints directly
// (no keys, read-only). Server time is synced so "how old is this number" is measured on exchange time.
export const API = 'https://fapi.binance.com';
export const WS = 'wss://fstream.binance.com/stream?streams=';

let offset = 0, lastReq = 0, viaProxy = false;
export const usingProxy = () => viaProxy;
const GAP_MS = 120; // simple client-side rate limit between REST calls

export async function api(path, params = {}) {
  const wait = lastReq + GAP_MS - Date.now();
  lastReq = Math.max(Date.now(), lastReq + GAP_MS);
  if (wait > 0) await new Promise(r => setTimeout(r, wait));
  const q = new URLSearchParams(params).toString(), tail = `${path}${q ? '?' + q : ''}`;
  let res;
  if (!viaProxy) {
    try { res = await fetch(API + tail, { cache: 'no-store' }); if (res.status === 451 || res.status === 403) viaProxy = true; }
    catch { viaProxy = true; } // blocked by the browser/network/region → use the dashboard server from now on
  }
  if (viaProxy) res = await fetch('/bapi' + tail, { cache: 'no-store', credentials: 'same-origin' });
  if (res.status === 429 || res.status === 418) throw new Error('요청 제한에 걸림, 잠시 뒤 다시 시도');
  if (!res.ok) throw new Error(`바이낸스 응답 ${res.status}`);
  return res.json();
}

export async function syncTime() {
  try {
    const t0 = Date.now(); const { serverTime } = await api('/fapi/v1/time'); const t1 = Date.now();
    offset = serverTime - (t0 + t1) / 2;
  } catch { /* keep previous offset */ }
  return offset;
}
export const now = () => Date.now() + offset;

let symCache = null;
export async function perpSymbols() {
  if (symCache) return symCache;
  const info = await api('/fapi/v1/exchangeInfo');
  symCache = info.symbols.filter(s => s.contractType === 'PERPETUAL' && s.quoteAsset === 'USDT' && s.status === 'TRADING').map(s => s.symbol).sort();
  return symCache;
}

export async function klines(symbol, interval, limit = 300) {
  const r = await api('/fapi/v1/klines', { symbol, interval, limit });
  return r.map(k => ({ t: k[0], o: +k[1], h: +k[2], l: +k[3], c: +k[4], v: +k[5], ct: k[6], tb: +k[9] }));
}

const dailyCache = new Map();
export async function dailyCloses(symbol, days) {
  const key = `${symbol}:${days}`, hit = dailyCache.get(key);
  if (hit && Date.now() - hit.at < 10 * 60e3) return hit.v;
  const k = await klines(symbol, '1d', Math.min(1500, days));
  const v = k.filter(x => x.ct < now()).map(x => ({ t: x.t, close: x.c })); // closed days only
  dailyCache.set(key, { at: Date.now(), v });
  return v;
}

export const $ = id => document.getElementById(id);
export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const f = (v, d = 2) => (v == null || !Number.isFinite(+v) ? '-' : (+v).toLocaleString('ko-KR', { minimumFractionDigits: d, maximumFractionDigits: d }));
export const sgn = (v, d = 2) => (v == null || !Number.isFinite(+v) ? '-' : (v > 0 ? '+' : '') + f(v, d));
export const cls = v => (v > 0 ? 'up' : v < 0 ? 'down' : 'mute');
export function px(v) { // price with sensible decimals
  if (!Number.isFinite(+v)) return '-';
  const a = Math.abs(v), d = a >= 1000 ? 1 : a >= 10 ? 2 : a >= 1 ? 3 : a >= 0.01 ? 5 : 7;
  return f(v, d);
}
export const utc = t => (t ? new Date(t).toISOString().replace('T', ' ').slice(0, 19) + ' UTC' : '-');
export const kst = t => (t ? new Date(t).toLocaleString('ko-KR', { timeZone: 'Asia/Seoul', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false }) : '-');
export const short = s => String(s).replace(/USDT$/, '');
export const store = {
  get(k, d) { try { const v = localStorage.getItem('qd.' + k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem('qd.' + k, JSON.stringify(v)); } catch { /* private mode */ } },
};
export const cssVar = n => getComputedStyle(document.documentElement).getPropertyValue(n).trim();

export function ema(values, n) {
  const k = 2 / (n + 1), out = []; let e;
  values.forEach((v, i) => { e = i === 0 ? v : v * k + e * (1 - k); out.push(i < n - 1 ? null : e); });
  return out;
}

// Download a text file (시세 메모 등).
export function download(name, text, type = 'text/markdown;charset=utf-8') {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type }));
  a.download = name; document.body.appendChild(a); a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
}

// Responsive canvas helper: returns ctx sized to CSS width × given height, DPR aware.
export function canvas(el, height) {
  const dpr = window.devicePixelRatio || 1, w = el.clientWidth || 600;
  el.width = Math.round(w * dpr); el.height = Math.round(height * dpr); el.style.height = height + 'px';
  const ctx = el.getContext('2d'); ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  return { ctx, w, h: height };
}
