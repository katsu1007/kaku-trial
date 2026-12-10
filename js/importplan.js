/* バックアップを取り込む前の確認（KAKU ALL 移行検証版・2026-12-10）
 *
 * 画面にも保存にも触らない計算だけ。今の中身（cur）とバックアップ（bk）を比べて、
 *   ・追加（今に無い）・同じ（内容が同じなのでスキップ）・競合（同じ ID で内容が違う）
 * に分ける。競合は既定で「今のまま」にし、勝手に上書きしない。人が選んだ物だけ取り込む。
 * 単価・品番・自分で足した品目・会社情報・設定は、品目（項目）ごとに比べる（前は丸ごと上書きしていた）。
 * 教えた器具・標準仕上げ・表示設定（localStorage にある物）は、バックアップに入っていれば戻し、
 * 入っていなければ「このバックアップに入っていない」と分けて出す。
 *
 * cur = { projects:[...], kv:{...}, local:{ キー: 文字列 } }
 * bk  = store.js の exportAll の形（{ app:'KAKU', projects, kv, local? }）。前のKAKUの形は readBackup で直してから渡す */

/* この端末だけの設定（明るさ・最初の案内を見たか・最後にバックアップした日・パソコン表示）。取り込まない */
export const DEVICE_SETTINGS = ['theme', 'noticeSeen', 'introSeen', 'lastBackup', 'deskTry'];
/* 取り込みで扱わない保存（端末ごと・中の印） */
const SKIP_KV = ['syncDir', 'syncState', 'migratedOld'];
/* localStorage にある物。バックアップの local に入れて持ち運ぶ */
export const LOCAL = {
  symdict: { key: 'kakugen-symdict-user', label: '教えた器具（自分の辞書）' },
  finpreset: { key: 'kakugen-finpreset', label: '標準の仕上げ' },
  /* kaku2-theme・kaku2-skin は設定の theme（この端末だけ）の控えなので持ち運ばない */
  display: { keys: ['kaku-bg', 'kaku-grid', 'kaku-dtext', 'kakugen-sym', 'kakugen-rjudge', 'kakugen-zones'], label: '表示の設定' }
};
export const LOCAL_KEYS = [LOCAL.symdict.key, LOCAL.finpreset.key, ...LOCAL.display.keys];
/* どのバックアップでも移らない物 */
export const NOT_MOVED = [
  '保存先フォルダのつながり（iCloud・Google Drive など。移した先でもう一度選んでください）',
  '同期の記録',
  '元に戻す・やり直すの履歴（開いている間だけの物）',
  '元の図面のファイル（PDF・DXF・JWW。案件の中の読み取った結果は移ります）',
  'この端末だけの設定（画面の明るさ・最初の案内・最後にバックアップした日）'
];

/* 比べるための形：キーの順をそろえる。loose の時は、部屋・明細の ID と日時を見ない（前のKAKUから直す度に ID が変わるため） */
const DROP = new Set(['dataVersion', 'updatedAt']);
const DROP_LOOSE = new Set(['dataVersion', 'updatedAt', 'createdAt']);
function canon(v, loose, depth = 0) {
  if (Array.isArray(v)) return '[' + v.map(x => canon(x, loose, depth + 1)).join(',') + ']';
  if (v && typeof v === 'object') {
    const ks = Object.keys(v).filter(k => v[k] !== undefined && !(depth === 0 && (loose ? DROP_LOOSE : DROP).has(k)) && !(loose && depth > 0 && k === 'id')).sort();
    return '{' + ks.map(k => JSON.stringify(k) + ':' + canon(v[k], loose, depth + 1)).join(',') + '}';
  }
  return JSON.stringify(v === undefined ? null : v);
}
export const sameProject = (a, b, loose = false) => canon(a, loose) === canon(b, loose);
const eq = (a, b) => canon(a, false, 1) === canon(b, false, 1);
const normCodes = v => (Array.isArray(v) ? v : v == null || v === '' ? [] : [v]).map(String);

/* 案件を見分けるための短い説明（名前・部屋の数・明細の数・更新日） */
export function projSummary(p) {
  return { id: p.id, name: p.name || '名称未設定', rooms: (p.rooms || []).length, lines: (p.lines || []).length, updatedAt: p.updatedAt || 0, drawings: (p.drawings || []).length };
}

/* 品目ごと（オブジェクトのキーごと）に比べる */
function byKey(cur, bk, same = eq) {
  const out = { add: [], same: [], conflict: [] };
  for (const [k, v] of Object.entries(bk || {})) {
    if (v === undefined) continue;
    if (cur && k in cur && cur[k] != null && same(cur[k], v)) out.same.push({ key: k });   // 先に「同じ」を見る（空どうしを毎回「追加」にしない）
    else if (!cur || !(k in cur) || cur[k] === undefined || cur[k] === null || cur[k] === '') { if (v === null || v === '') out.same.push({ key: k }); else out.add.push({ key: k, bk: v }); }
    else out.conflict.push({ key: k, cur: cur[k], bk: v });
  }
  return out;
}
/* 配列で ID を持つ物（自分で足した品目・教えた器具） */
function byId(curArr, bkArr) {
  const m = new Map((curArr || []).filter(x => x && x.id != null).map(x => [String(x.id), x]));
  const o = {}; (bkArr || []).forEach(x => { if (x && x.id != null) o[String(x.id)] = x; });
  return byKey(Object.fromEntries(m), o);
}

/* バックアップの形をそろえる。前のKAKUの形は convertOld（store.js）で直す。返す物の legacy=true なら ID の比べ方をゆるくする */
export function readBackup(obj, convertOld) {
  if (obj && obj.app === 'KAKU' && obj.kind === 'backup' && obj.data) {
    let arr;
    try { arr = JSON.parse(obj.data['kaku-generation-v1'] || obj.data['kaku-estimate-v1'] || '[]'); }
    catch (e) { throw new Error('前のKAKUのバックアップの中身を読めませんでした。'); }
    return { projects: convertOld(arr), kv: {}, local: null, legacy: true };
  }
  if (Array.isArray(obj)) return { projects: convertOld(obj), kv: {}, local: null, legacy: true };
  /* 教えた器具・標準の仕上げ・表示の設定だけのファイル：
   *  ・読むだけのブックマークで書き出した物（kind:'local-only'）
   *  ・iPhone アプリ（IPA）が localStorage を写している kaku-storage.json（名前と中身の文字の組）
   * どちらも LOCAL_KEYS の名前の物だけを拾う。ほかの中身（前のKAKUの案件など）は読まない・取り込まない */
  const pick = o => { const r = {}; LOCAL_KEYS.forEach(k => { if (typeof o[k] === 'string') r[k] = o[k]; }); return r; };
  if (obj && obj.app === 'KAKU' && obj.kind === 'local-only' && obj.local && typeof obj.local === 'object') return { projects: [], kv: {}, local: pick(obj.local), legacy: false, localOnly: true };
  if (obj && typeof obj === 'object' && obj.app === undefined && !Array.isArray(obj.projects)) {
    const vals = Object.values(obj);
    if (vals.length && vals.every(v => typeof v === 'string') && LOCAL_KEYS.some(k => k in obj)) return { projects: [], kv: {}, local: pick(obj), legacy: false, localOnly: true, fromApp: true };
  }
  if (!obj || obj.app !== 'KAKU' || !Array.isArray(obj.projects)) throw new Error('KAKUのバックアップファイルではありません。');
  const bad = obj.projects.findIndex(p => !p || typeof p !== 'object' || typeof p.id !== 'string' || !p.id || (p.rooms != null && !Array.isArray(p.rooms)) || (p.lines != null && !Array.isArray(p.lines)));
  if (bad >= 0) throw new Error(`バックアップの ${bad + 1} 件目の案件が壊れているので、読み込みをやめました（今の案件はそのままです）。`);
  return { projects: obj.projects, kv: obj.kv || {}, local: obj.local && typeof obj.local === 'object' ? obj.local : null, legacy: false };
}

/* 空の端末か：案件が無く、単価の変更・品番・自分で足した品目・会社情報も無い */
export function isFresh(cur) {
  const kv = cur.kv || {}, has = o => o && typeof o === 'object' && Object.values(o).some(v => v != null && v !== '' && !(Array.isArray(v) && !v.length));
  /* 中身の無い案件（最初の案内の「自分の案件を始める」でできる、名前も部屋も明細も無い物）は数えない */
  const real = (cur.projects || []).filter(p => (p.rooms || []).length || (p.lines || []).length || p.drawing || (p.name && p.name.trim()) || (p.customer && p.customer.trim()));
  return !real.length && !has(kv.priceOverrides) && !has(kv.codeOverrides) && !(kv.customItems || []).length && !has(kv.company);
}

export function planImport(cur, bk) {
  const curP = new Map((cur.projects || []).map(p => [p.id, p]));
  const plan = { projects: { add: [], same: [], conflict: [] }, kv: {}, local: {}, notMoved: NOT_MOVED.slice(), legacy: !!bk.legacy, localOnly: !!bk.localOnly };
  const seen = new Set();
  for (const p of bk.projects || []) {
    if (seen.has(p.id)) continue; seen.add(p.id);   // バックアップの中で同じ ID が2つ：先の物だけ
    const c = curP.get(p.id);
    if (!c) plan.projects.add.push({ id: p.id, bk: p });
    else if (sameProject(c, p, bk.legacy)) plan.projects.same.push({ id: p.id, name: c.name });
    else plan.projects.conflict.push({ id: p.id, cur: projSummary(c), bk: projSummary(p), bkP: p });
  }
  const ck = cur.kv || {}, bkv = bk.kv || {};
  plan.kv.priceOverrides = byKey(ck.priceOverrides, bkv.priceOverrides, (a, b) => Number(a) === Number(b));
  plan.kv.codeOverrides = byKey(ck.codeOverrides, bkv.codeOverrides, (a, b) => eq(normCodes(a), normCodes(b)));
  plan.kv.customItems = byId(ck.customItems, bkv.customItems);
  plan.kv.company = byKey(ck.company, bkv.company);
  const st = {}, dev = [];
  for (const [k, v] of Object.entries(bkv.settings || {})) { if (DEVICE_SETTINGS.includes(k)) dev.push(k); else st[k] = v; }
  plan.kv.settings = byKey(ck.settings, st);
  plan.deviceSettings = dev;
  /* 空の端末への最初の取り込みだけ：見積もりの設定（諸経費・利益・掛け率など）は、バックアップの値を最初の候補にする。
   * 保存するのは人が「取り込む」を押した時だけ。案件や単価がある端末では、今まで通り全部「今のまま」から始める（更新日では決めない） */
  plan.fresh = isFresh(cur);
  plan.defaults = {};
  if (plan.fresh) plan.kv.settings.conflict.forEach(x => { plan.defaults[ckey('k', 'settings', x.key)] = 'take'; });
  const known = ['priceOverrides', 'codeOverrides', 'customItems', 'company', 'settings', ...SKIP_KV];
  for (const [k, v] of Object.entries(bkv)) if (!known.includes(k)) plan.kv[k] = byKey({ v: ck[k] }, { v });   // 知らない保存は丸ごと1件として比べる
  /* localStorage の物 */
  const cl = cur.local || {}, bl = bk.local;
  const parse = s => { try { return s == null ? null : JSON.parse(s); } catch (e) { return s; } };
  if (!bl) {
    plan.local.missing = [LOCAL.symdict.label, LOCAL.finpreset.label, LOCAL.display.label];
  } else {
    plan.local.missing = [];
    if (LOCAL.symdict.key in bl) plan.local.symdict = byId(parse(cl[LOCAL.symdict.key]) || [], parse(bl[LOCAL.symdict.key]) || []);
    else plan.local.missing.push(LOCAL.symdict.label);
    if (LOCAL.finpreset.key in bl) plan.local.finpreset = byKey({ v: parse(cl[LOCAL.finpreset.key]) }, { v: parse(bl[LOCAL.finpreset.key]) });
    else plan.local.missing.push(LOCAL.finpreset.label);
    const dk = LOCAL.display.keys.filter(k => k in bl);
    if (dk.length) plan.local.display = byKey(Object.fromEntries(dk.map(k => [k, cl[k]])), Object.fromEntries(dk.map(k => [k, bl[k]])));
    else plan.local.missing.push(LOCAL.display.label);
  }
  return plan;
}

/* 競合の見出し（選んだ物を覚える鍵）。projects:ID、kv:名前:キー、local:名前:キー */
export const ckey = (area, name, key) => area + '|' + name + '|' + key;

/* 件数のまとめ（画面とテスト用） */
export function countPlan(plan) {
  const c = { add: 0, same: 0, conflict: 0 };
  const addUp = g => { if (!g) return; c.add += g.add.length; c.same += g.same.length; c.conflict += g.conflict.length; };
  addUp(plan.projects); Object.values(plan.kv).forEach(addUp);
  ['symdict', 'finpreset', 'display'].forEach(k => addUp(plan.local[k]));
  return c;
}

/* 選んだ通りに、書き込む物を作る。choices[ckey] = 'keep'（既定）| 'take'（バックアップの方にする）| 'both'（案件だけ：別の案件として足す）
 * newId は 'both' の時の新しい ID を作る関数。返す物：{ put:[案件], kv:{ キー: 新しい値 }, local:{ キー: 文字列 }, counts } */
export function applyPlan(cur, plan, choices = {}, newId = id => id + '-copy') {
  const ch = k => choices[k] || (plan.defaults && plan.defaults[k]) || 'keep';
  const put = [], counts = { added: 0, replaced: 0, copied: 0, kept: 0, skipped: plan.projects.same.length, otherKept: 0, otherTaken: 0 };
  for (const [area, groups] of [['k', plan.kv], ['l', plan.local]]) for (const [name, g] of Object.entries(groups)) if (g && g.conflict) g.conflict.forEach(x => { if (ch(ckey(area, name, x.key)) === 'take') counts.otherTaken++; else counts.otherKept++; });
  plan.projects.add.forEach(a => { put.push(a.bk); counts.added++; });
  plan.projects.conflict.forEach(x => {
    const c = ch(ckey('p', 'project', x.id));
    if (c === 'take') { put.push(x.bkP); counts.replaced++; }
    else if (c === 'both') { put.push({ ...x.bkP, id: newId(x.id), name: (x.bkP.name || '名称未設定') + '（取り込み）' }); counts.copied++; }
    else counts.kept++;
  });
  const ck = cur.kv || {}, kv = {};
  const objMerge = (name, base) => {
    const g = plan.kv[name]; if (!g || !(g.add.length || g.conflict.length)) return;
    const o = { ...(base || {}) }; let ch1 = false;
    g.add.forEach(a => { o[a.key] = a.bk; ch1 = true; });
    g.conflict.forEach(x => { if (ch(ckey('k', name, x.key)) === 'take') { o[x.key] = x.bk; ch1 = true; } });
    if (ch1) kv[name] = o;
  };
  objMerge('priceOverrides', ck.priceOverrides);
  objMerge('codeOverrides', ck.codeOverrides);
  objMerge('company', ck.company);
  objMerge('settings', ck.settings);
  { const g = plan.kv.customItems;
    if (g && (g.add.length || g.conflict.length)) {
      const arr = (ck.customItems || []).slice(); let ch1 = false;
      g.add.forEach(a => { arr.push(a.bk); ch1 = true; });
      g.conflict.forEach(x => { if (ch(ckey('k', 'customItems', x.key)) === 'take') { const i = arr.findIndex(y => String(y.id) === x.key); arr[i] = x.bk; ch1 = true; } });
      if (ch1) kv.customItems = arr;
    } }
  for (const [name, g] of Object.entries(plan.kv)) {
    if (['priceOverrides', 'codeOverrides', 'company', 'settings', 'customItems'].includes(name)) continue;
    if (g.add.length) kv[name] = g.add[0].bk;
    else if (g.conflict.length && ch(ckey('k', name, 'v')) === 'take') kv[name] = g.conflict[0].bk;
  }
  const local = {}, cl = cur.local || {};
  { const g = plan.local.symdict;
    if (g && (g.add.length || g.conflict.length)) {
      let arr; try { arr = JSON.parse(cl[LOCAL.symdict.key] || '[]'); } catch (e) { arr = []; }
      g.add.forEach(a => arr.push(a.bk));
      g.conflict.forEach(x => { if (ch(ckey('l', 'symdict', x.key)) === 'take') { const i = arr.findIndex(y => String(y.id) === x.key); arr[i] = x.bk; } });
      local[LOCAL.symdict.key] = JSON.stringify(arr);
    } }
  { const g = plan.local.finpreset;
    if (g && (g.add.length || (g.conflict.length && ch(ckey('l', 'finpreset', 'v')) === 'take'))) local[LOCAL.finpreset.key] = JSON.stringify((g.add[0] || g.conflict[0]).bk); }
  { const g = plan.local.display;
    if (g) { g.add.forEach(a => { local[a.key] = a.bk; }); g.conflict.forEach(x => { if (ch(ckey('l', 'display', x.key)) === 'take') local[x.key] = x.bk; }); } }
  return { put, kv, local, counts };
}
