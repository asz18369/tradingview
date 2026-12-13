/* PangDai Chart — 開源看盤軟體 (MIT)
 * 資料來源：Binance 公開 API（加密貨幣即時）、Stooq（台股/美股延遲日線）
 * 無任何第三方相依套件，純 Canvas 繪圖。 */
'use strict';
const $ = s => document.querySelector(s);
const $$ = s => [...document.querySelectorAll(s)];
const store = {
  get(k, d) { try { const v = localStorage.getItem('pdc:' + k); return v ? JSON.parse(v) : d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem('pdc:' + k, JSON.stringify(v)); } catch {} }
};
const INTERVALS = ['1m','5m','15m','1h','4h','1d','1w'];
const CRYPTO = ['BTCUSDT','ETHUSDT','SOLUSDT','BNBUSDT','XRPUSDT','DOGEUSDT','ADAUSDT','AVAXUSDT','LINKUSDT','TONUSDT'];
const STOCKS = ['NVDA','AAPL','TSLA','MSFT','AMZN','META','GOOGL','AMD','2330','2317','2454','0050','2308','2382'];
const isCrypto = s => /USDT$/.test(s);
const fmt = (n, d) => n == null || isNaN(n) ? '—' :
  Number(n).toLocaleString('en-US', {minimumFractionDigits: d ?? (Math.abs(n) < 1 ? 4 : 2), maximumFractionDigits: d ?? (Math.abs(n) < 1 ? 4 : 2)});
const fmtTime = (t, iv) => { const d = new Date(t);
  return (iv === '1d' || iv === '1w') ? `${d.getFullYear()}/${d.getMonth()+1}/${d.getDate()}`
    : `${d.getMonth()+1}/${d.getDate()} ${String(d.getHours()).padStart(2,'0')}:${String(d.getMinutes()).padStart(2,'0')}`; };
function toast(msg) { const t = $('#toast'); t.textContent = msg; t.hidden = false;
  clearTimeout(t._h); t._h = setTimeout(() => t.hidden = true, 3200); }

/* ---------- 技術指標 ---------- */
const closes = c => c.map(x => x.c);
function sma(v, p) { const o = Array(v.length).fill(null); let s = 0;
  for (let i = 0; i < v.length; i++) { s += v[i]; if (i >= p) s -= v[i-p]; if (i >= p-1) o[i] = s / p; } return o; }
function ema(v, p) { const o = Array(v.length).fill(null), k = 2 / (p + 1); let e = null;
  for (let i = 0; i < v.length; i++) { e = e == null ? v[i] : v[i]*k + e*(1-k); if (i >= p-1) o[i] = e; } return o; }
function bollinger(v, p, m) { const mid = sma(v, p), up = [], dn = [];
  for (let i = 0; i < v.length; i++) { if (mid[i] == null) { up.push(null); dn.push(null); continue; }
    let s = 0; for (let j = i-p+1; j <= i; j++) s += (v[j]-mid[i])**2;
    const sd = Math.sqrt(s/p); up.push(mid[i]+m*sd); dn.push(mid[i]-m*sd); } return {mid, up, dn}; }
function vwap(c) { const o = []; let pv = 0, vol = 0, day = null;
  for (const x of c) { const d = new Date(x.t).toDateString();
    if (d !== day) { day = d; pv = 0; vol = 0; }
    pv += (x.h + x.l + x.c) / 3 * x.v; vol += x.v; o.push(vol ? pv/vol : x.c); } return o; }
function rsi(v, p = 14) { const o = Array(v.length).fill(null); let g = 0, l = 0;
  for (let i = 1; i < v.length; i++) { const d = v[i] - v[i-1];
    if (i <= p) { g += Math.max(d,0)/p; l += Math.max(-d,0)/p; }
    else { g = (g*(p-1) + Math.max(d,0))/p; l = (l*(p-1) + Math.max(-d,0))/p; }
    if (i >= p) o[i] = l === 0 ? 100 : 100 - 100/(1 + g/l); } return o; }
function macd(v, f = 12, s = 26, sig = 9) { const ef = ema(v, f), es = ema(v, s);
  const line = v.map((_, i) => (ef[i] != null && es[i] != null) ? ef[i]-es[i] : null);
  const seed = line.map(x => x ?? 0), signal = ema(seed, sig)
    .map((x, i) => line[i] == null ? null : x);
  const hist = line.map((x, i) => (x != null && signal[i] != null) ? x - signal[i] : null);
  return {line, signal, hist}; }
function kd(c, p = 9) { const K = [], D = []; let k = 50, d = 50;
  for (let i = 0; i < c.length; i++) { const from = Math.max(0, i-p+1);
    let hh = -Infinity, ll = Infinity;
    for (let j = from; j <= i; j++) { hh = Math.max(hh, c[j].h); ll = Math.min(ll, c[j].l); }
    const rsv = hh === ll ? 50 : (c[i].c - ll) / (hh - ll) * 100;
    k = k*2/3 + rsv/3; d = d*2/3 + k/3; K.push(k); D.push(d); } return {K, D}; }

/* ---------- 資料層 ---------- */
async function fetchCrypto(symbol, interval) {
  const r = await fetch(`https://api.binance.com/api/v3/klines?symbol=${symbol}&interval=${interval}&limit=500`);
  if (!r.ok) throw new Error('Binance ' + r.status);
  return (await r.json()).map(x => ({t:x[0], o:+x[1], h:+x[2], l:+x[3], c:+x[4], v:+x[5]}));
}
async function fetchStock(symbol, interval) {
  const code = /^\d+$/.test(symbol) ? symbol + '.tw' : symbol.toLowerCase() + '.us';
  const r = await fetch(`https://stooq.com/q/d/l/?s=${code}&i=d`);
  if (!r.ok) throw new Error('Stooq ' + r.status);
  const rows = (await r.text()).trim().split('\n').slice(1).filter(Boolean);
  if (!rows.length) throw new Error('查無此商品');
  let bars = rows.map(line => { const [date,o,h,l,c,v] = line.split(',');
    return {t: Date.parse(date), o:+o, h:+h, l:+l, c:+c, v:+v || 0}; })
    .filter(b => !isNaN(b.c)).slice(-500);
  if (interval === '1w') bars = resampleWeekly(bars);
  return bars;
}
function resampleWeekly(bars) { const out = []; let cur = null, key = null;
  for (const b of bars) { const d = new Date(b.t);
    const monday = new Date(d); monday.setDate(d.getDate() - ((d.getDay()+6) % 7));
    const k = monday.toDateString();
    if (k !== key) { key = k; cur = {...b, t: monday.getTime()}; out.push(cur); }
    else { cur.h = Math.max(cur.h, b.h); cur.l = Math.min(cur.l, b.l); cur.c = b.c; cur.v += b.v; } }
  return out; }
function demoData(seedStr) { /* 連不到行情時的示範數據（明確標示） */
  let seed = [...seedStr].reduce((a, ch) => a + ch.charCodeAt(0), 7);
  const rnd = () => (seed = (seed * 9301 + 49297) % 233280) / 233280;
  const out = []; let price = 100 + rnd() * 900; const now = Date.now();
  for (let i = 300; i >= 0; i--) { const o = price, drift = (rnd() - 0.485) * price * 0.02;
    const c = o + drift, h = Math.max(o,c) * (1 + rnd()*0.006), l = Math.min(o,c) * (1 - rnd()*0.006);
    out.push({t: now - i*3600e3, o, h, l, c, v: 1e5 + rnd()*9e5}); price = c; } return out; }

/* ---------- 全域狀態 ---------- */
const DEFAULT_IND = {ma:true, maP:20, ema:false, emaP:50, bb:false, vwap:false,
  volume:true, rsi:false, macd:false, kd:false};
const state = {
  layout: store.get('layout', 1),
  redUp: store.get('redUp', true),
  interval: store.get('interval', '1h'),
  watchlist: store.get('watchlist', ['BTCUSDT','ETHUSDT','SOLUSDT','NVDA','AAPL','TSLA','2330','0050']),
  drawings: store.get('drawings', {}),       // {symbol: [drawing,...]}
  alerts: store.get('alerts', []),           // [{symbol, price, dir, done}]
  tool: 'cursor',
  activePane: 0,
  panes: [],                                  // {symbol, candles, source, view:{count,offset}, hover, ind, ws}
  replay: null,                               // {pane, index, playing, timer}
};
const upColor = () => state.redUp ? '#f23645' : '#089981';
const downColor = () => state.redUp ? '#089981' : '#f23645';
function saveAll() { store.set('layout', state.layout); store.set('redUp', state.redUp);
  store.set('interval', state.interval); store.set('watchlist', state.watchlist);
  store.set('drawings', state.drawings); store.set('alerts', state.alerts); }

function defaultSymbols(n) { const saved = store.get('paneSymbols', []);
  const base = ['BTCUSDT','ETHUSDT','NVDA','2330'];
  return Array.from({length:n}, (_, i) => saved[i] || base[i]); }

function buildPanes() {
  const grid = $('#chartGrid');
  grid.className = 'layout-' + state.layout;
  grid.innerHTML = '';
  const symbols = defaultSymbols(state.layout);
  state.panes.forEach(p => p.ws && p.ws.close());
  state.panes = symbols.map((symbol, i) => {
    const el = document.createElement('div');
    el.className = 'pane' + (i === state.activePane ? ' active' : '');
    el.innerHTML = `<div class="pane-head">
        <span class="sym">${symbol}</span><span class="ohlc"></span><span class="src"></span>
        <span style="flex:1"></span>
        <span class="ind-menu"><button class="ind-btn">指標 ▾</button></span>
      </div><canvas></canvas>`;
    grid.appendChild(el);
    const pane = {el, canvas: el.querySelector('canvas'), symbol, candles: [],
      source: '', view: {count: 120, offset: 0}, hover: null, drag: null,
      ind: {...DEFAULT_IND, ...store.get('ind:' + i, {})}, ws: null, draft: null};
    el.addEventListener('pointerdown', () => setActivePane(i));
    pane.el.querySelector('.ind-btn').addEventListener('click', e => { e.stopPropagation(); toggleIndMenu(pane); });
    bindCanvas(pane);
    loadPane(pane);
    return pane;
  });
  $$('.layout-btns button').forEach(b => b.classList.toggle('active', +b.dataset.layout === state.layout));
}
function setActivePane(i) { state.activePane = i;
  state.panes.forEach((p, j) => p.el.classList.toggle('active', i === j));
  refreshBook(); }
const activePane = () => state.panes[state.activePane];

async function loadPane(pane) {
  pane.el.querySelector('.sym').textContent = pane.symbol;
  pane.el.querySelector('.src').textContent = '載入中…';
  if (pane.ws) { pane.ws.close(); pane.ws = null; }
  try {
    pane.candles = isCrypto(pane.symbol)
      ? await fetchCrypto(pane.symbol, state.interval)
      : await fetchStock(pane.symbol, state.interval);
    pane.source = isCrypto(pane.symbol) ? 'Binance 即時'
      : 'Stooq 延遲' + (state.interval === '1w' ? '週線' : '日線（股票僅提供日/週線）');
  } catch (e) {
    pane.candles = demoData(pane.symbol);
    pane.source = '⚠ 示範數據（行情連線失敗）';
  }
  pane.view = {count: Math.min(120, pane.candles.length), offset: 0};
  pane.el.querySelector('.src').textContent = pane.source;
  store.set('paneSymbols', state.panes.map(p => p.symbol));
  draw(pane);
  if (isCrypto(pane.symbol) && !pane.source.includes('示範')) connectWs(pane);
  if (pane === activePane()) refreshBook();
}
function connectWs(pane) {
  const stream = `${pane.symbol.toLowerCase()}@kline_${state.interval}`;
  const ws = new WebSocket(`wss://stream.binance.com:9443/ws/${stream}`);
  pane.ws = ws;
  ws.onmessage = ev => { const k = JSON.parse(ev.data).k; if (!k) return;
    const bar = {t:k.t, o:+k.o, h:+k.h, l:+k.l, c:+k.c, v:+k.v};
    const last = pane.candles[pane.candles.length - 1];
    if (last && last.t === bar.t) pane.candles[pane.candles.length - 1] = bar;
    else pane.candles.push(bar);
    draw(pane); checkAlerts(pane.symbol, bar.c);
    if (pane === activePane()) updateWatchPrice(pane.symbol, bar.c);
  };
  ws.onclose = () => { if (pane.ws === ws && isCrypto(pane.symbol))
    setTimeout(() => { if (state.panes.includes(pane)) connectWs(pane); }, 5000); };
}

/* ---------- 指標選單 ---------- */
function toggleIndMenu(pane) {
  document.querySelectorAll('.ind-pop').forEach(e => e.remove());
  const pop = document.createElement('div'); pop.className = 'ind-pop';
  const rows = [['ma','MA 均線','maP'],['ema','EMA','emaP'],['bb','布林通道'],['vwap','VWAP'],
    ['volume','成交量'],['rsi','RSI'],['macd','MACD'],['kd','KD']];
  pop.innerHTML = rows.map(([k, label, p]) =>
    `<label><span><input type="checkbox" data-k="${k}" ${pane.ind[k] ? 'checked' : ''}> ${label}</span>
     ${p ? `<input type="number" data-p="${p}" value="${pane.ind[p]}" min="2" max="300">` : ''}</label>`).join('');
  pane.el.querySelector('.ind-menu').appendChild(pop);
  pop.addEventListener('click', e => e.stopPropagation());
  pop.querySelectorAll('input').forEach(inp => inp.addEventListener('change', () => {
    if (inp.dataset.k) pane.ind[inp.dataset.k] = inp.checked;
    if (inp.dataset.p) pane.ind[inp.dataset.p] = Math.max(2, +inp.value || 20);
    store.set('ind:' + state.panes.indexOf(pane), pane.ind); draw(pane);
  }));
  setTimeout(() => document.addEventListener('click', function h() {
    pop.remove(); document.removeEventListener('click', h); }), 0);
}

/* ---------- 圖表繪製 ---------- */
function visibleRange(pane) {
  const n = pane.candles.length;
  let end = n - pane.view.offset;
  if (state.replay && state.replay.pane === pane) end = Math.min(end, state.replay.index + 1);
  end = Math.max(10, Math.min(n, end));
  const start = Math.max(0, end - pane.view.count);
  return {start, end};
}
function draw(pane) {
  const {canvas} = pane, dpr = window.devicePixelRatio || 1;
  const W = canvas.clientWidth, H = canvas.clientHeight;
  if (!W || !H || !pane.candles.length) return;
  if (canvas.width !== W*dpr) { canvas.width = W*dpr; canvas.height = H*dpr; }
  const ctx = canvas.getContext('2d'); ctx.setTransform(dpr,0,0,dpr,0,0);
  ctx.fillStyle = '#131722'; ctx.fillRect(0,0,W,H);
  const {start, end} = visibleRange(pane), bars = pane.candles.slice(start, end);
  const subs = ['rsi','macd','kd'].filter(k => pane.ind[k]);
  const axisW = 66, timeH = 20, plotW = W - axisW;
  const subH = subs.length ? Math.min(90, (H-timeH) * 0.18) : 0;
  const mainH = H - timeH - subH * subs.length;
  let hi = -Infinity, lo = Infinity;
  bars.forEach(b => { hi = Math.max(hi, b.h); lo = Math.min(lo, b.l); });
  const pad = (hi-lo) * 0.07 || 1; hi += pad; lo -= pad;
  const step = plotW / Math.max(bars.length, 1);
  const X = i => (i - start + 0.5) * step;
  const Y = p => mainH - (p - lo) / (hi - lo) * mainH;
  pane.geom = {start, end, step, plotW, mainH, hi, lo, X, Y,
    priceAtY: y => lo + (mainH - y) / mainH * (hi - lo),
    indexAtX: x => Math.round(x / step - 0.5) + start};
  /* 格線與價格軸 */
  ctx.font = '11px sans-serif';
  for (let g = 0; g <= 5; g++) { const p = lo + (hi-lo)*g/5, y = Y(p);
    ctx.strokeStyle = '#1e222d'; ctx.beginPath(); ctx.moveTo(0,y); ctx.lineTo(plotW,y); ctx.stroke();
    ctx.fillStyle = '#787b86'; ctx.fillText(fmt(p), plotW + 6, y + 4); }
  const tickEvery = Math.ceil(bars.length / 6);
  bars.forEach((b, i) => { if (i % tickEvery) return;
    ctx.fillStyle = '#787b86'; ctx.fillText(fmtTime(b.t, state.interval), X(start+i) - 22, H - 6); });
  /* 成交量 */
  if (pane.ind.volume) { const vmax = Math.max(...bars.map(b => b.v), 1);
    bars.forEach((b, i) => { const h = b.v / vmax * mainH * 0.16;
      ctx.fillStyle = (b.c >= b.o ? upColor() : downColor()) + '55';
      ctx.fillRect(X(start+i) - step*0.32, mainH - h, step*0.64, h); }); }
  /* K 線 */
  const bw = Math.max(1, step * 0.64);
  bars.forEach((b, i) => { const x = X(start+i), col = b.c >= b.o ? upColor() : downColor();
    ctx.strokeStyle = col; ctx.fillStyle = col;
    ctx.beginPath(); ctx.moveTo(x, Y(b.h)); ctx.lineTo(x, Y(b.l)); ctx.stroke();
    const y1 = Y(Math.max(b.o,b.c)), y2 = Y(Math.min(b.o,b.c));
    ctx.fillRect(x - bw/2, y1, bw, Math.max(1, y2-y1)); });
  /* 主圖指標 */
  const cs = closes(pane.candles);
  const line = (vals, color, width = 1.4) => { ctx.strokeStyle = color; ctx.lineWidth = width;
    ctx.beginPath(); let pen = false;
    for (let i = start; i < end; i++) { if (vals[i] == null) { pen = false; continue; }
      const x = X(i), y = Y(vals[i]); pen ? ctx.lineTo(x,y) : ctx.moveTo(x,y); pen = true; }
    ctx.stroke(); ctx.lineWidth = 1; };
  if (pane.ind.ma) line(sma(cs, pane.ind.maP), '#f0b90b');
  if (pane.ind.ema) line(ema(cs, pane.ind.emaP), '#e040fb');
  if (pane.ind.bb) { const b = bollinger(cs, 20, 2);
    line(b.up, '#42a5f5', 1); line(b.mid, '#42a5f588', 1); line(b.dn, '#42a5f5', 1); }
  if (pane.ind.vwap) line(vwap(pane.candles), '#26c6da');
  /* 副圖指標 */
  subs.forEach((kind, si) => {
    const top = mainH + si * subH;
    ctx.strokeStyle = '#2a2e39'; ctx.beginPath(); ctx.moveTo(0, top); ctx.lineTo(plotW, top); ctx.stroke();
    ctx.fillStyle = '#787b86'; ctx.fillText(kind.toUpperCase(), 6, top + 14);
    const subLine = (vals, color, min, max) => { ctx.strokeStyle = color; ctx.beginPath(); let pen = false;
      for (let i = start; i < end; i++) { if (vals[i] == null) { pen = false; continue; }
        const x = X(i), y = top + subH - (vals[i]-min)/(max-min) * (subH-8) - 4;
        pen ? ctx.lineTo(x,y) : ctx.moveTo(x,y); pen = true; } ctx.stroke(); };
    if (kind === 'rsi') { const v = rsi(cs);
      [30,70].forEach(lv => { const y = top + subH - lv/100*(subH-8) - 4;
        ctx.strokeStyle = '#363a45'; ctx.setLineDash([4,4]);
        ctx.beginPath(); ctx.moveTo(0,y); ctx.lineTo(plotW,y); ctx.stroke(); ctx.setLineDash([]); });
      subLine(v, '#ab47bc', 0, 100); }
    if (kind === 'kd') { const {K, D} = kd(pane.candles);
      subLine(K, '#42a5f5', 0, 100); subLine(D, '#ffa726', 0, 100); }
    if (kind === 'macd') { const m = macd(cs);
      const vals = m.hist.slice(start, end).filter(v => v != null);
      const mx = Math.max(...vals.map(Math.abs), 1e-9);
      for (let i = start; i < end; i++) { if (m.hist[i] == null) continue;
        const h = m.hist[i]/mx * (subH/2 - 6);
        ctx.fillStyle = m.hist[i] >= 0 ? upColor() : downColor();
        ctx.fillRect(X(i)-bw/2, top + subH/2 - Math.max(h,0), bw, Math.abs(h) || 1); }
      subLine(m.line, '#42a5f5', -mx*1.4, mx*1.4);
      subLine(m.signal, '#ffa726', -mx*1.4, mx*1.4); }
  });
  drawDrawings(pane, ctx);
  /* 十字線與 OHLC */
  const idx = pane.hover != null ? pane.hover : end - 1;
  const b = pane.candles[Math.max(0, Math.min(pane.candles.length-1, idx))];
  if (b) { const chg = (b.c - b.o) / b.o * 100;
    pane.el.querySelector('.ohlc').innerHTML =
      `${fmtTime(b.t, state.interval)} 開 ${fmt(b.o)} 高 ${fmt(b.h)} 低 ${fmt(b.l)} 收 <b class="${chg>=0?'up':'down'}">${fmt(b.c)} (${chg>=0?'+':''}${chg.toFixed(2)}%)</b> 量 ${fmt(b.v,0)}`;
    if (pane.hover != null) { const x = X(idx);
      ctx.strokeStyle = '#50535e'; ctx.setLineDash([5,5]);
      ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, mainH); ctx.stroke();
      if (pane.hoverY != null) { ctx.beginPath(); ctx.moveTo(0, pane.hoverY);
        ctx.lineTo(plotW, pane.hoverY); ctx.stroke();
        ctx.setLineDash([]); ctx.fillStyle = '#363a45';
        ctx.fillRect(plotW, pane.hoverY-9, axisW, 18);
        ctx.fillStyle = '#fff'; ctx.fillText(fmt(pane.geom.priceAtY(pane.hoverY)), plotW+6, pane.hoverY+4);
      } else ctx.setLineDash([]); } }
}

/* ---------- 畫線工具 ---------- */
const TOOLS = [['cursor','🖱','游標'],['trend','╱','趨勢線'],['hline','—','水平線'],
  ['fib','☰','費波納契'],['rect','▭','矩形'],['text','T','文字'],['measure','📏','測量']];
function nearestIndex(pane, t) { let best = 0, bd = Infinity;
  pane.candles.forEach((c, i) => { const d = Math.abs(c.t - t); if (d < bd) { bd = d; best = i; } });
  return best; }
function drawDrawings(pane, ctx) {
  const g = pane.geom; if (!g) return;
  const list = [...(state.drawings[pane.symbol] || [])];
  if (pane.draft) list.push(pane.draft);
  const pt = p => ({x: g.X(nearestIndex(pane, p.t)), y: g.Y(p.price)});
  ctx.font = '12px sans-serif';
  for (const d of list) {
    ctx.strokeStyle = '#2962ff'; ctx.fillStyle = '#2962ff'; ctx.lineWidth = 1.5;
    if (d.type === 'hline') { const y = g.Y(d.points[0].price);
      ctx.beginPath(); ctx.moveTo(0,y); ctx.lineTo(g.plotW,y); ctx.stroke();
      ctx.fillText(fmt(d.points[0].price), 6, y - 4); }
    else if (d.type === 'text') { const a = pt(d.points[0]); ctx.fillText(d.text || '', a.x, a.y); }
    else if (d.points.length === 2) { const a = pt(d.points[0]), b = pt(d.points[1]);
      if (d.type === 'trend' || d.type === 'measure') {
        ctx.beginPath(); ctx.moveTo(a.x,a.y); ctx.lineTo(b.x,b.y); ctx.stroke(); }
      if (d.type === 'rect') { ctx.fillStyle = '#2962ff22';
        ctx.fillRect(a.x, a.y, b.x-a.x, b.y-a.y); ctx.strokeRect(a.x, a.y, b.x-a.x, b.y-a.y); }
      if (d.type === 'fib') { [0,.236,.382,.5,.618,.786,1].forEach(r => {
          const price = d.points[0].price + (d.points[1].price - d.points[0].price) * r;
          const y = g.Y(price); ctx.strokeStyle = '#f0b90b88';
          ctx.beginPath(); ctx.moveTo(Math.min(a.x,b.x), y); ctx.lineTo(Math.max(a.x,b.x), y); ctx.stroke();
          ctx.fillStyle = '#f0b90b'; ctx.fillText(`${(r*100).toFixed(1)}% ${fmt(price)}`, Math.max(a.x,b.x)+4, y+4); }); }
      if (d.type === 'measure') { const p0 = d.points[0].price, p1 = d.points[1].price;
        const bars = Math.abs(nearestIndex(pane, d.points[1].t) - nearestIndex(pane, d.points[0].t));
        ctx.fillText(`${fmt(p1-p0)} (${((p1-p0)/p0*100).toFixed(2)}%) · ${bars} 根K線`, b.x + 6, b.y - 6); }
    }
    ctx.lineWidth = 1;
  }
}
function bindCanvas(pane) {
  const cv = pane.canvas;
  const pos = e => { const r = cv.getBoundingClientRect();
    return {x: e.clientX - r.left, y: e.clientY - r.top}; };
  cv.addEventListener('pointermove', e => { const {x, y} = pos(e); if (!pane.geom) return;
    pane.hover = Math.max(pane.geom.start, Math.min(pane.geom.end-1, pane.geom.indexAtX(x)));
    pane.hoverY = y;
    if (pane.drag) { const dx = x - pane.drag.x;
      pane.view.offset = Math.max(0, pane.drag.offset + Math.round(dx / pane.geom.step)); }
    if (pane.draft) pane.draft.points[1] = pointAt(pane, x, y);
    draw(pane); });
  cv.addEventListener('pointerleave', () => { pane.hover = null; pane.hoverY = null; draw(pane); });
  cv.addEventListener('pointerdown', e => { const {x, y} = pos(e); if (!pane.geom) return;
    if (state.tool === 'cursor') { pane.drag = {x, offset: pane.view.offset}; return; }
    const p = pointAt(pane, x, y);
    if (state.tool === 'hline' || state.tool === 'text') {
      const text = state.tool === 'text' ? prompt('輸入文字') : null;
      if (state.tool === 'text' && !text) return;
      addDrawing(pane, {type: state.tool, points: [p], text}); return; }
    if (!pane.draft) pane.draft = {type: state.tool, points: [p, p]};
    else { pane.draft.points[1] = p; addDrawing(pane, pane.draft); pane.draft = null; }
    draw(pane); });
  window.addEventListener('pointerup', () => pane.drag = null);
  cv.addEventListener('wheel', e => { e.preventDefault();
    pane.view.count = Math.max(20, Math.min(500,
      Math.round(pane.view.count * (e.deltaY > 0 ? 1.15 : 0.87)))); draw(pane); },
    {passive: false});
  new ResizeObserver(() => draw(pane)).observe(cv);
}
function pointAt(pane, x, y) { const i = Math.max(0, Math.min(pane.candles.length-1, pane.geom.indexAtX(x)));
  return {t: pane.candles[i].t, price: pane.geom.priceAtY(y)}; }
function addDrawing(pane, d) {
  (state.drawings[pane.symbol] ||= []).push(d); saveAll(); draw(pane); }

/* ---------- 自選清單 ---------- */
const watchPrices = {};
function renderWatchlist() {
  const tb = $('#watchTable tbody'); tb.innerHTML = '';
  state.watchlist.forEach(sym => { const tr = document.createElement('tr');
    const p = watchPrices[sym];
    tr.innerHTML = `<td>${sym}</td><td>${p ? fmt(p.price) : '…'}</td>
      <td class="${p && p.chg >= 0 ? 'up' : 'down'}">${p ? (p.chg>=0?'+':'') + p.chg.toFixed(2) + '%' : '…'}</td>
      <td><button title="移除">✕</button></td>`;
    tr.children[0].onclick = () => openSymbol(sym);
    tr.querySelector('button').onclick = () => {
      state.watchlist = state.watchlist.filter(s => s !== sym); saveAll(); renderWatchlist(); };
    tb.appendChild(tr); });
}
function updateWatchPrice(sym, price) { if (watchPrices[sym]) watchPrices[sym].price = price; }
async function refreshWatchlist() {
  await Promise.all(state.watchlist.map(async sym => { try {
    if (isCrypto(sym)) { const r = await fetch(`https://api.binance.com/api/v3/ticker/24hr?symbol=${sym}`);
      const j = await r.json();
      watchPrices[sym] = {price: +j.lastPrice, chg: +j.priceChangePercent}; }
    else { const bars = await fetchStock(sym, '1d'); const last = bars[bars.length-1], prev = bars[bars.length-2];
      watchPrices[sym] = {price: last.c, chg: prev ? (last.c-prev.c)/prev.c*100 : 0}; }
  } catch {} }));
  renderWatchlist();
}
function openSymbol(sym) { sym = sym.trim().toUpperCase(); if (!sym) return;
  if (!isCrypto(sym) && /^[A-Z]{2,6}$/.test(sym) && !STOCKS.includes(sym)) sym += 'USDT';
  const pane = activePane(); pane.symbol = sym; loadPane(pane); }

/* ---------- 訂單簿 / 逐筆 ---------- */
let bookTimer = null;
async function refreshBook() {
  clearInterval(bookTimer);
  const pane = activePane(); if (!pane) return;
  if (!isCrypto(pane.symbol)) { $('#bookInfo').textContent = '訂單簿僅支援加密貨幣（Binance）。';
    $('#asks').innerHTML = $('#bids').innerHTML = $('#trades').innerHTML = ''; return; }
  $('#bookInfo').textContent = pane.symbol + ' · Binance 即時深度';
  const load = async () => { try {
    const [depth, trades] = await Promise.all([
      fetch(`https://api.binance.com/api/v3/depth?symbol=${pane.symbol}&limit=12`).then(r => r.json()),
      fetch(`https://api.binance.com/api/v3/trades?symbol=${pane.symbol}&limit=15`).then(r => r.json())]);
    const rows = (arr, cls) => { const max = Math.max(...arr.map(x => +x[1]), 1e-9);
      return arr.map(([p,q]) => `<div class="row"><span class="bar" style="width:${+q/max*100}%;background:${cls}"></span>
        <span class="${cls === upColor() ? 'up' : 'down'}">${fmt(+p)}</span><span>${fmt(+q,4)}</span></div>`).join(''); };
    $('#asks').innerHTML = rows([...depth.asks].reverse(), downColor());
    $('#bids').innerHTML = rows(depth.bids, upColor());
    $('#trades').innerHTML = [...trades].reverse().map(t =>
      `<div class="row"><span>${new Date(t.time).toLocaleTimeString('zh-TW',{hour12:false})}</span>
       <span class="${t.isBuyerMaker ? 'down' : 'up'}">${fmt(+t.price)}</span><span>${fmt(+t.qty,4)}</span></div>`).join('');
  } catch {} };
  load(); bookTimer = setInterval(load, 4000);
}

/* ---------- 警報 ---------- */
function renderAlerts() {
  const box = $('#alertList');
  box.innerHTML = state.alerts.length ? '' : '<p class="hint">尚無警報，點上方「🔔 警報」新增。</p>';
  state.alerts.forEach((a, i) => { const div = document.createElement('div');
    div.className = 'alert-item';
    div.innerHTML = `<span>${a.symbol} ${a.dir === 'above' ? '突破' : '跌破'} ${fmt(a.price)}
      ${a.done ? '✅ 已觸發' : ''}</span><button>✕</button>`;
    div.querySelector('button').onclick = () => { state.alerts.splice(i,1); saveAll(); renderAlerts(); };
    box.appendChild(div); });
}
function checkAlerts(symbol, price) {
  let changed = false;
  state.alerts.forEach(a => { if (a.done || a.symbol !== symbol) return;
    if ((a.dir === 'above' && price >= a.price) || (a.dir === 'below' && price <= a.price)) {
      a.done = true; changed = true;
      toast(`🔔 警報觸發：${symbol} ${a.dir === 'above' ? '突破' : '跌破'} ${fmt(a.price)}，現價 ${fmt(price)}`);
      if (window.Notification && Notification.permission === 'granted')
        new Notification('價格警報', {body: `${symbol} 現價 ${fmt(price)}`});
    } });
  if (changed) { saveAll(); renderAlerts(); }
}
function addAlert() {
  const pane = activePane(), last = pane.candles[pane.candles.length-1];
  const input = prompt(`為 ${pane.symbol} 設定警報價（現價 ${last ? fmt(last.c) : '—'}）`);
  const price = parseFloat(input); if (!price) return;
  const dir = last && price < last.c ? 'below' : 'above';
  state.alerts.push({symbol: pane.symbol, price, dir, done: false});
  saveAll(); renderAlerts(); toast(`已設定警報：${pane.symbol} ${dir === 'above' ? '突破' : '跌破'} ${fmt(price)}`);
  if (window.Notification && Notification.permission === 'default') Notification.requestPermission();
}

/* ---------- K 線重播 ---------- */
function startReplay() {
  const pane = activePane(); if (!pane.candles.length) return;
  state.replay = {pane, index: Math.max(30, pane.candles.length - 150), playing: false, timer: null};
  const bar = $('#replayBar'); bar.hidden = false;
  const slider = $('#replaySlider');
  slider.min = 30; slider.max = pane.candles.length - 1; slider.value = state.replay.index;
  updateReplay();
}
function updateReplay() { const r = state.replay; if (!r) return;
  $('#replaySlider').value = r.index;
  $('#replayLabel').textContent = fmtTime(r.pane.candles[r.index].t, state.interval)
    + ' · 收 ' + fmt(r.pane.candles[r.index].c);
  draw(r.pane); }
function stopReplay() { if (state.replay) clearInterval(state.replay.timer);
  const pane = state.replay && state.replay.pane; state.replay = null;
  $('#replayBar').hidden = true; if (pane) draw(pane); }

/* ---------- 策略回測（均線交叉 / RSI） ---------- */
function backtest(candles, signals) { /* signals[i]: 1 買進持有, 0 空手 */
  let equity = 1, peak = 1, maxDD = 0, trades = 0, wins = 0, entry = null;
  for (let i = 1; i < candles.length; i++) {
    if (signals[i-1]) equity *= candles[i].c / candles[i-1].c;
    if (signals[i-1] && !signals[i-2]) { entry = candles[i-1].c; trades++; }
    if (!signals[i-1] && signals[i-2] && entry) { if (candles[i-1].c > entry) wins++; entry = null; }
    peak = Math.max(peak, equity); maxDD = Math.max(maxDD, 1 - equity/peak); }
  const buyHold = candles[candles.length-1].c / candles[0].c;
  return {ret: (equity-1)*100, buyHold: (buyHold-1)*100, maxDD: maxDD*100,
    trades, winRate: trades ? wins/trades*100 : 0};
}
function showBacktest() {
  const pane = activePane(), c = pane.candles; if (c.length < 60) return toast('資料不足，無法回測');
  const cs = closes(c), fast = sma(cs, 10), slow = sma(cs, 30), r = rsi(cs);
  const maSig = cs.map((_, i) => fast[i] != null && slow[i] != null && fast[i] > slow[i] ? 1 : 0);
  let hold = 0; const rsiSig = r.map(v => { if (v != null && v < 30) hold = 1;
    if (v != null && v > 70) hold = 0; return hold; });
  const row = (name, s) => { const b = backtest(c, s);
    return `<tr><td>${name}</td><td>${b.ret.toFixed(1)}%</td><td>${b.buyHold.toFixed(1)}%</td>
      <td>-${b.maxDD.toFixed(1)}%</td><td>${b.trades}</td><td>${b.winRate.toFixed(0)}%</td></tr>`; };
  showModal(`<h3>📊 策略回測 — ${pane.symbol}（${state.interval}，${c.length} 根 K 線）</h3>
    <table><tr><th>策略</th><th>報酬</th><th>買入持有</th><th>最大回撤</th><th>交易次數</th><th>勝率</th></tr>
    ${row('均線交叉 MA10/MA30', maSig)}${row('RSI 超賣買進（<30 買、>70 賣）', rsiSig)}</table>
    <p class="hint">未計手續費與滑價，過去績效不代表未來。本工具僅供學習研究，非投資建議。</p>`);
}
function showModal(html) { $('#modalBody').innerHTML = html; $('#modal').hidden = false; }

/* ---------- 初始化 ---------- */
function init() {
  $('#symbolList').innerHTML = [...CRYPTO, ...STOCKS].map(s => `<option value="${s}">`).join('');
  const iv = $('#intervals');
  INTERVALS.forEach(v => { const b = document.createElement('button'); b.textContent = v;
    b.classList.toggle('active', v === state.interval);
    b.onclick = () => { state.interval = v; saveAll(); stopReplay();
      $$('#intervals button').forEach(x => x.classList.toggle('active', x.textContent === v));
      state.panes.forEach(loadPane); };
    iv.appendChild(b); });
  const tb = $('#toolbar');
  TOOLS.forEach(([tool, icon, label]) => { const b = document.createElement('button');
    b.textContent = icon; b.title = label; b.dataset.tool = tool;
    b.classList.toggle('active', tool === state.tool);
    b.onclick = () => { state.tool = tool;
      $$('#toolbar button[data-tool]').forEach(x => x.classList.toggle('active', x.dataset.tool === tool)); };
    tb.appendChild(b); });
  const sep = document.createElement('div'); sep.className = 'sep'; tb.appendChild(sep);
  const clear = document.createElement('button'); clear.textContent = '🗑'; clear.title = '清除目前商品畫線';
  clear.onclick = () => { const p = activePane(); state.drawings[p.symbol] = []; saveAll(); draw(p); };
  tb.appendChild(clear);

  $('#symbolGo').onclick = () => openSymbol($('#symbolInput').value);
  $('#symbolInput').addEventListener('keydown', e => { if (e.key === 'Enter') openSymbol(e.target.value); });
  $$('.layout-btns button').forEach(b => b.onclick = () => {
    store.set('paneSymbols', state.panes.map(p => p.symbol));
    state.layout = +b.dataset.layout; state.activePane = 0; saveAll(); buildPanes(); });
  const colorBtn = $('#colorToggle');
  const syncColor = () => colorBtn.textContent = state.redUp ? '紅漲綠跌' : '綠漲紅跌';
  syncColor();
  colorBtn.onclick = () => { state.redUp = !state.redUp; saveAll(); syncColor();
    state.panes.forEach(draw); renderWatchlist(); refreshBook(); };
  $('#alertBtn').onclick = addAlert;
  $('#replayBtn').onclick = startReplay;
  $('#backtestBtn').onclick = showBacktest;
  $('#modalClose').onclick = () => $('#modal').hidden = true;
  $('#modal').addEventListener('click', e => { if (e.target.id === 'modal') $('#modal').hidden = true; });
  $$('.side-tabs button').forEach(b => b.onclick = () => {
    $$('.side-tabs button').forEach(x => x.classList.toggle('active', x === b));
    $$('.tab-page').forEach(p => p.classList.toggle('active', p.id === 'tab-' + b.dataset.tab));
    if (b.dataset.tab === 'book') refreshBook(); });
  $('#watchAdd').onclick = () => { const v = $('#watchInput').value.trim().toUpperCase();
    if (!v) return; const sym = (!isCrypto(v) && /^[A-Z]{2,6}$/.test(v) && !STOCKS.includes(v)) ? v + 'USDT' : v;
    if (!state.watchlist.includes(sym)) state.watchlist.push(sym);
    $('#watchInput').value = ''; saveAll(); renderWatchlist(); refreshWatchlist(); };

  $('#replayExit').onclick = stopReplay;
  $('#replayStep').onclick = () => { const r = state.replay;
    if (r && r.index < r.pane.candles.length - 1) { r.index++; updateReplay(); } };
  $('#replaySlider').addEventListener('input', e => {
    if (state.replay) { state.replay.index = +e.target.value; updateReplay(); } });
  $('#replayPlay').onclick = e => { const r = state.replay; if (!r) return;
    r.playing = !r.playing; e.target.textContent = r.playing ? '⏸ 暫停' : '▶ 播放';
    clearInterval(r.timer);
    if (r.playing) r.timer = setInterval(() => {
      if (r.index >= r.pane.candles.length - 1) { $('#replayPlay').click(); return; }
      r.index++; updateReplay(); }, 350); };

  buildPanes(); renderWatchlist(); renderAlerts(); refreshWatchlist();
  setInterval(refreshWatchlist, 30000);
  /* 股票無串流：每 60 秒重新抓取；同時檢查警報 */
  setInterval(() => state.panes.forEach(p => { if (!isCrypto(p.symbol)) loadPane(p); }), 60000);
  setInterval(() => state.panes.forEach(p => { const last = p.candles[p.candles.length-1];
    if (last) checkAlerts(p.symbol, last.c); }), 5000);
}
document.addEventListener('DOMContentLoaded', init);
