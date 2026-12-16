// DASHBOARD — a read-only web page to check the bot from a phone or PC.
// It only READS files the bot writes (status.json, decisions/sentiment/journal .jsonl, reports/*.md).
// It has no buttons that trade, never touches API keys, and refuses to start without a password.
// Standalone: DASHBOARD_PASSWORD=... npm run dashboard -- data/live      (default port 8080)
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { pathToFileURL } from 'node:url';

const MAX_FAILS = 10, LOCK_MS = 15 * 60e3;

function tailJsonl(file, n) {
  if (!fs.existsSync(file)) return [];
  const lines = fs.readFileSync(file, 'utf8').split('\n').filter(Boolean);
  return lines.slice(-n).map(l => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
}
const readJson = f => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return null; } };

export function collect(dir, { startEquity = null, stopDrawdownPct = 35 } = {}) {
  const status = readJson(path.join(dir, 'status.json'));
  const state = readJson(path.join(dir, 'state.json')) ?? {};
  const rm = state.riskModel ? { time: state.riskModel.time, days: state.riskModel.days, coins: state.riskModel.coins, corr: state.riskModel.corr } : null;
  const repDir = path.join(dir, 'reports');
  const reports = fs.existsSync(repDir) ? fs.readdirSync(repDir).filter(f => /^\d{4}-\d{2}-\d{2}\.md$/.test(f)).sort().reverse().slice(0, 60).map(f => f.slice(0, 10)) : [];
  const journal = tailJsonl(path.join(dir, 'journal.jsonl'), 400).map(t => ({
    time: t.time, event: t.event, symbol: t.symbol, side: t.side, qty: t.qty, price: t.price, entry: t.entry, pnl: t.pnl, fee: t.fee, reason: t.reason,
  }));
  const decisions = tailJsonl(path.join(dir, 'decisions.jsonl'), 120).map(d => ({
    time: d.time, symbol: d.symbol, decision: d.decision, want: d.want, price: d.price, conviction: d.conviction, adx: d.adx, reason: d.reason, votes: d.votes,
  }));
  const sentiment = tailJsonl(path.join(dir, 'sentiment.jsonl'), 120);
  return { now: new Date().toISOString(), status, riskModel: rm, reports, journal, decisions, sentiment, startEquity, stopDrawdownPct };
}

// Separate dashboard app: copy the bot's files from the bucket into a local folder (at most once a minute).
// The dashboard app never holds exchange keys — only read access to the records the bot uploads.
export function bucketMirror(store, prefix, dir, { everyMs = 60e3 } = {}) {
  let last = 0, running = null;
  const pull = async () => {
    fs.mkdirSync(path.join(dir, 'reports'), { recursive: true });
    for (const f of ['status.json', 'state.json', 'journal.jsonl', 'decisions.jsonl', 'sentiment.jsonl']) {
      const body = await store.get(`${prefix}/${f}`).catch(() => null);
      if (body != null) fs.writeFileSync(path.join(dir, f), body);
    }
    let days = [];
    try { days = JSON.parse(await store.get(`${prefix}/reports/index.json`) || '[]'); } catch { /* none yet */ }
    for (const d of days.filter(x => /^\d{4}-\d{2}-\d{2}$/.test(x)).slice(-60)) {
      const p = path.join(dir, 'reports', `${d}.md`);
      if (fs.existsSync(p)) continue;
      const body = await store.get(`${prefix}/reports/${d}.md`).catch(() => null);
      if (body != null) fs.writeFileSync(p, body);
    }
  };
  return async () => {
    if (Date.now() - last < everyMs) return running;
    last = Date.now();
    running = pull().catch(() => {});
    return running;
  };
}

export function createDashboard({ dir, password, startEquity = null, stopDrawdownPct = 35, beforeRead = null, staleMinutes = 3 }) {
  if (!password || password.length < 8) throw new Error('DASHBOARD_PASSWORD(8자 이상)가 없어서 대시보드를 켜지 않습니다');
  const want = crypto.createHash('sha256').update(password).digest();
  const fails = new Map(); // ip -> { n, until }
  const html = fs.readFileSync(new URL('./dashboard.html', import.meta.url), 'utf8');

  const authed = (req) => {
    const h = req.headers.authorization || '';
    if (!h.startsWith('Basic ')) return false;
    const pw = Buffer.from(h.slice(6), 'base64').toString('utf8').split(':').slice(1).join(':');
    return crypto.timingSafeEqual(crypto.createHash('sha256').update(pw).digest(), want);
  };
  const send = (res, code, body, type = 'text/plain; charset=utf-8', extra = {}) => {
    res.writeHead(code, {
      'Content-Type': type, 'Cache-Control': 'no-store', 'X-Frame-Options': 'DENY', 'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer', 'Content-Security-Policy': "default-src 'self'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src 'self' data:", ...extra,
    });
    res.end(body);
  };

  return http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url, 'http://x');
      if (url.pathname === '/health') return send(res, 200, 'ok');
      if (req.method !== 'GET') return send(res, 405, '읽기 전용입니다');
      const ip = (req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0].trim();
      const f = fails.get(ip);
      if (f && f.until > Date.now()) return send(res, 429, '비밀번호를 너무 많이 틀렸습니다. 15분 뒤 다시 시도하세요.');
      if (!authed(req)) {
        if (req.headers.authorization) {
          const n = (f?.n ?? 0) + 1;
          fails.set(ip, { n, until: n >= MAX_FAILS ? Date.now() + LOCK_MS : 0 });
        }
        return send(res, 401, '로그인이 필요합니다', 'text/plain; charset=utf-8', { 'WWW-Authenticate': 'Basic realm="trading-bot", charset="UTF-8"' });
      }
      fails.delete(ip);
      if (url.pathname === '/') return send(res, 200, html, 'text/html; charset=utf-8');
      if (beforeRead && url.pathname.startsWith('/api/')) await beforeRead();
      if (url.pathname === '/api/all') return send(res, 200, JSON.stringify({ ...collect(dir, { startEquity, stopDrawdownPct }), staleMinutes }), 'application/json; charset=utf-8');
      if (url.pathname === '/api/report') {
        const day = url.searchParams.get('day') || '';
        if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return send(res, 400, '날짜 형식 오류');
        const p = path.join(dir, 'reports', `${day}.md`);
        return fs.existsSync(p) ? send(res, 200, fs.readFileSync(p, 'utf8')) : send(res, 404, '보고서 없음');
      }
      return send(res, 404, '없는 주소');
    } catch (e) {
      return send(res, 500, '오류');
    }
  });
}

// Started by the bot itself when DASHBOARD_PORT and DASHBOARD_PASSWORD are set. Never throws into the bot.
export function startDashboard({ dir, port, password, startEquity, stopDrawdownPct, log = console.log, beforeRead = null, staleMinutes = 3, lockedIfNoPassword = false }) {
  try {
    if (lockedIfNoPassword && !(password?.length >= 8)) {
      // Separate app without a password yet: answer, but show nothing.
      const srv = http.createServer((req, res) => {
        res.writeHead(req.url === '/health' ? 200 : 503, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' });
        res.end(req.url === '/health' ? 'ok' : '잠겨 있음: 비밀번호(DASHBOARD_PASSWORD, 8자 이상)를 설정하면 열립니다.');
      });
      srv.listen(port, () => log(`대시보드 잠김 (비밀번호 미설정): 포트 ${port}`));
      return srv;
    }
    const srv = createDashboard({ dir, password, startEquity, stopDrawdownPct, beforeRead, staleMinutes });
    srv.on('error', e => log(`대시보드 오류 (매매와 무관): ${e.message}`));
    srv.listen(port, () => log(`대시보드 켜짐: 포트 ${port} (보기 전용, 비밀번호 필요)`));
    return srv;
  } catch (e) { log(`대시보드 시작 안 함: ${e.message}`); return null; }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const common = { port: Number(process.env.DASHBOARD_PORT || process.env.PORT || 8080), password: process.env.DASHBOARD_PASSWORD,
    startEquity: Number(process.env.START_EQUITY) || null, stopDrawdownPct: Number(process.env.STOP_DRAWDOWN_PCT || 35) };
  const prefix = process.env.DASHBOARD_BUCKET_PREFIX;
  if (prefix) {
    const { S3Store } = await import('./lib/s3.js');
    const store = S3Store.fromEnv();
    if (!store) { console.error('버킷 설정(S3 환경변수)이 없습니다'); process.exit(1); }
    const dir = path.resolve('data/mirror');
    startDashboard({ ...common, dir, beforeRead: bucketMirror(store, prefix, dir), staleMinutes: 12, lockedIfNoPassword: true });
  } else {
    startDashboard({ ...common, dir: path.resolve(process.argv[2] || 'data/live') });
  }
}
