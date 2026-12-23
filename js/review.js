/* ================================================================
   4. 講評：從數字找出這趟最值得講的事，和下次要改什麼
      每句話都是 tx('中文', 'English') 一對；標題用 H(...)，標題字型只收錄 H 裡的字。
   ================================================================ */
const H = tx;
const fmtPace = s => { if (!ok(s)) return '–'; s = Math.round(s); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
const fmtTime = s => { if (!ok(s)) return '–'; s = Math.round(s); const h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60, c = String(s % 60).padStart(2, '0'); return h ? `${h}:${String(m).padStart(2, '0')}:${c}` : `${m}:${c}`; };
const fmtDur = s => {
  s = Math.round(s);
  const h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60;
  if (s < 60) return tx(`${s} 秒`, `${s} s`);
  if (h) return tx(`${h} 小時${m ? ` ${m} 分` : ''}`, `${h} h${m ? ` ${m} min` : ''}`);
  if (s % 60 && s < 600) return tx(`${m} 分 ${s % 60} 秒`, `${m} min ${s % 60} s`);
  return tx(`${Math.round(s / 60)} 分鐘`, `${Math.round(s / 60)} min`);
};
const fmtKm = (d, n = 1) => (d / 1000).toFixed(n).replace(/\.0+$/, '');
const fmtKph = s => (3600 / s).toFixed(1);
const gap = (a, b) => Math.round(a) - Math.round(b);        // 用畫面上看到的整數秒相減，讀者自己算會一樣
const distText = d => (d < 1000 ? tx(`${Math.round(d)} 公尺`, `${Math.round(d)} m`) : tx(`${fmtKm(d)} 公里`, `${fmtKm(d)} km`));
const pct = v => Math.abs(v).toFixed(1).replace(/\.0$/, '');
const signed = v => `${v < 0 && pct(v) !== '0' ? '−' : ''}${pct(v)}%`;      // 會有正負的百分比
const times = n => (n === 1 ? 'once' : n === 2 ? 'twice' : `${n} times`);
const upper = s => s[0].toUpperCase() + s.slice(1);
/* 快幾秒、慢幾秒。zh = [前綴, 和誰一樣快]，en = [前綴, 後綴, 一樣快時整句] */
const versus = (sec, zh, en) => {
  const r = Math.round(Math.abs(sec));
  return r < 1 ? tx(`和${zh[1]}一樣快`, en[2]) : tx(`${zh[0]}${sec > 0 ? '快' : '慢'} ${r} 秒`, `${en[0]}${r} s/km ${sec > 0 ? 'faster' : 'slower'}${en[1]}`);
};

/* --- 跑步共用的數字 --- */
function runNumbers(A) {
  // 走路的段落（換算平路後還是明顯慢很多；有步頻的話，步頻也要降下來才算）
  const full = A.total, cut = clamp(full / 20, 200, 1000), usual = quantile(Array.from({ length: Math.floor(full / cut) }, (_, i) => A.effort(i * cut, (i + 1) * cut)), 0.4);
  const beat = A.cadLine && quantile(A.cadLine.filter(ok), 0.7) * 0.88;
  let walks = [], w = null;
  A.x.forEach((d, i) => {
    const slow = A.effort(Math.max(0, d - 20), Math.min(full, d + 20)) > Math.max(465, usual * 1.45);
    if (slow && !w) w = { from: d, to: d }; else if (slow) w.to = d;
    if (w && (!slow || i === A.x.length - 1)) { if (!(beat && A.cad(w.from, w.to) >= beat)) walks.push(w); w = null; }
  });
  // 開頭和最後的走路是暖身、收操（跑步機剛啟動時也是）。講評只看中間跑的那段，從 s 到 z
  let s = 0, z = full;
  if (walks[0]?.from < 30) s = walks[0].to;
  if (walks.length && walks[walks.length - 1].to > full - 30) z = walks[walks.length - 1].from;
  if (z - s < Math.max(800, full * 0.4)) { s = 0; z = full; }
  walks = walks.filter(q => q.to - q.from > 40 && q.from >= s && q.to <= z);

  const T = z - s, L = T >= 6000 ? clamp(Math.round(T / 10000) * 1000, 1000, 5000) : Math.max(200, Math.round(T * 0.15 / 100) * 100), m = { L, s, z };
  // 走得夠長才算暖身、收操：平均和下次的目標都不算進去。跑步機只要設時速，所以皮帶剛啟動的那一小段也不算
  m.from = s >= 150 || A.indoor ? s : 0; m.to = full - z >= 150 || A.indoor ? z : full;
  m.ran = m.to - m.from; m.pace = A.pace(0, full); m.main = A.pace(m.from, m.to);
  m.base = A.effort(s + T * 0.15, s + T * 0.75);
  m.first = A.effort(s, s + L); m.startSec = gap(m.base, m.first); m.startPct = (1 - m.first / m.base) * 100;
  m.last = A.effort(z - L, z); m.endSec = gap(m.base, m.last); m.endPct = (1 - m.last / m.base) * 100;
  m.h1 = A.effort(s, s + T / 2); m.h2 = A.effort(s + T / 2, z); m.halfSec = gap(m.h2, m.h1); m.halfPct = (m.h2 / m.h1 - 1) * 100;
  if (walks.length) m.walk = { n: walks.length, at: walks[0].from, dist: sum(walks.map(q => q.to - q.from)), sec: sum(walks.map(q => A.time(q.from, q.to))) };

  // 切成小段看起伏（走路的段落不算）；先扣掉整體越來越快或越來越慢的趨勢，才不會重複計算
  const len = clamp(T / 20, 200, 1000), n = Math.floor(T / len), e = Array.from({ length: n }, (_, i) => A.effort(s + i * len, s + (i + 1) * len));
  let r = e.map((v, i) => [i, v]).filter(([i]) => !walks.some(q => Math.min(q.to, s + (i + 1) * len) - Math.max(q.from, s + i * len) > len * 0.2));
  if (r.length < 4) r = e.map((v, i) => [i, v]);
  const mx = mean(r.map(q => q[0])), me = mean(r.map(q => q[1])), k = sum(r.map(([i, v]) => (i - mx) * (v - me))) / (sum(r.map(([i]) => (i - mx) ** 2)) || 1);
  m.block = Math.round(len / 50) * 50; m.cv = sd(r.map(([i, v]) => v - me - k * (i - mx))) / me * 100;
  m.quick = r.reduce((a, q) => Math.min(a, q[1]), Infinity); m.slow = r.reduce((a, q) => Math.max(a, q[1]), 0);

  // 從哪裡開始掉速：找前後平均差最多的那一點
  let best = 0; const s0 = Math.ceil(n * 0.1); m.fade = null;
  for (let j = Math.ceil(n * 0.3); j <= Math.floor(n * 0.88); j++) {
    const a = e.slice(s0, j), b = e.slice(j); if (a.length < 2 || b.length < 2) continue;
    const d = mean(b) - mean(a), w = d * Math.sqrt(a.length * b.length / (a.length + b.length));
    if (w > best) { best = w; m.fade = { at: s + j * len, before: mean(a), after: mean(b), sec: gap(mean(b), mean(a)), pct: d / mean(a) * 100, cost: d * (T - j * len) / 1000 }; }
  }

  // 心率漂移：每一下心跳換到多少速度，前後半差多少。前 5 分鐘心率還在爬升，不算
  if (A.hasHr && A.time(s, z) >= 1500) {
    let d0 = s; while (A.time(s, d0) < 300) d0 += 50;
    const mid = (d0 + z) / 2, h1 = A.hr(d0, mid), h2 = A.hr(mid, z);
    if (h1 && h2) { m.drift = (1 - (A.effort(d0, mid) * h1) / (A.effort(mid, z) * h2)) * 100; m.hrRise = h2 - h1; }
  }
  const part = m.from >= 150 || full - m.to >= 150;                                // 沒有扣掉暖身收操，就用全程的平均，才會和上面的大數字一樣
  if (A.hasHr) m.hr = (part && A.hr(s, z)) || A.hr();
  if (A.hasCad) {
    m.cad = (part && A.cad(s, z)) || A.cad(); m.cad1 = A.cad(s + L, s + T / 2); m.cad2 = A.cad(s + T * 0.75, z);
    const step = (a, b, c) => 60000 / A.pace(a, b) / c;
    m.step = step(s, z, m.cad);
    if (m.cad1 && m.cad2) { m.step1 = step(s + L, s + T / 2, m.cad1); m.step2 = step(s + T * 0.75, z, m.cad2); m.cadDrop = (1 - m.cad2 / m.cad1) * 100; m.stepDrop = (1 - m.step2 / m.step1) * 100; }
  }
  if (A.hilly) {
    const q = { up: [0, 0], flat: [0, 0] };
    for (let i = 1; i < A.x.length; i++) {
      const gr = (A.grade[i] + A.grade[i - 1]) / 2, b = gr > 0.025 ? q.up : Math.abs(gr) < 0.012 ? q.flat : null;
      if (b) { b[0] += A.flatFull(A.x[i - 1], A.x[i]); b[1] += A.time(A.x[i - 1], A.x[i]); }
    }
    if (q.up[0] > Math.max(400, T * 0.05) && q.flat[0] > T * 0.12) { m.upPace = q.up[1] / q.up[0] * 1000; m.flatPace = q.flat[1] / q.flat[0] * 1000; m.hillPct = (m.flatPace - m.upPace) / m.flatPace * 100; }
  }
  m.stopPct = A.restPct;
  return m;
}

/* --- 找間歇：快慢兩群速度差得夠開，而且快的段落長度差不多、重複至少三次 --- */
function findReps(A) {
  const v = A.x.map(d => A.effort(Math.max(0, d - 30), Math.min(A.total, d + 30)));   // 每公里幾秒，越小越快
  let fast = quantile(v, 0.2), slow = quantile(v, 0.8);
  for (let r = 0; r < 25; r++) { const cut = (fast + slow) / 2, a = v.filter(s => s < cut), b = v.filter(s => s >= cut); if (!a.length || !b.length) return null; fast = mean(a); slow = mean(b); }
  if (slow / fast < 1.2) return null;
  const on = slow - (slow - fast) * 0.55, off = slow - (slow - fast) * 0.45, all = []; let s = null;
  v.forEach((q, i) => { if (s === null && q <= on) s = i; else if (s !== null && (q > off || i === v.length - 1)) { all.push([A.x[s], A.x[i]]); s = null; } });
  const long = all.filter(([a, b]) => b - a >= 120 && A.time(a, b) >= 25);
  if (long.length < 3) return null;
  const typical = quantile(long.map(([a, b]) => b - a), 0.5), reps = long.filter(([a, b]) => b - a > typical * 0.6 && b - a < typical * 1.7);
  if (reps.length < 3 || reps.length < long.length * 0.65 || typical > A.total * 0.3) return null;
  if (A.grade && A.gain / A.total > 0.006) {        // 快的剛好都在下坡、慢的都在上坡：那是地形，不是間歇
    const slope = (a, b) => mean(A.grade.filter((_, i) => A.x[i] >= a && A.x[i] <= b));
    if (mean(reps.map(([a, b]) => slope(a, b))) < -0.012 && mean(reps.slice(1).map(([a], i) => slope(reps[i][1], a))) > 0.012) return null;
  }
  return reps.map(([a, b], i) => ({ i: i + 1, a, b, dist: b - a, sec: A.time(a, b), pace: A.pace(a, b), effort: A.effort(a, b), hr: A.hr(a, b), restSec: i + 1 < reps.length ? A.clock(b, reps[i + 1][0]) : null, restPace: i + 1 < reps.length ? A.pace(b, reps[i + 1][0]) : null }));
}

/* --- 檢查項目：value 給人看，at/zone 給刻度尺畫（0–1） --- */
const ruler = (v, lo, hi, a, b) => ({ at: clamp((v - lo) / (hi - lo), 0, 1), zone: [clamp((a - lo) / (hi - lo), 0, 1), clamp((b - lo) / (hi - lo), 0, 1)] });
const grade3 = (v, good, mid) => (v <= good ? 'good' : v <= mid ? 'mid' : 'bad');

function stopCheck(A, limit) {
  const n = A.stops.length, p = A.restPct, top = [...A.stops].sort((a, b) => b.sec - a.sec)[0];
  return { key: 'stop', label: tx('停留', 'Stops'), level: grade3(p, limit, limit * 2.5), ...ruler(p, 0, limit * 5, 0, limit),
    value: n ? tx(`${n} 次，共 ${fmtDur(A.rest)}`, `${n > 1 ? `${n} stops` : '1 stop'}, ${fmtDur(A.rest)}`) : tx('沒有停', 'None'),
    note: n ? tx(`最久的一次在 ${fmtKm(top.at)} 公里處，${fmtDur(top.sec)}`, `Longest: ${fmtDur(top.sec)}, at ${fmtKm(top.at)} km`) : tx('從頭到尾連續完成', 'Kept moving from start to finish') };
}
const driftCheck = m => ({ key: 'drift', label: tx('心率漂移', 'HR drift'), value: signed(m.drift), level: grade3(m.drift, 5, 8), ...ruler(m.drift, -3, 13, -3, 5),
  note: m.drift > 0.5 ? tx(`同樣一下心跳，後半跑出來的速度少了 ${pct(m.drift)}%`, `Per heartbeat, the second half was ${pct(m.drift)}% slower`) : tx('後半的效率和前半一樣好', 'Second half as efficient as the first') });

function runReview(A, purpose, maxHr, target) {
  const m = runNumbers(A), T = m.ran, time = A.time(m.from, m.to), f = m.fade, race = purpose === 'race', faded = f && f.pct >= 3 && m.halfPct >= 1.5;
  // 跑步機是設時速的，所以室內的建議都附上 km/h
  const tm = A.indoor, kmh = p => `${fmtKph(p)} km/h`, dial = p => (tm ? tx(`${fmtPace(p)}（${kmh(p)}）`, `${fmtPace(p)} (${kmh(p)})`) : fmtPace(p)), about = p => tx(`${dial(p)}${tm ? '' : ' '}左右`, `about ${dial(p)}`);
  const first = tx(m.L === 1000 ? '第 1 公里' : m.L > 1000 ? `前 ${m.L / 1000} 公里` : `開頭 ${m.L} 公尺`, m.L === 1000 ? 'first km' : `first ${distText(m.L)}`);
  const tail = tx(m.L >= 1000 ? `最後 ${m.L / 1000} 公里` : `最後 ${m.L} 公尺`, m.L === 1000 ? 'last km' : `last ${distText(m.L)}`);
  const halves = tx(`前半 ${fmtPace(m.h1)}，後半 ${fmtPace(m.h2)}`, `First half ${fmtPace(m.h1)}, second half ${fmtPace(m.h2)}`);
  const every = m.block === 1000 ? 'km' : distText(m.block);
  const checks = [], lead = [], good = [], tips = [], notes = [];
  const warm = m.from >= 150, cool = A.total - m.to >= 150, ran = fmtKm(T, 2), list = (a, and) => a.filter(Boolean).join(and);
  if (warm || cool) {
    const w = fmtKm(m.from, 2), c = fmtKm(A.total - m.to, 2);
    notes.push(tx(`${list([warm && `開頭 ${w} 公里`, cool && `最後 ${c} 公里`], '和')}是走路，當成${list([warm && '暖身', cool && '收操'], '和')}，講評只看跑的 ${ran} 公里。`,
      `The ${list([warm && `first ${w} km`, cool && `last ${c} km`], ' and ')} ${warm && cool ? 'were' : 'was'} walking, treated as ${list([warm && 'warm-up', cool && 'cool-down'], ' and ')}. The review covers the ${ran} km you ran.`));
    lead.push(tx(`跑的 ${ran} 公里平均 ${dial(m.main)}。`, `The ${ran} km you ran averaged ${dial(m.main)}.`));
  } else if (tm && fmtPace(m.main) !== fmtPace(m.pace)) {
    const sec = Math.round(A.time(0, m.from) + A.time(m.to, A.total)), what = tx(list([m.from > 0 && '啟動', m.to < A.total && '停下來'], '和'), list([m.from > 0 && 'starting', m.to < A.total && 'stopping'], ' and '));
    lead.push(tx(`扣掉皮帶${what}的 ${sec} 秒，平均是 ${dial(m.main)}。`, `Leaving out ${sec} s of the belt ${what}, you averaged ${dial(m.main)}.`));
  }

  /* 檢查表 */
  if (ok(m.hr) && maxHr) {
    const p = m.hr / maxHr * 100, [a, b] = race ? [80, 95] : [60, 78];
    checks.push({ key: 'load', label: tx('強度', 'Intensity'), level: p > b ? (p > b + 6 ? 'bad' : 'mid') : p < a ? 'mid' : 'good', ...ruler(p, 50, 100, a, b),
      value: tx(`最大心率的 ${Math.round(p)}%`, `${Math.round(p)}% of max HR`),
      note: tx(`平均心率 ${Math.round(m.hr)}，${race ? '拚速度' : '輕鬆跑'}大約落在 ${a}–${b}%`, `Average HR ${Math.round(m.hr)}; ${race ? 'hard' : 'easy'} runs usually sit at ${a}–${b}%`) });
  }
  checks.push({ key: 'start', label: tx('起步', 'Start'), level: grade3(m.startPct, 3, 5), ...ruler(m.startPct, -12, 12, -12, 3),
    value: versus(m.startSec, ['比中段每公里', '中段'], ['', ' than mid-run', 'Same pace as mid-run']), note: tx(`${first} ${fmtPace(m.first)}，中段 ${fmtPace(m.base)}`, `${upper(first)} ${fmtPace(m.first)}, mid-run ${fmtPace(m.base)}`) });
  checks.push({ key: 'half', label: tx('前後半', 'Halves'), level: grade3(m.halfPct, 2, 5), ...ruler(m.halfPct, -8, 10, -8, 2),
    value: versus(-m.halfSec, ['後半每公里', '前半'], ['Second half ', '', 'Same pace in both halves']), note: halves });
  checks.push({ key: 'even', label: tx('配速起伏', 'Steadiness'), value: `±${pct(m.cv)}%`, level: grade3(m.cv, 4, 7), ...ruler(m.cv, 0, 12, 0, 4),
    note: tx(`每 ${distText(m.block)}看一次，最快 ${fmtPace(m.quick)}，最慢 ${fmtPace(m.slow)}`, `Every ${every}: fastest ${fmtPace(m.quick)}, slowest ${fmtPace(m.slow)}`) });
  if (ok(m.drift)) checks.push(driftCheck(m));
  if (ok(m.cad)) checks.push({ key: 'cad', label: tx('步頻', 'Cadence'), level: m.cad >= 160 && !(m.cadDrop > 4) ? 'good' : 'mid', ...ruler(m.cad, 140, 200, 160, 190),
    value: tx(`每分鐘 ${Math.round(m.cad)} 步`, `${Math.round(m.cad)} steps/min`),
    note: tx(`步幅 ${m.step.toFixed(2)} 公尺${m.cadDrop > 1.5 ? `，最後四分之一少了 ${Math.round(m.cad1 - m.cad2)} 步` : '，後段沒有掉'}`, `Stride ${m.step.toFixed(2)} m, ${m.cadDrop > 1.5 ? `down ${Math.round(m.cad1 - m.cad2)} steps in the last quarter` : 'held to the end'}`) });
  if (ok(m.hillPct)) checks.push({ key: 'hill', label: tx('上坡出力', 'Climbs'), level: m.hillPct > 9 ? 'bad' : m.hillPct > 4 || m.hillPct < -10 ? 'mid' : 'good', ...ruler(m.hillPct, -18, 18, -10, 4),
    value: Math.abs(m.hillPct) < 1 ? tx('和平路一樣', 'Same effort as the flat') : tx(`比平路${m.hillPct > 0 ? '多' : '少'} ${pct(m.hillPct)}%`, `${pct(m.hillPct)}% ${m.hillPct > 0 ? 'harder' : 'easier'} than the flat`),
    note: tx(`上坡換算成平路是 ${fmtPace(m.upPace)}，平路段 ${fmtPace(m.flatPace)}`, `Climbs adjust to ${fmtPace(m.upPace)}, flat parts ${fmtPace(m.flatPace)}`) });
  checks.push(stopCheck(A, 3));

  /* 做得好的 */
  if (!A.stops.length && A.moving > 1200) good.push(tx('全程沒有停下來', 'you never stopped'));
  if (ok(m.cadDrop) && Math.abs(m.cadDrop) < 1.5) good.push(tx(`步頻從頭到尾都在 ${Math.round(m.cad)} 左右`, `cadence held around ${Math.round(m.cad)} throughout`));
  if (faded && f.after - m.last > 5) good.push(tx(`${tail}還能拉回 ${fmtPace(m.last)}`, `you pulled the ${tail} back to ${fmtPace(m.last)}`));
  if (m.startPct > -8 && m.startPct <= 2) good.push(tx('起步有忍住', 'you held back at the start'));
  if (m.cv <= 3 && !faded && m.startPct < 4) good.push(tx('每一段的速度都很接近', 'every section was close in pace'));

  /* 標題與說明 */
  let headline, kind; const drop = Math.round(m.halfSec);
  if (race) {
    if (m.startPct >= 4 && m.halfPct >= 1.5) {
      kind = 'hot'; headline = H(`開頭太快，後半每公里慢了 ${drop} 秒`, `Went out too fast, second half ${drop} s/km slower`);
      lead.push(tx(`${first}跑 ${fmtPace(m.first)}，比中段快 ${m.startSec} 秒。`, `You ran the ${first} at ${fmtPace(m.first)}, ${m.startSec} s/km faster than mid-run.`));
      if (faded) lead.push(tx(`過了 ${fmtKm(f.at)} 公里配速往下掉，和掉速前比，總共多花 ${fmtDur(f.cost)}。`, `After ${fmtKm(f.at)} km the pace slipped, which cost ${fmtDur(f.cost)} compared with before.`));
    } else if (faded) {
      kind = 'fade'; headline = H(`前 ${fmtKm(f.at)} 公里穩，之後每公里慢 ${f.sec} 秒`, `Steady for ${fmtKm(f.at)} km, then ${f.sec} s/km slower`);
      lead.push(tx(`掉速前平均 ${fmtPace(f.before)}，之後 ${fmtPace(f.after)}，總共多花 ${fmtDur(f.cost)}。`, `You averaged ${fmtPace(f.before)} before it slipped and ${fmtPace(f.after)} after, which cost ${fmtDur(f.cost)} in total.`));
    } else if (m.cv > 6) {
      kind = 'rough'; headline = H(`配速忽快忽慢，最多差 ${gap(m.slow, m.quick)} 秒`, `Uneven pace, up to ${gap(m.slow, m.quick)} s/km apart`);
      lead.push(tx(`每 ${distText(m.block)}拆開看，最快 ${fmtPace(m.quick)}，最慢 ${fmtPace(m.slow)}。平均速度一樣，忽快忽慢會比等速跑更累。`, `Split into ${distText(m.block)} blocks, the fastest was ${fmtPace(m.quick)} and the slowest ${fmtPace(m.slow)}. At the same average, surging is more tiring than running steady.`));
    } else if (m.endPct >= 6 && m.halfPct < 1) {
      kind = 'kick'; headline = H(`${tail}快了 ${m.endSec} 秒，前面還能再快一點`, `${upper(tail)} ${m.endSec} s/km faster, so you had more to give earlier`);
      lead.push(tx(`${tail}跑 ${fmtPace(m.last)}，中段是 ${fmtPace(m.base)}。快到終點還能加這麼多，代表體力留太多。`, `You ran the ${tail} at ${fmtPace(m.last)}, against ${fmtPace(m.base)} mid-run. Speeding up that much at the end means you kept too much in reserve.`));
    } else if (m.halfPct <= -1.5) {
      kind = 'build'; headline = H(`越跑越快，後半每公里快了 ${-drop} 秒`, `Faster as you went, second half ${-drop} s/km quicker`);
      lead.push(tx(`${halves}。前面有忍住，後面才加得上去。`, `${halves}. Holding back early is what let you speed up later.`));
    } else if (m.halfPct > 2.2) {
      kind = 'soft'; headline = H(`後半稍微掉速，每公里慢 ${drop} 秒`, `Eased off slightly, second half ${drop} s/km slower`);
      lead.push(tx(`${halves}。差距不大，配速再收一點就能跑平均。`, `${halves}. The gap is small. Start a touch slower and it evens out.`));
    } else {
      kind = 'even'; headline = drop ? H(`配速很平均，前後半只差 ${Math.abs(drop)} 秒`, `Very even pacing, halves only ${Math.abs(drop)} s/km apart`) : H('配速很平均，前後半一樣快', 'Very even pacing, both halves the same');
      lead.push(tx(`${halves}，中間的起伏只有 ${pct(m.cv)}%。`, `${halves}, with only ${pct(m.cv)}% variation along the way.`));
    }
  } else {
    const p = ok(m.hr) && maxHr ? m.hr / maxHr * 100 : null;
    if (p > 78) {
      kind = 'hard'; headline = H('以輕鬆跑來說，這趟太用力了', 'Too hard for an easy run');
      lead.push(tx(`平均心率 ${Math.round(m.hr)}，是最大心率的 ${Math.round(p)}%。輕鬆跑抓在 78% 以下，身體才來得及恢復。`, `Average heart rate was ${Math.round(m.hr)}, ${Math.round(p)}% of your max. Keep easy runs under 78% so your body can recover.`));
    } else if (m.drift > 6) {
      kind = 'hard'; headline = H('後段心率一直往上飄，速度還可以再放慢', 'Heart rate kept climbing, so slow down more');
      lead.push(tx(`配速 ${fmtPace(m.main)}，後半心率比前半高 ${Math.max(0, Math.round(m.hrRise))} 下。`, `At ${fmtPace(m.main)}, heart rate was ${Math.max(0, Math.round(m.hrRise))} bpm higher in the second half.`));
    } else if (m.halfPct > 4) {
      kind = 'hard'; headline = H(`輕鬆跑也掉速了，後半每公里慢 ${drop} 秒`, `You faded on an easy run, second half ${drop} s/km slower`);
      lead.push(tx(`${halves}，一開始的速度對輕鬆跑來說太快。`, `${halves}. The opening pace was too quick for an easy run.`));
    } else {
      kind = 'easy'; headline = ok(m.hr) ? H('強度抓得剛好，這趟輕鬆跑有達到目的', 'Right effort, this easy run did its job') : H('步調平穩，是一趟穩定的輕鬆跑', 'Steady all the way, a solid easy run');
      lead.push(warm || cool ? tx(`前後半只差 ${Math.abs(drop)} 秒。`, `The halves were ${Math.abs(drop)} s/km apart.`) : tx(`全程平均 ${fmtPace(m.main)}，前後半差 ${Math.abs(drop)} 秒。`, `You averaged ${fmtPace(m.main)}, with ${Math.abs(drop)} s/km between the halves.`));
    }
  }
  if (m.walk) {
    const w = m.walk, dist = Math.round(w.dist / 10) * 10;
    lead.push(tx(`中間有${w.n > 1 ? ` ${w.n} 段` : '一段'}改用走的，共 ${dist} 公尺、${fmtDur(w.sec)}${w.n > 1 ? '，第一次' : '，'}在 ${fmtKm(w.at)} 公里。`, `You walked ${times(w.n)}, ${dist} m and ${fmtDur(w.sec)} in all, ${w.n > 1 ? 'first ' : ''}at ${fmtKm(w.at)} km.`));
  }
  if (A.hilly) lead.push(tx(`這條路線爬升 ${Math.round(A.gain)} 公尺，上面的配速都換算成平路來比。`, `The route climbs ${Math.round(A.gain)} m, so the paces above are adjusted to flat ground.`));
  if (ok(m.drift) && race) {
    const d = signed(m.drift);
    if (m.drift > 8) lead.push(m.hrRise >= 2 ? tx(`後半心率比前半高 ${Math.round(m.hrRise)} 下，漂移 ${d}，這個速度超過目前耐力能穩住的範圍。`, `Heart rate was ${Math.round(m.hrRise)} bpm higher in the second half (${d} drift). For now this pace is more than your endurance can hold steady.`)
      : tx(`後半速度變慢，心率卻沒有跟著降，漂移 ${d}，耐力是目前的瓶頸。`, `You slowed in the second half but heart rate didn’t come down with it (${d} drift). Endurance is what limits you now.`));
    else if (m.drift > 5) lead.push(tx(`心率漂移 ${d}，比 5% 的參考值高一點，後段開始吃力。`, `Heart rate drift was ${d}, a little over the 5% guideline, so the later part was getting hard.`));
    else lead.push(faded ? tx(`心率漂移只有 ${d}，心肺還撐得住，掉速比較像是腿先累了。`, `Heart rate drift was only ${d}. Your heart and lungs were coping, so tired legs are the likelier cause.`)
      : tx(`心率漂移 ${d}，在 5% 以內，這個速度你控制得住。`, `Heart rate drift was ${d}, inside the 5% guideline. You have this pace under control.`));
  }
  if (good.length) lead.push(tx(`做得好的是${good.slice(0, 2).join('，')}。`, `What went well: ${good.slice(0, 2).join(', and ')}.`));

  /* 下次的目標配速 */
  const plan = race ? racePlan(A, m, kind, target) : easyPlan(A, m, maxHr, kind, target);

  /* 下次要做的事：依照影響大小排序，最多三件 */
  const tip = (score, key, title, why, how, goal = null) => tips.push({ score, key, title, why, how, goal });
  const goal = (k, name, limit, unit = '%') => ({ k, name, ...limit, unit });
  const paceName = fmtPace(m.main) === fmtPace(m.pace) ? tx('平均配速', 'Average pace') : tx('跑起來的配速', 'Pace while running');       // 有扣掉走路的部分，就不能叫平均
  const slowMin = clamp(Math.round(time / 60 * 1.2 / 5) * 5, 40, 100), easyHr = maxHr ? Math.round(maxHr * 0.76) : null;
  if (race) {
    if (m.startPct > 3) {
      const p = plan.parts[0], len = p.to - p.from, calm = T < 6000 ? 3 : 10, now = fmtPace(A.pace(m.s, m.s + m.L));
      tip(6 + clamp(m.startPct, 0, 6) + clamp(m.halfPct, 0, 5), 'start',
        tm ? H(`前 ${distText(len)}設 ${kmh(p.pace)}，不要更快`, `Set ${kmh(p.pace)} for the first ${len === 1000 ? 'km' : distText(len)}, no faster`)
          : H(`前 ${distText(len)}跑 ${fmtPace(p.pace)}，不要更快`, `Run the first ${len === 1000 ? 'km' : distText(len)} at ${fmtPace(p.pace)}, no faster`),
        m.halfPct > 1 ? tx(`這次${first}就跑到 ${now}，後面掉速有一部分是這裡先透支的。`, `You ran the ${first} at ${now} this time. Part of the later slowdown comes from that.`)
          : tx(`這次${first}就跑到 ${now}，比後來的速度快，一開始先多花了力氣。`, `You ran the ${first} at ${now} this time, quicker than you settled into, so you spent energy early.`),
        tm ? tx(`開跑就設這個速度。前 ${calm} 分鐘覺得太慢，也先別加。`, `Set it from the start and leave it for ${calm} minutes, even if it feels slow.`)
          : tx(`起跑後只看單圈配速。前 ${calm} 分鐘覺得好像太慢，就是對的。`, `Watch lap pace only. If the first ${calm} minutes feel too slow, you’re doing it right.`),
        goal('startPct', tx('起步比中段快', 'Start faster than mid-run'), { max: 3 }));
    }
    if (faded) {
      const late = tx('後段掉速', 'Late fade');
      if (time > 5400 && (f.at - m.s) / T > 0.55) tip(5 + clamp(f.pct, 0, 8), 'fuel',
        H('提早補給，不要等到累', 'Fuel early, before you feel tired'),
        tx(`出發 ${fmtDur(A.clock(0, f.at))}後開始掉速，時間點很像體內的糖分用得差不多了。`, `You started to fade ${fmtDur(A.clock(0, f.at))} in, about when stored carbs run low.`),
        tx('出發 40 分鐘吃第一包能量膠，之後每 30–40 分鐘一包，配幾口水。', 'Take the first gel at 40 minutes, then one every 30–40 minutes with a few sips of water.'),
        goal('fadePct', late, { max: 3 }));
      if (m.drift > 5) tip(4 + clamp(m.halfPct, 0, 6) + clamp(m.drift - 5, 0, 5), 'base',
        H(`每週跑一次 ${slowMin}–${slowMin + 15} 分鐘的慢跑`, `One ${slowMin}–${slowMin + 15} minute easy run every week`),
        tx(`掉速的時候心率沒有跟著降，漂移 ${pct(m.drift)}%，要先補的是耐力。`, `Heart rate didn’t drop when your pace did (${pct(m.drift)}% drift). Build endurance first.`),
        tx(`慢到能完整講完一句話，${easyHr ? `心率壓在 ${easyHr} 以下，` : ''}中途不加速。`, `Go slow enough to speak in full sentences${easyHr ? `, with heart rate under ${easyHr}` : ''}. Don’t speed up along the way.`),
        goal('drift', tx('心率漂移', 'HR drift'), { max: 5 }));
      const lost = Math.round(m.cad1 - m.cad2);
      if (m.stepDrop > 3 && m.stepDrop > m.cadDrop) tip(4 + clamp(m.stepDrop, 0, 6), 'hills',
        H('每週練一次上坡短跑', 'Short hill sprints once a week'),
        tx(`最後四分之一步頻${lost > 0 ? `只少 ${lost} 步` : '沒掉'}，步幅卻從 ${m.step1.toFixed(2)} 縮到 ${m.step2.toFixed(2)} 公尺，比較像是腿先沒力。`, `In the last quarter your cadence ${lost > 0 ? `fell by only ${lost}` : 'held'}, but your stride shrank from ${m.step1.toFixed(2)} to ${m.step2.toFixed(2)} m. That points to tired legs.`),
        tm ? tx('跑步機坡度設 4–6%，用八分力跑 20 秒、走 60–90 秒，做 6 趟。', 'Set the incline to 4–6%. Run 20 seconds at 80% effort, walk 60–90 seconds, and repeat 6 times.')
          : tx('找 60–80 公尺的緩坡，用八分力跑上去 6 趟，走下來當休息。', 'Find a gentle 60–80 m slope. Run up at 80% effort 6 times, and walk back down to recover.'),
        goal('stepDrop', tx('後段步幅縮短', 'Late stride loss'), { max: 3 }));
      else if (m.cadDrop > 3) tip(4 + clamp(m.cadDrop, 0, 6), 'rhythm',
        H(`後段守住步頻 ${Math.round(m.cad1)}`, `Hold ${Math.round(m.cad1)} steps/min to the end`),
        tx(`最後四分之一步頻從 ${Math.round(m.cad1)} 掉到 ${Math.round(m.cad2)}，是變慢的主因。`, `Cadence dropped from ${Math.round(m.cad1)} to ${Math.round(m.cad2)} in the last quarter, the main reason you slowed.`),
        tx('感覺變慢時，先把步子踩快一點、小一點，不要跨大步。', 'When you feel yourself slowing, take quicker, shorter steps instead of reaching forward.'),
        goal('cadDrop', tx('後段步頻下降', 'Late cadence loss'), { max: 3 }));
      if (!ok(m.drift) && !ok(m.cad)) tip(4 + clamp(m.halfPct, 0, 6), 'hold',
        H(`用平均配速撐過 ${fmtKm(f.at)} 公里`, `Hold your average pace past ${fmtKm(f.at)} km`),
        tx(`這次從這裡開始，每公里慢了 ${f.sec} 秒。`, `From there you ran ${f.sec} s/km slower this time.`),
        tx(`前面照目標配速跑，過了 ${fmtKm(f.at)} 公里再決定要不要加速。`, `Run at target pace first, and decide whether to push only after ${fmtKm(f.at)} km.`),
        goal('fadePct', late, { max: 3 }));
    }
    if (m.cv > 4) tip(1 + clamp((m.cv - 4) * 1.6, 0, 9), 'even',
      tm ? H('速度一次只調 0.2–0.5 km/h', 'Change the speed by only 0.2–0.5 km/h at a time') : H('看單圈平均配速，不追即時配速', 'Watch average lap pace, not live pace'),
      tx(`每 ${distText(m.block)}最快 ${fmtPace(m.quick)}、最慢 ${fmtPace(m.slow)}，起伏 ±${pct(m.cv)}%。`, `Measured every ${every}, your fastest was ${fmtPace(m.quick)} and slowest ${fmtPace(m.slow)}, a spread of ±${pct(m.cv)}%.`),
      tm ? tx('覺得輕鬆也先撐 1 公里再加。來回大調，平均沒有比較快，人卻比較累。', 'Even if it feels easy, hold for 1 km before going up. Big swings tire you out without raising the average.')
        : tx('和目標差超過 5 秒才調整，而且用 200 公尺慢慢調回來。', 'Correct only when you’re more than 5 s off target, and ease back over 200 m.'),
      goal('cv', tx('配速起伏', 'Pace variation'), { max: 4 }));
    if (kind === 'kick') { const from = fmtKm(Math.max(1, Math.round((m.s + T * 0.6) / 1000)) * 1000); tip(4 + clamp(m.endPct, 0, 8), 'earlier',
      H(`從 ${from} 公里就開始加速`, `Start picking it up from ${from} km`),
      tx(`${tail}比中段快 ${m.endSec} 秒，衝刺留太多。`, `The ${tail} was ${m.endSec} s/km faster than mid-run. That’s too much saved for the end.`),
      tm ? tx('過了那裡每公里加 0.1–0.2 km/h，最後 1 公里再加到底。', 'From there add 0.1–0.2 km/h every km, and give the rest in the last km.')
        : tx('過了那裡每公里快 3–5 秒，最後 1 公里再全力衝。', 'From there go 3–5 s/km faster, then give everything in the last km.'),
      goal('endPct', tx('最後衝刺比中段快', 'Finish faster than mid-run'), { max: 5 })); }
    if (m.hillPct > 4) tip(2 + clamp(m.hillPct * 0.7, 0, 8), 'climb',
      H('上坡看呼吸，不看配速', 'Climb by breathing, not by pace'),
      tx(`上坡換算成平路是 ${fmtPace(m.upPace)}，平路段只有 ${fmtPace(m.flatPace)}，上坡出力太多。`, `Your climbs adjust to ${fmtPace(m.upPace)}, against ${fmtPace(m.flatPace)} on the flat. You’re working too hard uphill.`),
      tx('進上坡就讓配速自然變慢、步子變小，過了坡頂再回到目標配速。', 'Let the pace drop and shorten your steps going up. Return to target pace after the top.'),
      goal('hillPct', tx('上坡比平路多出力', 'Extra effort uphill'), { max: 4 }));
    if (m.hillPct < -10) tip(2 + clamp(-m.hillPct * 0.3, 0, 5), 'climb',
      H('上坡可以再積極一點', 'Push the climbs a little more'),
      tx(`上坡換算成平路只有 ${fmtPace(m.upPace)}，比平路段的 ${fmtPace(m.flatPace)} 慢不少。`, `Your climbs adjust to only ${fmtPace(m.upPace)}, well off the ${fmtPace(m.flatPace)} you ran on the flat.`),
      tx('每週挑一段 2–3 分鐘的上坡跑 4 趟，出力和平路一樣就好。', 'Once a week, run a 2–3 minute climb 4 times at the same effort as on the flat.'),
      goal('hillPct', tx('上坡和平路的出力差', 'Uphill effort against the flat'), { min: -10 }));
  }
  if (m.walk) tip(9 + clamp(m.walk.sec / 60, 0, 6), 'walk',
    H('想走的時候，先放慢再撐 1 分鐘', 'Want to walk? Slow down and hold 1 more minute'),
    tx(`這次走了 ${fmtDur(m.walk.sec)}，第一次在 ${fmtKm(m.walk.at)} 公里。走路比慢跑慢得多，掉的時間大多在這裡。`, `You walked for ${fmtDur(m.walk.sec)}, first at ${fmtKm(m.walk.at)} km. Walking is much slower than jogging, so most of the lost time is here.`),
    tm ? tx('先把速度降 1 km/h，呼吸會緩下來。撐過 1 分鐘還是不行，再走。', 'Drop the speed by 1 km/h and let your breathing settle. If a minute doesn’t help, then walk.')
      : tx('每公里放慢 30–40 秒，呼吸會緩下來。撐過 1 分鐘還是不行，再走。', 'Drop 30–40 s/km and let your breathing settle. If a minute doesn’t help, then walk.'),
    goal('walkSec', tx('走路時間', 'Walking time'), { max: Math.round(m.walk.sec / 2) }, 'time'));
  if (m.stopPct > 4) tip(Math.min(9, (m.stopPct - 3) * 0.8), 'stop',
    tm ? H('累了先調慢，不要停下來', 'Slow the belt down instead of stopping') : H('換一條不用停的路線', 'Pick a route without stops'),
    tx(`停了 ${A.stops.length} 次、共 ${fmtDur(A.rest)}。停下來心率會降，等於多了休息，不能直接和連續跑的成績比。`, `You stopped ${times(A.stops.length)}, ${fmtDur(A.rest)} in all. Heart rate falls while you stand, so it counts as rest, and you can’t compare the result with a nonstop run.`),
    tm ? tx('調到 5–6 km/h 走 1 分鐘，再加回來。水和毛巾先放在手邊。', 'Walk for 1 minute at 5–6 km/h, then bring the speed back up. Keep water and a towel within reach.')
      : tx('改跑河濱、操場或公園繞圈。真的要停，讓手錶繼續計時。', 'Try a riverside path, a track or park laps. If you must stop, leave the watch running.'),
    goal('stopPct', tx('停留時間', 'Time stopped'), { max: 4 }));
  if (m.cad && m.cad < 158) tip(Math.min(6, (160 - m.cad) * 0.4 + 1), 'cadence',
    H(`步頻從 ${Math.round(m.cad)} 慢慢加到 ${Math.round(m.cad * 1.05)}`, `Raise your cadence from ${Math.round(m.cad)} toward ${Math.round(m.cad * 1.05)}`),
    tx(`步頻偏低、步幅 ${m.step.toFixed(2)} 公尺。實驗發現同樣速度下步頻多 5%，膝蓋吸收的衝擊就會變少。`, `Your cadence is on the low side, with a ${m.step.toFixed(2)} m stride. In lab tests, 5% more steps at the same speed put less load on the knees.`),
    tx('先在輕鬆跑練：每公里挑 1 分鐘跟著節拍器，習慣了再拉長。', 'Practice on easy runs: follow a metronome for 1 minute of each km, then build up.'),
    goal('cad', tx('步頻', 'Cadence'), { min: Math.round(m.cad * 1.02) }, ''));
  if (!race) {
    const often = [tx('輕鬆跑的量是耐力的底，跑得輕鬆才能常跑。', 'Easy volume builds endurance, and easy runs are the ones you can repeat.'), tx('中間穿插一天快的，不要連續兩天都拚。', 'Put one fast day in between, and never go hard two days in a row.')];
    if (kind === 'hard') {
      tip(8, 'slower', H(`放慢到 ${about(plan.avg)}`, `Ease down to ${about(plan.avg)}`),
        m.drift > 5 ? tx(`這次心率漂移 ${pct(m.drift)}%，後段已經不輕鬆了。`, `Heart rate drifted ${pct(m.drift)}%, so the later part wasn’t easy anymore.`) : tx('輕鬆跑的目的是累積時間和恢復，太快會影響下一次的品質。', 'Easy runs are for time on your feet and recovery. Go too fast and the next session suffers.'),
        tx(`${easyHr ? `心率壓在 ${easyHr} 以下，` : ''}能完整講完一句話就是對的速度。`, `${easyHr ? `Keep heart rate under ${easyHr}. ` : ''}If you can speak in full sentences, the pace is right.`),
        goal('main', paceName, { min: plan.avg - 5 }, 'pace'));
      tip(4, 'gauge', H('看心率或呼吸，不看配速', 'Go by heart rate or breathing, not pace'),
        tx('盯著配速跑，很容易不知不覺越跑越快。', 'When you chase a pace, it’s easy to speed up without noticing.'),
        tm ? A.hasHr ? tx('手錶主畫面換成心率，超過就把速度降 0.5 km/h。', 'Put heart rate on the main screen and drop the speed by 0.5 km/h when it’s too high.') : tx('每公里試著講一句完整的話，講不完就把速度降 0.5 km/h。', 'Say a full sentence every km, and drop the speed by 0.5 km/h if you can’t.')
          : A.hasHr ? tx('手錶主畫面換成心率，超過就放慢，上坡用走的也沒關係。', 'Put heart rate on the main screen and slow down when it’s too high. Walking the climbs is fine.') : tx('每公里試著講一句完整的話，講不完就放慢，上坡用走的也沒關係。', 'Say a full sentence every km and slow down if you can’t. Walking the climbs is fine.'));
      tip(2, 'often', H('這種跑一週可以排 2–3 次', 'Do runs like this 2–3 times a week'), ...often);
    } else {
      const brief = T < 5000, next = fmtKm(brief ? Math.ceil((T + 250) / 500) * 500 : Math.round(T * 1.1 / 100) * 100);
      tip(5, 'longer', H(`${warm || cool ? '跑的部分' : '距離'}加到 ${next} 公里，速度不變`, `Run ${next} km at the same pace`),
        tx('這個強度身體吃得下，先加量，再加速。', 'Your body handles this effort. Add distance first, speed later.'),
        brief ? tx('一次加 500 公尺，跑得舒服再往上加；連加三週後，安排一週減量。', 'Add 500 m at a time, and only once it feels comfortable. After three weeks of building, take a lighter week.')
          : tx('每次最多加一成；連加三週後，安排一週減量。', 'Add 10% at most each time, and after three weeks of building take a lighter week.'),
        goal('ran', tx('跑步距離', 'Distance run'), { min: T * 1.05 }, 'km'));
      if (tm && time > 1200) tip(3, 'strides', H('最後 4 分鐘，每分鐘加 0.5 km/h', 'Add 0.5 km/h every minute for the last 4 minutes'),
        tx('輕鬆跑容易越跑越拖，最後加一點速度，能保持步頻和跑姿。', 'Easy runs tend to get sluggish. A little speed at the end keeps your cadence and form sharp.'),
        tx('跑姿開始亂就不要再加，再降到走路的速度收操。', 'Stop adding once your form starts to slip, then bring it down to a walk to cool down.'));
      else if (!tm) tip(3, 'strides', H('跑完加 4 趟 20 秒加速', 'Finish with 4 strides of 20 seconds'),
        tx('輕鬆跑容易越跑越拖，短加速能保持步頻和跑姿。', 'Easy runs tend to get sluggish. Short strides keep your cadence and form sharp.'),
        tx('最後 1 公里找平路，慢慢加到九成速度跑 20 秒，走路 40 秒再跑下一趟。', 'On flat ground in the last km, build to 90% speed for 20 seconds, walk 40 seconds, and repeat.'));
      tip(1, 'often', H('這個強度一週排 2–3 次', 'Run at this effort 2–3 times a week'), ...often);
    }
  } else if (tips.length < 3) {
    if (m.halfPct <= 2.2 && !(m.drift > 5)) { const at = fmtKm(Math.round((m.s + T * 0.7) / 100) * 100); tip(2, 'faster',
      H(`平均配速推到 ${dial(plan.avg)}`, `Aim for an average of ${dial(plan.avg)}`),
      tx(`${m.cv <= 4 ? '配速夠平均' : '基本速度夠'}${ok(m.drift) ? `，心率漂移 ${signed(m.drift)} 也在範圍內` : ''}，可以往上加一點。`, `${m.cv <= 4 ? 'Your pacing is even' : 'Your base speed is there'}${ok(m.drift) ? `, and ${signed(m.drift)} heart rate drift is within range` : ''}, so there’s room to go a little faster.`),
      tx(`照下面的每公里目標跑。過了 ${at} 公里呼吸還穩，就守住，最後再加速。`, `Follow the splits below. If your breathing is still steady after ${at} km, hold on and speed up at the end.`),
      goal('main', paceName, { max: plan.avg + 2 }, 'pace')); }
    else tip(2, 'settle', H('先把前後半跑平均，再談加速', 'Even out the halves before going faster'),
      tx(`同樣的平均配速，這次前半 ${fmtPace(m.h1)}、後半 ${fmtPace(m.h2)}。`, `This time the first half was ${fmtPace(m.h1)} and the second ${fmtPace(m.h2)}.`),
      tx('照下面的每公里目標跑，過半時看一次：比目標快超過 5 秒就收一點。', 'Follow the splits below and check at halfway. If you’re more than 5 s ahead of target, ease off.'),
      goal('halfPct', tx('後半掉速', 'Second-half fade'), { max: 2 }));
    if (tips.length < 3) { const tempo = about(m.main * (3600 / time) ** 0.0566); tip(1.5, 'tempo',
      H('每週加一次 20 分鐘節奏跑', 'Add one 20 minute tempo run a week'),
      tx('配速控制好了以後，要再進步，就得把能撐住的速度往上拉。', 'Once pacing is under control, progress comes from raising the speed you can sustain.'),
      tx(`暖身後用 ${tempo}連續跑 20 分鐘，累，但還說得出短句子。`, `After a warm-up, run 20 minutes at ${tempo}. It’s hard, but you can still say a short sentence.`)); }
    if (tips.length < 3 && T < 6000) { const far = Math.ceil(T * 1.2 / 1000) * 1000; tip(1, 'long',
      H(`${warm || cool ? '跑的部分' : '距離'}加到 ${fmtKm(far)} 公里`, `Go up to ${fmtKm(far)} km`),
      tx('距離還短，先跑長一點，進步會比單純加速快。', 'This is still a short run. Going longer first will improve you faster than speed alone.'),
      tx('多出來的距離先用慢 30 秒的速度跑，撐得住再拉回現在的配速。', 'Run the extra part 30 s/km slower at first, then bring it up to your current pace.'),
      goal('ran', tx('跑步距離', 'Distance run'), { min: far * 0.97 }, 'km')); }
    if (tips.length < 3 && T < 25000) { const far = fmtKm(Math.round(T * 1.3 / 1000) * 1000); tip(1, 'long',
      H(`每週一次長跑，拉到 ${far} 公里`, `One long run a week, up to ${far} km`),
      tx('先習慣更長的距離，原本的距離就會變輕鬆，配速也撐得住。', 'Get used to a longer distance, and this one gets easier to hold.'),
      tx('用比這次每公里慢 45–60 秒的速度跑，目標是跑完，不是跑快。', 'Run 45–60 s/km slower than this time. The goal is to finish, not to go fast.')); }
    else if (tips.length < 3) tip(1, 'long',
      H(`長跑的最後 5 公里跑到 ${fmtPace(plan.avg)}`, `Run the last 5 km of a long run at ${fmtPace(plan.avg)}`),
      tx('長距離的後段，比的是腿累了還能不能守住配速。', 'The final stretch is about holding pace on tired legs.'),
      tx('兩週排一次就好。前面照輕鬆跑的速度，剩 5 公里再慢慢加上去。', 'Once every two weeks is enough. Keep the early part easy and build up with 5 km to go.'));
  }
  if (!A.hasHr) tip(0.5, 'hr', H('下次戴著心率跑', 'Record heart rate next time'),
    tx('這份紀錄沒有心率，看不出變慢是耐力不夠，還是配速沒抓好。', 'This file has no heart rate, so there’s no telling whether you slowed from fitness or from pacing.'),
    tx('手錶內建的光學心率就夠用，錶帶繫緊、離手腕骨一指寬。', 'The optical sensor in a watch is enough. Wear it snug, a finger’s width above the wrist bone.'));

  tips.sort((a, b) => b.score - a.score);
  return { purpose, kind, headline, lead, checks, notes, tips: tips.slice(0, 3), plan, numbers: { ...m, hr: A.hr(), fadePct: f?.pct ?? 0, walkSec: m.walk?.sec ?? 0, total: A.total } };
}

function racePlan(A, m, kind, target) {
  const f = m.from, e = m.to, T = e - f, gain = { kick: 0.02, build: 0.015, even: 0.015 }[kind] || 0.01;
  const a = clamp(Math.round(T * 0.12 / 500) * 500, 500, 3000), b = Math.max(a + 500, Math.round(T * 0.8 / 500) * 500);
  return shapePlan(A, target || m.main * (1 - gain), m.main, T > 2500 ? [[tx('起步', 'Start'), f, f + a, 1.02], [tx('中段', 'Middle'), f + a, f + b, 1], [tx('收尾', 'Finish'), f + b, e, 0.985]] : [[tx('全程', 'Whole run'), f, e, 1]]);
}
function easyPlan(A, m, maxHr, kind, target) {
  const p = ok(m.hr) && maxHr ? m.hr / maxHr : null;
  const slow = kind !== 'hard' ? 1 : p > 0.78 ? clamp(p / 0.74, 1.03, 1.2) : 1.04;
  return shapePlan(A, target || m.main * slow, m.main, [[tx('全程', 'Whole run'), m.from, m.to, 1]]);
}
/* 把平均目標拆到每一段，總時間剛好等於平均目標 × 距離。now 是這次的配速，用來比快慢 */
function shapePlan(A, avg, now, shape) {
  const from = shape[0][1], to = shape[shape.length - 1][2], flat = A.flat(from, to) / (to - from);
  const norm = (to - from) / sum(shape.map(([, a, b, k]) => A.flat(a, b) / flat * k));
  return { avg, now, from, to, parts: shape.map(([label, from, to, k]) => ({ label, from, to, pace: avg * k * norm * (A.flat(from, to) / flat) / (to - from) })),
    at: (a, b) => { let t = 0, d = 0; for (const [, f, e, k] of shape) { const s = Math.max(a, f), z = Math.min(b, e); if (z > s) { t += A.flat(s, z) / flat * k * norm * avg; d += z - s; } } return d > 0 ? t / d : null; } };
}

/* --- 間歇與跑走交替 --- */
const tidyDist = d => [100, 200, 300, 400, 500, 600, 800, 1000, 1200, 1500, 1600, 2000, 3000, 5000].find(v => Math.abs(v - d) < v * 0.07) || Math.round(d / 50) * 50;
function intervalReview(A, reps, maxHr) {
  const n = reps.length, paces = reps.map(r => r.effort), avg = mean(paces), k = Math.max(1, Math.floor(n / 3));
  const early = mean(paces.slice(0, k)), late = mean(paces.slice(-k)), trend = gap(late, early), trendPct = (late - early) / avg * 100;
  const hi = reps.reduce((a, b) => (b.effort > a.effort ? b : a)), lo = reps.reduce((a, b) => (b.effort < a.effort ? b : a));
  const spread = (hi.effort - lo.effort) / avg * 100, wide = gap(hi.effort, lo.effort), dist = tidyDist(mean(reps.map(r => r.dist)));
  const rest = mean(reps.map(r => r.restSec).filter(ok)), walk = mean(reps.map(r => r.restPace).filter(ok)) > 520, runWalk = walk && avg > 330;
  const sets = runWalk ? H(`${n} 趟跑走交替`, `${n} run-walk reps`) : H(`${n} 趟間歇`, `${n} reps`);
  const lead = [
    tx(`每趟大約 ${dist} 公尺，平均 ${fmtPace(avg)}${A.indoor ? `（${fmtKph(avg)} km/h）` : ''}，中間${walk ? '走路' : '慢跑'}恢復 ${fmtDur(rest)}。`, `About ${dist} m per rep at ${fmtPace(avg)}${A.indoor ? ` (${fmtKph(avg)} km/h)` : ''}, with ${fmtDur(rest)} of ${walk ? 'walking' : 'jogging'} in between.`),
    tx(`最快的是第 ${lo.i} 趟 ${fmtPace(lo.effort)}，最慢的是第 ${hi.i} 趟 ${fmtPace(hi.effort)}。`, `Rep ${lo.i} was the fastest at ${fmtPace(lo.effort)}, rep ${hi.i} the slowest at ${fmtPace(hi.effort)}.`)];
  let headline, kind;
  if (trendPct > 2.5) { kind = 'fade'; headline = sets + H(`，後面幾趟每公里慢了 ${trend} 秒`, `, the last few ${trend} s/km slower`); lead.push(tx('每一趟都一樣快，效果才完整。前面太快，後面的品質就會打折。', 'Reps work best when they’re all the same speed. Start too fast and the later ones lose quality.')); }
  else if (spread <= 4) { kind = 'neat'; headline = sets + H('都很整齊', ', all evenly paced'); lead.push(tx('從第一趟到最後一趟都守得住，強度抓得準。', 'You held it from the first to the last, so you judged the effort well.')); }
  else if (trendPct < -2.5) { kind = 'build'; headline = sets + H('，越後面越快', ', faster as you went'); lead.push(tx('最後還有餘力，前面幾趟可以再積極一點。', 'You had something left, so the early ones can be bolder.')); }
  else { kind = 'rough'; headline = sets + H(`，快慢差了 ${wide} 秒`, `, ${wide} s/km between fastest and slowest`); lead.push(tx('平均夠快，但每一趟的落差偏大。', 'Fast enough on average, but the reps vary a lot.')); }

  const range = tx(`最快 ${fmtPace(lo.effort)}，最慢 ${fmtPace(hi.effort)}`, `Fastest ${fmtPace(lo.effort)}, slowest ${fmtPace(hi.effort)}`);
  const checks = [
    { key: 'spread', label: tx('整齊度', 'Consistency'), value: tx(`最快最慢差 ${pct(spread)}%`, `${pct(spread)}% fastest to slowest`), level: grade3(spread, 4, 8), ...ruler(spread, 0, 16, 0, 4), note: range },
    { key: 'trend', label: tx('後段', 'Late reps'), level: grade3(trendPct, 2.5, 5), ...ruler(trendPct, -8, 10, -8, 2.5),
      value: versus(-trend, [`最後 ${k} 趟每公里`, `前 ${k} 趟`], [k > 1 ? `Last ${k} reps ` : 'Last rep ', '', k > 1 ? `Same pace as the first ${k}` : 'Same pace as the first']), note: tx(`和前 ${k} 趟的平均比`, k > 1 ? `Compared with the first ${k}` : 'Compared with the first') },
  ];
  if (reps.every(r => r.hr)) {
    const h = reps.map(r => r.hr), p = maxHr ? mean(h) / maxHr * 100 : null;
    checks.push({ key: 'load', label: tx('間歇時心率', 'Rep HR'), value: tx(`平均 ${Math.round(mean(h))}`, `${Math.round(mean(h))} bpm on average`), level: p && p < 80 ? 'mid' : 'good', ...ruler(p ?? 88, 60, 100, 82, 97),
      note: p ? tx(`最大心率的 ${Math.round(p)}%`, `${Math.round(p)}% of max HR`) : tx(`第 1 趟 ${Math.round(h[0])}，最後一趟 ${Math.round(h.at(-1))}`, `First rep ${Math.round(h[0])}, last rep ${Math.round(h.at(-1))}`) });
  }
  checks.push(stopCheck(A, 25));

  const aim = kind === 'fade' ? avg * 1.005 : kind === 'neat' ? avg * 0.99 : avg, tips = [];
  const speed = A.indoor ? `${fmtKph(aim)} km/h` : `${fmtPace(aim)}/km`, each = tx(`${fmtTime(aim * dist / 1000)}（${speed}）`, `${fmtTime(aim * dist / 1000)} (${speed})`);
  const tip = (key, title, why, how, goal = null) => tips.push({ key, title, why, how, goal });
  const spreadGoal = { k: 'spread', name: tx('快慢落差', 'Rep spread'), max: 4, unit: '%' };
  if (kind === 'fade') {
    tip('start', H(`第一趟放慢到 ${each}`, `Ease the first rep to ${each}`), tx(`這次前 ${k} 趟平均 ${fmtPace(early)}，最後 ${k} 趟剩 ${fmtPace(late)}。`, k > 1 ? `The first ${k} averaged ${fmtPace(early)}, the last ${k} only ${fmtPace(late)}.` : `The first was ${fmtPace(early)}, the last only ${fmtPace(late)}.`),
      tx('前兩趟跑完要覺得還能更快，後面才守得住。', 'After two reps you should feel you could go faster. That’s what holds the later ones together.'), { k: 'trendPct', name: tx('後段掉速', 'Late fade'), max: 2.5, unit: '%' });
    tip('rest', H(`恢復時間加到 ${fmtDur(Math.round(rest * 1.25 / 10) * 10)}`, `Extend recovery to ${fmtDur(Math.round(rest * 1.25 / 10) * 10)}`), tx('每趟之間沒恢復夠，後面的速度就上不來。', 'Without enough recovery, the later reps can’t get up to speed.'),
      tx('走路或慢跑到呼吸緩下來再出發。等每趟都一樣快了，再把恢復縮回來。', 'Walk or jog until your breathing settles. Once all the reps match, shorten it again.'));
  }
  if (kind === 'neat' && runWalk) { const more = Math.max(50, Math.round(dist * 0.2 / 50) * 50); tip('more', H(`每段多跑 ${more} 公尺，走路時間不變`, `Run ${more} m more each time, same walk break`), tx(`${n} 段跑步的速度幾乎一樣，可以開始把跑的部分拉長。`, `All ${n} running parts were nearly the same speed, so you can start making them longer.`),
    tx('一週加一次就好，連續兩次都守得住再往上加。', 'Add once a week at most, and only after you’ve held it twice in a row.'), { k: 'repDist', name: tx('每段跑的距離', 'Run distance per rep'), min: dist * 1.1, unit: 'm' }); }
  else if (kind === 'neat') tip('more', H(`多跑 1 趟，或每趟快到 ${each}`, `Add a rep, or take each one to ${each}`), tx(`${n} 趟的落差只有 ${pct(spread)}%，還有空間。`, `Your ${n} reps were within ${pct(spread)}% of each other, so there’s room.`),
    tx('兩個只選一個。先加趟數，下下次再加速度。', 'Pick one. Add the rep first, then the speed the time after.'), { k: 'reps', name: tx('趟數', 'Reps'), min: n + 1, unit: '' });
  if (kind === 'build') tip('even', H(`一開始就跑 ${each}`, `Start straight at ${each}`), tx(`前 ${k} 趟比最後 ${k} 趟每公里慢 ${-trend} 秒。`, k > 1 ? `The first ${k} were ${-trend} s/km slower than the last ${k}.` : `The first was ${-trend} s/km slower than the last.`),
    tx('暖身加 2–3 趟 80 公尺加速，第一趟就能進入狀況。', 'Add 2–3 strides of 80 m to your warm-up so you’re ready from the first rep.'), spreadGoal);
  if (kind === 'rough') tip('even', H(`每趟都抓 ${each}`, `Run every rep in ${each}`), tx(`最快最慢差了 ${wide} 秒。`, `Your fastest and slowest were ${wide} s/km apart.`),
    tx('跑到一半看一次時間，不要等到最後才發現太快或太慢。', 'Check the time halfway through each rep, not only at the end.'), spreadGoal);
  tip('easy', H('隔天排休息或慢跑', 'Rest or jog the next day'), tx('身體是在休息的時候變強的，連續兩天高強度只會越跑越累。', 'You get stronger while you rest. Two hard days in a row only wear you down.'), tx('一週最多排兩次高強度，中間至少隔一天。', 'Do at most two hard sessions a week, with at least a day between them.'));
  if (tips.length < 3) tip('warm', H('暖身跑滿 10 分鐘再開始', 'Warm up for a full 10 minutes'), tx('第一趟通常最難抓，身體熱了，配速才會準。', 'The first rep is the hardest to judge. Your pace settles once you’re warm.'), tx('慢跑 10 分鐘，接 3 趟 80 公尺漸快，休息 2 分鐘再開始第一趟。', 'Jog 10 minutes, add three 80 m build-ups, rest 2 minutes, then start the first rep.'));
  return { purpose: 'interval', kind, headline, lead, checks, tips: tips.slice(0, 3), plan: null, reps, numbers: { pace: A.pace(0, A.total), hr: A.hr(), trendPct, spread, reps: n, repDist: dist, repPace: avg, stopPct: A.restPct, total: A.total } };
}

/* --- 健走登山 --- */
function hikeReview(A) {
  const T = A.total, m = { total: T, pace: A.pace(0, T), stopPct: A.restPct, hr: A.hr(), gain: A.gain, elapsed: A.elapsed }, checks = [], tips = [], lead = [];
  let climb = null;
  if (A.gain > 100 && A.gain / T > 0.02) {
    const c = [];
    for (let i = 1; i < A.x.length; i++) if (A.grade[i] > 0.04) { const u = A.climb(A.x[i - 1], A.x[i]); if (u > 0) c.push([u, A.time(A.x[i - 1], A.x[i])]); }
    const total = sum(c.map(v => v[0])); let acc = 0; const h = [[0, 0], [0, 0]];
    for (const [u, t] of c) { const b = h[acc < total / 2 ? 0 : 1]; b[0] += u; b[1] += t; acc += u; }
    const rate = ([u, t]) => Math.round(u / t * 3600);
    if (total > 80 && h[0][1] && h[1][1]) { climb = { all: rate([total, sum(c.map(v => v[1]))]), a: rate(h[0]), b: rate(h[1]) }; m.vam = climb.all; m.vamDrop = (1 - climb.b / climb.a) * 100; }
  }
  const longest = [...A.stops].sort((a, b) => b.sec - a.sec)[0], n = A.stops.filter(s => s.sec >= 120).length, big = v => Math.round(Math.abs(v));
  if (climb) {
    checks.push({ key: 'vam', label: tx('爬升速率', 'Climb rate'), value: tx(`每小時 ${climb.all} 公尺`, `${climb.all} m/h`), level: 'info', ...ruler(climb.all, 0, 900, 250, 600), note: tx('只算上坡、不含休息。一般健行多在 250–500', 'Uphill only, breaks excluded. Most hikers do 250–500') });
    checks.push({ key: 'half', label: tx('前後段爬坡', 'Early vs late'), level: grade3(m.vamDrop, 15, 30), ...ruler(m.vamDrop, -40, 60, -40, 15),
      value: big(m.vamDrop) < 5 ? tx('一樣快', 'Same rate') : tx(`後段${m.vamDrop > 0 ? '慢' : '快'} ${big(m.vamDrop)}%`, `${big(m.vamDrop)}% ${m.vamDrop > 0 ? 'slower' : 'faster'} later`), note: tx(`前半每小時 ${climb.a} 公尺，後半 ${climb.b} 公尺`, `First half ${climb.a} m/h, second half ${climb.b} m/h`) });
  } else {
    m.h1 = A.pace(0, T / 2); m.h2 = A.pace(T / 2, T); m.halfPct = (1 - m.h1 / m.h2) * 100;                    // 時速慢了多少
    checks.push({ key: 'half', label: tx('前後半', 'Halves'), level: grade3(m.halfPct, 8, 18), ...ruler(m.halfPct, -25, 40, -25, 8),
      value: big(m.halfPct) < 2 ? tx('一樣快', 'Same speed') : tx(`後半${m.halfPct > 0 ? '慢' : '快'} ${big(m.halfPct)}%`, `Second half ${big(m.halfPct)}% ${m.halfPct > 0 ? 'slower' : 'faster'}`), note: tx(`前半 ${fmtKph(m.h1)} km/h，後半 ${fmtKph(m.h2)} km/h`, `First half ${fmtKph(m.h1)} km/h, second half ${fmtKph(m.h2)} km/h`) });
  }
  checks.push({ key: 'stop', label: tx('休息', 'Breaks'), level: grade3(m.stopPct, 22, 35), ...ruler(m.stopPct, 0, 60, 0, 22),
    value: A.rest > 30 ? tx(`佔全程 ${Math.round(m.stopPct)}%`, `${Math.round(m.stopPct)}% of total time`) : tx('沒有停', 'None'),
    note: longest ? tx(`共 ${fmtDur(A.rest)}，最長一次 ${fmtDur(longest.sec)}`, `${fmtDur(A.rest)} in all, longest ${fmtDur(longest.sec)}`) : tx('從頭到尾連續完成', 'Kept moving from start to finish') });

  const slowed = climb ? m.vamDrop > 15 : m.halfPct > 10;
  if (slowed && climb) lead.push(tx(`前半段每小時爬升 ${climb.a} 公尺，後半只剩 ${climb.b} 公尺。`, `You climbed ${climb.a} m/h in the first half and only ${climb.b} m/h in the second.`));
  else if (climb) lead.push(m.vamDrop < -5 ? tx(`上坡平均每小時爬升 ${climb.all} 公尺，後段還比前段快 ${big(m.vamDrop)}%。`, `Uphill you averaged ${climb.all} m/h, and you were ${big(m.vamDrop)}% faster later on.`) : tx(`上坡平均每小時爬升 ${climb.all} 公尺，前後段差距不大。`, `Uphill you averaged ${climb.all} m/h, with little difference early to late.`));
  else lead.push(tx(`平均時速 ${fmtKph(m.pace)} 公里，前半 ${fmtKph(m.h1)}、後半 ${fmtKph(m.h2)}。`, `You averaged ${fmtKph(m.pace)} km/h: ${fmtKph(m.h1)} in the first half, ${fmtKph(m.h2)} in the second.`));
  lead.push(A.rest > 30 ? tx(`總共 ${fmtTime(A.elapsed)}，其中移動 ${fmtTime(A.moving)}、休息 ${fmtDur(A.rest)}${n ? `，超過 2 分鐘的休息有 ${n} 次` : ''}。`, `${fmtTime(A.elapsed)} in total: ${fmtTime(A.moving)} moving and ${fmtDur(A.rest)} of breaks${n ? `, ${n} of them over 2 minutes` : ''}.`)
    : tx(`總共 ${fmtTime(A.elapsed)}，一路沒有停。`, `${fmtTime(A.elapsed)} in total, without stopping.`));
  const headline = slowed ? (climb ? H(`前段爬太快，後段爬升慢了 ${big(m.vamDrop)}%`, `Climbed too fast early, ${big(m.vamDrop)}% slower later`) : H(`後半越走越慢，慢了 ${big(m.halfPct)}%`, `Slowing down, second half ${big(m.halfPct)}% slower`))
    : m.stopPct > 30 ? H(`走得穩，但休息佔了 ${Math.round(m.stopPct)}%`, `Steady walking, but breaks took ${Math.round(m.stopPct)}%`)
      : climb ? H('爬升很穩，從頭到尾沒有明顯變慢', 'Steady climbing, with no real slowdown') : H('步調很穩，從頭到尾沒有明顯變慢', 'Steady pace, with no real slowdown');

  const tip = (key, title, why, how, goal = null) => tips.push({ key, title, why, how, goal });
  if (slowed) tip('start', H('前 30 分鐘走慢一點', 'Take the first 30 minutes slower'), climb ? tx(`開頭每小時 ${climb.a} 公尺，超過後面撐得住的速度。`, `You opened at ${climb.a} m/h, more than you could hold later.`) : tx('一開始的速度比後面撐得住的快。', 'You opened faster than you could hold later.'),
    tx('走到能邊走邊聊天的程度，等身體熱了再加快。', 'Go at a pace where you can chat, and speed up once you’re warm.'), climb ? { k: 'vamDrop', name: tx('後段爬升變慢', 'Climb slowdown'), max: 15, unit: '%' } : { k: 'halfPct', name: tx('後半變慢', 'Second-half slowdown'), max: 8, unit: '%' });
  if (m.stopPct > 22) tip('rest', H('休息改成短而固定', 'Take short, regular breaks'), tx(`最長一次停了 ${fmtDur(longest.sec)}，停太久肌肉會冷，再出發更吃力。`, `Your longest stop was ${fmtDur(longest.sec)}. Muscles cool down, and it’s harder to get going again.`),
    tx('每走 50 分鐘休 5–10 分鐘，坐下就補水、吃點東西。', 'Rest 5–10 minutes after every 50 minutes of walking, and eat and drink as soon as you sit down.'), { k: 'stopPct', name: tx('休息比例', 'Share of breaks'), max: 22, unit: '%' });
  if (climb && !slowed) { const up = Math.round(A.gain * 1.15 / 50) * 50; tip('more', H(`下次挑爬升 ${up} 公尺左右的路線`, `Pick a route with about ${up} m of climbing`), tx('這趟的爬升你走得很穩，可以再加一點。', 'You handled this climb steadily, so there’s room for more.'),
    tx('爬升和距離一次只加一項，每次加一到兩成。', 'Raise climbing or distance, not both, by 10–20% at a time.'), { k: 'gain', name: tx('爬升', 'Climbing'), min: A.gain * 1.1, unit: 'm' }); }
  if (climb) tip('down', H('下坡小步走，保留大腿', 'Short steps downhill to save your thighs'), tx(`這趟下降 ${Math.round(A.loss)} 公尺，隔天腿痠大多來自下坡。`, `You descended ${Math.round(A.loss)} m. Sore legs the next day mostly come from going down.`),
    tx('膝蓋微彎、步伐縮小、用登山杖分擔；平常可以練分腿蹲。', 'Keep your knees soft, shorten your steps and use poles. Split squats at home help too.'));
  if (!climb && !slowed && T > 20000) { const goal = fmtTime(Math.round(A.elapsed * 0.97 / 60) * 60); tip('time', H(`同樣距離，總時間目標 ${goal}`, `Same distance in ${goal} total`), tx(`${m.halfPct < -2 ? '後半沒有變慢' : '前後半速度幾乎一樣'}，這個距離你走得穩。${A.rest > 1200 ? `光是 ${fmtDur(A.rest)}的休息，就有不少時間可以省。` : ''}`, `${m.halfPct < -2 ? 'You didn’t slow down in the second half' : 'Both halves were about the same speed'}, so you’re comfortable at this distance.${A.rest > 1200 ? ` Your ${fmtDur(A.rest)} of breaks alone leave plenty of time to gain.` : ''}`),
    tx('先從休息時間下手，走路的速度不用變。', 'Start with the breaks. Your walking speed can stay the same.'), { k: 'elapsed', name: tx('總時間', 'Total time'), max: A.elapsed * 0.985, unit: 'time' }); }
  else if (!climb && !slowed) { const far = fmtKm(Math.round(T * 1.1 / 100) * 100); tip('more', H(`距離加到 ${far} 公里`, `Go up to ${far} km`), m.halfPct < -2 ? tx('後半走得比前半還快，體力還有空間。', 'You were faster in the second half, so you have more in you.') : tx('前後半速度差不多，體力還有空間。', 'Both halves were about the same speed, so you have more in you.'),
    tx('先加距離、不加速度，每次最多加一成。', 'Add distance, not speed, by 10% at most each time.'), { k: 'total', name: tx('距離', 'Distance'), min: T * 1.05, unit: 'km' }); }
  if (!A.hasHr) tip('hr', H('下次戴著心率走', 'Record heart rate next time'), tx('這份紀錄沒有心率，看不出是體力還是節奏的問題。', 'This file has no heart rate, so there’s no telling fitness from pacing.'), tx('爬坡時心率一直上升、降不下來，就是該放慢的訊號。', 'If your heart rate keeps rising uphill and won’t settle, it’s time to slow down.'));
  if (A.indoor && tips.length < 3) tip('incline', H('坡度調到 4%，走 10 分鐘', 'Walk 10 minutes at a 4% incline'), tx('上坡用的是大腿和臀部，平地走路練不太到。', 'Climbing uses thighs and glutes that flat walking barely trains.'), tx('速度先降 1 km/h，不要抓扶手；太喘就分成兩次 5 分鐘。', 'Drop the speed by 1 km/h first and keep your hands off the rails. If you get too breathless, split it into two 5 minute blocks.'));
  if (tips.length < 3) tip('stairs', H('平日每週爬一次樓梯 20 分鐘', 'Climb stairs for 20 minutes once a week'), tx('上坡用的是大腿和臀部，平地走路練不太到。', 'Climbing uses thighs and glutes that flat walking barely trains.'), tx('背平常的背包，用還能講話的速度上樓，搭電梯下來，膝蓋比較不吃力。', 'Carry your usual pack, go up at talking pace, and take the elevator down to spare your knees.'));
  if (tips.length < 3) tip('brisk', H('每週快走一次 40 分鐘', 'One 40 minute brisk walk a week'), tx('平常的底子夠，長距離後段才不會慢下來。', 'A solid base keeps you from slowing late in a long walk.'), tx('走到微喘、還能講話的速度，手臂跟著擺。', 'Walk until you’re slightly out of breath but can still talk, and swing your arms.'));
  return { purpose: 'hike', kind: slowed ? 'fade' : 'even', headline, lead, checks, tips: tips.slice(0, 3), plan: null, numbers: m };
}

/* --- 騎車 --- */
function rideReview(A) {
  const T = A.total, m = { total: T, pace: A.pace(0, T), stopPct: A.restPct, hr: A.hr(), cad: A.cad(), pwr: A.pwr(), gain: A.gain }, checks = [], tips = [], lead = [];
  // 前後半用平路段比，排除爬坡和下坡的影響
  const flat = (a, b) => { let d = 0, t = 0; for (let i = 1; i < A.x.length; i++) if (A.x[i] > a && A.x[i] <= b && (!A.grade || Math.abs(A.grade[i]) < 0.012)) { d += A.x[i] - A.x[i - 1]; t += A.time(A.x[i - 1], A.x[i]); } return d > T * 0.08 ? t / d * 1000 : null; };
  const h1 = flat(0, T / 2), h2 = flat(T / 2, T);
  checks.push(stopCheck(A, 8));
  if (h1 && h2) {
    m.halfPct = (1 - h1 / h2) * 100; const v = Math.round(Math.abs(m.halfPct));
    checks.push({ key: 'half', label: A.indoor ? tx('前後半', 'Halves') : tx('平路均速', 'Flat speed'), level: grade3(m.halfPct, 5, 12), ...ruler(m.halfPct, -20, 30, -20, 5),
      value: v < 2 ? tx('前後半一樣', 'Same in both halves') : tx(`後半${m.halfPct > 0 ? '慢' : '快'} ${v}%`, `Second half ${v}% ${m.halfPct > 0 ? 'slower' : 'faster'}`), note: tx(`前半 ${fmtKph(h1)} km/h，後半 ${fmtKph(h2)} km/h${A.indoor ? '' : '，風向也會影響'}`, `First half ${fmtKph(h1)} km/h, second half ${fmtKph(h2)} km/h${A.indoor ? '' : '. Wind matters too'}`) });
  }
  if (m.cad) checks.push({ key: 'cad', label: tx('踏頻', 'Cadence'), value: tx(`每分鐘 ${Math.round(m.cad)} 轉`, `${Math.round(m.cad)} rpm`), level: m.cad >= 78 ? 'good' : 'mid', ...ruler(m.cad, 50, 110, 80, 95), note: tx('沒踩踏的時間不算', 'Coasting not counted') });
  if (m.pwr && A.hasHr && A.moving > 2400) { const e = (a, b) => A.pwr(a, b) / A.hr(a, b); m.drift = (1 - e(T / 2, T) / e(T * 0.05, T / 2)) * 100; if (ok(m.drift)) checks.push({ ...driftCheck(m), note: tx(`同樣一下心跳，後半的功率${m.drift > 0 ? '少' : '多'}了 ${pct(m.drift)}%`, `Per heartbeat, second-half power was ${pct(m.drift)}% ${m.drift > 0 ? 'lower' : 'higher'}`) }); }
  let climb = null;
  if (A.gain > 80) { let u = 0, t = 0; for (let i = 1; i < A.x.length; i++) if (A.grade[i] > 0.03) { u += A.climb(A.x[i - 1], A.x[i]); t += A.time(A.x[i - 1], A.x[i]); } if (u > 60) { climb = m.vam = Math.round(u / t * 3600); checks.push({ key: 'vam', label: tx('爬坡速率', 'Climb rate'), value: tx(`每小時 ${climb} 公尺`, `${climb} m/h`), level: 'info', ...ruler(climb, 0, 1500, 500, 1000), note: tx('坡度 3% 以上的路段', 'On grades of 3% or more') }); } }
  const slowed = m.halfPct > 5, loss = Math.round(m.halfPct), speed = fmtKph(m.pace), gym = A.indoor;
  const overall = (T / A.elapsed * 3.6).toFixed(1);
  lead.push(tx(`移動均速 ${speed} km/h${A.rest > 60 ? `，連停留算進去是 ${overall} km/h` : ''}。`, `You averaged ${speed} km/h on the move${A.rest > 60 ? `, or ${overall} km/h with stops` : ''}.`));
  if (slowed) lead.push(gym ? tx(`後半比前半慢 ${loss}%，前面出力太多。`, `The second half was ${loss}% slower. You spent too much early.`) : tx(`平路段後半比前半慢 ${loss}%，如果不是逆風，就是前面出力太多。`, `On the flat, the second half was ${loss}% slower. Unless that was a headwind, you spent too much early.`));
  if (A.gain > 80) lead.push(tx(`總爬升 ${Math.round(A.gain)} 公尺${climb ? `，爬坡時每小時上升 ${climb} 公尺` : ''}。`, `The ride climbed ${Math.round(A.gain)} m${climb ? `, at ${climb} m/h on the slopes` : ''}.`));
  const headline = m.stopPct > 20 ? H(`騎起來 ${speed} km/h，但停留佔了 ${Math.round(m.stopPct)}%`, `${speed} km/h on the move, but stops took ${Math.round(m.stopPct)}%`)
    : slowed ? gym ? H(`後半慢了 ${loss}%，前面用太多力`, `Speed down ${loss}% in the second half, too much effort early`) : H(`後半平路慢了 ${loss}%，前面用太多力`, `Flat speed down ${loss}% in the second half, too much effort early`) : H(`節奏很穩，平均 ${speed} km/h`, `Steady ride, averaging ${speed} km/h`);

  const tip = (key, title, why, how, goal = null) => tips.push({ key, title, why, how, goal });
  if (slowed) tip('start', H('前三分之一收一點力', 'Hold back in the first third'), tx(`${gym ? '' : '平路'}均速從 ${fmtKph(h1)} 掉到 ${fmtKph(h2)} km/h。`, `Your ${gym ? '' : 'flat '}speed fell from ${fmtKph(h1)} to ${fmtKph(h2)} km/h.`), gym ? tx('開頭 10 分鐘用輕一點的阻力暖開，再慢慢加上去。', 'Warm up for 10 minutes at light resistance, then build up slowly.') : tx('開頭 20 分鐘用較輕的齒比暖開，起步和過彎後不要猛踩。', 'Warm up for 20 minutes in an easy gear, and don’t stomp on the pedals after stops and corners.'), { k: 'halfPct', name: gym ? tx('後半變慢', 'Second-half fade') : tx('後半平路變慢', 'Second-half fade on the flat'), max: 5, unit: '%' });
  if (m.cad && m.cad < 78) tip('cadence', H(`踏頻從 ${Math.round(m.cad)} 拉到 ${Math.round(m.cad + 6)}`, `Raise your cadence from ${Math.round(m.cad)} to ${Math.round(m.cad + 6)}`), tx('踏頻低等於每一下都踩很重，腿會比心肺先累。', 'At low cadence every stroke is heavy, and your legs tire before your lungs.'), tx('同樣速度下降一檔，平路練 5 分鐘、休 5 分鐘，做 3 組。', 'Shift down one gear at the same speed. On the flat, do 3 sets of 5 minutes on, 5 off.'), { k: 'cad', name: tx('踏頻', 'Cadence'), min: Math.round(m.cad + 3), unit: '' });
  if (m.stopPct > 12) tip('stop', H('把停留集中成一到兩次', 'Group your stops into one or two'), tx(`停了 ${A.stops.length} 次、共 ${fmtDur(A.rest)}，每次重新起步都多花力氣。`, `You stopped ${times(A.stops.length)}, ${fmtDur(A.rest)} in all, and every restart costs energy.`), gym ? tx('水和毛巾先放在手邊，補水在車上完成。', 'Keep water and a towel within reach, and drink on the bike.') : tx('出發前先看好補給點，補水在車上完成。', 'Plan your refill points before you go, and drink on the bike.'), { k: 'stopPct', name: tx('停留比例', 'Share of stops'), max: 12, unit: '%' });
  if (A.moving > 5400) tip('fuel', H('出發 30 分鐘就開始吃', 'Start eating 30 minutes in'), tx(`騎了 ${fmtDur(A.moving)}，等到餓才吃，已經來不及補了。`, `You rode for ${fmtDur(A.moving)}. By the time you’re hungry, it’s too late to catch up.`), tx('每小時吃 30–60 克碳水，約一根香蕉加一包能量膠；水每 15 分鐘喝幾口。', 'Eat 30–60 g of carbs an hour, about a banana plus a gel, and take a few sips of water every 15 minutes.'));
  const quick = (3600 / m.pace * 1.02).toFixed(1);
  if (gym) tip('faster', H(`同樣時間，均速目標 ${quick} km/h`, `Same time, target ${quick} km/h`), tx('一次加 2% 就好，身體跟得上才會進步。', 'Add just 2% at a time, so your body can keep up.'), tx('阻力不變，踏頻加快 2–3 下就夠了。', 'Keep the resistance and pedal 2–3 rpm faster.'), { k: 'pace', name: tx('均速', 'Average speed'), max: m.pace / 1.015, unit: 'kph' });
  else tip('faster', H(`同一條路線，均速目標 ${quick} km/h`, `Same route, target ${quick} km/h`), tx('小幅加 2%，才看得出是體能進步，還是只是順風。', 'A small 2% step shows whether it was fitness or just a tailwind.'), tx('選風小的日子，用同樣的時段和路線比。', 'Pick a calm day, and compare the same route at the same time of day.'), { k: 'pace', name: tx('均速', 'Average speed'), max: m.pace / 1.015, unit: 'kph' });
  if (gym && tips.length < 3) tip('steady', H('每週一次 40 分鐘不中斷的穩定騎', 'One steady, unbroken 40 minute ride a week'), tx('連續踩不中斷，最看得出耐力有沒有進步。', 'Unbroken pedaling is the clearest test of endurance.'), tx('維持還能講短句的力道，全程不滑行。', 'Hold an effort where you can still say short sentences, without coasting.'));
  if (gym && tips.length < 3) tip('hillrep', H('加大阻力騎 5 分鐘，做 3 組', 'Ride 5 minutes at high resistance, 3 times'), tx('同樣的時間，大阻力最能練到腿和心肺。', 'For the time you spend, high resistance trains legs and lungs best.'), tx('坐著踩、踏頻 70 以上，中間輕鬆踩 5 分鐘。', 'Stay seated at 70 rpm or more, with 5 easy minutes in between.'));
  if (tips.length < 3) tip('steady', H('每週一次 40 分鐘不停車的平路', 'One nonstop 40 minute flat ride a week'), tx('連續踩不中斷，最看得出耐力有沒有進步。', 'Unbroken pedaling is the clearest test of endurance.'), tx('找河濱或環湖路線，維持還能講短句的力道，全程不滑行。', 'Use a riverside or lake loop, at an effort where you can still say short sentences, without coasting.'));
  if (tips.length < 3) tip('hillrep', H('找一段 5 分鐘的坡，騎 3 趟', 'Find a 5 minute climb and ride it 3 times'), tx('同樣的時間，爬坡最能練到腿和心肺。', 'For the time you spend, climbing trains legs and lungs best.'), tx('坐著踩、踏頻 70 以上，下坡當休息。三趟時間差不多，下次再加一趟。', 'Stay seated at 70 rpm or more and recover on the way down. If all three times match, add one next time.'));
  return { purpose: 'ride', kind: slowed ? 'fade' : 'even', headline, lead, checks, tips: tips.slice(0, 3), plan: null, numbers: m };
}

/* --- 入口 --- */
function review(A, { purpose = 'auto', maxHr = null, target = null } = {}) {
  if (!A.timed) return null;
  if (A.sport === 'hike') return hikeReview(A);
  if (A.sport === 'ride') return rideReview(A);
  const reps = purpose === 'auto' || purpose === 'interval' ? findReps(A) : null;
  if (reps) return intervalReview(A, reps, maxHr);
  const hr = A.hr();
  const guess = purpose === 'easy' || purpose === 'race' ? purpose : maxHr && hr && hr / maxHr < 0.8 ? 'easy' : 'race';
  return { ...runReview(A, guess, maxHr, target), noReps: purpose === 'interval' };
}
