/* ================================================================
   5. 畫面
   ================================================================ */
{
const $ = id => document.getElementById(id);
const locale = () => tx('zh-TW', 'en-US');
/* 數字和單位不要被拆到兩行 */
const glue = s => (LANG === 'en' ? String(s).replace(/(\d%?) (?=(?:s|m|h|km|min|bpm|rpm|steps)\b)/g, '$1\u00a0').replace(/id-run/g, 'id\u2011run') : String(s).replace(/ /g, '\u00a0'));
/* 標題整句不斷行，只准在標點後面換（Safari 不會自己認標點，要放零寬空格） */
const phrase = s => (LANG === 'en' ? glue(s) : glue(s).replace(/([，、；])/g, '$1\u200b').replace(/（/g, '\u200b（'));
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const RED = '#db0029', BLUE = '#0057d9', INK = '#000000', SUB = '#5c5c5c', LINE = '#d8d8d8';
const isRide = () => S.sport === 'ride', byKph = () => S.sport !== 'run';      // 跑步看配速，騎車和健走看時速
const speedText = p => (byKph() ? fmtKph(p) : fmtPace(p));
const speedUnit = () => (byKph() ? 'km/h' : '/km');
const cadence = () => (isRide() ? tx('踏頻', 'Cadence') : tx('步頻', 'Cadence'));

/* src：原始檔（文字或位元組）　fix：自己填的跑步機距離（公尺） */
const S = { raw: null, src: null, A: null, R: null, plan: null, sport: 'run', purpose: 'auto', maxHr: null, len: null, target: null, fix: null, sample: true, id: null, prev: null, runs: [] };

/* ---------- 記在這個瀏覽器裡的東西 ---------- */
const pref = {
  get(k) { try { return localStorage.getItem('gpx.' + k); } catch { return null; } },
  set(k, v) { try { v === null ? localStorage.removeItem('gpx.' + k) : localStorage.setItem('gpx.' + k, v); } catch { /* 無痕模式可能不給存 */ } },
};
const store = {
  db: null,
  open() {
    return new Promise(done => {
      try {
        const q = indexedDB.open('gpx-review', 1);
        q.onupgradeneeded = () => q.result.createObjectStore('runs', { keyPath: 'id' });
        q.onsuccess = () => { this.db = q.result; done(); };
        q.onerror = q.onblocked = () => done();
      } catch { done(); }
    });
  },
  ask(mode, fn) {
    return new Promise(done => {
      if (!this.db) return done(null);
      try { const q = fn(this.db.transaction('runs', mode).objectStore('runs')); q.onsuccess = () => done(q.result); q.onerror = () => done(null); } catch { done(null); }
    });
  },
  all() { return this.ask('readonly', s => s.getAll()); },
  put(r) { return this.ask('readwrite', s => s.put(r)); },
  del(id) { return this.ask('readwrite', s => s.delete(id)); },
  clear() { return this.ask('readwrite', s => s.clear()); },
};

/* ---------- 語言 ---------- */
const fixed = [['data-en', null], ['data-en-label', 'aria-label'], ['data-en-hint', 'placeholder']].flatMap(([key, attr]) =>
  [...document.querySelectorAll(`[${key}]`)].map(el => ({ el, attr, zh: attr ? el.getAttribute(attr) : el.textContent, en: el.getAttribute(key) })));
/* 跑步機沒有軌跡，畫的是跑道圖。英文都叫 track，不用換 */
const named = zh => (S.A?.indoor ? zh.replace('軌跡', '跑道') : zh);
const fill = f => { const s = tx(named(f.zh), f.en); if (f.attr) f.el.setAttribute(f.attr, s); else f.el.textContent = s; };
const fromUrl = () => ({ '#en': 'en', '#zh': 'zh' })[location.hash];           // 網址加 #en 會直接開英文版，方便分享
const firstLang = () => fromUrl() || pref.get('lang') || (/^zh/i.test(navigator.language || 'zh') ? 'zh' : 'en');
function applyLang() {
  document.documentElement.lang = tx('zh-Hant-TW', 'en');
  fixed.forEach(fill);
  $('lang').lang = tx('en', 'zh-Hant');
  if (map) { zoomer?.remove(); zoomer = L.control.zoom({ position: 'topright', zoomInTitle: tx('放大', 'Zoom in'), zoomOutTitle: tx('縮小', 'Zoom out') }).addTo(map); }
}
function setLang(l) {
  LANG = l; pref.set('lang', l);
  try { history.replaceState(null, '', '#' + l); } catch { /* 有些預覽環境不給改網址 */ }
  applyLang(); say('');
  if (S.raw) { compute(); render(); }
}

/* ---------- 讀檔 ---------- */
function say(msg) { $('alert').textContent = msg || ''; $('alert').hidden = !msg; if (msg) $('alert').scrollIntoView({ block: 'nearest' }); }

async function importFiles(files) {
  const found = [], good = [], bad = [];
  const fail = (name, e) => {
    if (!(e instanceof FileError)) console.error(e);
    bad.push([name, e instanceof FileError ? e.message : tx('這個檔案讀不出來，可能壞了。請重新匯出一次。', 'This file can’t be read and may be damaged. Export it again.')]);
  };
  for (const file of files) try { found.push(...await unpack(file.name, new Uint8Array(await file.arrayBuffer()))); } catch (e) { fail(file.name, e); }
  for (const { name, src } of found) try {
    const raw = readActivity(src, name), sport = guessSport(raw);
    buildActivity(raw, sport);                           // 先確定算得出來
    good.push({ src, raw, sport });
  } catch (e) { fail(name, e); }
  const many = good.length + bad.length > 1, rest = bad.length - 3;       // 一次放很多檔案，要說是哪一個讀不出來
  say(say2([...bad.slice(0, 3).map(([name, why]) => (many ? tx(`「${name}」：${why}`, `“${name}”: ${why}`) : why)), rest > 0 ? tx(`另外還有 ${rest} 個檔案讀不出來。`, `${rest} more files can’t be read either.`) : '']));
  if (!good.length) return;
  good.sort((a, b) => (a.raw.points[0].t || 0) - (b.raw.points[0].t || 0));
  for (const g of good) { show(g.raw, g.sport, { src: g.src }); await remember(); }
  await refreshHistory(); render();
  scrollTo({ top: 0 });
}
/* 同一次活動換個格式再匯入（開始時間一樣、距離差不多），就更新原本那筆 */
const idOf = A => S.runs.find(r => Math.abs(r.start - A.start) < 10e3 && Math.abs(r.total / A.total - 1) < 0.1)?.id || `${A.start || 'x'}-${Math.round(A.total)}-${A.points[0].lat?.toFixed(4) ?? 'indoor'}`;

function show(raw, sport, { src = null, sample = false, purpose = 'auto', target = null, fix = null, id = null } = {}) {
  Object.assign(S, { raw, sport, src, sample, purpose, target, fix, len: null });
  compute();
  S.id = sample ? null : id || idOf(S.A);
}
function compute() {
  if (S.sample) S.raw = sampleActivity();                // 範例的名稱跟著語言換
  S.A = buildActivity(S.raw, S.sport, S.fix);
  S.R = review(S.A, { purpose: S.purpose, maxHr: S.maxHr, target: S.target });
  S.plan = S.R?.plan || null;
  S.prev = findPrev();
}
const slim = tips => tips.map(t => ({ title: t.title, goal: t.goal }));
const sourceOf = r => r?.src ?? r?.text;                    // 早期的紀錄存在 text
async function remember() {
  if (S.sample || !S.A.timed) return;
  const { A, R } = S, old = S.runs.find(r => r.id === S.id);
  const rec = { id: S.id, name: S.raw.name, sport: S.sport, purpose: S.purpose, kind: R.purpose, indoor: A.indoor, start: A.start, total: A.total, moving: A.moving, elapsed: A.elapsed, numbers: JSON.parse(JSON.stringify(R.numbers)), tips: slim(R.tips), lang: LANG, maxHr: S.maxHr, target: S.target, fix: S.fix, src: S.src ?? sourceOf(old) };
  S.runs = [...S.runs.filter(r => r.id !== rec.id), rec].sort((a, b) => b.start - a.start);
  await store.put(rec);
}
/* 上次的建議是用當時的語言存的；換了語言，就拿那次的原檔重算一次 */
function tipsOf(r) {
  if ((r.lang || 'zh') !== LANG && sourceOf(r)) {
    try {
      const B = buildActivity(readActivity(sourceOf(r), r.name), r.sport, r.fix);
      Object.assign(r, { tips: slim(review(B, { purpose: r.purpose, maxHr: r.maxHr ?? S.maxHr, target: r.target }).tips), lang: LANG }); store.put(r);
    } catch { /* 算不出來就留著原本的文字 */ }
  }
  return r.tips;
}
/* 上一次同類、距離差不多的活動 */
function findPrev() {
  if (S.sample || !S.A.timed) return null;
  return S.runs.find(r => r.start < S.A.start - 10e3 && r.sport === S.sport && !!r.indoor === S.A.indoor && Math.abs(r.total / S.A.total - 1) < 0.3 && (r.kind === 'interval') === (S.R.purpose === 'interval')) || null;
}
async function refreshHistory() { const all = await store.all(); if (all) S.runs = all.sort((a, b) => b.start - a.start); S.prev = findPrev(); }

/* ---------- 整頁 ---------- */
function render() {
  const { A, R } = S, site = tx('GPX 運動講評', 'GPX Workout Review');
  const note = S.sample ? tx('這是範例。匯入 GPX、TCX 或 FIT，下面就會換成你的資料。檔案只在這台裝置上分析，不會上傳。', 'This is a sample. Import a GPX, TCX or FIT file and everything below becomes yours. Files are analyzed on this device and never uploaded.')
    : !A.timed ? tx('這份檔案沒有時間，只看得到路線和高度。要看配速，請匯出「活動」，不要匯出「路線」。', 'This file has no timestamps, so there’s only a route and elevation. For pace, export the activity, not the route.') : '';
  $('note').textContent = note; $('note').hidden = !note;
  fixed.forEach(fill); renderFacts(); drawMap(); renderReview(); renderCompare(); renderNext(); drawCharts(); renderSplits(); renderHistory();
  for (const id of ['review', 'next']) $(id).hidden = !R;
  $('copyText').hidden = !R;
  $('chartTitle').textContent = !A.timed ? tx('高度變化', 'Elevation') : byKph() ? tx('速度變化', 'Speed over distance') : tx('配速變化', 'Pace over distance');
  $('pace').hidden = !A.timed && !A.E;
  document.title = S.sample ? site : tx(`${A.name}｜${site}`, `${A.name} | ${site}`);
}

const whole = v => Math.round(v).toLocaleString(locale());
/* 距離以外的數字。圖和網頁共用同一份 */
function figures() {
  const { A } = S, hr = A.hr(), cad = A.cad(), pwr = A.pwr(), f = [];
  if (A.timed) f.push([tx('移動時間', 'Moving time'), fmtTime(A.moving)], byKph() ? [tx('移動均速', 'Moving speed'), fmtKph(A.pace(0, A.total)), 'km/h'] : [tx('平均配速', 'Average pace'), fmtPace(A.pace(0, A.total)), '/km']);
  if (A.indoor && !byKph()) f.push([tx('平均時速', 'Average speed'), fmtKph(A.pace(0, A.total)), 'km/h']);          // 跑步機是設時速的
  if (A.gain !== null) f.push([tx('爬升', 'Climb'), whole(A.gain), 'm']);
  if (hr) f.push([tx('平均心率', 'Average HR'), Math.round(hr), 'bpm']);
  if (cad) f.push([cadence(), Math.round(cad), isRide() ? 'rpm' : 'spm']);
  if (pwr) f.push([tx('平均功率', 'Average power'), Math.round(pwr), 'W']);
  if (A.timed) f.push([tx('總時間', 'Total time'), fmtTime(A.elapsed)]);
  if (A.loss !== null) f.push([tx('下降', 'Descent'), whole(A.loss), 'm']);
  if (A.E) f.push([tx('最高點', 'Highest point'), whole(Math.max(...A.E)), 'm']);
  return f.slice(0, 6);
}
const bigDist = () => (S.A.total / 1000).toFixed(S.A.total >= 99950 ? 1 : 2);
function renderFacts() {
  const { A } = S;
  $('name').textContent = A.name;
  $('when').textContent = A.start ? new Date(A.start).toLocaleString(locale(), { year: 'numeric', month: 'long', day: 'numeric', weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }) : tx('沒有時間資料', 'No timestamps');
  $('sport').value = S.sport;
  $('dist').textContent = bigDist();
  $('figures').innerHTML = figures().map(([k, v, u]) => `<div><dt>${k}</dt><dd>${v}${u ? `<small>${u}</small>` : ''}</dd></div>`).join('');
}

/* ---------- 軌跡圖 ---------- */
const NLSC = () => `<a href="https://maps.nlsc.gov.tw/">${tx('內政部國土測繪中心', 'NLSC Taiwan')}</a>`;
const BASES = {
  osm: { name: ['街道圖', 'Street map'], url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png', by: () => '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>' },
  emap: { name: ['臺灣電子地圖', 'Taiwan map'], url: 'https://wmts.nlsc.gov.tw/wmts/EMAP5/default/GoogleMapsCompatible/{z}/{y}/{x}', by: NLSC, tw: true },
  photo: { name: ['臺灣空照圖', 'Taiwan aerial'], url: 'https://wmts.nlsc.gov.tw/wmts/PHOTO2/default/GoogleMapsCompatible/{z}/{y}/{x}', by: NLSC, tw: true },
  none: { name: ['只看軌跡', 'Track only'] },
};
let map, zoomer, tiles, layers = [], cursor, spanLine, routeBox;

/* 兩套配色。中間是一般速度，越快越紅、越慢越藍；深色底的紅和藍調亮，才看得清楚 */
const ON_LIGHT = { ink: '#000', paper: '#fff', sub: SUB, red: [219, 0, 41], blue: [0, 87, 217] };
const ON_DARK = { ink: '#fff', paper: '#000', sub: '#b8b8b8', red: [255, 58, 84], blue: [77, 148, 255] };

/* 每個點比平均快多少，換成 −1（慢）到 1（快） */
function heat(A) {
  if (!A.timed) return A.x.map(() => 0);
  const avg = A.moving / A.total * 1000, d = A.paceLine.map(p => (avg - p) / avg);
  const scale = clamp(quantile(d.map(Math.abs), 0.92), 0.04, 0.7);
  return d.map(v => clamp(v / scale, -1, 1));
}
function heatColor(v, skin) {
  const k = Math.min(1, Math.abs(v) * 1.15), t = k * k * (3 - 2 * k), mid = skin.ink === '#fff' ? 255 : 0;
  return `rgb(${(v > 0 ? skin.red : skin.blue).map(x => Math.round(mid + (x - mid) * t)).join(',')})`;
}
/* 每個軌跡點的快慢，分成 −steps 到 steps 級 */
const levels = (A, steps) => { const h = heat(A), end = A.x.length - 1; return A.points.map((_, i) => Math.round(h[Math.min(end, Math.round(A.D[i] / A.g))] * steps)); };
/* 地圖上的軌跡：切成同色的線段 [{color, pts}] */
function routePieces(A) {
  const steps = 10, all = levels(A, steps), out = []; let piece = null;
  A.points.forEach((p, i) => {
    const lv = all[i];
    if (p.brk || !piece) { piece = { lv, pts: [p] }; out.push(piece); }
    else if (lv !== piece.lv) { piece.pts.push(p); piece = { lv, pts: [p] }; out.push(piece); }
    else piece.pts.push(p);
  });
  return out.filter(s => s.pts.length > 1).map(s => ({ color: heatColor(s.lv / steps, ON_LIGHT), pts: s.pts }));
}
const inTaiwan = p => p.lat > 21.8 && p.lat < 26.5 && p.lon > 118 && p.lon < 122.3;

function initMap() {
  if (!window.L) return;
  const touch = matchMedia('(pointer: coarse)').matches;
  map = L.map('map', { zoomControl: false, scrollWheelZoom: false, dragging: !touch, zoomSnap: 0.25, zoomDelta: 0.75, preferCanvas: true });
  map.attributionControl.setPrefix('<a href="https://leafletjs.com">Leaflet</a>');
  map.on('focus click', () => map.scrollWheelZoom.enable()).on('blur mouseout', () => map.scrollWheelZoom.disable());
  map.on('mousemove', e => {                       // 滑過軌跡，圖表跟著標出位置
    const { A } = S, at = e.containerPoint; let best = 24, k = -1;
    for (let i = 0; i < A.x.length; i += 4) { const q = map.latLngToContainerPoint(A.pos[i]), d = Math.hypot(q.x - at.x, q.y - at.y); if (d < best) { best = d; k = i; } }
    if (k >= 0) point(k, true);
  });
  map.on('zoomend', () => S.A?.pos && placePins());
  new ResizeObserver(() => { if ($('map').hidden) return; map.invalidateSize({ pan: false }); if (routeBox) map.fitBounds(routeBox, fitPad()); }).observe($('map'));
}
const fitPad = () => ({ paddingTopLeft: [36, 76], paddingBottomRight: [36, 40], animate: false });

function setBase(key) {
  const tw = inTaiwan(S.A.points[0]), list = Object.keys(BASES).filter(k => !BASES[k].tw || tw);
  if (!list.includes(key)) key = 'osm';
  $('base').innerHTML = list.map(k => `<option value="${k}">${tx(...BASES[k].name)}</option>`).join('');
  $('base').value = key; $('mapNote').hidden = true;
  if (!map) return;
  tiles?.remove(); tiles = null;
  const { url, by } = BASES[key];
  if (!url) return;
  let loaded = 0, failed = 0;
  tiles = L.tileLayer(url, { maxZoom: 19, referrerPolicy: 'strict-origin-when-cross-origin', attribution: by() }).on('tileload', () => { loaded++; $('mapNote').hidden = true; }).on('tileerror', () => {
    if (++failed >= 3 && !loaded) { tiles?.remove(); tiles = null; $('mapNote').textContent = tx('這裡載不到底圖，先看軌跡。', 'No background map available here.'); $('mapNote').hidden = false; }
  }).addTo(map);
}

let pins = [];
const pin = (p, html, cls, size) => L.marker([p.lat, p.lon], { icon: L.divIcon({ html, className: `pin ${cls}`, iconSize: size }), interactive: false, keyboard: false, zIndexOffset: cls ? 0 : 500 });
/* 起點、終點、公里數。會疊在一起的公里數先不放，放大地圖就會出現 */
function placePins() {
  pins.forEach(m => m.remove()); pins = [];
  const { A } = S, P = A.points, a = P[0], b = P[P.length - 1], px = p => map.latLngToContainerPoint([p.lat, p.lon]), taken = [];
  const put = (p, html, cls, size) => { const { x, y } = px(p); taken.push({ x, y, w: size[0] }); pins.push(pin(p, html, cls, size).addTo(map)); };
  const start = [tx('起', 'Start'), '', [tx(24, 42), 24]], end = [tx('終', 'Finish'), '', [tx(24, 50), 24]];
  if (px(a).distanceTo(px(b)) < tx(28, 50)) put(b, tx('起／終', 'Start, finish'), '', [tx(48, 86), 24]); else { put(a, ...start); put(b, ...end); }
  const every = A.total > 60000 ? 10000 : A.total > 16000 ? 5000 : 1000;
  for (let d = every; d < A.total - every * 0.1; d += every) {
    const q = A.pos[Math.round(d / A.g)], p = { lat: q[0], lon: q[1] }, at = px(p), w = d >= 10000 ? 22 : 17;
    if (!taken.some(t => Math.abs(t.x - at.x) < (t.w + w) / 2 + 4 && Math.abs(t.y - at.y) < 22)) put(p, String(d / 1000), 'km', [w, 18]);
  }
}
function drawMap() {
  const { A } = S;
  $('legend').hidden = !A.timed; $('map').hidden = $('base').hidden = A.indoor; $('lane').hidden = !A.indoor;
  if (A.indoor) { $('mapNote').hidden = true; drawLane(); return; }
  if (!map) { plainMap(); setBase('none'); return; }
  map.invalidateSize({ pan: false });
  layers.forEach(l => l.remove()); layers = []; cursor?.remove(); cursor = null; spanLine?.remove(); spanLine = null;
  const ll = p => [p.lat, p.lon], add = l => { l.addTo(map); layers.push(l); return l; };
  const line = []; let run = null;
  A.points.forEach(p => { if (p.brk || !run) { run = []; line.push(run); } run.push(ll(p)); });
  routeBox = L.latLngBounds(line.flat()); map.fitBounds(routeBox, fitPad());
  add(L.polyline(line, { color: '#fff', weight: 11, opacity: 1, interactive: false }));
  routePieces(A).forEach(s => add(L.polyline(s.pts.map(ll), { color: s.color, weight: 6, opacity: 1, interactive: false })));
  setBase(pref.get('base') || 'osm'); placePins();
}
/* Leaflet 沒載到的時候，自己畫一張靜態的 */
function plainMap() {
  const c = document.createElement('canvas'), box = $('map'), k = devicePixelRatio || 1;
  c.className = 'plain'; c.width = box.clientWidth * k; c.height = box.clientHeight * k; box.replaceChildren(c);
  drawRoute(c.getContext('2d'), S.A, 40 * k, 76 * k, c.width - 80 * k, c.height - 116 * k, 6 * k);
}

/* ---------- 跑道圖 ---------- */
/* 跑步機沒有路線，就把距離繞在跑道上：從外圈往內跑，一圈代表固定的長度。短的用 400 公尺，和操場一樣 */
const lapOf = A => [400, 1000, 2000, 5000, 10000].find(l => A.total / l <= 12.6) || 20000;
const lapText = A => tx(`一圈 ${distText(lapOf(A))}`, `1 lap = ${distText(lapOf(A))}`);
function laneFrame(A, x, y, w, h) {
  const tall = h > w, lap = lapOf(A), laps = A.total / lap; let [W, H] = tall ? [h, w] : [w, h];
  W = Math.min(W, H * 1.95); H = Math.min(H, W / 1.5);
  const gap = Math.min(H * 0.05, H * 0.29 / laps), thick = gap * 0.74, R = (H - thick) / 2, L = (W - thick) / 2 - R, mid = R - gap * laps / 2;
  const bend = Math.PI * mid / (2 * Math.PI * mid + 4 * L);                                // 一個彎道佔一圈的多少
  const place = p => (tall ? [x + w / 2 - p[1], y + h / 2 - p[0]] : [x + w / 2 + p[0], y + h / 2 - p[1]]);
  const at = (d, out = 0) => {                                                             // 從右下角起跑，逆時針。out：往外偏幾像素
    const n = Math.floor(d / lap), f = d / lap - n, back = f >= 0.5 ? 1 : 0, q = (f - back / 2) / bend, side = back ? -1 : 1;
    const r = R + out - gap * (n + (back + Math.min(q, 1)) / 2), a = (Math.min(q, 1) - 0.5) * Math.PI;        // 只在彎道往內移，直線才會是平的
    return place(q < 1 ? [side * (L + r * Math.cos(a)), side * r * Math.sin(a)] : [side * L * (1 - 2 * (f - back / 2 - bend) / (0.5 - bend)), side * r]);
  };
  return { thick, lap, at, mid: [x + w / 2, y + h / 2], over: 0.7 * lap / (2 * Math.PI * mid + 4 * L), line: [place([L, -R - gap]), place([L, -R + gap * (Math.floor(laps) + 1)])] };
}
/* 畫上跑道：同樣快慢的一段填成一塊，每塊多疊一點點，接縫才不會透光。最後切一道細縫當起跑線 */
function drawLanes(c, A, F, skin) {
  const h = heat(A), n = Math.ceil(A.total / F.lap * 300), D = Array.from({ length: n + 1 }, (_, i) => A.total * i / n);
  const lv = D.map(d => { const k = Math.min(Math.floor(d / A.g), h.length - 2); return Math.round((h[k] + (h[k + 1] - h[k]) * (d / A.g - k)) * 60); });
  for (let i = 0, j; i < n; i = j) {
    j = i + 1; while (j < n && lv[j] === lv[i]) j++;
    const part = [...D.slice(i, j), Math.min(A.total, D[j] + F.over)]; c.beginPath();
    part.forEach(d => c.lineTo(...F.at(d, F.thick / 2))); part.reverse().forEach(d => c.lineTo(...F.at(d, -F.thick / 2)));
    c.fillStyle = heatColor(lv[i] / 60, skin); c.fill();
  }
  c.save(); if (skin.solid) c.strokeStyle = skin.paper; else c.globalCompositeOperation = 'destination-out'; c.lineCap = 'butt'; c.lineWidth = Math.max(2, F.thick * 0.22); c.beginPath(); c.moveTo(...F.line[0]); c.lineTo(...F.line[1]); c.stroke(); c.restore();
}
let lane = null;
function drawLane() {
  const { A } = S, box = $('lane'), w = box.clientWidth, h = box.clientHeight, k = devicePixelRatio || 1; if (!w) return;
  const side = w < 600 ? 28 : 48, F = lane = laneFrame(A, side, 72, w - 2 * side, h - 72 - side), cv = document.createElement('canvas'), c = cv.getContext('2d');
  cv.width = w * k; cv.height = h * k; c.scale(k, k); drawLanes(c, A, F, ON_LIGHT);
  const pin = (d, text) => { const [x, y] = F.at(d); return `<span class="pin" style="left:${x}px;top:${y}px">${text}</span>`; };
  box.innerHTML = `<svg viewBox="0 0 ${w} ${h}" aria-hidden="true"><path fill="none" stroke="#000" stroke-opacity=".28" stroke-width="${F.thick * 2.2}"/><circle r="9" stroke="#fff" stroke-width="3" visibility="hidden"/></svg><p style="left:${F.mid[0]}px;top:${F.mid[1]}px"><b>${lapText(A)}</b>${tx('從外圈往內跑', 'from the outside in')}</p>${pin(0, tx('起', 'Start'))}${pin(A.total, tx('終', 'Finish'))}`;
  box.prepend(cv);
}
function laneSpot(k) {
  const c = $('lane').querySelector('circle'); if (!c) return;
  c.setAttribute('visibility', k === null ? 'hidden' : 'visible'); if (k === null) return;
  const [x, y] = lane.at(S.A.x[k]); c.setAttribute('cx', x); c.setAttribute('cy', y);
}
function laneSpan(a, b) { $('lane').querySelector('path')?.setAttribute('d', a === null ? '' : S.A.x.filter(d => d >= a && d <= b).map((d, i) => `${i ? 'L' : 'M'}${lane.at(d).map(v => v.toFixed(1)).join(' ')}`).join('')); }

/* ---------- 圖表、地圖、表格共用的游標 ---------- */
function point(k) {
  const { A } = S; k = clamp(k, 0, A.x.length - 1); S.at = k;
  if (A.indoor) laneSpot(k);
  else if (map) {
    if (!cursor) cursor = L.circleMarker(A.pos[k], { radius: 9, color: '#fff', weight: 3, fillColor: '#000', fillOpacity: 1, interactive: false }).addTo(map);
    cursor.setLatLng(A.pos[k]).bringToFront();
  }
  moveCross(k);
  const parts = [[(A.x[k] / 1000).toFixed(2), tx('公里', 'km')]];
  if (A.timed) parts.push([speedText(A.paceLine[k]), speedUnit()]);
  if (A.indoor && !byKph()) parts.push([fmtKph(A.paceLine[k]), 'km/h']);
  if (A.E) parts.push([Math.round(A.E[k]), tx('公尺高', 'm elevation')]);
  if (ok(A.hrLine?.[k])) parts.push([Math.round(A.hrLine[k]), tx('心率', 'bpm')]);
  if (ok(A.cadLine?.[k])) parts.push([Math.round(A.cadLine[k]), tx(cadence(), isRide() ? 'rpm' : 'steps/min')]);
  $('readout').innerHTML = parts.map(([v, u]) => `<span><b>${v}</b> ${u}</span>`).join('');
}
function unpoint() { cursor?.remove(); cursor = null; S.at = null; if (S.A.indoor) laneSpot(null); moveCross(null); readoutHint(); }
function readoutHint() { $('readout').textContent = tx(named('在圖上移動，軌跡圖會標出同一個位置。'), `Move over the chart to see the same spot on the ${S.A.indoor ? 'track' : 'map'}.`); }
function markSpan(a, b) {
  spanLine?.remove(); spanLine = null;
  if (S.A.indoor) return laneSpan(a, b);
  if (!map || a === null) return;
  const { A } = S; spanLine = L.polyline(A.pos.slice(Math.round(a / A.g), Math.round(b / A.g) + 1), { color: '#000', weight: 18, opacity: 0.28, interactive: false }).addTo(map);
}

/* ---------- 講評 ---------- */
const LEVEL = { good: ['好', 'Good'], mid: ['可再修', 'Improve'], bad: ['要改', 'Fix'], info: ['', ''] };
const say2 = list => list.join(tx('', ' '));               // 中文句子直接相連，英文中間要空格
function renderReview() {
  const { R, A } = S; if (!R) return;
  $('headline').textContent = phrase(R.headline);
  $('lead').textContent = glue(say2(R.lead));
  const run = S.sport === 'run';
  document.querySelectorAll('[name=purpose]').forEach(i => { i.checked = i.value === R.purpose; });
  $('purposeBox').hidden = !run; $('maxHr').value = S.maxHr || ''; $('maxHr').parentElement.hidden = !run || !A.hasHr;
  $('fix').value = S.fix ? S.fix / 1000 : ''; $('fix').parentElement.hidden = !A.indoor || isRide();
  $('intent').hidden = [...$('intent').children].every(el => el.hidden);
  const notes = [...(R.notes || []), ...A.notes];
  if (R.noReps) notes.unshift(tx('沒有找到重複三趟以上的快跑段落，先用「拚速度」的標準講評。', 'No set of three or more fast reps was found, so this is reviewed as a hard run.'));
  if (A.hasHr && !S.maxHr && run) notes.push(tx('填入最大心率，可以多看一項強度。', 'Enter your max heart rate to check intensity too.'));
  $('notes').textContent = say2(notes);
  $('checks').innerHTML = `<li class="key"><span>${tx('灰色是建議範圍，黑色是這次', 'Gray is the suggested range, black is this time')}</span></li>` + R.checks.map(c => `<li class="${c.level}"><b>${c.label}</b><p>${glue(c.value)}<span>${glue(c.note)}</span></p><div class="ruler" aria-hidden="true"><i style="left:${c.zone[0] * 100}%;width:${(c.zone[1] - c.zone[0]) * 100}%"></i><u style="left:${c.at * 100}%"></u></div><em>${tx(...LEVEL[c.level])}</em></li>`).join('');
}

/* ---------- 和上次比 ---------- */
const goalText = (v, unit) => (!ok(v) ? '–' : unit === 'pace' ? fmtPace(v) : unit === 'kph' ? `${fmtKph(v)} km/h` : unit === 'km' ? tx(`${fmtKm(v)} 公里`, `${fmtKm(v)} km`) : unit === 'm' ? tx(`${Math.round(v)} 公尺`, `${Math.round(v)} m`) : unit === 'time' ? fmtTime(v) : unit === '%' ? signed(v) : String(Math.round(v)));
/* 目標的說法。均速存的是每公里秒數，所以上下限和看到的數字相反 */
function aimText(g) {
  const top = 'max' in g, v = goalText(top ? g.max : g.min, g.unit), speed = g.unit === 'kph' || g.unit === 'pace';
  return tx(`目標${top !== (g.unit === 'kph') ? '不超過' : '至少'} ${v}`, `target ${v} or ${speed ? (top ? 'faster' : 'slower') : top ? 'less' : 'more'}`);
}
function renderCompare() {
  const p = S.prev, box = $('compare'); box.hidden = !p; if (!p) return;
  const a = p.numbers, b = S.R.numbers, rows = [], day = new Date(p.start).toLocaleDateString(locale(), { month: tx('long', 'short'), day: 'numeric' });
  const add = (name, k, show, diff) => { if (ok(a[k]) && ok(b[k])) rows.push(`<tr><td class="l">${name}</td><td>${show(a[k])}</td><td>${show(b[k])}</td><td>${diff(b[k], a[k])}</td></tr>`); };
  const r1 = v => Math.round(v * 10) / 10, FAST = [['快', 'faster'], ['慢', 'slower']], MORE = [['多', 'more'], ['少', 'less']], HIGH = [['高', 'higher'], ['低', 'lower']], flip = q => [q[1], q[0]];
  const tell = (d, [up, down], [zu, eu] = ['', '']) => { const n = Math.abs(d), w = d > 0 ? up : down; return d === 0 ? tx('一樣', 'Same') : tx(`${w[0]} ${n}${zu}`, `${n}${eu} ${w[1]}`); };
  const num = (words, unit) => (x, y) => tell(gap(x, y), words, unit), per = (x, y) => tell(r1(r1(x) - r1(y)), MORE, ['%', '%']), int = v => Math.round(v), share = v => goalText(v, '%'), sec = [' 秒', ' s'];
  add(tx('距離', 'Distance'), 'total', v => (v / 1000).toFixed(2), (x, y) => tell(Math.round((x - y) / 10) / 100, MORE, [' 公里', ' km']));
  if (byKph()) add(tx('移動均速', 'Moving speed'), 'pace', fmtKph, (x, y) => tell(r1(r1(3600 / x) - r1(3600 / y)), FAST, [' km/h', ' km/h']));
  else add(tx('平均配速', 'Average pace'), 'pace', fmtPace, num(flip(FAST), sec));
  add(tx('每趟配速', 'Rep pace'), 'repPace', fmtPace, num(flip(FAST), sec));
  add(tx('平均心率', 'Average HR'), 'hr', int, num(HIGH, [' 下', ' bpm']));
  add(tx('後半掉速', 'Second-half fade'), 'halfPct', share, per); add(tx('心率漂移', 'HR drift'), 'drift', share, per); add(tx('配速起伏', 'Pace variation'), 'cv', share, per);
  add(cadence(), 'cad', int, num(MORE)); add(tx('爬升速率', 'Climb rate'), 'vam', int, num(FAST, [' m/h', ' m/h'])); add(tx('停留比例', 'Share of stops'), 'stopPct', share, per);
  const done = tipsOf(p).filter(t => t.goal && ok(b[t.goal.k])).map(t => {
    const g = t.goal, v = b[g.k], hit = 'max' in g ? v <= g.max : v >= g.min, was = goalText(a[g.k], g.unit), now = goalText(v, g.unit);
    return `<li><b>${hit ? tx('做到了', 'Done') : tx('還沒', 'Not yet')}</b><p>${esc(t.title)}<span>${tx(`${g.name}：上次 ${was}，這次 ${now}，${aimText(g)}`, `${g.name}: ${was} last time, ${now} this time, ${aimText(g)}`)}</span></p></li>`;
  });
  $('compareBody').innerHTML = `<div class="scroll"><table><thead><tr><th class="l">${tx('項目', 'Item')}</th><th>${day}</th><th>${tx('這次', 'This time')}</th><th>${tx('差別', 'Change')}</th></tr></thead><tbody>${rows.join('')}</tbody></table></div>${done.length ? `<h3>${tx('上次說要改的', 'What you set out to change')}</h3><ul class="done">${done.join('')}</ul>` : ''}`;
}

/* ---------- 下次 ---------- */
function renderNext() {
  const { R, A, plan } = S; if (!R) return;
  $('nextTitle').textContent = tx(`下次這樣${{ run: '跑', ride: '騎', hike: '走' }[S.sport]}`, 'Next time');
  $('tips').innerHTML = R.tips.map(t => `<li><h3>${phrase(t.title)}</h3><p>${glue(t.why)}</p><p>${glue(t.how)}</p></li>`).join('');
  $('plan').hidden = !plan; if (!plan) return;
  $('target').textContent = fmtPace(plan.avg);
  const far = fmtKm(plan.to - plan.from, 2), time = Math.round(plan.avg) * (plan.to - plan.from) / 1000, save = Math.round(A.time(plan.from, plan.to)) - Math.round(time), by = fmtDur(Math.abs(save)), sec = gap(plan.now, plan.avg);
  // 跑步機要設時速；室外看總時間
  $('targetNote').textContent = glue(A.indoor ? tx(`平均時速 ${fmtKph(plan.avg)} 公里，${sec ? `比這次每公里${sec > 0 ? '快' : '慢'} ${Math.abs(sec)} 秒` : '和這次一樣'}。`, `An average of ${fmtKph(plan.avg)} km/h, ${sec ? `${Math.abs(sec)} s/km ${sec > 0 ? 'faster' : 'slower'} than` : 'the same as'} this time.`) : tx(`${far} 公里跑 ${fmtTime(time)}，${save === 0 ? '和這次一樣' : `比這次${save > 0 ? '快' : '慢'} ${by}`}。`, `${far} km in ${fmtTime(time)}, ${save === 0 ? 'the same as this time' : `${by} ${save > 0 ? 'faster' : 'slower'} than this time`}.`));
  $('phases').innerHTML = plan.parts.map(p => `<div style="flex-grow:${Math.max(1, (p.to - p.from) / A.total * 3).toFixed(2)}"><strong>${A.indoor ? `${fmtKph(p.pace)}<small>km/h</small>` : fmtPace(p.pace)}</strong><b>${p.label}</b><span>${fmtKm(p.from)}–${fmtKm(p.to)} ${tx('公里', 'km')}</span></div>`).join('');
}
function nudge(d) {
  S.target = clamp(Math.round(S.plan.avg) + d, 120, 900);
  compute(); renderNext(); drawCharts(); renderSplits();
  clearTimeout(nudge.t); nudge.t = setTimeout(remember, 600);
}

/* ---------- 圖表 ---------- */
let geo = null;
const nice = (span, want, steps) => steps.find(s => span / s <= want) || steps[steps.length - 1];
function drawCharts() {
  const box = $('charts'), W = box.clientWidth, { A, plan } = S; if (!W || $('pace').hidden) return;
  const small = W < 600, left = 46, right = small ? 4 : 10, n = A.x.length, skip = Math.max(1, Math.floor(n / (W * 0.9)));
  const X = d => left + (W - left - right) * d / A.total, idx = []; for (let i = 0; i < n; i += skip) idx.push(i); if (idx[idx.length - 1] !== n - 1) idx.push(n - 1);
  const km = nice(A.total / 1000, small ? 6 : 12, [0.5, 1, 2, 5, 10, 20, 50, 100]), out = []; let y = 0;
  const panels = []; $('chartKey').textContent = '';
  const path = (f, vals) => { let s = '', pen = false; for (const i of idx) { const v = vals[i]; if (!ok(v)) { pen = false; continue; } s += `${pen ? 'L' : 'M'}${X(A.x[i]).toFixed(1)} ${f(v).toFixed(1)}`; pen = true; } return s; };
  const frame = (title, h, ticks, f, label) => {
    out.push(`<text class="t" x="0" y="${y + 14}">${title}</text>`); y += 26;
    const top = y, Y = v => top + f(v) * h;
    for (const t of ticks) { const yy = Y(t).toFixed(1); out.push(`<path d="M${left} ${yy}H${W - right}" stroke="${LINE}"/><text x="${left - 8}" y="${+yy + 5}" text-anchor="end">${label(t)}</text>`); }
    y += h + 20; return { top, h, Y };
  };

  if (A.timed) {
    // 配速：上面是快。騎車用時速，其他用每公里幾分幾秒，但都以「秒／公里」的倒數線性排列
    const ride = byKph(), val = p => (ride ? 3600 / p : -p), vals = A.paceLine.map(val), avg = val(A.moving / A.total * 1000);
    // 上下範圍只看跑步的那段，不然走路暖身和皮帶剛啟動的速度會把曲線壓扁
    const main = plan ? vals.filter((_, i) => A.x[i] >= plan.from + (plan.from && 110) && A.x[i] <= plan.to - (plan.to < A.total && 110)) : [], seen = main.length > n * 0.3 ? main : vals;
    let lo = quantile(seen, 0.015), hi = quantile(seen, 0.985); lo = Math.min(lo, avg); hi = Math.max(hi, avg);
    const goal = plan ? plan.parts.map(p => ({ ...p, v: val(p.pace) })) : [];
    goal.forEach(p => { lo = Math.min(lo, p.v); hi = Math.max(hi, p.v); });
    const pad = Math.max((hi - lo) * 0.1, (Math.abs(avg) * 0.2 - (hi - lo)) / 2); lo -= pad; hi += pad;       // 很平均的一趟就該看起來很平
    const st = nice(hi - lo, small ? 4 : 5, ride ? [0.5, 1, 2, 5, 10, 20] : [5, 10, 15, 20, 30, 60, 120, 300, 600]), ticks = []; for (let t = Math.ceil(lo / st) * st; t <= hi; t += st) ticks.push(t);
    const h = small ? 180 : 240, p = frame(ride ? tx('速度（公里／小時）', 'Speed (km/h)') : tx('配速（每公里）', 'Pace (per km)'), h, ticks, v => 1 - (clamp(v, lo, hi) - lo) / (hi - lo), t => (ride ? t : fmtPace(-t)));
    const line = path(p.Y, vals), ya = p.Y(avg), area = `${line}L${X(A.total).toFixed(1)} ${ya}L${X(0)} ${ya}Z`;
    out.push(`<clipPath id="up"><rect x="0" y="${p.top - 2}" width="${W}" height="${ya - p.top + 2}"/></clipPath><clipPath id="dn"><rect x="0" y="${ya}" width="${W}" height="${p.top + h - ya + 2}"/></clipPath>`);
    for (const [c, id] of [[RED, 'up'], [BLUE, 'dn']]) out.push(`<g clip-path="url(#${id})"><path d="${area}" fill="${c}" fill-opacity=".14"/><path d="${line}" fill="none" stroke="${c}" stroke-width="2.4" stroke-linejoin="round"/></g>`);
    out.push(`<path d="M${left} ${ya}H${W - right}" stroke="${INK}" stroke-width="1.5"/>`);
    if (goal.length) out.push(`<path d="${goal.map((g, i) => `${i ? 'L' : 'M'}${X(g.from).toFixed(1)} ${p.Y(g.v).toFixed(1)}H${X(g.to).toFixed(1)}`).join('')}" fill="none" stroke="${INK}" stroke-width="1.5" stroke-dasharray="6 4"/>`);
    const halts = A.stops.filter(s => s.sec >= 15), mine = ride ? `${fmtKph(A.pace(0, A.total))} km/h` : fmtPace(A.pace(0, A.total));
    halts.slice(0, 40).forEach(s => out.push(`<path d="M${X(s.at).toFixed(1)} ${p.top + h}v-9" stroke="${INK}" stroke-width="3"/>`));
    $('chartKey').textContent = say2([tx(`實線是平均 ${mine}，紅色比平均快，藍色比平均慢。`, `The solid line is your average, ${mine}. Red is faster, blue is slower.`),
      goal.length ? tx('虛線是下次的目標。', 'The dashed line is the target for next time.') : '', halts.length ? tx('底部的粗短線是停留的地方。', 'Short thick marks at the bottom show where you stopped.') : ''].filter(Boolean));
    panels.push({ Y: p.Y, v: k => vals[k] });
  }
  const simple = (title, vals, h, minSpan, fill) => {
    const real = vals.filter(ok); if (real.length < 2) return;
    let lo = quantile(real, 0.005), hi = quantile(real, 0.995); const gap = Math.max(minSpan - (hi - lo), 0); lo -= gap / 2 + (hi - lo) * 0.08; hi += gap / 2 + (hi - lo) * 0.08;
    const st = nice(hi - lo, 3, [2, 5, 10, 20, 50, 100, 200, 500, 1000]), ticks = []; for (let t = Math.ceil(lo / st) * st; t <= hi; t += st) ticks.push(t);
    const p = frame(title, h, ticks, v => 1 - (clamp(v, lo, hi) - lo) / (hi - lo), t => whole(t || 0)), line = path(p.Y, vals);
    if (fill) out.push(`<path d="${line}L${X(A.total).toFixed(1)} ${p.top + h}L${left} ${p.top + h}Z" fill="#e4e4e4"/>`);
    out.push(`<path d="${line}" fill="none" stroke="${INK}" stroke-width="2" stroke-linejoin="round"/>`);
    panels.push({ Y: p.Y, v: k => vals[k] });
  };
  if (A.E) simple(tx('高度（公尺）', 'Elevation (m)'), A.E, small ? 70 : 84, 20, true);
  if (A.hrLine) simple(tx('心率（每分鐘）', 'Heart rate (bpm)'), A.hrLine, small ? 90 : 110, 30);
  if (A.cadLine) simple(tx(`${cadence()}（每分鐘）`, isRide() ? 'Cadence (rpm)' : 'Cadence (steps/min)'), A.cadLine, small ? 70 : 84, 24);
  const foot = y - 14, marks = []; for (let d = 0; d <= A.total + 1; d += km * 1000) marks.push(`<text x="${X(d).toFixed(1)}" y="${foot + 18}" text-anchor="${d ? 'middle' : 'start'}">${d ? fmtKm(d) : tx('0 公里', '0 km')}</text><path d="M${X(d).toFixed(1)} ${foot}v5" stroke="${INK}"/>`);
  out.push(`<path d="M${left} ${foot}H${W - right}" stroke="${INK}"/>`, ...marks);
  out.push(`<g id="cross" visibility="hidden"><path d="M0 24V${foot}" stroke="${INK}"/>${panels.map(() => '<circle r="5" fill="#000" stroke="#fff" stroke-width="2"/>').join('')}</g>`);
  const about = tx(`${byKph() ? '速度' : '配速'}、高度、心率沿著距離的變化，數值都列在下面的分段表`, `${byKph() ? 'Speed' : 'Pace'}, elevation and heart rate along the distance. The splits table below lists the numbers`);
  box.innerHTML = `<svg viewBox="0 0 ${W} ${foot + 26}" height="${foot + 26}" role="img" aria-label="${esc(about)}">${out.join('')}</svg>`;
  geo = { left, right, W, X, panels }; if (S.at == null) readoutHint(); else point(S.at);
}
function moveCross(k) {
  const g = document.getElementById('cross'); if (!g || !geo) return;
  g.setAttribute('visibility', k === null ? 'hidden' : 'visible'); if (k === null) return;
  const x = geo.X(S.A.x[k]); g.firstElementChild.setAttribute('transform', `translate(${x} 0)`);
  g.querySelectorAll('circle').forEach((c, i) => { const p = geo.panels[i], v = p.v(k); c.setAttribute('cx', x); c.setAttribute('cy', ok(v) ? p.Y(v) : -20); });
}

/* ---------- 分段表 ---------- */
function defaultLen() { const T = S.A.total; return isRide() ? (T > 15000 ? 5000 : 1000) : T > 60000 ? 5000 : T < 2500 ? 500 : 1000; }
function table() {
  const { A, plan } = S, len = S.len || defaultLen(), rows = splitsOf(A, len), avg = A.timed ? A.pace(0, A.total) : null;
  return { len, rows, avg, goal: plan ? rows.map(r => plan.at(r.a, r.b)) : null };
}
const splitName = (r, len) => (len >= 1000 || len % 1000 === 0 ? (r.full ? String(Math.round((r.a + len) / 1000)) : fmtKm(r.b, 2)) : fmtKm(r.full ? r.a + len : r.b, r.full ? 1 : 2));
function renderSplits() {
  const { A, R } = S, { len, rows, avg, goal } = table(), ride = byKph();
  const lens = [...new Set([A.total > 60000 ? null : 500, 1000, A.total > 8000 ? 5000 : null, A.total > 60000 ? 10000 : null, len])].filter(Boolean).sort((a, b) => a - b);
  $('splitTitle').textContent = len === 1000 ? tx('每公里', 'Splits per km') : tx(`每 ${distText(len)}`, `Splits every ${distText(len)}`);
  $('splitLen').innerHTML = `<legend class="hide">${tx('每段距離', 'Split distance')}</legend>` + lens.map(l => `<label><input type="radio" name="len" value="${l}"${l === len ? ' checked' : ''}><span>${distText(l)}</span></label>`).join('');
  const cols = [[tx('公里', 'km'), r => splitName(r, len)]];
  if (A.timed) {
    const dev = r => (ride ? 3600 / r.pace - 3600 / avg : avg - r.pace), max = Math.max(ride ? 1 : 12, ...rows.filter(r => r.full).map(r => Math.abs(dev(r))));
    cols.push([ride ? tx('均速', 'Speed') : tx('配速', 'Pace'), r => speedText(r.pace), speedText(avg)]);
    if (A.indoor && !ride) cols.push([tx('時速', 'km/h'), r => fmtKph(r.pace), fmtKph(avg)]);
    cols.push(['', r => { const v = clamp(dev(r) / max, -1, 1) * 50; return `<i><u style="${v >= 0 ? `left:50%;width:${v}%;background:${RED}` : `right:50%;width:${-v}%;background:${BLUE}`}"></u></i>`; }, '', 'bar']);
    if (goal) { const show = A.indoor ? p => (ok(p) ? fmtKph(p) : '–') : fmtPace; cols.push([A.indoor ? tx('下次時速', 'Next km/h') : tx('下次', 'Next'), (r, i) => show(goal[i]), show(S.plan.avg), 'goal']); }
    if (A.hilly) cols.push([tx('換算平路', 'Flat-adjusted'), r => fmtPace(r.effort), fmtPace(A.effort(0, A.total))]);
  }
  if (A.hasHr) cols.push([tx('心率', 'HR'), r => (r.hr ? Math.round(r.hr) : '–'), Math.round(A.hr())]);
  if (A.hasCad) cols.push([cadence(), r => (r.cad ? Math.round(r.cad) : '–'), Math.round(A.cad())]);
  if (A.pwr()) cols.push([tx('功率', 'Power'), r => (r.pwr ? Math.round(r.pwr) : '–'), Math.round(A.pwr())]);
  if (A.gain !== null) cols.push([tx('爬升', 'Climb'), r => Math.round(r.up), whole(A.gain)], [tx('下降', 'Descent'), r => Math.round(r.down), whole(A.loss)]);
  if (A.stops.length) cols.push([tx('停留', 'Stopped'), r => (r.stop ? fmtTime(r.stop) : ''), fmtTime(A.rest)]);
  const cls = c => (c[3] ? ` class="${c[3]}"` : '');
  $('splitTable').innerHTML = `<thead><tr>${cols.map(c => `<th${cls(c)}>${c[0] || `<span class="hide">${tx('和平均比', 'Against average')}</span>`}</th>`).join('')}</tr></thead><tbody>${rows.map((r, i) => `<tr data-i="${i}">${cols.map(c => `<td${cls(c)}>${c[1](r, i)}</td>`).join('')}</tr>`).join('')}</tbody><tfoot><tr>${cols.map((c, i) => `<td${cls(c)}>${i ? c[2] ?? '' : `<small>${tx('全程', 'Total')}</small>`}</td>`).join('')}</tr></tfoot>`;
  S.rows = rows;
  $('best').textContent = A.best.length ? tx(`這趟最快的 ${A.best.map(b => `${b.label} ${fmtTime(b.sec)}（從 ${fmtKm(b.from)} 公里起）`).join('、')}。`, `Fastest stretches: ${A.best.map(b => `${b.label} in ${fmtTime(b.sec)} (from ${fmtKm(b.from)} km)`).join(', ')}.`) : '';
  const reps = R?.reps, head = tx(['趟', '距離', '時間', '配速', '心率', '恢復'], ['Rep', 'Distance', 'Time', 'Pace', 'HR', 'Rest']);
  $('repsBox').innerHTML = reps ? `<h2>${tx('每一趟', 'Each rep')}</h2><div class="scroll"><table><thead><tr>${head.map(h => `<th>${h}</th>`).join('')}</tr></thead><tbody>${reps.map(r => `<tr><td>${r.i}</td><td>${Math.round(r.dist / 5) * 5} m</td><td>${fmtTime(r.sec)}</td><td>${fmtPace(r.pace)}</td><td>${r.hr ? Math.round(r.hr) : '–'}</td><td>${r.restSec ? fmtTime(r.restSec) : ''}</td></tr>`).join('')}</tbody></table></div>` : '';
}

/* ---------- 紀錄 ---------- */
function renderHistory() {
  $('history').hidden = !S.runs.length;
  const day = r => new Date(r.start).toLocaleDateString(locale(), { year: 'numeric', month: tx('numeric', 'short'), day: 'numeric' });
  $('historyTable').innerHTML = `<thead><tr><th class="l">${tx('活動', 'Activity')}</th><th>${tx('公里', 'km')}</th><th>${tx('速度', 'Speed')}</th><th class="wide">${tx('心率', 'HR')}</th><th><span class="hide">${tx('動作', 'Actions')}</span></th></tr></thead><tbody>${S.runs.map(r => `<tr${r.id === S.id ? ' class="now"' : ''}><td class="l"><b>${esc(r.name || plainName(r.sport, r.indoor))}</b><span>${day(r)}</span></td><td>${(r.total / 1000).toFixed(2)}</td><td>${r.sport === 'run' ? fmtPace(r.numbers.pace) : `${fmtKph(r.numbers.pace)} km/h`}</td><td class="wide">${r.numbers.hr ? Math.round(r.numbers.hr) : '–'}</td><td><button type="button" data-open="${esc(r.id)}">${tx('打開', 'Open')}</button><button type="button" data-del="${esc(r.id)}">${tx('刪除', 'Delete')}</button></td></tr>`).join('')}</tbody>`;
}
function openRun(id) {
  const r = S.runs.find(v => v.id === id), src = sourceOf(r); if (!src) return;
  try { show(readActivity(src, r.name), r.sport, { src, id, purpose: r.purpose, target: r.target, fix: r.fix }); render(); } catch (e) { say(e.message); }
}

/* ---------- 下載的圖 ---------- */
/* 樣式：both 軌跡＋數據、track 純軌跡、data 純數據。
   背景：white 白底、black 黑底、light 透明給淺色的圖、dark 透明給深色的圖 */
const STYLES = ['both', 'track', 'data'];
const SKINS = { white: { ...ON_LIGHT, solid: true }, black: { ...ON_DARK, solid: true }, light: { ...ON_LIGHT, sub: ON_LIGHT.ink }, dark: { ...ON_DARK, sub: ON_DARK.ink } };
const shot = { style: 'both', skin: 'white', blob: null, url: null, job: 0, ready: null };

/* 軌跡在地面上的範圍和投影 */
function routeFrame(A) {
  let la0 = 90, la1 = -90, lo0 = 180, lo1 = -180;
  for (const p of A.points) { la0 = Math.min(la0, p.lat); la1 = Math.max(la1, p.lat); lo0 = Math.min(lo0, p.lon); lo1 = Math.max(lo1, p.lon); }
  const q = Math.cos(rad((la0 + la1) / 2));
  return { w: Math.max((lo1 - lo0) * q, 1e-9), h: Math.max(la1 - la0, 1e-9), at: p => [(p.lon - lo0) * q, la1 - p.lat] };
}
/* 照每一點的快慢（lv，−steps 到 steps）把 pts 連成線。顏色在點和點之間漸變，放大看也沒有接縫。cut(i)：第 i 點和前一點不相連 */
function paintLine(c, pts, lv, steps, thick, skin, cut) {
  const color = i => heatColor(lv[i] / steps, skin);
  c.lineJoin = c.lineCap = 'round'; c.lineWidth = thick;
  for (let i = 0, j; i < pts.length - 1; i = j) {
    j = i + 1; if (cut(j)) continue;
    c.beginPath(); c.moveTo(...pts[i]); c.lineTo(...pts[j]);
    if (lv[i] === lv[j]) { while (j + 1 < pts.length && !cut(j + 1) && lv[j + 1] === lv[i]) c.lineTo(...pts[++j]); c.strokeStyle = color(i); }
    else { const g = c.createLinearGradient(...pts[i], ...pts[j]); g.addColorStop(0, color(i)); g.addColorStop(1, color(j)); c.strokeStyle = g; }
    c.stroke();
  }
}
/* 起點是空心圓，終點是實心圓 */
function paintEnds(c, a, b, size, skin) {
  for (const [p, inside, ring] of [[a, skin.paper, skin.ink], [b, skin.ink, skin.paper]]) { c.beginPath(); c.arc(...p, size * 1.25, 0, 7); c.fillStyle = inside; c.fill(); c.lineWidth = size * 0.6; c.strokeStyle = ring; c.stroke(); }
}
function drawRoute(c, A, x, y, w, h, thick, skin = ON_LIGHT) {
  if (A.indoor) { const F = laneFrame(A, x, y, w, h); drawLanes(c, A, F, skin); paintEnds(c, F.at(0), F.at(A.total), F.thick * 0.66, skin); return; }
  const F = routeFrame(A), k = Math.min(w / F.w, h / F.h), ox = x + (w - F.w * k) / 2, oy = y + (h - F.h * k) / 2, P = A.points;
  const pts = P.map(p => { const [u, v] = F.at(p); return [ox + u * k, oy + v * k]; });
  paintLine(c, pts, levels(A, 40), 40, thick, skin, i => P[i].brk); paintEnds(c, pts[0], pts[pts.length - 1], thick, skin);
}
function picture(style, skin) {
  const { A } = S, cv = document.createElement('canvas'), c = cv.getContext('2d'), css = getComputedStyle(document.documentElement);
  const text = css.getPropertyValue('--text'), head = css.getPropertyValue('--head'), W = 1080, m = 72, trim = skin.solid ? 0 : 48;       // 透明底少留一點邊
  const size = (w, h) => { cv.width = Math.round(w); cv.height = Math.round(h); if (skin.solid) { c.fillStyle = skin.paper; c.fillRect(0, 0, cv.width, cv.height); } };
  const put = (s, x, y, font, color = skin.ink) => { c.font = font; c.fillStyle = color; c.fillText(s, x, y); return c.measureText(s).width; };
  if (style === 'track') {                            // 依軌跡的形狀裁切，長邊 1600
    const F = A.indoor ? { w: 1.75, h: 1 } : routeFrame(A), thick = 20, pad = skin.solid ? 110 : 36, k = (1600 - 2 * pad) / Math.max(F.w, F.h), w = F.w * k, h = F.h * k;
    size(w + 2 * pad, h + 2 * pad); drawRoute(c, A, pad, pad, w, h, thick, skin);
    return cv;
  }
  const both = style === 'both', top = both ? 913 : m;                      // top：大數字的上緣
  size(W - 2 * trim, top + 363 + m + 2 - 2 * trim); c.translate(-trim, -trim);
  if (both) {
    const font = `700 42px ${text}`; let name = A.name; c.font = font; while (c.measureText(name).width > W - 2 * m && name.length > 4) name = name.slice(0, -2) + '…';
    put(name, m, m + 38, font);
    if (A.start) put(new Date(A.start).toLocaleDateString(locale(), { year: 'numeric', month: 'long', day: 'numeric' }), m, m + 86, `26px ${text}`, skin.sub);
    drawRoute(c, A, m + 10, 220, W - 2 * m - 20, 610, 13, skin);
    if (A.indoor) { c.textAlign = 'center'; put(lapText(A), W / 2, 535, `700 30px ${text}`, skin.sub); c.textAlign = 'left'; }
  }
  const w = put(bigDist(), m - 6, top + 183, 'italic 800 262px Num');
  put(tx('公里', 'km'), m + w + 14, top + 183, tx(`900 46px ${head}`, 'italic 800 76px Num'));
  const f = figures().slice(0, 4), cw = (W - 2 * m + 24) / f.length;
  f.forEach(([k, v, u], i) => {
    const x = m + i * cw; c.fillStyle = i === 1 ? `rgb(${skin.red})` : skin.ink; c.fillRect(x, top + 237, cw - 24, 6);
    const vw = put(v, x - 2, top + 315, 'italic 800 72px Num'); if (u) put(u, x + vw + 6, top + 315, '600 28px Num');
    put(k, x, top + 355, `26px ${text}`, skin.sub);
  });
  return cv;
}
async function drawShot() {
  const job = ++shot.job; $('stage').dataset.skin = shot.skin;
  try { await Promise.all([document.fonts.load('italic 800 80px Num', '0123456789:.km'), document.fonts.load('600 30px Num', '/kmbph'), document.fonts.load('900 40px Head', '公里')]); } catch { /* 字型沒載到就用系統字 */ }
  if (job !== shot.job) return;
  const cv = picture(shot.style, SKINS[shot.skin]), blob = await new Promise(done => cv.toBlob(done, 'image/png'));
  if (job !== shot.job) return;                          // 連點很快的時候，只留最後選的那張
  if (shot.url) URL.revokeObjectURL(shot.url);
  shot.blob = blob; shot.url = URL.createObjectURL(blob); $('shot').src = shot.url;
  $('shot').alt = tx(`${S.A.name}，${bigDist()} 公里`, `${S.A.name}, ${bigDist()} km`);
  $('shotSize').textContent = `${cv.width} × ${cv.height} px`;
}
function openSheet() {
  const [style, skin] = (pref.get('shot') || '').split(' ');
  if (STYLES.includes(style)) shot.style = style;
  if (SKINS[skin]) shot.skin = skin;
  document.querySelectorAll('[name=shotStyle]').forEach(i => { i.checked = i.value === shot.style; });
  document.querySelectorAll('[name=shotSkin]').forEach(i => { i.checked = i.value === shot.skin; });
  $('sheet').showModal(); shot.ready = drawShot();
}

/* ---------- 匯出 ---------- */
async function saveFile(filename, blob) {
  // 在 Claude 的預覽頁裡要透過它的下載功能；放在自己的網站上就是一般下載
  if (window.claude?.use) { const d = await claude.use('downloads'); if (d) { try { await d.save({ filename, data: blob }); } catch { /* 使用者取消 */ } return; } }
  const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: filename });
  document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}
const stamp = () => (S.A.start ? new Date(S.A.start).toLocaleDateString('sv') : 'route');
const shotName = () => `${stamp()}-${tx({ both: named('軌跡圖'), track: named('純軌跡'), data: '純數據' }, { both: 'track-and-stats', track: 'track', data: 'stats' })[shot.style]}${SKINS[shot.skin].solid ? '' : tx('-透明', '-transparent')}.png`;

function csv() {
  const { A } = S, { rows, goal } = table(), r1 = v => (ok(v) ? Math.round(v * 10) / 10 : ''), q = v => `"${String(v).replace(/"/g, '""')}"`;
  const head = tx(['起點(公里)', '終點(公里)', '移動時間', '配速(分:秒/公里)', '時速(公里)', '下次目標配速', '下次目標時速(公里)', '換算平路配速', '心率', cadence(), '功率', '爬升(公尺)', '下降(公尺)', '停留(秒)'],
    ['Start (km)', 'End (km)', 'Moving time', 'Pace (min:s/km)', 'Speed (km/h)', 'Next target pace', 'Next target speed (km/h)', 'Flat-adjusted pace', 'Heart rate', 'Cadence', 'Power (W)', 'Climb (m)', 'Descent (m)', 'Stopped (s)']);
  const body = rows.map((r, i) => [(r.a / 1000).toFixed(3), (r.b / 1000).toFixed(3), A.timed ? fmtTime(r.sec) : '', A.timed ? fmtPace(r.pace) : '', A.timed ? fmtKph(r.pace) : '', goal ? fmtPace(goal[i]) : '', goal && A.indoor && ok(goal[i]) ? fmtKph(goal[i]) : '', A.hilly ? fmtPace(r.effort) : '', r1(r.hr), r1(r.cad), r1(r.pwr), r1(r.up), r1(r.down), Math.round(r.stop)]);
  const keep = head.map((_, c) => c < 2 || body.some(b => b[c] !== '' && b[c] !== 0));      // 整欄都空的就不輸出
  return new Blob(['\ufeff' + [head, ...body].map(b => b.filter((_, c) => keep[c]).map(q).join(',')).join('\r\n')], { type: 'text/csv' });
}
function plainText() {
  const { A, R, plan } = S, { rows, goal } = table(), t = [], sep = tx('　', ', '), hr = A.hr(), len = S.len || defaultLen();
  t.push(A.name, [$('when').textContent, distText(A.total).replace(fmtKm(A.total), fmtKm(A.total, 2)), fmtTime(A.moving), `${speedText(A.pace(0, A.total))} ${speedUnit()}`, A.indoor && !byKph() ? `${fmtKph(A.pace(0, A.total))} km/h` : '', A.gain !== null ? tx(`爬升 ${Math.round(A.gain)} m`, `${Math.round(A.gain)} m climb`) : '', hr ? tx(`平均心率 ${Math.round(hr)}`, `average HR ${Math.round(hr)}`) : ''].filter(Boolean).join(sep), '');
  t.push(R.headline, say2(R.lead), '', ...R.checks.map(c => tx(`${c.label}：${c.value}（${c.note}）`, `${c.label}: ${c.value} (${c.note})`)), '', tx('下次', 'Next time'));
  R.tips.forEach(p => t.push(tx(`・${p.title}。${p.why}${p.how}`, `- ${p.title}. ${p.why} ${p.how}`)));
  const aim = p => (A.indoor ? `${fmtKph(p)} km/h` : fmtPace(p));
  if (plan) t.push(tx(`目標平均 ${aim(plan.avg)}：${plan.parts.map(p => `${p.label} ${aim(p.pace)}`).join('、')}`, `Target average ${aim(plan.avg)}: ${plan.parts.map(p => `${p.label.toLowerCase()} ${aim(p.pace)}`).join(', ')}`));
  t.push('', tx('分段', 'Splits'), ...rows.map((r, i) => [splitName(r, len), speedText(r.pace) + (goal ? tx(`（目標 ${aim(goal[i])}）`, ` (target ${aim(goal[i])})`) : ''), r.hr ? tx(`心率 ${Math.round(r.hr)}`, `HR ${Math.round(r.hr)}`) : ''].filter(Boolean).join(sep)));
  return t.join('\n');
}
/* 按鈕暫時換成一句話，再換回原本的字 */
function flash(btn, msg) { btn.textContent = msg; clearTimeout(btn._t); btn._t = setTimeout(() => fill(fixed.find(f => f.el === btn && !f.attr)), 1800); }

/* ---------- 事件 ---------- */
$('lang').addEventListener('click', () => setLang(tx('en', 'zh')));
addEventListener('hashchange', () => { const l = fromUrl(); if (l && l !== LANG) setLang(l); });
const file = $('file');
if (matchMedia('(pointer: coarse)').matches) file.removeAttribute('accept');     // 手機系統常不認得 .gpx，會把檔案變成不能選
file.addEventListener('change', async () => { const list = [...file.files]; file.value = ''; if (list.length) await importFiles(list); });
let depth = 0; const hasFile = e => [...(e.dataTransfer?.types || [])].includes('Files');
addEventListener('dragenter', e => { if (hasFile(e)) { e.preventDefault(); depth++; $('drop').hidden = false; } });
addEventListener('dragover', e => { if (hasFile(e)) e.preventDefault(); });
addEventListener('dragleave', e => { if (hasFile(e) && --depth <= 0) { depth = 0; $('drop').hidden = true; } });
addEventListener('drop', e => { if (!hasFile(e)) return; e.preventDefault(); depth = 0; $('drop').hidden = true; importFiles([...e.dataTransfer.files]); });

const redo = async () => { compute(); await remember(); render(); };
$('intent').addEventListener('submit', e => e.preventDefault());
$('sport').addEventListener('change', e => { S.sport = e.target.value; S.purpose = 'auto'; S.target = S.len = null; redo(); });
$('purposeBox').addEventListener('change', e => { S.purpose = e.target.value; S.target = null; redo(); });
$('maxHr').addEventListener('change', e => { const v = +e.target.value; S.maxHr = v >= 120 && v <= 230 ? v : null; pref.set('maxHr', S.maxHr); S.target = null; redo(); });
$('fix').addEventListener('change', e => {
  const v = Math.round(e.target.value * 1000), r = v / S.raw.total;
  if (v && !(r > 0.5 && r < 2)) { e.target.value = S.fix ? S.fix / 1000 : ''; const km = (S.raw.total / 1000).toFixed(2); $('notes').textContent = tx(`這個數字和手錶記的 ${km} 公里差太多，沒有套用。`, `That’s too far from the ${km} km the watch recorded, so it wasn’t applied.`); return; }
  S.fix = v || null; S.target = null; redo();
});
$('base').addEventListener('change', e => { pref.set('base', e.target.value); setBase(e.target.value); });
$('slower').addEventListener('click', () => nudge(1)); $('faster').addEventListener('click', () => nudge(-1));
$('splitLen').addEventListener('change', e => { S.len = +e.target.value; renderSplits(); });
const charts = $('charts'), pick = e => { if (!geo) return; const r = charts.getBoundingClientRect(); point(Math.round((e.clientX - r.left - geo.left) / (geo.W - geo.left - geo.right) * (S.A.x.length - 1))); };
charts.addEventListener('pointermove', pick); charts.addEventListener('pointerdown', pick);
charts.addEventListener('pointerleave', unpoint);
charts.addEventListener('keydown', e => { const n = S.A.x.length - 1, s = Math.max(1, Math.round(n / 100)), k = S.at ?? 0, to = { ArrowLeft: k - s, ArrowRight: k + s, Home: 0, End: n }[e.key]; if (to !== undefined) { e.preventDefault(); point(to); } });
charts.addEventListener('blur', unpoint);
const hot = e => { const tr = e.target.closest('tbody tr'), r = tr && S.rows[tr.dataset.i]; markSpan(r ? r.a : null, r?.b); };
$('splitTable').addEventListener('pointerover', hot); $('splitTable').addEventListener('pointerleave', () => markSpan(null));
$('historyTable').addEventListener('click', async e => {
  const { open, del } = e.target.dataset;
  if (open) { openRun(open); scrollTo({ top: 0 }); }
  if (del) { await store.del(del); S.runs = S.runs.filter(r => r.id !== del); S.prev = findPrev(); renderCompare(); renderHistory(); }
});
$('clearAll').addEventListener('click', async e => {                 // 按兩次才刪
  if (!e.target.dataset.sure) { e.target.dataset.sure = 1; flash(e.target, tx('再按一次確定刪除', 'Press again to delete')); setTimeout(() => delete e.target.dataset.sure, 1800); return; }
  await store.clear(); S.runs = []; S.prev = null; renderCompare(); renderHistory();
});
$('savePng').addEventListener('click', openSheet);
const sheet = $('sheet');
sheet.addEventListener('change', e => { if (e.target.name === 'shotStyle') shot.style = e.target.value; else shot.skin = e.target.value; pref.set('shot', `${shot.style} ${shot.skin}`); shot.ready = drawShot(); });
sheet.addEventListener('click', e => { if (e.target === sheet) sheet.close(); });        // 點面板外面就關掉
$('shotClose').addEventListener('click', () => sheet.close());
$('shotSave').addEventListener('click', async () => { await shot.ready; saveFile(shotName(), shot.blob); });
$('saveCsv').addEventListener('click', () => saveFile(`${stamp()}-${tx('配速', 'splits')}.csv`, csv()));
$('copyText').addEventListener('click', async e => {
  const text = plainText(), yes = tx('已複製', 'Copied');
  try { await navigator.clipboard.writeText(text); flash(e.target, yes); }
  catch { const t = document.createElement('textarea'); t.value = text; document.body.append(t); t.select(); const done = document.execCommand('copy'); t.remove(); flash(e.target, done ? yes : tx('瀏覽器不允許複製', 'Copying was blocked')); }
});
$('lane').addEventListener('pointermove', e => {                  // 滑過跑道，圖表跟著標出位置
  const { A } = S, r = $('lane').getBoundingClientRect(); let best = 24, k = -1;
  A.x.forEach((d, i) => { const [x, y] = lane.at(d), q = Math.hypot(x - e.clientX + r.left, y - e.clientY + r.top); if (q < best) { best = q; k = i; } });
  if (k >= 0) point(k);
});
$('lane').addEventListener('pointerleave', unpoint);
new ResizeObserver(() => { if (!$('lane').hidden) drawLane(); }).observe($('lane'));
let lastW = 0; new ResizeObserver(() => { const w = charts.clientWidth; if (w !== lastW && S.A) { lastW = w; drawCharts(); } }).observe(charts);

/* ---------- 開始 ---------- */
(async () => {
  LANG = firstLang();
  S.maxHr = +pref.get('maxHr') || null;
  initMap(); applyLang();
  await Promise.race([store.open(), new Promise(r => setTimeout(r, 1500))]);
  await refreshHistory();
  if (S.runs.length) openRun(S.runs[0].id);
  if (!S.A) { show(null, 'run', { sample: true }); render(); }
})();
}
