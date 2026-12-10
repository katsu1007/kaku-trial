/* 壁の線が無い境目で割れた区画をまとめる（かつ「線に沿ってなくてカクカク」・2026-12-01）。画面に触らない。
 *
 * 机・椅子の線と、すき間をふさぐ処理（RG.gap）で、壁の無い広い所が2つ以上の区画に割れることがある。その境目は線の無い所を
 * マス目でなぞるので、ガタガタになる（日本モウルドの事務室）。
 * となりどうしの区画の境目を 20cm おきに見て、境目を横切る図面の線が無い所（線の無い境目）が長く続く組をまとめる。
 * 線の無い境目は、続いた所が 1.2m 以上あること（短い開口がいくつも並ぶ境目は数えない）。2つの区画の間にドア（開口の一覧の扉）がある時はまとめない。
 * 広い所の中に浮いた 3㎡ 以下の切れ端は、まわりの6割以上が線の無い境目ならまとめる。
 * まとめない：線の無い境目が 2m 未満・境目の半分未満（浮いた切れ端は除く）、ドアの円弧のそば、違う部屋名、どちらにも便器（ブース）、
 * 階段（名前・文字）、広すぎる所（1つ 200㎡ 超・まとめて 500㎡ 超）、ほかの区画をいくつも囲む区画（図枠の内側）、手で囲んだ区画。
 * まとめた形は、区画をマスに塗って間のすき間（30cm まで）を埋め、外まわりをなぞって作る。広さは区画の合計。
 * 元の区画は split に覚えるので「細かい区画に分ける」で戻せる */

const pip = (x, y, P) => { let c = false; for (let i = 0, j = P.length - 1; i < P.length; j = i++) { const a = P[i], b = P[j]; if ((a[1] > y) !== (b[1] > y) && x < (b[0] - a[0]) * (y - a[1]) / (b[1] - a[1]) + a[0]) c = !c; } return c; };
const polyA = P => { let s = 0; for (let i = 0, j = P.length - 1; i < P.length; j = i++) s += (P[j][0] + P[i][0]) * (P[j][1] - P[i][1]); return Math.abs(s) / 2; };
const cross = (a, b, c, d) => { const o = (p, q, r) => (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]); const d1 = o(a, b, c), d2 = o(a, b, d), d3 = o(c, d, a), d4 = o(c, d, b); return d1 * d2 <= 0 && d3 * d4 <= 0 && !(d1 === 0 && d2 === 0); };
const STAIR = /階段|上り|下り|^UP$|^DN$/i;

/* 線の索引（1m のマス） */
function segIndex(segs) {
  const g = new Map();
  const add = (x, y, k) => { const key = x * 100003 + y; let a = g.get(key); if (!a) g.set(key, a = []); if (a[a.length - 1] !== k) a.push(k); };
  (segs || []).forEach((q, k) => { if (!q) return; const x0 = Math.floor(Math.min(q[0], q[2])), x1 = Math.floor(Math.max(q[0], q[2])), y0 = Math.floor(Math.min(q[1], q[3])), y1 = Math.floor(Math.max(q[1], q[3]));
    if ((x1 - x0 + 1) * (y1 - y0 + 1) <= 16) { for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) add(x, y, k); return; }
    /* 長い線は、線が通るマス（とそのとなり）だけに入れる */
    const L = Math.hypot(q[2] - q[0], q[3] - q[1]), n = Math.ceil(L / 0.25);
    for (let t = 0; t <= n; t++) { const x = q[0] + (q[2] - q[0]) * t / n, y = q[1] + (q[3] - q[1]) * t / n, cx = Math.floor(x), cy = Math.floor(y); for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) add(cx + dx, cy + dy, k); } });
  return (p, q) => { const xa = Math.floor(Math.min(p[0], q[0])), xb = Math.floor(Math.max(p[0], q[0])), ya = Math.floor(Math.min(p[1], q[1])), yb = Math.floor(Math.max(p[1], q[1]));
    for (let x = xa; x <= xb; x++) for (let y = ya; y <= yb; y++) for (const k of g.get(x * 100003 + y) || []) { const s = segs[k]; if (!s) continue; if (cross(p, q, [s[0], s[1]], [s[2], s[3]])) return true; }
    return false; };
}

/* いくつかの形を1つにする：マスに塗って、ほかの形とのすき間（gap まで）を埋め、外まわりをなぞる */
export function polyUnion(polys, gap = 0.3) {
  let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
  polys.forEach(P => P.forEach(p => { x0 = Math.min(x0, p[0]); y0 = Math.min(y0, p[1]); x1 = Math.max(x1, p[0]); y1 = Math.max(y1, p[1]); }));
  const span = Math.max(x1 - x0, y1 - y0); let cs = Math.max(0.03, span / 1200);
  x0 -= gap + cs * 2; y0 -= gap + cs * 2; x1 += gap + cs * 2; y1 += gap + cs * 2;
  const W = Math.ceil((x1 - x0) / cs), H = Math.ceil((y1 - y0) / cs);
  const lab = new Int16Array(W * H).fill(-1);
  polys.forEach((P, k) => { /* 横に切って塗る */
    for (let j = 0; j < H; j++) { const y = y0 + (j + 0.5) * cs, xs = [];
      for (let i = 0, m = P.length - 1; i < P.length; m = i++) { const a = P[i], b = P[m]; if ((a[1] > y) !== (b[1] > y)) xs.push(a[0] + (y - a[1]) * (b[0] - a[0]) / (b[1] - a[1])); }
      xs.sort((a, b) => a - b);
      for (let t = 0; t + 1 < xs.length; t += 2) { const i0 = Math.max(0, Math.ceil((xs[t] - x0) / cs - 0.5)), i1 = Math.min(W - 1, Math.floor((xs[t + 1] - x0) / cs - 0.5)); for (let i = i0; i <= i1; i++) lab[j * W + i] = k; } } });
  /* すき間を埋める：塗っていないマスの左右（上下）gap 以内に、違う形のマスがあれば塗る */
  const R = Math.max(1, Math.round(gap / cs)), fill = new Uint8Array(W * H);
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) { if (lab[j * W + i] >= 0) continue;
    let l = -1, r = -1, u = -1, d = -1, dl = 0, dr = 0, du = 0, dd = 0;
    for (let t = 1; t <= R && i - t >= 0; t++) if (lab[j * W + i - t] >= 0) { l = lab[j * W + i - t]; dl = t; break; }
    for (let t = 1; t <= R && i + t < W; t++) if (lab[j * W + i + t] >= 0) { r = lab[j * W + i + t]; dr = t; break; }
    for (let t = 1; t <= R && j - t >= 0; t++) if (lab[(j - t) * W + i] >= 0) { u = lab[(j - t) * W + i]; du = t; break; }
    for (let t = 1; t <= R && j + t < H; t++) if (lab[(j + t) * W + i] >= 0) { d = lab[(j + t) * W + i]; dd = t; break; }
    if ((l >= 0 && r >= 0 && l !== r && dl + dr <= R + 1) || (u >= 0 && d >= 0 && u !== d && du + dd <= R + 1)) fill[j * W + i] = 1; }
  const on = (i, j) => i >= 0 && j >= 0 && i < W && j < H && (lab[j * W + i] >= 0 || fill[j * W + i]);
  return traceCells(on, W, H, x0, y0, cs);
}

/* マス（on(i,j) が真のマス）の外まわりをなぞって形にする（外まわりの輪が2つ以上なら null） */
export function traceCells(on, W, H, x0, y0, cs, rings = false) {
  /* ふちの辺を集めて輪にする（左手に中） */
  const nxt = new Map(), key = (i, j) => i * 65536 + j;
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) { if (!on(i, j)) continue;
    if (!on(i, j - 1)) nxt.set(key(i, j), key(i + 1, j));
    if (!on(i + 1, j)) nxt.set(key(i + 1, j) + 0.5, key(i + 1, j + 1));
    if (!on(i, j + 1)) nxt.set(key(i + 1, j + 1) + 0.25, key(i, j + 1));
    if (!on(i - 1, j)) nxt.set(key(i, j + 1) + 0.75, key(i, j)); }
  /* 角で2本出る所があるので、点ごとの出る辺の一覧にする */
  const out = new Map(); nxt.forEach((b, a) => { const s = Math.floor(a); if (!out.has(s)) out.set(s, []); out.get(s).push(b); });
  /* 角で2本出る時は、内側へ曲がる方を選ぶ（角だけで接する所を1つの輪にしない） */
  const dirOf = (a, b) => [Math.floor(b / 65536) - Math.floor(a / 65536), (b % 65536) - (a % 65536)];
  const sArea = P => { let t = 0; for (let i = 0, j = P.length - 1; i < P.length; j = i++) t += (P[j][0] + P[i][0]) * (P[j][1] - P[i][1]); return t / 2; };
  let best = null, bestA = 0; const used = new Set(), loops = [], boundaries = [];
  for (const [s0, lst] of out) for (const b0 of lst) { const ek = s0 + ':' + b0; if (used.has(ek)) continue;
    const L = []; let s = s0, b = b0, guard = 0;
    while (guard++ < 4e6) { used.add(s + ':' + b); L.push(s); const din = dirOf(s, b); const prev = s; s = b;
      const cs2 = (out.get(s) || []).filter(x => !used.has(s + ':' + x)); if (!cs2.length) break;
      let c = cs2[0]; if (cs2.length > 1) { const tl = cs2.find(x => { const d = dirOf(s, x); return din[0] * d[1] - din[1] * d[0] > 0; }); if (tl !== undefined) c = tl; }
      b = c; if (s === s0 && b === b0) break; void prev; }
    const P = L.map(k => [x0 + Math.floor(k / 65536) * cs, y0 + (k % 65536) * cs]); const A = sArea(P); if (rings && A) boundaries.push(P); loops.push(A); if (Math.abs(A) > bestA) { bestA = Math.abs(A); best = P; } }
  if (rings) return boundaries;
  if (!best) return null;
  /* 外まわりの輪が2つ以上（角だけで接する・離れた所がある）なら、1つの形では表せないのでまとめない */
  const sg = Math.sign(sArea(best));
  if (loops.some(A => Math.sign(A) === sg && Math.abs(A) < bestA && Math.abs(A) > Math.max(0.3, bestA * 0.02))) return null;
  /* 一直線に並ぶ点を間引く（ダグラス・ポーカー法、1マス） */
  const dp = (P, eps) => { if (P.length < 4) return P; const keep = new Uint8Array(P.length); keep[0] = keep[P.length - 1] = 1; const st = [[0, P.length - 1]];
    while (st.length) { const [a, b] = st.pop(); let m = -1, md = eps; const A = P[a], B = P[b], dx = B[0] - A[0], dy = B[1] - A[1], LL = Math.hypot(dx, dy) || 1e-9;
      for (let k = a + 1; k < b; k++) { const d = Math.abs((P[k][0] - A[0]) * dy - (P[k][1] - A[1]) * dx) / LL; if (d > md) { md = d; m = k; } }
      if (m >= 0) { keep[m] = 1; st.push([a, m], [m, b]); } }
    return P.filter((_, k) => keep[k]); };
  const half = Math.floor(best.length / 2), Q = dp(best.slice(0, half + 1), cs * 1.01).concat(dp(best.slice(half).concat([best[0]]), cs * 1.01).slice(1, -1));
  return Q.map(p => [Math.round(p[0] * 1000) / 1000, Math.round(p[1] * 1000) / 1000]);
}

export function mergeOpen({ faces, open = {}, segs = [], doors = [], fixtures = [], texts = [], minOpen = 2, minShare = 0.5, minRun = 1.2, maxOne = 200, maxSum = 500, why = null, only = null }) {
  const F = (faces || []).filter(f => f && f.poly && f.poly.length >= 3 && f.area > 0);
  const bb = new Map(F.map(f => { let a = [1e9, 1e9, -1e9, -1e9]; f.poly.forEach(p => { a = [Math.min(a[0], p[0]), Math.min(a[1], p[1]), Math.max(a[2], p[0]), Math.max(a[3], p[1])]; }); return [f, a]; }));
  const faceAt = (x, y, skip) => { let best = null; for (const f of F) { if (f === skip) continue; const b = bb.get(f); if (x < b[0] || x > b[2] || y < b[1] || y > b[3]) continue; if (pip(x, y, f.poly) && (!best || f.area < best.area)) best = f; } return best; };
  const inP = f => { const b = bb.get(f); return [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2]; };
  const wrapsN = g => { let k = 0; const b = bb.get(g); for (const f of F) { if (f === g || f.area >= g.area) continue; const q = f.poly[0]; if (q[0] < b[0] || q[0] > b[2] || q[1] < b[1] || q[1] > b[3]) continue; const c = inP(f); if (pip(c[0], c[1], g.poly) && ++k >= 2) return true; } return false; };
  const crosses = segIndex(segs);
  const toilets = (fixtures || []).filter(x => x && x.b && (x.t === 'toilet' || x.t === 'urinal')).map(x => [(x.b[0] + x.b[2]) / 2, (x.b[1] + x.b[3]) / 2]);
  const stairTx = (texts || []).filter(t => t && STAIR.test(String(t.t || '').trim()));
  const DR = (doors || []).filter(d => d && d.c && +d.r > 0);
  const nearDoor = (x, y) => DR.some(d => Math.hypot(x - d.c[0], y - d.c[1]) <= +d.r + 0.25);
  const bad = new Set(F.filter(f => f.hand || wrapsN(f) || /階段/.test(String(f.name || '')) || stairTx.some(t => pip(t.x, t.y, f.poly))));
  const pair = new Map(), pk = (a, b) => a.i < b.i ? a.i + '|' + b.i : b.i + '|' + a.i;
  const step = 0.2;
  for (const f of F) { if (bad.has(f)) continue;
    const P = f.poly, cur = new Set();
    for (let i = 0, j = P.length - 1; i < P.length; j = i++) { const a = P[j], b = P[i], L = Math.hypot(b[0] - a[0], b[1] - a[1]); if (L < 0.05) continue;
      let nx = -(b[1] - a[1]) / L, ny = (b[0] - a[0]) / L; const k = Math.max(1, Math.round(L / step));
      const mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2; if (pip(mx + nx * 0.02, my + ny * 0.02, P)) { nx = -nx; ny = -ny; }
      for (let s = 0; s < k; s++) { const t = (s + 0.5) / k, x = a[0] + (b[0] - a[0]) * t, y = a[1] + (b[1] - a[1]) * t;
        let hitE = null, hitOpen = false; const w = L / k;
        for (const o of [0.06, 0.12, 0.2, 0.3]) { const qx = x + nx * o, qy = y + ny * o, g = faceAt(qx, qy, f); if (!g) continue; if (bad.has(g)) break;
          const key = pk(f, g); let e = pair.get(key); if (!e) pair.set(key, e = { a: f.i < g.i ? f : g, b: f.i < g.i ? g : f, s: [0, 0], o: [0, 0], run: [0, 0], best: [0, 0] });
          const side = f === e.a ? 0 : 1; e.s[side] += w; hitE = e;
          if (!crosses([x - nx * 0.02, y - ny * 0.02], [qx + nx * 0.02, qy + ny * 0.02]) && !nearDoor(x, y)) { e.o[side] += w; hitOpen = true; } break; }
        /* 線の無い境目が続く長さ（途中に線・ほかの区画が入ると切る） */
        cur.forEach(e => { const side = f === e.a ? 0 : 1; if (e === hitE && hitOpen) { e.run[side] += w; e.best[side] = Math.max(e.best[side], e.run[side]); } else e.run[side] = 0; });
        if (hitE && hitOpen) cur.add(hitE); } } }
  /* まとめる組を決める */
  const parent = new Map(F.map(f => [f, f])), find = f => { while (parent.get(f) !== f) f = parent.get(f); return f; };
  const nameOf = f => String(f.name || '').trim(), hasWc = f => toilets.some(c => pip(c[0], c[1], f.poly));
  const groupInfo = new Map(F.map(f => [f, { names: new Set(nameOf(f) ? [nameOf(f)] : []), wc: hasWc(f) }]));
  const groups0 = r => F.filter(f => find(f) === r);
  /* 組ごとに、両方から見た長さの長い方を使う（大きい区画の形は穴を持たないので、中に浮いた切れ端は切れ端の側からしか見えない） */
  const cand = [...pair.values()].map(e => ({ ...e, sh: Math.max(...e.s), op: Math.max(...e.o), cont: Math.max(...e.best) })).sort((p, q) => q.op - p.op);
  /* 2つの区画の間にドア（開口の一覧の扉）がある時は、部屋と部屋の出入口なのでまとめない */
  const edgeDist = (x, y, P) => { let m = Infinity; for (let i = 0, j = P.length - 1; i < P.length; j = i++) { const a = P[j], b = P[i], dx = b[0] - a[0], dy = b[1] - a[1], LL = dx * dx + dy * dy; let t = LL ? ((x - a[0]) * dx + (y - a[1]) * dy) / LL : 0; t = Math.max(0, Math.min(1, t)); m = Math.min(m, Math.hypot(x - a[0] - t * dx, y - a[1] - t * dy)); } return m; };
  const doorBetween = (f, g) => [[f, g], [g, f]].some(([p, q]) => (open[String(p.i)] || []).some(r => r && r.ty === 'd' && Array.isArray(r.a) && Array.isArray(r.b) && edgeDist((r.a[0] + r.b[0]) / 2, (r.a[1] + r.b[1]) / 2, q.poly) <= 0.35));
  /* 扉の真ん中から両側へ 30cm の点が、片側は f・反対側は g に入る時だけ「間の扉」と見る（足した区画をまとめ直す時。
   * ブースの扉・入口の扉が2つの区画の角の近くにあるだけで止めない） */
  const doorAcross = (f, g) => [f, g].some(p => (open[String(p.i)] || []).some(r => {
    if (!r || r.ty !== 'd' || !Array.isArray(r.a) || !Array.isArray(r.b)) return false;
    const mx = (r.a[0] + r.b[0]) / 2, my = (r.a[1] + r.b[1]) / 2, dx = r.b[0] - r.a[0], dy = r.b[1] - r.a[1], L = Math.hypot(dx, dy) || 1, nx = -dy / L, ny = dx / L;
    const s1 = [mx + nx * 0.3, my + ny * 0.3], s2 = [mx - nx * 0.3, my - ny * 0.3];
    return (pip(s1[0], s1[1], f.poly) && pip(s2[0], s2[1], g.poly)) || (pip(s1[0], s1[1], g.poly) && pip(s2[0], s2[1], f.poly));
  }));
  for (const e of cand) {
    /* only：この番号の区画が入る組だけを見る（後から足した区画をまとめ直す時） */
    if (only && !only.has(e.a.i) && !only.has(e.b.i)) continue;
    const r = Math.round(e.op * 10) / 10, rr = e.sh ? Math.round(e.op / e.sh * 100) : 0;
    /* 広い所の中に浮いた小さい切れ端（3㎡ 以下）は、まわりの6割以上が線の無い境目ならまとめる */
    const sm = e.a.area <= e.b.area ? e.a : e.b, smPeri = +sm.peri || sm.poly.reduce((t, q, k, P) => t + Math.hypot(q[0] - P[(k + 1) % P.length][0], q[1] - P[(k + 1) % P.length][1]), 0);
    const island = sm.area <= 3 && smPeri > 0 && e.op >= smPeri * 0.6;
    /* 足した区画と、5㎡ 以下の切れ端（崩れて境目がうまく測れない）の組は、線の無い境目 1m 以上・境目の3割以上でまとめる */
    const loose = only && e.op >= 1.0 && e.op >= e.sh * 0.3 && [e.a, e.b].some(f => !only.has(f.i) && f.area <= 5);
    if (!island && !loose && (e.op < minOpen || e.op < e.sh * minShare || e.cont < minRun)) { if (why && e.op >= 0.5) why.push({ a: e.a.i, b: e.b.i, r: 'short ' + r + 'm ' + rr + '%' }); continue; }
    if (only ? doorAcross(e.a, e.b) : doorBetween(e.a, e.b)) { if (why) why.push({ a: e.a.i, b: e.b.i, r: 'door' }); continue; }
    const A = find(e.a), B = find(e.b); if (A === B) continue;
    const ga = groupInfo.get(A), gb = groupInfo.get(B);
    const names = new Set([...ga.names, ...gb.names]);
    if (names.size >= 2) { if (why) why.push({ a: e.a.i, b: e.b.i, r: 'names ' + [...names].join('/') }); continue; }
    /* 広すぎる所（1つ 200㎡ 超・まとめて 500㎡ 超）はまとめない（土地の区画・図枠の内側など、部屋ではない広い所） */
    const sa = groups0(A), sb = groups0(B);
    if (Math.max(...sa.map(f => f.area), ...sb.map(f => f.area)) > maxOne || [...sa, ...sb].reduce((t, f) => t + f.area, 0) > maxSum) { if (why) why.push({ a: e.a.i, b: e.b.i, r: 'big' }); continue; }
    if (ga.wc && gb.wc) { if (why) why.push({ a: e.a.i, b: e.b.i, r: 'booth' }); continue; }
    parent.set(B, A); groupInfo.set(A, { names, wc: ga.wc || gb.wc });
    if (why) why.push({ a: e.a.i, b: e.b.i, r: 'merge ' + r + 'm ' + rr + '%' });
  }
  const groups = new Map(); F.forEach(f => { const r = find(f); if (!groups.has(r)) groups.set(r, []); groups.get(r).push(f); });
  const groupOf = new Map(F.map(f => [f, groups.get(find(f)).length >= 2 ? null : f]));
  /* 柱のような四角：縦横の辺だけ・縦横比 1.5 まで・長い辺 1.2m まで */
  const columnLike = g => { const b = bb.get(g), w = b[2] - b[0], h = b[3] - b[1]; if (Math.max(w, h) > 1.2 || Math.max(w, h) > Math.min(w, h) * 1.5) return false;
    return g.poly.every((p, k, P) => { const q = P[(k + 1) % P.length]; return Math.abs(q[0] - p[0]) < 0.02 || Math.abs(q[1] - p[1]) < 0.02; }); };
  const linesInside = g => { const b = bb.get(g); let n = 0; for (const q of segs || []) { if (!q) continue; const mx = (q[0] + q[2]) / 2, my = (q[1] + q[3]) / 2; if (mx < b[0] || mx > b[2] || my < b[1] || my > b[3]) continue; if (pip(mx, my, g.poly) && pip(q[0], q[1], g.poly) && pip(q[2], q[3], g.poly) && ++n >= 2) return true; } return false; };
  let next = Math.max(-1, ...(faces || []).map(f => +f.i || 0)) + 1;
  const taken = new Set(), out = [], merged = [], split = {}, op = { ...open };
  for (const mem of groups.values()) { if (mem.length < 2) continue;
    const poly = polyUnion(mem.map(f => f.poly)); if (!poly || poly.length < 3) continue;
    /* まとめた形の中に浮いた小さい切れ端（机・椅子の間。1.5㎡ 以下・名前も便器も無い・中に線が無い・柱のような四角でない）も入れる */
    const memS = new Set(mem);
    F.forEach(g => { if (memS.has(g) || taken.has(g) || bad.has(g) || g.area > 1.5 || nameOf(g) || hasWc(g) || groupOf.get(g) !== g) return;
      if (!g.poly.every(p => pip(p[0], p[1], poly))) return;
      if (columnLike(g) || linesInside(g)) { if (why) why.push({ a: g.i, b: mem[0].i, r: 'island kept' }); return; }
      mem.push(g); memS.add(g); });
    const i = next++, keepOpen = {}, runs = [];
    mem.forEach(f => { taken.add(f); const k = String(f.i); if (op[k]) { keepOpen[k] = op[k]; runs.push(...op[k]); delete op[k]; } });
    /* 開口：まとめた区画どうしの境目の物（ドアも）は外す（形の外まわりから 30cm 以内の物だけ残す）。両方の区画にあった同じ開口は1つに */
    const near = (x, y) => { let m = Infinity; for (let a = 0, b = poly.length - 1; a < poly.length; b = a++) { const p = poly[b], q = poly[a], dx = q[0] - p[0], dy = q[1] - p[1], LL = dx * dx + dy * dy; let t = LL ? ((x - p[0]) * dx + (y - p[1]) * dy) / LL : 0; t = Math.max(0, Math.min(1, t)); m = Math.min(m, Math.hypot(x - p[0] - t * dx, y - p[1] - t * dy)); } return m; };
    const seen = new Set(), keep = runs.filter(r => { if (!Array.isArray(r.a) || !Array.isArray(r.b)) return true;
      const mx = (r.a[0] + r.b[0]) / 2, my = (r.a[1] + r.b[1]) / 2; if (near(mx, my) > 0.3) return false;
      const k = r.ty + Math.round(mx * 5) + ',' + Math.round(my * 5); if (seen.has(k)) return false; seen.add(k); return true; });
    if (keep.length) op[String(i)] = keep;
    let peri = 0; for (let a = 0, b = poly.length - 1; a < poly.length; b = a++) peri += Math.hypot(poly[a][0] - poly[b][0], poly[a][1] - poly[b][1]);
    const ch = Math.max(...mem.map(f => +f.ch || 0));
    const nf = { i, name: mem.map(nameOf).find(Boolean) || '', area: Math.round(mem.reduce((s, f) => s + f.area, 0) * 100) / 100, peri: Math.round(peri * 1000) / 1000, poly, merged: mem.map(f => f.i), openMerged: true };
    if (ch > 0) nf.ch = ch;
    out.push(nf); merged.push({ i, from: mem.map(f => f.i) }); split[i] = { faces: mem, open: keepOpen };
  }
  if (!merged.length) return { faces, open, merged: [], split: {} };
  return { faces: (faces || []).filter(f => !taken.has(f)).concat(out), open: op, merged, split };
}

/* 扉の開く範囲を、扉が開く側の区画に入れる（kaku_generation・2026-12-07。三井屋の SK・収納の扉）。
 * 壁も扉も1つのレイヤーの図面では、扉の弧と板が壁の線として使われ、開く範囲（4分の1の円）がどの区画にも入らない。
 * 扉ごとに、開く範囲の中の点の7割以上がどの区画にも入らず、弧の外（開く向きの先 15cm）が1つの区画の中なら、
 * 開く範囲をその区画に足す（広さは入っていなかった分だけ。形は2つを合わせた外まわり）。
 * 図枠の内側・建物の外まわりのような区画（wraps）は数えない・足し先にしない */
export function doorSectors({ faces, doors = [], wraps = null }) {
  const F = (faces || []).filter(f => f && f.poly && f.poly.length >= 3 && f.area > 0 && !(wraps && wraps.has(f)));
  const bb = new Map(F.map(f => { let a = [1e9, 1e9, -1e9, -1e9]; f.poly.forEach(p => { a = [Math.min(a[0], p[0]), Math.min(a[1], p[1]), Math.max(a[2], p[0]), Math.max(a[3], p[1])]; }); return [f, a]; }));
  const inAny = (x, y) => F.some(f => { const b = bb.get(f); return x >= b[0] && x <= b[2] && y >= b[1] && y <= b[3] && pip(x, y, f.poly); });
  const faceAt = (x, y) => { let best = null; for (const f of F) { const b = bb.get(f); if (x < b[0] || x > b[2] || y < b[1] || y > b[3]) continue; if (pip(x, y, f.poly) && (!best || f.area < best.area)) best = f; } return best; };
  const add = new Map(), acc = [];
  /* もう足した開く範囲の中の点は「入っている」と見る（両開き・向かい合う扉で、重なる所を二重に足さない） */
  const inAcc = (x, y) => acc.some(o => { const ex = x - o.c[0], ey = y - o.c[1], dd = Math.hypot(ex, ey); if (dd > o.r) return false; let da = Math.atan2(ey, ex) - o.a0; da = Math.atan2(Math.sin(da), Math.cos(da)); return Math.abs(da) <= Math.PI / 4 + 1e-6; });
  for (const d of doors || []) {
    if (!d || !Array.isArray(d.c) || !Array.isArray(d.m)) continue;
    const r = +d.r || 0, dx = d.m[0] - d.c[0], dy = d.m[1] - d.c[1], L = Math.hypot(dx, dy);
    if (!(r >= 0.45 && r <= 1.3) || L < r * 0.5) continue;
    const a0 = Math.atan2(dy, dx), pt = (rr, a) => [d.c[0] + rr * Math.cos(a), d.c[1] + rr * Math.sin(a)];
    let n = 0, out = 0;
    for (let i = 1; i <= 6; i++) for (let j = -3; j <= 3; j++) { const q = pt(r * (i / 7), a0 + j * Math.PI / 16); n++; if (!inAny(q[0], q[1]) && !inAcc(q[0], q[1])) out++; }
    if (out < n * 0.7) continue;
    const beyond = pt(r + 0.15, a0), g = faceAt(beyond[0], beyond[1]); if (!g) continue;
    const poly = [d.c]; for (let k = 0; k <= 12; k++) poly.push(pt(r, a0 - Math.PI / 4 + k * Math.PI / 24));
    acc.push({ c: d.c, r, a0 });
    if (!add.has(g)) add.set(g, []); add.get(g).push({ poly, area: Math.PI * r * r / 4 * out / n });
  }
  if (!add.size) return { faces, n: 0, doors: [] };
  let n = 0;
  const outF = (faces || []).map(f => { const s = add.get(f); if (!s) return f;
    const poly = polyUnion([f.poly, ...s.map(o => o.poly)], 0.05); if (!poly) return f;
    let peri = 0; for (let a = 0, b = poly.length - 1; a < poly.length; b = a++) peri += Math.hypot(poly[a][0] - poly[b][0], poly[a][1] - poly[b][1]);
    n += s.length;
    return { ...f, area: Math.round((f.area + s.reduce((t, o) => t + o.area, 0)) * 100) / 100, peri: Math.round(peri * 1000) / 1000, poly, doorSwing: s.length }; });
  return { faces: outF, n, doors: acc };
}

/* 扉の向こうの小部屋（SK・収納など）を区画にする（kaku_generation・2026-12-07。三井屋の SK・収納）。
 * 壁も扉も1つのレイヤーの図面では、扉の開く範囲と扉の向こうの小部屋が、線から作った輪（補足区画）で1つにつながっている。
 * doorSectors で開く範囲を手前の区画に入れた後、その輪から区画に入っている所を除いた残りが、
 * 開く範囲を足した扉の敷居のすぐ向こう（20cm）を含み、0.3〜4㎡・短い辺 50cm 以上・外の四角の6割以上を埋める形なら区画にする */
export function doorRooms({ faces, rings = [], doors = [] }) {
  const F = (faces || []).filter(f => f && f.poly && f.poly.length >= 3);
  const bb = new Map(F.map(f => { let a = [1e9, 1e9, -1e9, -1e9]; f.poly.forEach(p => { a = [Math.min(a[0], p[0]), Math.min(a[1], p[1]), Math.max(a[2], p[0]), Math.max(a[3], p[1])]; }); return [f, a]; }));
  const inFace = (x, y) => F.some(f => { const b = bb.get(f); return x >= b[0] && x <= b[2] && y >= b[1] && y <= b[3] && pip(x, y, f.poly); });
  /* 敷居の向こうの点：扉の弧の両端それぞれについて、開く範囲と反対側へ 20cm */
  const probes = []; (doors || []).forEach(o => { [-1, 1].forEach(s => { const a = o.a0 + s * Math.PI / 4, e = [o.c[0] + o.r * Math.cos(a), o.c[1] + o.r * Math.sin(a)];
    const mx = (o.c[0] + e[0]) / 2, my = (o.c[1] + e[1]) / 2, ux = (e[0] - o.c[0]) / o.r, uy = (e[1] - o.c[1]) / o.r; let nx = -uy, ny = ux;
    const tm = [o.c[0] + o.r * Math.cos(o.a0), o.c[1] + o.r * Math.sin(o.a0)]; if ((tm[0] - mx) * nx + (tm[1] - my) * ny > 0) { nx = -nx; ny = -ny; }
    probes.push({ q: [mx + nx * 0.2, my + ny * 0.2], c: o.c, e, n: [nx, ny] }); }); });
  if (!probes.length) return { faces, add: [], used: [] };
  let next = Math.max(-1, ...F.map(f => +f.i || 0)) + 1; const add = [], used = [];
  for (const R of rings || []) {
    const P = R && R.poly; if (!P || P.length < 3) continue;
    let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9; P.forEach(p => { x0 = Math.min(x0, p[0]); y0 = Math.min(y0, p[1]); x1 = Math.max(x1, p[0]); y1 = Math.max(y1, p[1]); });
    const hit = probes.filter(o => o.q[0] > x0 && o.q[0] < x1 && o.q[1] > y0 && o.q[1] < y1 && pip(o.q[0], o.q[1], P) && !inFace(o.q[0], o.q[1]));
    if (!hit.length || (x1 - x0) * (y1 - y0) > 12) continue;
    /* 敷居の線より向こう側のマスだけ（開く範囲の弧のまわりの細い残りを入れない） */
    const o0 = hit[0], mx0 = (o0.c[0] + o0.e[0]) / 2, my0 = (o0.c[1] + o0.e[1]) / 2, far = (x, y) => (x - mx0) * o0.n[0] + (y - my0) * o0.n[1] > 0.01;
    const cs = 0.02; x0 -= cs * 2; y0 -= cs * 2; const W = Math.ceil((x1 - x0) / cs) + 3, H = Math.ceil((y1 - y0) / cs) + 3;
    const cell = new Uint8Array(W * H);
    for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) { const x = x0 + (i + 0.5) * cs, y = y0 + (j + 0.5) * cs; if (far(x, y) && pip(x, y, P) && !inFace(x, y)) cell[j * W + i] = 1; }
    /* 敷居の向こうの点からつながるマスだけ */
    const q = hit[0].q, si = Math.floor((q[0] - x0) / cs), sj = Math.floor((q[1] - y0) / cs); if (!cell[sj * W + si]) continue;
    const keep = new Uint8Array(W * H), st = [sj * W + si]; keep[st[0]] = 1; let n = 0, ia = W, ib = 0, ja = H, jb = 0;
    while (st.length) { const k = st.pop(), i = k % W, j = (k - i) / W; n++; ia = Math.min(ia, i); ib = Math.max(ib, i); ja = Math.min(ja, j); jb = Math.max(jb, j);
      [[1, 0], [-1, 0], [0, 1], [0, -1]].forEach(([di, dj]) => { const a = i + di, b = j + dj; if (a < 0 || b < 0 || a >= W || b >= H) return; const kk = b * W + a; if (cell[kk] && !keep[kk]) { keep[kk] = 1; st.push(kk); } }); }
    const area = n * cs * cs, bw = (ib - ia + 1) * cs, bh = (jb - ja + 1) * cs;
    if (area < 0.3 || area > 4 || Math.min(bw, bh) < 0.5 || area < bw * bh * 0.6) continue;
    const poly = traceCells((i, j) => i >= 0 && j >= 0 && i < W && j < H && keep[j * W + i] === 1, W, H, x0, y0, cs); if (!poly) continue;
    let peri = 0; for (let a = 0, b = poly.length - 1; a < poly.length; b = a++) peri += Math.hypot(poly[a][0] - poly[b][0], poly[a][1] - poly[b][1]);
    const o = hit[0], len = Math.hypot(o.e[0] - o.c[0], o.e[1] - o.c[1]);
    add.push({ face: { i: next++, name: '', area: Math.round(area * 100) / 100, peri: Math.round(peri * 1000) / 1000, poly, filled: true, doorRoom: true },
      open: [{ ty: 'd', len: Math.round(len * 100) / 100, a: o.c.map(v => Math.round(v * 1000) / 1000), b: o.e.map(v => Math.round(v * 1000) / 1000), n: o.n.map(v => -Math.round(v * 1000) / 1000) }] });
    used.push(R); F.push(add[add.length - 1].face); bb.set(add[add.length - 1].face, [x0, y0, x1, y1]);
  }
  return { faces: add.length ? (faces || []).concat(add.map(a => a.face)) : faces, add, used };
}

/* 区画のすぐ横の、線で仕切られていないのにどの区画にも入っていない所（くぼみ）を、その区画に足す（かつ：三井屋の小便器の前・2026-12-07）。
 * 図面全体をマスに分け、線のマス・区画のマスで塗り、残りの空いたマスのつながりを1つずつ見る。
 * 足す物：図面の外まわり（マスの端）に出ない・4㎡ 以下・線をはさまずに区画のマスと 30cm 以上接する・12cm より太い所がある（壁ぎわの細い残りは足さない）。
 * 接する長さがいちばん長い区画に足す。図枠の内側（wraps）・200㎡ を超える区画には足さない。 */
export function fillPockets({ faces, segs = [], wraps = null, maxA = 4, minTouch = 0.3, minCore = 0.12 }) {
  const F = (faces || []).filter(f => f && f.poly && f.poly.length >= 3);
  if (!F.length) return { faces, n: 0 };
  let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
  F.forEach(f => f.poly.forEach(p => { x0 = Math.min(x0, p[0]); y0 = Math.min(y0, p[1]); x1 = Math.max(x1, p[0]); y1 = Math.max(y1, p[1]); }));
  const cs = Math.max(0.04, Math.sqrt((x1 - x0) * (y1 - y0) / 4e6));
  x0 -= cs * 3; y0 -= cs * 3; x1 += cs * 3; y1 += cs * 3;
  const W = Math.ceil((x1 - x0) / cs), H = Math.ceil((y1 - y0) / cs), N = W * H;
  const lab = new Int32Array(N).fill(-1); /* -1 空き・-2 線・0〜 区画の並びの番号 */
  F.forEach((f, k) => { let fy0 = 1e9, fy1 = -1e9; f.poly.forEach(p => { fy0 = Math.min(fy0, p[1]); fy1 = Math.max(fy1, p[1]); });
    const P = f.poly, j0 = Math.max(0, Math.floor((fy0 - y0) / cs)), j1 = Math.min(H - 1, Math.ceil((fy1 - y0) / cs));
    for (let j = j0; j <= j1; j++) { const y = y0 + (j + 0.5) * cs, xs = [];
      for (let i = 0, m = P.length - 1; i < P.length; m = i++) { const a = P[i], b = P[m]; if ((a[1] > y) !== (b[1] > y)) xs.push(a[0] + (y - a[1]) * (b[0] - a[0]) / (b[1] - a[1])); }
      xs.sort((a, b) => a - b);
      for (let t = 0; t + 1 < xs.length; t += 2) { const i0 = Math.max(0, Math.ceil((xs[t] - x0) / cs - 0.5)), i1 = Math.min(W - 1, Math.floor((xs[t + 1] - x0) / cs - 0.5)); for (let i = i0; i <= i1; i++) if (lab[j * W + i] === -1) lab[j * W + i] = k; } } });
  /* 線は上から塗る（斜めに進む所は角のマスも塗って、すき間を作らない） */
  for (const s of segs) { if (!s) continue; const L = Math.hypot(s[2] - s[0], s[3] - s[1]), n = Math.max(1, Math.ceil(L / (cs * 0.5)));
    let pi = -1, pj = -1;
    for (let t = 0; t <= n; t++) { const i = Math.floor((s[0] + (s[2] - s[0]) * t / n - x0) / cs), j = Math.floor((s[1] + (s[3] - s[1]) * t / n - y0) / cs);
      if (i < 0 || j < 0 || i >= W || j >= H) { pi = -1; continue; }
      lab[j * W + i] = -2; if (pi >= 0 && pi !== i && pj !== j) lab[pj * W + i] = -2; pi = i; pj = j; } }
  const seen = new Uint8Array(N), maxC = Math.ceil(maxA / (cs * cs)), R = Math.max(1, Math.round(minCore / cs)), add = new Map();
  const nb = [1, -1, W, -W];
  for (let s0 = 0; s0 < N; s0++) { if (lab[s0] !== -1 || seen[s0]) continue;
    const comp = [s0]; seen[s0] = 1; let edge = false, big = false; const touch = new Map();
    for (let q = 0; q < comp.length; q++) { const c = comp[q], ci = c % W, cj = (c - ci) / W;
      if (ci === 0 || cj === 0 || ci === W - 1 || cj === H - 1) { edge = true; continue; }
      for (const d of nb) { const e = c + d, v = lab[e]; if (v >= 0) touch.set(v, (touch.get(v) || 0) + 1); else if (v === -1 && !seen[e]) { seen[e] = 1; comp.push(e); } }
      if (comp.length > maxC) big = true; }
    if (edge || big || !touch.size) continue;
    let best = -1, bt = 0; touch.forEach((t, k) => { const f = F[k]; if ((wraps && wraps.has(f)) || !(+f.area < 200)) return; if (t > bt) { bt = t; best = k; } });
    if (best < 0 || bt * cs < minTouch) continue;
    /* 太さ：まわり R マスが全部このつながりのマスなら芯 */
    const inC = new Set(comp); let core = 0;
    for (const c of comp) { const ci = c % W, cj = (c - ci) / W; let ok = true;
      for (let dj = -R; dj <= R && ok; dj++) for (let di = -R; di <= R; di++) if (!inC.has((cj + dj) * W + ci + di)) { ok = false; break; }
      if (ok) core++; }
    /* 細い帯（建物のまわり・壁ぎわ）は足さない：芯が15%以上・外の四角の4割以上が埋まる所だけ */
    let bi0 = W, bj0 = H, bi1 = 0, bj1 = 0; for (const c of comp) { const ci = c % W, cj = (c - ci) / W; if (ci < bi0) bi0 = ci; if (ci > bi1) bi1 = ci; if (cj < bj0) bj0 = cj; if (cj > bj1) bj1 = cj; }
    if (core < comp.length * 0.15 || comp.length < (bi1 - bi0 + 1) * (bj1 - bj0 + 1) * 0.4) continue;
    if (!add.has(best)) add.set(best, []); add.get(best).push(inC); }
  if (!add.size) return { faces, n: 0 };
  let n = 0; const map = new Map();
  add.forEach((list, k) => { const f = F[k]; let P = f.poly, A = +f.area || 0;
    for (const inC of list) { const Q = traceCells((i, j) => i >= 0 && j >= 0 && i < W && j < H && inC.has(j * W + i), W, H, x0, y0, cs); if (!Q) continue;
      const U = polyUnion([P, Q], 0.05); if (!U) continue; P = U; A += polyA(Q); n++; }
    if (P !== f.poly) map.set(f, { ...f, poly: P, area: Math.round(A * 100) / 100, pocket: true }); });
  return { faces: (faces || []).map(f => map.get(f) || f), n };
}
