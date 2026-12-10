/* 3Dで見る。
 * 前のKAKUの3D（壁の組み立て・ドアの切り抜き・質感・タップで寸法と数量の根拠）をそのまま使う。
 * 新しい画面の案件（図面・部屋・器具・照明・分電盤）を前のKAKUの形に直して渡し、全画面の層に出す。
 * 前のKAKUの保存（案件一覧）には何も足さない。閉じたら層ごと消す。 */
import { opts, masterItems } from './app.js';
import { finCode } from './hinban.js';
import { planCH } from './drawing.js';
import { lightWires, symList, typeFixMap, shownFixType } from './project.js';
import { pip } from './lighting.js';
import { fixturesInRegions, sheetsOf, wrapsMany } from './sheets.js';
import { furnitureLines, lockerLines } from './lineroles.js';

const clone = o => JSON.parse(JSON.stringify(o));
const DEMO = /解体|撤去|はがし|剥がし|斫り|はつり/;

/* 部屋ごとの仕上げ：その部屋に掛かっている明細の行（床・壁・天井の面積、巾木の長さ）から品目を拾う。
 * 品番も一緒に拾って codes に入れる（3Dで「実際の品番」を出すため。行の品番が優先、無ければマスターの品番） */
function finishes(p, r, M) {
  const o = {}, ll = {};
  (p.lines || []).forEach(l => {
    const b = l.basis; if (!b || !l.itemId || l.kind === 'labor') return;
    if (!(b.rooms === 'all' || (Array.isArray(b.rooms) && b.rooms.includes(r.id)))) return;
    const demo = DEMO.test(l.name || '');
    const k = { floor: demo ? 'dFloor' : 'floor', wall: demo ? 'dWall' : 'wallFin', ceil: demo ? 'dCeil' : 'ceilFin', base: 'haba' }[b.measure];
    if (k && !o[k]) { o[k] = l.itemId; ll[k] = l; }
  });
  const codes = {};
  ['floor', 'wallFin', 'ceilFin', 'haba'].forEach(k => { if (o[k]) codes[k] = finCode(ll[k], M && M.get(o[k])); });
  if (Object.keys(codes).length) o.codes = codes;
  return o;
}

/* 家具・什器の箱（3Dで天井まで立ち上げないため）：辞書で家具と判定できた線のかたまり（検出・類似）だけ。高さは種類ごとの目安（m） */
const FURN_H = { '机・デスク': [0.72, [0.80, 0.70, 0.55]], '椅子': [0.45, [0.42, 0.45, 0.50]], 'ソファ': [0.70, [0.55, 0.52, 0.48]], 'ベッド': [0.45, [0.85, 0.82, 0.76]],
  'ロッカー': [1.80, [0.70, 0.73, 0.76]], '収納（棚・キャビネット）': [1.80, [0.78, 0.72, 0.62]], '自販機': [1.83, [0.80, 0.30, 0.28]] };
/* 辞書で決まらなかった線のかたまりのうち、ロッカー・棚の並び（細長い四角の中に、短い辺と平行な仕切りが 28〜70cm おきに3本以上）。
 * 斜めの線（壁のハッチ）は数えない。間隔 28cm 未満は階段の段と見て入れない */
function lockerRow(c, segs) {
  if (!c || !c.b || !c.closed || (c.arcShare || 0) > 0.05) return false;
  const [x0, y0, x1, y1] = [Math.min(c.b[0], c.b[2]), Math.min(c.b[1], c.b[3]), Math.max(c.b[0], c.b[2]), Math.max(c.b[1], c.b[3])];
  const w = x1 - x0, h = y1 - y0, sh = Math.min(w, h), lg = Math.max(w, h), alongX = w >= h;
  if (sh < 0.3 || sh > 1.1 || lg < sh * 1.5 || lg > 12) return false;
  const e = 0.02, pos = new Set();
  for (const q of segs) {
    if (Math.min(q[0], q[2]) < x0 - e || Math.max(q[0], q[2]) > x1 + e || Math.min(q[1], q[3]) < y0 - e || Math.max(q[1], q[3]) > y1 + e) continue;
    const vx = Math.abs(q[2] - q[0]), vy = Math.abs(q[3] - q[1]);
    if (alongX ? (vx > 0.01 || vy < sh * 0.4) : (vy > 0.01 || vx < sh * 0.4)) continue;
    const v = alongX ? q[0] : q[1]; if (v < (alongX ? x0 : y0) + 0.05 || v > (alongX ? x1 : y1) - 0.05) continue;
    pos.add(Math.round(v * 100));
  }
  const P = [...pos].sort((a, b) => a - b), gaps = P.slice(1).map((v, k) => (v - P[k]) / 100).filter(g => g > 0.03);
  if (gaps.length < 2) return false;
  const m = gaps.slice().sort((a, b) => a - b)[gaps.length >> 1];
  return m >= 0.28 && m <= 0.7;
}
function furnBoxes(d) {
  let S = []; try { S = symList(d) || []; } catch (e) { return []; }
  const segs = (d.plan && d.plan.segs) || [], known = new Set(S.filter(s => s.furn).map(s => s.k - 10000));
  const lockers = ((d && d.furn) || []).filter((c, j) => !known.has(j) && !(c && (c.door || c.fxdup || c.sub)) && lockerRow(c, segs))
    .map(c => ({ b: c.b, h: 1.8, col: FURN_H['ロッカー'][1], name: 'ロッカー・棚（線の並びから）' }));
  return lockers.concat(S.filter(s => s.furn && s.b && (s.verdict === 'hit' || s.verdict === 'near') && FURN_H[s.category])
    .map(s => { const w = Math.abs(s.b[2] - s.b[0]), l = Math.abs(s.b[3] - s.b[1]);
      /* 棚・ロッカーと見た物でも、縦横とも 70cm 未満の小さい物は机の横の椅子などなので、低い箱にする（事務所の机の列が柱のように見えた） */
      const small = /収納|ロッカー/.test(s.category) && Math.max(w, l) < 0.7;
      return { b: s.b, h: small ? 0.45 : FURN_H[s.category][0], col: small ? FURN_H['椅子'][1] : FURN_H[s.category][1], name: small ? '椅子など' : s.category }; }));
}
/* 器具の背中（壁側）：読み取りで分かっていない器具（線の形で拾った洋便器・洗面台など）は、四角の4辺のうち、
 * いちばん近くに平行な壁の線（50cm 以上）がある辺を背中にする。前は縦横の長さだけで決めていて、半分くらい向きが逆になっていた
 * （かつ「洗面台と洋便器の方向間違えてるのもある」・2026-11-24） */
/* 便器の背中：鉢（楕円の細かい曲線）が外にはみ出している側が前、その反対が背中（三井屋：ブースの仕切りを背中の壁と見間違えていた。2026-11-24）。
 * 箱の4辺それぞれの外 30cm の帯にある短い線（20cm 未満）の数で決める。はっきりしない時は '' */
function bowlBack(x, segs) {
  const b = x.b, x0 = Math.min(b[0], b[2]), x1 = Math.max(b[0], b[2]), y0 = Math.min(b[1], b[3]), y1 = Math.max(b[1], b[3]), D = 0.3, c = { N: 0, S: 0, E: 0, W: 0 };
  for (const s of segs) { if (Math.hypot(s[2] - s[0], s[3] - s[1]) >= 0.2) continue; const mx = (s[0] + s[2]) / 2, my = (s[1] + s[3]) / 2;
    if (mx >= x0 && mx <= x1) { if (my > y1 && my <= y1 + D) c.N++; else if (my < y0 && my >= y0 - D) c.S++; }
    if (my >= y0 && my <= y1) { if (mx > x1 && mx <= x1 + D) c.E++; else if (mx < x0 && mx >= x0 - D) c.W++; } }
  const o = Object.entries(c).sort((a, b) => b[1] - a[1]);
  if (o[0][1] < 6 || o[0][1] < o[1][1] * 2) return '';
  return { N: 'S', S: 'N', E: 'W', W: 'E' }[o[0][0]];
}
function backOf(x, longSegs, segs) {
  if (x.t === 'toilet' && segs) { const bb = bowlBack(x, segs); if (bb) return bb; }
  const b = x.b, sides = { N: [b[1] < b[3] ? b[3] : b[1], 'h'], S: [Math.min(b[1], b[3]), 'h'], E: [Math.max(b[0], b[2]), 'v'], W: [Math.min(b[0], b[2]), 'v'] };
  const x0 = Math.min(b[0], b[2]), x1 = Math.max(b[0], b[2]), y0 = Math.min(b[1], b[3]), y1 = Math.max(b[1], b[3]);
  let best = '', bd = 0.35;
  for (const [sd, [v, o]] of Object.entries(sides)) {
    for (const s of longSegs) {
      if (o === 'h') { if (Math.abs(s[1] - s[3]) > 0.02) continue; const lo = Math.min(s[0], s[2]), hi = Math.max(s[0], s[2]); if (Math.min(hi, x1) - Math.max(lo, x0) < (x1 - x0) * 0.6) continue;
        const dd = sd === 'N' ? s[1] - v : v - s[1]; if (dd > -0.03 && dd < bd) { bd = dd; best = sd; } }
      else { if (Math.abs(s[0] - s[2]) > 0.02) continue; const lo = Math.min(s[1], s[3]), hi = Math.max(s[1], s[3]); if (Math.min(hi, y1) - Math.max(lo, y0) < (y1 - y0) * 0.6) continue;
        const dd = sd === 'E' ? s[0] - v : v - s[0]; if (dd > -0.03 && dd < bd) { bd = dd; best = sd; } }
    }
  }
  return best;
}

const bbOf = P => { let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity; P.forEach(([x, y]) => { if (x < a) a = x; if (x > c) c = x; if (y < b) b = y; if (y > d) d = y; }); return [a, b, c, d]; };
/* 形の中の点：真ん中の高さで横に切って、いちばん広い区間のまん中（L字・コの字で重心が外に出るため） */
export function innerPt(P) {
  const b = bbOf(P), cx = (b[0] + b[2]) / 2, cy = (b[1] + b[3]) / 2;
  if (pip(cx, cy, P)) return [cx, cy];
  let best = null;
  [0.5, 0.35, 0.65, 0.2, 0.8].forEach(t => { if (best) return; const y = b[1] + (b[3] - b[1]) * t, xs = [];
    P.forEach((a, k) => { const q = P[(k + 1) % P.length]; if ((a[1] > y) !== (q[1] > y)) xs.push(a[0] + (y - a[1]) * (q[0] - a[0]) / (q[1] - a[1])); });
    xs.sort((m, n) => m - n); for (let k = 0; k + 1 < xs.length; k += 2) if (!best || xs[k + 1] - xs[k] > best[2]) best = [(xs[k] + xs[k + 1]) / 2, y, xs[k + 1] - xs[k]]; });
  return best ? [best[0], best[1]] : [cx, cy];
}
/* 3Dに出す区画：表・表題欄・「区画ではない」・使わない図の区画と、ほかの区画をいくつも中に含む区画（図枠の内側・建物の外まわり）は出さない。
 * 前は全部の区画を床にしていたので、図枠の内側が紙いっぱいの床になっていた（かつ「おかしいところばかり」・2026-11-24） */
function shownFaces(d, sheetOff = true) {
  const F = (d.plan.faces || []).filter(f => f.poly && f.poly.length > 2), M = (d.analysis && d.analysis.marks) || {}, off = d.faceOff || {};
  /* 表の図（仕上表など）の中の区画は出さない。今の図・改修の図はどちらも出す（「全部」は全部の図、図を選んだ時はその図だけ） */
  let TB = []; if (sheetOff) { try { TB = sheetsOf(d).filter(x => x.kind === 'table' && x.box); } catch (e) { TB = []; } }
  const SM = {}; F.forEach(f => { const c = Number.isFinite(f.cx) ? [f.cx, f.cy] : f.poly[0]; if (TB.some(x => c[0] >= x.box[0] && c[0] <= x.box[2] && c[1] >= x.box[1] && c[1] <= x.box[3])) SM[f.i] = 1; });
  return F.filter(f => { const m = M[f.i] || M[String(f.i)]; if (m && m.s === 'out' && (m.type === 'title' || m.type === 'table')) return false;
    if (off[f.i] || SM[f.i]) return false; return !wrapsMany(f, F); });
}
/* 3Dに立ち上げる線：出す区画のふちの近く（60cm 以内）を通る線だけ。図の区切り・表・寸法・図枠の線は部屋から離れているので壁にしない。
 * 部屋の中に浮いている線（ふちから 15cm 以上内側。机・椅子・テーブル・棚など）も壁にしない（かつ「机と椅子は無視して良い。知りたいのは壁と床」） */
/* 器具の線は壁にしない（壁も器具も1つのレイヤーの図面＝三井屋で、洗面台が天井まで・便器から壁が立っていた。2026-11-24）：
 * 両端が器具の箱（3cm 広げた）の中の線と、器具の箱から 50cm 以内の 20cm 未満の短い線（便器の鉢などの曲線） */
export function wallSegs(segs, faces, fxBoxes = []) {
  const FXB = fxBoxes.map(b => [Math.min(b[0], b[2]), Math.min(b[1], b[3]), Math.max(b[0], b[2]), Math.max(b[1], b[3])]);
  const inB = (x, y, b, m) => x >= b[0] - m && x <= b[2] + m && y >= b[1] - m && y <= b[3] + m;
  if (FXB.length) segs = segs.filter(s => !FXB.some(b => (inB(s[0], s[1], b, 0.03) && inB(s[2], s[3], b, 0.03))
    || (Math.hypot(s[2] - s[0], s[3] - s[1]) < 0.2 && inB((s[0] + s[2]) / 2, (s[1] + s[3]) / 2, b, 0.5))));
  const C = 1, E = new Map(), key = (x, y) => x + ',' + y;
  faces.forEach((f, fi) => f.poly.forEach((a, k) => { const b = f.poly[(k + 1) % f.poly.length];
    const x0 = Math.floor((Math.min(a[0], b[0]) - 0.6) / C), x1 = Math.floor((Math.max(a[0], b[0]) + 0.6) / C), y0 = Math.floor((Math.min(a[1], b[1]) - 0.6) / C), y1 = Math.floor((Math.max(a[1], b[1]) + 0.6) / C);
    for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) { const K = key(x, y); if (!E.has(K)) E.set(K, []); E.get(K).push([a, b, fi]); } }));
  const dEdge = (x, y) => { const L = E.get(key(Math.floor(x / C), Math.floor(y / C))); if (!L) return Infinity; let m = Infinity;
    for (const [a, b] of L) { const dx = b[0] - a[0], dy = b[1] - a[1], l2 = dx * dx + dy * dy, t = l2 ? Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / l2)) : 0; const v = Math.hypot(a[0] + dx * t - x, a[1] + dy * t - y); if (v < m) m = v; } return m; };
  const BB = faces.map(f => { const xs = f.poly.map(q => q[0]), ys = f.poly.map(q => q[1]); return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]; });
  const inside = (x, y) => faces.some((f, k) => { const b = BB[k]; return x >= b[0] && x <= b[2] && y >= b[1] && y <= b[3] && pip(x, y, f.poly); });
  return segs.filter(s => { const L = Math.hypot(s[2] - s[0], s[3] - s[1]), n = Math.max(2, Math.min(40, Math.ceil(L / 0.4)));
    let near = 0, deep = 0;
    for (let k = 0; k <= n; k++) { const t = k / n, x = s[0] + (s[2] - s[0]) * t, y = s[1] + (s[3] - s[1]) * t, de = dEdge(x, y);
      if (de <= 0.6) near++; if (de > 0.15 && inside(x, y)) deep++; }
    if (near < (n + 1) * 0.6) return false;      // 部屋から離れた線（図の区切り・表・寸法・図枠）
    return deep < n + 1;                          // 全部が部屋の中に浮いている線（家具）
  });
}

/* 階段の段の線：同じ向きの線が 20〜33cm おきに5本以上、ほぼ同じ間隔で並んでいる所（かつ「階段の段の線も天井まで伸びてる」・2026-12-10）。
 * 3Dでは壁にしない。返す物：線の番号の Set */
export function stairLines(segs) {
  const out = new Set(), B = new Map();
  segs.forEach((s, i) => { const dx = s[2] - s[0], dy = s[3] - s[1], L = Math.hypot(dx, dy); if (L < 0.5 || L > 5) return;
    let a = Math.atan2(dy, dx) * 180 / Math.PI; if (a < 0) a += 180; if (a >= 180) a -= 180; const k = Math.round(a / 2) % 90;
    if (!B.has(k)) B.set(k, []); B.get(k).push(i); });
  B.forEach((ids, k) => {
    const an = k * 2 * Math.PI / 180, u = [Math.cos(an), Math.sin(an)], n = [-u[1], u[0]];
    const L = ids.map(i => { const s = segs[i], t0 = s[0] * u[0] + s[1] * u[1], t1 = s[2] * u[0] + s[3] * u[1]; return { i, lo: Math.min(t0, t1), hi: Math.max(t0, t1), o: ((s[0] + s[2]) / 2) * n[0] + ((s[1] + s[3]) / 2) * n[1] }; });
    const used = new Set();
    L.forEach(a => { if (used.has(a.i)) return;
      /* a と大きく重なる（短い方の 70% 以上）平行な線を集めて、法線方向に並べる */
      const G = L.filter(b => { const ov = Math.min(a.hi, b.hi) - Math.max(a.lo, b.lo); return ov >= 0.7 * Math.min(a.hi - a.lo, b.hi - b.lo) && Math.abs(b.o - a.o) < 6; }).sort((x, y) => x.o - y.o);
      let run = [G[0]];
      const flush = () => { if (run.length >= 5) { const g = run.slice(1).map((r, m) => r.o - run[m].o).sort((x, y) => x - y), md = g[g.length >> 1];
          if (md >= 0.2 && md <= 0.33 && g.every(v => Math.abs(v - md) <= md * 0.2)) run.forEach(r => { out.add(r.i); used.add(r.i); }); } };
      for (let m = 1; m < G.length; m++) { const gap = G[m].o - run[run.length - 1].o; if (gap < 0.01) continue;
        if (gap >= 0.18 && gap <= 0.36 && (run.length < 2 || Math.abs(gap - (run[run.length - 1].o - run[run.length - 2].o)) <= 0.07)) run.push(G[m]); else { flush(); run = [G[m]]; } }
      flush(); });
  });
  return out;
}
/* 家具の線（机・椅子・棚・ロッカー。js/lineroles.js：読み込みの時に区画をまとめるのに使っている見分け）を、3Dでは壁にせず、かたまりごとの低い箱にする
 * （かつ「机も天井まで伸びてる」・2026-12-10）。区画を探す時（占有率 50%）より緩く、線のまばらな机の天板も入れる（占有率 20%）。返す物：{ off: 線の番号の Set, boxes: [{b, h, col, name}] } */
export function furnLines3D(segs, keepBoxes = [], occ = 0.2) {
  const S = segs.map(s => [s[0], s[1], s[2], s[3], 0]);
  let F = [], K = []; try { F = furnitureLines(S, () => true, { keepBoxes, occ }); } catch (e) { F = []; }
  try { K = lockerLines(S, () => true, { keepBoxes }); } catch (e) { K = []; }
  let SW = { off: new Set(), ratio: 0 }; try { SW = singleNonWall(segs); } catch (e) { SW = { off: new Set(), ratio: 0 }; }
  const lock = new Set(K), off = new Set([...F, ...K, ...SW.off]), ids = [...off], par = new Map(ids.map(i => [i, i]));
  const fd = k => { while (par.get(k) !== k) { par.set(k, par.get(par.get(k))); k = par.get(k); } return k; };
  const ends = i => [[segs[i][0], segs[i][1]], [segs[i][2], segs[i][3]]], C = 0.5, grid = new Map();
  ids.forEach(i => ends(i).forEach(q => { const key = Math.floor(q[0] / C) + ',' + Math.floor(q[1] / C); if (!grid.has(key)) grid.set(key, []); grid.get(key).push([i, q]); }));
  ids.forEach(i => ends(i).forEach(q => { const gx = Math.floor(q[0] / C), gy = Math.floor(q[1] / C);
    for (let x = gx - 1; x <= gx + 1; x++) for (let y = gy - 1; y <= gy + 1; y++) (grid.get(x + ',' + y) || []).forEach(([j, r]) => { if (j !== i && Math.hypot(q[0] - r[0], q[1] - r[1]) <= 0.03) { const a = fd(i), b = fd(j); if (a !== b) par.set(a, b); } }); }));
  const G = new Map(); ids.forEach(i => { const r = fd(i); if (!G.has(r)) G.set(r, []); G.get(r).push(i); });
  const boxes = [];
  G.forEach(g => { let b = [Infinity, Infinity, -Infinity, -Infinity]; g.forEach(i => { const s = segs[i]; b = [Math.min(b[0], s[0], s[2]), Math.min(b[1], s[1], s[3]), Math.max(b[2], s[0], s[2]), Math.max(b[3], s[1], s[3])]; });
    const w = b[2] - b[0], h = b[3] - b[1]; if (Math.max(w, h) > 6 || g.length < 3 || w * h < 0.04 || Math.min(w, h) < 0.15) return;   // 細い物（ドアの開く線など）は箱にしない（線は壁にもしない）
    /* × の印（工事対象外など。斜めの線が2本以上交わる）は箱にしない */
    const dg = g.filter(i => { const s = segs[i], a = Math.abs(Math.atan2(s[3] - s[1], s[2] - s[0]) * 180 / Math.PI) % 90; return a > 20 && a < 70 && Math.hypot(s[2] - s[0], s[3] - s[1]) > 0.5; });
    if (dg.length >= 2) return;
    const lk = g.filter(i => lock.has(i)).length > g.length / 2;
    boxes.push(lk ? { b, h: 1.8, col: FURN_H['ロッカー'][1], name: 'ロッカー・棚（線の形から）' } : { b, h: 0.72, col: FURN_H['机・デスク'][1], name: '机・家具（線の形から）' }); });
  return { off, boxes, n: { furn: F.length, lock: K.length, single: SW.off.size, ratio: SW.ratio } };
}
/* 壁でない線（かつ「これ机だからね」・2026-12-10：長い机の列が天井までの壁になっていた）。
 * 壁は「2本線（間 6〜40cm・どちらも 90cm 以上・40cm 以上重なる）」と、両端が壁に付いた仕切り（2回までたどる）。
 * それ以外の線をつないだかたまりのうち、50cm 以上離れた別々の壁の線の間をつながない物（扉・建具枠・間仕切りではない物）は壁にしない。
 * 2本線の壁が少ない図面（1本線で描いた間取り）では何もしない。返す物：{ off: 線の番号の Set, groups: [[線の番号…]…] } */
export function singleNonWall(segs) {
  const N = segs.length, L = segs.map(s => Math.hypot(s[2] - s[0], s[3] - s[1])), C = 1, grid = new Map();
  const put = (i, gx, gy) => { const k = gx * 100003 + gy; let v = grid.get(k); if (!v) grid.set(k, v = []); v.push(i); };
  for (let i = 0; i < N; i++) { const s = segs[i]; const a = Math.floor((Math.min(s[0], s[2]) - 0.45) / C), b = Math.floor((Math.max(s[0], s[2]) + 0.45) / C), c = Math.floor((Math.min(s[1], s[3]) - 0.45) / C), d = Math.floor((Math.max(s[1], s[3]) + 0.45) / C);
    if ((b - a + 1) * (d - c + 1) > 900) continue; for (let x = a; x <= b; x++) for (let y = c; y <= d; y++) put(i, x, y); }
  const near = i => { const s = segs[i], o = new Set(), a = Math.floor(Math.min(s[0], s[2]) / C), b = Math.floor(Math.max(s[0], s[2]) / C), c = Math.floor(Math.min(s[1], s[3]) / C), d = Math.floor(Math.max(s[1], s[3]) / C);
    if ((b - a + 1) * (d - c + 1) > 900) return o; for (let x = a; x <= b; x++) for (let y = c; y <= d; y++) (grid.get(x * 100003 + y) || []).forEach(j => o.add(j)); return o; };
  const sd = (x, y, t) => { const dx = t[2] - t[0], dy = t[3] - t[1], l2 = dx * dx + dy * dy, u = l2 ? Math.max(0, Math.min(1, ((x - t[0]) * dx + (y - t[1]) * dy) / l2)) : 0; return Math.hypot(x - t[0] - u * dx, y - t[1] - u * dy); };
  const wall = new Uint8Array(N); let pairLen = 0, all = 0;
  for (let i = 0; i < N; i++) { all += L[i]; if (L[i] < 0.9) continue; const s = segs[i], ux = (s[2] - s[0]) / L[i], uy = (s[3] - s[1]) / L[i];
    for (const j of near(i)) { if (j === i || L[j] < 0.9) continue; const t = segs[j]; if (Math.abs(ux * (t[3] - t[1]) - uy * (t[2] - t[0])) / L[j] > 0.03) continue;
      const dd = Math.abs((t[0] - s[0]) * uy - (t[1] - s[1]) * ux); if (dd < 0.06 || dd > 0.40) continue;
      const t1 = (t[0] - s[0]) * ux + (t[1] - s[1]) * uy, t2 = (t[2] - s[0]) * ux + (t[3] - s[1]) * uy;
      if (Math.min(L[i], Math.max(t1, t2)) - Math.max(0, Math.min(t1, t2)) >= 0.4) { wall[i] = 1; break; } } }
  for (let i = 0; i < N; i++) if (wall[i]) pairLen += L[i];
  const ratio = all ? pairLen / all : 0;
  if (!all || ratio < 0.08 || pairLen < 8) return { off: new Set(), groups: [], ratio };
  const touch = (x, y, i) => { for (const j of near(i)) { if (j !== i && wall[j] && sd(x, y, segs[j]) <= 0.03) return j; } return -1; };
  for (let k = 0; k < 2; k++) for (let i = 0; i < N; i++) { if (wall[i]) continue; const s = segs[i]; if (touch(s[0], s[1], i) >= 0 && touch(s[2], s[3], i) >= 0) wall[i] = 2; }
  const par = Array.from({ length: N }, (_, i) => i), fd = k => { while (par[k] !== k) { par[k] = par[par[k]]; k = par[k]; } return k; };
  for (let i = 0; i < N; i++) { if (wall[i]) continue; const s = segs[i];
    for (const j of near(i)) { if (j <= i || wall[j]) continue; const t = segs[j];
      if (sd(s[0], s[1], t) <= 0.03 || sd(s[2], s[3], t) <= 0.03 || sd(t[0], t[1], s) <= 0.03 || sd(t[2], t[3], s) <= 0.03) { const a = fd(i), b = fd(j); if (a !== b) par[a] = b; } } }
  const G = new Map(); for (let i = 0; i < N; i++) { if (wall[i]) continue; const r = fd(i); if (!G.has(r)) G.set(r, []); G.get(r).push(i); }
  const off = new Set(), groups = [];
  /* 2本線の壁が近くに無い所（1本線で描いた別の図・別の棟）は、その場所では何もしない */
  const pw = []; for (let i = 0; i < N; i++) if (wall[i] === 1) pw.push([(segs[i][0] + segs[i][2]) / 2, (segs[i][1] + segs[i][3]) / 2, L[i]]);
  const pairNear = ids => { let b = [Infinity, Infinity, -Infinity, -Infinity]; ids.forEach(i => { const s = segs[i]; b = [Math.min(b[0], s[0], s[2]), Math.min(b[1], s[1], s[3]), Math.max(b[2], s[0], s[2]), Math.max(b[3], s[1], s[3])]; });
    let t = 0; pw.forEach(([x, y, l]) => { if (x >= b[0] - 2 && x <= b[2] + 2 && y >= b[1] - 2 && y <= b[3] + 2) t += l; }); return t; };
  G.forEach(ids => {
    if (pairNear(ids) < 4) return;
    { let b = [Infinity, Infinity, -Infinity, -Infinity]; ids.forEach(i => { const s = segs[i]; b = [Math.min(b[0], s[0], s[2]), Math.min(b[1], s[1], s[3]), Math.max(b[2], s[0], s[2]), Math.max(b[3], s[1], s[3])]; });
      if (Math.min(b[2] - b[0], b[3] - b[1]) >= 2.5) return; }   // 縦横とも 2.5m 以上に広がる物は部屋の壁（机の列・島は奥行 2.4m まで）
    const hits = []; ids.forEach(i => { const s = segs[i]; [[s[0], s[1]], [s[2], s[3]]].forEach(([x, y]) => { const j = touch(x, y, i); if (j >= 0) hits.push([j, x, y]); }); });
    if (hits.some((a, k) => hits.some((b, m) => m > k && a[0] !== b[0] && Math.hypot(a[1] - b[1], a[2] - b[2]) >= 0.5))) return;   // 壁と壁をつなぐ（扉・建具・間仕切り）
    ids.forEach(i => off.add(i)); groups.push(ids); });
  return { off, groups, ratio };
}
/* 高さの書いてある壁（かつ「天井まで壁が伸びてたのは結構あった」・2026-12-10。図面に「H1800」「H=890」と書いた低い仕切り・腰壁、「垂壁H300」）。
 * 文字の 60cm 以内にあって、文字の横を通る線（60cm 以上）を探し、その線と、平行で 25cm 以内に重なる相手の線・両端をふさぐ短い線を1組にする。
 * 低い仕切りは、その高さの箱にする（向きが縦横の物だけ）。垂れ壁は床から立てない。返す物：{ off: 線の番号の Set, boxes } */
export function heightWalls(segs, texts = []) {
  const off = new Set(), boxes = [];
  const T = (texts || []).map(t => ({ s: String(t.t || '').normalize('NFKC').replace(/\s/g, ''), x: +t.x, y: +t.y })).filter(t => isFinite(t.x) && isFinite(t.y));
  const len = s => Math.hypot(s[2] - s[0], s[3] - s[1]);
  const pd = (x, y, s) => { const L = len(s), ux = (s[2] - s[0]) / L, uy = (s[3] - s[1]) / L, t = (x - s[0]) * ux + (y - s[1]) * uy; return { d: Math.abs((x - s[0]) * uy - (y - s[1]) * ux), t, L, ux, uy }; };
  T.forEach(t => {
    const m = /^(垂壁|垂れ壁|下がり壁)?H[=:]?(\d{3,4})(mm)?$/i.exec(t.s); if (!m) return;
    const hang = !!m[1], h = +m[2] / 1000; if (!hang && (h < 0.3 || h > 2.4)) return; if (hang && (h < 0.1 || h > 1.5)) return;
    let best = -1, bd = 0.6;
    segs.forEach((s, i) => { if (off.has(i)) return; const q = pd(t.x, t.y, s); if (q.L < 0.6 || q.t < -0.3 || q.t > q.L + 0.3) return; if (q.d < bd) { bd = q.d; best = i; } });
    if (best < 0) return;
    const s0 = segs[best], q0 = pd(s0[0], s0[1], s0), G = [best];
    segs.forEach((s, i) => { if (i === best || off.has(i)) return; const L = len(s); if (L < 0.3) return; const ux = (s[2] - s[0]) / L, uy = (s[3] - s[1]) / L; if (Math.abs(ux * q0.uy - uy * q0.ux) > 0.03) return;
      const a = pd(s[0], s[1], s0), b = pd(s[2], s[3], s0); if (a.d > 0.25 || Math.abs(a.d - b.d) > 0.02) return;
      const ov = Math.min(q0.L, Math.max(a.t, b.t)) - Math.max(0, Math.min(a.t, b.t)); if (ov >= 0.5 * Math.min(q0.L, L)) G.push(i); });
    const ep = []; G.forEach(i => { const s = segs[i]; ep.push([s[0], s[1]], [s[2], s[3]]); });
    segs.forEach((s, i) => { if (G.includes(i) || off.has(i) || len(s) > 0.3) return; if ([[s[0], s[1]], [s[2], s[3]]].every(p => ep.some(e => Math.hypot(p[0] - e[0], p[1] - e[1]) <= 0.03))) G.push(i); });
    G.forEach(i => off.add(i));
    if (hang) return;
    const xs = [], ys = []; G.forEach(i => { const s = segs[i]; xs.push(s[0], s[2]); ys.push(s[1], s[3]); });
    const axis = Math.abs(q0.ux) < 0.035 || Math.abs(q0.uy) < 0.035; if (!axis) return;
    let b = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
    if (b[2] - b[0] < 0.06) b = [b[0] - 0.03, b[1], b[2] + 0.03, b[3]]; if (b[3] - b[1] < 0.06) b = [b[0], b[1] - 0.03, b[2], b[3] + 0.03];
    boxes.push({ b, h, col: [0.86, 0.86, 0.84], name: `低い壁（図面の H${m[2]}）` });
  });
  return { off, boxes };
}
/* ドアの付け根（蝶番）の 25cm 以内に壁の線が無いドアは、3Dに出さない（部屋の真ん中に浮いたドア。楕円の長いす・カウンターの戸を、ドアと見たもの） */
export function doorsOnWalls(doors, wsegs) {
  const C = 1, grid = new Map(); wsegs.forEach(s => { const a = Math.floor(Math.min(s[0], s[2]) / C) - 1, b = Math.floor(Math.max(s[0], s[2]) / C) + 1, c = Math.floor(Math.min(s[1], s[3]) / C) - 1, d = Math.floor(Math.max(s[1], s[3]) / C) + 1;
    if ((b - a + 1) * (d - c + 1) > 2500) return; for (let x = a; x <= b; x++) for (let y = c; y <= d; y++) { const k = x + ',' + y; if (!grid.has(k)) grid.set(k, []); grid.get(k).push(s); } });
  const dist = (x, y, t) => { const dx = t[2] - t[0], dy = t[3] - t[1], l2 = dx * dx + dy * dy, u = l2 ? Math.max(0, Math.min(1, ((x - t[0]) * dx + (y - t[1]) * dy) / l2)) : 0; return Math.hypot(x - t[0] - u * dx, y - t[1] - u * dy); };
  return doors.filter(x => { if (!x || !x.c) return true; const L = grid.get(Math.floor(x.c[0] / C) + ',' + Math.floor(x.c[1] / C)) || []; return L.some(t => dist(x.c[0], x.c[1], t) <= 0.25); });
}

export function toOld(p) {
  const d = p.drawing, plan = d.plan, ch0 = planCH(plan) || opts().ceilH;
  const SF = shownFaces(d, !p.__sheet), ids = new Set(SF.map(f => f.i));
  /* 家具の箱も、出す区画の中（ふちから 30cm 外まで）にある物だけ（表題欄・凡例の中の形を家具と見た物が建物の外に浮いていた） */
  const inSF = (x, y) => SF.some(f => pip(x, y, f.poly) || f.poly.some((A, i) => { const B = f.poly[(i + 1) % f.poly.length], dx = B[0] - A[0], dy = B[1] - A[1], L = dx * dx + dy * dy, t = L ? Math.max(0, Math.min(1, ((x - A[0]) * dx + (y - A[1]) * dy) / L)) : 0; return Math.hypot(x - A[0] - dx * t, y - A[1] - dy * t) < 0.3; }));
  const FB = furnBoxes(d).filter(o => !SF.length || inSF((o.b[0] + o.b[2]) / 2, (o.b[1] + o.b[3]) / 2));
  /* 3Dで壁にしない線：家具（低い箱にする）と階段の段。読み取り・見積もりは変えない */
  const FXB = (d.fixtures || []).filter(x => x && x.b && x.t !== 'other').map(x => [Math.min(x.b[0], x.b[2]), Math.min(x.b[1], x.b[3]), Math.max(x.b[0], x.b[2]), Math.max(x.b[1], x.b[3])]);
  const segs0 = plan.segs || [];
  let FL = { off: new Set(), boxes: [] }, ST = new Set();
  try { FL = furnLines3D(segs0, FXB); } catch (e) { console.warn('3D：家具の線を見分けられませんでした', e); }
  try { ST = stairLines(segs0); } catch (e) { console.warn('3D：階段の段を見分けられませんでした', e); }
  let HW = { off: new Set(), boxes: [] }; try { HW = heightWalls(segs0, (d.src2 && d.src2.texts) || []); } catch (e) { console.warn('3D：高さの文字を使えませんでした', e); }
  const segs1 = segs0.filter((s, i) => !FL.off.has(i) && !ST.has(i) && !HW.off.has(i));
  const FB2 = FB.concat(HW.boxes, FL.boxes.filter(o => !SF.length || inSF((o.b[0] + o.b[2]) / 2, (o.b[1] + o.b[3]) / 2)));
  const P = { segs: SF.length ? wallSegs(segs1, SF, (d.fixtures || []).filter(x => x && x.b && x.t !== 'other').map(x => x.b)) : segs1, dsegs: plan.dsegs || [], titles: plan.titles || [], furn: FB2,
    faces: plan.faces.filter(f => ids.has(f.i)).map((f, k) => ({ i: f.i, no: (f.no || k + 1), name: f.name || '', area: f.area, peri: f.peri, ch: f.ch || 0, poly: f.poly, bb: bbOf(f.poly) })) };
  /* 部屋の名前の札：前は区画の外の四角（bb）が渡っていなかったので、全部の札が座標の 0,0 に重なっていた（「受 事 区画90 イレ 袋」のように重なって読めない）。
   * 区画の中の点に置き、いくつかの区画をまとめた部屋は、いちばん広い区画に1つだけ出す */
  const big = {}; p.rooms.forEach(r => { if (r.src !== 'plan') return; let b = null; (r.faces || []).forEach(i => { const f = P.faces.find(o => o.i === i); if (f && (!b || f.area > b.area)) b = f; }); (r.faces || []).forEach(i => { big[i] = b ? b.i : i; }); });
  P.labels = P.faces.map(f => big[f.i] != null && big[f.i] !== f.i ? { skip: true } : (() => { const q = innerPt(f.poly); return { x: q[0], y: q[1] }; })());
  const M3 = new Map(masterItems().map(i => [i.id, i]));
  const rooms = p.rooms.filter(r => r.src === 'plan' && (r.faces || []).some(i => ids.has(i))).map((r, k) => ({
    id: r.id, name: r.name, plan: true, faces: (r.faces || []).filter(i => ids.has(i)), ch: Number(r.h) > 0 ? Number(r.h) : ch0,
    color: Number.isFinite(r.color) ? r.color : k, area: Number(r.area) || 0, openW: 0, ...finishes(p, r, M3)
  }));
  const places = (d.lights || []).map(x => ({ id: x.id, item: x.item, where: 'pt', p: [x.x, x.y], count: 1 }));
  (d.panels || (d.panel ? [{ id: 'P1', x: d.panel[0], y: d.panel[1] }] : [])).forEach((q, k) => places.push({ id: 'panel' + k, item: 'e-panel', where: 'pt', p: [q.x, q.y], rot: q.rot || 0, count: 1 }));
  (d.outlets || []).forEach(x => places.push({ id: x.id, item: x.item || 'e-cone', where: 'pt', p: [x.x, x.y], count: 1 }));
  (d.places || []).forEach(x => (x.where === 'pt' ? [x.p] : (x.pts || [])).forEach((q, k) => q && places.push({ id: x.id + '_' + k, item: x.item, where: 'pt', p: q, rot: x.rot || 0, count: 1 })));
  /* スイッチ：新しい画面で決めた位置（自動の物も）を置いた物として渡し、照明をそのスイッチにつなぐ（ブースの照明も外の部屋のスイッチへ） */
  const W = lightWires(p), link = {};
  W.sws.forEach(s0 => places.push({ id: 'sw_' + s0.key, item: 'e-sw1', where: 'pt', p: s0.l, count: 1 }));
  Object.entries(W.assign || {}).forEach(([lk, sk]) => { link[lk + ':0'] = 'sw_' + sk + ':0'; });
  const inReg = fixturesInRegions(d);   /* 表・表題欄の中の器具（会社のマーク・空の枠など）は3Dに出さない */
  /* 種類は図面の一覧・明細と同じ「補正後の表示」にする（保存してある生の判定のままだと、直した浴槽などが3Dでは元の種類で出ていた）。
   * 「器具ではない」「判定保留」にした物は3Dに出さない（かつ「トイレ3Dにしたらちょこちょこ浴槽になってる」・2026-11-24） */
  let TF = []; try { TF = typeFixMap(d) || []; } catch (e) { TF = []; }
  /* どの区画にも入らない器具（建物の外・図枠の余白・凡例など）は3Dに出さない（かつ「外に洗面台とか」・2026-11-24）。
   * 器具の四角の真ん中・少し内側の4隅・4辺の30cm外のどれかが区画の中にあれば出す（壁ぎわの器具は区画の形から欠けていることがあるため） */
  const FP = SF.length ? SF : (plan.faces || []).filter(f => f.poly && f.poly.length > 2);
  const FPB = FP.length ? FP.reduce((a, f) => { f.poly.forEach(q => { a[0] = Math.min(a[0], q[0]); a[1] = Math.min(a[1], q[1]); a[2] = Math.max(a[2], q[0]); a[3] = Math.max(a[3], q[1]); }); return a; }, [Infinity, Infinity, -Infinity, -Infinity]) : null;
  const inAnyFace = b => { const x0 = Math.min(b[0], b[2]), x1 = Math.max(b[0], b[2]), y0 = Math.min(b[1], b[3]), y1 = Math.max(b[1], b[3]), ix = (x1 - x0) * .2, iy = (y1 - y0) * .2;
    const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, o = 0.3;   /* 区画の形は器具の所が欠けていることがあるので、器具の4辺の 30cm 外も見る（器具の前の床） */
    const pts = [[cx, cy], [x0 + ix, y0 + iy], [x1 - ix, y0 + iy], [x1 - ix, y1 - iy], [x0 + ix, y1 - iy], [cx, y0 - o], [cx, y1 + o], [x0 - o, cy], [x1 + o, cy]];
    if (!FP.length || pts.some(q => FP.some(f => pip(q[0], q[1], f.poly)))) return true;
    /* ブースが区画になっていない図面もあるので、区画のふちから 1m 以内なら出す。それより離れた物（建物の外）だけ外す */
    const near = (px, py) => FP.some(f => f.poly.some((A, i) => { const B = f.poly[(i + 1) % f.poly.length], dx = B[0] - A[0], dy = B[1] - A[1], L = dx * dx + dy * dy, t = L ? Math.max(0, Math.min(1, ((px - A[0]) * dx + (py - A[1]) * dy) / L)) : 0; return Math.hypot(px - A[0] - dx * t, py - A[1] - dy * t) < 1; }));
    if (near(cx, cy)) return true;
    /* 部屋が取れていない所の器具（壁も器具も1つのレイヤー＝三井屋で、便所の真ん中が区画になっていない）：器具の真ん中が、出す区画全部の外まわりの四角（建物の範囲・30cm 広げた）の中なら出す */
    return !!FPB && cx >= FPB[0] - 0.3 && cx <= FPB[2] + 0.3 && cy >= FPB[1] - 0.3 && cy <= FPB[3] + 0.3; };
  const longSegs = (plan.segs || []).filter(s => Math.hypot(s[2] - s[0], s[3] - s[1]) >= 0.5);
  const fix = { fx: (d.fixtures || []).map((x, k) => ({ id: 'f' + k, t: shownFixType(TF, x, k), b: x.b, back: (x.src === 'rescue' && !x.edited && shownFixType(TF, x, k) === 'toilet' && bowlBack(x, plan.segs || [])) || x.back || backOf({ ...x, t: shownFixType(TF, x, k) }, longSegs, plan.segs || []) }))   /* 線の形で拾った便器は、鉢のある側から向きを決める */.filter((x, k) => !inReg[k] && x.t !== 'unknown' && x.t !== 'other' && inAnyFace(x.b)), doors: doorsOnWalls((d.doors || []).map(x => ({ c: x.c, m: x.m, r: x.r })), P.segs) };
  const cur = { id: '__k3d', name: p.name || '', rooms, places, win: {}, win3d: clone(d.win3d || []), openAuto: true,
    wire: { on: (d.lights || []).length > 0 || (d.outlets || []).length > 0, sw: 'e-sw1', cL: 'e-v16-2', cO: 'e-v20-2', extra: d.wireExtra ?? 10, out: (d.outlets || []).length > 0, link } };
  /* 配線の線と長さは新しい画面の計算（ブースは外の部屋のスイッチ、置いたスイッチ・つなぎ替え込み）をそのまま見せる */
  const wire = { paths: W.paths, home: W.home, sws: [], lights: [], lenL: W.lenL, lenO: W.lenO, lenH: W.lenH, circ: W.circ, autoSw: 0, nL: W.nL, nO: W.nO, panel: (d.panels || (d.panel ? [{ id: 'P1', x: d.panel[0], y: d.panel[1] }] : [])).length > 0, far: W.far, noSw: 0 };
  /* 3Dで壁にしなかった線の数（図面を送らなくても、どの決まりが効いたかを画面で見て直せるように） */
  const stats = { all: segs0.length, wall: P.segs.length, furn: (FL.n || {}).furn || 0, lock: (FL.n || {}).lock || 0, single: (FL.n || {}).single || 0, ratio: Math.round(((FL.n || {}).ratio || 0) * 100), stair: ST.size, height: HW.off.size, hboxes: HW.boxes.length, boxes: FL.boxes.length, doors: fix.doors.length, doorsAll: (d.doors || []).length };
  return { plan: P, fix, cur, wire, stats };
}

/* 図が2つ以上ある図面（1階・2階、現況・プラン など）で、1つの図だけを3Dにする：図の範囲（box＝[x0,y0,x1,y1]）の中の物だけにした案件の写しを作る。
 * 元の案件は変えない。配線の長さも、その図の中だけで数え直す */
export function sheetProject(p, sh) {
  if (!sh || !sh.box) return p;
  const [x0, y0, x1, y1] = sh.box, inB = (x, y) => x >= x0 && x <= x1 && y >= y0 && y <= y1;
  const d = p.drawing, plan = d.plan;
  const cOf = f => { if (Number.isFinite(f.cx) && Number.isFinite(f.cy)) return [f.cx, f.cy]; let x = 0, y = 0; f.poly.forEach(q => { x += q[0] / f.poly.length; y += q[1] / f.poly.length; }); return [x, y]; };
  const faces = (plan.faces || []).filter(f => f.poly && f.poly.length > 2 && inB(...cOf(f)));
  const ids = new Set(faces.map(f => f.i));
  const segIn = q => Array.isArray(q) && inB((q[0] + q[2]) / 2, (q[1] + q[3]) / 2);
  const ptIn = o => o && (Number.isFinite(o.x) ? inB(o.x, o.y) : true);
  const plan2 = { ...plan, faces, segs: (plan.segs || []).filter(segIn), dsegs: (plan.dsegs || []).filter(segIn), titles: (plan.titles || []).filter(ptIn) };
  const d2 = { ...d, plan: plan2,
    fixtures: (d.fixtures || []).filter(x => x.b && inB((x.b[0] + x.b[2]) / 2, (x.b[1] + x.b[3]) / 2)),
    doors: (d.doors || []).filter(x => !x.c || inB(x.c[0], x.c[1])),
    lights: (d.lights || []).filter(ptIn), outlets: (d.outlets || []).filter(ptIn), switches: (d.switches || []).filter(ptIn),
    panels: (d.panels || (d.panel ? [{ id: 'P1', x: d.panel[0], y: d.panel[1] }] : [])).filter(ptIn), panel: undefined,
    places: (d.places || []).map(x => x.where === 'pt' ? (x.p && inB(x.p[0], x.p[1]) ? x : null) : { ...x, pts: (x.pts || []).filter(q => q && inB(q[0], q[1])) }).filter(x => x && (x.where === 'pt' || x.pts.length)) };
  const rooms = p.rooms.map(r => r.src === 'plan' ? { ...r, faces: (r.faces || []).filter(i => ids.has(i)) } : r).filter(r => r.src !== 'plan' || r.faces.length);
  return { ...p, __sheet: true, name: [p.name, sh.title].filter(Boolean).join(' '), drawing: d2, rooms };
}

let layer = null;
/* 3Dで足した窓：面している部屋（窓の真ん中から30cm以内に辺がある区画）の「窓を寸法で入れる」に入れる。
 * 3Dから入れた窓は from3d が付いていて、3Dを閉じるたびに入れ直す（手で入れた窓はそのまま） */
export function applyWin3d(p, list) {
  const d = p.drawing; d.win3d = list;
  const plan = d.plan, near = (q, P) => P.some((a, i) => { const b = P[(i + 1) % P.length], dx = b[0] - a[0], dy = b[1] - a[1], L2 = dx * dx + dy * dy, t = L2 ? Math.max(0, Math.min(1, ((q[0] - a[0]) * dx + (q[1] - a[1]) * dy) / L2)) : 0; return Math.hypot(a[0] + t * dx - q[0], a[1] + t * dy - q[1]) < 0.3; });
  p.rooms.forEach(r => { if (Array.isArray(r.windows)) r.windows = r.windows.filter(w => !w.from3d); });
  let n = 0;
  list.forEach((w, wi) => {
    p.rooms.filter(r => r.src === 'plan').forEach(r => {
      const F = (r.faces || []).map(i => plan.faces.find(f => f.i === i)).filter(Boolean);
      if (!F.some(f => near(w.p, f.poly) || pip(w.p[0], w.p[1], f.poly))) return;
      r.windows = r.windows || []; r.windows.push({ w: Math.round(w.w * 1000), h: Math.round(w.h * 1000), n: 1, from3d: wi + 1 }); n++;
    });
  });
  return n;
}

/* 途中で失敗した時は「3Dを用意しています…」の幕を残さず、理由を出す（かつ「パソコンでこれでずっと止まってる」） */
export async function open3D(p, opt = {}) {
  try { return await open3D0(p, opt); }
  catch (e) { close3D(); throw new Error('3Dを開けませんでした：' + (e && e.message ? e.message : String(e))); }
}
async function open3D0(p0, { onClose, sheet = null, sheets = [] } = {}) {
  if (!p0.drawing || !p0.drawing.plan) throw new Error('先に図面を読み込んでください');
  const p = sheet ? sheetProject(p0, sheet) : p0;
  close3D();
  const f = document.createElement('iframe');
  f.title = '3Dで見る';
  /* 用意ができるまでは隠して、幕（3Dを用意しています）を出す。前の画面が一瞬見えないように */
  f.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;border:0;z-index:10000;background:#1c1f1a;visibility:hidden';
  const cover = document.createElement('div');
  cover.style.cssText = 'position:fixed;inset:0;z-index:10001;background:#1c1f1a;color:#e8e6df;display:flex;align-items:center;justify-content:center;font-weight:700;font-size:16px';
  cover.textContent = '3Dを用意しています…';
  document.body.appendChild(cover); cover3 = cover;
  f.src = './old/index.html?view3d=1';
  document.body.appendChild(f); layer = f;
  const W = await new Promise((res, rej) => {
    let n = 0;
    const t = setInterval(() => {
      try {
        const w = f.contentWindow;
        if (w && typeof w.KAKU_open3D === 'function' && w.eval('typeof KAKU_cat!=="undefined"&&!!KAKU_cat')) { clearInterval(t); res(w); return; }
      } catch (e) { /* 読み込み中 */ }
      if (++n > 300 || layer !== f) { clearInterval(t); rej(new Error('3Dの部品が起動しませんでした')); }
    }, 100);
  });
  const st = W.document.createElement('style');
  st.textContent = 'body>*:not(#k3d):not(script):not(style){visibility:hidden!important}';
  W.document.head.appendChild(st);
  try { W.document.documentElement.dataset.theme = document.documentElement.dataset.theme || 'dark'; } catch (e) { /* なくてよい */ }
  W.__k3 = toOld(p);
  { let gl = false; try { const c = W.document.createElement('canvas'); gl = !!(c.getContext('webgl2') || c.getContext('webgl')); } catch (e) { /* 判定できない */ }
    if (!gl) throw new Error('このブラウザでは 3D の描画（WebGL）が使えません。ブラウザの設定でハードウェア アクセラレーションをオンにして、ブラウザを再起動してください'); }
  /* 3Dの部品の中で起きたエラーも拾う（パソコンで WebGL が使えない時など） */
  let inner = null; try { W.addEventListener('error', ev => { inner = inner || (ev.error && ev.error.message) || ev.message; }); } catch (e) { /* なくてよい */ }
  W.eval('KAKU_plan=window.__k3.plan;KAKU_fix=window.__k3.fix;current=window.__k3.cur;window.KW_calc=function(){return window.__k3.wire};KAKU_open3D()');
  await new Promise(r => setTimeout(r, 300));
  if (inner) throw new Error(inner);

  f.style.visibility = 'visible'; cover.remove();
  /* 左下に小さく、3Dで壁にしなかった線の数を出す（押すと消える） */
  try { const S = W.__k3.stats; if (S) { const n = W.document.createElement('div');
    n.style.cssText = 'position:fixed;left:8px;bottom:8px;z-index:99999;background:rgba(255,255,255,.88);color:#333;font:11px/1.4 sans-serif;padding:4px 8px;border-radius:6px;max-width:70vw';
    n.textContent = `線 ${S.all}本のうち壁 ${S.wall}本／家具 ${S.furn}・棚 ${S.lock}・机など ${S.single}・階段 ${S.stair}・高さの文字 ${S.height}（箱 ${S.hboxes}）／2本線の壁 ${S.ratio}%／ドア ${S.doors}/${S.doorsAll}`;
    n.onclick = () => n.remove(); (W.document.getElementById('k3d') || W.document.body).appendChild(n); } } catch (e) { /* 出せなくても3Dは使える */ }
  const btn = W.document.querySelector('#k3d .k3close');
  /* 図を1つだけ出している時は、3Dで足した窓を元の案件に戻さない（ほかの図の窓が消えるため） */
  if (btn) { btn.textContent = '閉じる'; btn.onclick = e => { e.preventDefault(); let wins = null; if (!sheet) { try { wins = JSON.parse(W.eval('JSON.stringify(current.win3d||[])')); } catch (er) { /* 読めなければそのまま */ } } close3D(); onClose && onClose(wins); }; }
  /* 図が2つ以上ある時：上の帯に図の切り替え（押すとその図の3Dを開き直す）。印刷・PDF は、出している図だけになる */
  if (sheets.length > 1) { try {
    const top = W.document.querySelector('#k3d .k3top'), bar = W.document.createElement('div');
    bar.style.cssText = 'display:flex;gap:6px;overflow-x:auto;max-width:100%;padding:18px 0 2px;flex-basis:100%;order:9';   // 上に「高画質にしています」の字が出るので少し下げる
    const b = (label, sh) => { const x = W.document.createElement('button'); x.type = 'button'; x.textContent = label; x.className = 'k3print';
      const on = sh ? sheet && sheet.key === sh.key : !sheet; x.style.cssText = 'white-space:nowrap;' + (on ? 'outline:2px solid #e65c32' : 'opacity:.8');
      x.onclick = ev => { ev.preventDefault(); if (on) return; open3D(p0, { onClose, sheet: sh, sheets }).catch(er => { try { window.alert(er.message); } catch (e2) {} }); }; bar.appendChild(x); };
    sheets.forEach(sh => b(sh.title || '図', sh)); b('全部', null);
    if (top) { top.style.flexWrap = 'wrap'; top.appendChild(bar); }
  } catch (e) { /* 出せなくても3Dは使える */ } }
  return W;
}
let cover3 = null;
export function close3D() { if (layer) { layer.remove(); layer = null; } if (cover3) { cover3.remove(); cover3 = null; } }
