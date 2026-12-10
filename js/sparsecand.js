/* 疎な小記号の候補化（Manus吸収・第1弾、2026-12-06）
 * --------------------------------------------------------------------
 * 現況図のように疎に描かれた小記号は、家具検出（js/furndetect.js）の候補形成を
 * すり抜ける。日本モウルド（sample4・上側シート＝現況図）で村中さんが確認した
 * 2件が実例で、落ち方は2通りあった（実測：work/manuscmp/probe_sparse*.mjs）：
 *   - 洗面台 490×500（SYM-00035）：輪郭が破線（plan.dsegs）で描かれていて、
 *     実線プール（plan.segs）に輪郭そのものが無い。
 *   - 流し台 505×1200（SYM-00033）：輪郭は実線だが、底辺が長いカウンター線の
 *     一区間と共有され、角の端点一致で周りの線と1つの巨大な成分（1011本）に
 *     合体し、家具検出の「400本超は捨てる」上限で丸ごと落ちる。
 * どちらも「閉じた輪郭」は線プール（実線＋破線）の中に実在する。そこで、
 * 線を長さで絞って輪郭化（js/polygonize.js）し、閉じた輪のうち寸法の帯に
 * 入る物だけを、家具側の候補として足す。対象は村中さん確認済みの2パターン
 * （洗面台 490×500 級・流し台 505×1200 級）に絞る。
 *
 * 判定は要確認止まり：辞書の形判定はせず、js/symdict.js の classifyCluster が
 * sparse の印を見て「類似・洗面器／流し台（上限つき）」を返す。確認リストでは
 * 状態も「要確認」に落とす（js/review.js）。自動決着（過去の判定・型の伝播）の
 * 対象からも外してある（js/project.js）。採用するかどうかは人が決める。
 *
 * 誤爆を抑える材料：
 *   - 閉じた輪であること（輪郭化で面になっている）
 *   - 外形が帯に入り、面の面積が外形面積の9割以上（同じ外形の変な形を落とす）
 *   - 輪の内側に線が1本以上ある（空の四角＝柱・表のセルを落とす）
 *   - 既にある器具・家具候補と重なる物は出さない（二重に数えない）
 * 座標はメートル、寸法は mm。scale は辞書判定と同じ寸法の自動補正（実寸＝raw/scale）。
 *
 * 第2弾（2026-12-07、Manus吸収・村中さん確認済み11件のうち10件）：エアコン7・
 * モニター3。文字が根拠で、帯に入る輪の近くに決め手の文字（「AC」／「モニター」）
 * がある時だけ出す（text）。文字は候補の中心から文字の基準点までの距離で測る
 * （実測：AC 0.09〜0.14m・モニター 0.09〜0.57m）。モニターは輪の内側に線が無い
 * （ただの四角）ため innerMin: 0 で、代わりに面積の帯を狭くしてある。
 * 棚1件は入れていない：対象の輪が外からの曲線に横切られて寄せ集めに吸われ、
 * 帯に当たらないため（BANDS の注記参照）。100×100 の4件（村中さん「不明。
 * ただし洗面ではない」）はどの帯にも入らないので候補化しない（否定の決まりは
 * js/symdict.js 側）。
 */

import { polygonizeFaces } from './polygonize.js';

const MAX_SEG = 2.2;      /* 輪郭化に使う線の長さ上限（m）。壁の長線を材料にしない */
const FILL_MIN = 0.9;     /* 面の面積 ÷ 外形の面積の下限 */
const VERT_MAX = 16;      /* 輪の頂点数の上限（角＋辺の上の結節点だけの四角形に絞る） */
const AREA_MIN = 0.15, AREA_MAX = 0.85;   /* 面積（㎡）の sanity 帯（帯に area が無い時の既定） */
/* 寸法の帯（mm・実寸）。実測：洗面台 490×502、流し台 505×1200。
 * text：決め手の文字（候補の中心から文字の基準点まで maxD m 以内にあること）。
 * innerMin：輪の内側の線の本数の下限（既定1。ただの四角の物は 0）。
 * area：面の面積の帯（㎡。既定は AREA_MIN〜AREA_MAX）。 */
const BANDS = [
  { kind: 'basin', short: [450, 545], long: [450, 575], ratioMax: 1.3 },
  { kind: 'sink', short: [460, 555], long: [1080, 1320], ratioMin: 1.9 },
  /* 第2弾（2026-12-07、Manus吸収）。実測：壁掛けAC 200〜250×800（対角線1本）・
   * 800×1000型AC（対角線2本）・モニター 50×727／50×1200（ただの四角） */
  { kind: 'ac-wall', short: [180, 270], long: [750, 850], ratioMin: 2.9, text: { re: /^AC$/, maxD: 0.20 } },
  { kind: 'ac-big', short: [750, 850], long: [950, 1050], ratioMin: 1.1, text: { re: /^AC$/, maxD: 0.20 } },
  { kind: 'monitor', short: [40, 60], long: [700, 1250], text: { re: /モニター/, maxD: 0.65 }, innerMin: 0, area: [0.03, 0.08] },
  /* 棚（1200×300）は入れていない：対象 SYM-00034 の輪は外から来た曲線（弧）に
   * 横切られていて頂点36・占有率0.88で、上の面（0.81×0.14）と辺を共有して
   * 1.2×0.43 の寄せ集めに吸われ、帯に当たらない。面の貼り合わせを変えるか
   * 辺から四角を直接探す別の仕組みが要るため、今回は見送り（記録：ADOPT3）。
   * なお帯だけ入れて試した時は下側シートの 300×1200 が1件出たが、対象は
   * 拾えなかったため帯ごと外した */
];
/* 面の貼り合わせの上限は帯の外形から決める（第1弾の値 1.33m・0.56m・0.85㎡を下限に。
 * 800×1000型ACは対角線で4つの三角に割れるため、貼り合わせた短辺 0.80m が要る） */
const MERGE_LONG = Math.max(1.33, ...BANDS.map(b => b.long[1] / 1000));
const MERGE_SHORT = Math.max(0.56, ...BANDS.map(b => b.short[1] / 1000));
const MERGE_AREA = Math.max(AREA_MAX, ...BANDS.map(b => (b.area ? b.area[1] : AREA_MAX)));

const q3 = v => Math.round(v * 1000) / 1000;
const shoe = P => { let a = 0; for (let i = 0, j = P.length - 1; i < P.length; j = i++) a += (P[j][0] + P[i][0]) * (P[j][1] - P[i][1]); return a / 2; };

/* 仕切り線で割れた面を、帯の外形に収まる範囲でだけ貼り合わせる。
 * 洗面台の仕切り線のように、記号の内側の線が輪郭の辺から辺まで届くと、
 * 輪郭化では記号が2つの面に割れる（実測：490×500 が 420×500＋70×500 に）。
 * 辺を共有する面同士を、外形が帯の上限（MERGE_LONG・MERGE_SHORT・MERGE_AREA。
 * 帯の外形から決める。第1弾の 1.33m・0.56m・0.85㎡が下限）を超えない範囲で
 * union-find で寄せ、寄せた組を1つの輪として扱う。
 * 部屋のように大きな面の連なりは上限ですぐ止まる */
function mergeFaces(faces) {
  const n = faces.length;
  const par = new Int32Array(n); for (let i = 0; i < n; i++) par[i] = i;
  const find = a => { while (par[a] !== a) { par[a] = par[par[a]]; a = par[a]; } return a; };
  const boxOf = f => {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const p of f.poly) { x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); y0 = Math.min(y0, p[1]); y1 = Math.max(y1, p[1]); }
    return [x0, y0, x1, y1];
  };
  const gross = f => f.area + ((f.holes || []).reduce((t, H) => t + Math.abs(shoe(H)), 0));
  const groups = new Map();
  faces.forEach((f, i) => groups.set(i, { b: boxOf(f), area: gross(f), verts: f.poly.length, members: 1 }));
  const edgeMap = new Map();
  faces.forEach((f, i) => {
    const P = f.poly;
    for (let k = 0; k < P.length; k++) {
      const a = P[k], b = P[(k + 1) % P.length];
      const ka = `${Math.round(a[0] * 1000)},${Math.round(a[1] * 1000)}`, kb = `${Math.round(b[0] * 1000)},${Math.round(b[1] * 1000)}`;
      const key = ka < kb ? ka + '|' + kb : kb + '|' + ka;
      let arr = edgeMap.get(key); if (!arr) { arr = []; edgeMap.set(key, arr); }
      arr.push(i);
    }
  });
  for (const arr of edgeMap.values()) {
    for (let x = 0; x < arr.length; x++) for (let y = x + 1; y < arr.length; y++) {
      let ra = find(arr[x]), rb = find(arr[y]);
      if (ra === rb) continue;
      const ga = groups.get(ra), gb = groups.get(rb);
      const b = [Math.min(ga.b[0], gb.b[0]), Math.min(ga.b[1], gb.b[1]), Math.max(ga.b[2], gb.b[2]), Math.max(ga.b[3], gb.b[3])];
      const w = b[2] - b[0], h = b[3] - b[1], area = ga.area + gb.area;
      if (Math.max(w, h) > MERGE_LONG || Math.min(w, h) > MERGE_SHORT || area > MERGE_AREA) continue;
      par[rb] = ra;
      groups.set(ra, { b, area, verts: ga.verts + gb.verts, members: ga.members + gb.members });
      groups.delete(rb);
    }
  }
  /* 寄せ集めに吸われた面も、単独の輪として残す（kaku_generation・2026-12-07）。
   * 寄せ集めだけを返すと、隣の面と辺を共有する本物の輪郭（例：並んだモニター
   * 50×727）が帯の外の大きさになって消えていた。単独の面を先に評価し、採った
   * 候補は boxes に入るので、同じ所の寄せ集めとは二重にならない */
  const out = [...groups.values()];
  faces.forEach((f, i) => { const g = groups.get(find(i)); if (g && g.members > 1) out.push({ b: boxOf(f), area: gross(f), verts: f.poly.length, members: 1 }); });
  return out;
}

/* segs / dsegs: [[x1,y1,x2,y2], ...]（m）。fixtures / furn: [{ b }]（既にある物）。
 * texts: [{ t, x, y }]（文字の基準点。帯に text がある物だけ決め手の文字を探す）。
 * 戻り値: 家具クラスタと同じ形の候補 [{ b, short, long, arcShare, closed, dividers, n, coreTiny, cornerArc, medRel, sparse }] */
export function detectSparseCandidates({ segs = [], dsegs = [], fixtures = [], furn = [], scale = 1, texts = [] } = {}) {
  const sc = (typeof scale === 'number' && Number.isFinite(scale) && scale > 0) ? scale : 1;
  const all = [...(segs || []), ...(dsegs || [])].filter(s => s && s.length >= 4 && (Math.abs(s[2] - s[0]) > 1e-9 || Math.abs(s[3] - s[1]) > 1e-9));
  if (!all.length) return [];
  const pool = all.filter(s => Math.hypot(s[2] - s[0], s[3] - s[1]) <= MAX_SEG);
  if (!pool.length) return [];
  /* 帯ごとの決め手の文字の基準点（半角カナは NFKC で全角にそろえてから当てる） */
  const textPts = new Map();
  const textNear = (band, cx, cy) => {
    if (!band.text) return true;
    if (!textPts.has(band.kind)) {
      const pts = [];
      for (const w of texts || []) {
        if (!w || typeof w.t !== 'string') continue;
        const s = w.t.normalize('NFKC').trim();
        if (band.text.re.test(s)) pts.push([w.x ?? 0, w.y ?? 0]);
      }
      textPts.set(band.kind, pts);
    }
    for (const [x, y] of textPts.get(band.kind)) if (Math.hypot(x - cx, y - cy) <= band.text.maxD) return true;
    return false;
  };

  let faces = [];
  try { faces = polygonizeFaces(pool) || []; } catch (e) { return []; }
  /* 輪の候補：面そのもの＋仕切りで割れた面の寄せ集め。単独の面を先に、
   * 小さい組から先に評価する（本物の輪郭が寄せ集めに吸われて消えないように） */
  const rings = mergeFaces(faces).sort((a, b2) => (a.members - b2.members) || (a.area - b2.area));

  /* 既にある物との重なり（家具検出の二重チェックと同じ物差し：中心が箱の中、
   * または IoU 0.35 超） */
  const boxes = [...(fixtures || []), ...(furn || [])].filter(x => x && x.b && x.b.length >= 4).map(x => x.b);
  /* small：文字が決め手の帯（モニター・エアコン）だけに当たる輪は、ずっと大きい箱
   * （面積が4倍を超える＝机などの家具のかたまり）とは重ねて見ない。モニターは机の
   * 上に置くので、机のかたまりに中心が入っても別の物（kaku_generation・2026-12-07） */
  const dupOf = (b, small = false) => {
    const cx = (b[0] + b[2]) / 2, cy = (b[1] + b[3]) / 2, area = (b[2] - b[0]) * (b[3] - b[1]);
    for (const o of boxes) {
      if (small && Math.abs((o[2] - o[0]) * (o[3] - o[1])) > 4 * area) continue;
      const ox0 = Math.min(o[0], o[2]) - 0.06, ox1 = Math.max(o[0], o[2]) + 0.06;
      const oy0 = Math.min(o[1], o[3]) - 0.06, oy1 = Math.max(o[1], o[3]) + 0.06;
      if (cx >= ox0 && cx <= ox1 && cy >= oy0 && cy <= oy1) return true;
      const ix = Math.max(0, Math.min(b[2], ox1 - 0.06) - Math.max(b[0], ox0 + 0.06));
      const iy = Math.max(0, Math.min(b[3], oy1 - 0.06) - Math.max(b[1], oy0 + 0.06));
      const oa = (Math.max(o[0], o[2]) - Math.min(o[0], o[2])) * (Math.max(o[1], o[3]) - Math.min(o[1], o[3]));
      const iou = (ix * iy) / (area + oa - ix * iy || 1);
      if (iou > 0.35) return true;
    }
    return false;
  };

  const out = [];
  for (const f of rings) {
    if (!f || f.verts < 4 || f.verts > VERT_MAX) continue;
    const [x0, y0, x1, y1] = f.b;
    const w = x1 - x0, h = y1 - y0;
    if (!(w > 0) || !(h > 0)) continue;
    if (f.area < FILL_MIN * w * h) continue;   /* 外形だけ同じ変な形は落とす */
    const shortMm = Math.round(Math.min(w, h) * 1000), longMm = Math.round(Math.max(w, h) * 1000);
    const eShort = shortMm / sc, eLong = longMm / sc, ratio = longMm / Math.max(1, shortMm);
    /* 寸法と面積だけの一次ふるい（帯に area が無い時は AREA_MIN〜AREA_MAX） */
    const sized = BANDS.filter(bd => eShort >= bd.short[0] && eShort <= bd.short[1] && eLong >= bd.long[0] && eLong <= bd.long[1]
      && (bd.ratioMax == null || ratio <= bd.ratioMax) && (bd.ratioMin == null || ratio >= bd.ratioMin)
      && f.area >= (bd.area ? bd.area[0] : AREA_MIN) && f.area <= (bd.area ? bd.area[1] : AREA_MAX));
    if (!sized.length) continue;
    const b = [q3(x0), q3(y0), q3(x1), q3(y1)];
    if (dupOf(b, sized.every(bd => bd.text))) continue;
    /* 内側の線と形の材料：外形（±3cm）に収まる線を見る。輪郭そのもの（辺に
     * 重なる線）は内側に数えない。内側の線が1本も無い四角は、柱・表のセルと
     * 見て出さない */
    let inner = 0, n = 0, len = 0, shortLen = 0;
    for (const s of all) {
      const mx = (s[0] + s[2]) / 2, my = (s[1] + s[3]) / 2;
      if (mx < x0 - 0.03 || mx > x1 + 0.03 || my < y0 - 0.03 || my > y1 + 0.03) continue;
      const inX = Math.max(s[0], s[2]) <= x1 + 0.03 && Math.min(s[0], s[2]) >= x0 - 0.03;
      const inY = Math.max(s[1], s[3]) <= y1 + 0.03 && Math.min(s[1], s[3]) >= y0 - 0.03;
      if (!inX || !inY) continue;
      n++;
      const L = Math.hypot(s[2] - s[0], s[3] - s[1]);
      len += L; if (L < 0.08) shortLen += L;
      const onEdge = (Math.abs(s[1] - s[3]) < 0.002 && (Math.abs(s[1] - y0) < 0.005 || Math.abs(s[1] - y1) < 0.005))
        || (Math.abs(s[0] - s[2]) < 0.002 && (Math.abs(s[0] - x0) < 0.005 || Math.abs(s[0] - x1) < 0.005));
      const midIn = mx > x0 + 0.004 && mx < x1 - 0.004 && my > y0 + 0.004 && my < y1 - 0.004;
      if (!onEdge && midIn) inner++;
    }
    /* 帯の残りの条件：内側の線の本数（既定1。ただの四角の物は 0）と決め手の文字 */
    const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
    const band = sized.find(bd => inner >= (bd.innerMin == null ? 1 : bd.innerMin) && textNear(bd, cx, cy));
    if (!band) continue;
    out.push({
      b, short: shortMm, long: longMm,
      arcShare: len > 0 ? Math.round(Math.min(1, shortLen / len) * 100) / 100 : 0,
      closed: true, dividers: inner, n, coreTiny: 0, cornerArc: 0, medRel: 0,
      sparse: band.kind,
    });
    boxes.push(b);   /* 採った候補同士でも重ねない */
  }
  out.sort((a, b2) => (a.sparse < b2.sparse ? -1 : a.sparse > b2.sparse ? 1 : 0) || (a.b[1] - b2.b[1]) || (a.b[0] - b2.b[0]));
  return out;
}
