/* ================================================================
   1. 工具
   ================================================================ */
/* 語言：tx('中文', 'English') 依目前的語言挑一個。切換語言時整頁重算，所以句子都是用到才產生 */
let LANG = 'zh';
const tx = (zh, en) => (LANG === 'en' ? en : zh);

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const sum = a => a.reduce((s, v) => s + v, 0);
const mean = a => (a.length ? sum(a) / a.length : NaN);
const sd = a => { const m = mean(a); return Math.sqrt(mean(a.map(v => (v - m) ** 2))); };
const quantile = (a, q) => {
  const s = [...a].sort((x, y) => x - y), k = (s.length - 1) * q, i = Math.floor(k);
  return s[i] + (s[Math.min(i + 1, s.length - 1)] - s[i]) * (k - i);
};
const ok = v => v !== null && v !== undefined && Number.isFinite(v);

const rad = d => d * Math.PI / 180;
function meters(a, b) {
  const h = Math.sin(rad(b.lat - a.lat) / 2) ** 2 +
    Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(rad(b.lon - a.lon) / 2) ** 2;
  return 2 * 6371008.8 * Math.asin(Math.min(1, Math.sqrt(h)));
}

/* ================================================================
   2. 讀 GPX
   ================================================================ */
class GpxError extends Error {}

function parseGPX(text, fileName = '') {
  const parse = s => new DOMParser().parseFromString(s, 'application/xml');
  const broken = d => d.getElementsByTagName('parsererror').length > 0;
  text = text.replace(/^[\uFEFF\s]+/, '');
  let doc = parse(text);
  if (broken(doc)) {
    // 有些 App 匯出時漏了命名空間宣告：拿掉前綴再試一次
    doc = parse(text.replace(/<(\/?)[\w.-]+:/g, '<$1').replace(/\s[\w.-]+:[\w.-]+\s*=\s*("[^"]*"|'[^']*')/g, ''));
  }
  const all = (tag, root = doc) => [...root.getElementsByTagNameNS('*', tag)];
  if (broken(doc)) throw new GpxError(tx('檔案內容不完整，讀不出來。請從原本的 App 重新匯出一次 GPX。', 'This file is incomplete and can’t be read. Export the GPX again from the original app.'));
  if (all('TrainingCenterDatabase').length) throw new GpxError(tx('這是 TCX 檔。請在匯出時改選 GPX 格式。', 'This is a TCX file. Choose GPX when you export.'));
  if (!all('gpx').length) throw new GpxError(tx('這不是 GPX 檔。請選副檔名是 .gpx 的檔案。', 'This isn’t a GPX file. Pick a file that ends in .gpx.'));

  const num = s => { const v = parseFloat(s); return Number.isFinite(v) ? v : null; };
  const readPoint = el => {
    const p = { lat: num(el.getAttribute('lat')), lon: num(el.getAttribute('lon')), ele: null, t: null, hr: null, cad: null, pwr: null };
    for (const n of el.getElementsByTagName('*')) {
      const k = n.localName.toLowerCase();
      if (k === 'ele') p.ele = num(n.textContent);
      else if (k === 'time') { const t = Date.parse(n.textContent.trim()); p.t = Number.isFinite(t) ? t : null; }
      else if (k === 'hr' || k === 'heartrate') { const v = num(n.textContent); p.hr = v >= 30 && v <= 240 ? v : null; }
      else if (k === 'cad' || k === 'cadence' || k === 'runcadence') { const v = num(n.textContent); p.cad = v >= 0 && v < 260 ? v : null; }
      else if (k === 'power' || k === 'watts' || k === 'powerinwatts') { const v = num(n.textContent); p.pwr = v >= 0 && v < 2500 ? v : null; }
    }
    return p;
  };
  const usable = p => p.lat !== null && p.lon !== null && Math.abs(p.lat) <= 90 && Math.abs(p.lon) <= 180 && (p.lat || p.lon);
  const collect = (group, pt) => all(group).map(g => all(pt, g).map(readPoint).filter(usable)).filter(s => s.length > 1);

  const notes = [];
  let segs = collect('trkseg', 'trkpt');
  if (!segs.length) segs = collect('rte', 'rtept');
  if (!segs.length) throw new GpxError(tx('這個 GPX 裡沒有軌跡，可能只有地點標記。請匯出「活動」而不是「地點」。', 'This GPX has no track, probably just place markers. Export the activity instead of the places.'));

  const timed = sum(segs.map(s => s.filter(p => p.t !== null).length)) > 0.9 * sum(segs.map(s => s.length));
  if (timed) {
    segs = segs.map(s => s.filter(p => p.t !== null)).filter(s => s.length > 1).sort((a, b) => a[0].t - b[0].t);
    // 一個檔裡有好幾次活動（中間隔超過 4 小時）：只分析最長的那次
    const groups = [];
    for (const s of segs) {
      const g = groups[groups.length - 1];
      if (g && s[0].t - g[g.length - 1].at(-1).t < 4 * 3600e3) g.push(s); else groups.push([s]);
    }
    if (groups.length > 1) {
      const len = g => sum(g.map(s => { let d = 0; for (let i = 1; i < s.length; i++) d += meters(s[i - 1], s[i]); return d; }));
      groups.sort((a, b) => len(b) - len(a));
      notes.push(() => tx(`這個檔裡有 ${groups.length} 次活動，這裡分析的是最長的一次。`, `This file holds ${groups.length} activities. Only the longest one is analyzed here.`));
      segs = groups[0];
    }
  }
  const points = [];
  for (const s of segs) s.forEach((p, i) => { p.brk = i === 0; points.push(p); });
  const realTime = timed && new Set(points.map(p => p.t)).size > points.length * 0.5;   // 有些檔案每點都是同一個時間

  const child = (el, tag) => el && [...el.children].find(c => c.localName === tag)?.textContent.trim();
  const trk = all('trk')[0] || all('rte')[0];
  return {
    name: child(trk, 'name') || child(all('metadata')[0], 'name') || fileName.replace(/\.gpx(\.gz)?$/i, ''),
    type: child(trk, 'type') || '',
    points, timed: realTime, notes,
  };
}

/* ================================================================
   3. 把軌跡點變成可以分析的資料
   ================================================================ */
const SPORTS = {
  run:  { vmax: 9,  still: 0.6, win: 5,  minStop: 6,  split: 1000, smooth: 55 },
  ride: { vmax: 30, still: 0.8, win: 4,  minStop: 6,  split: 5000, smooth: 150 },
  hike: { vmax: 7,  still: 0.2, win: 15, minStop: 45, split: 1000, smooth: 80 },
};

function guessSport(raw) {
  const t = raw.type.toLowerCase();
  if (/run|跑/.test(t) || t === '9') return 'run';
  if (/cycl|bik|ride|騎|單車|自行車/.test(t) || t === '1') return 'ride';
  if (/hik|walk|mountaineer|登山|健行|健走|步行/.test(t) || t === '4' || t === '10') return 'hike';
  if (!raw.timed) return 'hike';
  const v = [];
  for (let i = 1; i < raw.points.length; i++) {
    const a = raw.points[i - 1], b = raw.points[i], dt = (b.t - a.t) / 1000;
    if (!b.brk && dt > 0 && dt < 60) { const s = meters(a, b) / dt; if (s > 0.4 && s < 25) v.push([s, dt]); }
  }
  const avg = sum(v.map(x => x[0] * x[1])) / (sum(v.map(x => x[1])) || 1);
  return avg < 1.95 ? 'hike' : avg < 5.2 ? 'run' : 'ride';
}

// 坡度換算：Minetti 等人 2002 年量測的跑步耗能公式。
// 下坡只採計一半的省力效果，因為實際下坡速度受腿的承受力限制，全採計會高估。
const runCost = i => 155.4 * i ** 5 - 30.4 * i ** 4 - 43.3 * i ** 3 + 46.3 * i ** 2 + 19.5 * i + 3.6;
function gradeFactor(i) {
  const f = runCost(clamp(i, -0.3, 0.3)) / 3.6;
  return f < 1 ? 1 - (1 - f) / 2 : f;
}

function smoothLine(a, sigma) {
  const r = Math.max(1, Math.ceil(sigma * 2.5)), w = [];
  for (let k = -r; k <= r; k++) w.push(Math.exp(-(k * k) / (2 * sigma * sigma)));
  return a.map((_, i) => {
    let s = 0, n = 0;
    for (let k = -r; k <= r; k++) { const j = i + k; if (j >= 0 && j < a.length) { s += a[j] * w[k + r]; n += w[k + r]; } }
    return s / n;
  });
}

// 累積爬升與下降。h 是門檻：起伏小於 h 公尺當成雜訊，不計入。
function climbLine(E, h) {
  const turns = []; let dir = 0, lo = 0, hi = 0;
  for (let i = 1; i < E.length; i++) {
    if (E[i] > E[hi]) hi = i;
    if (E[i] < E[lo]) lo = i;
    if (dir >= 0 && E[hi] - E[i] >= h) { turns.push(hi); dir = -1; lo = i; }
    else if (dir <= 0 && E[i] - E[lo] >= h) { turns.push(lo); dir = 1; hi = i; }
  }
  if (dir > 0) turns.push(hi); else if (dir < 0) turns.push(lo);
  const up = new Array(E.length).fill(0), down = up.slice();
  for (let t = 1; t < turns.length; t++) {
    const a = turns[t - 1], b = turns[t], rise = E[b] > E[a]; let peak = E[a];
    for (let i = a + 1; i <= b; i++) {
      const p = rise ? Math.max(peak, E[i]) : Math.min(peak, E[i]);
      (rise ? up : down)[i] = Math.abs(p - peak); peak = p;
    }
  }
  for (let i = 1; i < E.length; i++) { up[i] += up[i - 1]; down[i] += down[i - 1]; }
  return { up, down };
}

function buildActivity(raw, sport) {
  const S = SPORTS[sport], notes = raw.notes.map(f => f()), P = [];

  // --- 去掉重複時間與瞬間飄走的點 ---
  // 速度快得不合理，而且接下來幾個點又回到附近：是 GPS 飄走，丟掉。回不來就是真的移動了，保留。
  const src = raw.points, gone = (a, b) => meters(a, b) / ((b.t - a.t) / 1000);
  let dropped = 0;
  for (let i = 0; i < src.length; i++) {
    const p = { ...src[i] }, q = P[P.length - 1];
    if (q && raw.timed) {
      if (p.t <= q.t) continue;
      if (!p.brk && gone(q, p) > S.vmax) {
        let k = 1;
        while (k <= 6 && i + k < src.length && !(src[i + k].t > q.t && gone(q, src[i + k]) <= S.vmax)) k++;
        if (k <= 6 && i + k < src.length) { dropped += k; i += k - 1; continue; }
        p.brk = gone(q, p) > S.vmax * 3;     // 瞬間移動：中間的跳躍不算距離
      }
    }
    P.push(p);
  }
  if (P.length < 10) throw new GpxError(tx('軌跡點太少，畫不出有意義的分析。', 'Too few track points for a useful analysis.'));
  if (dropped > P.length * 0.02) notes.push(tx(`有 ${dropped} 個 GPS 點明顯飄走，已經略過；這些路段的配速準確度會差一點。`, `${dropped} GPS points had clearly drifted and were skipped, so pace is less exact on those stretches.`));

  // GPS 抖動大的檔案，逐點相加會把距離灌水，所以先平滑位置再算；乾淨的檔案不動，數字才會和手錶一致
  const steady = s => P.map((p, i) => {
    let w = 1, la = p.lat, lo = p.lon;
    for (const dir of [-1, 1]) for (let j = i + dir; j >= 0 && j < P.length && !P[dir > 0 ? j : j + 1].brk; j += dir) {
      const d = (P[j].t - p.t) / 1000; if (Math.abs(d) > 3 * s) break;
      const k = Math.exp(-d * d / (2 * s * s)); w += k; la += k * P[j].lat; lo += k * P[j].lon;
    }
    return { lat: la / w, lon: lo / w };
  });
  const lengthOf = Z => Z.reduce((d, z, i) => d + (i && !P[i].brk ? meters(Z[i - 1], z) : 0), 0);
  let Z = P;
  if (raw.timed && lengthOf(P) > lengthOf(steady(1)) * 1.012) { Z = steady(sport === 'hike' ? 2 : 1.5); notes.push(tx('這份檔案的 GPS 抖動偏大，距離平滑過再算，可能比手錶顯示的短一點。', 'GPS in this file is jittery, so the track was smoothed before measuring. Distance may be slightly shorter than on your watch.')); }

  const n = P.length, step = new Array(n).fill(0), dt = new Array(n).fill(0), move = new Array(n).fill(true);
  for (let i = 1; i < n; i++) {
    step[i] = P[i].brk ? 0 : meters(Z[i - 1], Z[i]);
    dt[i] = raw.timed ? (P[i].t - P[i - 1].t) / 1000 : 0;
  }

  // --- 判斷停留：看前後幾秒的直線位移，不受 GPS 原地抖動影響 ---
  if (raw.timed) {
    const long = i => P[i].brk || dt[i] > S.win * 2;
    const still = new Array(n).fill(false);
    let from = 0;
    for (let i = 1; i <= n; i++) {
      if (i < n && !long(i)) continue;
      let a = from, b = from;
      for (let k = from; k < i; k++) {
        while (P[k].t - P[a].t > S.win * 1000) a++;
        while (b < i - 1 && P[b].t - P[k].t < S.win * 1000) b++;
        still[k] = b > a && meters(P[a], P[b]) / ((P[b].t - P[a].t) / 1000) < S.still;
      }
      from = i;
    }
    for (let i = 1; i < n; i++) move[i] = P[i].brk ? false : long(i) ? step[i] / dt[i] >= S.still : !(still[i - 1] && still[i]);
    const runs = (want, keep) => {          // 把太短的「停」或「動」併回前後
      for (let i = 1; i < n;) {
        let j = i, t = 0, d = 0, hard = false;
        while (j < n && move[j] === move[i]) { t += dt[j]; d += step[j]; hard ||= P[j].brk; j++; }
        if (move[i] === want && !hard && i > 1 && j < n && keep(t, d)) for (let k = i; k < j; k++) move[k] = !want;
        i = j;
      }
    };
    runs(true, (t, d) => t < 5 && d < 8);
    runs(false, t => t < S.minStop);
    // 停留的頭尾各有幾秒會被前後的跑動蓋掉，往外補回來
    let cd = 0, ct = 0;
    for (let i = 1; i < n; i++) if (move[i]) { cd += step[i]; ct += dt[i]; }
    const slow = i => i > 0 && i < n && move[i] && step[i] < dt[i] * 0.4 * cd / ct;
    for (let i = 1; i < n; i++) if (!move[i]) {
      let j = i; while (j + 1 < n && !move[j + 1]) j++;
      for (let k = i - 1, t = 0; slow(k) && (t += dt[k]) <= S.win; k--) move[k] = false;
      let e = j; for (let k = j + 1, t = 0; slow(k) && (t += dt[k]) <= S.win; k++) { move[k] = false; e = k; }
      i = e;
    }
  }

  // --- 累積量：之後任何一段的時間、心率、步頻都用「尾減頭」取得 ---
  const zero = () => new Float64Array(n);
  const D = zero(), M = zero(), T = zero(), HI = zero(), HT = zero(), CI = zero(), CT = zero(), WI = zero(), WT = zero();
  const cads = P.map(p => p.cad).filter(v => v > 30);
  const cadX = sport !== 'ride' && cads.length && quantile(cads, 0.5) < 120 ? 2 : 1;   // 多數手錶記單腳步頻
  for (let i = 1; i < n; i++) {
    const m = move[i], t = dt[i];
    D[i] = D[i - 1] + (m ? step[i] : 0); T[i] = T[i - 1] + t; M[i] = M[i - 1] + (m ? t : 0);
    const add = (I, W, v, good) => { I[i] = I[i - 1] + (good ? v * t : 0); W[i] = W[i - 1] + (good ? t : 0); };
    const p = P[i];
    add(HI, HT, p.hr, m && p.hr !== null && t < 60);
    add(CI, CT, p.cad * cadX, m && p.cad > 20 && t < 60);
    add(WI, WT, p.pwr, m && p.pwr !== null && t < 60);
  }
  const total = D[n - 1];
  if (total < 200) throw new GpxError(tx('這段軌跡不到 200 公尺，沒辦法分析配速。', 'This track is under 200 m, too short to analyze.'));

  // --- 任意距離位置的內插 ---
  const locate = d => { let a = 0, b = n - 1; while (a < b) { const m = (a + b + 1) >> 1; if (D[m] <= d) a = m; else b = m - 1; } return Math.min(a, n - 2); };
  const at = (arr, d) => { const i = locate(d), w = D[i + 1] - D[i]; return w > 0 ? arr[i] + (arr[i + 1] - arr[i]) * clamp((d - D[i]) / w, 0, 1) : arr[d >= total ? n - 1 : i]; };
  const span = (arr, a, b) => at(arr, b) - at(arr, a);
  const avg = (I, W, a, b, need = 0.5) => { const w = span(W, a, b), m = span(M, a, b); return m > 0 && w >= m * need ? span(I, a, b) / w : null; };

  // --- 等距網格：畫圖、算坡度用 ---
  const N = Math.max(3, Math.round(total / clamp(total / 2000, 5, 100)) + 1), g = total / (N - 1);
  const x = Array.from({ length: N }, (_, k) => k * g);
  const pos = x.map(d => { const i = locate(d), w = D[i + 1] - D[i], f = w > 0 ? clamp((d - D[i]) / w, 0, 1) : 0; return [P[i].lat + (P[i + 1].lat - P[i].lat) * f, P[i].lon + (P[i + 1].lon - P[i].lon) * f]; });

  let E = null, up = null, down = null, grade = null;
  const withEle = P.filter(p => p.ele !== null);
  if (withEle.length > n * 0.8 && sd(withEle.map(p => p.ele)) > 0.05) {
    const ele = new Float64Array(n); let last = withEle[0].ele;
    for (let i = 0; i < n; i++) ele[i] = last = P[i].ele ?? last;
    const rough = x.map(d => at(ele, d));
    const med = rough.map((v, i) => quantile(rough.slice(Math.max(0, i - 2), i + 3), 0.5));
    E = smoothLine(med, Math.max(0.8, 25 / g));
    const noise = sd(rough.map((v, i) => v - E[i]));
    ({ up, down } = climbLine(E, clamp(noise * 3, 2, 8)));
    const r = Math.max(1, Math.round(40 / g));
    grade = E.map((_, i) => { const a = Math.max(0, i - r), b = Math.min(N - 1, i + r); return (E[b] - E[a]) / (x[b] - x[a] || 1); });
  }
  const gain = up ? up[N - 1] : null, loss = down ? down[N - 1] : null;
  const onGrid = (arr, d) => { const k = clamp(d / g, 0, N - 1), i = Math.min(Math.floor(k), N - 2); return arr[i] + (arr[i + 1] - arr[i]) * clamp((d - x[i]) / (x[i + 1] - x[i] || 1), 0, 1); };

  // 等效平路距離：上坡 1 公里可能等於平路 1.3 公里。跑步而且路線有起伏才換算。
  // 每個人上坡慢多少不一樣，所以試不同的換算比例，取配速變得最平均的那個；
  // 如果怎麼換算都沒有比較平均，代表高度是雜訊（或上坡也照樣衝），就不換算。
  const full = new Float64Array(N), Q = new Float64Array(N); let fit = 0;
  for (let k = 1; k < N; k++) full[k] = full[k - 1] + (x[k] - x[k - 1]) * (grade ? gradeFactor((grade[k] + grade[k - 1]) / 2) : 1);
  if (sport === 'run' && raw.timed && gain / total > 0.008 && total > 1500) {
    const cut = Array.from({ length: Math.floor(total / 250) }, (_, i) => { const a = i * 250; return [span(M, a, a + 250), onGrid(full, a + 250) - onGrid(full, a)]; });
    const vary = f => { const p = cut.map(([t, q]) => t / (250 + f * (q - 250))); return sd(p) / mean(p); };
    const tries = [1, 0.9, 0.8, 0.7, 0.6, 0.5, 0.4, 0.3, 0].map(f => [f, vary(f)]), low = Math.min(...tries.map(v => v[1]));
    fit = tries.find(v => v[1] <= low * 1.04)[0];
    if (!fit) notes.push(tx('這份檔案的坡度和配速對不起來，可能是高度雜訊，也可能是上坡照樣衝。講評直接用實際配速比較，沒有換算坡度。', 'Grade and pace don’t match in this file. It could be elevation noise, or you pushed the climbs. The review compares actual pace, with no hill adjustment.'));
  }
  const hilly = fit > 0;
  for (let k = 1; k < N; k++) Q[k] = x[k] + fit * (full[k] - x[k]);

  const A = {
    name: raw.name || tx('未命名活動', 'Untitled activity'), sport, timed: raw.timed, notes, points: P, move,
    start: raw.timed ? P[0].t : null, total, moving: M[n - 1], elapsed: T[n - 1], gain, loss, hilly,
    D, x, g, pos, E, grade,
    pace: (a, b) => span(M, a, b) / ((b - a) / 1000),                                   // 秒／公里
    effort: (a, b) => span(M, a, b) / ((onGrid(Q, b) - onGrid(Q, a)) / 1000),           // 換算成平路的配速
    flat: (a, b) => onGrid(Q, b) - onGrid(Q, a), flatFull: (a, b) => onGrid(full, b) - onGrid(full, a),
    time: (a, b) => span(M, a, b), clock: (a, b) => span(T, a, b),
    hr: (a = 0, b = total) => avg(HI, HT, a, b), cad: (a = 0, b = total) => avg(CI, CT, a, b, 0.4), pwr: (a = 0, b = total) => avg(WI, WT, a, b),
    climb: (a, b) => (up ? onGrid(up, b) - onGrid(up, a) : null), drop: (a, b) => (down ? onGrid(down, b) - onGrid(down, a) : null),
  };
  const hrs = P.filter((p, i) => move[i] && p.hr !== null).map(p => p.hr);
  A.hasHr = hrs.length > n * 0.5; A.hrMax = A.hasHr ? hrs.reduce((a, b) => Math.max(a, b)) : null;
  A.hasCad = A.cad() !== null;

  // 圖表用的平滑線：以距離為準做高斯平滑，避免單一個怪點把整段拉成方塊
  const soft = a => smoothLine(a, Math.max(1, Math.max(S.smooth, total * 0.006) / g)), cell = arr => x.map((d, k) => at(arr, Math.min(total, d + g / 2)) - at(arr, Math.max(0, d - g / 2)));
  const ratio = (a, b, k = 1) => { const p = soft(a), q = soft(b); return p.map((v, i) => (q[i] > 1e-6 ? v / q[i] * k : null)); };
  const wide = x.map(d => Math.min(total, d + g / 2) - Math.max(0, d - g / 2));
  A.paceLine = raw.timed ? ratio(cell(M), wide, 1000) : null;
  A.hrLine = A.hasHr ? ratio(cell(HI), cell(HT)) : null;
  A.cadLine = A.hasCad ? ratio(cell(CI), cell(CT)) : null;

  // 停留點
  A.stops = [];
  for (let i = 1; i < n; i++) if (!move[i]) {
    const s = A.stops[A.stops.length - 1];
    if (s && D[i] - s.at < 30) s.sec += dt[i]; else A.stops.push({ at: D[i], sec: dt[i], lat: P[i].lat, lon: P[i].lon });
  }
  A.stops = A.stops.filter(s => s.sec >= S.minStop);
  A.rest = A.elapsed - A.moving;

  // 最快的一段（含停留時間，和手錶、Strava 的算法一致）
  A.best = [];
  if (raw.timed) {
    const clock = x.map(d => at(T, d));
    const km = v => [v * 1000, tx(`${v} 公里`, `${v} km`)];
    const marks = sport === 'run' ? [km(1), km(5), km(10), [21097.5, tx('半馬', 'half marathon')], [42195, tx('全馬', 'marathon')]] : (sport === 'ride' ? [5, 10, 20, 40, 100] : [1, 5, 10]).map(km);
    for (const [d, label] of marks) {
      if (total < d) break;
      const w = Math.floor(d / g); let bestT = Infinity, bestA = 0;
      for (let k = 0; k + w < N; k++) { const t = (clock[k + w] - clock[k]) * d / (w * g); if (t < bestT) { bestT = t; bestA = x[k]; } }
      if (bestT < Infinity) A.best.push({ label, dist: d, sec: bestT, from: bestA });
    }
  }
  return A;
}

/* 每 len 公尺一段 */
function splitsOf(A, len) {
  const out = [];
  for (let a = 0, i = 1; a < A.total - 1; a += len, i++) {
    const b = Math.min(a + len, A.total), full = b - a > len * 0.985;
    if (!full && b - a < len * 0.05) break;
    out.push({
      i, a, b, full, dist: b - a, sec: A.timed ? A.time(a, b) : null, pace: A.timed ? A.pace(a, b) : null, effort: A.timed ? A.effort(a, b) : null,
      hr: A.hr(a, b), cad: A.cad(a, b), pwr: A.pwr(a, b), up: A.climb(a, b), down: A.drop(a, b),
      stop: sum(A.stops.filter(s => s.at >= a && (s.at < b || b === A.total)).map(s => s.sec)),
    });
  }
  return out;
}
