/* CAD から出した PDF の図面を、中の線と文字のまま読む（かつ「おすすめの順番で進めて」・2026-12-07）。
 * PDF.js で1ページの線（描いた線・塗った形のふち）と文字（中身・位置・大きさ・向き）を取り出し、
 * 縮尺（1/100 など）で実寸の mm に直して DXF の文字にする。あとは DXF と同じ読み取りに渡す（区画・器具・開口は今の決まりのまま）。
 * スキャンした PDF（中身が写真）は線が無いので、今まで通り下に敷いてなぞる。 */

const PT_MM = 25.4 / 72;                     // PDF の1ポイント＝用紙の mm
const SCALES = [10, 20, 30, 50, 60, 100, 150, 200, 250, 300, 400, 500, 600, 1000];

async function pdfLib() {
  const base = new URL('../vendor/pdfjs/', import.meta.url).href;
  const lib = window.pdfjsLib || (window.pdfjsLib = await import(base + 'pdf.min.mjs'));
  lib.GlobalWorkerOptions.workerSrc = base + 'pdf.worker.min.mjs';
  return { lib, base };
}

const mul = (m, n) => [m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1], m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3], m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5]];
const app = (m, x, y) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];

/* 3次曲線が円の一部か（両端と真ん中を通る円に、1/4・3/4 の点も乗るか）。乗れば {x,y,r,a0,sw}（sw は反時計回りの角度） */
function bezArc(P) {
  const B = t => { const u = 1 - t; return [u * u * u * P[0][0] + 3 * u * u * t * P[1][0] + 3 * u * t * t * P[2][0] + t * t * t * P[3][0], u * u * u * P[0][1] + 3 * u * u * t * P[1][1] + 3 * u * t * t * P[2][1] + t * t * t * P[3][1]]; };
  const a = P[0], b = B(.5), c = P[3];
  const d = 2 * (a[0] * (b[1] - c[1]) + b[0] * (c[1] - a[1]) + c[0] * (a[1] - b[1]));
  if (Math.abs(d) < 1e-9) return null;
  const s = v => v[0] * v[0] + v[1] * v[1];
  const x = (s(a) * (b[1] - c[1]) + s(b) * (c[1] - a[1]) + s(c) * (a[1] - b[1])) / d, y = (s(a) * (c[0] - b[0]) + s(b) * (a[0] - c[0]) + s(c) * (b[0] - a[0])) / d;
  const r = Math.hypot(a[0] - x, a[1] - y);
  if (!(r > 0) || [.25, .75].some(t => { const q = B(t); return Math.abs(Math.hypot(q[0] - x, q[1] - y) - r) > Math.max(r * .01, 1e-3); })) return null;
  const ang = q => Math.atan2(q[1] - y, q[0] - x);
  let a0 = ang(a), am = ang(b), a1 = ang(c);
  const norm = v => ((v % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
  let sw = norm(a1 - a0); const mid = norm(am - a0);
  if (mid > sw) { sw = sw - 2 * Math.PI; }                     // 時計回り
  if (Math.abs(sw) > 1.9) return null;                          // 1つの3次曲線で円の 1/4 程度まで
  return { x, y, r, a0, sw };
}

/* 道の命令（PDF.js の DrawOPS：0 移る・1 線・2 3次曲線・3 2次曲線・4 閉じる）を線分と円弧にする。
 * 円の一部の曲線は円弧のまま（ドアの開き・便器・丸の見分けに使う）、ほかの曲線は8つに折る */
function pathSegs(data, m, out, arcs) {
  let cx = 0, cy = 0, sx = 0, sy = 0, i = 0, run = null;
  const end = () => { if (run) { arcs.push(run); run = null; } };
  const add = (x, y) => { const a = app(m, cx, cy), b = app(m, x, y); if (a[0] !== b[0] || a[1] !== b[1]) out.push([a[0], a[1], b[0], b[1]]); cx = x; cy = y; };
  while (i < data.length) {
    const op = data[i++];
    if (op === 0) { end(); cx = sx = data[i++]; cy = sy = data[i++]; }
    else if (op === 1) { end(); add(data[i++], data[i++]); }
    else if (op === 2 || op === 3) {
      const p = op === 2 ? [data[i++], data[i++], data[i++], data[i++], data[i++], data[i++]] : [data[i++], data[i++], data[i++], data[i++]];
      const x0 = cx, y0 = cy;
      const P = op === 2 ? [[x0, y0], [p[0], p[1]], [p[2], p[3]], [p[4], p[5]]] : [[x0, y0], [x0 + 2 / 3 * (p[0] - x0), y0 + 2 / 3 * (p[1] - y0)], [p[2] + 2 / 3 * (p[0] - p[2]), p[3] + 2 / 3 * (p[1] - p[3])], [p[2], p[3]]];
      const arc = bezArc(P.map(q => app(m, q[0], q[1])));
      if (arc) {
        const tol = Math.max(arc.r * .01, 1e-3);
        if (run && Math.hypot(run.x - arc.x, run.y - arc.y) < tol && Math.abs(run.r - arc.r) < tol && Math.sign(run.sw) === Math.sign(arc.sw)
          && Math.abs(Math.atan2(Math.sin(run.a0 + run.sw - arc.a0), Math.cos(run.a0 + run.sw - arc.a0))) < .02) run.sw += arc.sw;
        else { end(); run = { ...arc }; }
        cx = P[3][0]; cy = P[3][1];
      } else {
        end();
        for (let k = 1; k <= 8; k++) {
          const t = k / 8, u = 1 - t;
          add(u * u * u * P[0][0] + 3 * u * u * t * P[1][0] + 3 * u * t * t * P[2][0] + t * t * t * P[3][0], u * u * u * P[0][1] + 3 * u * u * t * P[1][1] + 3 * u * t * t * P[2][1] + t * t * t * P[3][1]);
        }
      }
    } else if (op === 4) { end(); add(sx, sy); }
    else break;                                 // 知らない命令はそこで止める
  }
  end();
}

/* 1ページの線と文字（用紙のポイント・y は上向き） */
export async function pdfVectors(file, page = 1) {
  const { lib, base } = await pdfLib();
  const doc = await lib.getDocument({ data: new Uint8Array(await file.arrayBuffer()), isEvalSupported: false, cMapUrl: base + 'cmaps/', cMapPacked: true }).promise;
  const pg = await doc.getPage(Math.min(Math.max(1, page), doc.numPages));
  const ol = await pg.getOperatorList(), vp = pg.getViewport({ scale: 1 }), pageA = vp.width * vp.height;
  const O = lib.OPS, segs = [], arcs = [], st = [];
  let m = [1, 0, 0, 1, 0, 0], g = { col: 7, dash: false, lw: 1 };
  const rgb = (r, gg, b) => { const c = [r, gg, b].map(v => (v > 1 ? v / 255 : v)); const mx = Math.max(...c), mn = Math.min(...c);
    if (mx - mn < .15) return mx > .85 ? 7 : mx > .45 ? 8 : 7; const h = c.indexOf(mx); return h === 0 ? 1 : h === 1 ? 3 : 5; };
  for (let k = 0; k < ol.fnArray.length; k++) {
    const fn = ol.fnArray[k], a = ol.argsArray[k];
    if (fn === O.save) st.push([m, g]);
    else if (fn === O.restore) { const s = st.pop(); if (s) [m, g] = s; }
    else if (fn === O.transform) m = mul(m, a);
    else if (fn === O.paintFormXObjectBegin) { st.push([m, g]); if (a && a[0]) m = mul(m, a[0]); }
    else if (fn === O.paintFormXObjectEnd) { const s = st.pop(); if (s) [m, g] = s; }
    else if (fn === O.setStrokeRGBColor) {               // 新しい PDF.js は "#rrggbb" の1つ、古い物は数3つ
      const h = typeof a[0] === 'string' && /^#[0-9a-f]{6}$/i.test(a[0]) ? a[0] : null;
      g = { ...g, col: h ? rgb(parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)) : rgb(+a[0] || 0, +a[1] || 0, +a[2] || 0) };
    }
    else if (fn === O.setLineWidth) g = { ...g, lw: a[0] };
    else if (fn === O.setDash) g = { ...g, dash: !!(a && a[0] && a[0].length) };
    else if (fn === O.constructPath) {
      const draw = a[0], data = Array.isArray(a[1]) ? a[1][0] : a[1];
      if (!data || draw === O.endPath) continue;                  // 描かない道（切り抜き）は使わない
      const filled = draw === O.fill || draw === O.eoFill;           // 塗るだけ
      const out = [], ar = []; pathSegs(data, m, out, ar);
      if (filled && out.length) {                                  // 紙いっぱいの塗り（背景）は使わない
        let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity; out.forEach(q => { x0 = Math.min(x0, q[0], q[2]); x1 = Math.max(x1, q[0], q[2]); y0 = Math.min(y0, q[1], q[3]); y1 = Math.max(y1, q[1], q[3]); });
        if ((x1 - x0) * (y1 - y0) > pageA * .25) continue;
      }
      /* 線の種類＝色・線の太さ（用紙で 0.1mm ごと）・点線。PDF にはレイヤーが無いので、これで線のまとまりを分ける */
      const w = Math.round(Math.max(g.lw * Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2])), 0) * PT_MM * 10);
      const ly = filled ? 'PDF_FILL' : `PDF_C${g.col}_W${w}${g.dash ? '_DASH' : ''}`;
      out.forEach(s => segs.push([...s, ly, g.dash])); ar.forEach(c => arcs.push({ ...c, ly, dash: g.dash }));
    }
  }
  const tc = await pg.getTextContent();
  const texts = tc.items.filter(it => it.str && it.str.trim()).map(it => { const t = it.transform; return { t: it.str.trim(), x: t[4], y: t[5], h: Math.hypot(t[2], t[3]) || it.height || 0, ang: Math.atan2(t[1], t[0]) * 180 / Math.PI }; });
  return { segs, arcs, texts, pages: doc.numPages, paper: [vp.width * PT_MM, vp.height * PT_MM] };
}

/* 図面の中の「1/100」「S=1:50」などから縮尺を決める（いちばん多い物。無ければ null） */
export function pdfScale(texts) {
  const n = {};
  texts.forEach(({ t }) => { const s = t.normalize('NFKC'); const re = /(?:^|[^\d./:])1\s*[/:]\s*(\d{2,4})(?![\d./:])/g; let r;   // 日付（2026/1/20）の中の 1/20 は数えない
    while ((r = re.exec(s))) { const v = +r[1]; if (SCALES.includes(v)) n[v] = (n[v] || 0) + 1; } });
  const k = Object.keys(n).sort((a, b) => n[b] - n[a] || Math.abs(a - 100) - Math.abs(b - 100))[0];   // 同じ数なら 1/100 に近い方
  return k ? +k : null;
}

/* 線と文字を、縮尺 1/N の実寸（mm）の DXF の文字にする */
export function vectorsToDxf(v, N) {
  const k = PT_MM * N, f = x => (Math.round(x * k * 1000) / 1000).toString(), L = [];
  const p = (c, x) => L.push(String(c), String(x));
  p(0, 'SECTION'); p(2, 'HEADER'); p(9, '$INSUNITS'); p(70, 4); p(0, 'ENDSEC');
  p(0, 'SECTION'); p(2, 'ENTITIES');
  const seen = new Set();
  v.segs.forEach(s => {
    const key = [s[0], s[1], s[2], s[3]].map(x => Math.round(x * 100)).join(','), rev = [s[2], s[3], s[0], s[1]].map(x => Math.round(x * 100)).join(',');
    if (seen.has(key) || seen.has(rev)) return; seen.add(key);            // 線と塗りで同じふちを二重にしない
    p(0, 'LINE'); p(8, s[4]); if (s[5]) p(6, 'DASHED'); p(10, f(s[0])); p(20, f(s[1])); p(11, f(s[2])); p(21, f(s[3]));
  });
  const deg = r => Math.round(r * 180 / Math.PI * 1000) / 1000;
  const seenA = new Set();
  (v.arcs || []).forEach(c => {
    const ak = [c.x, c.y, c.r].map(x => Math.round(x * 100)).join(',') + ',' + Math.round((c.sw > 0 ? c.a0 : c.a0 + c.sw) * 100) + ',' + Math.round(Math.abs(c.sw) * 100);
    if (seenA.has(ak)) return; seenA.add(ak);                            // 塗りと線で同じ円弧を二重にしない
    if (Math.abs(c.sw) > 2 * Math.PI - .02) { p(0, 'CIRCLE'); p(8, c.ly); p(10, f(c.x)); p(20, f(c.y)); p(40, f(c.r)); return; }
    const s0 = c.sw > 0 ? c.a0 : c.a0 + c.sw, s1 = s0 + Math.abs(c.sw);   // DXF の円弧は反時計回り
    p(0, 'ARC'); p(8, c.ly); if (c.dash) p(6, 'DASHED'); p(10, f(c.x)); p(20, f(c.y)); p(40, f(c.r)); p(50, deg(s0)); p(51, deg(s1));
  });
  v.texts.forEach(t => { p(0, 'TEXT'); p(8, 'PDF_TEXT'); p(10, f(t.x)); p(20, f(t.y)); p(40, f(t.h || 2)); p(1, t.t.replace(/[\r\n]+/g, ' ')); if (Math.abs(t.ang) > .5) p(50, (Math.round(t.ang * 100) / 100).toString()); });
  p(0, 'ENDSEC'); p(0, 'EOF');
  return L.join('\n') + '\n';
}

/* 線が少ない PDF（スキャン・写真）は線として読まない */
export const isVectorPdf = v => v && v.segs.length >= 50;

export { SCALES as PDF_SCALES };
