/* 壁の内側の床の隙間（かつ・2026-12-11「壁の内側は全部床。自販機・カウンター・棚・洗面台の下も床」）。画面に触らない。
 *
 * 読み取りの区画は、カウンター・自販機・棚・器具の線でも床が区切られる。その線と壁の間（箱の下・裏・脇）は、どの区画にも入らずに抜けていた。
 * ここでは、器具・家具の箱の線だけを通れる線にして、どの区画にも入っていない隙間をたどり、隣の部屋の床に足す。
 *   通れる線：器具（fixtures）の四角と、家具のかたまり（detectFurniture の物で、浅い箱＝短い辺 1.2m 以下・長い辺 5m 以下か、縦横とも 2.5m 以下）の四角に、すっぽり入る線
 *   通れない物：それ以外の線（壁・間仕切り・ブースの板）、区画の開口（扉・扉の無い開口。前の読み取りが区画を閉じた所）、ほかの区画
 *   足す隙間の決まり（どれか1つでも外れたら足さない）：
 *     ・まわりが通れない線と区画で閉じている（調べる範囲の端に出たら、建物の外や読めていない部屋につながっているので足さない）
 *     ・通れる線を越えて、部屋の区画に接している（壁の向こうのシャフト・柱の中は、部屋に接しないので足さない）
 *     ・足すのは、そのうち器具・家具の箱の真下のマスだけ（箱の裏・脇の隙間は、壁の中のことが多いので足さない）
 *   1つの隙間が2つ以上の部屋に接する時は、近い方の部屋に分ける（二重に数えない）
 * 戻り：{ 区画の i: { basis（区画の形。形が変わったら使わない）, area（足す㎡）, rings（足す所の輪） } } */
import { pip } from './lighting.js';
import { traceCells } from './openmerge.js';

const bbOf = P => P.reduce(([l, b, r, t], [x, y]) => [Math.min(l, x), Math.min(b, y), Math.max(r, x), Math.max(t, y)], [Infinity, Infinity, -Infinity, -Infinity]);
const pipRings = (x, y, R) => { let k = 0; for (const P of R) if (pip(x, y, P)) k++; return k % 2 === 1; };

export function gapBasis(face) { return JSON.stringify(face.poly); }

/* 通れる箱：器具の四角と、浅い家具のかたまりの四角 */
export function passBoxes(fixtures = [], clusters = []) {
  const box = b => [Math.min(b[0], b[2]), Math.min(b[1], b[3]), Math.max(b[0], b[2]), Math.max(b[1], b[3])];
  const out = [];
  (fixtures || []).forEach(x => { if (x && x.b && x.t !== 'other') out.push(box(x.b)); });
  (clusters || []).forEach(x => { if (!x || !x.b || x.door) return; const b = box(x.b), w = b[2] - b[0], h = b[3] - b[1], lo = Math.min(w, h), hi = Math.max(w, h);
    if (lo < 0.15) return; if ((lo <= 1.2 && hi <= 5) || hi <= 2.5) out.push(b); });
  return out;
}

/* faces：plan.faces（shapes の区画は rings の形を使う）、segs：plan.segs、boxes：passBoxes の結果、open：drawing.open、excluded：数えない区画の i の Set */
export function wallGaps({ faces = [], segs = [], boxes = [], open = {}, excluded = new Set(), shapes = {}, cs = 0.025, diag = null, probe = [] } = {}) {
  const out = {};
  const F = faces.filter(f => f && f.poly && f.poly.length >= 3 && !excluded.has(f.i)).map(f => { const R = (shapes[f.i] && shapes[f.i].rings) || [f.poly]; return { f, R, bb: bbOf(R.flat()) }; });
  if (!F.length || !boxes.length) return out;
  const inB = (s, b, e = 0.03) => Math.min(s[0], s[2]) >= b[0] - e && Math.max(s[0], s[2]) <= b[2] + e && Math.min(s[1], s[3]) >= b[1] - e && Math.max(s[1], s[3]) <= b[3] + e;
  /* 通れる線：箱にすっぽり入る線。ただし両端が箱の外の線に付いている線（箱の後ろの窓・壁の線）は通れない */
  const inAny = segs.map(s => boxes.some(b => inB(s, b)));
  const C = 0.5, idx = new Map(), keyOf = (x, y) => Math.floor(x / C) + ',' + Math.floor(y / C);
  segs.forEach((s, i) => { if (inAny[i]) return; const n = Math.max(1, Math.ceil(Math.hypot(s[2] - s[0], s[3] - s[1]) / C)); const ks = new Set();
    for (let k = 0; k <= n; k++) ks.add(keyOf(s[0] + (s[2] - s[0]) * k / n, s[1] + (s[3] - s[1]) * k / n)); ks.forEach(k => { if (!idx.has(k)) idx.set(k, []); idx.get(k).push(i); }); });
  const dS = (x, y, t) => { const dx = t[2] - t[0], dy = t[3] - t[1], l2 = dx * dx + dy * dy; let u = l2 ? ((x - t[0]) * dx + (y - t[1]) * dy) / l2 : 0; u = Math.max(0, Math.min(1, u)); return Math.hypot(x - t[0] - u * dx, y - t[1] - u * dy); };
  const onWall = (x, y) => { const gx = Math.floor(x / C), gy = Math.floor(y / C); for (let a = gx - 1; a <= gx + 1; a++) for (let b = gy - 1; b <= gy + 1; b++) for (const j of idx.get(a + ',' + b) || []) if (dS(x, y, segs[j]) <= 0.03) return true; return false; };
  const wall = [];
  segs.forEach((s, i) => { if (!inAny[i] || (onWall(s[0], s[1]) && onWall(s[2], s[3]))) wall.push(s); });
  Object.values(open || {}).forEach(rs => (rs || []).forEach(r => { if (r && r.a && r.b) wall.push([r.a[0], r.a[1], r.b[0], r.b[1]]); }));
  /* 調べる範囲：箱のまわり 1.5m。重なる範囲はまとめる */
  const wins = [];
  boxes.forEach(b => { let w = [b[0] - 1.5, b[1] - 1.5, b[2] + 1.5, b[3] + 1.5];
    for (let again = true; again;) { again = false; for (let k = wins.length - 1; k >= 0; k--) { const o = wins[k]; if (o[0] <= w[2] && w[0] <= o[2] && o[1] <= w[3] && w[1] <= o[3]) { w = [Math.min(o[0], w[0]), Math.min(o[1], w[1]), Math.max(o[2], w[2]), Math.max(o[3], w[3])]; wins.splice(k, 1); again = true; } } }
    wins.push(w); });
  const add = new Map();   /* 区画の i → 足すマス（範囲ごと） */
  for (const w of wins) {
    const W = Math.ceil((w[2] - w[0]) / cs), H = Math.ceil((w[3] - w[1]) / cs); if (W * H > 8e6 || W >= 65000 || H >= 65000) continue;
    const X = x => Math.floor((x - w[0]) / cs), Y = y => Math.floor((y - w[1]) / cs);
    /* -2＝通れない線、-1＝空き、0 以上＝区画の番号（F の添え字） */
    const g = new Int32Array(W * H).fill(-1);
    F.forEach((o, n) => { const b = o.bb; if (b[2] < w[0] || b[0] > w[2] || b[3] < w[1] || b[1] > w[3]) return;
      for (let y = Math.max(0, Y(b[1])); y <= Math.min(H - 1, Y(b[3])); y++) for (let x = Math.max(0, X(b[0])); x <= Math.min(W - 1, X(b[2])); x++) {
        const k = y * W + x; if (g[k] >= 0) continue; if (pipRings(w[0] + (x + 0.5) * cs, w[1] + (y + 0.5) * cs, o.R)) g[k] = n; } });
    wall.forEach(s => { if (Math.max(s[0], s[2]) < w[0] || Math.min(s[0], s[2]) > w[2] || Math.max(s[1], s[3]) < w[1] || Math.min(s[1], s[3]) > w[3]) return;
      const L = Math.hypot(s[2] - s[0], s[3] - s[1]), n = Math.max(1, Math.ceil(L / (cs * 0.4)));
      for (let k = 0; k <= n; k++) { const x = X(s[0] + (s[2] - s[0]) * k / n), y = Y(s[1] + (s[3] - s[1]) * k / n); if (x >= 0 && y >= 0 && x < W && y < H) g[y * W + x] = -2; } });
    /* 2本線の壁（平行で 6〜40cm 離れ、どちらも 90cm 以上、40cm 以上重なる線の組）の間は壁の中。通れない（箱の前と後ろの線の組は除く） */
    const L9 = segs.filter(s => Math.hypot(s[2] - s[0], s[3] - s[1]) >= 0.9 && Math.max(s[0], s[2]) >= w[0] && Math.min(s[0], s[2]) <= w[2] && Math.max(s[1], s[3]) >= w[1] && Math.min(s[1], s[3]) <= w[3]);
    if (L9.length <= 4000) for (let a = 0; a < L9.length; a++) { const s = L9[a], La = Math.hypot(s[2] - s[0], s[3] - s[1]), ux = (s[2] - s[0]) / La, uy = (s[3] - s[1]) / La;
      for (let c = a + 1; c < L9.length; c++) { const t = L9[c]; const Lc = Math.hypot(t[2] - t[0], t[3] - t[1]);
        if (Math.abs(ux * (t[3] - t[1]) - uy * (t[2] - t[0])) / Lc > 0.03) continue;
        const dd = (t[0] - s[0]) * uy - (t[1] - s[1]) * ux; if (Math.abs(dd) < 0.06 || Math.abs(dd) > 0.40) continue;
        const t1 = (t[0] - s[0]) * ux + (t[1] - s[1]) * uy, t2 = (t[2] - s[0]) * ux + (t[3] - s[1]) * uy, lo = Math.max(0, Math.min(t1, t2)), hi = Math.min(La, Math.max(t1, t2)); if (hi - lo < 0.4) continue;
        if (boxes.some(b => inB(s, b) && inB(t, b))) continue;
        /* 間を塗る：重なる所を、線の向きと横の向きに cs/2 ごとに */
        const nU = Math.ceil((hi - lo) / (cs * 0.5)), nV = Math.ceil(Math.abs(dd) / (cs * 0.5)), sx = -uy * Math.sign(dd), sy = ux * Math.sign(dd);
        for (let i = 0; i <= nU; i++) { const u = lo + (hi - lo) * i / nU; for (let j = 0; j <= nV; j++) { const v = Math.abs(dd) * j / nV, x = X(s[0] + ux * u + sx * v), y = Y(s[1] + uy * u + sy * v); if (x >= 0 && y >= 0 && x < W && y < H && g[y * W + x] < 0) g[y * W + x] = -2; } } } }
    if (diag) probe.forEach(([px, py]) => { const x = X(px), y = Y(py); if (x >= 0 && y >= 0 && x < W && y < H) diag.push({ probe: [px, py], v: g[y * W + x], win: w.map(v => +v.toFixed(2)) }); });
    /* 箱から 50cm 以内のマス */
    const nearBox = (x, y) => boxes.some(b => x >= b[0] - 0.5 && x <= b[2] + 0.5 && y >= b[1] - 0.5 && y <= b[3] + 0.5);
    const seen = new Uint8Array(W * H);
    for (let k0 = 0; k0 < W * H; k0++) {
      if (g[k0] !== -1 || seen[k0]) continue;
      const cells = [k0]; seen[k0] = 1; let edge = false; const touch = new Set();
      for (let h = 0; h < cells.length; h++) { const k = cells[h], x = k % W, y = (k / W) | 0; if (x === 0 || y === 0 || x === W - 1 || y === H - 1) edge = true;
        for (const k2 of [x > 0 ? k - 1 : -1, x < W - 1 ? k + 1 : -1, y > 0 ? k - W : -1, y < H - 1 ? k + W : -1]) { if (k2 < 0) continue; const v = g[k2];
          if (v >= 0) touch.add(v); else if (v === -1 && !seen[k2]) { seen[k2] = 1; cells.push(k2); } } }
      const area = cells.length * cs * cs, at = () => { const k = cells[(cells.length / 2) | 0]; return [+(w[0] + (k % W + 0.5) * cs).toFixed(2), +(w[1] + (((k / W) | 0) + 0.5) * cs).toFixed(2)]; };
      const pk = diag && probe.length ? new Set(probe.map(([px, py]) => Y(py) * W + X(px))) : null, hasP = pk && cells.some(k => pk.has(k));
      const why = r => { if (diag && (area >= 0.05 || hasP)) diag.push({ at: at(), area: +area.toFixed(2), why: r, ...(hasP ? { probed: true, bb: [x0b(), y0b()] } : {}) }); };
      const x0b = () => { let a = Infinity, b = -Infinity; cells.forEach(k => { const x = w[0] + (k % W) * cs; a = Math.min(a, x); b = Math.max(b, x); }); return [+a.toFixed(2), +b.toFixed(2)]; };
      const y0b = () => { let a = Infinity, b = -Infinity; cells.forEach(k => { const y = w[1] + ((k / W) | 0) * cs; a = Math.min(a, y); b = Math.max(b, y); }); return [+a.toFixed(2), +b.toFixed(2)]; };
      if (!touch.size) { why('noRoom'); continue; }
      let use = cells;
      if (true) {   // 箱の真下のマスだけ足す。箱の外の隙間（箱の裏・脇）は壁の中のことが多く、正解付きの図面で多すぎたので足さない（2026-12-11）
        /* 建物の外・読めていない所とつながる隙間：箱の真下のマスだけ（外へは広げない） */
        const inBox = (x, y) => boxes.some(b => x >= b[0] && x <= b[2] && y >= b[1] && y <= b[3]);
        use = cells.filter(k => inBox(w[0] + (k % W + 0.5) * cs, w[1] + (((k / W) | 0) + 0.5) * cs));
        if (!use.length) { why(edge ? 'edge' : 'big'); continue; }
        why(edge ? 'edgeBox' : 'bigBox');
      } else {
        let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity, nb = 0;
        cells.forEach(k => { const x = k % W, y = (k / W) | 0; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); if (nearBox(w[0] + (x + 0.5) * cs, w[1] + (y + 0.5) * cs)) nb++; });
        if (area / (Math.max(x1 - x0 + 1, y1 - y0 + 1) * cs) < 0.12) { why('thin'); continue; }
        if (nb * 2 < cells.length) { why('farBox'); continue; }
        why('ok');
      }
      /* 接する部屋へ、近い方から分ける（マスの歩数） */
      const own = new Map(), dist = new Map(); let q = [];
      /* 近い部屋は、隙間全体（箱の外のマスも）をたどって決め、足すのは箱の真下のマスだけ（箱が部屋から少し離れていても拾えるように） */
      cells.forEach(k => { const x = k % W, y = (k / W) | 0; for (const k2 of [x > 0 ? k - 1 : -1, x < W - 1 ? k + 1 : -1, y > 0 ? k - W : -1, y < H - 1 ? k + W : -1]) { if (k2 >= 0 && g[k2] >= 0 && !own.has(k)) { own.set(k, g[k2]); dist.set(k, 0); q.push(k); } } });
      const inC = new Set(cells), useS = new Set(use), far = Math.round(0.6 / cs);   // 部屋から 60cm より奥（隙間をたどった歩数）は足さない
      for (let h = 0; h < q.length; h++) { const k = q[h], x = k % W, y = (k / W) | 0; for (const k2 of [x > 0 ? k - 1 : -1, x < W - 1 ? k + 1 : -1, y > 0 ? k - W : -1, y < H - 1 ? k + W : -1]) { if (k2 < 0 || !inC.has(k2) || own.has(k2)) continue; own.set(k2, own.get(k)); dist.set(k2, dist.get(k) + 1); q.push(k2); } }
      own.forEach((n, k) => { if (!useS.has(k) || dist.get(k) > far) return; if (!add.has(n)) add.set(n, []); add.get(n).push({ w, W, H, k }); });
    }
  }
  add.forEach((list, n) => {
    const o = F[n], byW = new Map(); list.forEach(c => { if (!byW.has(c.w)) byW.set(c.w, { W: c.W, H: c.H, set: new Set() }); byW.get(c.w).set.add(c.k); });
    let area = 0; const rings = [];
    byW.forEach(({ W, H, set }, w) => { area += set.size * cs * cs;
      traceCells((i, j) => i >= 0 && j >= 0 && i < W && j < H && set.has(j * W + i), W, H, w[0], w[1], cs, true).forEach(P => rings.push(P.map(p => [Math.round(p[0] * 1000) / 1000, Math.round(p[1] * 1000) / 1000]))); });
    if (area < 0.01) return;
    out[o.f.i] = { basis: gapBasis(o.f), area: Math.round(area * 1000) / 1000, rings };
  });
  return out;
}

/* その区画に足す隙間（区画の形が変わっていたら無し） */
export function floorGapOf(drawing, face) {
  const g = drawing && drawing.floorGaps && drawing.floorGaps[face.i];
  return g && g.basis === gapBasis(face) ? g : null;
}

/* 壁ぎわの動かせない物（かつ・2026-12-11「とりあえず全部床に入れて、入れない所は人が減らす。外周の動かせそうにない物は色で囲って番号と㎡、その物の下を入れるかのチェック」）。
 * 部屋の床（区画と隙間）は、物の下も全部入れてある。ここでは、部屋のまわりの線から 30cm 以内にある物の箱を拾い、箱の中で床になっている㎡を出す。
 *   items：{ b:[x0,y0,x1,y1], name, key }（器具と、浅い家具のかたまり）
 *   inFloor(x, y)：その点が部屋の床か
 *   edges：部屋のまわりの線 [[x0,y0,x1,y1], ...]
 * 戻り：[{ key, b, name, area }]（広い順）。床と重ならない物・0.1㎡ 未満の物・部屋の半分より大きい物は出さない。ほかの物の中にほぼ入る小さい物も出さない（二重に引かない） */
export function edgeObjects({ items = [], inFloor, edges = [], roomArea = Infinity, tol = 0.3, cs = 0.025 } = {}) {
  const dRect = (s, b) => { /* 線と四角の近さ（線の上の点を細かく見る） */
    const L = Math.hypot(s[2] - s[0], s[3] - s[1]), n = Math.max(1, Math.ceil(L / 0.05)); let d = Infinity;
    for (let k = 0; k <= n; k++) { const x = s[0] + (s[2] - s[0]) * k / n, y = s[1] + (s[3] - s[1]) * k / n, dx = Math.max(b[0] - x, 0, x - b[2]), dy = Math.max(b[1] - y, 0, y - b[3]); d = Math.min(d, Math.hypot(dx, dy)); if (!d) break; }
    return d; };
  const cand = [];
  items.forEach(it => { const b = it.b; if (!b || !(b[2] > b[0]) || !(b[3] > b[1])) return;
    if (!edges.some(s => Math.max(s[0], s[2]) >= b[0] - tol && Math.min(s[0], s[2]) <= b[2] + tol && Math.max(s[1], s[3]) >= b[1] - tol && Math.min(s[1], s[3]) <= b[3] + tol && dRect(s, b) <= tol)) return;
    let n = 0; for (let y = b[1] + cs / 2; y < b[3]; y += cs) for (let x = b[0] + cs / 2; x < b[2]; x += cs) if (inFloor(x, y)) n++;
    const area = Math.round(n * cs * cs * 100) / 100; if (area < 0.1 || area > roomArea * 0.5) return;
    cand.push({ key: it.key, b: b.map(v => Math.round(v * 1000) / 1000), name: it.name, area }); });
  cand.sort((a, b) => b.area - a.area);
  const ov = (a, b) => Math.max(0, Math.min(a[2], b[2]) - Math.max(a[0], b[0])) * Math.max(0, Math.min(a[3], b[3]) - Math.max(a[1], b[1]));
  const out = [];
  cand.forEach(c => { const A = (c.b[2] - c.b[0]) * (c.b[3] - c.b[1]); if (out.some(o => ov(o.b, c.b) > A * 0.6)) return; out.push(c); });
  return out;
}

/* 隙間のうち、まだ数えていない㎡。読み取りの区画の広さ（area）は、中に含めた器具・小さい囲みの分を形（poly）より多めに持っていることがあるので、
 * その差（広さ − 形の広さ）の分は、もう数えてあると見て引く（二重に数えない） */
const ringA = P => { let a = 0; for (let i = 0, j = P.length - 1; i < P.length; j = i++) a += (P[j][0] + P[i][0]) * (P[j][1] - P[i][1]); return Math.abs(a) / 2; };
export function gapAddArea(face, gap, shape) {
  if (!gap) return 0;
  const R = shape ? shape.rings : [face.poly], base = shape ? shape.area : face.area;
  let ra = 0; R.forEach(P => { if (P && P.length >= 3) ra += ringA(P); });   // 輪の広さ（穴の輪が混ざると多めになるが、その時は引く分が小さくなるだけ）
  return Math.max(0, Math.round((gap.area - Math.max(0, base - ra)) * 1000) / 1000);
}
