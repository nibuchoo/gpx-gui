/* ================================================================
   4. 講評：從數字找出這趟最值得講的事，和下次要改什麼
   ================================================================ */
const fmtPace = s => { if (!ok(s)) return '–'; s = Math.round(s); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
const fmtTime = s => { if (!ok(s)) return '–'; s = Math.round(s); const h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60, c = String(s % 60).padStart(2, '0'); return h ? `${h}:${String(m).padStart(2, '0')}:${c}` : `${m}:${c}`; };
const fmtDur = s => { s = Math.round(s); if (s < 60) return `${s} 秒`; const h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60; return h ? `${h} 小時${m ? ` ${m} 分` : ''}` : s % 60 && s < 600 ? `${m} 分 ${s % 60} 秒` : `${Math.round(s / 60)} 分鐘`; };
const fmtKm = (d, n = 1) => (d / 1000).toFixed(n).replace(/\.0+$/, '');
const fmtKph = s => (3600 / s).toFixed(1);
const gap = (a, b) => Math.round(a) - Math.round(b);        // 用畫面上看到的整數秒相減，讀者自己算會一樣
const distText = d => (d < 1000 ? `${Math.round(d)} 公尺` : `${fmtKm(d)} 公里`);
const pct = v => Math.abs(v).toFixed(1).replace(/\.0$/, '');
const versus = (sec, mine, other) => { const r = Math.round(Math.abs(sec)); return r < 1 ? `和${other}一樣快` : `${mine}${sec > 0 ? '快' : '慢'} ${r} 秒`; };

const PURPOSES = { race: '拚速度', easy: '輕鬆跑', interval: '間歇' };

/* --- 跑步共用的數字 --- */
function runNumbers(A) {
  const T = A.total, L = T >= 6000 ? clamp(Math.round(T / 10000) * 1000, 1000, 5000) : Math.max(200, Math.round(T * 0.15 / 100) * 100), m = { L };
  m.pace = A.pace(0, T);
  m.base = A.effort(T * 0.15, T * 0.75);
  m.first = A.effort(0, L); m.startSec = gap(m.base, m.first); m.startPct = (1 - m.first / m.base) * 100;
  m.last = A.effort(T - L, T); m.endSec = gap(m.base, m.last); m.endPct = (1 - m.last / m.base) * 100;
  m.h1 = A.effort(0, T / 2); m.h2 = A.effort(T / 2, T); m.halfSec = gap(m.h2, m.h1); m.halfPct = (m.h2 / m.h1 - 1) * 100;

  // 中途改用走的（換算平路後還是明顯慢很多）
  const len = clamp(T / 20, 200, 1000), n = Math.floor(T / len), e = Array.from({ length: n }, (_, i) => A.effort(i * len, (i + 1) * len));
  const usual = quantile(e, 0.4), walks = []; let w = null;
  A.x.forEach((d, i) => {
    const slow = A.effort(Math.max(0, d - 20), Math.min(T, d + 20)) > Math.max(465, usual * 1.45);
    if (slow && !w) w = { from: d, to: d }; else if (slow) w.to = d;
    if (w && (!slow || i === A.x.length - 1)) { if (w.to - w.from > 40) walks.push(w); w = null; }
  });
  if (walks.length) m.walk = { n: walks.length, at: walks[0].from, dist: sum(walks.map(q => q.to - q.from)), sec: sum(walks.map(q => A.time(q.from, q.to))) };

  // 切成小段看起伏（走路的段落不算）；先扣掉整體越來越快或越來越慢的趨勢，才不會重複計算
  let r = e.map((v, i) => [i, v]).filter(([i]) => !walks.some(q => Math.min(q.to, (i + 1) * len) - Math.max(q.from, i * len) > len * 0.2));
  if (r.length < 4) r = e.map((v, i) => [i, v]);
  const mx = mean(r.map(q => q[0])), me = mean(r.map(q => q[1])), k = sum(r.map(([i, v]) => (i - mx) * (v - me))) / (sum(r.map(([i]) => (i - mx) ** 2)) || 1);
  m.block = Math.round(len / 50) * 50; m.cv = sd(r.map(([i, v]) => v - me - k * (i - mx))) / me * 100;
  m.quick = r.reduce((a, q) => Math.min(a, q[1]), Infinity); m.slow = r.reduce((a, q) => Math.max(a, q[1]), 0);

  // 從哪裡開始掉速：找前後平均差最多的那一點
  let best = 0; const s0 = Math.ceil(n * 0.1); m.fade = null;
  for (let j = Math.ceil(n * 0.3); j <= Math.floor(n * 0.88); j++) {
    const a = e.slice(s0, j), b = e.slice(j); if (a.length < 2 || b.length < 2) continue;
    const d = mean(b) - mean(a), w = d * Math.sqrt(a.length * b.length / (a.length + b.length));
    if (w > best) { best = w; m.fade = { at: j * len, before: mean(a), after: mean(b), sec: gap(mean(b), mean(a)), pct: d / mean(a) * 100, cost: d * (T - j * len) / 1000 }; }
  }

  // 心率漂移：每一下心跳換到多少速度，前後半差多少。前 5 分鐘心率還在爬升，不算
  if (A.hasHr && A.moving >= 1500) {
    let d0 = 0; while (A.time(0, d0) < 300) d0 += 50;
    const mid = (d0 + T) / 2, h1 = A.hr(d0, mid), h2 = A.hr(mid, T);
    if (h1 && h2) { m.drift = (1 - (A.effort(d0, mid) * h1) / (A.effort(mid, T) * h2)) * 100; m.hrRise = h2 - h1; }
  }
  if (A.hasHr) m.hr = A.hr();
  if (A.hasCad) {
    m.cad = A.cad(); m.cad1 = A.cad(L, T / 2); m.cad2 = A.cad(T * 0.75, T);
    const step = (a, b, c) => 60000 / A.pace(a, b) / c;
    m.step = step(0, T, m.cad);
    if (m.cad1 && m.cad2) { m.step1 = step(L, T / 2, m.cad1); m.step2 = step(T * 0.75, T, m.cad2); m.cadDrop = (1 - m.cad2 / m.cad1) * 100; m.stepDrop = (1 - m.step2 / m.step1) * 100; }
  }
  if (A.hilly) {
    const z = { up: [0, 0], flat: [0, 0] };
    for (let i = 1; i < A.x.length; i++) {
      const gr = (A.grade[i] + A.grade[i - 1]) / 2, b = gr > 0.025 ? z.up : Math.abs(gr) < 0.012 ? z.flat : null;
      if (b) { b[0] += A.flatFull(A.x[i - 1], A.x[i]); b[1] += A.time(A.x[i - 1], A.x[i]); }
    }
    if (z.up[0] > Math.max(400, T * 0.05) && z.flat[0] > T * 0.12) { m.upPace = z.up[1] / z.up[0] * 1000; m.flatPace = z.flat[1] / z.flat[0] * 1000; m.hillPct = (m.flatPace - m.upPace) / m.flatPace * 100; }
  }
  m.stopPct = A.rest / A.elapsed * 100;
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
  const n = A.stops.length, p = A.rest / A.elapsed * 100, top = [...A.stops].sort((a, b) => b.sec - a.sec)[0];
  return { key: 'stop', label: '停留', value: n ? `${n} 次，共 ${fmtDur(A.rest)}` : '沒有停', level: grade3(p, limit, limit * 2.5), ...ruler(p, 0, limit * 5, 0, limit),
    note: n ? `最久的一次在 ${fmtKm(top.at)} 公里處，${fmtDur(top.sec)}` : '從頭到尾連續完成' };
}
const driftCheck = m => ({ key: 'drift', label: '心率漂移', value: `${m.drift < 0 ? '−' : ''}${pct(m.drift)}%`, level: grade3(m.drift, 5, 8), ...ruler(m.drift, -3, 13, -3, 5),
  note: m.drift > 0.5 ? `同樣一下心跳，後半跑出來的速度少了 ${pct(m.drift)}%` : '後半的效率和前半一樣好' });

function runReview(A, purpose, maxHr, target) {
  const m = runNumbers(A), T = A.total, first = m.L === 1000 ? '第 1 公里' : m.L > 1000 ? `前 ${m.L / 1000} 公里` : `開頭 ${m.L} 公尺`, tail = m.L >= 1000 ? `最後 ${m.L / 1000} 公里` : `最後 ${m.L} 公尺`;
  const f = m.fade, faded = f && f.pct >= 3 && m.halfPct >= 1.5, race = purpose === 'race';
  const checks = [], lead = [], good = [], tips = [];

  /* 檢查表 */
  if (ok(m.hr) && maxHr) {
    const p = m.hr / maxHr * 100, [a, b] = race ? [80, 95] : [60, 78];
    checks.push({ key: 'load', label: '強度', value: `最大心率的 ${Math.round(p)}%`, level: p > b ? (p > b + 6 ? 'bad' : 'mid') : p < a ? 'mid' : 'good', ...ruler(p, 50, 100, a, b), note: `平均心率 ${Math.round(m.hr)}，${race ? '拚速度' : '輕鬆跑'}大約落在 ${a}–${b}%` });
  }
  checks.push({ key: 'start', label: '起步', value: versus(m.startSec, '比中段每公里', '中段'), level: grade3(m.startPct, 3, 5), ...ruler(m.startPct, -12, 12, -12, 3), note: `${first} ${fmtPace(m.first)}，中段 ${fmtPace(m.base)}` });
  checks.push({ key: 'half', label: '前後半', value: versus(-m.halfSec, '後半每公里', '前半'), level: grade3(m.halfPct, 2, 5), ...ruler(m.halfPct, -8, 10, -8, 2), note: `前半 ${fmtPace(m.h1)}，後半 ${fmtPace(m.h2)}` });
  checks.push({ key: 'even', label: '配速起伏', value: `±${pct(m.cv)}%`, level: grade3(m.cv, 4, 7), ...ruler(m.cv, 0, 12, 0, 4), note: `每 ${distText(m.block)}看一次，最快 ${fmtPace(m.quick)}，最慢 ${fmtPace(m.slow)}` });
  if (ok(m.drift)) checks.push(driftCheck(m));
  if (ok(m.cad)) checks.push({ key: 'cad', label: '步頻', value: `每分鐘 ${Math.round(m.cad)} 步`, level: m.cad >= 160 && !(m.cadDrop > 4) ? 'good' : 'mid', ...ruler(m.cad, 140, 200, 160, 190), note: `步幅 ${m.step.toFixed(2)} 公尺${m.cadDrop > 1.5 ? `，最後四分之一少了 ${Math.round(m.cad1 - m.cad2)} 步` : '，後段沒有掉'}` });
  if (ok(m.hillPct)) checks.push({ key: 'hill', label: '上坡出力', value: Math.abs(m.hillPct) < 1 ? '和平路一樣' : `比平路${m.hillPct > 0 ? '多' : '少'} ${pct(m.hillPct)}%`, level: m.hillPct > 9 ? 'bad' : m.hillPct > 4 || m.hillPct < -10 ? 'mid' : 'good', ...ruler(m.hillPct, -18, 18, -10, 4), note: `上坡換算成平路是 ${fmtPace(m.upPace)}，平路段 ${fmtPace(m.flatPace)}` });
  checks.push(stopCheck(A, 3));

  /* 做得好的 */
  if (!A.stops.length && A.moving > 1200) good.push('全程沒有停下來');
  if (ok(m.cadDrop) && Math.abs(m.cadDrop) < 1.5) good.push(`步頻從頭到尾都在 ${Math.round(m.cad)} 左右`);
  if (faded && f.after - m.last > 5) good.push(`${tail}還能拉回 ${fmtPace(m.last)}`);
  if (m.startPct > -8 && m.startPct <= 2) good.push('起步有忍住');
  if (m.cv <= 3 && !faded && m.startPct < 4) good.push('每一段的速度都很接近');

  /* 標題與說明 */
  let headline, kind, drop = Math.round(m.halfSec);
  const hot = m.startPct >= 4 && m.halfPct >= 1.5;
  if (race) {
    if (hot) { kind = 'hot'; headline = `開頭太快，後半每公里慢了 ${drop} 秒`; lead.push(`${first}跑 ${fmtPace(m.first)}，比中段快 ${Math.round(m.startSec)} 秒。`); if (faded) lead.push(`過了 ${fmtKm(f.at)} 公里配速往下掉，和掉速前比，總共多花 ${fmtDur(f.cost)}。`); }
    else if (faded) { kind = 'fade'; headline = `前 ${fmtKm(f.at)} 公里穩，之後每公里慢 ${Math.round(f.sec)} 秒`; lead.push(`掉速前平均 ${fmtPace(f.before)}，之後 ${fmtPace(f.after)}，總共多花 ${fmtDur(f.cost)}。`); }
    else if (m.cv > 6) { kind = 'rough'; headline = `配速忽快忽慢，最多差 ${gap(m.slow, m.quick)} 秒`; lead.push(`每 ${distText(m.block)}拆開看，最快 ${fmtPace(m.quick)}，最慢 ${fmtPace(m.slow)}。平均速度一樣，忽快忽慢會比等速跑更累。`); }
    else if (m.endPct >= 6 && m.halfPct < 1) { kind = 'kick'; headline = `${tail}快了 ${Math.round(m.endSec)} 秒，前面還能再快一點`; lead.push(`${tail}跑 ${fmtPace(m.last)}，中段是 ${fmtPace(m.base)}。快到終點還能加這麼多，代表體力留太多。`); }
    else if (m.halfPct <= -1.5) { kind = 'build'; headline = `越跑越快，後半每公里快了 ${-drop} 秒`; lead.push(`前半 ${fmtPace(m.h1)}，後半 ${fmtPace(m.h2)}。前面有忍住，後面才加得上去。`); }
    else if (m.halfPct > 2.2) { kind = 'soft'; headline = `後半稍微掉速，每公里慢 ${drop} 秒`; lead.push(`前半 ${fmtPace(m.h1)}，後半 ${fmtPace(m.h2)}。差距不大，配速再收一點就能跑平均。`); }
    else { kind = 'even'; headline = drop ? `配速很平均，前後半只差 ${Math.abs(drop)} 秒` : '配速很平均，前後半一樣快'; lead.push(`前半 ${fmtPace(m.h1)}，後半 ${fmtPace(m.h2)}，中間的起伏只有 ${pct(m.cv)}%。`); }
  } else {
    const p = ok(m.hr) && maxHr ? m.hr / maxHr * 100 : null;
    if (p > 78) { kind = 'hard'; headline = '以輕鬆跑來說，這趟太用力了'; lead.push(`平均心率 ${Math.round(m.hr)}，是最大心率的 ${Math.round(p)}%。輕鬆跑抓在 78% 以下，身體才來得及恢復。`); }
    else if (m.drift > 6) { kind = 'hard'; headline = '後段心率一直往上飄，速度還可以再放慢'; lead.push(`配速 ${fmtPace(m.pace)}，後半心率比前半高 ${Math.max(0, Math.round(m.hrRise))} 下。`); }
    else if (m.halfPct > 4) { kind = 'hard'; headline = `輕鬆跑也掉速了，後半每公里慢 ${drop} 秒`; lead.push(`前半 ${fmtPace(m.h1)}，後半 ${fmtPace(m.h2)}，一開始的速度對輕鬆跑來說太快。`); }
    else { kind = 'easy'; headline = ok(m.hr) ? '強度抓得剛好，這趟輕鬆跑有達到目的' : '步調平穩，是一趟穩定的輕鬆跑'; lead.push(`全程平均 ${fmtPace(m.pace)}，前後半差 ${Math.abs(drop)} 秒。`); }
  }
  if (m.walk) lead.push(`中間有 ${m.walk.n > 1 ? `${m.walk.n} 段` : '一段'}改用走的，共 ${Math.round(m.walk.dist / 10) * 10} 公尺、${fmtDur(m.walk.sec)}${m.walk.n > 1 ? '，第一次' : '，'}在 ${fmtKm(m.walk.at)} 公里。`);
  if (A.hilly) lead.push(`這條路線爬升 ${Math.round(A.gain)} 公尺，上面的配速都換算成平路來比。`);
  if (ok(m.drift) && race) {
    if (m.drift > 8) lead.push(m.hrRise >= 2 ? `後半心率比前半高 ${Math.round(m.hrRise)} 下，漂移 ${pct(m.drift)}%，這個速度超過目前耐力能穩住的範圍。` : `後半速度變慢，心率卻沒有跟著降，漂移 ${pct(m.drift)}%，耐力是目前的瓶頸。`);
    else if (m.drift > 5) lead.push(`心率漂移 ${pct(m.drift)}%，比 5% 的參考值高一點，後段開始吃力。`);
    else lead.push(faded ? `心率漂移只有 ${pct(m.drift)}%，心肺還撐得住，掉速比較像是腿先累了。` : `心率漂移 ${pct(m.drift)}%，在 5% 以內，這個速度你控制得住。`);
  }
  if (good.length) lead.push(`做得好的是${good.slice(0, 2).join('，')}。`);

  /* 下次的目標配速 */
  const plan = race ? racePlan(A, m, kind, target) : easyPlan(A, m, maxHr, kind, target);

  /* 下次要做的事：依照影響大小排序，最多三件 */
  const tip = (score, key, title, why, how, goal) => tips.push({ score, key, title, why, how, goal });
  const mins = Math.round(A.moving / 60), slowMin = clamp(Math.round(mins * 1.2 / 5) * 5, 40, 100);
  if (race) {
    if (m.startPct > 3) tip(6 + clamp(m.startPct, 0, 6) + clamp(m.halfPct, 0, 5), 'start', `前 ${distText(plan.parts[0].to)}跑 ${fmtPace(plan.parts[0].pace)}，不要更快`, `這次${first}就跑到 ${fmtPace(A.pace(0, m.L))}，後面掉速有一部分是這裡先透支的。`, '起跑後只看單圈配速。前 10 分鐘覺得好像太慢，就是對的。', { k: 'startPct', name: '起步比中段快', max: 3, unit: '%' });
    if (faded) {
      if (A.moving > 5400 && f.at / T > 0.55) tip(5 + clamp(f.pct, 0, 8), 'fuel', '提早補給，不要等到累', `出發 ${fmtDur(A.clock(0, f.at))}後開始掉速，時間點很像體內的糖分用得差不多了。`, '出發 40 分鐘吃第一包能量膠，之後每 30–40 分鐘一包，配幾口水。', { k: 'fadePct', name: '後段掉速', max: 3, unit: '%' });
      if (m.drift > 5) tip(4 + clamp(m.halfPct, 0, 6) + clamp(m.drift - 5, 0, 5), 'base', `每週跑一次 ${slowMin}–${slowMin + 15} 分鐘的慢跑`, `掉速的時候心率沒有跟著降，漂移 ${pct(m.drift)}%，要先補的是耐力。`, `慢到能完整講完一句話，${maxHr ? `心率壓在 ${Math.round(maxHr * 0.76)} 以下，` : ''}中途不加速。`, { k: 'drift', name: '心率漂移', max: 5, unit: '%' });
      if (m.stepDrop > 3 && m.stepDrop > m.cadDrop) tip(4 + clamp(m.stepDrop, 0, 6), 'hills', '每週練一次上坡短跑', `最後四分之一步頻${Math.round(m.cad1 - m.cad2) > 0 ? `只少 ${Math.round(m.cad1 - m.cad2)} 步` : '沒掉'}，步幅卻從 ${m.step1.toFixed(2)} 縮到 ${m.step2.toFixed(2)} 公尺，比較像是腿先沒力。`, '找 60–80 公尺的緩坡，用八分力跑上去 6 趟，走下來當休息。', { k: 'stepDrop', name: '後段步幅縮短', max: 3, unit: '%' });
      else if (m.cadDrop > 3) tip(4 + clamp(m.cadDrop, 0, 6), 'rhythm', `後段守住步頻 ${Math.round(m.cad1)}`, `最後四分之一步頻從 ${Math.round(m.cad1)} 掉到 ${Math.round(m.cad2)}，是變慢的主因。`, '感覺變慢時，先把步子踩快一點、小一點，不要跨大步。', { k: 'cadDrop', name: '後段步頻下降', max: 3, unit: '%' });
      if (!ok(m.drift) && !ok(m.cad)) tip(4 + clamp(m.halfPct, 0, 6), 'hold', `用平均配速撐過 ${fmtKm(f.at)} 公里`, `這次從這裡開始，每公里慢了 ${Math.round(f.sec)} 秒。`, `前面照目標配速跑，過了 ${fmtKm(f.at)} 公里再決定要不要加速。`, { k: 'fadePct', name: '後段掉速', max: 3, unit: '%' });
    }
    if (m.cv > 4) tip(1 + clamp((m.cv - 4) * 1.6, 0, 9), 'even', '看單圈平均配速，不追即時配速', `每 ${distText(m.block)}最快 ${fmtPace(m.quick)}、最慢 ${fmtPace(m.slow)}，起伏 ±${pct(m.cv)}%。`, '和目標差超過 5 秒才調整，而且用 200 公尺慢慢調回來。', { k: 'cv', name: '配速起伏', max: 4, unit: '%' });
    if (kind === 'kick') tip(4 + clamp(m.endPct, 0, 8), 'earlier', `從 ${fmtKm(Math.round(T * 0.6 / 1000) * 1000)} 公里就開始加速`, `${tail}比中段快 ${Math.round(m.endSec)} 秒，衝刺留太多。`, '過了那裡每公里快 3–5 秒，最後 1 公里再全力衝。', { k: 'endPct', name: '最後衝刺比中段快', max: 5, unit: '%' });
    if (m.hillPct > 4) tip(2 + clamp(m.hillPct * 0.7, 0, 8), 'climb', '上坡看呼吸，不看配速', `上坡換算成平路是 ${fmtPace(m.upPace)}，平路段只有 ${fmtPace(m.flatPace)}，上坡出力太多。`, '進上坡就讓配速自然變慢、步子變小，過了坡頂再回到目標配速。', { k: 'hillPct', name: '上坡比平路多出力', max: 4, unit: '%' });
    if (m.hillPct < -10) tip(2 + clamp(-m.hillPct * 0.3, 0, 5), 'climb', '上坡可以再積極一點', `上坡換算成平路只有 ${fmtPace(m.upPace)}，比平路段的 ${fmtPace(m.flatPace)} 慢不少。`, '每週挑一段 2–3 分鐘的上坡跑 4 趟，出力和平路一樣就好。', { k: 'hillPct', name: '上坡和平路的出力差', min: -10, unit: '%' });
  }
  if (m.walk) tip(9 + clamp(m.walk.sec / 60, 0, 6), 'walk', '想走的時候，先放慢再撐 1 分鐘', `這次走了 ${fmtDur(m.walk.sec)}，第一次在 ${fmtKm(m.walk.at)} 公里。走路比慢跑慢得多，掉的時間大多在這裡。`, '每公里放慢 30–40 秒，呼吸會緩下來。撐過 1 分鐘還是不行，再走。', { k: 'walkSec', name: '走路時間', max: Math.round(m.walk.sec / 2), unit: 'time' });
  if (m.stopPct > 4) tip(Math.min(9, (m.stopPct - 3) * 0.8), 'stop', '換一條不用停的路線', `停了 ${A.stops.length} 次、共 ${fmtDur(A.rest)}。停下來心率會降，等於多了休息，不能直接和連續跑的成績比。`, '改跑河濱、操場或公園繞圈。真的要停，讓手錶繼續計時。', { k: 'stopPct', name: '停留時間', max: 4, unit: '%' });
  if (m.cad && m.cad < 158) tip(Math.min(6, (160 - m.cad) * 0.4 + 1), 'cadence', `步頻從 ${Math.round(m.cad)} 慢慢加到 ${Math.round(m.cad * 1.05)}`, `步頻偏低、步幅 ${m.step.toFixed(2)} 公尺。實驗發現同樣速度下步頻多 5%，膝蓋吸收的衝擊就會變少。`, '先在輕鬆跑練：每公里挑 1 分鐘跟著節拍器，習慣了再拉長。', { k: 'cad', name: '步頻', min: Math.round(m.cad * 1.02), unit: '' });
  if (!race) {
    if (kind === 'hard') {
      tip(8, 'slower', `放慢到 ${fmtPace(plan.avg)} 左右`, ok(m.drift) && m.drift > 5 ? `這次心率漂移 ${pct(m.drift)}%，後段已經不輕鬆了。` : '輕鬆跑的目的是累積時間和恢復，太快會影響下一次的品質。', `${maxHr ? `心率壓在 ${Math.round(maxHr * 0.76)} 以下，` : ''}能完整講完一句話就是對的速度。`, { k: 'pace', name: '平均配速', min: plan.avg - 5, unit: 'pace' });
      tip(4, 'gauge', '看心率或呼吸，不看配速', '盯著配速跑，很容易不知不覺越跑越快。', `${A.hasHr ? '手錶主畫面換成心率，超過就放慢，' : '每公里試著講一句完整的話，講不完就放慢，'}上坡用走的也沒關係。`, null);
      tip(2, 'often', '這種跑一週可以排 2–3 次', '輕鬆跑的量是耐力的底，跑得輕鬆才能常跑。', '中間穿插一天快的，不要連續兩天都拚。', null);
    } else {
      tip(5, 'longer', `距離加到 ${fmtKm(Math.round(T * 1.1 / 100) * 100)} 公里，速度不變`, '這個強度身體吃得下，先加量，再加速。', '每次最多加一成；連加三週後，安排一週減量。', { k: 'total', name: '距離', min: T * 1.05, unit: 'km' });
      tip(3, 'strides', '跑完加 4 趟 20 秒加速', '輕鬆跑容易越跑越拖，短加速能保持步頻和跑姿。', '最後 1 公里找平路，慢慢加到九成速度跑 20 秒，走路 40 秒再跑下一趟。', null);
      tip(1, 'often', '這個強度一週排 2–3 次', '輕鬆跑的量是耐力的底，跑得輕鬆才能常跑。', '中間穿插一天快的，不要連續兩天都拚。', null);
    }
  } else if (tips.length < 3) {
    if (m.halfPct <= 2.2 && !(m.drift > 5)) tip(2, 'faster', `平均配速推到 ${fmtPace(plan.avg)}`, `${m.cv <= 4 ? '配速夠平均' : '基本速度夠'}${ok(m.drift) ? `，心率漂移 ${pct(m.drift)}% 也在範圍內` : ''}，可以往上加一點。`, `照下面的每公里目標跑。過了 ${fmtKm(Math.round(T * 0.7 / 100) * 100)} 公里呼吸還穩，就守住，最後再加速。`, { k: 'pace', name: '平均配速', max: plan.avg + 2, unit: 'pace' });
    else tip(2, 'settle', '先把前後半跑平均，再談加速', `同樣的平均配速，這次前半 ${fmtPace(m.h1)}、後半 ${fmtPace(m.h2)}。`, `照下面的每公里目標跑，過半時看一次：比目標快超過 5 秒就收一點。`, { k: 'halfPct', name: '後半掉速', max: 2, unit: '%' });
    if (tips.length < 3) { const tempo = m.pace * (3600 / A.moving) ** 0.0566; tip(1.5, 'tempo', '每週加一次 20 分鐘節奏跑', '配速控制好了以後，要再進步，就得把能撐住的速度往上拉。', `暖身後用 ${fmtPace(tempo)} 左右連續跑 20 分鐘，累，但還說得出短句子。`, null); }
    if (tips.length < 3 && T < 25000) tip(1, 'long', `每週一次長跑，拉到 ${fmtKm(Math.round(T * 1.3 / 1000) * 1000)} 公里`, '先習慣更長的距離，原本的距離就會變輕鬆，配速也撐得住。', `用比這次每公里慢 45–60 秒的速度跑，目標是跑完，不是跑快。`, null);
    else if (tips.length < 3) tip(1, 'long', `長跑的最後 5 公里跑到 ${fmtPace(plan.avg)}`, '長距離的後段，比的是腿累了還能不能守住配速。', '兩週排一次就好。前面照輕鬆跑的速度，剩 5 公里再慢慢加上去。', null);
  }
  if (!A.hasHr) tip(0.5, 'hr', '下次戴著心率跑', '這份 GPX 沒有心率，看不出變慢是耐力不夠，還是配速沒抓好。', '手錶內建的光學心率就夠用，錶帶繫緊、離手腕骨一指寬。', null);

  tips.sort((a, b) => b.score - a.score);
  return { purpose, kind, headline, lead, checks, tips: tips.slice(0, 3), plan, numbers: { ...m, fadePct: f?.pct ?? 0, walkSec: m.walk?.sec ?? 0, total: T } };
}

function racePlan(A, m, kind, target) {
  const T = A.total, gain = { kick: 0.02, build: 0.015, even: 0.015 }[kind] || 0.01;
  const a = clamp(Math.round(T * 0.12 / 500) * 500, 500, 3000), b = Math.max(a + 500, Math.round(T * 0.8 / 500) * 500);
  return shapePlan(A, target || m.pace * (1 - gain), T > 2500 ? [['起步', 0, a, 1.02], ['中段', a, b, 1], ['收尾', b, T, 0.985]] : [['全程', 0, T, 1]], m.pace);
}
function easyPlan(A, m, maxHr, kind, target) {
  const p = ok(m.hr) && maxHr ? m.hr / maxHr : null;
  const slow = kind !== 'hard' ? 1 : p > 0.78 ? clamp(p / 0.74, 1.03, 1.2) : 1.04;
  return shapePlan(A, target || m.pace * slow, [['全程', 0, A.total, 1]], m.pace);
}
/* 把平均目標拆到每一段，總時間剛好等於平均目標 × 距離 */
function shapePlan(A, avg, shape, now) {
  const flat = A.flat(0, A.total) / A.total;
  const norm = A.total / sum(shape.map(([, a, b, k]) => A.flat(a, b) / flat * k));
  return { avg, now, shape, parts: shape.map(([label, from, to, k]) => ({ label, from, to, pace: avg * k * norm * (A.flat(from, to) / flat) / (to - from) })),
    at: (a, b) => { let t = 0; for (const [, f, e, k] of shape) { const s = Math.max(a, f), z = Math.min(b, e); if (z > s) t += A.flat(s, z) / flat * k * norm * avg; } return t / (b - a); } };
}

const tidyDist = d => [100, 200, 300, 400, 500, 600, 800, 1000, 1200, 1500, 1600, 2000, 3000, 5000].find(v => Math.abs(v - d) < v * 0.07) || Math.round(d / 50) * 50;
function intervalReview(A, reps, maxHr) {
  const n = reps.length, paces = reps.map(r => r.effort), avg = mean(paces), k = Math.max(1, Math.floor(n / 3));
  const early = mean(paces.slice(0, k)), late = mean(paces.slice(-k)), trend = gap(late, early), trendPct = (late - early) / avg * 100;
  const hi = reps.reduce((a, b) => (b.effort > a.effort ? b : a)), lo = reps.reduce((a, b) => (b.effort < a.effort ? b : a));
  const spread = (hi.effort - lo.effort) / avg * 100, dist = tidyDist(mean(reps.map(r => r.dist))), sec = mean(reps.map(r => r.pace)) * dist / 1000;
  const rests = reps.map(r => r.restSec).filter(ok), rest = mean(rests), walk = mean(reps.map(r => r.restPace).filter(ok)) > 520, what = walk && avg > 330 ? '跑走交替' : '間歇';
  const lead = [`每趟大約 ${dist} 公尺，平均 ${fmtPace(avg)}，中間${walk ? '走路' : '慢跑'}恢復 ${fmtDur(rest)}。`, `最快的是第 ${lo.i} 趟 ${fmtPace(lo.effort)}，最慢的是第 ${hi.i} 趟 ${fmtPace(hi.effort)}。`];
  let headline, kind;
  if (trendPct > 2.5) { kind = 'fade'; headline = `${n} 趟${what}，後面幾趟每公里慢了 ${Math.round(trend)} 秒`; lead.push('每一趟都一樣快，效果才完整。前面太快，後面的品質就會打折。'); }
  else if (spread <= 4) { kind = 'neat'; headline = `${n} 趟${what}都很整齊`; lead.push('從第一趟到最後一趟都守得住，強度抓得準。'); }
  else if (trendPct < -2.5) { kind = 'build'; headline = `${n} 趟${what}，越後面越快`; lead.push('最後還有餘力，前面幾趟可以再積極一點。'); }
  else { kind = 'rough'; headline = `${n} 趟${what}，快慢差了 ${gap(hi.effort, lo.effort)} 秒`; lead.push('平均夠快，但每一趟的落差偏大。'); }

  const checks = [
    { key: 'spread', label: '整齊度', value: `最快最慢差 ${pct(spread)}%`, level: grade3(spread, 4, 8), ...ruler(spread, 0, 16, 0, 4), note: `最快 ${fmtPace(lo.effort)}，最慢 ${fmtPace(hi.effort)}` },
    { key: 'trend', label: '後段', value: versus(-trend, `最後 ${k} 趟每公里`, `前 ${k} 趟`), level: grade3(trendPct, 2.5, 5), ...ruler(trendPct, -8, 10, -8, 2.5), note: `和前 ${k} 趟的平均比` },
  ];
  if (reps.every(r => r.hr)) { const h = reps.map(r => r.hr); checks.push({ key: 'load', label: '間歇時心率', value: `平均 ${Math.round(mean(h))}`, level: maxHr && mean(h) / maxHr < 0.8 ? 'mid' : 'good', ...ruler(maxHr ? mean(h) / maxHr * 100 : 88, 60, 100, 82, 97), note: maxHr ? `最大心率的 ${Math.round(mean(h) / maxHr * 100)}%` : `第 1 趟 ${Math.round(h[0])}，最後一趟 ${Math.round(h.at(-1))}` }); }
  checks.push(stopCheck(A, 25));

  const aim = kind === 'fade' ? avg * 1.005 : kind === 'neat' ? avg * 0.99 : avg, tips = [];
  const each = p => `${fmtTime(p * dist / 1000)}（${fmtPace(p)}/km）`;
  if (kind === 'fade') tips.push({ key: 'start', title: `第一趟放慢到 ${each(aim)}`, why: `這次前 ${k} 趟平均 ${fmtPace(early)}，最後 ${k} 趟剩 ${fmtPace(late)}。`, how: '前兩趟跑完要覺得還能更快，後面才守得住。', goal: { k: 'trendPct', name: '後段掉速', max: 2.5, unit: '%' } }, { key: 'rest', title: `恢復時間加到 ${fmtDur(Math.round(rest * 1.25 / 10) * 10)}`, why: '每趟之間沒恢復夠，後面的速度就上不來。', how: '走路或慢跑到呼吸緩下來再出發。等每趟都一樣快了，再把恢復縮回來。', goal: null });
  if (kind === 'neat' && what === '跑走交替') tips.push({ key: 'more', title: `每段多跑 ${Math.max(50, Math.round(dist * 0.2 / 50) * 50)} 公尺，走路時間不變`, why: `${n} 段跑步的速度幾乎一樣，可以開始把跑的部分拉長。`, how: '一週加一次就好，連續兩次都守得住再往上加。', goal: { k: 'repDist', name: '每段跑的距離', min: dist * 1.1, unit: 'm' } });
  else if (kind === 'neat') tips.push({ key: 'more', title: `多跑 1 趟，或每趟快到 ${each(aim)}`, why: `${n} 趟的落差只有 ${pct(spread)}%，還有空間。`, how: '兩個只選一個。先加趟數，下下次再加速度。', goal: { k: 'reps', name: '趟數', min: n + 1, unit: '' } });
  if (kind === 'build') tips.push({ key: 'even', title: `一開始就跑 ${each(aim)}`, why: `前 ${k} 趟比最後 ${k} 趟每公里慢 ${Math.round(-trend)} 秒。`, how: '暖身加 2–3 趟 80 公尺加速，第一趟就能進入狀況。', goal: { k: 'spread', name: '快慢落差', max: 4, unit: '%' } });
  if (kind === 'rough') tips.push({ key: 'even', title: `每趟都抓 ${each(aim)}`, why: `最快最慢差了 ${gap(hi.effort, lo.effort)} 秒。`, how: '跑到一半看一次時間，不要等到最後才發現太快或太慢。', goal: { k: 'spread', name: '快慢落差', max: 4, unit: '%' } });
  tips.push({ key: 'easy', title: '隔天排休息或慢跑', why: '身體是在休息的時候變強的，連續兩天高強度只會越跑越累。', how: '一週最多排兩次高強度，中間至少隔一天。', goal: null });
  if (tips.length < 3) tips.push({ key: 'warm', title: '暖身跑滿 10 分鐘再開始', why: '第一趟通常最難抓，身體熱了，配速才會準。', how: '慢跑 10 分鐘，接 3 趟 80 公尺漸快，休息 2 分鐘再開始第一趟。', goal: null });
  return { purpose: 'interval', kind, headline, lead, checks, tips: tips.slice(0, 3), plan: null, reps, aim, repDist: dist, numbers: { pace: A.pace(0, A.total), hr: A.hr(), trendPct, spread, reps: n, repDist: dist, repPace: avg, stopPct: A.rest / A.elapsed * 100, total: A.total } };
}

/* --- 健走登山 --- */
function hikeReview(A) {
  const T = A.total, m = { total: T, pace: A.pace(0, T), stopPct: A.rest / A.elapsed * 100, hr: A.hr() }, checks = [], tips = [], lead = [];
  let climb = null;
  if (A.gain > 100 && A.gain / T > 0.02) {
    const c = [];
    for (let i = 1; i < A.x.length; i++) if (A.grade[i] > 0.04) { const u = A.climb(A.x[i - 1], A.x[i]); if (u > 0) c.push([u, A.time(A.x[i - 1], A.x[i])]); }
    const total = sum(c.map(v => v[0])); let acc = 0; const h = [[0, 0], [0, 0]];
    for (const [u, t] of c) { const b = h[acc < total / 2 ? 0 : 1]; b[0] += u; b[1] += t; acc += u; }
    const rate = ([u, t]) => u / t * 3600;
    if (total > 80 && h[0][1] && h[1][1]) { climb = { all: total / sum(c.map(v => v[1])) * 3600, a: rate(h[0]), b: rate(h[1]) }; m.vam = climb.all; m.vamDrop = (1 - climb.b / climb.a) * 100; }
  }
  const longest = [...A.stops].sort((a, b) => b.sec - a.sec)[0], n = A.stops.filter(s => s.sec >= 120).length;
  if (climb) {
    checks.push({ key: 'vam', label: '爬升速率', value: `每小時 ${Math.round(climb.all)} 公尺`, level: 'info', ...ruler(climb.all, 0, 900, 250, 600), note: '只算上坡、不含休息。一般健行多在 250–500' });
    checks.push({ key: 'half', label: '前後段爬坡', value: Math.abs(m.vamDrop) < 5 ? '一樣快' : `後段${m.vamDrop > 0 ? '慢' : '快'} ${Math.round(Math.abs(m.vamDrop))}%`, level: grade3(m.vamDrop, 15, 30), ...ruler(m.vamDrop, -40, 60, -40, 15), note: `前半每小時 ${Math.round(climb.a)} 公尺，後半 ${Math.round(climb.b)} 公尺` });
  } else {
    m.h1 = A.pace(0, T / 2); m.h2 = A.pace(T / 2, T); m.halfPct = (m.h2 / m.h1 - 1) * 100;
    checks.push({ key: 'half', label: '前後半', value: Math.abs(m.halfPct) < 2 ? '一樣快' : `後半${m.halfPct > 0 ? '慢' : '快'} ${Math.round(Math.abs(m.halfPct))}%`, level: grade3(m.halfPct, 8, 18), ...ruler(m.halfPct, -25, 40, -25, 8), note: `前半 ${fmtKph(m.h1)} km/h，後半 ${fmtKph(m.h2)} km/h` });
  }
  checks.push({ key: 'stop', label: '休息', value: A.rest > 30 ? `佔全程 ${Math.round(m.stopPct)}%` : '沒有停', level: grade3(m.stopPct, 22, 35), ...ruler(m.stopPct, 0, 60, 0, 22), note: longest ? `共 ${fmtDur(A.rest)}，最長一次 ${fmtDur(longest.sec)}` : '從頭到尾連續完成' });

  const name = climb ? '爬升' : '步調';
  if (climb && m.vamDrop > 15) { lead.push(`前半段每小時爬升 ${Math.round(climb.a)} 公尺，後半只剩 ${Math.round(climb.b)} 公尺。`); }
  else if (climb) lead.push(`上坡平均每小時爬升 ${Math.round(climb.all)} 公尺，前後段差距不大。`);
  else lead.push(`平均時速 ${fmtKph(m.pace)} 公里，前半 ${fmtKph(m.h1)}、後半 ${fmtKph(m.h2)}。`);
  lead.push(A.rest > 30 ? `總共 ${fmtTime(A.elapsed)}，其中移動 ${fmtTime(A.moving)}、休息 ${fmtDur(A.rest)}${n ? `，超過 2 分鐘的休息有 ${n} 次` : ''}。` : `總共 ${fmtTime(A.elapsed)}，一路沒有停。`);
  const slowed = climb ? m.vamDrop > 15 : m.halfPct > 10;
  const headline = slowed ? (climb ? `前段爬太快，後段爬升慢了 ${Math.round(m.vamDrop)}%` : `後半越走越慢，慢了 ${Math.round(m.halfPct)}%`) : m.stopPct > 30 ? `走得穩，但休息佔了 ${Math.round(m.stopPct)}%` : `${name}很穩，從頭到尾沒有明顯變慢`;
  if (slowed) tips.push({ key: 'start', title: '前 30 分鐘走慢一點', why: climb ? `開頭每小時 ${Math.round(climb.a)} 公尺，超過後面撐得住的速度。` : '一開始的速度比後面撐得住的快。', how: '走到能邊走邊聊天的程度，等身體熱了再加快。', goal: climb ? { k: 'vamDrop', name: '後段爬升變慢', max: 15, unit: '%' } : { k: 'halfPct', name: '後半變慢', max: 8, unit: '%' } });
  if (m.stopPct > 22) tips.push({ key: 'rest', title: '休息改成短而固定', why: `最長一次停了 ${fmtDur(longest.sec)}，停太久肌肉會冷，再出發更吃力。`, how: '每走 50 分鐘休 5–10 分鐘，坐下就補水、吃點東西。', goal: { k: 'stopPct', name: '休息比例', max: 22, unit: '%' } });
  if (climb && !slowed) tips.push({ key: 'more', title: `下次挑爬升 ${Math.round(A.gain * 1.15 / 50) * 50} 公尺左右的路線`, why: '這趟的爬升你走得很穩，可以再加一點。', how: '爬升和距離一次只加一項，每次加一到兩成。', goal: { k: 'gain', name: '爬升', min: A.gain * 1.1, unit: 'm' } });
  if (climb) tips.push({ key: 'down', title: '下坡小步走，保留大腿', why: `這趟下降 ${Math.round(A.loss)} 公尺，隔天腿痠大多來自下坡。`, how: '膝蓋微彎、步伐縮小、用登山杖分擔；平常可以練分腿蹲。', goal: null });
  if (!climb && !slowed && T > 20000) tips.push({ key: 'time', title: `同樣距離，總時間目標 ${fmtTime(Math.round(A.elapsed * 0.97 / 60) * 60)}`, why: `前後半速度幾乎一樣，這個距離你走得穩。${A.rest > 1200 ? `光是 ${fmtDur(A.rest)}的休息，就有不少時間可以省。` : ''}`, how: '先從休息時間下手，走路的速度不用變。', goal: { k: 'elapsed', name: '總時間', max: A.elapsed * 0.985, unit: 'time' } });
  else if (!climb && !slowed) tips.push({ key: 'more', title: `距離加到 ${fmtKm(Math.round(T * 1.1 / 100) * 100)} 公里`, why: '前後半速度差不多，體力還有空間。', how: '先加距離、不加速度，每次最多加一成。', goal: { k: 'total', name: '距離', min: T * 1.05, unit: 'km' } });
  if (!A.hasHr) tips.push({ key: 'hr', title: '下次戴著心率走', why: '這份 GPX 沒有心率，看不出是體力還是節奏的問題。', how: '爬坡時心率一直上升、降不下來，就是該放慢的訊號。', goal: null });
  if (tips.length < 3) tips.push({ key: 'stairs', title: '平日每週爬一次樓梯 20 分鐘', why: '上坡用的是大腿和臀部，平地走路練不太到。', how: '背平常的背包，用還能講話的速度上樓，搭電梯下來，膝蓋比較不吃力。', goal: null });
  if (tips.length < 3) tips.push({ key: 'brisk', title: '每週快走一次 40 分鐘', why: '平常的底子夠，長距離後段才不會慢下來。', how: '走到微喘、還能講話的速度，手臂跟著擺。', goal: null });
  m.gain = A.gain; m.elapsed = A.elapsed;
  return { purpose: 'hike', kind: slowed ? 'fade' : 'even', headline, lead, checks, tips: tips.slice(0, 3), plan: null, numbers: m };
}

/* --- 騎車 --- */
function rideReview(A) {
  const T = A.total, m = { total: T, pace: A.pace(0, T), stopPct: A.rest / A.elapsed * 100, hr: A.hr(), cad: A.cad(), pwr: A.pwr(), gain: A.gain }, checks = [], tips = [], lead = [];
  // 前後半用平路段比，排除爬坡和下坡的影響
  const flat = (a, b) => { let d = 0, t = 0; for (let i = 1; i < A.x.length; i++) if (A.x[i] > a && A.x[i] <= b && (!A.grade || Math.abs(A.grade[i]) < 0.012)) { d += A.x[i] - A.x[i - 1]; t += A.time(A.x[i - 1], A.x[i]); } return d > T * 0.08 ? t / d * 1000 : null; };
  const h1 = flat(0, T / 2), h2 = flat(T / 2, T);
  checks.push(stopCheck(A, 8));
  if (h1 && h2) { m.halfPct = (h2 / h1 - 1) * 100; checks.push({ key: 'half', label: '平路均速', value: Math.abs(m.halfPct) < 2 ? '前後半一樣' : `後半${m.halfPct > 0 ? '慢' : '快'} ${Math.round(Math.abs(m.halfPct))}%`, level: grade3(m.halfPct, 5, 12), ...ruler(m.halfPct, -20, 30, -20, 5), note: `前半 ${fmtKph(h1)} km/h，後半 ${fmtKph(h2)} km/h，風向也會影響` }); }
  if (m.cad) checks.push({ key: 'cad', label: '踏頻', value: `每分鐘 ${Math.round(m.cad)} 轉`, level: m.cad >= 78 ? 'good' : 'mid', ...ruler(m.cad, 50, 110, 80, 95), note: '沒踩踏的時間不算' });
  if (m.pwr && A.hasHr && A.moving > 2400) { const e = (a, b) => A.pwr(a, b) / A.hr(a, b); m.drift = (1 - e(T / 2, T) / e(T * 0.05, T / 2)) * 100; if (ok(m.drift)) checks.push({ ...driftCheck(m), note: `同樣一下心跳，後半的功率${m.drift > 0 ? '少' : '多'}了 ${pct(m.drift)}%` }); }
  let climb = null;
  if (A.gain > 80) { let u = 0, t = 0; for (let i = 1; i < A.x.length; i++) if (A.grade[i] > 0.03) { u += A.climb(A.x[i - 1], A.x[i]); t += A.time(A.x[i - 1], A.x[i]); } if (u > 60) { climb = m.vam = u / t * 3600; checks.push({ key: 'vam', label: '爬坡速率', value: `每小時 ${Math.round(climb)} 公尺`, level: 'info', ...ruler(climb, 0, 1500, 500, 1000), note: '坡度 3% 以上的路段' }); } }
  const slowed = m.halfPct > 5;
  lead.push(`移動均速 ${fmtKph(m.pace)} km/h${A.rest > 60 ? `，連停留算進去是 ${(T / A.elapsed * 3.6).toFixed(1)} km/h` : ''}。`);
  if (slowed) lead.push(`平路段後半比前半慢 ${Math.round(m.halfPct)}%，如果不是逆風，就是前面出力太多。`);
  if (A.gain > 80) lead.push(`總爬升 ${Math.round(A.gain)} 公尺${climb ? `，爬坡時每小時上升 ${Math.round(climb)} 公尺` : ''}。`);
  const headline = m.stopPct > 20 ? `騎起來 ${fmtKph(m.pace)} km/h，但停留佔了 ${Math.round(m.stopPct)}%` : slowed ? `後半平路慢了 ${Math.round(m.halfPct)}%，前面用太多力` : `節奏很穩，平均 ${fmtKph(m.pace)} km/h`;
  if (slowed) tips.push({ key: 'start', title: '前三分之一收一點力', why: `平路均速從 ${fmtKph(h1)} 掉到 ${fmtKph(h2)} km/h。`, how: '開頭 20 分鐘用較輕的齒比暖開，起步和過彎後不要猛踩。', goal: { k: 'halfPct', name: '後半平路變慢', max: 5, unit: '%' } });
  if (m.cad && m.cad < 78) tips.push({ key: 'cadence', title: `踏頻從 ${Math.round(m.cad)} 拉到 ${Math.round(m.cad + 6)}`, why: '踏頻低等於每一下都踩很重，腿會比心肺先累。', how: '同樣速度下降一檔，平路練 5 分鐘、休 5 分鐘，做 3 組。', goal: { k: 'cad', name: '踏頻', min: Math.round(m.cad + 3), unit: '' } });
  if (m.stopPct > 12) tips.push({ key: 'stop', title: '把停留集中成一到兩次', why: `停了 ${A.stops.length} 次、共 ${fmtDur(A.rest)}，每次重新起步都多花力氣。`, how: '出發前先看好補給點，補水在車上完成。', goal: { k: 'stopPct', name: '停留比例', max: 12, unit: '%' } });
  if (A.moving > 5400) tips.push({ key: 'fuel', title: '出發 30 分鐘就開始吃', why: `騎了 ${fmtDur(A.moving)}，等到餓才吃，已經來不及補了。`, how: '每小時吃 30–60 克碳水，約一根香蕉加一包能量膠；水每 15 分鐘喝幾口。', goal: null });
  tips.push({ key: 'faster', title: `同一條路線，均速目標 ${(3600 / m.pace * 1.02).toFixed(1)} km/h`, why: '小幅加 2%，才看得出是體能進步，還是只是順風。', how: '選風小的日子，用同樣的時段和路線比。', goal: { k: 'pace', name: '均速', max: m.pace / 1.015, unit: 'kph' } });
  if (tips.length < 3) tips.push({ key: 'steady', title: '每週一次 40 分鐘不停車的平路', why: '連續踩不中斷，最看得出耐力有沒有進步。', how: '找河濱或環湖路線，維持還能講短句的力道，全程不滑行。', goal: null });
  if (tips.length < 3) tips.push({ key: 'hillrep', title: '找一段 5 分鐘的坡，騎 3 趟', why: '同樣的時間，爬坡最能練到腿和心肺。', how: '坐著踩、踏頻 70 以上，下坡當休息。三趟時間差不多，下次再加一趟。', goal: null });
  return { purpose: 'ride', kind: slowed ? 'fade' : 'even', headline, lead, checks, tips: tips.slice(0, 3), plan: null, numbers: m };
}

/* --- 入口 --- */
function review(A, { purpose = 'auto', maxHr = null, target = null } = {}) {
  if (!A.timed) return null;
  if (A.sport === 'hike') return hikeReview(A);
  if (A.sport === 'ride') return rideReview(A);
  const reps = purpose === 'auto' || purpose === 'interval' ? findReps(A) : null;
  if (reps) return { ...intervalReview(A, reps, maxHr), auto: purpose === 'auto' };
  const hr = A.hr();
  const guess = purpose === 'easy' || purpose === 'race' ? purpose : maxHr && hr && hr / maxHr < 0.8 ? 'easy' : 'race';
  return { ...runReview(A, guess, maxHr, target), auto: purpose === 'auto', noReps: purpose === 'interval' };
}
