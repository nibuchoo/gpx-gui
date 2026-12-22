/* ================================================================
   5. 畫面
   ================================================================ */
{
const $ = id => document.getElementById(id);
const glue = s => String(s).replace(/ /g, '\u00a0');                  // 數字和單位不要被拆到兩行
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const RED = '#db0029', BLUE = '#0057d9', INK = '#000000', SUB = '#5c5c5c', LINE = '#d8d8d8';
const isRide = () => S.sport === 'ride', byKph = () => S.sport !== 'run';      // 跑步看配速，騎車和健走看時速
const speedText = p => (byKph() ? fmtKph(p) : fmtPace(p));
const speedUnit = () => (byKph() ? 'km/h' : '/km');

const S = { raw: null, text: null, A: null, R: null, plan: null, sport: 'run', purpose: 'auto', maxHr: null, len: null, target: null, sample: true, id: null, prev: null, runs: [] };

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

/* ---------- 讀檔 ---------- */
function say(msg) { $('alert').textContent = msg || ''; $('alert').hidden = !msg; if (msg) $('alert').scrollIntoView({ block: 'nearest' }); }

async function readFile(file) {
  const ext = file.name.toLowerCase().match(/\.(\w+)(\.gz)?$/)?.[1];
  if (ext === 'fit') throw new GpxError(`「${file.name}」是 FIT 檔。請在匯出時改選 GPX 格式。`);
  if (ext === 'zip') throw new GpxError(`「${file.name}」是壓縮檔。請先解開，再選裡面的 .gpx。`);
  if (/\.gz$/i.test(file.name)) return new Response(file.stream().pipeThrough(new DecompressionStream('gzip'))).text();
  return file.text();
}
async function importFiles(files) {
  const good = [], bad = [];
  for (const file of files) {
    try {
      const text = await readFile(file), raw = parseGPX(text, file.name), sport = guessSport(raw);
      buildActivity(raw, sport);                         // 先確定算得出來
      good.push({ text, raw, sport });
    } catch (e) {
      if (!(e instanceof GpxError)) console.error(e);
      bad.push(e instanceof GpxError ? e.message : `「${file.name}」讀不出來。請確認它是 GPX 檔。`);
    }
  }
  say(bad.join(' '));
  if (!good.length) return;
  good.sort((a, b) => (a.raw.points[0].t || 0) - (b.raw.points[0].t || 0));
  for (const g of good) { show(g.raw, g.sport, { text: g.text }); await remember(); }
  await refreshHistory(); render();
  scrollTo({ top: 0 });
}
const idOf = A => `${A.start || 'x'}-${Math.round(A.total)}-${A.points[0].lat.toFixed(4)}`;

function show(raw, sport, { text = null, sample = false, purpose = 'auto' } = {}) {
  Object.assign(S, { raw, sport, text, sample, purpose, target: null, len: null });
  compute();
  S.id = sample ? null : idOf(S.A);
}
function compute() {
  S.A = buildActivity(S.raw, S.sport);
  S.R = review(S.A, { purpose: S.purpose, maxHr: S.maxHr, target: S.target });
  S.plan = S.R?.plan || null;
  S.prev = findPrev();
}
async function remember() {
  if (S.sample || !S.A.timed) return;
  const { A, R } = S, old = S.runs.find(r => r.id === S.id);
  const rec = { id: S.id, name: A.name, sport: S.sport, purpose: S.purpose, kind: R.purpose, start: A.start, total: A.total, moving: A.moving, elapsed: A.elapsed, numbers: JSON.parse(JSON.stringify(R.numbers)), headline: R.headline, tips: R.tips.map(t => ({ title: t.title, goal: t.goal || null })), text: S.text || old?.text };
  S.runs = [...S.runs.filter(r => r.id !== rec.id), rec].sort((a, b) => b.start - a.start);
  await store.put(rec);
}
/* 上一次同類、距離差不多的活動 */
function findPrev() {
  if (S.sample || !S.A.timed) return null;
  return S.runs.find(r => r.start < S.A.start && r.sport === S.sport && Math.abs(r.total / S.A.total - 1) < 0.3 && (r.kind === 'interval') === (S.R.purpose === 'interval')) || null;
}
async function refreshHistory() { const all = await store.all(); if (all) S.runs = all.sort((a, b) => b.start - a.start); S.prev = findPrev(); }

/* ---------- 整頁 ---------- */
function render() {
  const { A, R } = S;
  const note = S.sample ? '這是範例。匯入你的 GPX，下面就會換成你的資料。檔案只在這台裝置上分析，不會上傳。'
    : !A.timed ? '這份 GPX 沒有時間，只看得到路線和高度。要看配速，請匯出「活動」，不要匯出「路線」。' : '';
  $('note').textContent = note; $('note').hidden = !note;
  renderFacts(); drawMap(); renderReview(); renderCompare(); renderNext(); drawCharts(); renderSplits(); renderHistory();
  for (const id of ['review', 'next']) $(id).hidden = !R;
  $('copyText').hidden = !R;
  $('chartTitle').textContent = !A.timed ? '高度變化' : byKph() ? '速度變化' : '配速變化';
  $('pace').hidden = !A.timed && !A.E;
  document.title = S.sample ? 'GPX 運動講評' : `${A.name}｜GPX 運動講評`;
}

function renderFacts() {
  const { A } = S, hr = A.hr(), cad = A.cad(), pwr = A.pwr();
  $('name').textContent = A.name;
  $('when').textContent = A.start ? new Date(A.start).toLocaleString('zh-TW', { year: 'numeric', month: 'long', day: 'numeric', weekday: 'short', hour: '2-digit', minute: '2-digit', hour12: false }) : '沒有時間資料';
  $('sport').value = S.sport;
  $('dist').textContent = (A.total / 1000).toFixed(A.total >= 99950 ? 1 : 2);
  const f = [];
  if (A.timed) f.push(['移動時間', fmtTime(A.moving)], byKph() ? ['移動均速', fmtKph(A.pace(0, A.total)), 'km/h'] : ['平均配速', fmtPace(A.pace(0, A.total)), '/km']);
  if (A.gain !== null) f.push(['爬升', Math.round(A.gain).toLocaleString(), 'm']);
  if (hr) f.push(['平均心率', Math.round(hr), 'bpm']);
  if (cad) f.push([isRide() ? '踏頻' : '步頻', Math.round(cad), isRide() ? 'rpm' : 'spm']);
  if (pwr) f.push(['平均功率', Math.round(pwr), 'W']);
  if (A.timed) f.push(['總時間', fmtTime(A.elapsed)]);
  if (A.loss !== null && f.length < 6) f.push(['下降', Math.round(A.loss).toLocaleString(), 'm']);
  if (A.E && f.length < 6) f.push(['最高點', Math.round(Math.max(...A.E)).toLocaleString(), 'm']);
  $('figures').innerHTML = f.slice(0, 6).map(([k, v, u]) => `<div><dt>${k}</dt><dd>${v}${u ? `<small>${u}</small>` : ''}</dd></div>`).join('');
}

/* ---------- 軌跡圖 ---------- */
const BASES = {
  osm: ['街道圖', 'https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, referrerPolicy: 'strict-origin-when-cross-origin', attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>' }],
  emap: ['臺灣電子地圖', 'https://wmts.nlsc.gov.tw/wmts/EMAP5/default/GoogleMapsCompatible/{z}/{y}/{x}', { maxZoom: 19, attribution: '<a href="https://maps.nlsc.gov.tw/">內政部國土測繪中心</a>' }, true],
  photo: ['臺灣空照圖', 'https://wmts.nlsc.gov.tw/wmts/PHOTO2/default/GoogleMapsCompatible/{z}/{y}/{x}', { maxZoom: 19, attribution: '<a href="https://maps.nlsc.gov.tw/">內政部國土測繪中心</a>' }, true],
  none: ['只看軌跡'],
};
let map, tiles, layers = [], cursor, spanLine, routeBox;

/* 每個點比平均快多少，換成 −1（慢）到 1（快） */
function heat(A) {
  if (!A.timed) return A.x.map(() => 0);
  const avg = A.moving / A.total * 1000, d = A.paceLine.map(p => (avg - p) / avg);
  const scale = clamp(quantile(d.map(Math.abs), 0.92), 0.04, 0.7);
  return d.map(v => clamp(v / scale, -1, 1));
}
function heatColor(v) {
  const k = Math.min(1, Math.abs(v) * 1.15), t = k * k * (3 - 2 * k), c = v > 0 ? [219, 0, 41] : [0, 87, 217];
  return `rgb(${c.map(x => Math.round(x * t)).join(',')})`;
}
const HEAT_STEPS = 10;
/* 把軌跡切成同色的線段：[{color, pts}] */
function routePieces(A) {
  const h = heat(A), out = []; let piece = null;
  A.points.forEach((p, i) => {
    const lv = Math.round(h[Math.min(A.x.length - 1, Math.round(A.D[i] / A.g))] * HEAT_STEPS);
    if (p.brk || !piece) { piece = { lv, pts: [p] }; out.push(piece); }
    else if (lv !== piece.lv) { piece.pts.push(p); piece = { lv, pts: [p] }; out.push(piece); }
    else piece.pts.push(p);
  });
  return out.filter(s => s.pts.length > 1).map(s => ({ color: heatColor(s.lv / HEAT_STEPS), pts: s.pts }));
}
const inTaiwan = p => p.lat > 21.8 && p.lat < 26.5 && p.lon > 118 && p.lon < 122.3;

function initMap() {
  if (!window.L) return;
  const touch = matchMedia('(pointer: coarse)').matches;
  map = L.map('map', { zoomControl: false, scrollWheelZoom: false, dragging: !touch, zoomSnap: 0.25, zoomDelta: 0.75, preferCanvas: true });
  map.attributionControl.setPrefix('<a href="https://leafletjs.com">Leaflet</a>');
  L.control.zoom({ position: 'topright', zoomInTitle: '放大', zoomOutTitle: '縮小' }).addTo(map);
  map.on('focus click', () => map.scrollWheelZoom.enable()).on('blur mouseout', () => map.scrollWheelZoom.disable());
  map.on('mousemove', e => {                       // 滑過軌跡，圖表跟著標出位置
    const { A } = S, at = e.containerPoint; let best = 24, k = -1;
    for (let i = 0; i < A.x.length; i += 4) { const q = map.latLngToContainerPoint(A.pos[i]), d = Math.hypot(q.x - at.x, q.y - at.y); if (d < best) { best = d; k = i; } }
    if (k >= 0) point(k, true);
  });
  map.on('zoomend', () => S.A && placePins());
  new ResizeObserver(() => { map.invalidateSize({ pan: false }); if (routeBox) map.fitBounds(routeBox, fitPad()); }).observe($('map'));
}
const fitPad = () => ({ paddingTopLeft: [36, 76], paddingBottomRight: [36, 40], animate: false });

function setBase(key) {
  const tw = inTaiwan(S.A.points[0]), list = Object.entries(BASES).filter(([, b]) => !b[3] || tw);
  if (!list.some(([k]) => k === key)) key = 'osm';
  $('base').innerHTML = list.map(([k, b]) => `<option value="${k}">${b[0]}</option>`).join('');
  $('base').value = key; $('mapNote').hidden = true;
  if (!map) return;
  tiles?.remove(); tiles = null;
  const [, url, opt] = BASES[key];
  if (!url) return;
  let loaded = 0, failed = 0;
  tiles = L.tileLayer(url, opt).on('tileload', () => { loaded++; $('mapNote').hidden = true; }).on('tileerror', () => {
    if (++failed >= 3 && !loaded) { tiles?.remove(); tiles = null; $('mapNote').textContent = '這裡載不到底圖，先看軌跡。'; $('mapNote').hidden = false; }
  }).addTo(map);
}

let pins = [];
const pin = (p, html, cls, size) => L.marker([p.lat, p.lon], { icon: L.divIcon({ html, className: `pin ${cls}`, iconSize: size }), interactive: false, keyboard: false, zIndexOffset: cls ? 0 : 500 });
/* 起點、終點、公里數。會疊在一起的公里數先不放，放大地圖就會出現 */
function placePins() {
  pins.forEach(m => m.remove()); pins = [];
  const { A } = S, P = A.points, a = P[0], b = P[P.length - 1], px = p => map.latLngToContainerPoint([p.lat, p.lon]), taken = [];
  const put = (p, html, cls, size) => { taken.push(px(p)); pins.push(pin(p, html, cls, size).addTo(map)); };
  if (px(a).distanceTo(px(b)) < 28) put(b, '起／終', '', [48, 24]); else { put(a, '起', '', [24, 24]); put(b, '終', '', [24, 24]); }
  const every = A.total > 60000 ? 10000 : A.total > 16000 ? 5000 : 1000;
  for (let d = every; d < A.total - every * 0.1; d += every) {
    const q = A.pos[Math.round(d / A.g)], p = { lat: q[0], lon: q[1] }, at = px(p);
    if (!taken.some(t => Math.abs(t.x - at.x) < 25 && Math.abs(t.y - at.y) < 21)) put(p, String(d / 1000), 'km', [d >= 10000 ? 22 : 17, 18]);
  }
}
function drawMap() {
  const { A } = S;
  $('legend').hidden = !A.timed;
  if (!map) { plainMap(); setBase('none'); return; }
  layers.forEach(l => l.remove()); layers = []; cursor?.remove(); cursor = null; spanLine?.remove(); spanLine = null;
  const pieces = routePieces(A), ll = p => [p.lat, p.lon], add = l => { l.addTo(map); layers.push(l); return l; };
  const whole = []; let run = null;
  A.points.forEach(p => { if (p.brk || !run) { run = []; whole.push(run); } run.push(ll(p)); });
  routeBox = L.latLngBounds(whole.flat()); map.fitBounds(routeBox, fitPad());
  add(L.polyline(whole, { color: '#fff', weight: 11, opacity: 1, interactive: false }));
  pieces.forEach(s => add(L.polyline(s.pts.map(ll), { color: s.color, weight: 6, opacity: 1, interactive: false })));
  setBase(pref.get('base') || 'osm'); placePins();
}
/* Leaflet 沒載到的時候，自己畫一張靜態的 */
function plainMap() {
  const c = document.createElement('canvas'), box = $('map'), k = devicePixelRatio || 1;
  c.className = 'plain'; c.width = box.clientWidth * k; c.height = box.clientHeight * k; box.replaceChildren(c);
  drawRoute(c.getContext('2d'), S.A, 40 * k, 76 * k, c.width - 80 * k, c.height - 116 * k, 6 * k);
}

/* ---------- 圖表、地圖、表格共用的游標 ---------- */
function point(k, fromMap) {
  const { A } = S; k = clamp(k, 0, A.x.length - 1); S.at = k;
  if (map) {
    if (!cursor) cursor = L.circleMarker(A.pos[k], { radius: 9, color: '#fff', weight: 3, fillColor: '#000', fillOpacity: 1, interactive: false }).addTo(map);
    cursor.setLatLng(A.pos[k]).bringToFront();
  }
  moveCross(k);
  const parts = [[(A.x[k] / 1000).toFixed(2), '公里']];
  if (A.timed) parts.push([speedText(A.paceLine[k]), speedUnit()]);
  if (A.E) parts.push([Math.round(A.E[k]), '公尺高']);
  if (ok(A.hrLine?.[k])) parts.push([Math.round(A.hrLine[k]), '心率']);
  if (ok(A.cadLine?.[k])) parts.push([Math.round(A.cadLine[k]), isRide() ? '踏頻' : '步頻']);
  $('readout').innerHTML = parts.map(([v, u]) => `<span><b>${v}</b> ${u}</span>`).join('');
}
function unpoint() { cursor?.remove(); cursor = null; S.at = null; moveCross(null); readoutHint(); }
function readoutHint() { $('readout').textContent = '在圖上移動，軌跡圖會標出同一個位置。'; }
function markSpan(a, b) {
  spanLine?.remove(); spanLine = null;
  if (!map || a === null) return;
  const { A } = S; spanLine = L.polyline(A.pos.slice(Math.round(a / A.g), Math.round(b / A.g) + 1), { color: '#000', weight: 18, opacity: 0.28, interactive: false }).addTo(map);
}

/* ---------- 講評 ---------- */
const LEVEL = { good: '好', mid: '可再修', bad: '要改', info: '' };
function renderReview() {
  const { R, A } = S; if (!R) return;
  $('headline').textContent = glue(R.headline);
  $('lead').textContent = glue(R.lead.join(''));
  $('intent').hidden = S.sport !== 'run';
  document.querySelectorAll('[name=purpose]').forEach(i => { i.checked = i.value === R.purpose; });
  $('maxHr').value = S.maxHr || ''; $('maxHr').parentElement.hidden = !A.hasHr;
  const notes = [...A.notes];
  if (R.noReps) notes.unshift('沒有找到重複三趟以上的快跑段落，先用「拚速度」的標準講評。');
  if (A.hasHr && !S.maxHr && S.sport === 'run') notes.push('填入最大心率，可以多看一項強度。');
  $('notes').textContent = notes.join(' ');
  $('checks').innerHTML = '<li class="key"><span>灰色是建議範圍，黑色是這次</span></li>' + R.checks.map(c => `<li class="${c.level}"><b>${c.label}</b><p>${glue(c.value)}<span>${glue(c.note)}</span></p><div class="ruler" aria-hidden="true"><i style="left:${c.zone[0] * 100}%;width:${(c.zone[1] - c.zone[0]) * 100}%"></i><u style="left:${c.at * 100}%"></u></div><em>${LEVEL[c.level]}</em></li>`).join('');
}

/* ---------- 和上次比 ---------- */
const goalText = (v, unit) => (!ok(v) ? '–' : unit === 'pace' ? fmtPace(v) : unit === 'kph' ? `${fmtKph(v)} km/h` : unit === 'km' ? `${fmtKm(v)} 公里` : unit === 'm' ? `${Math.round(v)} 公尺` : unit === 'time' ? fmtTime(v) : unit === '%' ? `${v < 0 ? '−' : ''}${pct(v)}%` : String(Math.round(v)));
function renderCompare() {
  const p = S.prev, box = $('compare'); box.hidden = !p; if (!p) return;
  const a = p.numbers, b = S.R.numbers, rows = [], day = new Date(p.start).toLocaleDateString('zh-TW', { month: 'long', day: 'numeric' });
  const add = (name, k, show, diff) => { if (ok(a[k]) && ok(b[k])) rows.push(`<tr><td class="l">${name}</td><td>${show(a[k])}</td><td>${show(b[k])}</td><td>${diff(b[k], a[k])}</td></tr>`); };
  const say = (d, up, down, tail = '') => (d === 0 ? '一樣' : `${d > 0 ? up : down} ${Math.abs(d)}${tail}`), r1 = v => Math.round(v * 10) / 10;
  const num = (up, down, tail) => (x, y) => say(gap(x, y), up, down, tail), per = (x, y) => say(r1(r1(x) - r1(y)), '多', '少', '%');
  add('距離', 'total', v => fmtKm(v, 2), (x, y) => say(Math.round((x - y) / 10) / 100, '多', '少'));
  if (byKph()) add('移動均速', 'pace', fmtKph, (x, y) => say(r1(r1(3600 / x) - r1(3600 / y)), '快', '慢'));
  else add('平均配速', 'pace', fmtPace, num('慢', '快', ' 秒'));
  add('每趟配速', 'repPace', fmtPace, num('慢', '快', ' 秒'));
  add('平均心率', 'hr', v => Math.round(v), num('高', '低', ' 下'));
  add('後半掉速', 'halfPct', v => goalText(v, '%'), per); add('心率漂移', 'drift', v => goalText(v, '%'), per); add('配速起伏', 'cv', v => goalText(v, '%'), per);
  add('步頻', 'cad', v => Math.round(v), num('多', '少')); add('爬升速率', 'vam', v => Math.round(v), num('快', '慢', ' m/h')); add('停留比例', 'stopPct', v => goalText(v, '%'), per);
  const done = p.tips.filter(t => t.goal && ok(b[t.goal.k])).map(t => {
    const g = t.goal, v = b[g.k], hit = 'max' in g ? v <= g.max : v >= g.min, aim = `${'max' in g ? '目標不超過' : '目標至少'} ${goalText('max' in g ? g.max : g.min, g.unit)}`;
    return `<li><b>${hit ? '做到了' : '還沒'}</b><p>${esc(t.title)}<span>${g.name}：上次 ${goalText(a[g.k], g.unit)}，這次 ${goalText(v, g.unit)}，${aim}</span></p></li>`;
  });
  $('compareBody').innerHTML = `<div class="scroll"><table><thead><tr><th class="l">項目</th><th>${day}</th><th>這次</th><th>差別</th></tr></thead><tbody>${rows.join('')}</tbody></table></div>${done.length ? `<h3>上次說要改的</h3><ul class="done">${done.join('')}</ul>` : ''}`;
}

/* ---------- 下次 ---------- */
function renderNext() {
  const { R, A, plan } = S; if (!R) return;
  $('nextVerb').textContent = { run: '跑', ride: '騎', hike: '走' }[S.sport];
  $('tips').innerHTML = R.tips.map(t => `<li><h3>${glue(t.title)}</h3><p>${glue(t.why)}</p><p>${glue(t.how)}</p></li>`).join('');
  $('plan').hidden = !plan; if (!plan) return;
  $('target').textContent = fmtPace(plan.avg);
  const save = Math.round(A.moving) - Math.round(Math.round(plan.avg) * A.total / 1000);
  $('targetNote').textContent = `${fmtKm(A.total, 2)} 公里跑 ${fmtTime(Math.round(plan.avg) * A.total / 1000)}，${save === 0 ? '和這次一樣' : `比這次${save > 0 ? '快' : '慢'} ${fmtDur(Math.abs(save))}`}。`;
  $('phases').innerHTML = plan.parts.map(p => `<div style="flex-grow:${Math.max(1, (p.to - p.from) / A.total * 3).toFixed(2)}"><strong>${fmtPace(p.pace)}</strong><b>${p.label}</b><span>${fmtKm(p.from)}–${fmtKm(p.to)} 公里</span></div>`).join('');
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
    let lo = quantile(vals, 0.015), hi = quantile(vals, 0.985); lo = Math.min(lo, avg); hi = Math.max(hi, avg);
    const goal = plan ? plan.parts.map(p => ({ ...p, v: val(p.pace) })) : [];
    goal.forEach(p => { lo = Math.min(lo, p.v); hi = Math.max(hi, p.v); });
    const pad = Math.max((hi - lo) * 0.1, (Math.abs(avg) * 0.2 - (hi - lo)) / 2); lo -= pad; hi += pad;       // 很平均的一趟就該看起來很平
    const st = nice(hi - lo, small ? 4 : 5, ride ? [0.5, 1, 2, 5, 10, 20] : [5, 10, 15, 20, 30, 60, 120, 300, 600]), ticks = []; for (let t = Math.ceil(lo / st) * st; t <= hi; t += st) ticks.push(t);
    const h = small ? 180 : 240, p = frame(ride ? '速度（公里／小時）' : '配速（每公里）', h, ticks, v => 1 - (clamp(v, lo, hi) - lo) / (hi - lo), t => (ride ? t : fmtPace(-t)));
    const line = path(p.Y, vals), ya = p.Y(avg), area = `${line}L${X(A.total).toFixed(1)} ${ya}L${X(0)} ${ya}Z`;
    out.push(`<clipPath id="up"><rect x="0" y="${p.top - 2}" width="${W}" height="${ya - p.top + 2}"/></clipPath><clipPath id="dn"><rect x="0" y="${ya}" width="${W}" height="${p.top + h - ya + 2}"/></clipPath>`);
    for (const [c, id] of [[RED, 'up'], [BLUE, 'dn']]) out.push(`<g clip-path="url(#${id})"><path d="${area}" fill="${c}" fill-opacity=".14"/><path d="${line}" fill="none" stroke="${c}" stroke-width="2.4" stroke-linejoin="round"/></g>`);
    out.push(`<path d="M${left} ${ya}H${W - right}" stroke="${INK}" stroke-width="1.5"/>`);
    let last = '';
    if (goal.length) { last = goal.map((g, i) => `${i ? 'L' : 'M'}${X(g.from).toFixed(1)} ${p.Y(g.v).toFixed(1)}H${X(g.to).toFixed(1)}`).join(''); out.push(`<path d="${last}" fill="none" stroke="${INK}" stroke-width="1.5" stroke-dasharray="6 4"/>`); }
    A.stops.filter(s => s.sec >= 15).slice(0, 40).forEach(s => out.push(`<path d="M${X(s.at).toFixed(1)} ${p.top + h}v-9" stroke="${INK}" stroke-width="3"/>`));
    $('chartKey').textContent = `實線是平均 ${ride ? `${fmtKph(A.pace(0, A.total))} km/h` : fmtPace(A.pace(0, A.total))}，紅色比平均快，藍色比平均慢。${goal.length ? '虛線是下次的目標。' : ''}${A.stops.some(q => q.sec >= 15) ? '底部的粗短線是停留的地方。' : ''}`;
    panels.push({ Y: p.Y, v: k => vals[k] });
  }
  const simple = (title, vals, h, minSpan, fill) => {
    const real = vals.filter(ok); if (real.length < 2) return;
    let lo = quantile(real, 0.005), hi = quantile(real, 0.995); const gap = Math.max(minSpan - (hi - lo), 0); lo -= gap / 2 + (hi - lo) * 0.08; hi += gap / 2 + (hi - lo) * 0.08;
    const st = nice(hi - lo, 3, [2, 5, 10, 20, 50, 100, 200, 500, 1000]), ticks = []; for (let t = Math.ceil(lo / st) * st; t <= hi; t += st) ticks.push(t);
    const p = frame(title, h, ticks, v => 1 - (clamp(v, lo, hi) - lo) / (hi - lo), t => (t || 0).toLocaleString()), line = path(p.Y, vals);
    if (fill) out.push(`<path d="${line}L${X(A.total).toFixed(1)} ${p.top + h}L${left} ${p.top + h}Z" fill="#e4e4e4"/>`);
    out.push(`<path d="${line}" fill="none" stroke="${INK}" stroke-width="2" stroke-linejoin="round"/>`);
    panels.push({ Y: p.Y, v: k => vals[k] });
  };
  if (A.E) simple('高度（公尺）', A.E, small ? 70 : 84, 20, true);
  if (A.hrLine) simple('心率（每分鐘）', A.hrLine, small ? 90 : 110, 30);
  if (A.cadLine) simple(isRide() ? '踏頻（每分鐘）' : '步頻（每分鐘）', A.cadLine, small ? 70 : 84, 24);
  const foot = y - 14, marks = []; for (let d = 0; d <= A.total + 1; d += km * 1000) marks.push(`<text x="${X(d).toFixed(1)}" y="${foot + 18}" text-anchor="${d ? 'middle' : 'start'}">${d ? fmtKm(d) : '0 公里'}</text><path d="M${X(d).toFixed(1)} ${foot}v5" stroke="${INK}"/>`);
  out.push(`<path d="M${left} ${foot}H${W - right}" stroke="${INK}"/>`, ...marks);
  out.push(`<g id="cross" visibility="hidden"><path d="M0 24V${foot}" stroke="${INK}"/>${panels.map(() => '<circle r="5" fill="#000" stroke="#fff" stroke-width="2"/>').join('')}</g>`);
  box.innerHTML = `<svg viewBox="0 0 ${W} ${foot + 26}" height="${foot + 26}" role="img" aria-label="${esc(`${byKph() ? '速度' : '配速'}、高度、心率沿著距離的變化，數值都列在下面的分段表`)}">${out.join('')}</svg>`;
  geo = { left, right, W, X, panels }; if (S.at == null) readoutHint(); else moveCross(S.at);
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
  $('splitTitle').textContent = len === 1000 ? '每公里' : `每 ${distText(len)}`;
  $('splitLen').innerHTML = '<legend class="hide">每段距離</legend>' + lens.map(l => `<label><input type="radio" name="len" value="${l}"${l === len ? ' checked' : ''}><span>${distText(l)}</span></label>`).join('');
  const cols = [['公里', r => splitName(r, len)]];
  if (A.timed) {
    const dev = r => (ride ? 3600 / r.pace - 3600 / avg : avg - r.pace), max = Math.max(ride ? 1 : 12, ...rows.filter(r => r.full).map(r => Math.abs(dev(r))));
    cols.push([ride ? '均速' : '配速', r => (ride ? fmtKph(r.pace) : fmtPace(r.pace)), ride ? fmtKph(avg) : fmtPace(avg)]);
    cols.push(['', r => { const v = clamp(dev(r) / max, -1, 1) * 50; return `<i><u style="${v >= 0 ? `left:50%;width:${v}%;background:${RED}` : `right:50%;width:${-v}%;background:${BLUE}`}"></u></i>`; }, '', 'bar']);
    if (goal) cols.push(['下次', (r, i) => fmtPace(goal[i]), fmtPace(S.plan.avg), 'goal']);
    if (A.hilly) cols.push(['換算平路', r => fmtPace(r.effort), fmtPace(A.effort(0, A.total))]);
  }
  if (A.hasHr) cols.push(['心率', r => (r.hr ? Math.round(r.hr) : '–'), Math.round(A.hr())]);
  if (A.hasCad) cols.push([isRide() ? '踏頻' : '步頻', r => (r.cad ? Math.round(r.cad) : '–'), Math.round(A.cad())]);
  if (A.pwr()) cols.push(['功率', r => (r.pwr ? Math.round(r.pwr) : '–'), Math.round(A.pwr())]);
  if (A.gain !== null) cols.push(['爬升', r => Math.round(r.up), Math.round(A.gain)], ['下降', r => Math.round(r.down), Math.round(A.loss)]);
  if (A.stops.length) cols.push(['停留', r => (r.stop ? fmtTime(r.stop) : ''), fmtTime(A.rest)]);
  const cls = c => (c[3] ? ` class="${c[3]}"` : '');
  $('splitTable').innerHTML = `<thead><tr>${cols.map(c => `<th${cls(c)}>${c[0] || '<span class="hide">和平均比</span>'}</th>`).join('')}</tr></thead><tbody>${rows.map((r, i) => `<tr data-i="${i}">${cols.map(c => `<td${cls(c)}>${c[1](r, i)}</td>`).join('')}</tr>`).join('')}</tbody><tfoot><tr>${cols.map((c, i) => `<td${cls(c)}>${i ? c[2] ?? '' : '<small>全程</small>'}</td>`).join('')}</tr></tfoot>`;
  S.rows = rows;
  $('best').textContent = A.best.length ? `這趟最快的 ${A.best.map(b => `${b.label} ${fmtTime(b.sec)}（從 ${fmtKm(b.from)} 公里起）`).join('、')}。` : '';
  const reps = R?.reps;
  $('repsBox').innerHTML = reps ? `<h2>每一趟</h2><div class="scroll"><table><thead><tr>${['趟', '距離', '時間', '配速', '心率', '恢復'].map(h => `<th>${h}</th>`).join('')}</tr></thead><tbody>${reps.map(r => `<tr><td>${r.i}</td><td>${Math.round(r.dist / 5) * 5} m</td><td>${fmtTime(r.sec)}</td><td>${fmtPace(r.pace)}</td><td>${r.hr ? Math.round(r.hr) : '–'}</td><td>${r.restSec ? fmtTime(r.restSec) : ''}</td></tr>`).join('')}</tbody></table></div>` : '';
}

/* ---------- 紀錄 ---------- */
function renderHistory() {
  $('history').hidden = !S.runs.length;
  $('historyTable').innerHTML = `<thead><tr><th class="l">日期</th><th class="l">活動</th><th>距離</th><th>速度</th><th>心率</th><th><span class="hide">動作</span></th></tr></thead><tbody>${S.runs.map(r => `<tr${r.id === S.id ? ' class="now"' : ''}><td class="l">${new Date(r.start).toLocaleDateString('zh-TW')}</td><td class="l">${esc(r.name)}</td><td>${fmtKm(r.total, 2)}</td><td>${r.sport === 'run' ? fmtPace(r.numbers.pace) : `${fmtKph(r.numbers.pace)} km/h`}</td><td>${r.numbers.hr ? Math.round(r.numbers.hr) : '–'}</td><td><button type="button" data-open="${esc(r.id)}">打開</button><button type="button" data-del="${esc(r.id)}">刪除</button></td></tr>`).join('')}</tbody>`;
}
function openRun(id) {
  const r = S.runs.find(v => v.id === id); if (!r?.text) return;
  try { show(parseGPX(r.text, r.name), r.sport, { text: r.text, purpose: r.purpose }); render(); } catch (e) { say(e.message); }
}

/* ---------- 匯出 ---------- */
async function saveFile(filename, blob) {
  // 在 Claude 的預覽頁裡要透過它的下載功能；放在自己的網站上就是一般下載
  if (window.claude?.use) { const d = await claude.use('downloads'); if (d) { try { await d.save({ filename, data: blob }); } catch { /* 使用者取消 */ } return; } }
  const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: filename });
  document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}
const stamp = () => (S.A.start ? new Date(S.A.start).toLocaleDateString('sv') : 'route');

function drawRoute(c, A, x, y, w, h, thick) {
  const P = A.points, la = P.map(p => p.lat), lo = P.map(p => p.lon), min = a => a.reduce((s, v) => Math.min(s, v)), max = a => a.reduce((s, v) => Math.max(s, v));
  const la0 = min(la), la1 = max(la), lo0 = min(lo), lo1 = max(lo), q = Math.cos(rad((la0 + la1) / 2));
  const k = Math.min(w / ((lo1 - lo0) * q || 1e-9), h / ((la1 - la0) || 1e-9)), ox = x + (w - (lo1 - lo0) * q * k) / 2, oy = y + (h - (la1 - la0) * k) / 2;
  const at = p => [ox + (p.lon - lo0) * q * k, oy + (la1 - p.lat) * k];
  c.lineJoin = c.lineCap = 'round';
  for (const s of routePieces(A)) { c.beginPath(); s.pts.forEach((p, i) => c[i ? 'lineTo' : 'moveTo'](...at(p))); c.strokeStyle = s.color; c.lineWidth = thick; c.stroke(); }
  const dot = (p, fill) => { c.beginPath(); c.arc(...at(p), thick * 1.25, 0, 7); c.fillStyle = fill; c.fill(); c.lineWidth = thick * 0.6; c.strokeStyle = fill === '#fff' ? '#000' : '#fff'; c.stroke(); };
  dot(P[0], '#fff'); dot(P[P.length - 1], '#000');
}
async function poster() {
  const { A } = S, W = 1080, H = 1350, m = 72, cv = document.createElement('canvas'); cv.width = W; cv.height = H;
  try { await Promise.all([document.fonts.load('italic 800 80px Num', '0123456789:.'), document.fonts.load('600 30px Num', '/km'), document.fonts.load('900 40px Head', '公里')]); } catch { /* 字型沒載到就用系統字 */ }
  const c = cv.getContext('2d'), css = getComputedStyle(document.documentElement), text = css.getPropertyValue('--text'), head = css.getPropertyValue('--head');
  const put = (s, x, y, font, fill = '#000', align = 'left') => { c.font = font; c.fillStyle = fill; c.textAlign = align; c.fillText(s, x, y); return c.measureText(s).width; };
  c.fillStyle = '#fff'; c.fillRect(0, 0, W, H);
  let name = A.name; c.font = `900 44px ${head}`; while (c.measureText(name).width > W - 2 * m && name.length > 4) name = name.slice(0, -2) + '…';
  put(name, m, m + 40, `900 44px ${head}`);
  put(A.start ? new Date(A.start).toLocaleDateString('zh-TW', { year: 'numeric', month: 'long', day: 'numeric' }) : '', m, m + 88, `26px ${text}`, SUB);
  drawRoute(c, A, m + 10, 220, W - 2 * m - 20, 610, 13);
  const w = put((A.total / 1000).toFixed(A.total >= 99950 ? 1 : 2), m - 6, 1096, 'italic 800 262px Num');
  put('公里', m + w + 14, 1096, `900 46px ${head}`);
  const f = [];
  if (A.timed) f.push(['移動時間', fmtTime(A.moving), ''], byKph() ? ['移動均速', fmtKph(A.pace(0, A.total)), 'km/h'] : ['平均配速', fmtPace(A.pace(0, A.total)), '/km']);
  if (A.gain !== null) f.push(['爬升', String(Math.round(A.gain)), 'm']);
  if (A.hr() && f.length < 4) f.push(['平均心率', String(Math.round(A.hr())), 'bpm']);
  const cw = (W - 2 * m + 24) / f.length;
  f.forEach(([k, v, u], i) => { const x = m + i * cw; c.fillStyle = i === 1 ? RED : '#000'; c.fillRect(x, 1150, cw - 24, 6); const vw = put(v, x - 2, 1228, 'italic 800 72px Num'); if (u) put(u, x + vw + 6, 1228, '600 28px Num'); put(k, x, 1268, `26px ${text}`, SUB); });
  return new Promise(done => cv.toBlob(done, 'image/png'));
}
function csv() {
  const { A } = S, { rows, goal } = table(), r1 = v => (ok(v) ? Math.round(v * 10) / 10 : ''), q = v => `"${String(v).replace(/"/g, '""')}"`;
  const head = ['起點(公里)', '終點(公里)', '移動時間', '配速(分:秒/公里)', '時速(公里)', '下次目標配速', '換算平路配速', '心率', isRide() ? '踏頻' : '步頻', '功率', '爬升(公尺)', '下降(公尺)', '停留(秒)'];
  const body = rows.map((r, i) => [(r.a / 1000).toFixed(3), (r.b / 1000).toFixed(3), A.timed ? fmtTime(r.sec) : '', A.timed ? fmtPace(r.pace) : '', A.timed ? fmtKph(r.pace) : '', goal ? fmtPace(goal[i]) : '', A.hilly ? fmtPace(r.effort) : '', r1(r.hr), r1(r.cad), r1(r.pwr), r1(r.up), r1(r.down), Math.round(r.stop)]);
  const keep = head.map((_, c) => c < 2 || body.some(b => b[c] !== '' && b[c] !== 0));      // 整欄都空的就不輸出
  return new Blob(['\ufeff' + [head, ...body].map(b => b.filter((_, c) => keep[c]).map(q).join(',')).join('\r\n')], { type: 'text/csv' });
}
function plainText() {
  const { A, R, plan } = S, { rows, goal } = table(), t = [];
  t.push(A.name, `${$('when').textContent}　${fmtKm(A.total, 2)} 公里　${fmtTime(A.moving)}　${speedText(A.pace(0, A.total))} ${speedUnit()}${A.gain !== null ? `　爬升 ${Math.round(A.gain)} m` : ''}${A.hr() ? `　平均心率 ${Math.round(A.hr())}` : ''}`, '');
  t.push(R.headline, R.lead.join(''), '', ...R.checks.map(c => `${c.label}：${c.value}（${c.note}）`), '', '下次');
  R.tips.forEach(p => t.push(`・${p.title}。${p.why}${p.how}`));
  if (plan) t.push(`目標平均 ${fmtPace(plan.avg)}：${plan.parts.map(p => `${p.label} ${fmtPace(p.pace)}`).join('、')}`);
  t.push('', '分段', ...rows.map((r, i) => `${splitName(r, S.len || defaultLen())}　${speedText(r.pace)}${goal ? `（目標 ${fmtPace(goal[i])}）` : ''}${r.hr ? `　心率 ${Math.round(r.hr)}` : ''}`));
  return t.join('\n');
}
function flash(btn, msg) { const old = btn.dataset.label ||= btn.textContent; btn.textContent = msg; clearTimeout(btn._t); btn._t = setTimeout(() => { btn.textContent = old; }, 1800); }

/* ---------- 事件 ---------- */
const file = $('file');
if (matchMedia('(pointer: coarse)').matches) file.removeAttribute('accept');     // 手機系統常不認得 .gpx，會把檔案變成不能選
file.addEventListener('change', async () => { const list = [...file.files]; file.value = ''; if (list.length) await importFiles(list); });
let depth = 0; const hasFile = e => [...(e.dataTransfer?.types || [])].includes('Files');
addEventListener('dragenter', e => { if (hasFile(e)) { e.preventDefault(); depth++; $('drop').hidden = false; } });
addEventListener('dragover', e => { if (hasFile(e)) e.preventDefault(); });
addEventListener('dragleave', e => { if (hasFile(e) && --depth <= 0) { depth = 0; $('drop').hidden = true; } });
addEventListener('drop', e => { if (!hasFile(e)) return; e.preventDefault(); depth = 0; $('drop').hidden = true; importFiles([...e.dataTransfer.files]); });

const redo = async () => { compute(); await remember(); render(); };
$('sport').addEventListener('change', e => { S.sport = e.target.value; S.purpose = 'auto'; S.target = S.len = null; redo(); });
$('purposeBox').addEventListener('change', e => { S.purpose = e.target.value; S.target = null; redo(); });
$('maxHr').addEventListener('change', e => { const v = +e.target.value; S.maxHr = v >= 120 && v <= 230 ? v : null; pref.set('maxHr', S.maxHr); S.target = null; redo(); });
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
  if (!e.target.dataset.sure) { e.target.dataset.sure = 1; flash(e.target, '再按一次確定刪除'); setTimeout(() => delete e.target.dataset.sure, 1800); return; }
  await store.clear(); S.runs = []; S.prev = null; renderCompare(); renderHistory();
});
$('savePng').addEventListener('click', async () => saveFile(`${stamp()}-軌跡圖.png`, await poster()));
$('saveCsv').addEventListener('click', () => saveFile(`${stamp()}-配速.csv`, csv()));
$('copyText').addEventListener('click', async e => {
  const text = plainText();
  try { await navigator.clipboard.writeText(text); flash(e.target, '已複製'); }
  catch { const t = document.createElement('textarea'); t.value = text; document.body.append(t); t.select(); const done = document.execCommand('copy'); t.remove(); flash(e.target, done ? '已複製' : '瀏覽器不允許複製'); }
});
let lastW = 0; new ResizeObserver(() => { const w = charts.clientWidth; if (w !== lastW && S.A) { lastW = w; drawCharts(); } }).observe(charts);

/* ---------- 開始 ---------- */
(async () => {
  S.maxHr = +pref.get('maxHr') || null;
  initMap();
  await Promise.race([store.open(), new Promise(r => setTimeout(r, 1500))]);
  await refreshHistory();
  if (S.runs.length) openRun(S.runs[0].id);
  if (!S.A) { show(sampleActivity(), 'run', { sample: true }); render(); }
})();
}
