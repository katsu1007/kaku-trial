/* バックアップを取り込む前の確認の画面（KAKU ALL 移行検証版・2026-12-10）
 * 追加・同じ（スキップ）・競合・移らない物を先に見せて、「取り込む」を押すまで何も書かない。
 * 競合は全部「今のまま」から始まる（勝手に上書きしない）。計算は js/importplan.js */
import { reload, applyTheme, flush, render } from './app.js';
import * as store from './store.js';
import { BUILTIN_ITEMS } from './master-data.js';
import { readBackup, planImport, applyPlan, countPlan, ckey, LOCAL } from './importplan.js';
import { esc, yen, toast, modal } from './ui.js';

const KV_LABEL = { priceOverrides: '単価の変更', codeOverrides: '品番', customItems: '自分で足した品目', company: '会社情報', settings: '見積もりの設定' };
const CO_LABEL = { name: '会社名', person: '担当者', zip: '郵便番号', address: '住所', tel: '電話', fax: 'FAX', email: 'メール', regNo: '適格請求書の登録番号', logo: 'ロゴ', bank: '振込先', payNote: '振込の注意書き', estNote: '見積書の注意書き', estNoteOff: '見積書の注意書きを載せない' };
const ST_LABEL = { profitPct: '新しい案件の利益（%）', overheadPct: '新しい案件の諸経費（%）', matRate: '材料の掛け率', laborRate: '手間の原価率', loss: '材料のロス率', taxRate: '消費税', ceilH: '天井高の標準', doorArea: 'ドア1か所の面積', doorW: 'ドアの幅', winArea: '窓1か所の面積' };
const day = t => { if (!t) return '—'; const d = new Date(t); return `${d.getFullYear()}/${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };
const short = v => { if (v == null) return '（なし）'; let s = typeof v === 'string' ? v : JSON.stringify(v); if (/^data:image\//.test(s)) return '（画像）'; return s.length > 60 ? s.slice(0, 60) + '…' : s; };

async function current() {
  await flush();
  const kv = {};
  for (const k of ['priceOverrides', 'codeOverrides', 'customItems', 'company', 'settings']) kv[k] = await store.getKV(k, k === 'customItems' ? [] : {});
  return { projects: await store.listProjects(), kv, local: store.readLocal() };
}

function itemName(id, cur, bk) {
  const b = BUILTIN_ITEMS.find(i => i.id === id); if (b) return b.name;
  const c = (cur.kv.customItems || []).concat(bk.kv.customItems || []).find(i => String(i.id) === id);
  return c ? c.name : id;
}
const nums = g => g ? `追加 ${g.add.length}・同じ ${g.same.length}・競合 ${g.conflict.length}` : '';
const sel = (k, both, def = 'keep') => `<select data-ck="${esc(k)}" style="max-width:9.5em"><option value="keep"${def === 'keep' ? ' selected' : ''}>今のまま</option><option value="take"${def === 'take' ? ' selected' : ''}>バックアップの方にする</option>${both ? '<option value="both">両方残す（別の案件として足す）</option>' : ''}</select>`;
/* 見積もりの設定の単位（画面の「計算の決まり」と同じ） */
const ST_UNIT = { profitPct: '%', overheadPct: '%', matRate: '%', laborRate: '%', loss: '%', taxRate: '%', ceilH: 'm', doorArea: '㎡', doorW: 'm', winArea: '㎡' };

function body(plan, cur, bk) {
  const c = countPlan(plan), P = plan.projects;
  const rowP = x => `<tr><td><b>${esc(x.cur.name)}</b>${x.cur.name !== x.bk.name ? `<br><span class="muted">バックアップ：${esc(x.bk.name)}</span>` : ''}</td>
    <td>部屋 ${x.cur.rooms}・明細 ${x.cur.lines}<br><span class="muted">${day(x.cur.updatedAt)}${x.cur.updatedAt > x.bk.updatedAt ? '（こちらが新しい）' : ''}</span></td>
    <td>部屋 ${x.bk.rooms}・明細 ${x.bk.lines}<br><span class="muted">${day(x.bk.updatedAt)}${x.bk.updatedAt > x.cur.updatedAt ? '（こちらが新しい）' : ''}</span></td><td>${sel(ckey('p', 'project', x.id), true)}</td></tr>`;
  let h = `<p style="margin:0 0 8px">まだ何も書き込んでいません。内容を確かめて「取り込む」を押してください。<br>同じ内容の物は飛ばします。同じ物で内容が違う物（競合）は、選ばない限り今のままです。</p>
  ${plan.fresh && plan.kv.settings.conflict.length ? '<p style="margin:0 0 8px"><b>この端末には、まだ案件も単価の変更もありません。</b>見積もりの設定（諸経費など）は、バックアップの値を最初に選んであります。下の表で確かめて、変えたくない物は「今のまま」にしてください。「取り込む」を押すまで保存しません。</p>' : ''}
  ${plan.localOnly ? '<p style="margin:0 0 8px"><b>このファイルからは、教えた器具・標準の仕上げ・表示の設定だけを取り込みます。</b>中にあるほかの物（前のKAKUの案件など）は読みません。</p>' : ''}
  <p class="muted" style="margin:0 0 10px">全体：追加 ${c.add}・同じ（飛ばす）${c.same}・競合 ${c.conflict}${plan.legacy ? '（前のKAKUのバックアップ。部屋・明細の番号と日時は比べていません）' : ''}</p>
  <h4>案件</h4><p>追加 ${P.add.length} 件${P.add.length ? '：' + P.add.map(a => esc(a.bk.name || '名称未設定')).join('、') : ''}<br>同じ（飛ばす）${P.same.length} 件${P.same.length ? '：' + P.same.map(a => esc(a.name || '')).join('、') : ''}</p>`;
  if (P.conflict.length) h += `<p>競合 ${P.conflict.length} 件（同じ案件で内容が違う）</p><div style="overflow-x:auto"><table class="list" style="font-size:13px"><thead><tr><th>案件</th><th>今</th><th>バックアップ</th><th>どうするか</th></tr></thead><tbody>${P.conflict.map(rowP).join('')}</tbody></table></div>`;
  h += '<h4>単価・品番・自分で足した品目・会社情報</h4><ul>';
  for (const [k, g] of Object.entries(plan.kv)) h += `<li>${esc(KV_LABEL[k] || k)}：${nums(g)}</li>`;
  h += '</ul>';
  const kvRows = [];
  for (const [k, g] of Object.entries(plan.kv)) for (const x of g.conflict) {
    const name = k === 'priceOverrides' || k === 'codeOverrides' ? itemName(x.key, cur, bk) : k === 'customItems' ? (x.cur.name || x.key) : k === 'company' ? (CO_LABEL[x.key] || x.key) : k === 'settings' ? (ST_LABEL[x.key] || x.key) : k;
    const v = o => k === 'priceOverrides' ? yen(Number(o)) : k === 'customItems' ? `${esc(o.name || '')} ${yen(Number(o.price) || 0)}${o.code ? ' ' + esc(o.code) : ''}` : k === 'settings' && ST_UNIT[x.key] ? esc(short(o) + ST_UNIT[x.key]) : esc(short(o));
    const ck = ckey('k', k, x.key), def = plan.defaults[ck] || 'keep';
    kvRows.push(`<tr><td>${esc(KV_LABEL[k] || k)}</td><td>${esc(name)}${k === 'settings' ? `<br><span class="muted">${v(x.cur)} → ${v(x.bk)}</span>` : ''}</td><td>${v(x.cur)}</td><td>${v(x.bk)}</td><td>${sel(ck, false, def)}</td></tr>`);
  }
  if (kvRows.length) h += `<div style="overflow-x:auto"><table class="list" style="font-size:13px"><thead><tr><th>種類</th><th>項目</th><th>今</th><th>バックアップ</th><th>どうするか</th></tr></thead><tbody>${kvRows.join('')}</tbody></table></div>`;
  h += '<h4>教えた器具・標準の仕上げ・表示の設定</h4><ul>';
  const L = plan.local;
  [['symdict', LOCAL.symdict.label], ['finpreset', LOCAL.finpreset.label], ['display', LOCAL.display.label]].forEach(([k, lb]) => {
    if (L[k]) h += `<li>${esc(lb)}：戻せます（${nums(L[k])}）</li>`;
  });
  (L.missing || []).forEach(lb => { h += `<li>${esc(lb)}：<b>戻せません</b>（このバックアップに入っていません。KAKU Gen の書き出しには入らないため、元の端末で教え直すか、設定し直してください）</li>`; });
  h += '</ul>';
  const lRows = [];
  for (const k of ['symdict', 'finpreset', 'display']) for (const x of (L[k] && L[k].conflict) || []) {
    const name = k === 'symdict' ? ((x.cur && x.cur.name) || x.key) : k === 'finpreset' ? LOCAL.finpreset.label : x.key;
    lRows.push(`<tr><td>${esc(name)}</td><td>${esc(short(k === 'symdict' ? x.cur.name : x.cur))}</td><td>${esc(short(k === 'symdict' ? x.bk.name : x.bk))}</td><td>${sel(ckey('l', k, x.key))}</td></tr>`);
  }
  if (lRows.length) h += `<div style="overflow-x:auto"><table class="list" style="font-size:13px"><thead><tr><th>項目</th><th>今</th><th>バックアップ</th><th>どうするか</th></tr></thead><tbody>${lRows.join('')}</tbody></table></div>`;
  h += `<h4>移らない物</h4><ul>${plan.notMoved.map(s => `<li>${esc(s)}</li>`).join('')}${plan.deviceSettings.length ? `<li>バックアップにあった、この端末だけの設定 ${plan.deviceSettings.length} 件は使いません（この端末の設定のままです）</li>` : ''}</ul>`;
  return `<div id="impPlan" style="max-height:65vh;overflow:auto">${h}</div>`;
}

/* ファイルの中身（JSON を読んだ物）から確認の画面を出す。取り込んだら件数を返す、やめたら null */
export async function importWithPreview(obj) {
  const bk = readBackup(obj, store.convertOld);
  const cur = await current();
  const plan = planImport(cur, bk);
  return new Promise(res => {
    let done = false;
    const m = modal({ title: 'バックアップの取り込みの確認', wide: true, body: body(plan, cur, bk),
      foot: '<button class="btn" data-no>やめる</button><button class="btn primary" data-ok>取り込む</button>',
      onClose: () => { if (!done) res(null); } });
    m.el.querySelector('[data-no]').onclick = () => m.close();
    m.el.querySelector('[data-ok]').onclick = async () => {
      const choices = {}; m.el.querySelectorAll('[data-ck]').forEach(s => { choices[s.dataset.ck] = s.value; });
      try {
        const out = applyPlan(cur, plan, choices, () => store.uid('p'));
        const counts = await store.applyImport(out);
        done = true; m.close();
        await reload(); applyTheme(); render();
        toast(`案件：追加 ${counts.added}・置き換え ${counts.replaced}・別に足した ${counts.copied}・今のまま ${counts.kept}・同じで飛ばした ${counts.skipped}／単価・設定などの競合：今のまま ${counts.otherKept}・バックアップの方 ${counts.otherTaken}`, { ms: 8000 });
        res(counts);
      } catch (err) { toast(err.message, { bad: true }); }
    };
  });
}
