/* 家具の下・横・間の床を、実際の壁・見切りまで拾う（待合室の長机・丸テーブルの下と間が床から抜けていた・2026-12-08）。画面に触らない。
 *
 * 今の区画は、机・椅子の線でも床が区切られる。区切られた小さい所は読み取りで捨てられ、どの区画にも入らない。
 * さらに、色を塗る輪郭（poly）と見積の㎡（area ＋ 選んだ時に足す「囲まれた所」）が別々の数字から出ていて、一致しない。
 *
 * ここでは、家具と確かめられた線だけを床の境界から外し、部屋の区画から床をたどる。
 *   家具と確かめられた線：
 *     ・机と椅子の組（tableseat.js の tableSeats が、天板のまわりに椅子があると見た物）の線。線がぎっしりなだけの小さいかたまりは入れない
 *     ・同じ形の物（椅子など）が 3 つ以上一列に並ぶ列が 2 本、向かい合って並ぶ間（机の島）に、すっぽり入る線
 *   外さない物（境界のまま）：壁・扉・開口・ほかの区画・壁に付いた箱（片側が壁の線から 20cm 以内の四角い台・箱＝カウンター・自販機）
 *     壁に付いた箱の下は床かどうか図面から決められないので、足さずに「確認の候補」として広さを返すだけ
 *   たどった床が図の端に出た（扉などで建物の外につながった）時は、何もしない
 * たどった床が同じになる区画は 1 つにまとめ（元は split に覚える）、輪郭・広さ・周りを全部その床から出す（f.floor の印。囲まれた所は足さない）。
 * レイヤー名・案件名・区画の番号・座標では決めない。 */
import { tableSeats } from './tableseat.js';
import { detectFurniture } from './furndetect.js';

const pip = (x, y, P) => { let c = false; for (let i = 0, j = P.length - 1; i < P.length; j = i++) { const a = P[i], b = P[j]; if ((a[1] > y) !== (b[1] > y) && x < (b[0] - a[0]) * (y - a[1]) / (b[1] - a[1]) + a[0]) c = !c; } return c; };
const sArea = P => { let s = 0; for (let i = 0; i < P.length; i++) { const a = P[i], b = P[(i + 1) % P.length]; s += a[0] * b[1] - b[0] * a[1]; } return s / 2; };
const pArea = P => Math.abs(sArea(P));
const pLen = P => { let s = 0; for (let i = 0; i < P.length; i++) { const a = P[i], b = P[(i + 1) % P.length]; s += Math.hypot(b[0] - a[0], b[1] - a[1]); } return s; };
const r3 = v => Math.round(v * 1000) / 1000, r2 = v => Math.round(v * 100) / 100;
const bbOf = P => { let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity; P.forEach(p => { x0 = Math.min(x0, p[0]); y0 = Math.min(y0, p[1]); x1 = Math.max(x1, p[0]); y1 = Math.max(y1, p[1]); }); return [x0, y0, x1, y1]; };

/* 机の島：同じ形（線の本数・短い辺・長い辺がほぼ同じ）の物が 3 つ以上、間かく 0.3〜1.5m で一列に並ぶ列を探し、
 * 平行な 2 本の列が 0.5〜3m 離れて向かい合い、長さの 7 割以上重なる所の外の四角（列の向きに 0.6m まで広げる）を返す。
 * 便器・小便器・SK が中にある所は返さない（向かい合う小便器の列などを机の島と見ないため）。器具と重なる物は列に数えない
 * hard：便器・小便器・SK の外の四角、fx：器具（どの種類も）の外の四角 */
export function seatIslands(clusters = [], hard = [], fx = []) {
  const ov = (a, b) => { const ix = Math.max(0, Math.min(a[2], b[2]) - Math.max(a[0], b[0])), iy = Math.max(0, Math.min(a[3], b[3]) - Math.max(a[1], b[1])); return ix * iy / Math.max(1e-9, Math.min((a[2] - a[0]) * (a[3] - a[1]), (b[2] - b[0]) * (b[3] - b[1]))); };
  const C = clusters.map((x, j) => ({ x, j })).filter(o => o.x && o.x.b && !o.x.door && o.x.long >= 250 && o.x.long <= 1200 && o.x.n >= 4 && !fx.some(w => ov(o.x.b, w) > 0.5));
  const sig = new Map();
  C.forEach(o => { const k = o.x.n + ':' + Math.round(o.x.short / 20) + ':' + Math.round(o.x.long / 20); if (!sig.has(k)) sig.set(k, []); sig.get(k).push(o); });
  const rows = [];
  sig.forEach(arr => { if (arr.length < 3) return;
    for (const ax of [0, 1]) {   /* 0＝横に並ぶ（y がそろう）・1＝縦に並ぶ */
      const cen = o => [(o.x.b[0] + o.x.b[2]) / 2, (o.x.b[1] + o.x.b[3]) / 2];
      const used = new Set();
      for (const o of arr) { if (used.has(o.j)) continue; const c0 = cen(o);
        const line = arr.filter(p => Math.abs(cen(p)[1 - ax] - c0[1 - ax]) <= 0.05).sort((p, q) => cen(p)[ax] - cen(q)[ax]);
        if (line.length < 3) continue;
        const gaps = line.slice(1).map((p, k) => cen(p)[ax] - cen(line[k])[ax]);
        if (gaps.some(g => g < 0.3 || g > 1.5)) continue;
        line.forEach(p => used.add(p.j));
        const b = [Math.min(...line.map(p => p.x.b[0])), Math.min(...line.map(p => p.x.b[1])), Math.max(...line.map(p => p.x.b[2])), Math.max(...line.map(p => p.x.b[3]))];
        rows.push({ ax, b, at: c0[1 - ax], ids: line.map(p => p.j) }); } } });
  const out = [];
  for (let a = 0; a < rows.length; a++) for (let c = a + 1; c < rows.length; c++) {
    const A = rows[a], B = rows[c]; if (A.ax !== B.ax) continue; const ax = A.ax;
    const d = Math.abs(A.at - B.at); if (d < 0.5 || d > 3) continue;
    const lo = Math.max(A.b[ax], B.b[ax]), hi = Math.min(A.b[ax + 2], B.b[ax + 2]), la = A.b[ax + 2] - A.b[ax], lb = B.b[ax + 2] - B.b[ax];
    if (hi - lo < 0.7 * Math.min(la, lb)) continue;
    const b = [Math.min(A.b[0], B.b[0]), Math.min(A.b[1], B.b[1]), Math.max(A.b[2], B.b[2]), Math.max(A.b[3], B.b[3])];
    b[ax] -= 0.6; b[ax + 2] += 0.6;
    if (hard.some(w => w[0] < b[2] && w[2] > b[0] && w[1] < b[3] && w[3] > b[1])) continue;
    out.push({ b, rows: [A.ids, B.ids] });
  }
  return out;
}

/* 壁に付いた箱：四角い（外の四角の周りの 7 割以上に線・曲線 1 割以下）物で、どれかの辺の外 20cm 以内に、その辺の 8 割以上にわたる平行な長い線（1.5m 以上）がある物 */
export function wallBoxes(clusters = [], segs = []) {
  const long = segs.filter(s => s && Math.hypot(s[2] - s[0], s[3] - s[1]) >= 1.5);
  const out = [];
  for (const x of clusters) {
    if (!x || !x.b || x.door || (x.arcShare || 0) > 0.1 || !(x.rim >= 0.7) || x.long < 400) continue;
    const [x0, y0, x1, y1] = x.b; let hit = false;
    const edges = [[0, y0, x0, x1, -1], [0, y1, x0, x1, 1], [1, x0, y0, y1, -1], [1, x1, y0, y1, 1]];   /* [向き(0=横の辺), 辺の位置, 始め, 終わり, 外の向き] */
    for (const [o, at, a, b, sg] of edges) { if (hit) break; const L = b - a; if (L < 0.3) continue;
      for (const s of long) { const hz = Math.abs(s[1] - s[3]) < 0.02, vt = Math.abs(s[0] - s[2]) < 0.02;
        if (o === 0 && !hz || o === 1 && !vt) continue;
        const pos = o === 0 ? s[1] : s[0], dd = (pos - at) * sg; if (dd < -0.02 || dd > 0.2) continue;
        const s0 = o === 0 ? Math.min(s[0], s[2]) : Math.min(s[1], s[3]), s1 = o === 0 ? Math.max(s[0], s[2]) : Math.max(s[1], s[3]);
        if (Math.min(b, s1) - Math.max(a, s0) >= 0.8 * L) { hit = true; break; } } }
    if (hit) out.push({ b: x.b.slice(), area: r2((x1 - x0) * (y1 - y0)) });
  }
  return out;
}

/* マスの集まりの外まわりと穴をたどる（マスのふちに沿った輪）。戻り：[{ P, a（符号付きの広さ） }] */
function loopsOf(mask, W, H, ox, oy, cs) {
  const E = new Map(), key = (x, y) => x + ',' + y, add = (a, b) => { const k = key(a[0], a[1]); if (!E.has(k)) E.set(k, []); E.get(k).push(b); };
  const m = (x, y) => x >= 0 && y >= 0 && x < W && y < H && mask[y * W + x];
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { if (!mask[y * W + x]) continue;
    if (!m(x, y - 1)) add([x, y], [x + 1, y]); if (!m(x + 1, y)) add([x + 1, y], [x + 1, y + 1]);
    if (!m(x, y + 1)) add([x + 1, y + 1], [x, y + 1]); if (!m(x - 1, y)) add([x, y + 1], [x, y]); }
  const loops = [];
  for (const [k0, list] of E) { while (list.length) { let cur = k0.split(',').map(Number), nx = list.pop(); const P = [cur]; let prevD = [nx[0] - cur[0], nx[1] - cur[1]];
      for (let it = 0; it < 4 * W * H; it++) { cur = nx; const k = key(cur[0], cur[1]); if (k === k0 && it > 0) break; P.push(cur); const L = E.get(k); if (!L || !L.length) break;
        /* 角で2本出ている時は右に曲がる方（穴と外が点で接する所で輪が混ざらないように） */
        let pick = 0; if (L.length > 1) { const sc = q => { const d = [q[0] - cur[0], q[1] - cur[1]]; return prevD[0] * d[1] - prevD[1] * d[0]; }; pick = L.map(sc).reduce((bi, v, i, A) => v < A[bi] ? i : bi, 0); }
        nx = L.splice(pick, 1)[0]; prevD = [nx[0] - cur[0], nx[1] - cur[1]]; }
      const Q = P.map(p => [ox + p[0] * cs, oy + p[1] * cs]); loops.push({ P: simplify(Q, cs * 0.75), a: 0 }); } }
  loops.forEach(l => { l.a = sArea(l.P); });
  return loops.filter(l => l.P.length >= 3 && Math.abs(l.a) > cs * cs * 0.5);
}
/* 輪の点を減らす（ダグラス・ポイカー。輪なので一番遠い2点で2つに分けてから） */
function simplify(P, tol) {
  if (P.length < 5) return P;
  const dp = (A) => { if (A.length < 3) return A; const a = A[0], b = A[A.length - 1], dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy) || 1e-9;
    let mi = 0, md = -1; for (let i = 1; i < A.length - 1; i++) { const d = Math.abs((A[i][0] - a[0]) * dy - (A[i][1] - a[1]) * dx) / L; if (d > md) { md = d; mi = i; } }
    if (md <= tol) return [a, b]; const l = dp(A.slice(0, mi + 1)), r = dp(A.slice(mi)); return l.slice(0, -1).concat(r); };
  let far = 0, fd = -1; for (let i = 1; i < P.length; i++) { const d = Math.hypot(P[i][0] - P[0][0], P[i][1] - P[0][1]); if (d > fd) { fd = d; far = i; } }
  const A = dp(P.slice(0, far + 1)), B = dp(P.slice(far).concat([P[0]]));
  return A.slice(0, -1).concat(B.slice(0, -1)).map(p => [r3(p[0]), r3(p[1])]);
}
/* 穴を外まわりに細い切り込みでつないで、1本の輪にする（図面の表示は穴を持たないため。広さは穴を引いた物になる） */
function bridge(outer, holes) {
  let R = outer.slice();
  for (const h of holes.slice().sort((p, q) => Math.max(...q.map(v => v[0])) - Math.max(...p.map(v => v[0])))) {
    /* 穴のいちばん右の点から、輪のいちばん近い頂点へつなぐ */
    let hi = 0; h.forEach((p, i) => { if (p[0] > h[hi][0]) hi = i; });
    /* つなぐ線が輪やほかの穴の辺を横切ると、輪が自分と交わって色の塗り方が崩れる。横切らない頂点の中でいちばん近い所へ（無い時だけ、いちばん近い頂点） */
    const hp = h[hi], E = []; [R, ...holes].forEach(P => P.forEach((p, i) => E.push([p, P[(i + 1) % P.length]])));
    const cross = (a, b, c, d) => { const o = (p, q, r) => (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]); const d1 = o(a, b, c), d2 = o(a, b, d), d3 = o(c, d, a), d4 = o(c, d, b); return d1 * d2 < -1e-12 && d3 * d4 < -1e-12; };
    const seen = p => !E.some(([c, d]) => cross(hp, p, c, d));
    let oi = -1, od = Infinity; R.forEach((p, i) => { const d = Math.hypot(p[0] - hp[0], p[1] - hp[1]); if (d < od && seen(p)) { od = d; oi = i; } });
    if (oi < 0) R.forEach((p, i) => { const d = Math.hypot(p[0] - hp[0], p[1] - hp[1]); if (d < od) { od = d; oi = i; } });
    const H2 = h.slice(hi).concat(h.slice(0, hi + 1));
    R = R.slice(0, oi + 1).concat(H2, [R[oi]], R.slice(oi + 1));
  }
  return R;
}

/* faces：plan.faces、segs：plan.segs（[[x1,y1,x2,y2],…]）、fixtures：器具、open：区画ごとの開口（drawing.open）。cs：マスの大きさ（m）
 * 開口は壁と同じに扱う（前の読み取りが壁の端どうしを見えない線でふさいで区画を分けた所）。ただし扉の無い開口で、端が家具の線に付いている物（机と壁の間のすき間）はふさがない
 * 戻り：{ faces, open, split, merged：新しい区画の i、groups：まとめごとの報告 } */
export function floorFill({ faces = [], segs = [], fixtures = [], open = {}, cs = 0.03, clusters = null } = {}) {
  const res = { faces, open, split: {}, merged: [], groups: [] };
  const F = faces.filter(f => f && f.poly && f.poly.length >= 3 && Number.isInteger(f.i));
  if (!F.length || !segs.length) return res;
  const wet = (fixtures || []).filter(x => x && x.b && x.t !== 'other').map(x => [Math.min(x.b[0], x.b[2]), Math.min(x.b[1], x.b[3]), Math.max(x.b[0], x.b[2]), Math.max(x.b[1], x.b[3])]);
  const CL = clusters || detectFurniture(segs, fixtures || [], []);
  const box = x => [Math.min(x.b[0], x.b[2]), Math.min(x.b[1], x.b[3]), Math.max(x.b[0], x.b[2]), Math.max(x.b[1], x.b[3])];
  const hard = (fixtures || []).filter(x => x && x.b && /^(toilet|urinal|slop)$/.test(x.t)).map(box);
  const isl = seatIslands(CL, hard, wet), wb = wallBoxes(CL, segs);
  const furn = new Uint8Array(segs.length);
  const inB = (s, b, e = 0.03) => Math.min(s[0], s[2]) >= b[0] - e && Math.max(s[0], s[2]) <= b[2] + e && Math.min(s[1], s[3]) >= b[1] - e && Math.max(s[1], s[3]) <= b[3] + e;
  /* 家具と確かめられた形：机と椅子の組（天板のまわりに椅子がある）。線がぎっしりなだけの小さいかたまり（器具の記号・点検口・棚など）は入れない
   * （家具と確認できた線だけを床の境界から外す。便所の洗面台・点検口のまわりを家具と見て区画が変わることがあった） */
  let TS = []; try { TS = tableSeats(CL, wet); } catch (e) { TS = []; }
  const sure = CL.filter((x, j) => TS[j] && x && x.b).map(box);
  segs.forEach((s, i) => { if (sure.some(b => inB(s, b))) furn[i] = 1; });
  /* 島の中の線。ただし、島の外へのびる長い線（1.5m 以上・壁）に端が 3cm 以内で付く線（壁の小口・袖壁）は家具にしない */
  const longOut = segs.filter(s => Math.hypot(s[2] - s[0], s[3] - s[1]) >= 1.5);
  const dS = (x, y, t) => { const dx = t[2] - t[0], dy = t[3] - t[1], l2 = dx * dx + dy * dy; let u = l2 ? ((x - t[0]) * dx + (y - t[1]) * dy) / l2 : 0; u = Math.max(0, Math.min(1, u)); return Math.hypot(x - t[0] - u * dx, y - t[1] - u * dy); };
  segs.forEach((s, i) => { if (furn[i]) return; const o = isl.find(o => inB(s, o.b)); if (!o) return;
    const wallT = longOut.some(t => !inB(t, o.b) && (dS(s[0], s[1], t) <= 0.03 || dS(s[2], s[3], t) <= 0.03)); if (!wallT) furn[i] = 2; });
  /* 壁に付いた箱の線は外さない（箱の下は足さない） */
  segs.forEach((s, i) => { if (furn[i] && wb.some(o => inB(s, o.b, 0.02))) furn[i] = 0; });
  /* ふさぐ開口：扉はいつも。扉の無い開口は、どちらの端も家具の線から 6cm より離れている物 */
  const fsegs = segs.filter((s, i) => furn[i]);
  const dSeg = (x, y, t) => { const dx = t[2] - t[0], dy = t[3] - t[1], l2 = dx * dx + dy * dy; let u = l2 ? ((x - t[0]) * dx + (y - t[1]) * dy) / l2 : 0; u = Math.max(0, Math.min(1, u)); return Math.hypot(x - t[0] - u * dx, y - t[1] - u * dy); };
  const nearFurn = p => fsegs.some(t => Math.min(t[0], t[2]) - 0.06 <= p[0] && Math.max(t[0], t[2]) + 0.06 >= p[0] && Math.min(t[1], t[3]) - 0.06 <= p[1] && Math.max(t[1], t[3]) + 0.06 >= p[1] && dSeg(p[0], p[1], t) <= 0.06);
  const runs = []; Object.entries(open || {}).forEach(([k, rs]) => (rs || []).forEach(r => { if (!r || !r.a || !r.b) return; const close = r.ty !== 'g' || !(nearFurn(r.a) || nearFurn(r.b)); runs.push({ k: +k, r, close }); }));
  const shut = runs.filter(o => o.close).map(o => [o.r.a[0], o.r.a[1], o.r.b[0], o.r.b[1]]);
  /* ほかの区画をかこむ区画（図枠の内側・建物の外）：中にほかの区画の中の点が2つ以上入る物。境界にもたどる元にもしない */
  const mid = f => { const P = f.poly; let x = 0, y = 0; P.forEach(p => { x += p[0]; y += p[1]; }); x /= P.length; y /= P.length; if (pip(x, y, P)) return [x, y]; return [f.cx, f.cy]; };
  const cont = new Set(F.filter(f => F.filter(g => g !== f && pip(...mid(g), f.poly)).length >= 2).map(f => f.i));
  /* 家具の線がかかる区画だけ（中・まわり 30cm） */
  const fm = []; segs.forEach((s, i) => { if (furn[i]) fm.push([(s[0] + s[2]) / 2, (s[1] + s[3]) / 2]); });
  const near = (f, p) => { const b = f._bb || (f._bb = bbOf(f.poly)); if (p[0] < b[0] - 0.3 || p[0] > b[2] + 0.3 || p[1] < b[1] - 0.3 || p[1] > b[3] + 0.3) return false;
    if (pip(p[0], p[1], f.poly)) return true; const P = f.poly; for (let k = 0; k < P.length; k++) { const a = P[k], c = P[(k + 1) % P.length], dx = c[0] - a[0], dy = c[1] - a[1], l2 = dx * dx + dy * dy; let t = l2 ? ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2 : 0; t = Math.max(0, Math.min(1, t)); if (Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy) <= 0.3) return true; } return false; };
  const cand = F.filter(f => !cont.has(f.i) && !f.hand && f.area <= 200 && fm.some(p => near(f, p)));
  F.forEach(f => { delete f._bb; });
  if (!cand.length) return res;
  /* 図面のかたまりごと（区画の外の四角が 1m 以内で重なる物）にマスを作る */
  const blocks = []; cand.forEach(f => { const b = bbOf(f.poly); const o = blocks.find(B => B.b[0] - 1 <= b[2] && b[0] - 1 <= B.b[2] && B.b[1] - 1 <= b[3] && b[1] - 1 <= B.b[3]);
    if (o) { o.fs.push(f); o.b = [Math.min(o.b[0], b[0]), Math.min(o.b[1], b[1]), Math.max(o.b[2], b[2]), Math.max(o.b[3], b[3])]; } else blocks.push({ b, fs: [f] }); });
  let nextI = Math.max(...faces.map(f => +f.i || 0)) + 1, nextNo = Math.max(0, ...faces.map(f => +f.no || 0)) + 1;
  const drop = new Set(), add = [];
  for (const B of blocks) {
    const ox = B.b[0] - 1.5, oy = B.b[1] - 1.5, W = Math.ceil((B.b[2] - B.b[0] + 3) / cs), H = Math.ceil((B.b[3] - B.b[1] + 3) / cs); if (W * H > 6e6) continue;
    /* 0＝床になれる・1＝線・2＝ほかの区画・壁に付いた箱 */
    const g = new Uint8Array(W * H);
    const X = x => Math.floor((x - ox) / cs), Y = y => Math.floor((y - oy) / cs);
    const fillPoly = (P, v) => { const b = bbOf(P), x0 = Math.max(0, X(b[0])), x1 = Math.min(W - 1, X(b[2])), y0 = Math.max(0, Y(b[1])), y1 = Math.min(H - 1, Y(b[3]));
      for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) if (pip(ox + (x + 0.5) * cs, oy + (y + 0.5) * cs, P) && !g[y * W + x]) g[y * W + x] = v; };
    const others = F.filter(f => !cont.has(f.i) && !B.fs.includes(f) && !cand.includes(f));
    others.forEach(f => fillPoly(f.poly, 2));
    // Reserve the entire cabinet footprint, including the raster cell and
    // contour simplification margins. Keep this separate from line barriers.
    const protectedBoxes = new Uint8Array(W * H);
    const margin = cs * 1.25 + 0.001;
    for (const { b } of wb) {
      const loX = Math.max(0, X(b[0] - margin)), hiX = Math.min(W - 1, X(b[2] + margin));
      const loY = Math.max(0, Y(b[1] - margin)), hiY = Math.min(H - 1, Y(b[3] + margin));
      for (let y = loY; y <= hiY; y++) for (let x = loX; x <= hiX; x++) {
        const k = y * W + x;
        protectedBoxes[k] = 1;
        if (!g[k]) g[k] = 2;
      }
    }
    segs.concat(shut).forEach((s, i) => { if (i < segs.length && furn[i]) return; if (Math.max(s[0], s[2]) < ox || Math.min(s[0], s[2]) > ox + W * cs || Math.max(s[1], s[3]) < oy || Math.min(s[1], s[3]) > oy + H * cs) return;
      const L = Math.hypot(s[2] - s[0], s[3] - s[1]), n = Math.max(1, Math.ceil(L / (cs * 0.4)));
      for (let k = 0; k <= n; k++) { const x = X(s[0] + (s[2] - s[0]) * k / n), y = Y(s[1] + (s[3] - s[1]) * k / n); if (x >= 0 && y >= 0 && x < W && y < H) g[y * W + x] = 1; } });
    /* ふさぐ開口は、両端を線の向きにのばして、壁の線に当たるまで（40cm まで）つなぐ（開口の線が壁の端まで届いていない所があるため） */
    shut.forEach(t => { const L = Math.hypot(t[2] - t[0], t[3] - t[1]); if (L < 0.05) return; const ux = (t[2] - t[0]) / L, uy = (t[3] - t[1]) / L;
      for (const [px, py, sx, sy] of [[t[0], t[1], -ux, -uy], [t[2], t[3], ux, uy]]) { const path = [];
        for (let d = cs * 0.5; d <= 0.4; d += cs * 0.5) { const x = X(px + sx * d), y = Y(py + sy * d); if (x < 0 || y < 0 || x >= W || y >= H) break; const k = y * W + x; if (g[k] === 1 && !path.includes(k)) { path.forEach(k2 => { if (!g[k2]) g[k2] = 1; }); break; } if (!path.includes(k)) path.push(k); } } });
    /* 前の区画の輪郭も境界にする（前の読み取りが壁・見えない線で閉じた形）。ただし家具の線から 15cm 以内と、机の島の中は外す（3＝輪郭の境界） */
    { const R = Math.ceil(0.15 / cs), fd = new Int16Array(W * H).fill(-1), q = [];
      segs.forEach((s, i) => { if (!furn[i]) return; const L = Math.hypot(s[2] - s[0], s[3] - s[1]), n = Math.max(1, Math.ceil(L / (cs * 0.5)));
        for (let k = 0; k <= n; k++) { const x = X(s[0] + (s[2] - s[0]) * k / n), y = Y(s[1] + (s[3] - s[1]) * k / n); if (x < 0 || y < 0 || x >= W || y >= H) continue; const j = y * W + x; if (fd[j] < 0) { fd[j] = 0; q.push(j); } } });
      for (let h = 0; h < q.length; h++) { const k = q[h]; if (fd[k] >= R) continue; const x = k % W; for (const k2 of [k - 1, k + 1, k - W, k + W]) { if (k2 < 0 || k2 >= W * H || fd[k2] >= 0) continue; if ((k2 === k - 1 && x === 0) || (k2 === k + 1 && x === W - 1)) continue; fd[k2] = fd[k] + 1; q.push(k2); } }
      const inIsl = (x, y) => isl.some(o => x >= o.b[0] && x <= o.b[2] && y >= o.b[1] && y <= o.b[3]);
      B.fs.forEach(f => { const P = f.poly; for (let k = 0; k < P.length; k++) { const a = P[k], b = P[(k + 1) % P.length], L = Math.hypot(b[0] - a[0], b[1] - a[1]), n = Math.max(1, Math.ceil(L / (cs * 0.4)));
        for (let j = 0; j <= n; j++) { const px = a[0] + (b[0] - a[0]) * j / n, py = a[1] + (b[1] - a[1]) * j / n, x = X(px), y = Y(py); if (x < 0 || y < 0 || x >= W || y >= H) continue; const c2 = y * W + x;
          if (fd[c2] >= 0 || inIsl(px, py) || g[c2]) continue; g[c2] = 3; } } }); }
    /* つながった床のかたまり（線・ほかの区画は越えない） */
    const lab = new Int32Array(W * H).fill(-1); const comps = [];
    const seedOf = f => { const s = new Map(); const b = bbOf(f.poly); for (let y = Math.max(0, Y(b[1])); y <= Math.min(H - 1, Y(b[3])); y++) for (let x = Math.max(0, X(b[0])); x <= Math.min(W - 1, X(b[2])); x++) { const k = y * W + x; if (g[k] === 0 && pip(ox + (x + 0.5) * cs, oy + (y + 0.5) * cs, f.poly)) s.set(k, 1); } return [...s.keys()]; };
    const flood = st => { const id = comps.length, c = { n: 0, edge: false, cells: [] }; comps.push(c); const q = [st]; lab[st] = id;
      while (q.length) { const k = q.pop(); c.n++; c.cells.push(k); const x = k % W, y = (k / W) | 0; if (x === 0 || y === 0 || x === W - 1 || y === H - 1) c.edge = true;
        for (const k2 of [k - 1, k + 1, k - W, k + W]) { if (k2 < 0 || k2 >= W * H || lab[k2] >= 0 || g[k2] !== 0) continue; if ((k2 === k - 1 && x === 0) || (k2 === k + 1 && x === W - 1)) continue; lab[k2] = id; q.push(k2); } }
      return id; };
    const own = new Map();   /* 区画 → いちばん多くのマスが入るかたまり */
    for (const f of B.fs) { const S = seedOf(f); const cnt = new Map(); S.forEach(k => { if (lab[k] < 0) flood(k); cnt.set(lab[k], (cnt.get(lab[k]) || 0) + 1); });
      let best = -1, bn = 0; cnt.forEach((v, k) => { if (v > bn) { bn = v; best = k; } }); if (best >= 0 && bn * cs * cs >= 0.2) own.set(f.i, best); }
    const byC = new Map(); own.forEach((c, i) => { if (!byC.has(c)) byC.set(c, []); byC.get(c).push(i); });
    for (const [c, ids] of byC) {
      const C = comps[c], G = ids.map(i => F.find(f => f.i === i));
      const rep = { ids: ids.slice(), escaped: C.edge };
      if (C.edge) { res.groups.push(rep); continue; }   /* 図の端に出た＝建物の外とつながった：何もしない */
      /* 床：たどったマスと、それに接する線のマス（壁の面まで） */
      const mask = new Uint8Array(W * H); C.cells.forEach(k => { mask[k] = 1; });
      C.cells.forEach(k => { const x = k % W; for (const k2 of [k - 1, k + 1, k - W, k + W]) { if (k2 < 0 || k2 >= W * H) continue; if ((k2 === k - 1 && x === 0) || (k2 === k + 1 && x === W - 1)) continue; if (g[k2] === 1 && !protectedBoxes[k2]) mask[k2] = 1; } });
      /* 前の輪郭の中は、壁に付いた箱の下（床か決められない所）を除いて床のまま残す。家具の線で囲まれてたどれない所（カウンター前の椅子など）を減らさない */
      { let bx0 = Infinity, by0 = Infinity, bx1 = -Infinity, by1 = -Infinity; G.forEach(f => f.poly.forEach(p => { bx0 = Math.min(bx0, p[0]); by0 = Math.min(by0, p[1]); bx1 = Math.max(bx1, p[0]); by1 = Math.max(by1, p[1]); }));
        for (let yy = Math.max(0, Y(by0)); yy <= Math.min(H - 1, Y(by1)); yy++) for (let xx = Math.max(0, X(bx0)); xx <= Math.min(W - 1, X(bx1)); xx++) { const k = yy * W + xx; if (mask[k] || protectedBoxes[k]) continue;
          const x = ox + (xx + 0.5) * cs, y = oy + (yy + 0.5) * cs; if (wb.some(o => x >= o.b[0] && x <= o.b[2] && y >= o.b[1] && y <= o.b[3])) continue; if (G.some(f => pip(x, y, f.poly))) mask[k] = 1; } }
      const loops = loopsOf(mask, W, H, ox, oy, cs); if (!loops.length) continue;
      const outer = loops.reduce((m, l) => Math.abs(l.a) > Math.abs(m.a) ? l : m, loops[0]);
      /* 中の穴：器具（水まわり）か壁に付いた箱が入る穴だけ穴のまま。ほかの穴（机・棚の線で囲まれた所）は、前と同じく床に入れる（囲まれた所も床にする） */
      const keepHole = h => wet.some(w => pip((w[0] + w[2]) / 2, (w[1] + w[3]) / 2, h.P)) || wb.some(o => pip((o.b[0] + o.b[2]) / 2, (o.b[1] + o.b[3]) / 2, h.P));
      const allHoles = loops.filter(l => l !== outer && Math.sign(l.a) !== Math.sign(outer.a) && pip(l.P[0][0], l.P[0][1], outer.P));
      const holes = allHoles.filter(keepHole), filled = allHoles.filter(h => !keepHole(h));
      let P = outer.P; if (sArea(P) < 0) P = P.slice().reverse();
      const HP = holes.map(h => sArea(h.P) > 0 ? h.P.slice().reverse() : h.P);
      const area = pArea(P) - HP.reduce((s, h) => s + pArea(h), 0);
      /* 前の輪郭との差（マスで数える）：増えた所＝新しい床で前の輪郭の外、減った所＝前の輪郭の中で新しい床の外 */
      let inc = 0, dec = 0; const oldIn = (x, y) => G.some(f => pip(x, y, f.poly));
      /* 床に入れた穴をマスにも塗る（輪郭と同じ所を数える） */
      if (filled.length) for (let k = 0; k < W * H; k++) { if (mask[k]) continue; const x = ox + ((k % W) + 0.5) * cs, y = oy + (((k / W) | 0) + 0.5) * cs; if (filled.some(h => pip(x, y, h.P)) && !holes.some(h => pip(x, y, h.P))) mask[k] = 2; }
      /* 家具のそば（家具の線から 50cm 以内）で増えた所 */
      if (!B.fz) { B.fz = new Uint8Array(W * H); const R = Math.ceil(0.5 / cs); segs.forEach((s, i) => { if (!furn[i]) return; const L = Math.hypot(s[2] - s[0], s[3] - s[1]), n = Math.max(1, Math.ceil(L / cs));
          for (let k = 0; k <= n; k++) { const x = X(s[0] + (s[2] - s[0]) * k / n), y = Y(s[1] + (s[3] - s[1]) * k / n); if (x < 0 || y < 0 || x >= W || y >= H || B.fz[y * W + x] === 2) continue; B.fz[y * W + x] = 2; } });
        const q = []; for (let k = 0; k < W * H; k++) if (B.fz[k] === 2) q.push(k); const dist = new Int16Array(W * H).fill(-1); q.forEach(k => { dist[k] = 0; });
        for (let h = 0; h < q.length; h++) { const k = q[h]; if (dist[k] >= R) continue; const x = k % W; for (const k2 of [k - 1, k + 1, k - W, k + W]) { if (k2 < 0 || k2 >= W * H || dist[k2] >= 0) continue; if ((k2 === k - 1 && x === 0) || (k2 === k + 1 && x === W - 1)) continue; dist[k2] = dist[k] + 1; q.push(k2); } }
        for (let k = 0; k < W * H; k++) B.fz[k] = dist[k] >= 0 ? 1 : 0; }
      let incF = 0;
      let decBox = 0;
      for (let k = 0; k < W * H; k++) { const x = ox + ((k % W) + 0.5) * cs, y = oy + (((k / W) | 0) + 0.5) * cs; const o = oldIn(x, y), n = mask[k] > 0; if (n && !o) { inc++; if (B.fz[k]) incF++; } else if (o && !n) { dec++; if (protectedBoxes[k]) decBox++; } }
      /* 歯止め：壁に付いた箱の下でない所が、前の輪郭から 0.5㎡ か 3% より多く減る時は、線のたどり方が前の読み取りと合っていない。変えずに報告だけ */
      const before = G.reduce((s2, f) => s2 + pArea(f.poly), 0), decOther = (dec - decBox) * cs * cs;
      /* 家具のそばで増えた所が 0.5㎡ 未満なら、家具で抜けた床は無い（輪郭のたどり直しだけになる）ので変えない */
      if (incF * cs * cs < 0.5) { Object.assign(rep, { skipped: 'noFurnGain', addedNearFurn: r2(incF * cs * cs) }); res.groups.push(rep); continue; }
      // A connected component can reach a sealed wall cavity without reaching the raster edge.
      // Only replace rooms when furniture accounts for most of the newly covered floor.
      if (incF * 2 <= inc) {
        Object.assign(rep, { skipped: 'unsupportedGain', added: r2(inc * cs * cs), addedNearFurn: r2(incF * cs * cs) });
        res.groups.push(rep);
        continue;
      }
      if (decOther > Math.max(0.5, 0.03 * before)) { Object.assign(rep, { skipped: 'decrease', beforeOutline: r2(before), added: r2(inc * cs * cs), removed: r2(dec * cs * cs), removedBox: r2(decBox * cs * cs), removedOther: r2(decOther) }); res.groups.push(rep); continue; }
      const cands = wb.filter(o => { const cx = (o.b[0] + o.b[2]) / 2, cy = (o.b[1] + o.b[3]) / 2; const pad = 0.3; const xx0 = X(o.b[0] - pad), xx1 = X(o.b[2] + pad), yy0 = Y(o.b[1] - pad), yy1 = Y(o.b[3] + pad);
        for (let y = Math.max(0, yy0); y <= Math.min(H - 1, yy1); y++) for (let x = Math.max(0, xx0); x <= Math.min(W - 1, xx1); x++) if (lab[y * W + x] === c) return true; return false; })
        .map(o => ({ b: o.b.map(r3), area: o.area }));
      const ring = HP.length ? bridge(P, HP) : P;
      const nm = [...new Set(G.map(f => f.name).filter(Boolean))].join('・');
      const nf = { i: nextI++, no: G.length > 1 ? nextNo++ : G[0].no, name: nm, area: r3(area), peri: r3(pLen(P)), ch: Math.max(0, ...G.map(f => +f.ch || 0)), poly: ring.map(p => [r3(p[0]), r3(p[1])]),
        floor: { from: ids.slice(), added: r2(inc * cs * cs), removed: r2(dec * cs * cs), removedBox: r2(decBox * cs * cs), cand: cands, holes: r2(HP.reduce((s, h) => s + pArea(h), 0)) } };
      let sx = 0, sy = 0; P.forEach(p => { sx += p[0]; sy += p[1]; }); nf.cx = r3(sx / P.length); nf.cy = r3(sy / P.length);
      if (!pip(nf.cx, nf.cy, nf.poly)) { const k = C.cells[(C.cells.length / 2) | 0]; nf.cx = r3(ox + ((k % W) + 0.5) * cs); nf.cy = r3(oy + (((k / W) | 0) + 0.5) * cs); }
      const nearRing = (x, y) => { for (let k = 0; k < P.length; k++) { const a = P[k], b = P[(k + 1) % P.length]; if (dSeg(x, y, [a[0], a[1], b[0], b[1]]) <= 0.1) return true; } return false; };
      const nOpen = runs.filter(o => ids.includes(o.k) && o.close && nearRing((o.r.a[0] + o.r.b[0]) / 2, (o.r.a[1] + o.r.b[1]) / 2)).map(o => o.r);
      res.open = { ...res.open, [nf.i]: nOpen }; ids.forEach(i => { delete res.open[i]; });
      ids.forEach(i => drop.add(i)); add.push(nf); res.split[nf.i] = { faces: G.map(f => ({ ...f })), open: Object.fromEntries(ids.map(i => [i, (open || {})[i] || []])) }; res.merged.push(nf.i);
      Object.assign(rep, { i: nf.i, beforeArea: r2(G.reduce((s, f) => s + f.area, 0)), beforeOutline: r2(G.reduce((s, f) => s + pArea(f.poly), 0)), area: nf.area, addedNearFurn: r2(incF * cs * cs), added: nf.floor.added, removed: nf.floor.removed, removedBox: nf.floor.removedBox, cand: cands, holes: nf.floor.holes });
      res.groups.push(rep);
    }
  }
  if (!add.length) return res;
  res.faces = faces.filter(f => !drop.has(f.i)).concat(add);
  return res;
}
