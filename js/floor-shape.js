import polygonClipping from '../vendor/polygon-clipping/polygon-clipping.mjs';
import { pip } from './lighting.js';
import { traceCells } from './openmerge.js';

const bounds = poly => poly.reduce(([l, b, r, t], [x, y]) =>
  [Math.min(l, x), Math.min(b, y), Math.max(r, x), Math.max(t, y)], [Infinity, Infinity, -Infinity, -Infinity]);
const rect = ([l, b, r, t]) => [[l, b], [r, b], [r, t], [l, t]];
const overlaps = (a, b) => a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3];
const canonical = poly => JSON.stringify(poly);
const area = rings => Math.abs(rings.reduce((total, P) =>
  total + P.reduce((a, p, i) => {
    const q = P[(i + 1) % P.length];
    return a + p[0] * q[1] - p[1] * q[0];
  }, 0) / 2, 0));

export function floorShapeOf(drawing, face) {
  const shape = drawing.floorShapes?.[face.i];
  return shape && shape.basis === canonical(face.poly) ? shape : null;
}

/* 床の輪郭と工事対象外の重なり。離れた指定は床を変えず、重なった指定は一度だけ引く。 */
export function floorScopeCoverage(drawing, faces) {
  const pair = (f) => floorShapeOf(drawing, f)?.rings || (f.poly?.length >= 3 ? [f.poly] : []);
  const boxes = faces.map(f => bounds(pair(f).flat()));
  const relevant = (drawing.outZones || []).filter(z => z.poly?.length >= 3 &&
    boxes.some(b => overlaps(b, bounds(z.poly))));
  if (!relevant.length) return { area: 0, full: false };
  const { union, intersection, difference, xor } = polygonClipping;
  try {
    const shapes = faces.map(f => pair(f).reduce((s, ring) => xor(s, [ring]), []));
    const floor = union(...shapes);
    const out = union(...relevant.map(z => [z.poly]));
    return { area: area(intersection(floor, out).flat()),
      full: floor.length > 0 && difference(floor, out).length === 0 };
  } catch {
    return null; // 不正な輪郭では完全な除外とみなさない
  }
}

export function floorPath(rings) {
  return rings.map(P => `M${P.map(([x, y]) => `${x} ${-y}`).join('L')}Z`).join('');
}

// A floor strip needs a continuous back boundary, a second parallel edge and
// a deeper wall witness. The entire open front must lead into the same floor.
function counterStrips(box, segs, barriers) {
  const strips = [];
  for (const axis of [0, 1]) {
    const depth = 1 - axis;
    const l = box[axis], r = box[axis + 2], w = r - l;
    const thick = box[depth + 2] - box[depth];
    if (w < thick || thick < 0.25 || thick > 0.85) continue;
    const bands = segs.flatMap(s => {
      if (Math.abs(s[depth] - s[depth + 2]) > 0.004) return [];
      const a = Math.min(s[axis], s[axis + 2]), b = Math.max(s[axis], s[axis + 2]);
      return a <= l && b >= r ? [{ a, b, at: (s[depth] + s[depth + 2]) / 2 }] : [];
    });
    for (const sign of [-1, 1]) {
      const back = box[depth + (sign > 0 ? 2 : 0)];
      const front = box[depth + (sign > 0 ? 0 : 2)];
      const rails = bands.filter(s => (s.at - back) * sign >= 0 && (s.at - back) * sign <= thick / 5)
        .sort((a, b) => Math.abs(a.at - back) - Math.abs(b.at - back));
      if (!rails.length) continue;
      const inner = rails[0];
      const outer = rails.find(s => (s.at - inner.at) * sign >= 0.015);
      if (!outer) continue;
      const wall = bands.find(s => (s.at - outer.at) * sign >= 0.06 &&
        (s.at - outer.at) * sign <= thick && s.a <= inner.a + 0.015 && s.b >= inner.b - 0.015);
      if (!wall) continue;
      const a = Math.max(inner.a, outer.a), b = Math.min(inner.b, outer.b);
      // Only the continuous band directly backed by the same pair of edges.
      if (l - a > thick || b - r > thick) continue;
      const low = Math.min(inner.at, front - sign * 0.06), high = Math.max(inner.at, front - sign * 0.06);
      const limits = axis === 0 ? [a, low, b, high] : [low, a, high, b];
      const point = u => axis === 0 ? [u, front - sign * 0.08] : [front - sign * 0.08, u];
      const frontPoints = [0.12, 0.27, 0.5, 0.73, 0.88].map(t => point(a + t * (b - a)));
      // A line entering the band from outside can be a partition, opening
      // jamb or finish edge. Keep any such band for review.
      const centerline = s => {
        const u = s[axis];
        if (Math.abs(u - s[axis + 2]) > 0.004 || u < l || u > r) return false;
        if (Math.abs(u - (l + r) / 2) <= 0.006) return true;
        return segs.some(edge => {
          if (Math.abs(edge[depth] - front) > 0.015 || Math.abs(edge[depth + 2] - front) > 0.015) return false;
          const L = Math.abs(edge[axis] - edge[axis + 2]);
          return L >= thick / 2 && L <= thick * 1.75 &&
            Math.abs(u - (edge[axis] + edge[axis + 2]) / 2) <= 0.006;
        });
      };
      const intrusion = [...segs, ...barriers.filter(s => !centerline(s))].some(s => {
        const u = s[axis], v = s[axis + 2], p = s[depth], q = s[depth + 2];
        if (Math.max(u, v) <= a + 0.012 || Math.min(u, v) >= b - 0.012) return false;
        if (Math.max(p, q) <= low + 0.012 || Math.min(p, q) >= high - 0.012) return false;
        if (Math.abs(p - q) < 0.004 && Math.min(u, v) <= a + 0.02 && Math.max(u, v) >= b - 0.02) return true;
        return (Math.min(p, q) < low - 0.018 || Math.max(p, q) > high + 0.018) &&
          Math.min(u, v) > a + 0.02 && Math.max(u, v) < b - 0.02;
      });
      strips.push({ limits, frontPoints, intrusion });
    }
  }
  return strips;
}

// Raster traces can include several shells and holes. Interpret them with
// the same even-odd rule as the highlight.
export function clipAddedFloor(base, traced, neighbors) {
  const { union, intersection, difference } = polygonClipping;
  try {
    let raster = [];
    for (const ring of traced) {
      const polygon = [ring];
      raster = union(difference(raster, polygon), difference(polygon, raster));
    }
    const original = union([base]);
    if (!original.length || !raster.length) return null;
    const proposed = difference(raster, original);
    if (!proposed.length) return null;
    const occupied = neighbors.length ? union(...neighbors.map(poly => [poly])) : [];
    // Keep the existing outline when no additional floor crossed a boundary.
    if (!intersection(proposed, occupied).length) return undefined;
    const added = difference(proposed, occupied);
    if (!added.length) return null;
    const rings = union(original, added).flat();
    const total = area(rings);
    const addedArea = area(added.flat());
    if (!Number.isFinite(total) || !Number.isFinite(addedArea) || addedArea <= 0) return null;
    return { rings, area: total, added: addedArea };
  } catch (error) {
    // A failed boolean operation must leave the original face in use.
    console.warn('追加床の境界を確定できませんでした', error);
    return null;
  }
}

function makeFloor(face, strips, others) {
  const polygons = [face.poly, ...strips.map(rect)];
  const [l, b, r, t] = bounds(polygons.flat());
  const cs = 0.01, x0 = Math.floor(l / cs) * cs, y0 = Math.floor(b / cs) * cs;
  const W = Math.ceil((r - x0) / cs), H = Math.ceil((t - y0) / cs);
  if (W * H > 2e6) return null;
  const mask = new Uint8Array(W * H), base = new Uint8Array(W * H);
  const competing = others.filter(f => overlaps(f.bounds, [l, b, r, t]));
  let added = 0;
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
    const x = x0 + (i + 0.5) * cs, y = y0 + (j + 0.5) * cs, k = j * W + i;
    if (pip(x, y, face.poly)) { mask[k] = base[k] = 1; continue; }
    if (strips.some(([a, b, c, d]) => x > a + cs / 2 && x < c - cs / 2 && y > b + cs / 2 && y < d - cs / 2) &&
        !competing.some(f => pip(x, y, f.poly))) mask[k] = 2;
  }
  // Retain only cells reachable through the newly opened floor band from the
  // existing floor; do not turn an isolated rectangle into a floor island.
  const queue = [];
  for (let k = 0; k < base.length; k++) if (base[k]) queue.push(k);
  for (let n = 0; n < queue.length; n++) {
    const k = queue[n], i = k % W;
    for (const j of [i ? k - 1 : -1, i < W - 1 ? k + 1 : -1, k - W, k + W]) {
      if (mask[j] !== 2) continue;
      mask[j] = 1;
      added++;
      queue.push(j);
    }
  }
  if (!added) return null;
  const rings = traceCells((i, j) => i >= 0 && j >= 0 && i < W && j < H && mask[j * W + i] === 1, W, H, x0, y0, cs, true);
  const clipped = clipAddedFloor(face.poly, rings, competing.map(f => f.poly));
  if (clipped === null) return null;
  const outline = clipped ?? { rings, area: area(rings), added: added * cs ** 2 };
  return { basis: canonical(face.poly), ...outline };
}

// Propose the uncovered space near a recognized object only when floor
// exists on opposite sides. Ambiguous bands never change the floor mask.
function reviewAround(box, faces, excluded) {
  const [a, b, c, d] = box;
  const reach = Math.min(c - a, d - b) / 2;
  if (!(reach > 0)) return [];
  const limits = [a - reach, b - reach, c + reach, d + reach];
  const local = faces.filter(f => f.area < 200 && overlaps(f.bounds, limits));
  const at = (x, y) => local.find(f => pip(x, y, f.poly));
  const cs = 0.04, [x0, y0, x1, y1] = limits;
  const W = Math.ceil((x1 - x0) / cs), H = Math.ceil((y1 - y0) / cs);
  if (!local.length || W * H > 16000) return [];
  const mask = new Uint8Array(W * H);
  const search = (x, y, dx, dy) => {
    for (let r = cs; r <= reach; r += cs) {
      const found = at(x + r * dx, y + r * dy);
      if (found) return !excluded[found.i];
    }
    return false;
  };
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
    const x = x0 + (i + 0.5) * cs, y = y0 + (j + 0.5) * cs;
    if (at(x, y)) continue;
    if ((search(x, y, 1, 0) && search(x, y, -1, 0)) ||
        (search(x, y, 0, 1) && search(x, y, 0, -1))) mask[j * W + i] = 1;
  }
  return traceCells((i, j) => i >= 0 && j >= 0 && i < W && j < H && mask[j * W + i], W, H, x0, y0, cs, true);
}

export function recognizeFloor({ faces, fixtures, furniture = [], segs, barriers = [], openings = {}, texts = [], excluded = {} }) {
  const F = faces.filter(f => f.poly?.length >= 3).map(f => ({ ...f, bounds: bounds(f.poly) }));
  const shapes = {}, candidates = [], justified = new Map();
  const cues = texts.filter(t => /床.*(?:塗分|見切|仕上.*境)|段差|シャフト|^(?:PS|EPS|DS)$/i.test(String(t.t).normalize('NFKC')));
  const doors = Object.values(openings).flat().filter(o => o.ty === 'd').map(o => bounds([o.a, o.b]));
  const protectedBand = ([l, b, r, t]) =>
    cues.some(q => l <= q.x && q.x <= r && b <= q.y && q.y <= t) ||
    doors.some(([a, c, d, e]) => a <= r && d >= l && c <= t && e >= b);
  const rejected = b => F.some(f => excluded[f.i] && overlaps(f.bounds, b) &&
    pip((b[0] + b[2]) / 2, (b[1] + b[3]) / 2, f.poly));
  for (const { t, b } of fixtures) {
    if (!b || !['counter', 'urinal', 'slop', 'sink'].includes(t) || rejected(b)) continue;
    const strips = t === 'counter' ? counterStrips(b, segs, barriers) : [];
    let accepted = false;
    for (const { limits, frontPoints, intrusion } of strips) {
      const F0 = F.filter(f => frontPoints.some(p => pip(...p, f.poly)));
      const receiver = F0.length === 1 && F0[0];
      if (!receiver || excluded[receiver.i] || intrusion || protectedBand(limits) || rejected(limits) ||
          !frontPoints.every(p => pip(...p, receiver.poly))) continue;
      const competition = F.some(f => f.i !== receiver.i && overlaps(f.bounds, limits));
      if (competition) continue;
      if (!justified.has(receiver)) justified.set(receiver, []);
      justified.get(receiver).push(limits);
      accepted = true;
      break;
    }
    if (!accepted) candidates.push(...reviewAround(b, F, excluded));
  }
  // Furniture outlines are review evidence, never a floor boundary by themselves.
  for (const f of furniture) {
    if (!f.b || rejected(f.b)) continue;
    candidates.push(...reviewAround(f.b, F, excluded));
  }
  const entries = [...justified];
  for (const [f, strips] of entries) {
    if (entries.some(([other, bands]) => other !== f && bands.some(b => strips.some(s => overlaps(b, s))))) continue;
    const shape = makeFloor(f, strips, F.filter(o => o.i !== f.i));
    if (shape) shapes[f.i] = shape;
  }
  return { shapes, candidates };
}
