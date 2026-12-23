/* ================================================================
   2. 讀檔：GPX、TCX、FIT 都整理成同一種活動
      { name, type, points: [{ t, lat, lon, ele, hr, cad, pwr, dist, brk }], timed, gps, byDist, total, notes }
      gps：有沒有軌跡（跑步機沒有）　byDist：距離用手錶記的，不從軌跡算
   ================================================================ */
class FileError extends Error {}

const blank = () => ({ t: null, lat: null, lon: null, ele: null, hr: null, cad: null, pwr: null, dist: null, spd: null });
const num = s => { const v = parseFloat(s); return Number.isFinite(v) ? v : null; };
const within = (v, lo, hi) => (v !== null && v >= lo && v <= hi ? v : null);
const when = s => { const t = Date.parse((s || '').trim()); return Number.isFinite(t) ? t : null; };

/* 手錶給的名稱常常只有編號（6860622783_ACTIVITY.fit、Zepp20260101070000.fit）或運動種類（跑步機、Running），不拿來當活動名稱 */
function cleanName(file) {
  const s = file.replace(/(\.(gpx|tcx|fit|gz|zip))+$/i, ''), words = s.replace(/\d{6,}|[\s\d._:()+-]+/g, ' ').trim();
  return /^((activity|export|workout|track|default|zepp|indoor|outdoor|treadmill|run(ning)?|walk(ing)?|cycling|t|z|室內|戶外|室外|跑步機?|健走|騎車|騎行)\s*)*$/i.test(words) ? '' : s;
}

/* src 是文字（GPX、TCX）或 Uint8Array（FIT） */
function readActivity(src, fileName = '') {
  const file = typeof src === 'string' ? readXML(src) : readFIT(src), notes = [];
  const swim = file.parts.filter(p => /swim/i.test(p.type)), parts = file.parts.filter(p => !swim.includes(p));
  if (swim.length && !parts.length) throw new FileError(tx('這是游泳的紀錄。目前只看得懂跑步、騎車和健走。', 'This is a swim. Only runs, rides, hikes and walks are supported for now.'));

  // 一個檔裡有好幾次活動（三鐵，或中間隔超過 4 小時）：只分析最長的那次
  const all = [];
  for (const part of parts) {
    const count = sum(part.segs.map(s => s.length)), timed = sum(part.segs.map(s => s.filter(p => p.t !== null).length)) > 0.9 * count;
    if (!timed) { if (count) all.push({ ...part, timed, segs: part.segs }); continue; }
    const segs = part.segs.map(s => s.filter(p => p.t !== null).filter((p, i, a) => !(i && i + 1 < a.length && p.t > a[i + 1].t && p.t - a[i - 1].t > 36e5)))        // 只有一點跳到很久以後：那一點的時間壞了
      .filter(s => s.length > 1).sort((a, b) => a[0].t - b[0].t), groups = [];
    for (const s of segs) { const g = groups[groups.length - 1]; if (g && s[0].t - g[g.length - 1].at(-1).t < 4 * 3600e3) g.push(s); else groups.push([s]); }
    for (const g of groups) all.push({ ...part, timed, segs: g, total: groups.length > 1 ? null : part.total });
  }
  if (!all.length) throw new FileError(tx('這份紀錄裡沒有逐點的資料，沒辦法分析。', 'This file has no point-by-point data to analyze.'));
  for (const a of all) {
    a.points = a.segs.flatMap(s => s.map((p, i) => ({ ...p, brk: i === 0 || !!p.brk })));
    a.steady = distances(a); a.route = a.points.filter(p => p.lat !== null); a.far = a.steady ? a.steady : lengthOf(a.route);
  }
  all.sort((a, b) => b.far - a.far);
  if (all.length > 1 || (swim.length && parts.length)) { const n = all.length + swim.length; notes.push(() => tx(`這個檔裡有 ${n} 次活動，這裡分析的是最長的一次。`, `This file holds ${n} activities. Only the longest one is analyzed here.`)); }

  const { type, timed, total, steady, route } = all[0]; let { points } = all[0];
  // 有些 App 在室內也會寫一個不動的座標，所以要看有沒有真的移動
  const la = route.map(p => p.lat), lo = route.map(p => p.lon), low = a => a.reduce((x, y) => Math.min(x, y)), top = a => a.reduce((x, y) => Math.max(x, y));
  const gps = route.length > 9 && route.length > points.length * 0.05 && meters({ lat: low(la), lon: low(lo) }, { lat: top(la), lon: top(lo) }) > 30;
  const byDist = timed && steady > 100 && (!gps || Math.abs(steady / lengthOf(route) - 1) < 0.2);
  if (!gps && !byDist) throw new FileError(tx('這份紀錄沒有距離，也沒有 GPS，看不出配速。可能是重訓，或手錶當時沒有記距離。', 'This file has neither distance nor GPS, so there’s no pace to read. It may be a strength session, or the watch didn’t record distance.'));

  points = points.filter(p => (byDist ? p.dist !== null : p.lat !== null));
  if (byDist && gps) fillRoute(points);
  let far = steady;
  if (byDist && total) {
    const r = total / steady;
    if (gps ? Math.abs(r - 1) < 0.03 : r > 0.6 && r < 1.67) far = total;
    // 存檔時照跑步機的數字校正過，通常只有總距離會改，逐秒的資料沒改
    if (!gps && far === total && Math.abs(r - 1) > 0.005) notes.push(fix => !fix && tx(`檔案寫的總距離是 ${(total / 1000).toFixed(2)} 公里，逐秒加起來卻是 ${(steady / 1000).toFixed(2)} 公里，配速照總距離換算。`, `The file’s total distance is ${(total / 1000).toFixed(2)} km, but its second-by-second data adds up to ${(steady / 1000).toFixed(2)} km. Paces here follow the total.`));
  }
  if (file.broken) notes.push(() => tx('檔案後段不完整，只分析讀得到的部分。', 'The end of this file is damaged, so only the readable part is analyzed.'));
  const realTime = timed && new Set(points.map(p => p.t)).size > points.length * 0.5;       // 有些檔案每點都是同一個時間
  return { name: file.name || cleanName(fileName), type: type || '', points, timed: realTime, gps, byDist: byDist && realTime, total: far, notes };
}
const lengthOf = P => { let d = 0; for (let i = 1; i < P.length; i++) if (!P[i].brk) d += meters(P[i - 1], P[i]); return d; };

/* 整理手錶記的距離，回傳總長（沒有就是 0）。沒有距離但有速度的，用速度乘時間補 */
function distances({ points: P, timed }) {
  if (!timed) return 0;
  if (P.filter(p => p.dist !== null).length < P.length * 0.5) {
    if (P.filter(p => p.spd !== null).length < P.length * 0.5) return 0;
    // 手錶偶爾會漏記一兩秒（空白，或突然變成 0）。前後都還在跑，就用前後的平均補上
    const v = P.map(p => p.spd ?? 0);
    for (let i = 1; i < P.length; i++) {
      let j = i; while (j < P.length && !v[j]) j++;
      if (j > i && j < P.length && P[j].t - P[i - 1].t <= 4000 && Math.min(v[i - 1], v[j]) > 1) v.fill((v[i - 1] + v[j]) / 2, i, j);
      i = j;
    }
    let d = 0; P.forEach((p, i) => { const dt = i ? (p.t - P[i - 1].t) / 1000 : 0; if (dt > 0 && dt < 30) d += v[i] * dt; p.dist = d; });
  }
  // 一筆一筆往上加。有的檔案每圈歸零，也有的夾著一兩筆壞掉的數字，都不能讓總長跟著跑掉
  const follows = (q, p, limit = Infinity) => q && p.dist >= q.dist && p.t - q.t <= limit && p.dist - q.dist <= Math.max(50, (p.t - q.t) * 0.06);         // 每秒最多 60 公尺
  let last = 0, ref = null, was = null;
  for (const p of P) {
    if (p.dist === null) continue;
    const now = { dist: p.dist, t: p.t };
    if (!ref) ref = now;
    else if (follows(ref, p)) { last += p.dist - ref.dist; ref = now; }
    else if (follows(was, p, 1e4)) { last += p.dist - was.dist; ref = now; was = null; }             // 剛才變小的那筆是壞的，接回原本的
    else if (p.dist < ref.dist) { was = ref; ref = now; }                                            // 歸零，或是壞掉的一筆
    p.dist = last;
  }
  return last;
}
/* 斷訊時沒有座標的點：照距離補在前後兩點的連線上 */
function fillRoute(P) {
  const known = P.map((p, i) => (p.lat !== null ? i : -1)).filter(i => i >= 0); let k = 0;
  P.forEach((p, i) => {
    if (p.lat !== null) return;
    while (k + 1 < known.length && known[k + 1] < i) k++;
    const a = P[known[k]], b = P[known[Math.min(k + 1, known.length - 1)]], f = known[k] > i ? 0 : clamp((p.dist - a.dist) / (b.dist - a.dist || 1), 0, 1);
    p.fill = [a.lat + (b.lat - a.lat) * f, a.lon + (b.lon - a.lon) * f];
  });
  for (const p of P) if (p.fill) { [p.lat, p.lon] = p.fill; delete p.fill; }
}

/* ---------- GPX 和 TCX（都是 XML） ---------- */
function readXML(text) {
  const parse = s => new DOMParser().parseFromString(s, 'application/xml'), broken = d => d.getElementsByTagName('parsererror').length > 0;
  text = text.replace(/^[\uFEFF\s]+/, '');
  let doc = parse(text);
  // 有些 App 匯出時漏了命名空間宣告：拿掉前綴再試一次
  if (broken(doc)) doc = parse(text.replace(/<(\/?)[\w.-]+:/g, '<$1').replace(/\s[\w.-]+:[\w.-]+\s*=\s*("[^"]*"|'[^']*')/g, ''));
  const all = (tag, root = doc) => [...root.getElementsByTagNameNS('*', tag)];
  if (broken(doc)) {
    if (/<(gpx|TrainingCenterDatabase)\b/.test(text)) throw new FileError(tx('檔案內容不完整，讀不出來。請從原本的 App 重新匯出一次。', 'This file is incomplete and can’t be read. Export it again from the original app.'));
    throw new FileError(tx('看不懂這個檔案。請匯入 GPX、TCX 或 FIT。', 'This file type isn’t supported. Import a GPX, TCX or FIT file.'));
  }
  if (all('TrainingCenterDatabase').length) return readTCX(all);
  if (all('gpx').length) return readGPX(all);
  throw new FileError(tx('這不是運動紀錄檔。請匯入 GPX、TCX 或 FIT。', 'This isn’t a workout file. Import a GPX, TCX or FIT file.'));
}
const child = (el, tag) => el && [...el.children].find(c => c.localName === tag)?.textContent.trim();

function readGPX(all) {
  const usable = p => p.lat !== null && p.lon !== null && Math.abs(p.lat) <= 90 && Math.abs(p.lon) <= 180 && (p.lat || p.lon);
  const read = el => {
    const p = { ...blank(), lat: num(el.getAttribute('lat')), lon: num(el.getAttribute('lon')) };
    for (const n of el.getElementsByTagName('*')) {
      const k = n.localName.toLowerCase(), v = n.textContent;
      if (k === 'ele') p.ele = num(v);
      else if (k === 'time') p.t = when(v);
      else if (k === 'hr' || k === 'heartrate') p.hr = within(num(v), 30, 240);
      else if (k === 'cad' || k === 'cadence' || k === 'runcadence') p.cad = within(num(v), 0, 259);
      else if (k === 'power' || k === 'watts' || k === 'powerinwatts') p.pwr = within(num(v), 0, 2499);
    }
    return p;
  };
  const collect = (group, pt) => all(group).map(g => all(pt, g).map(read).filter(usable)).filter(s => s.length > 1);
  let segs = collect('trkseg', 'trkpt');
  if (!segs.length) segs = collect('rte', 'rtept');
  if (!segs.length) throw new FileError(tx('這個 GPX 裡沒有軌跡，可能只有地點標記，或是跑步機的紀錄。跑步機請改匯出 TCX 或 FIT。', 'This GPX has no track. It may hold only place markers, or come from a treadmill run. For treadmill runs, export TCX or FIT instead.'));
  const trk = all('trk')[0] || all('rte')[0];
  return { name: child(trk, 'name') || child(all('metadata')[0], 'name') || '', parts: [{ type: child(trk, 'type') || '', segs }] };
}

function readTCX(all) {
  const read = el => {
    const p = blank();
    for (const n of el.getElementsByTagName('*')) {
      const k = n.localName, v = n.children.length ? null : n.textContent;
      if (v === null) continue;
      if (k === 'Time') p.t = when(v);
      else if (k === 'LatitudeDegrees') p.lat = within(num(v), -90, 90);
      else if (k === 'LongitudeDegrees') p.lon = within(num(v), -180, 180);
      else if (k === 'AltitudeMeters') p.ele = num(v);
      else if (k === 'DistanceMeters') p.dist = within(num(v), 0, 1e7);
      else if (k === 'Value' && n.parentNode.localName === 'HeartRateBpm') p.hr = within(num(v), 30, 240);
      else if (k === 'Cadence' || k === 'RunCadence') p.cad = within(num(v), 0, 254) ?? p.cad;
      else if (k === 'Watts') p.pwr = within(num(v), 0, 2499);
      else if (k === 'Speed') p.spd = within(num(v), 0, 60);
    }
    if (p.lat === null || p.lon === null || (!p.lat && !p.lon)) p.lat = p.lon = null;
    return p;
  };
  const acts = all('Activity');
  if (!acts.length) throw new FileError(tx('這個 TCX 是路線，不是運動紀錄。請匯出「活動」。', 'This TCX is a course, not a workout. Export the activity instead.'));
  const parts = acts.map(a => {
    return { type: a.getAttribute('Sport') || '', total: sum(all('Lap', a).map(l => num(child(l, 'DistanceMeters')) || 0)) || null, segs: [all('Trackpoint', a).map(read)] };
  });
  const title = child(all('Plan')[0], 'Name') || child(acts[0], 'Notes') || '';
  return { name: title.length <= 60 && !title.includes('\n') ? cleanName(title) : '', parts };
}

/* ---------- FIT（手錶原生的二進位格式） ----------
   檔案由「定義」和「資料」交錯組成：定義說明接下來這種資料有哪些欄位、各佔幾個位元組，資料就照著排。
   只取用得到的幾種資料；欄位用編號存，編號的意思寫在 readFIT。 */
const FIT_KEEP = { 0: 'file', 18: 'session', 20: 'record', 21: 'event', 26: 'workout' };
const FIT_TYPES = [[1, 'getUint8', 0xff], [1, 'getInt8', 0x7f], [1, 'getUint8', 0xff], [2, 'getInt16', 0x7fff], [2, 'getUint16', 0xffff], [4, 'getInt32', 0x7fffffff], [4, 'getUint32', 0xffffffff], null, [4, 'getFloat32', NaN], [8, 'getFloat64', NaN], [1, 'getUint8', 0], [2, 'getUint16', 0], [4, 'getUint32', 0]];
const isFIT = b => b.length > 12 && String.fromCharCode(...b.subarray(8, 12)) === '.FIT';

function decodeFIT(bytes) {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength), out = { file: [], session: [], record: [], event: [], workout: [], broken: false };
  const value = (p, size, type, little) => {
    if (type === 7) return new TextDecoder().decode(bytes.subarray(p, p + size)).split('\0')[0].trim() || null;
    if (type === 13) return bytes.slice(p, p + size);
    const T = FIT_TYPES[type]; if (!T || size < T[0]) return null;      // 不認得，或欄位比型別還短：當作沒有
    const x = v[T[1]](p, little); return x === T[2] || Number.isNaN(x) ? null : x;
  };
  let p = 0;
  try {
    while (p + 12 <= bytes.length && String.fromCharCode(...bytes.subarray(p + 8, p + 12)) === '.FIT') {      // 有些檔案是好幾段接在一起
      const head = bytes[p], size = v.getUint32(p + 4, true), end = size && p + head + size <= bytes.length ? p + head + size : bytes.length;
      if (end === bytes.length && size && p + head + size > bytes.length) out.broken = true;
      const defs = {}; let last = 0; p += head;
      while (p < end) {
        const h = v.getUint8(p++), compact = h & 0x80, id = compact ? (h >> 5) & 3 : h & 15;
        if (!compact && h & 0x40) {                                     // 定義
          const little = !v.getUint8(p + 1), global = v.getUint16(p + 2, little), n = v.getUint8(p + 4), fields = []; p += 5;
          for (let i = 0; i < n; i++, p += 3) fields.push([v.getUint8(p), v.getUint8(p + 1), v.getUint8(p + 2) & 31]);
          let extra = 0; if (h & 0x20) { const m = v.getUint8(p++); for (let i = 0; i < m; i++, p += 3) extra += v.getUint8(p + 1); }
          defs[id] = { little, fields, extra, bucket: out[FIT_KEEP[global]] };
          continue;
        }
        const d = defs[id]; if (!d) throw new Error('no definition');
        const m = {};
        for (const [k, size2, type] of d.fields) {
          if (p + size2 > bytes.length) throw new RangeError('cut');
          if (d.bucket || k === 253) { const x = value(p, size2, type, d.little); if (x !== null) m[k] = x; }
          p += size2;
        }
        p += d.extra;
        if (m[253] !== undefined) last = m[253];
        else if (compact) { const o = h & 31; last += (o - (last & 31) + 32) & 31; m[253] = last; }          // 精簡時間：只記秒數的最後 5 個位元
        d.bucket?.push(m);
      }
      p = end + 2;                                                      // 檢查碼
    }
  } catch { out.broken = true; }
  return out;
}

const FIT_SPORT = { 1: 'running', 2: 'cycling', 21: 'cycling', 5: 'swimming', 11: 'walking', 17: 'hiking', 16: 'mountaineering', 35: 'hiking' };
function readFIT(bytes) {
  const F = decodeFIT(bytes), ms = s => (s + 631065600) * 1000, kind = F.file[0]?.[0];        // FIT 的時間從 1989-12-31 起算
  if (!F.record.length || (kind !== undefined && kind !== 4 && !F.session.length)) throw new FileError(F.broken ? tx('這個 FIT 檔壞了，讀不出來。請重新匯出一次。', 'This FIT file is damaged and can’t be read. Export it again.') : tx('這個 FIT 檔不是運動紀錄，可能是課表、路線或設定。請匯出「活動」。', 'This FIT file isn’t a workout. It may be a training plan, a course or settings. Export the activity instead.'));

  // 碼錶的停和開：重新開始後的第一點要標起來，中間那段算停留
  const timer = F.event.filter(e => e[0] === 0 && e[253]).sort((a, b) => a[253] - b[253]); let k = 0, off = false, back = false;
  const points = []; let packed = null, far = 0;
  for (const r of F.record) {
    if (r[253] === undefined) continue;
    while (k < timer.length && timer[k][253] <= r[253]) { const e = timer[k++][1]; if (e === 0) { back ||= off; off = false; } else if (e === 1 || e === 4 || e >= 8) off = true; }
    const p = blank(), deg = x => (x === undefined ? null : x * 180 / 2 ** 31), high = r[78] ?? r[2], speed = r[73] ?? r[6];
    p.t = ms(r[253]); p.lat = deg(r[0]); p.lon = deg(r[1]); p.hr = within(r[3] ?? null, 30, 240); p.pwr = within(r[7] ?? null, 0, 2499);
    if (p.lat === null || p.lon === null || (!p.lat && !p.lon)) p.lat = p.lon = null;
    if (r[4] !== undefined) p.cad = r[4] + (r[53] || 0) / 128;
    if (high !== undefined) p.ele = high / 5 - 500;
    if (speed !== undefined) p.spd = speed / 1000;
    if (r[5] !== undefined) p.dist = r[5] / 100;
    else if (r[8]?.length === 3) { const d = (r[8][1] >> 4) | (r[8][2] << 4); far += packed === null ? 0 : (d - packed) & 0xfff; packed = d; p.dist = far / 16; }        // 舊手錶把速度和距離擠在 3 個位元組
    const same = points[points.length - 1];
    if (same && same.t === p.t) { for (const q in p) same[q] ??= p[q]; continue; }           // 有些手錶同一秒分成好幾筆
    if (back) { p.brk = true; back = false; }
    points.push(p);
  }
  const one = F.session.length < 2;
  const parts = (one ? [F.session[0] || {}] : F.session).map(s => {
    const a = ms(s[2] ?? 0), b = a + (s[7] || 0), mine = t => one || (t >= a && t <= b);
    return { type: FIT_SPORT[s[5]] || '', total: s[9] ? s[9] / 100 : null, segs: [points.filter(p => mine(p.t))] };
  });
  return { name: cleanName(F.workout[0]?.[8] || ''), parts, broken: F.broken };
}

/* ---------- 壓縮檔 ---------- */
const inflate = async (bytes, kind) => new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream(kind))).arrayBuffer());
/* ZIP：讀最後面的目錄，找出裡面的活動檔（Garmin 匯出的 FIT 就包在 ZIP 裡）。回傳 [{ name, open }] */
function unzip(bytes) {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength), out = []; let e = bytes.length - 22;
  while (e > Math.max(0, bytes.length - 70000) && v.getUint32(e, true) !== 0x06054b50) e--;
  if (e < 0 || v.getUint32(e, true) !== 0x06054b50) return out;
  let n = v.getUint16(e + 10, true), p = v.getUint32(e + 16, true);
  while (n-- > 0 && p + 46 <= bytes.length && v.getUint32(p, true) === 0x02014b50) {
    const method = v.getUint16(p + 10, true), size = v.getUint32(p + 20, true), full = v.getUint32(p + 24, true), nl = v.getUint16(p + 28, true), at = v.getUint32(p + 42, true);
    const name = new TextDecoder().decode(bytes.subarray(p + 46, p + 46 + nl)).split('/').pop(); p += 46 + nl + v.getUint16(p + 30, true) + v.getUint16(p + 32, true);
    if (!/^[^.].*\.(gpx|tcx|fit)(\.gz)?$/i.test(name) || full > 2e8) continue;
    const from = at + 30 + v.getUint16(at + 26, true) + v.getUint16(at + 28, true), body = bytes.subarray(from, from + size);
    out.push({ name, open: () => (method === 8 ? inflate(body, 'deflate-raw') : body) });
  }
  return out;
}
/* 不管副檔名，看內容決定怎麼讀。回傳 [{ name, src }] */
async function unpack(name, bytes, inside = false) {
  if (bytes[0] === 0x1f && bytes[1] === 0x8b) return unpack(name.replace(/\.gz$/i, ''), await inflate(bytes, 'gzip'), inside);
  if (!inside && bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 3) {
    const list = unzip(bytes);
    if (!list.length) throw new FileError(tx(`「${name}」裡面沒有 GPX、TCX 或 FIT。`, `“${name}” has no GPX, TCX or FIT inside.`));
    if (list.length > 60) throw new FileError(tx(`「${name}」裡面有 ${list.length} 個活動，太多了。請解開後一次選 60 個以內。`, `“${name}” holds ${list.length} activities, which is too many at once. Unzip it and pick up to 60.`));
    return (await Promise.all(list.map(async f => unpack(f.name, await f.open(), true)))).flat();
  }
  if (isFIT(bytes)) return [{ name, src: bytes }];
  const wide = bytes[0] === 0xff && bytes[1] === 0xfe ? 'utf-16le' : bytes[0] === 0xfe && bytes[1] === 0xff ? 'utf-16be' : 'utf-8';
  return [{ name, src: new TextDecoder(wide).decode(bytes) }];
}
