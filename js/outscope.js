/* 図面に「工事対象外」と書いてある範囲を、工事対象外の範囲（drawing.outZones）の候補にする（かつ「ビニールカーテン内は工事対象外だよー」・2026-12-09）。
 * 画面に触らない。図面の描き方の決まり：範囲に斜めの線を2本（×）引いて、中に「工事対象外」と書く。
 * なので、文字を囲む × の2本の線を探して、その端を囲む四角（辺は近くの線にそろえる）を範囲にする。× が見つからない文字は何もしない（勝手に範囲を決めない）。
 * 「※ビニルカーテン内部は工事対象外」のような注意書き（※で始まる・長い文）は範囲の印にしない。
 * 返す物：[{ poly: [[x,y]×4], label }] */
const pip = (x, y, P) => { let c = false; for (let i = 0, j = P.length - 1; i < P.length; j = i++) { const a = P[i], b = P[j]; if ((a[1] > y) !== (b[1] > y) && x < (b[0] - a[0]) * (y - a[1]) / (b[1] - a[1]) + a[0]) c = !c; } return c; };
const areaOf = P => { let s = 0; for (let i = 0, j = P.length - 1; i < P.length; j = i++) s += (P[j][0] + P[i][0]) * (P[j][1] - P[i][1]); return Math.abs(s) / 2; };
/* 2本の線が途中で交わる点（端どうしは交わりにしない） */
const meet = (a, b) => {
  const d = (a[2] - a[0]) * (b[3] - b[1]) - (a[3] - a[1]) * (b[2] - b[0]); if (Math.abs(d) < 1e-9) return null;
  const t = ((b[0] - a[0]) * (b[3] - b[1]) - (b[1] - a[1]) * (b[2] - b[0])) / d, u = ((b[0] - a[0]) * (a[3] - a[1]) - (b[1] - a[1]) * (a[2] - a[0])) / d;
  return t > 0.15 && t < 0.85 && u > 0.15 && u < 0.85 ? [a[0] + (a[2] - a[0]) * t, a[1] + (a[3] - a[1]) * t] : null;
};

export const OUT_LABEL = /工事対象外|工事範囲外|施工対象外|対象外/;

export function outScopeZones({ texts = [], segs = [], dsegs = [] } = {}) {
  const L = (texts || []).map(t => ({ s: String(t.t || '').replace(/\s/g, ''), x: +t.x, y: +t.y }))
    .filter(t => OUT_LABEL.test(t.s) && !/^※/.test(t.s) && t.s.length <= 12 && isFinite(t.x) && isFinite(t.y));
  if (!L.length) return [];
  /* 斜めの線（水平・垂直から 15° 以上傾いた、1.5〜40m の線） */
  const D = [...(dsegs || []), ...(segs || [])].filter(s => {
    if (!s) return false; const dx = s[2] - s[0], dy = s[3] - s[1], len = Math.hypot(dx, dy); if (len < 1.5 || len > 40) return false;
    const ang = Math.abs(Math.atan2(dy, dx) * 180 / Math.PI) % 90; return ang > 15 && ang < 75;
  });
  const out = [];
  for (const t of L) {
    const near = D.filter(s => t.x > Math.min(s[0], s[2]) - 0.5 && t.x < Math.max(s[0], s[2]) + 0.5 && t.y > Math.min(s[1], s[3]) - 0.5 && t.y < Math.max(s[1], s[3]) + 0.5);
    let best = null;
    for (let i = 0; i < near.length; i++) for (let j = i + 1; j < near.length; j++) {
      const a = near[i], b = near[j];
      /* 向きの違う2本（右上がりと右下がり）だけ */
      if (Math.sign((a[2] - a[0]) * (a[3] - a[1])) === Math.sign((b[2] - b[0]) * (b[3] - b[1]))) continue;
      const c = meet(a, b); if (!c) continue;
      const P = [[a[0], a[1]], [a[2], a[3]], [b[0], b[1]], [b[2], b[3]]].sort((p, q) => Math.atan2(p[1] - c[1], p[0] - c[0]) - Math.atan2(q[1] - c[1], q[0] - c[0]));
      const A = areaOf(P); if (A < 1 || A > 300 || !pip(t.x, t.y, P)) continue;
      if (!best || A < best.A) best = { P, A };
    }
    if (!best) continue;
    /* × の端は角からずれて描かれることがあるので（斜めの四角になっていた。かつ「なんで斜めなの」）、端を囲む四角にして、
     * 各辺を 0.6m 以内の平行な線（カーテン・壁）にそろえる。そろえる線が無い辺はそのまま */
    let [x0, y0, x1, y1] = [Math.min(...best.P.map(p => p[0])), Math.min(...best.P.map(p => p[1])), Math.max(...best.P.map(p => p[0])), Math.max(...best.P.map(p => p[1]))];
    const SG = segs || [], snap = (v, vert, lo, hi) => { let b = null;
      for (const q of SG) { if (!q) continue; const isV = Math.abs(q[2] - q[0]) < 0.02, isH = Math.abs(q[3] - q[1]) < 0.02; if (vert ? !isV : !isH) continue;
        const c = vert ? (q[0] + q[2]) / 2 : (q[1] + q[3]) / 2, a = vert ? Math.min(q[1], q[3]) : Math.min(q[0], q[2]), z = vert ? Math.max(q[1], q[3]) : Math.max(q[0], q[2]);
        const ov = Math.min(z, hi) - Math.max(a, lo); if (ov < (hi - lo) * 0.4) continue; const g = Math.abs(c - v); if (g <= 0.6 && (!b || g < b.g)) b = { g, c }; }
      return b ? b.c : v; };
    const nx0 = snap(x0, true, y0, y1), nx1 = snap(x1, true, y0, y1), ny0 = snap(y0, false, x0, x1), ny1 = snap(y1, false, x0, x1);
    if (nx1 - nx0 > 0.5 && ny1 - ny0 > 0.5) { x0 = nx0; x1 = nx1; y0 = ny0; y1 = ny1; }
    const P = [[x0, y0], [x1, y0], [x1, y1], [x0, y1]].map(p => [Math.round(p[0] * 1000) / 1000, Math.round(p[1] * 1000) / 1000]);
    /* 同じ範囲に文字が2つある時は1つにする */
    if (out.some(o => pip(t.x, t.y, o.poly))) continue;
    out.push({ poly: P, label: t.s });
  }
  return out;
}
