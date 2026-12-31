/* extras-meal.js：入力ハブ、食事管理、Myレシピ、サプリ
   旧extras.jsをv445で8分割したもの。読み込み順（index.htmlの並び）を変えないこと。
   全ファイルで同じ全体スコープを共有するので、新しい宣言名は既存とぶつからないかgrepで確認すること。 */
/* ===== 入力ハブ（トップの下タブ「入力」から開く全画面：体重・睡眠・疲労感の入力＋食事/サプリのプリセット記録と履歴） ===== */
let hubEl = null;
function removeHubPage() { if (!hubEl) return; hubEl.hidden = true; hubEl = null; hubSuppHistOpen = ''; hubMealHistOpen = ''; hubMealEntOpen = -1; hubPAcc = { m: -1, s: -1 }; hubRecipeOpen = -1; hubRecipeGram = ''; } /* レイヤー掃除・復元ガードからの呼び出し用に残す（hubEl は常時 null で無動作） */
let sleepDate = null;            /* 睡眠フォームの日付（開くたび今日） */
let hubSuppHistOpen = ''; /* サプリ履歴で開いている日（''＝全部閉じている。v463） */
let hubMealHistOpen = ''; /* 食事履歴で開いている日（''＝全部閉じている。v409） */
let hubMealEntOpen = -1; /* 開いている日の中で開いている枠番号（-1＝なし。v409） */
let hubPAcc = { m: -1, s: -1 }; /* セットの中身アコーディオン（見るだけ。ページを離れたら閉じる） */
let hubRecipeOpen = -1;          /* ホームで展開中のMyレシピ番号（-1 = 全部閉じている。ページを離れたら閉じる） */
let hubRecipeGram = '';          /* ホームのMyレシピのグラム入力途中（ページを離れたら破棄） */
let hubMealTab = ['recipe', 'supp'].includes(loadJson('simple_hub_meal_tab', 'preset')) ? loadJson('simple_hub_meal_tab', 'preset') : 'preset'; /* 食事ホーム上タブ（v510。選択だけ端末に覚える。記録データではない） */
function hubNameOf(pr) {
  if (pr.name) return escapeHtml(pr.name);
  if (!pr.items.length) return '（中身なし）';
  return escapeHtml(pr.items[0].name || '') + (pr.items.length > 1 ? ' 他' + (pr.items.length - 1) + '件' : '');
}
function sleepFormHtml() {
  const d = sleepDate || dstr(new Date());
  const cur = sleepOn(d), today = dstr(new Date());
  return '<div class="mh-wform">' +
    '<button type="button" class="snap-btn" aria-label="前の日の睡眠" onclick="hubSlPrev()">◀</button>' +
    '<span class="bd-date">' + fmtD(d) + (d === today ? '（今日）' : '') + '</span>' +
    '<button type="button" class="snap-btn" aria-label="次の日の睡眠" onclick="hubSlNext()"' + (d >= today ? ' disabled' : '') + '>▶</button>' +
    '<span class="set-unit mh-unit"><input id="hubSleepIn" aria-label="睡眠時間（時間）" class="bd-input weight-input" type="text" readonly inputmode="none" value="' + (cur !== null ? cur : '') + '"><i>時間</i></span>' +
    '<button type="button" class="goal-btn" onclick="hubSlSave()">記録</button>' +
    (cur !== null ? '<button type="button" class="goal-btn danger" aria-label="睡眠の記録を削除" onclick="hubSlDel()">✕</button>' : '') + '</div>';
}
const FAT_LB = ['なし', '少し', '強い'];
function fatigueHtml() {
  const d = sleepDate || dstr(new Date());
  const cur = fatigueOn(d);
  return '<div class="hub-fatlb">疲労感・筋肉痛</div><div class="hub-fat">' +
    FAT_LB.map((lb, v) => '<button type="button" class="hiit-chip' + (cur === v ? ' on' : '') + '" onclick="hubFatSet(' + v + ')"><b>' + lb + '</b></button>').join('') + '</div>';
}
window.hubSlPrev = function () { const base = sleepDate || dstr(new Date()); const nd = shiftDate(base, -1); if (nd <= dstr(new Date())) { sleepDate = nd; renderHub(); } };
window.hubSlNext = function () { const base = sleepDate || dstr(new Date()); const nd = shiftDate(base, 1); if (nd <= dstr(new Date())) { sleepDate = nd; renderHub(); } };
window.hubSlSave = function () {
  const inp = document.getElementById('hubSleepIn');
  const v = inp ? parseFloat(inp.value) : NaN;
  if (!isFinite(v) || v <= 0 || v > 24) { alert('睡眠時間は0〜24時間で入れてください。'); return; }
  const h = Math.round(v * 10) / 10, d = sleepDate || dstr(new Date());
  const ok = transact(['sleep'], () => {
    const i = sleepData.findIndex(x => x.d === d);
    if (i >= 0) sleepData[i].h = h; else { sleepData.push({ d: d, h: h }); sleepData.sort((a, z) => a.d < z.d ? -1 : 1); }
  });
  if (ok) { renderHub(); alert('睡眠を保存しました。'); }
};
window.hubSlDel = async function () {
  const d = sleepDate || dstr(new Date());
  if (!(await ask(fmtD(d) + 'の睡眠記録を削除しますか？', '削除'))) return;
  const ok = transact(['sleep'], () => { const i = sleepData.findIndex(x => x.d === d); if (i >= 0) sleepData.splice(i, 1); });
  if (ok) renderHub();
};
window.hubFatSet = function (v) {
  const d = sleepDate || dstr(new Date());
  const cur = fatigueOn(d);
  const ok = transact(['fatigue'], () => {
    const i = fatigueData.findIndex(x => x.d === d);
    if (cur === v) { if (i >= 0) fatigueData.splice(i, 1); }
    else if (i >= 0) fatigueData[i].f = v;
    else { fatigueData.push({ d: d, f: v }); fatigueData.sort((a, z) => a.d < z.d ? -1 : 1); }
  });
  if (ok) renderHub();
};
function hubMealPresetsHtml() {
  if (!mealStore.presets.length) return '<div class="hm-empty-ttl">まだ食事セットがありません</div><button type="button" class="hm-empty-btn" onclick="hubGoMealPreset()">食事セットを登録する</button><div class="hm-empty-note">次からは食事ページで食品を追加して『セット登録』からも登録できます</div>';
  return mealStore.presets.map((pr, pi) => {
    const open = hubPAcc.m === pi;
    return '<div class="ml-card ml-pcard"><div class="ml-hd" onclick="hubRowTap(event,\'m\',' + pi + ')">' +
    '<span class="ml-no">' + (pi + 1) + '</span>' +
    '<span class="ml-pname">' + hubNameOf(pr) + '</span>' +
    '<span class="ml-mk"><b>' + mlFmt(mealItemsKcal(pr.items)) + '</b> kcal</span>' +
    '<button type="button" class="ex-edit" onclick="hubMealRegister(' + pi + ')">記録</button>' +
    '<button type="button" class="ml-chevbtn" onclick="hubTogglePreset(\'m\',' + pi + ')" aria-label="セットの中身を開く"><span class="ex-toggle-icon' + (open ? ' is-open' : '') + '" id="hubMealPIc' + pi + '"></span></button>' +
    '</div><div class="ml-bd hub-pbd' + (open ? ' show' : '') + '" id="hubMealPBd' + pi + '">' + (open ? mealItemRows(pr.items, null) : '') + '</div></div>';
  }).join('');
}
function hubSuppPresetsHtml() {
  if (!suppStore.presets.length) return '<div class="hm-empty-ttl">まだサプリセットがありません</div><button type="button" class="hm-empty-btn" onclick="hubGoSuppPreset()">サプリセットを登録する</button><div class="hm-empty-note">次からはサプリページでサプリを追加して『セット登録』からも登録できます</div>';
  return suppStore.presets.map((pr, pi) => {
    const open = hubPAcc.s === pi;
    return '<div class="ml-card ml-pcard"><div class="ml-hd" onclick="hubRowTap(event,\'s\',' + pi + ')">' +
    '<span class="ml-no">' + (pi + 1) + '</span>' +
    '<span class="ml-pname">' + hubNameOf(pr) + '</span>' +
    '<button type="button" class="ex-edit" onclick="hubSuppRegister(' + pi + ')">記録</button>' +
    '<button type="button" class="ml-chevbtn" onclick="hubTogglePreset(\'s\',' + pi + ')" aria-label="セットの中身を開く"><span class="ex-toggle-icon' + (open ? ' is-open' : '') + '" id="hubSuppPIc' + pi + '"></span></button>' +
    '</div><div class="ml-bd hub-pbd' + (open ? ' show' : '') + '" id="hubSuppPBd' + pi + '">' + (open ? suppItemRows(pr.items, null) : '') + '</div></div>';
  }).join('');
}
/* ハブの空表示ボタン：食事／サプリページへ移って、そのままセット登録を始める */
window.hubGoMealPreset = function () { mealTab('record'); mealListOpen = 'preset'; renderMeal(); }; /* 食事ページを開き、セット一覧を開いた状態にする（v453） */
window.hubGoSuppPreset = function () { mealTab('supp'); suppListOpen = 'preset'; renderSupp(); }; /* サプリページを開き、セット一覧を開いた状態にする（v456） */
/* セット行タップでも開閉：ボタン類（記録・シェブロン）のタップは元の動作だけにする（二重開閉の防止） */
window.hubRowTap = function (e, kind, pi) { if (e.target.closest('button')) return; hubTogglePreset(kind, pi); };
/* セットの中身アコーディオンの開閉：履歴と同じく、その場でクラスを切り替えて回転アニメを効かせる */
window.hubTogglePreset = function (kind, pi) {
  const pre = kind === 'm' ? 'hubMealP' : 'hubSuppP';
  const cur = hubPAcc[kind];
  if (cur >= 0 && cur !== pi) {
    const ob = document.getElementById(pre + 'Bd' + cur), oi = document.getElementById(pre + 'Ic' + cur);
    if (ob) accAnim(ob, false, null, () => ob.classList.remove('show'));
    if (oi) oi.classList.remove('is-open');
  }
  hubPAcc[kind] = cur === pi ? -1 : pi;
  const bd = document.getElementById(pre + 'Bd' + pi), ic = document.getElementById(pre + 'Ic' + pi);
  if (bd) {
    if (hubPAcc[kind] === pi && !bd.innerHTML) bd.innerHTML = kind === 'm' ? mealItemRows(mealStore.presets[pi].items, null) : suppItemRows(suppStore.presets[pi].items, null);
    accAnim(bd, hubPAcc[kind] === pi, () => bd.classList.add('show'), () => bd.classList.remove('show'));
  }
  if (ic) ic.classList.toggle('is-open', hubPAcc[kind] === pi);
};
window.hubMealRegister = function (pi) {
  const pr = mealStore.presets[pi];
  if (!pr || !pr.items.length) { window.alert('食品が入ってない'); return; }
  const copy = pr.items.map(it => ({ ...it }));
  const t = dstr(new Date());
  if (mealRecordMut(copy, () => { if (!mealStore.days[t]) mealStore.days[t] = []; mealStore.days[t].push({ items: copy, src: 'preset', srcName: pr.name || 'セット記録' }); })) { window.alert('記録した'); renderHub(); } /* 由来は記録時点で固定（v409） */
};
window.hubSuppRegister = function (pi) {
  const pr = suppStore.presets[pi];
  if (!pr || !pr.items.length) { window.alert('サプリが入ってない'); return; }
  const copy = pr.items.map(it => ({ ...it }));
  const t = dstr(new Date());
  if (suppMut(() => { if (!suppStore.days[t]) suppStore.days[t] = []; suppStore.days[t].push({ items: copy }); })) { window.alert('記録した'); renderHub(); }
};
/* 食事履歴の由来ラベル（v409）：チートは印から、他は記録時点で固定した srcName。過去分（由来なし）は無印。
   srcName はユーザー由来文字列なので必ず escapeHtml する */
function hubMealSrcLabel(e) {
  if (e.cheat === 1) return 'チート推定';
  return e.srcName ? escapeHtml(e.srcName) : '';
}
function hubMealHistId(d, ei) { return d.replace(/-/g, '') + (ei === undefined ? '' : '_' + ei); }
/* 過去日の枠を今日の末尾へ追加コピー（v409）：上書きしない。チート推定枠は除外。
   上限30を超える場合は全部止めて案内する（途中まで入れて切り捨てない） */
function hubMealHistCopy(d, ei) {
  const t = dstr(new Date());
  if (!isRealDate(d) || d >= t) return;
  const src = mealEntriesOn(d).filter((e, i) => e.cheat !== 1 && (ei === undefined || i === ei));
  if (!src.length) return;
  if (mealEntriesOn(t).length + src.length > 30) { window.alert('今日の記録が多いため、コピーできません'); return; }
  const copies = src.map(e => JSON.parse(JSON.stringify(e)));
  const copyItems = [];
  copies.forEach(c => (c.items || []).forEach(it => copyItems.push(it)));
  if (mealRecordMut(copyItems, () => { if (!mealStore.days[t]) mealStore.days[t] = []; copies.forEach(c => mealStore.days[t].push(c)); })) { /* 履歴コピーでも uses を増やす（2026-12-22決定） */
    window.alert('記録した'); renderHub();
  }
}
window.hubMealHistCopyDay = function (d) { hubMealHistCopy(d); };
window.hubMealHistCopyEntry = function (d, ei) { hubMealHistCopy(d, ei); };
/* 日行・枠行タップでも開閉：ボタン類（記録・シェブロン）のタップは元の動作だけにする */
window.hubMealHistRowTap = function (e, d) { if (e.target.closest('button')) return; hubMealHistToggleDay(d); };
window.hubMealEntRowTap = function (e, d, ei) { if (e.target.closest('button')) return; hubMealHistToggleEntry(d, ei); };
window.hubMealHistToggleDay = function (d) {
  const cur = hubMealHistOpen;
  if (cur && cur !== d) {
    const ob = document.getElementById('hubMealHistBd' + hubMealHistId(cur)), oi = document.getElementById('hubMealHistIc' + hubMealHistId(cur));
    if (ob) accAnim(ob, false, null, () => ob.classList.remove('show'));
    if (oi) oi.classList.remove('is-open');
  }
  hubMealHistOpen = cur === d ? '' : d;
  hubMealEntOpen = -1; /* 日を切り替えたら枠の二段目は閉じる */
  const bd = document.getElementById('hubMealHistBd' + hubMealHistId(d)), ic = document.getElementById('hubMealHistIc' + hubMealHistId(d));
  if (bd) accAnim(bd, hubMealHistOpen === d, () => bd.classList.add('show'), () => bd.classList.remove('show'));
  if (ic) ic.classList.toggle('is-open', hubMealHistOpen === d);
  if (hubMealHistOpen === d && bd) bd.querySelectorAll('.hub-entbd.show').forEach(x => x.classList.remove('show'));
  if (hubMealHistOpen === d && bd) bd.querySelectorAll('.hub-ent .ex-toggle-icon.is-open').forEach(x => x.classList.remove('is-open'));
};
window.hubMealHistToggleEntry = function (d, ei) {
  if (hubMealHistOpen !== d) return;
  const cur = hubMealEntOpen;
  if (cur >= 0 && cur !== ei) {
    const ob = document.getElementById('hubMealEntBd' + hubMealHistId(d, cur)), oi = document.getElementById('hubMealEntIc' + hubMealHistId(d, cur));
    if (ob) accAnim(ob, false, null, () => ob.classList.remove('show'));
    if (oi) oi.classList.remove('is-open');
  }
  hubMealEntOpen = cur === ei ? -1 : ei;
  const bd = document.getElementById('hubMealEntBd' + hubMealHistId(d, ei)), ic = document.getElementById('hubMealEntIc' + hubMealHistId(d, ei));
  if (bd) {
    if (hubMealEntOpen === ei && !bd.innerHTML) { const e = mealEntriesOn(d)[ei]; if (e) bd.innerHTML = hubMealEntItemsHtml(e, d, ei); }
    accAnim(bd, hubMealEntOpen === ei, () => bd.classList.add('show'), () => bd.classList.remove('show'));
  }
  if (ic) ic.classList.toggle('is-open', hubMealEntOpen === ei);
};
/* ホーム履歴の辞書登録ボタン（v448 段階2・入口2）。個別記録の枠だけが対象で、
   セット・Myレシピ・チート推定の枠には付けない。現行の品目行表示は変えず、品目の下にボタンだけ足す */
/* 微量栄養素が辞書と品目で同じか（v549）。片方だけにある・一部不明の印が違う時は別物として「更新」側に倒す */
function mfMiSame(e, it) {
  const em = Array.isArray(e.mi) ? e.mi : null;
  const im = Array.isArray(it.mi) ? it.mi : null;
  if (!em && !im) return true;
  if (!em || !im || im.length !== 13) return false;
  if ((e.miPartial === true) !== (it.miPartial === true)) return false;
  const r = e.unit === 'per100' ? (it.g > 0 ? it.g / 100 : null) : 1;
  if (r === null) return false;
  return em.every((v, i) => Math.abs(v * r - im[i]) < 0.0001);
}
function mfSameComposition(e, it) {
  if (it.p === null || it.p === undefined || it.f === null || it.f === undefined || it.c === null || it.c === undefined) return false;
  if (!mfMiSame(e, it)) return false;
  const r1 = v => Math.round(v * 10) / 10;
  if (e.unit === 'per100') {
    if (!(it.g > 0)) return false;
    return Math.round(e.kcal * it.g / 100) === Math.round(it.kcal) &&
      r1(e.p * it.g / 100) === r1(it.p) && r1(e.f * it.g / 100) === r1(it.f) && r1(e.c * it.g / 100) === r1(it.c);
  }
  return (e.g || 0) === (it.g || 0) && Math.round(e.kcal) === Math.round(it.kcal) &&
    r1(e.p) === r1(it.p) && r1(e.f) === r1(it.f) && r1(e.c) === r1(it.c);
}
function mfHubState(it) {
  if (!it || mealIsCheatItem(it)) return null;
  if (it.mf && myFoodStore.some(x => x.id === it.mf)) return 'done'; /* つながっている事実を優先 */
  const same = myFoodStore.find(x => x.name === it.name);
  if (!same) return 'add';
  return mfSameComposition(same, it) ? 'done' : 'update';
}
function hubMealEntItemsHtml(e, d, ei) {
  const manual = !e.src || e.src === 'manual'; /* 由来なしの過去分も個別記録として扱う */
  if (!manual || e.cheat === 1) return mealItemRows(e.items, null);
  return e.items.map((it, ii) => {
    const st = mfHubState(it);
    if (!st) return mealItemRows([it], null);
    const btn = st === 'done'
      ? '<button type="button" class="mf-hubbtn done" disabled>登録済み</button>'
      : '<button type="button" class="mf-hubbtn" onclick="hubMfOpen(\'' + d + '\',' + ei + ',' + ii + ')">' +
        (st === 'update' ? 'My辞書を更新' : 'My辞書に登録') + '</button>';
    return mealItemRows([it], null) + '<div class="mf-hubact">' + btn + '</div>';
  }).join('');
}
window.hubMfOpen = function (d, ei, ii) {
  const e = mealEntriesOn(d)[ei];
  const it = e && e.items[ii];
  if (!it) return;
  const st = mfHubState(it);
  if (!st || st === 'done') return;
  const same = st === 'update' ? myFoodStore.find(x => x.name === it.name) : null;
  mfOpenPage(() => {
    /* 登録元を控える（v450）。登録・更新が完了したらこの品目だけに辞書とのつながり mf を付ける */
    mfHubSrc = { d: d, ei: ei, ii: ii, name: it.name, kcal: it.kcal, g: it.g || 0,
                 editId: same ? same.id : null };
    mfUnit = 'serving'; /* 記録した量をそのまま1回分として確認・変更してもらう */
    mfEditId = same ? same.id : null;
    mfServingG = it.g > 0 ? String(it.g) : '';
    mfVals = { name: it.name, g: mfServingG, kcal: String(it.kcal),
               p: it.p === null || it.p === undefined ? '' : String(it.p),
               f: it.f === null || it.f === undefined ? '' : String(it.f),
               c: it.c === null || it.c === undefined ? '' : String(it.c), manual: '1',
               mi: mfMiToVals(it.mi, it.miPartial) }; /* 品目の微量栄養素も写す（v549） */
    mfKeepVals = true;
  });
};
function hubMealHistoryHtml() {
  const t = dstr(new Date());
  const dates = [0, -1].map(n => shiftDate(t, n)).filter(d => mealEntriesOn(d).length); /* 今日＋昨日、記録のある日だけ（v510） */
  if (!dates.length) {
    const ever = Object.keys(mealStore.days || {}).some(d => (mealStore.days[d] || []).length);
    return ever ? '<div class="ml-empty">今日はまだ記録がない</div>'
      : '<div class="ml-empty">今日の食事はまだ記録がありません。上の一覧から『記録』か、食事ページから記録できます。</div>'; /* 初回案内（v407） */
  }
  const head = mealEntriesOn(t).length ? '' : '<div class="ml-empty">今日はまだ記録がない</div>';
  return head + dates.map(d => {
    const entries = mealEntriesOn(d);
    const dayItems = [];
    entries.forEach(e => e.items.forEach(it => dayItems.push(it)));
    const K = mealItemsKcal(dayItems), dayS = mealPfcSum(dayItems);
    const open = hubMealHistOpen === d;
    const copyable = d < t && entries.some(e => e.cheat !== 1);
    const body = entries.map((e, i) => {
      const s = mealPfcSum(e.items);
      const eopen = open && hubMealEntOpen === i;
      const label = hubMealSrcLabel(e);
      const note = pfcNoteText(s);
      return '<div class="hub-ent hub-ment' + (note ? ' has-note' : '') + '" onclick="hubMealEntRowTap(event,\'' + d + '\',' + i + ')"><span class="ml-no">' + (i + 1) + '</span>' +
        (label ? '<span class="hist-vol hub-src">' + label + '</span>' : '') +
        '<span class="hist-vol">' + mlFmt(mealItemsKcal(e.items)) + ' kcal</span>' +
        '<span class="hist-vol">' + pfcTripleText(s, ' ', Math.round, '') + '</span>' +
        '<span class="hub-entbtns">' +
        (d < t && e.cheat !== 1 ? '<button type="button" class="ex-edit" onclick="hubMealHistCopyEntry(\'' + d + '\',' + i + ')">記録</button>' : '') +
        '<button type="button" class="ml-chevbtn" onclick="hubMealHistToggleEntry(\'' + d + '\',' + i + ')" aria-label="枠の中身を開く"><span class="ex-toggle-icon' + (eopen ? ' is-open' : '') + '" id="hubMealEntIc' + hubMealHistId(d, i) + '"></span></button></span>' +
        (note ? '<span class="hist-note pfc-miss">' + note + '</span>' : '') + '</div>' +
        '<div class="ml-bd hub-entbd' + (eopen ? ' show' : '') + '" id="hubMealEntBd' + hubMealHistId(d, i) + '">' + (eopen ? hubMealEntItemsHtml(e, d, i) : '') + '</div>';
    }).join('');
    const dayNote = pfcNoteText(dayS);
    return '<div class="hub-hist"><div class="hist-row hub-histhd' + (dayNote ? ' has-note' : '') + '" onclick="hubMealHistRowTap(event,\'' + d + '\')">' +
      '<span class="hist-date">' + formatDate(d) + (d === t ? ' 今日' : '') + '</span>' +
      '<span class="hist-vol">総' + mlFmt(K) + 'kcal</span>' +
      '<span class="hist-vol">' + pfcTripleText(dayS, ' ', Math.round, '') + '</span>' +
      '<span class="hub-entbtns">' +
      (copyable ? '<button type="button" class="ex-edit" onclick="hubMealHistCopyDay(\'' + d + '\')">記録</button>' : '') +
      '<button type="button" class="ml-chevbtn" onclick="hubMealHistToggleDay(\'' + d + '\')" aria-label="この日の記録を開く"><span class="ex-toggle-icon hub-chev' + (open ? ' is-open' : '') + '" id="hubMealHistIc' + hubMealHistId(d) + '"></span></button></span>' +
      (dayNote ? '<span class="hist-note pfc-miss">' + dayNote + '</span>' : '') + '</div>' +
      '<div class="hub-histbd' + (open ? ' show' : '') + '" id="hubMealHistBd' + hubMealHistId(d) + '">' + body + '</div></div>';
  }).join('');
}
/* サプリ履歴（v463）：食事履歴に揃えて今日＋昨日・記録のある日だけ（v510）。
   過去の日・枠は「記録」で今日の末尾へ追加コピー（上書きしない。食事と同じ上限30枠） */
function hubSuppHistId(d) { return d.replace(/-/g, ''); }
function hubSuppHistCopy(d, ei) {
  const t = dstr(new Date());
  if (!isRealDate(d) || d >= t) return;
  const src = suppEntriesOn(d).filter((e, i) => ei === undefined || i === ei);
  if (!src.length) return;
  if (suppEntriesOn(t).length + src.length > 30) { window.alert('今日の記録が多いため、コピーできません'); return; }
  const copies = src.map(e => JSON.parse(JSON.stringify(e)));
  if (suppMut(() => { if (!suppStore.days[t]) suppStore.days[t] = []; copies.forEach(c => suppStore.days[t].push(c)); })) {
    window.alert('記録した'); renderHub();
  }
}
window.hubSuppHistCopyDay = function (d) { hubSuppHistCopy(d); };
window.hubSuppHistCopyEntry = function (d, ei) { hubSuppHistCopy(d, ei); };
/* 日行タップでも開閉：ボタン類（記録・シェブロン）のタップは元の動作だけにする */
window.hubSuppHistRowTap = function (e, d) { if (e.target.closest('button')) return; hubSuppHistToggleDay(d); };
window.hubSuppHistToggleDay = function (d) {
  const cur = hubSuppHistOpen;
  if (cur && cur !== d) {
    const ob = document.getElementById('hubSuppHistBd' + hubSuppHistId(cur)), oi = document.getElementById('hubSuppHistIc' + hubSuppHistId(cur));
    if (ob) accAnim(ob, false, null, () => ob.classList.remove('show'));
    if (oi) oi.classList.remove('is-open');
  }
  hubSuppHistOpen = cur === d ? '' : d;
  const bd = document.getElementById('hubSuppHistBd' + hubSuppHistId(d)), ic = document.getElementById('hubSuppHistIc' + hubSuppHistId(d));
  if (bd) accAnim(bd, hubSuppHistOpen === d, () => bd.classList.add('show'), () => bd.classList.remove('show'));
  if (ic) ic.classList.toggle('is-open', hubSuppHistOpen === d);
};
function hubSuppHistoryHtml() {
  const t = dstr(new Date());
  const dates = [0, -1].map(n => shiftDate(t, n)).filter(d => suppEntriesOn(d).length); /* 今日＋昨日、記録のある日だけ（v510） */
  if (!dates.length) {
    const ever = Object.keys(suppStore.days || {}).some(d => (suppStore.days[d] || []).length);
    return ever ? '<div class="ml-empty">今日はまだ記録がない</div>'
      : '<div class="ml-empty">今日のサプリはまだ記録がありません。上の『サプリセット一覧』から『記録』か、サプリページから記録できます。</div>'; /* 初回案内（v407） */
  }
  const head = suppEntriesOn(t).length ? '' : '<div class="ml-empty">今日はまだ記録がない</div>';
  return head + dates.map(d => {
    const entries = suppEntriesOn(d);
    const names = [];
    entries.forEach(e => e.items.forEach(it => names.push(it.name)));
    const label = names.slice(0, 3).join('、') + (names.length > 3 ? '、他' + (names.length - 3) + '件' : '');
    const open = hubSuppHistOpen === d;
    const body = entries.map((e, i) =>
      '<div class="hub-ent"><span class="ml-no">' + (i + 1) + '</span>' +
      '<span class="hist-vol hub-supp-names">' + escapeHtml(e.items.map(it => it.name).join('、')) + '</span>' +
      (d < t ? '<span class="hub-entbtns"><button type="button" class="ex-edit" onclick="hubSuppHistCopyEntry(\'' + d + '\',' + i + ')">記録</button></span>' : '') +
      '</div>').join('');
    return '<div class="hub-hist"><div class="hist-row hub-histhd" onclick="hubSuppHistRowTap(event,\'' + d + '\')">' +
      '<span class="hist-date">' + formatDate(d) + (d === t ? ' 今日' : '') + '</span>' +
      '<span class="hist-vol hub-supp-names">' + escapeHtml(label) + '</span>' +
      '<span class="hub-entbtns">' +
      (d < t ? '<button type="button" class="ex-edit" onclick="hubSuppHistCopyDay(\'' + d + '\')">記録</button>' : '') +
      '<button type="button" class="ml-chevbtn" onclick="hubSuppHistToggleDay(\'' + d + '\')" aria-label="この日の記録を開く"><span class="ex-toggle-icon hub-chev' + (open ? ' is-open' : '') + '" id="hubSuppHistIc' + hubSuppHistId(d) + '"></span></button></span></div>' +
      '<div class="hub-histbd' + (open ? ' show' : '') + '" id="hubSuppHistBd' + hubSuppHistId(d) + '">' + body + '</div></div>';
  }).join('');
}
/* 食事ホーム上タブ（v510）：食事セット一覧／Myレシピ一覧／サプリセット一覧を常時表示で切り替える。
   トレーニングホームの部位タブと同じ下線タブ（hm-ord）。選択だけ端末に覚える */
function hubTabInner() {
  const t = hubMealTab;
  const tab = (v, lb) => '<button type="button" role="tab" aria-selected="' + (t === v) + '" class="' + (t === v ? 'cur' : '') + '" onclick="hubMealTabSet(\'' + v + '\')">' + lb + '</button>';
  return '<div class="hm-ord hub-tabs" role="tablist">' +
    tab('preset', '食事セット一覧') + tab('recipe', 'Myレシピ一覧') + tab('supp', 'サプリセット一覧') + '</div>' +
    (t === 'preset' ? hubMealPresetsHtml() : t === 'recipe' ? hubRecipesHtml() : hubSuppPresetsHtml());
}
window.hubMealTabSet = function (tab) {
  if (tab !== 'preset' && tab !== 'recipe' && tab !== 'supp') return;
  if (tab !== hubMealTab) { /* 切り替えたら離れる側で開いていた行は閉じる（v480の仕様を3タブへ） */
    if (tab !== 'preset') hubPAcc.m = -1;
    if (tab !== 'recipe') { hubRecipeOpen = -1; hubRecipeGram = ''; }
    if (tab !== 'supp') hubPAcc.s = -1;
  }
  hubMealTab = tab;
  writeJson('simple_hub_meal_tab', tab);
  renderHub();
};
function renderHub() {
  const el = document.getElementById('hubBody');
  if (!el) return;
  const supp = hubMealTab === 'supp';
  const mealDirect = (!mealStore.presets.length && !mealRecipes().length)
    ? '<button type="button" class="hm-empty-btn hub-meal-direct" onclick="mealTab(\'record\')">今日の食事を記録する</button>' : ''; /* セットもレシピも無い時だけ（v552） */
  el.innerHTML = mealDirect +
    '<div class="hub-sec">' + hubTabInner() + '</div>' +
    '<div class="hub-sec"><div class="hub-h">' + (supp ? 'サプリ履歴' : '食事履歴') + '</div>' + (supp ? hubSuppHistoryHtml() : hubMealHistoryHtml()) + '</div>' +
    '<div class="hub-sec"><div class="hub-h">体重入力</div>' + weightFormHtml() + '</div>' +
    '<div class="hub-sec"><div class="hub-h">睡眠入力</div>' + sleepFormHtml() + fatigueHtml() + '</div>';
}
window.enterMealMode = function (tab, d0) {
  homeOpen = null; /* 食事モードへ入ったらホームの種目アコーディオンも閉じる（v413） */
  override = null;
  closePad();
  const tp = document.getElementById('topPage'); if (tp) tp.classList.add('hidden');
  const tn = document.getElementById('topNav'); if (tn) tn.classList.add('hidden');
  Object.keys(TABS).forEach(k => { const el = document.getElementById(TABS[k]); if (el) el.classList.add('hidden'); });
  document.body.classList.remove('at-top');
  document.body.classList.add('at-meal');
  mealMode = true;
  mealTab(tab || 'home', d0);
};
function exitMealMode() {
  mealResetMode(); suppResetMode();
  hubSuppHistOpen = ''; hubMealHistOpen = ''; hubMealEntOpen = -1; hubPAcc = { m: -1, s: -1 }; hubRecipeOpen = -1; hubRecipeGram = ''; /* 食事モードを出たらホームで開いていた行は閉じる（v328。タブ選択だけ覚える v510） */
  stockOpen = false; stockEdit = -1; /* 食事モードを出たら残量チェッカーを閉じる */
  if (!mealMode) return;
  mealMode = false;
  document.body.classList.remove('at-meal');
  hideMealEl();
  const home = document.getElementById('mealHomeTab'), supp = document.getElementById('mealSuppTab'), sum = document.getElementById('mealSumTab');
  if (home) home.hidden = true;
  if (supp) supp.hidden = true;
  if (sum) sum.hidden = true; /* まとめタブも隠す */
}
function removeMealPage() {
  if (mealMode) return; /* 食事モード中はタブ側で出し入れする（戻る操作で消さない） */
  if (!mealEl) return;
  mealEl.hidden = true; mealEl = null;
  mealAcc = { e: -1, p: -1, pm: '' }; /* 別ページへ行ったらアコーディオンは閉じておく */
  mealListOpen = '';
  mealEditPreset = -1;
}
window.leaveMealPage = function () { if (!mealEl) return; removeMealPage(); leaveLayer(); };

/* ===== 食事管理（サンプルv5の形：合計→登録欄→プリセット。保存先は app-core の simple_meals） ===== */
let mealDate = null;                 /* 表示中の日付（開くたび今日） */
let mealAcc = { e: -1, p: -1, pm: '' }; /* 開いているアコーディオン */
let mealDraft = { items: [] };       /* 入力フォームで作っている食事 {items}（常時表示・日付を変えても残す） */
let mealEditPreset = -1;        /* フォームで編集中のプリセット番号（-1 = 通常の記録フォーム） */
let mealListOpen = '';          /* 開いている一覧 ''／'hist'／'preset'／'recipe'（排他。ページを離れたら閉じる。v453） */
let mealEditEntry = null;       /* 枠編集中 {e, items:作業コピー}（null = 通常）。入口は日シートだけ */
let mealPendingEdit = null;     /* 日シートから開いた時の枠編集予約 {e} */
let mealSheetEdit = false;      /* 日シートから開いた枠編集は、キャンセル／更新でトップ（カレンダー）へ戻る */
let mealRecipeOpen = -1;        /* 展開中のMyレシピ番号（-1 = 全部閉じている） */
let mealRecipeFinDrafts = {};   /* 開いた中の完成重量の未保存入力 {番号: 文字列}（開閉・画面移動でも消さない） */
let mealRecipeNameEdit = -1;    /* 一覧で名前編集中のMyレシピ番号（-1 = 通常。セット一覧と同じ形） */
let mealEditRecipe = -1;        /* フォームで編集中のMyレシピ番号（-1 = 通常） */
let mealRecipeWork = null;      /* レシピ編集の作業コピー {items}（名前・完成重量は一覧で直す） */
let mealItemEdit = null;        /* 品目編集中 {mode, idx, orig, form, loaded}（v382。null = 通常） */
const mlFmt = n => Math.round(n).toLocaleString('ja-JP');
const mlFmt1 = n => (Math.round(n * 10) / 10).toString();
/* PFC未入力（v381）：品目の p/f/c が null＝不明。合計は入力済み分だけを出し、未入力の有無を一緒に持つ。
   全画面でこの部品を使い、同じ数字を画面ごとに別計算しない */
function mealItemPfcComplete(it) { return it.p !== null && it.f !== null && it.c !== null; }
function mealPfcSum(items) {
  const s = { p: 0, f: 0, c: 0, hasP: false, hasF: false, hasC: false, missP: false, missF: false, missC: false };
  (items || []).forEach(it => {
    if (it.p === null) s.missP = true; else { s.p += it.p; s.hasP = true; }
    if (it.f === null) s.missF = true; else { s.f += it.f; s.hasF = true; }
    if (it.c === null) s.missC = true; else { s.c += it.c; s.hasC = true; }
  });
  s.complete = !s.missP && !s.missF && !s.missC;
  return s;
}
function mealDayPfc(d) {
  const items = [];
  mealEntriesOn(d).forEach(e => e.items.forEach(it => items.push(it)));
  return mealPfcSum(items);
}
function pfcNoteText(s) {
  const miss = [];
  if (s.missP) miss.push('P');
  if (s.missF) miss.push('F');
  if (s.missC) miss.push('C');
  if (!miss.length) return '';
  return miss.length === 3 ? 'PFC未入力あり' : miss.join('・') + '未入力あり';
}
function pfcNoteHtml(s, sep) {
  const t = pfcNoteText(s);
  return t ? (sep === undefined ? ' ' : sep) + '<span class="pfc-miss">' + t + '</span>' : '';
}
/* 合計PFCの文字列。入力済みが1つもない栄養素は 0g でなく「—」にする */
function pfcTripleText(s, sep, fmt, unit) {
  const v = (has, n) => has ? fmt(n) + unit : '—';
  return 'P' + v(s.hasP, s.p) + sep + 'F' + v(s.hasF, s.f) + sep + 'C' + v(s.hasC, s.c);
}
function mealMut(fn) { const ok = transact(['meals'], fn); if (!ok) window.alert('保存できませんでした'); return ok; }
/* My辞書の連動状態（v448 段階2。候補選択は extras-tail.js の mcMyFoodSelect）。
   名前・PFC・kcalを手直ししたら外れ、グラムだけでは残る */
let mfSel = null;
/* 履歴候補の連動状態（v549）。選んだ品目の mi・miPartial・mf を記録まで運ぶ。
   名前・kcal・PFCを手直ししたら外れ、グラムだけでは残る（My辞書候補と同じ決まり） */
let histSel = null;
/* 実際に記録した品目の辞書の使った回数を増やす（v448）。transact の中で呼ぶこと。
   辞書に無いIDは数えない。同じ辞書が複数あれば個数分 */
function mfUsesAdd(items) {
  (items || []).forEach(it => {
    if (!it || !it.mf) return;
    const e = myFoodStore.find(x => x.id === it.mf);
    if (e) e.uses = (e.uses || 0) + 1;
  });
}
/* 取り消しで記録を消す時は uses も品目分だけ巻き戻す（0未満にしない。v453） */
function mfUsesSub(items) {
  (items || []).forEach(it => {
    if (!it || !it.mf) return;
    const e = myFoodStore.find(x => x.id === it.mf);
    if (e) e.uses = Math.max(0, (e.uses || 0) - 1);
  });
}
/* 食事記録と uses 加算を同じ取引に入れる（記録が失敗したら uses も増えない） */
function mealRecordMut(items, fn) {
  const ok = transact(['meals', 'myFoods'], () => { fn(); mfUsesAdd(items); });
  if (!ok) window.alert('保存できませんでした');
  return ok;
}
function mealPresetBody(pi) {
  const pr = mealStore.presets[pi];
  if (!pr) return '';
  const edit = mealAcc.p === pi && mealAcc.pm === 'edit';
  return mealItemRows(pr.items, null) +
    (edit ? '<div class="ml-note">上の入力フォームで追加・削除できるよ</div>' : '');
}
/* チートミール（推定）は倍率管理とぶつかるため品目編集の対象外（v382） */
function mealIsCheatItem(it) { return it.name === 'チートミール（推定）' && it.label === '推定'; }
function mealItemRows(items, delFn, editIdx) {
  if (!items.length) return '';
  /* グラム不明（label空）は量表示なし。PFC未入力の品目だけ赤い小印を付ける（v381）。
     フォームの品目行（delFnあり）はタップで入力欄へ読み込んで直せる（v382。✕は削除だけ） */
  return items.map((it, ii) => {
    const inner = '<span class="ml-fn">' + escapeHtml(it.name) + '</span>' +
      (it.label ? '<span class="ml-fa">' + escapeHtml(it.label) + '</span>' : '') +
      (mealItemPfcComplete(it) ? '' : '<span class="pfc-miss ml-miss">未入力あり</span>') +
      '<span class="ml-fk">' + mlFmt(mealItemKcal(it)) + ' <small>kcal</small></span>';
    const main = (delFn && !mealIsCheatItem(it))
      ? '<button type="button" class="ml-item-main" aria-label="' + escapeHtml(it.name) + 'を編集" onclick="mealItemEditStart(' + ii + ')">' + inner + '</button>'
      : '<span class="ml-item-main">' + inner + '</span>';
    return '<div class="ml-item' + (editIdx === ii ? ' editing' : '') + '">' + main +
      (delFn ? '<button type="button" class="ml-del" aria-label="この品目を削除" onclick="' + delFn + '(' + ii + ')">✕</button>' : '') + '</div>';
  }).join('');
}
/* ===== 品目の後から編集（v382） =====
   フォームの品目行タップで入力欄へ読み込み、「変更を反映」で同じ位置の品目だけ差し替える。
   kcalだけ記録した品目へ後からPFCを埋めるための入口。読み込んだkcalは手入力扱いで守り、
   PFC計算が超えたら既存の上書き確認を通す */
function mealFormContext() {
  if (mealEditEntry) return { mode: 'entry', items: mealEditEntry.items };
  if (mealEditRecipe >= 0 && mealRecipes()[mealEditRecipe] && mealRecipeWork) return { mode: 'recipe', items: mealRecipeWork.items };
  if (mealEditPreset >= 0 && mealStore.presets[mealEditPreset]) return { mode: 'edit', items: mealEditWork ? mealEditWork.items : [] };
  return { mode: 'draft', items: mealDraft.items };
}
function mealFormValues() {
  const v = id => { const e = document.getElementById(id); return e ? e.value : null; };
  if (v('mealName') === null) return null;
  const kEl = document.getElementById('mealKcal');
  return { name: v('mealName'), g: v('mealG'), kcal: v('mealKcal'), p: v('mealP'), f: v('mealF'), c: v('mealC'),
           manual: (kEl && kEl.dataset && kEl.dataset.manual === '1') ? '1' : '' };
}
function mealFormRestore(vals) {
  if (!vals) return;
  const set = (id, val) => { const e = document.getElementById(id); if (e) e.value = val; };
  set('mealName', vals.name); set('mealG', vals.g); set('mealKcal', vals.kcal);
  set('mealP', vals.p); set('mealF', vals.f); set('mealC', vals.c);
  const kEl = document.getElementById('mealKcal');
  if (kEl) kEl.dataset.manual = vals.manual || '';
}
function mealFormHasInput(vals) {
  return !!vals && [vals.name, vals.g, vals.kcal, vals.p, vals.f, vals.c].some(x => String(x).trim() !== '');
}
function mealFormDirty(vals, loaded) {
  return !!vals && !!loaded && ['name', 'g', 'kcal', 'p', 'f', 'c'].some(k => vals[k] !== loaded[k]);
}
window.mealItemEditStart = async function (ii) {
  const ctx = mealFormContext();
  const it = ctx.items[ii];
  if (!it || mealIsCheatItem(it)) return;
  if (mealItemEdit && mealItemEdit.mode === ctx.mode && mealItemEdit.idx === ii) return;
  const cur = mealFormValues();
  if (mealItemEdit) {
    /* 別の品目へ切り替える。変更が未反映なら確認してから（勝手に消さない） */
    if (mealFormDirty(cur, mealItemEdit.loaded) &&
        !(await askConfirm('編集中の変更は反映されません。別の品目に切り替えますか？', '切り替える'))) return;
  } else if (mealFormHasInput(cur)) {
    window.alert('入力中の内容があります。先に「食品追加」するか、入力を消してから品目をタップしてください');
    return;
  }
  const form = { name: it.name, g: it.g > 0 ? String(it.g) : '', kcal: String(it.kcal),
                 p: it.p === null ? '' : String(it.p), f: it.f === null ? '' : String(it.f),
                 c: it.c === null ? '' : String(it.c), manual: '1' };
  mealItemEdit = { mode: ctx.mode, idx: ii, orig: JSON.parse(JSON.stringify(it)),
                   form: form, loaded: Object.assign({}, form), justLoaded: true,
                   /* グラム連動の基準（v479）：元のグラム分のkcal・PFC。グラム不明の品目は
                      基準なしで始め、グラムを入れて手直しした時点から比例が始まる */
                   scale: it.g > 0 ? { g: it.g, kcal: it.kcal,
                     p: it.p == null ? null : it.p, f: it.f == null ? null : it.f,
                     c: it.c == null ? null : it.c, manual: '1' } : null,
                   scaleOff: false };
  renderMeal();
  const b = document.getElementById('mealBody');
  if (b) b.scrollTop = 0; /* 入力欄が見える所まで戻す */
};
window.mealItemEditCancel = function () {
  if (!mealItemEdit) return;
  mealItemEdit = null;
  renderMeal();
};
window.mealItemEditApply = async function () {
  if (!mealItemEdit || mealFormBusy) return;
  mealFormBusy = true;
  try {
    const ctx = mealFormContext();
    if (ctx.mode !== mealItemEdit.mode || !ctx.items[mealItemEdit.idx]) { mealItemEdit = null; renderMeal(); return; }
    const r = await mealFormItemResolve();
    if (r.status === 'empty') { window.alert('食品名を入れて'); return; }
    if (r.status !== 'item') return; /* エラー・上書き確認の取りやめは編集のまま戻る */
    const orig = mealItemEdit.orig;
    const item = Object.assign({}, orig, r.item);
    if (item.g === orig.g && orig.label) item.label = orig.label; /* 量が同じなら元の量表示を保つ */
    /* 微量栄養素（v465→v479）：名前が同じでグラムだけ変わった時は同じ倍率で計算し直して
       残す（miPartialも維持）。名前が変わった時・グラム不明になった時は古い値が嘘に
       なるため落とす。公式辞書を選び直して新しい値が付いている時はそちらを残す */
    if ((orig.mi || orig.miPartial) && !r.item.mi && (item.name !== orig.name || item.g !== orig.g)) {
      if (item.name === orig.name && item.g > 0 && orig.g > 0 && Array.isArray(orig.mi)) {
        item.mi = orig.mi.map(v => Math.round(v * item.g / orig.g * 10000) / 10000);
      } else {
        delete item.mi; delete item.miPartial;
      }
    }
    /* 辞書由来の品目は、名前・グラム・kcal・PFCのどれかが変わったらつながりを外す（v448。
       グラムだけの変更も、記録済みの量を変える操作なので成分との対応が崩れるため外す） */
    if (item.name !== orig.name || item.g !== orig.g || item.kcal !== orig.kcal ||
        item.p !== orig.p || item.f !== orig.f || item.c !== orig.c) delete item.mf;
    ctx.items[mealItemEdit.idx] = item;
    mealItemEdit = null;
    renderMeal();
  } finally { mealFormBusy = false; }
};
/* 品目を消した時の編集中位置の調整（編集中の品目自体を消したら編集も解除） */
function mealItemEditDeleted(ii) {
  if (!mealItemEdit) return;
  if (ii === mealItemEdit.idx) mealItemEdit = null;
  else if (ii < mealItemEdit.idx) mealItemEdit.idx--;
}
/* ===== 品目編集のグラム連動（v479） =====
   編集開始時のグラムとkcal・PFCを基準に持ち、グラム変更で全部比例させる。
   kcal・PFCを手で直したら表示中の値が今のグラム分の新しい基準になる
   （PFCを直しても手入力kcalは上書きしない。基準は表示の写しで持つため）。
   名前が元の名前と違う間は比例しない（別の食品になった扱い。戻せば再開）。
   候補（公式辞書・My辞書・履歴）を選んだら基準は捨てて、そちらの決まりに任せる。
   入力監視は extras-tail.js から呼ぶ */
function mealItemScaleSnapshot(gram) {
  const num = id => {
    const e = document.getElementById(id);
    if (!e || e.value === '') return null;
    const v = parseFloat(e.value);
    return isFinite(v) && v >= 0 ? v : null;
  };
  const kEl = document.getElementById('mealKcal');
  return { g: gram, kcal: num('mealKcal'), p: num('mealP'), f: num('mealF'), c: num('mealC'),
           manual: (kEl && kEl.dataset && kEl.dataset.manual === '1') ? '1' : '' };
}
/* kcal・PFCの手直し：表示中の値を新しい基準にする。グラムが空欄・0の間は
   保留（g:0）にして、次にグラムが入った時点でそのグラム分の基準として確定する */
function mealItemScaleRebase() {
  if (!mealItemEdit || mealItemEdit.scaleOff) return;
  const gEl = document.getElementById('mealG');
  const gv = gEl ? parseFloat(gEl.value) : NaN;
  mealItemEdit.scale = mealItemScaleSnapshot(isFinite(gv) && gv > 0 ? gv : 0);
}
function mealItemScaleFill() {
  if (!mealItemEdit || mealItemEdit.scaleOff || !mealItemEdit.scale) return;
  const nameEl = document.getElementById('mealName');
  if (!nameEl || nameEl.value !== mealItemEdit.orig.name) return;
  const gEl = document.getElementById('mealG');
  const gv = gEl ? parseFloat(gEl.value) : NaN;
  if (!isFinite(gv) || gv <= 0) return; /* 空欄・0では値をそのまま置く（v403と同じ） */
  const s = mealItemEdit.scale;
  if (!(s.g > 0)) { s.g = gv; return; } /* 保留基準を今のグラムで確定。表示はそのまま */
  const ratio = gv / s.g;
  const set = (id, v) => { const e = document.getElementById(id); if (e) e.value = v; };
  /* 丸めは辞書連動と同じ（PFC小数1桁）。基準のグラムに戻したら元の値をそのまま戻す。
     未入力（null）は空欄のまま、比例で埋めない */
  const r1 = v => v === null ? '' : String(gv === s.g ? v : Math.round(v * ratio * 10) / 10);
  set('mealP', r1(s.p)); set('mealF', r1(s.f)); set('mealC', r1(s.c));
  const kEl = document.getElementById('mealKcal');
  if (kEl) {
    kEl.value = s.kcal === null ? '' : String(gv === s.g ? s.kcal : Math.round(s.kcal * ratio));
    /* 比例で出したkcalは自動値（上書き確認を出さない）。基準のグラムに戻した時だけ
       元の手入力扱いに戻す */
    kEl.dataset.manual = gv === s.g ? (s.manual || '') : '';
  }
}
function mealItemScaleCandidateOff() {
  if (mealItemEdit) mealItemEdit.scaleOff = true;
}

/* ===== Myレシピ（v324、v401でタブ化。材料の総量で登録し、グラムで小分けして1品として記録） ===== */
function mealRecipes() { return (mealStore && Array.isArray(mealStore.recipes)) ? mealStore.recipes : []; }
function recipeDictByName() {
  const byName = {}, D = window.PPLFoodData;
  if (D) D.groups.forEach(g => g.ks.forEach(k => { if (k.mi) byName[k.fn] = k; }));
  return byName;
}
const mrRound = (v, d) => { const m = Math.pow(10, d); return Math.round(v * m) / m; };
/* 材料合計から100gあたりの確定値を作る。完成重量が無ければ材料合計で割る。
   微量栄養素は材料品目自身の値（My辞書・公式辞書・履歴由来）を優先し、無ければ辞書名で引く。
   どちらも無い材料・一部不明の材料があれば一部不明にする（v549） */
const RECIPE_INCOMPLETE_MSG = 'PFCやグラムが未入力の材料があるため、Myレシピに登録できません。材料をそろえてください';
function recipeItemsComplete(items) {
  return (items || []).length > 0 && items.every(it => mealItemPfcComplete(it) && it.g > 0);
}
function recipePer100(items, finishedG) {
  /* 未入力材料が混ざると100gあたりの値が嘘になるため、ここでも弾く（v381） */
  if (!recipeItemsComplete(items)) return null;
  const byName = recipeDictByName();
  let kcal = 0, pp = 0, ff = 0, cc = 0, totalG = 0, partial = false;
  const mi = MICRO_DEFS.map(() => 0);
  (items || []).forEach(it => {
    kcal += Number(it.kcal) || 0; pp += it.p; ff += it.f; cc += it.c; totalG += it.g;
    if (Array.isArray(it.mi) && (it.mi.length === 9 || it.mi.length === 10 || it.mi.length === 13)) {
      it.mi.forEach((v, i) => { mi[i] += Number(v) || 0; }); /* 品目の値は食べた量分そのまま */
      if (it.miPartial || it.mi.length < 13) partial = true;
    } else {
      const k = byName[it.name];
      if (k) k.mi.forEach((v, i) => { mi[i] += v * it.g / 100; });
      else partial = true;
    }
  });
  const denom = finishedG || totalG;
  if (!denom) return null;
  const per = v => mrRound(v / denom * 100, 3);
  return { kcal: per(kcal), p: per(pp), f: per(ff), c: per(cc), mi: mi.map(per), miPartial: partial, totalG: totalG };
}
function recipePortionItem(recipe, gram) {
  const per = recipe.per100, r = gram / 100;
  const item = { name: recipe.name || '名前なし', kcal: mrRound(per.kcal * r, 1), p: mrRound(per.p * r, 1), f: mrRound(per.f * r, 1), c: mrRound(per.c * r, 1), g: gram, label: gram + 'g',
    mi: per.mi.map(v => mrRound(v * r, 4)) };
  if (per.miPartial) item.miPartial = true;
  return item;
}
function recipeParseFinished(str) {
  const t = String(str == null ? '' : str).trim();
  if (!t) return { ok: true, value: null };
  const n = Number(t);
  if (!isFinite(n) || Math.round(n) !== n || n < 1 || n > 10000) return { ok: false, value: null };
  return { ok: true, value: n };
}
/* 一覧の名前変更（v404）：セット一覧と同じく、名前タップで大きい入力枠になり
   離れたら保存（10文字まで）。同名は止めて元の名前に戻す */
function mealRecipeNameCommit(ri) {
  const r = mealRecipes()[ri];
  const i = document.getElementById('mealRecipeNameEditIn');
  const v = i ? i.value.trim().slice(0, 10) : (r ? r.name : '');
  mealRecipeNameEdit = -1;
  if (!r || r.name === v) return true;
  if (v && mealRecipes().some((x, xi) => xi !== ri && x.name === v)) { window.alert('同じ名前のMyレシピがあります'); return false; }
  return mealMut(() => { mealStore.recipes[ri].name = v; });
}
window.mealRecipeNameEditStart = function (ri) {
  if (mealRecipeNameEdit === ri) return;
  if (mealRecipeNameEdit >= 0 && !mealRecipeNameCommit(mealRecipeNameEdit)) { renderMeal(); return; }
  mealRecipeNameEdit = ri; renderMeal();
  setTimeout(() => { const i = document.getElementById('mealRecipeNameEditIn'); if (i) { i.focus(); try { i.select(); } catch (e) {} } }, 30);
};
window.mealRecipeNameSave = function (ri) { if (mealRecipeNameEdit !== ri) return; mealRecipeNameCommit(ri); renderMeal(); };
/* 開いた中の完成重量の保存（v404）。完了で一覧に入った時点で登録済みで、
   保存は完成重量の確定用（記録できるかどうかには関係しない）。ボタンは開いたらいつも出す。
   保存したらアコーディオンを閉じ、名前の横に総量グラムを表示する（v405） */
window.mealRecipeFinInput = function (ri, el) { mealRecipeFinDrafts[ri] = el.value; };
window.mealRecipeSave = function (ri) {
  const r = mealRecipes()[ri];
  if (!r) return;
  const fin = recipeParseFinished(ri in mealRecipeFinDrafts ? mealRecipeFinDrafts[ri] : (r.finishedG ? String(r.finishedG) : ''));
  if (!fin.ok) { window.alert('完成後の総量は1〜10000gで入れてください'); return; }
  const per = recipePer100(r.items, fin.value);
  if (!per) { window.alert(RECIPE_INCOMPLETE_MSG); return; }
  const recipe = { name: r.name, items: r.items, finishedG: fin.value,
    per100: { kcal: per.kcal, p: per.p, f: per.f, c: per.c, mi: per.mi, miPartial: per.miPartial } };
  if (!mealMut(() => { mealStore.recipes[ri] = recipe; })) return;
  delete mealRecipeFinDrafts[ri];
  closePad();
  mealRecipeOpen = -1; /* 保存したら閉じる（v405） */
  hubRecipeOpen = -1; hubRecipeGram = '';
  window.alert('保存した'); /* v458：無言だった保存に手応えを足す */
  renderMeal();
};
/* Myレシピの中身（材料・総量）。グラム入力と記録はホームだけ（ctx = 'hub'）。
   食事ページ（ctx = 'meal'）では記録せず、完成重量と保存を出す（v404） */
function mealRecipeBody(ri, ctx) {
  const r = mealRecipes()[ri];
  if (!r) return '';
  const hub = ctx === 'hub';
  const gramStr = hubRecipeGram;
  const gram = parseFloat(gramStr);
  const prev = (isFinite(gram) && gram >= 1 && gram <= 2000)
    ? (() => { const it = recipePortionItem(r, Math.round(gram)); return mlFmt(it.kcal) + 'kcal（P' + mlFmt1(it.p) + ' F' + mlFmt1(it.f) + ' C' + mlFmt1(it.c) + '）'; })()
    : 'グラムを入れると換算します';
  const totalG = r.items.reduce((a, it) => a + (Number(it.g) || 0), 0);
  const totalKcal = r.items.reduce((a, it) => a + (Number(it.kcal) || 0), 0);
  return mealItemRows(r.items, null) +
    '<div class="mr-prev mr-total">総量 ' + mlFmt(r.finishedG || totalG) + 'g／総' + mlFmt(totalKcal) + 'kcal／100gあたり ' + mlFmt(r.per100.kcal) + 'kcal' +
    (r.finishedG ? '（材料合計 ' + mlFmt(totalG) + 'g）' : '') + '</div>' +
    (r.per100.miPartial ? '<div class="ml-note">微量栄養素は一部不明（手入力の材料を含む）</div>' : '') +
    (hub ? '<div class="mr-gramrow"><span class="set-unit gin-unit mr-gunit"><input id="hubRecipeGram" aria-label="食べた量（g）" class="ml-gin mr-gin" type="text" readonly inputmode="none" placeholder="食べた量" value="' + escapeHtml(gramStr) + '" oninput="mealRecipeGramInput(' + ri + ',\'hub\')"><i>g</i></span>' +
    '<span class="mr-prev" id="hubRecipeGramPrev">' + escapeHtml(prev) + '</span></div>' +
    '<div class="ml-acts mr-acts"><button type="button" class="ml-go" onclick="hubRecipeRecord(' + ri + ')">記録</button></div>' +
    '<div class="mr-padslot"></div>' :
    '<div class="mr-gramrow"><span class="set-unit gin-unit mr-gunit"><input aria-label="完成後の総量（g）" class="ml-gin mr-fin" type="text" readonly inputmode="none" placeholder="完成後の総量" value="' + escapeHtml(ri in mealRecipeFinDrafts ? mealRecipeFinDrafts[ri] : (r.finishedG ? String(r.finishedG) : '')) + '" oninput="mealRecipeFinInput(' + ri + ',this)"><i>g</i></span>' +
    '<span class="mr-prev">空なら材料合計で換算します</span></div>' +
    '<div class="ml-acts mr-acts"><button type="button" class="ml-go" onclick="mealRecipeSave(' + ri + ')">保存</button></div>' +
    '<div class="mr-padslot"></div>');
}
window.mealRecipeGramInput = function (ri) {
  const el = document.getElementById('hubRecipeGram');
  hubRecipeGram = el ? el.value : '';
  const pv = document.getElementById('hubRecipeGramPrev'), r = mealRecipes()[ri];
  if (!pv || !r) return;
  const gram = parseFloat(hubRecipeGram);
  if (isFinite(gram) && gram >= 1 && gram <= 2000) {
    const it = recipePortionItem(r, Math.round(gram));
    pv.textContent = mlFmt(it.kcal) + 'kcal（P' + mlFmt1(it.p) + ' F' + mlFmt1(it.f) + ' C' + mlFmt1(it.c) + '）';
  } else pv.textContent = 'グラムを入れると換算します';
};
function mealRecipesHtml() {
  const recipes = mealRecipes();
  if (!recipes.length) return '<div class="ml-empty">Myレシピなし（上のフォームで材料の総量を集めて「Myレシピ登録」を押すと登録できます）</div>';
  return recipes.map((r, ri) => {
    const open = mealRecipeOpen === ri;
    if (mealRecipeNameEdit === ri) return '<div class="ml-card ml-pcard ml-rcard" data-ri="' + ri + '"><div class="ml-hd"><span class="ml-no">' + (ri + 1) + '</span>' +
      '<input id="mealRecipeNameEditIn" aria-label="料理名" class="ml-nameedit" type="text" maxlength="10" autocomplete="off" value="' + escapeHtml(r.name || '') + '" onblur="mealRecipeNameSave(' + ri + ')" onkeydown="if(event.key===\'Enter\'){this.blur();}">' +
      '</div><div class="ml-bd"></div></div>';
    return '<div class="ml-card ml-pcard ml-rcard' + (open ? ' open' : '') + '" data-ri="' + ri + '"><div class="ml-hd mr-rowhd" onclick="mealRecipeRowTap(event,' + ri + ')">' +
      '<span class="ml-no">' + (ri + 1) + '</span>' +
      (r.name ? '<span class="ml-pname ml-nametap mr-hname" onclick="event.stopPropagation();mealRecipeNameEditStart(' + ri + ')">' + escapeHtml(r.name) + '</span>'
              : '<span class="ml-nametap empty" onclick="event.stopPropagation();mealRecipeNameEditStart(' + ri + ')">名前をつける</span>') +
      (r.finishedG ? '<span class="ml-fa mr-fing">' + mlFmt(r.finishedG) + 'g</span>' : '') + /* 総量は表示だけ（v405。タップは行タップ開閉に任せる） */
      '<span class="ml-mk mr-mk"><b>' + mlFmt(r.per100.kcal) + '</b> kcal<span class="mr-per">/100g</span></span>' +
      '<button type="button" class="ex-edit" onclick="mealRecipeEditStart(' + ri + ')">編集</button>' +
      '<button type="button" class="ml-icobtn" onclick="mealRecipeDelete(' + ri + ')" aria-label="Myレシピを削除">✕</button>' +
      '<button type="button" class="ml-chevbtn" onclick="mealToggleRecipe(' + ri + ')" aria-label="Myレシピを開く"><span class="ex-toggle-icon' + (open ? ' is-open' : '') + '"></span></button></div>' +
      '<div class="ml-bd">' + (open ? mealRecipeBody(ri, 'meal') : '') + '</div></div>';
  }).join('');
}
window.mealRecipeRowTap = function (e, ri) { if (e.target.closest('button') || e.target.closest('.ml-nametap')) return; mealToggleRecipe(ri); };
/* ホームのMyレシピ一覧：記録専用（編集・赤✕なし）。行は食事セット一覧と同じ形で、
   左に番号・名前、右にkcal・記録・シェブロン。記録を押すと開いてグラム入力が出る */
function hubRecipesHtml() {
  const recipes = mealRecipes();
  if (!recipes.length) return '<div class="ml-empty">Myレシピなし</div>';
  return recipes.map((r, ri) => {
    const open = hubRecipeOpen === ri;
    return '<div class="ml-card ml-pcard hub-rcard' + (open ? ' open' : '') + '"><div class="ml-hd" onclick="hubRecipeRowTap(event,' + ri + ')">' +
    '<span class="ml-no">' + (ri + 1) + '</span>' +
    '<span class="ml-pname mr-hname">' + escapeHtml(r.name || '名前なし') + '</span>' +
    '<span class="ml-mk"><b>' + mlFmt(r.per100.kcal) + '</b> kcal<span class="mr-per">/100g</span></span>' +
    '<button type="button" class="ex-edit" onclick="hubRecipeRecordStart(' + ri + ')">記録</button>' +
    '<button type="button" class="ml-chevbtn" onclick="hubToggleRecipe(' + ri + ')" aria-label="Myレシピを開く"><span class="ex-toggle-icon' + (open ? ' is-open' : '') + '"></span></button>' +
    '</div><div class="ml-bd hub-pbd' + (open ? ' show' : '') + '">' + (open ? mealRecipeBody(ri, 'hub') : '') + '</div></div>';
  }).join('');
}
window.mealToggleRecipe = function (ri) {
  closePad(); /* 中身を差し替える前に、差し込み中のテンキーを戻す（v325） */
  const cards = document.querySelectorAll('#mealBody .ml-rcard');
  const next = mealRecipeOpen === ri ? -1 : ri;
  if (!cards.length) { mealRecipeOpen = next; renderMeal(); return; }
  mealKeepPos(cards[ri], () => {
    mealRecipeOpen = next;
    cards.forEach((c, i) => {
      const o = mealRecipeOpen === i, was = c.classList.contains('open');
      const cv = c.querySelector('.ex-toggle-icon');
      if (cv) cv.classList.toggle('is-open', o);
      const bd = c.querySelector('.ml-bd');
      if (o && bd) bd.innerHTML = mealRecipeBody(i, 'meal');
      if (bd && was !== o) accAnim(bd, o, () => c.classList.add('open'), () => c.classList.remove('open'));
      else c.classList.toggle('open', o);
    });
  });
  if (next >= 0) setTimeout(() => mlScrollCardBottom(cards[next], document.getElementById('mealBody')), 220); /* 動きが終わってから送る（v484） */
};
window.hubRecipeRowTap = function (e, ri) { if (e.target.closest('button')) return; hubToggleRecipe(ri); };
window.hubRecipeRecordStart = function (ri) { if (hubRecipeOpen !== ri) hubToggleRecipe(ri); };
window.hubToggleRecipe = function (ri) {
  closePad(); /* 中身を差し替える前に、差し込み中のテンキーを戻す（v325） */
  const cards = document.querySelectorAll('#hubBody .hub-rcard');
  const next = hubRecipeOpen === ri ? -1 : ri;
  if (!cards.length) { hubRecipeOpen = next; hubRecipeGram = ''; renderHub(); return; }
  hubRecipeOpen = next;
  hubRecipeGram = '';
  cards.forEach((c, i) => {
    const o = hubRecipeOpen === i;
    c.classList.toggle('open', o);
    const cv = c.querySelector('.ex-toggle-icon');
    if (cv) cv.classList.toggle('is-open', o);
    const bd = c.querySelector('.ml-bd');
    if (bd && bd.classList.contains('show') !== o) {
      if (o) bd.innerHTML = mealRecipeBody(i, 'hub');
      accAnim(bd, o, () => bd.classList.add('show'), () => bd.classList.remove('show'));
    }
  });
  if (next >= 0) { /* 開いたら記録ボタンが下タブの上に見える所まで送る（v326と同じ送り方） */
    const acts = cards[next] && cards[next].querySelector('.ml-acts');
    if (acts) {
      const dy = acts.getBoundingClientRect().bottom - (window.innerHeight - 104);
      if (dy > 0) window.scrollBy({ top: dy, behavior: 'smooth' });
    }
  }
};
window.hubRecipeRecord = function (ri) {
  const r = mealRecipes()[ri];
  if (!r) return;
  const gram = Math.round(parseFloat(hubRecipeGram));
  if (!isFinite(gram) || gram < 1 || gram > 2000) { window.alert('グラムは1〜2000gで入れてください'); return; }
  const item = recipePortionItem(r, gram);
  const t = dstr(new Date()); /* ホームの記録は今日の分（食事セット記録と同じ） */
  if (mealMut(() => {
    if (!mealStore.days[t]) mealStore.days[t] = [];
    mealStore.days[t].push({ items: [item], src: 'recipe', srcName: r.name || 'Myレシピ' }); /* 由来は記録時点で固定（v409） */
  })) { closePad(); hubRecipeGram = ''; hubRecipeOpen = -1; window.alert('記録した'); renderHub(); }
};
window.mealRecipeDelete = async function (ri) {
  closePad();
  const r = mealRecipes()[ri];
  if (!r) return;
  if (!(await askConfirm('Myレシピ「' + escapeHtml(r.name) + '」を削除しますか？', '削除'))) return;
  if (mealMut(() => { mealStore.recipes.splice(ri, 1); })) {
    if (mealRecipeOpen === ri) mealRecipeOpen = -1; else if (mealRecipeOpen > ri) mealRecipeOpen--;
    const nd = {}; Object.keys(mealRecipeFinDrafts).forEach(k => { const n = Number(k); if (n < ri) nd[n] = mealRecipeFinDrafts[k]; else if (n > ri) nd[n - 1] = mealRecipeFinDrafts[k]; }); mealRecipeFinDrafts = nd;
    if (mealRecipeNameEdit === ri) mealRecipeNameEdit = -1; else if (mealRecipeNameEdit > ri) mealRecipeNameEdit--;
    if (hubRecipeOpen === ri) { hubRecipeOpen = -1; hubRecipeGram = ''; } else if (hubRecipeOpen > ri) hubRecipeOpen--;
    if (mealEditRecipe === ri) { mealEditRecipe = -1; mealRecipeWork = null; } else if (mealEditRecipe > ri) mealEditRecipe--;
    window.alert('削除した');
    renderMeal();
  }
};
window.mealRecipeEditStart = function (ri) {
  const r = mealRecipes()[ri];
  if (!r) return;
  mealEditRecipe = ri;
  mealRecipeWork = { items: JSON.parse(JSON.stringify(r.items)) };
  mealEditPreset = -1; mealEditWork = null; mealEditEntry = null; mealNameEdit = -1; mealRecipeNameEdit = -1;
  mealListOpen = ''; mealRecipeOpen = -1;
  mealAcc = { e: -1, p: -1, pm: '' };
  renderMeal();
  const b = document.getElementById('mealBody');
  if (b) setTimeout(() => { b.scrollTop = 0; }, 30);
};
window.mealCancelRecipeEdit = function () {
  mealItemEdit = null;
  const ri = mealEditRecipe;
  mealEditRecipe = -1; mealRecipeWork = null;
  mealListOpen = 'recipe'; mealRecipeOpen = ri; /* キャンセルしたらMyレシピ一覧へ戻って見せる（v453） */
  renderMeal();
};
window.mealDelRecipeWorkItem = function (ii) { if (mealRecipeWork) { mealItemEditDeleted(ii); mealRecipeWork.items.splice(ii, 1); renderMeal(); } };
/* セット一覧の中身（v453：畳んだ見出しの下に置く。行の形は現行通り） */
function mealPresetListHtml() {
  if (!mealStore.presets.length) return '<div class="ml-empty">セットなし（上のフォームで食品を集めて「セット登録」を押すと登録できます）</div>';
  return mealStore.presets.map((pr, pi) => {
    const open = mealAcc.p === pi;
    if (mealNameEdit === pi) return '<div class="ml-card ml-pcard"><div class="ml-hd"><span class="ml-no">' + (pi + 1) + '</span>' +
      '<input id="mealNameEditIn" aria-label="セット名" class="ml-nameedit" type="text" maxlength="4" value="' + escapeHtml(pr.name || '') + '" onblur="mealNameSave(' + pi + ')" onkeydown="if(event.key===\'Enter\'){this.blur();}">' +
      '</div><div class="ml-bd"></div></div>';
    return '<div class="ml-card ml-pcard' + (open ? ' open' : '') + '"><div class="ml-hd">' +
      '<button type="button" class="ml-grow" onclick="mealTogglePreset(' + pi + ',\'view\')"><span class="ml-no">' + (pi + 1) + '</span>' + (pr.name ? '<span class="ml-pname ml-nametap" onclick="event.stopPropagation();mealNameEditStart(' + pi + ')">' + escapeHtml(pr.name) + '</span>' : '<span class="ml-nametap empty" onclick="event.stopPropagation();mealNameEditStart(' + pi + ')">名前をつける</span>') +
      '<span class="ml-mk"><b>' + mlFmt(mealItemsKcal(pr.items)) + '</b> kcal</span></button>' +
      '<button type="button" class="ex-edit" onclick="mealTogglePreset(' + pi + ',\'edit\')">編集</button>' +
      '<button type="button" class="ml-icobtn" onclick="mealDelPreset(' + pi + ')" aria-label="プリセットを削除">✕</button>' +
      '<button type="button" class="ml-chevbtn" onclick="mealTogglePreset(' + pi + ',\'view\')" aria-label="セットの中身を開く"><span class="ex-toggle-icon' + (open ? ' is-open' : '') + '"></span></button></div>' +
      '<div class="ml-bd">' + (open ? mealPresetBody(pi) : '') + '</div></div>';
  }).join('');
}
/* 畳んだ一覧の見出し行＋中身（v453）。見出しは藤紫14px、シェブロンは一段目基準（8px・金）。
   開いた見出しは左2px金縦線＋金20%膜を見出し行だけに（開いた見出し基準） */
function mealListSectionHtml(kind, title, inner) {
  const open = mealListOpen === kind;
  return '<button type="button" class="ml-listhd' + (open ? ' open' : '') + '" data-list="' + kind + '" aria-expanded="' + open + '" onclick="mealListToggle(\'' + kind + '\')">' +
    '<span class="ml-listttl">' + title + '</span>' +
    '<span class="ex-toggle-icon' + (open ? ' is-open' : '') + '"></span></button>' +
    (open ? '<div class="ml-listbd">' + inner + '</div>' : '');
}
/* 一覧見出しのシェブロン回転（v497）：開閉で描き直すため transition では動かない。
   描き直し直後に回転再生の印を付け、閉じる側と開く側の両方を回す */
function listChevAnim(rootSel, oldKind, next) {
  const mark = (kind, cls) => {
    if (!kind) return;
    const hd = document.querySelector(rootSel + ' .ml-listhd[data-list="' + kind + '"]');
    const cv = hd ? hd.querySelector('.ex-toggle-icon') : null;
    if (cv) cv.classList.add(cls);
  };
  if (oldKind && oldKind !== next) mark(oldKind, 'chev-anim-close');
  if (next && next !== oldKind) mark(next, 'chev-anim-open');
}
window.mealListToggle = function (kind) {
  const next = mealListOpen === kind ? '' : kind; /* 排他：同時に開くのは1つ */
  if (next && next !== mealListOpen) { /* 一覧を切り替えたら、離れる一覧の中で開いていた行は閉じる（v467） */
    if (next !== 'preset') { mealAcc.p = -1; mealAcc.pm = ''; }
    if (next !== 'recipe') mealRecipeOpen = -1;
  }
  const oldBd = document.querySelector('#mealBody .ml-listbd');
  const oldKind = mealListOpen, oldClone = oldBd ? oldBd.cloneNode(true) : null, oldH = oldBd ? oldBd.offsetHeight : 0;
  mealListOpen = next;
  renderMeal();
  listChevAnim('#mealBody', oldKind, next);
  const newBd = document.querySelector('#mealBody .ml-listbd');
  if (newBd && next && next !== oldKind) accAnim(newBd, true, null, null);
  if (oldClone && oldKind && oldKind !== next) accCloneClose(oldClone, document.querySelector('#mealBody .ml-listhd[data-list="' + oldKind + '"]'), oldH);
};
/* 行き先ボタンの有効・無効（v453）：追加リストに品目があるか、フォームに食品名が入っていれば押せる */
function mealDestSync() {
  const nameEl = document.getElementById('mealName');
  const has = mealDraft.items.length > 0 || !!(nameEl && nameEl.value.trim());
  document.querySelectorAll('#mealBody .ml-destbtn').forEach(b => { b.disabled = !has; });
}
function renderMeal() {
  const body = document.getElementById('mealBody');
  if (!body || !mealDate) return;
  /* 品目編集中は再描画で入力欄が消えないよう、現在の入力を控えて後で戻す（v382） */
  if (mealItemEdit && !mealItemEdit.justLoaded) {
    const curVals = mealFormValues();
    if (curVals) mealItemEdit.form = curVals;
  }
  const npEl = document.getElementById('numpad');
  if (npEl && npEl.classList.contains('np-inline')) closePad(); /* 差し込み先ごと消える前にテンキーを戻す（v325） */
  const today = dstr(new Date());
  if (mealPendingEdit) {
    const pe = mealPendingEdit; mealPendingEdit = null;
    const src = mealEntriesOn(mealDate)[pe.e];
    if (src) { mealEditEntry = { e: pe.e, items: JSON.parse(JSON.stringify(src.items)) }; mealEditPreset = -1; mealAcc = { e: -1, p: -1, pm: '' }; /* 枠編集では下のアコーディオンは全部閉じて始める */ }
  }
  const fEntry = mealEditEntry;
  const dp = mealDate.split('-').map(Number);
  const dlabel = dp[1] + '月' + dp[2] + '日（' + '日月火水木金土'[new Date(dp[0], dp[1] - 1, dp[2]).getDay()] + '）';
  const showDate = mealDate !== today; /* 日付は過去日の時だけ出す（全部共通のルール） */
  let h = '';
  const fEdit = mealEditPreset >= 0 && mealStore.presets[mealEditPreset] ? mealEditPreset : -1;
  const fRecipe = (!fEntry && mealEditRecipe >= 0 && mealRecipes()[mealEditRecipe] && mealRecipeWork) ? mealEditRecipe : -1;
  const fEditing = !!fEntry || fEdit >= 0 || fRecipe >= 0; /* 編集中は行き先ボタンを出さない（v453） */
  const fItems = fEntry ? fEntry.items : fRecipe >= 0 ? mealRecipeWork.items : fEdit >= 0 ? (mealEditWork ? mealEditWork.items : []) : mealDraft.items;
  const fMode = fEntry ? 'entry' : fRecipe >= 0 ? 'recipe' : fEdit >= 0 ? 'edit' : 'draft';
  if (mealItemEdit && (mealItemEdit.mode !== fMode || mealItemEdit.idx >= fItems.length)) mealItemEdit = null;
  h += helpBtn('meals') + '<button type="button" class="mf-addbtn" onclick="openMyFoodPage()">My辞書追加</button>';
  h += '<div class="ml-card ml-draft">' +
    (fEntry ? '<div class="ml-hd"><span class="ml-no gold">編集中' + (showDate ? '　' + dlabel : '') + '</span><button type="button" class="ex-edit" onclick="mealCancelEntryEdit()">キャンセル</button></div>'
      : showDate ? '<div class="ml-hd"><span class="ml-no gold">' + dlabel + '</span></div>' : '') +
    (fRecipe >= 0 ? '<div class="ml-hd"><span class="ml-no gold">編集中　' + escapeHtml(mealRecipes()[fRecipe].name || '名前なし') + '</span>' +
    '<button type="button" class="ex-edit" onclick="mealCancelRecipeEdit()">キャンセル</button></div>'
      : fEdit >= 0 ? '<div class="ml-hd"><span class="ml-no gold">編集中</span>' +
    '<button type="button" class="ex-edit" onclick="mealCancelPresetEdit()">キャンセル</button></div>' : '') +
    '<div class="ml-bd show">' +
    '<div class="ml-frow"><input id="mealName" aria-label="食品名" class="ml-namein" type="text" placeholder="食品名" autocomplete="off">' +
    '<span class="set-unit gin-unit"><input id="mealG" aria-label="グラム（g）" class="ml-gin" type="text" readonly inputmode="none"><i>g</i></span></div>' +
    '<div id="mealCand"></div>' +
    '<div class="ml-cap ml-cap-row"><span>kcalだけでも記録できます</span>' +
    '<button type="button" class="ml-cap-help" onclick="showHelp(\'meals\')">詳しくはヘルプ</button></div>' +
    '<div class="ml-frow3">' +
    '<div class="ml-pf"><span class="set-unit pf-unit kcal-unit"><i class="lb">kcal</i><input id="mealKcal" aria-label="カロリー（kcal）" type="text" readonly inputmode="none"></span></div>' +
    '<div class="ml-pf"><span class="set-unit pf-unit"><i class="lb">P</i><input id="mealP" aria-label="タンパク質（g）" type="text" readonly inputmode="none"><i>g</i></span></div>' +
    '<div class="ml-pf"><span class="set-unit pf-unit"><i class="lb">F</i><input id="mealF" aria-label="脂質（g）" type="text" readonly inputmode="none"><i>g</i></span></div>' +
    '<div class="ml-pf"><span class="set-unit pf-unit"><i class="lb">C</i><input id="mealC" aria-label="炭水化物（g）" type="text" readonly inputmode="none"><i>g</i></span></div></div>' +
    '<div class="ml-note ml-recipe-note">Myレシピ登録の時は、材料の全部の量で入れてください</div>' +
    mealItemRows(fItems, fEntry ? 'mealDelEntryEditItem' : fRecipe >= 0 ? 'mealDelRecipeWorkItem' : fEdit >= 0 ? 'mealDelEditWorkItem' : 'mealDelDraftItem',
      mealItemEdit ? mealItemEdit.idx : -1) +
    (!fEditing && !fItems.length ? '<div class="ml-note ml-dest-guide">①食品を追加してここに集める　②下のボタンで行き先を決める</div>' : '') +
    (mealItemEdit ? '<div class="ml-acts"><button type="button" class="ml-go" onclick="mealItemEditApply()">変更を反映</button>' +
        '<button type="button" class="ml-addbtn" onclick="mealItemEditCancel()">キャンセル</button></div>' +
        '</div></div>'
      : fEntry ? '<div class="ml-acts"><button type="button" class="ml-addbtn" onclick="mealAddManual()">食品追加</button>' +
        '<button type="button" class="ml-go" onclick="mealEntryUpdate()">更新</button></div></div></div>'
      : fEditing ? '<div class="ml-acts"><button type="button" class="ml-addbtn" onclick="mealAddManual()">食品追加</button>' +
        '<button type="button" class="ml-go" onclick="mealFormDone()">更新</button></div></div></div>'
      : '<div class="ml-acts ml-acts-one"><button type="button" class="ml-addbtn" onclick="mealAddManual()">食品追加</button></div>' +
        '<div class="ml-dest">' +
        '<button type="button" class="ml-go ml-destbtn" data-dest="item" onclick="mealDest(\'item\')">個別記録</button>' +
        '<button type="button" class="ml-addbtn ml-destbtn" data-dest="preset" onclick="mealDest(\'preset\')">セット登録</button>' +
        '<button type="button" class="ml-addbtn ml-destbtn" data-dest="recipe" onclick="mealDest(\'recipe\')">Myレシピ登録</button></div>' +
        '</div></div>');
  /* 一覧・履歴は全部畳んで置く（v453）。開くのは排他で1つだけ */
  h += mealListSectionHtml('preset', 'セット一覧', mealPresetListHtml()) +
       mealListSectionHtml('recipe', 'Myレシピ一覧', mealRecipesHtml()) +
       mealListSectionHtml('hist', '履歴', mealHistoryHtml()); /* 履歴は一番下（v480） */
  body.innerHTML = h;
  body.classList.toggle('ml-nameedit-open', mealNameEdit >= 0 || mealRecipeNameEdit >= 0); /* 名前編集中は下余白を広げて送れる量を確保（v455） */
  mealCandReset();
  if (mealItemEdit) { mealFormRestore(mealItemEdit.form); mealItemEdit.justLoaded = false; }
  mealDestSync();
  mealStore.presets.forEach((pr, pi) => { window['mealDelPresetItem_' + pi] = ii => { mealMut(() => { mealStore.presets[pi].items.splice(ii, 1); }); renderMeal(); }; });
}
let mealEditWork = null;      /* preset edit working copy */
let mealNameEdit = -1;        /* list name-editing preset index */
function mealResetMode() { mealItemEdit = null; mealListOpen = ''; mealEditPreset = -1; mealEditWork = null; mealNameEdit = -1; mealRecipeOpen = -1; mealEditRecipe = -1; mealRecipeNameEdit = -1; /* 完成重量の未保存入力は画面を離れても残す（保存で確定するまで） */ mealRecipeWork = null; mealAcc = { e: -1, p: -1, pm: '' }; }
window.mealCancelPresetEdit = function () { mealItemEdit = null; const pi = mealEditPreset; mealEditPreset = -1; mealEditWork = null; mealListOpen = 'preset'; mealAcc = { e: -1, p: pi, pm: 'view' }; renderMeal(); }; /* キャンセルしたらセット一覧へ戻って見せる（v453） */
window.mealDelEditWorkItem = function (ii) { if (mealEditWork) { mealItemEditDeleted(ii); mealEditWork.items.splice(ii, 1); renderMeal(); } };
function mealNameCommit(pi) { const i = document.getElementById('mealNameEditIn'); const v = i ? i.value.trim().slice(0, 4) : (mealStore.presets[pi] ? mealStore.presets[pi].name : ''); let ok = true; if (mealStore.presets[pi] && mealStore.presets[pi].name !== v) ok = mealMut(() => { mealStore.presets[pi].name = v; }); mealNameEdit = -1; return ok; }
window.mealNameEditStart = function (pi) { if (mealNameEdit === pi) return; if (mealNameEdit >= 0 && !mealNameCommit(mealNameEdit)) { renderMeal(); return; } mealNameEdit = pi; renderMeal(); setTimeout(() => { const i = document.getElementById('mealNameEditIn'); if (i) { i.focus(); try { i.select(); } catch (e) {} } }, 30); };
window.mealNameSave = function (pi) { if (mealNameEdit !== pi) return; mealNameCommit(pi); renderMeal(); };
function mealHistoryHtml() {
  const dates = Object.keys(mealStore.days).filter(d => (mealStore.days[d] || []).length).sort().reverse();
  let h = '';
  if (!dates.length) return h + '<div class="ml-empty">食事の記録はまだありません。上のフォームから記録すると、ここに残ります。</div>'; /* 初回案内（v407） */
  /* 見出しは畳んだ一覧の見出し行（v453）。5件固定・増減なし（v447） */
  h += '<div class="ml-note">記録の修正・削除は、トップのカレンダーで日付をタップ</div>';
  h += dates.slice(0, 5).map(d => {
    const s = mealDayPfc(d);
    return '<div class="hist-row">' +
      '<span class="hist-date">' + formatDate(d) + '</span>' +
      '<span class="hist-vol">総kcal: ' + mlFmt(mealDayKcal(d)) + ' kcal</span>' +
      '<span class="hist-vol">総PFC: ' + pfcTripleText(s, ' ', Math.round, '') + pfcNoteHtml(s) + '</span></div>';
  }).join('');
  return h;
}
/* ===== My辞書（v447 土台＋辞書ページ／v448 候補・連動・uses／v449 反映ダイアログ） =====
   登録・一覧・編集・削除・名前変更は辞書専用ページで完結する。編集・名前変更の更新時は
   反映ダイアログで過去・セット・Myレシピへの反映を聞く（食事記録はされない） */
let myFoodEl = null;
let mfUnit = 'serving';       /* フォームの単位 'serving'（1回分）／'per100'（100gあたり） */
let mfEditId = null;          /* 編集中の辞書ID（null＝新規登録） */
let mfServingG = '';          /* 100gあたりに切り替える前の1回分のグラム入力（戻した時に復元） */
let mfVals = null;            /* フォーム入力の控え（再描画で消えないように） */
let mfOpenId = null;          /* 一覧で開いている辞書ID（同時に1件。ページを離れたら閉じる） */
let mfShow = 5;               /* 一覧の表示件数（5件ごと） */
let mfNameEditId = null;      /* 名前編集中の辞書ID */
let mfBusy = false;           /* 確認ダイアログ中の二重タップ防止 */
let mfKeepVals = false;       /* 次の描画で画面の入力を控え直さない（リセット・編集開始・単位切替で mfVals を正とする時） */
let mfHubSrc = null;          /* ホーム履歴から開いた時の登録元（v450。完了時にこの品目だけ mf を付ける） */
/* 微量栄養素入力（v549）：画面の並びはビタミン系→ミネラル系→食物繊維。
   値は内部の mi[13] 添字で持つ（mfVals.mi は添字順の文字列13個、空欄＝不明） */
const MF_MI_ORDER = [10, 0, 11, 1, 3, 2, 12, 4, 8, 5, 6, 7, 9]; /* A,B1,B2 / B6,C,D / 葉酸,鉄,カルシウム / 亜鉛,マグネシウム,カリウム / 食物繊維 */
function mfMiBlank() { return MICRO_DEFS.map(() => ''); }
/* 保存値→入力欄。一部不明の時は0を空欄に戻す（不明だった0を確定0に変えない） */
function mfMiToVals(mi, partial) {
  const out = mfMiBlank();
  if (Array.isArray(mi)) mi.forEach((v, i) => {
    if (i < out.length && (v > 0 || !partial)) out[i] = String(v);
  });
  return out;
}
/* 入力欄→保存値。全部空欄なら null（mi自体を付けない）。一部空欄なら miPartial */
function mfMiFromVals(vals) {
  if (!Array.isArray(vals)) return null;
  let entered = 0;
  const mi = MICRO_DEFS.map((d, i) => {
    const s = vals[i];
    if (s === '' || s === null || s === undefined) return 0;
    const n = parseFloat(s);
    if (!isFinite(n) || n < 0) return 0;
    entered++;
    return Math.min(99999, n);
  });
  if (!entered) return null;
  return { mi: mi, miPartial: entered < MICRO_DEFS.length };
}
function mfSorted() {
  return myFoodStore.map((e, i) => ({ e: e, i: i }))
    .sort((a, b) => (b.e.uses - a.e.uses) || (a.i - b.i)).map(x => x.e); /* よく使う順、同数は登録順 */
}
function mfMut(fn) { const ok = transact(['myFoods'], fn); if (!ok) window.alert('保存できませんでした'); return ok; }
/* ===== 反映（v449 段階3）：対象は mf が一致する品目だけ。同名の手入力は巻き込まない ===== */
function mfReflectTargets(id) {
  let past = 0, from = '', to = '', unknownG = 0;
  Object.keys(mealStore.days || {}).sort().forEach(d => {
    (mealStore.days[d] || []).forEach(en => (en.items || []).forEach(it => {
      if (it.mf !== id) return;
      past++; if (!from) from = d; to = d;
      if (!(it.g > 0)) unknownG++;
    }));
  });
  const sets = (mealStore.presets || []).filter(pr => (pr.items || []).some(it => it.mf === id)).length;
  const recipes = (mealStore.recipes || []).filter(r => (r.items || []).some(it => it.mf === id)).length;
  return { past: past, from: from, to: to, unknownG: unknownG, sets: sets, recipes: recipes,
           total: past + sets + recipes };
}
function mfApplyToItem(it, entry) {
  it.name = entry.name;
  delete it.mi; delete it.miPartial; /* まず外し、辞書に微量栄養素があれば付け直す（v549）。無ければ消えたまま */
  if (entry.unit === 'per100') {
    if (!(it.g > 0)) return; /* グラム不明は名前だけ（比例できない。微量栄養素も付けられない） */
    const r = it.g / 100;
    it.kcal = Math.round(entry.kcal * r);
    it.p = Math.round(entry.p * r * 10) / 10;
    it.f = Math.round(entry.f * r * 10) / 10;
    it.c = Math.round(entry.c * r * 10) / 10;
    if (Array.isArray(entry.mi)) {
      it.mi = entry.mi.map(v => Math.round(v * r * 10000) / 10000);
      if (entry.miPartial) it.miPartial = true;
    }
  } else {
    it.kcal = entry.kcal; it.p = entry.p; it.f = entry.f; it.c = entry.c; /* 1回分はそのまま。グラムとlabelは品目のまま */
    if (Array.isArray(entry.mi)) {
      it.mi = entry.mi.slice();
      if (entry.miPartial) it.miPartial = true;
    }
  }
}
function mfReflectApply(id, entry) {
  Object.values(mealStore.days || {}).forEach(entries =>
    (entries || []).forEach(en => (en.items || []).forEach(it => { if (it.mf === id) mfApplyToItem(it, entry); })));
  (mealStore.presets || []).forEach(pr =>
    (pr.items || []).forEach(it => { if (it.mf === id) mfApplyToItem(it, entry); }));
  (mealStore.recipes || []).forEach((r, ri) => {
    if (!(r.items || []).some(it => it.mf === id)) return;
    const items = JSON.parse(JSON.stringify(r.items));
    items.forEach(it => { if (it.mf === id) mfApplyToItem(it, entry); });
    const per = recipePer100(items, r.finishedG);
    if (!per) return; /* 再計算できないレシピは材料も含めて一切変えない */
    mealStore.recipes[ri] = { name: r.name, items: items, finishedG: r.finishedG,
      per100: { kcal: per.kcal, p: per.p, f: per.f, c: per.c, mi: per.mi, miPartial: per.miPartial } };
  });
}
/* ホーム履歴からの登録・更新で、登録元の品目につながり mf を付けてよいか（v450）。
   付けてよい時だけ品目を返す。名前を変えた・登録元が見つからない・中身が変わっている・
   既に別の辞書食品とつながっている時は付けない（安全側）。同名の他の過去は触らない */
function mfHubLinkItem(name, editId) {
  const src = mfHubSrc;
  if (!src || name !== src.name || editId !== src.editId) return null;
  const e = mealEntriesOn(src.d)[src.ei];
  const it = e && e.items[src.ii];
  if (!it || it.name !== src.name || it.kcal !== src.kcal || (it.g || 0) !== src.g) return null;
  if (it.mf && it.mf !== editId && myFoodStore.some(x => x.id === it.mf)) return null;
  return it;
}
/* 辞書の更新＋反映確認。戻り値 true＝更新した／false＝取りやめ・保存失敗。
   対象0件ならダイアログなしで直接更新。辞書更新と反映は同一取引で、失敗したら全部戻る。
   linkItem（v450）はホーム履歴の登録元で、更新と同一取引で mf を付ける。
   反映の内訳に入っていない品目なので、今回の反映では書き換えず、次回の編集から対象になる */
async function mfUpdateWithReflect(id, entry, linkItem) {
  const t = mfReflectTargets(id);
  const assignEntry = x => { Object.assign(x, entry); if (!entry.mi) { delete x.mi; delete x.miPartial; } };
  if (!t.total) {
    if (!linkItem) return mfMut(() => { const x = myFoodStore.find(y => y.id === id); if (x) assignEntry(x); });
    const ok0 = transact(['meals', 'myFoods'], () => {
      const x = myFoodStore.find(y => y.id === id); if (x) assignEntry(x);
      linkItem.mf = id;
    });
    if (!ok0) window.alert('保存できませんでした');
    return ok0;
  }
  const md = d => { const p = String(d).split('-'); return Number(p[1]) + '/' + Number(p[2]); };
  const parts = [];
  if (t.past) parts.push('過去の記録 ' + t.past + '件（' + md(t.from) + (t.to !== t.from ? '〜' + md(t.to) : '') + '）');
  if (t.sets) parts.push('セット ' + t.sets + '件');
  if (t.recipes) parts.push('Myレシピ ' + t.recipes + '件');
  let msg = '<p>「' + escapeHtml(entry.name) + '」を更新します</p>' +
    '<div class="mf-reflect-note">' + parts.join('、') + 'がこの食品を使っています</div>';
  if (entry.unit === 'per100' && t.unknownG) {
    msg += '<div class="mf-reflect-note">グラム不明の記録 ' + t.unknownG + '件は名前だけ変わります</div>';
  }
  const reflect = await askReflect(msg);
  if (reflect === null) return false;
  const ok = transact(['meals', 'myFoods'], () => {
    const x = myFoodStore.find(y => y.id === id);
    if (x) assignEntry(x);
    if (reflect) mfReflectApply(id, entry);
    if (linkItem) linkItem.mf = id; /* 反映の後に付ける（今回の内訳外なので書き換えない） */
  });
  if (!ok) window.alert('保存できませんでした');
  return ok;
}
function mfCapture() {
  const v = id => { const e = document.getElementById(id); return e ? e.value : null; };
  if (v('mfName') === null) return;
  const kEl = document.getElementById('mfKcal');
  mfVals = { name: v('mfName'), g: v('mfG'), kcal: v('mfKcal'), p: v('mfP'), f: v('mfF'), c: v('mfC'),
             manual: (kEl && kEl.dataset && kEl.dataset.manual === '1') ? '1' : '',
             mi: MICRO_DEFS.map((d, i) => v('mfMi' + i) || '') };
}
function mfResetForm() {
  mfUnit = 'serving'; mfEditId = null; mfServingG = ''; mfHubSrc = null;
  mfVals = { name: '', g: '', kcal: '', p: '', f: '', c: '', manual: '', mi: mfMiBlank() };
  mfKeepVals = true;
}
function mfUnitNote() {
  return '単位はパッケージの成分表示に合わせてください。' + (mfUnit === 'per100'
    ? '100gあたりの成分を入れてください。記録時にグラムを変えると成分も計算し直します'
    : '1個・1杯分の成分をそのまま入れてください。記録時にグラムを変えても成分は変わりません');
}
/* 説明（v451）：登録0件の時だけ3手順、登録後は1行だけ。詳しくはヘルプ */
function mfGuideHtml() {
  if (myFoodStore.length) return '<div class="mf-guide1">登録した食品は、食品名の候補の一番上に出ます</div>';
  return '<div class="mf-guide"><div class="mf-guide-ttl">使い方</div>' +
    '<div class="mf-guide-step"><b>1</b>よく買う商品の名前と成分を登録する</div>' +
    '<div class="mf-guide-step"><b>2</b>食品名を打つと「My辞書」と付いて候補の一番上に出る</div>' +
    '<div class="mf-guide-step"><b>3</b>成分が変わったら編集で直せる。過去の記録にも反映するか、その時に選べる</div></div>';
}
function mfFormHtml() {
  const v = mfVals || { name: '', g: '', kcal: '', p: '', f: '', c: '', manual: '', mi: mfMiBlank() };
  const miVals = Array.isArray(v.mi) ? v.mi : mfMiBlank();
  /* 微量栄養素13種を1行3つ・5行（v549）。枠内に名前（左）と単位（右・金）、数字は中央。
     空欄は不明、0は確定0。テンキーはサプリ栄養素と同じ .smi-in の扱い */
  const miGrid = '<div class="mf-mi-hd">微量栄養素（任意）</div>' +
    '<div class="mf-mi-note">袋の表示をそのまま入れてください。空欄は不明として扱います</div>' +
    '<div class="mf-mi-grid">' + MF_MI_ORDER.map(i => {
      const d = MICRO_DEFS[i];
      return '<span class="mf-mi-box"><span class="mf-mi-lb">' + d.lb + '</span>' +
        '<i class="mf-mi-unit">' + d.unit + '</i>' +
        '<input id="mfMi' + i + '" aria-label="' + d.lb + '（' + d.unit + '）" class="mf-mi-in smi-in" type="text" readonly inputmode="none" placeholder="—" value="' + escapeHtml(miVals[i] || '') + '"></span>';
    }).join('') + '</div>';
  const per = mfUnit === 'per100';
  return '<div class="ml-card ml-draft"><div class="ml-bd show">' +
    (mfEditId ? '<div class="ml-hd"><span class="ml-no gold">編集中</span></div>' : '') +
    '<div class="ml-frow"><input id="mfName" aria-label="食品名" class="ml-namein" type="text" placeholder="食品名" maxlength="60" autocomplete="off" value="' + escapeHtml(v.name) + '">' +
    '<span class="set-unit gin-unit"><input id="mfG" aria-label="グラム（g）" class="ml-gin' + (per ? ' mf-gfixed' : '') + '" type="text" readonly inputmode="none" value="' + escapeHtml(per ? '100' : v.g) + '"' + (per ? ' disabled' : '') + '><i>g</i></span></div>' +
    '<div class="mf-units">' +
    '<button type="button" class="hiit-chip' + (!per ? ' on' : '') + '" onclick="mfSetUnit(\'serving\')"><b>1回分</b></button>' +
    '<button type="button" class="hiit-chip' + (per ? ' on' : '') + '" onclick="mfSetUnit(\'per100\')"><b>100gあたり</b></button></div>' +
    '<div class="ml-cap">' + mfUnitNote() + '</div>' +
    '<div class="ml-frow3">' +
    '<div class="ml-pf"><span class="set-unit pf-unit kcal-unit"><i class="lb">kcal</i><input id="mfKcal" aria-label="カロリー（kcal）" type="text" readonly inputmode="none" value="' + escapeHtml(v.kcal) + '"></span></div>' +
    '<div class="ml-pf"><span class="set-unit pf-unit"><i class="lb">P</i><input id="mfP" aria-label="タンパク質（g）" type="text" readonly inputmode="none" value="' + escapeHtml(v.p) + '"><i>g</i></span></div>' +
    '<div class="ml-pf"><span class="set-unit pf-unit"><i class="lb">F</i><input id="mfF" aria-label="脂質（g）" type="text" readonly inputmode="none" value="' + escapeHtml(v.f) + '"><i>g</i></span></div>' +
    '<div class="ml-pf"><span class="set-unit pf-unit"><i class="lb">C</i><input id="mfC" aria-label="炭水化物（g）" type="text" readonly inputmode="none" value="' + escapeHtml(v.c) + '"><i>g</i></span></div></div>' +
    miGrid +
    (mfEditId
      ? '<div class="ml-acts"><button type="button" class="ml-addbtn" onclick="mfCancelEdit()">キャンセル</button>' +
        '<button type="button" class="ml-go" onclick="mfSubmit()">更新</button></div>'
      : '<div class="ml-acts mf-acts1"><button type="button" class="ml-go" onclick="mfSubmit()">My辞書に登録</button></div>') +
    '</div></div>';
}
function mfRowHtml(e) {
  const open = mfOpenId === e.id;
  const unitTxt = e.unit === 'per100' ? '100gあたり' : '1回分' + (e.g > 0 ? '（' + e.g + 'g）' : '');
  const hd = mfNameEditId === e.id
    ? '<div class="ml-hd"><input id="mfNameEditIn" aria-label="食品名" class="ml-nameedit mf-nameedit" type="text" maxlength="60" value="' + escapeHtml(e.name) + '" onblur="mfNameSave()" onkeydown="if(event.key===\'Enter\'){this.blur();}"></div>'
    : '<div class="ml-hd">' +
      '<button type="button" class="mf-namebtn" aria-label="' + escapeHtml(e.name) + 'の名前を変更" onclick="mfNameEditStart(\'' + e.id + '\')"><span class="ml-pname ml-nametap">' + escapeHtml(e.name) + '</span></button>' +
      '<button type="button" class="ex-edit" onclick="mfEditStart(\'' + e.id + '\')">編集</button>' +
      '<button type="button" class="ml-icobtn" onclick="mfDel(\'' + e.id + '\')" aria-label="' + escapeHtml(e.name) + 'をMy辞書から削除">✕</button>' +
      '<button type="button" class="ml-chevbtn" onclick="mfToggle(\'' + e.id + '\')" aria-label="' + escapeHtml(e.name) + 'の中身を開く"><span class="ex-toggle-icon' + (open ? ' is-open' : '') + '"></span></button></div>';
  return '<div class="ml-card ml-pcard mf-card' + (open ? ' open' : '') + '" data-mfid="' + e.id + '">' + hd +
    '<div class="ml-bd"><div class="mf-detail">' +
    '<span>' + unitTxt + '</span><span><b>' + mlFmt(e.kcal) + '</b> kcal</span>' +
    '<span>P ' + mlFmt1(e.p) + '</span><span>F ' + mlFmt1(e.f) + '</span><span>C ' + mlFmt1(e.c) + '</span>' +
    (Array.isArray(e.mi) ? '<span class="mf-mitag">微量</span>' : '') +
    '<span>使った回数 ' + e.uses + '回</span></div></div></div>';
}
function mfListHtml() {
  let h = '<div class="hub-h ml-pset-h">登録済み</div>';
  if (!myFoodStore.length) return h + '<div class="ml-empty">よく買う商品を登録すると、食品名の候補の一番上に出ます</div>';
  const list = mfSorted();
  h += list.slice(0, mfShow).map(mfRowHtml).join('');
  if (list.length > 5) {
    h += '<div class="hist-pager"><button type="button" class="hist-pbtn"' + (mfShow <= 5 ? ' disabled' : '') + ' onclick="mfStep(-5)">− 5件</button>' +
      '<button type="button" class="hist-pbtn"' + (mfShow >= list.length ? ' disabled' : '') + ' onclick="mfStep(5)">＋ 5件</button></div>';
  }
  return h;
}
function renderMyFood() {
  const body = document.getElementById('myFoodBody');
  if (!body) return;
  if (mfKeepVals) mfKeepVals = false; else mfCapture(); /* 再描画で入力が消えないよう控える。リセット・編集開始直後は mfVals が正 */
  body.innerHTML = mfGuideHtml() + mfFormHtml() + mfListHtml();
  const kEl = document.getElementById('mfKcal');
  if (kEl && mfVals) kEl.dataset.manual = mfVals.manual || '';
}
function removeMyFoodPage() {
  document.body.classList.remove('mf-open'); /* 下タブを元の表示に戻す（v449。状態がずれても残さない） */
  if (!myFoodEl) return;
  closePad();
  myFoodEl.hidden = true; myFoodEl = null;
  mfOpenId = null; mfNameEditId = null; /* ページを離れたらアコーディオンは閉じる */
}
function mfOpenPage(setup) {
  openLayer('mf', () => !myFoodEl && !detailEl && !sheetEl && !editorOpen(), () => {
    mfResetForm(); mfOpenId = null; mfShow = 5; mfNameEditId = null;
    if (setup) setup(); /* ホーム履歴からの値入り・編集モード開始（v448） */
    myFoodEl = document.getElementById('myFoodPage');
    myFoodEl.hidden = false;
    document.body.classList.add('mf-open'); /* 辞書ページ表示中は下タブを出さない（v449） */
    const sc = document.getElementById('myFoodBody'); if (sc) sc.scrollTop = 0;
    return () => { renderMyFood(); };
  });
}
window.openMyFoodPage = function () { mfOpenPage(null); };
window.leaveMyFoodPage = function () {
  if (!myFoodEl) return;
  removeMyFoodPage();
  leaveLayer();
  renderMeal(); /* 品目編集中の入力復元（mealItemEdit.form）を含め、食事ページを最新にする */
  renderHub(); /* ホーム履歴の辞書ボタンの状態を最新にする（v448） */
};
window.mfSetUnit = function (u) {
  if (u === mfUnit) return;
  mfCapture();
  if (u === 'per100') { mfServingG = mfVals ? mfVals.g : ''; }
  mfUnit = u;
  if (u === 'serving' && mfVals) mfVals.g = mfServingG;
  mfKeepVals = true;
  closePad(); /* 固定になったグラム欄のテンキーを残さない */
  renderMyFood();
};
window.mfStep = function (n) { mfShow = Math.max(5, mfShow + n); renderMyFood(); };
window.mfToggle = function (id) {
  if (mfNameEditId) return;
  mfOpenId = mfOpenId === id ? null : id;
  document.querySelectorAll('#myFoodBody .mf-card').forEach(c => {
    const o = c.dataset.mfid === mfOpenId, was = c.classList.contains('open');
    const cv = c.querySelector('.ex-toggle-icon');
    if (cv) cv.classList.toggle('is-open', o);
    const bd = c.querySelector('.ml-bd');
    if (bd && was !== o) accAnim(bd, o, () => c.classList.add('open'), () => c.classList.remove('open'));
    else c.classList.toggle('open', o);
  });
};
window.mfEditStart = function (id) {
  const e = myFoodStore.find(x => x.id === id);
  if (!e) return;
  mfHubSrc = null; /* 一覧から編集し直したら登録元との対応は切る（v450） */
  mfEditId = id; mfUnit = e.unit; mfNameEditId = null;
  mfServingG = e.unit === 'serving' && e.g > 0 ? String(e.g) : '';
  mfVals = { name: e.name, g: e.unit === 'per100' ? '100' : mfServingG,
             kcal: String(e.kcal), p: String(e.p), f: String(e.f), c: String(e.c), manual: '1',
             mi: mfMiToVals(e.mi, e.miPartial) };
  mfKeepVals = true;
  renderMyFood();
  const sc = document.getElementById('myFoodBody'); if (sc) sc.scrollTop = 0;
};
window.mfCancelEdit = function () { mfResetForm(); renderMyFood(); };
window.mfNameEditStart = function (id) {
  if (mfNameEditId === id) return;
  mfNameEditId = id;
  renderMyFood();
  setTimeout(() => { const i = document.getElementById('mfNameEditIn'); if (i) { i.focus(); try { i.select(); } catch (e) {} } }, 30);
};
window.mfNameSave = async function () {
  const id = mfNameEditId;
  if (!id || mfBusy) return;
  const e = myFoodStore.find(x => x.id === id);
  const inp = document.getElementById('mfNameEditIn');
  const v = inp ? inp.value.trim().slice(0, 60) : '';
  mfNameEditId = null;
  if (!e || !v || v === e.name) { renderMyFood(); return; } /* 空・同じ名前は元のまま */
  if (myFoodStore.some(x => x.id !== id && x.name === v)) {
    window.alert('「' + v + '」は既に登録されています。名前は変えていません');
    renderMyFood(); return;
  }
  renderMyFood(); /* 入力枠を元の名前に戻してから確認を出す（取りやめたら元のまま） */
  mfBusy = true;
  try {
    const entry = { name: v, unit: e.unit, g: e.g, kcal: e.kcal, p: e.p, f: e.f, c: e.c };
    if (Array.isArray(e.mi)) { entry.mi = e.mi.slice(); if (e.miPartial) entry.miPartial = true; } /* 名前変更で消さない（v549） */
    if (await mfUpdateWithReflect(id, entry)) window.alert('名前を変更した');
  } finally { mfBusy = false; }
  renderMyFood();
};
window.mfDel = async function (id) {
  const idx = myFoodStore.findIndex(x => x.id === id);
  const e = myFoodStore[idx];
  if (!e || mfBusy) return;
  mfBusy = true;
  try {
    if (!(await askConfirm('「' + escapeHtml(e.name) + '」をMy辞書から削除しますか？過去の記録・セット・Myレシピはそのまま残ります', '削除'))) return;
    const gone = JSON.parse(JSON.stringify(e)); /* 取り消し用にID・uses含めそのまま控える（v450） */
    if (mfMut(() => { myFoodStore = myFoodStore.filter(x => x.id !== id); })) {
      if (mfEditId === id) mfResetForm();
      if (mfOpenId === id) mfOpenId = null;
      renderMyFood();
      /* カレンダー側の削除と同じ「元に戻す (10s)」カウントダウン（v450）。
         連続削除は既存の待ち行列で新しいものから順に戻せる */
      if (window.showUndoToast) {
        showUndoToast('My辞書から削除しました', () => { /* 名前入りだと長い商品名でボタンがはみ出すため短く */
          /* 戻すまでの間に同名・同IDが登録されていたら二重に入れない（安全側） */
          if (myFoodStore.some(x => x.id === gone.id || x.name === gone.name)) {
            const t = document.getElementById('toast');
            if (!t || !t.classList.contains('undoable')) window.alert('既に登録されているため戻しませんでした');
            return;
          }
          if (mfMut(() => { myFoodStore.splice(Math.min(idx, myFoodStore.length), 0, gone); })) renderMyFood();
        });
      } else window.alert('削除した');
    }
  } finally { mfBusy = false; }
};
function mfNewId() {
  let id = '';
  do { id = String(Date.now()) + String(Math.floor(Math.random() * 1e6)); }
  while (myFoodStore.some(x => x.id === id));
  return id;
}
window.mfSubmit = async function () {
  if (mfBusy) return;
  mfCapture();
  const v = mfVals || { name: '', g: '', kcal: '', p: '', f: '', c: '', manual: '', mi: mfMiBlank() };
  const name = v.name.trim().slice(0, 60);
  if (!name) { window.alert('食品名を入れて'); return; }
  const numOrNull = s => { if (s === '') return null; const n = parseFloat(s); return isFinite(n) && n >= 0 ? n : null; };
  const pv = numOrNull(v.p), fv = numOrNull(v.f), cv = numOrNull(v.c);
  if (pv === null || fv === null || cv === null) { window.alert('PFCを全部入れてください（My辞書は成分がそろっている前提です）'); return; }
  let kcal;
  if (v.kcal === '') {
    kcal = Math.round((pv * 4 + fv * 9 + cv * 4) * 10) / 10;
  } else {
    const manual = parseFloat(v.kcal);
    kcal = isFinite(manual) && manual >= 0 ? manual : 0;
    const calc = Math.round(pv * 4 + fv * 9 + cv * 4);
    if (v.manual === '1' && calc > kcal) {
      mfBusy = true;
      let choice = null;
      try {
        choice = await askChoice('PFCから計算すると' + mlFmt(calc) + 'kcalです。入力した' + mlFmt(kcal) + 'kcalを上書きしますか？',
          '上書きする', '入力したkcalのまま');
      } finally { mfBusy = false; }
      if (choice === 'ok') kcal = calc;
      else if (choice !== 'alt') return; /* 取りやめ：登録せずフォームに戻る */
    }
  }
  const gv = parseFloat(v.g);
  const entry = { name: name, unit: mfUnit,
    g: mfUnit === 'per100' ? 100 : (isFinite(gv) && gv > 0 ? Math.min(5000, Math.round(gv)) : 0),
    kcal: kcal, p: pv, f: fv, c: cv };
  const miIn = mfMiFromVals(v.mi); /* 全部空欄なら付けない。一部空欄は一部不明（v549） */
  if (miIn) { entry.mi = miIn.mi; if (miIn.miPartial) entry.miPartial = true; }
  if (mfEditId) {
    const cur = myFoodStore.find(x => x.id === mfEditId);
    if (!cur) { mfResetForm(); renderMyFood(); return; }
    if (name !== cur.name && myFoodStore.some(x => x.id !== mfEditId && x.name === name)) {
      window.alert('「' + name + '」は既に登録されています。名前は元のままにしました');
      mfVals.name = cur.name;
      mfKeepVals = true;
      renderMyFood(); return;
    }
    const id = mfEditId;
    mfBusy = true;
    let updated = false;
    try { updated = await mfUpdateWithReflect(id, entry, mfHubLinkItem(name, id)); } finally { mfBusy = false; }
    if (updated) {
      mfResetForm();
      window.alert('更新した');
      renderMyFood();
    } /* 取りやめたらフォームの入力はそのまま残す */
    return;
  }
  const same = myFoodStore.find(x => x.name === name);
  if (same) {
    mfBusy = true;
    let ok = false;
    try { ok = await askConfirm('「' + escapeHtml(name) + '」は既に登録されています。上書きしますか？', '上書き'); }
    finally { mfBusy = false; }
    if (!ok) return;
    /* 上書きはIDと使った回数を引き継ぐ（決定済み）。更新なので反映確認も出す（v449） */
    mfBusy = true;
    let updated = false;
    try { updated = await mfUpdateWithReflect(same.id, entry); } finally { mfBusy = false; }
    if (updated) {
      mfResetForm();
      window.alert('更新した');
      renderMyFood();
    }
    return;
  }
  if (myFoodStore.length >= 500) { window.alert('My辞書は500件までです。不要な食品を削除してください'); return; }
  const id = mfNewId();
  const linkItem = mfHubLinkItem(name, null); /* ホーム履歴の登録元だけ（v450） */
  const done = linkItem
    ? transact(['meals', 'myFoods'], () => {
        myFoodStore.push(Object.assign({ id: id, uses: 0 }, entry));
        linkItem.mf = id;
      })
    : mfMut(() => { myFoodStore.push(Object.assign({ id: id, uses: 0 }, entry)); });
  if (!done && linkItem) window.alert('保存できませんでした');
  if (done) {
    mfResetForm();
    window.alert('登録した');
    renderMyFood();
  }
};
document.addEventListener('input', e => {
  if (e.target && e.target.id === 'mfKcal') e.target.dataset.manual = '1'; /* 手入力kcalの印（上書き確認はこの時だけ） */
  if (e.target && e.target.id === 'mealName') mealDestSync(); /* 行き先ボタンの有効・無効（v453） */
  if (e.target && (e.target.id === 'suppName' || String(e.target.id || '').indexOf('suppMiVal') === 0)) suppDestSync(); /* サプリ側（v456） */
});
document.addEventListener('click', e => {
  /* 候補を選ぶと食品名が入るので、行き先ボタンの有効・無効を合わせ直す（v453） */
  if (e.target && e.target.closest && e.target.closest('#mealCand')) setTimeout(mealDestSync, 0);
});
/* 枠編集（入口は日シートだけ）：作業コピーに対して追加・除外し、更新で丸ごと差し替える */
window.mealDelEntryEditItem = function (ii) { if (mealEditEntry) { mealItemEditDeleted(ii); mealEditEntry.items.splice(ii, 1); renderMeal(); } };
window.mealCancelEntryEdit = function () {
  mealItemEdit = null;
  const back = mealSheetEdit; /* 日シートから入った編集は、キャンセルでもトップ（カレンダー）へ戻る */
  mealEditEntry = null; mealSheetEdit = false;
  if (back) { enterTop(); return; }
  renderMeal();
};
window.mealEntryUpdate = function () {
  if (mealItemEdit) { window.alert('品目の編集中です。先に「変更を反映」か「キャンセル」を押してください'); return; }
  if (!mealEditEntry) return;
  const e = mealEditEntry.e, items = mealEditEntry.items;
  const ok = mealMut(() => {
    const arr = mealStore.days[mealDate];
    if (!arr || !arr[e]) return;
    if (items.length) arr[e].items = items;
    else { arr.splice(e, 1); if (!arr.length) delete mealStore.days[mealDate]; }
  });
  if (ok) {
    const back = mealSheetEdit; /* 日シートから入った編集は、更新でもトップ（カレンダー）へ戻る（保存に失敗したら編集に残る） */
    mealEditEntry = null; mealSheetEdit = false;
    window.alert('更新した');
    if (back) { enterTop(); return; }
    renderMeal();
  }
};
window.mealShiftDate = function (n) {
  const nd = shiftDate(mealDate, n), today = dstr(new Date());
  if (nd > today) return;
  mealDate = nd; mealAcc = { e: -1, p: -1, pm: '' }; mealEditPreset = -1; mealEditEntry = null; mealItemEdit = null;
  renderMeal();
};
/* 開いたカードの下端（ボタン）が下タブに隠れていたら、見える所まで送る（v328。v326のMyレシピと同じ送り方） */
function mlScrollCardBottom(card, scroller) {
  if (!card) return;
  const acts = card.querySelector('.ml-acts');
  const target = acts || card;
  const limit = (scroller ? scroller.getBoundingClientRect().bottom : window.innerHeight) - 104; /* 下タブの分 */
  const dy = target.getBoundingClientRect().bottom - limit;
  if (dy > 0) (scroller || window).scrollBy({ top: dy, behavior: 'smooth' });
}
function mealKeepPos(card, fn) {
  const body = document.getElementById('mealBody');
  if (!card || !body) { fn(); return; }
  const y = card.getBoundingClientRect().top;
  fn();
  const dy = card.getBoundingClientRect().top - y;
  if (dy) body.scrollTop += dy;
}
window.mealToggleEntry = function (ei) {
  const cards = document.querySelectorAll('#mealBody .ml-ecard');
  if (!cards.length) { mealAcc.e = mealAcc.e === ei ? -1 : ei; renderMeal(); return; }
  mealKeepPos(cards[ei], () => {
    mealAcc.e = mealAcc.e === ei ? -1 : ei;
    cards.forEach((c, i) => {
      const o = mealAcc.e === i, was = c.classList.contains('open');
      const cv = c.querySelector('.ex-toggle-icon');
      if (cv) cv.classList.toggle('is-open', o);
      const bd = c.querySelector('.ml-bd');
      if (bd && was !== o) accAnim(bd, o, () => c.classList.add('open'), () => c.classList.remove('open'));
      else c.classList.toggle('open', o);
    });
  });
};
window.mealTogglePreset = function (pi, mode) {
  if (mode === 'edit') {
    if (mealEditPreset === pi) { mealEditPreset = -1; mealEditWork = null; mealListOpen = 'preset'; mealAcc = { e: -1, p: pi, pm: 'view' }; }
    else { mealEditPreset = pi; mealEditWork = { items: JSON.parse(JSON.stringify(mealStore.presets[pi].items)) }; mealEditEntry = null; mealEditRecipe = -1; mealRecipeWork = null; mealNameEdit = -1; mealListOpen = ''; mealRecipeOpen = -1; mealAcc = { e: -1, p: -1, pm: '' }; }
    renderMeal();
    if (mealEditPreset === pi) { const b = document.getElementById('mealBody'); if (b) setTimeout(() => { b.scrollTop = 0; }, 30); }
    return;
  }
  if (mealNameEdit >= 0) return;
  if (mealEditPreset === pi) { mealEditPreset = -1; mealEditWork = null; mealListOpen = 'preset'; renderMeal(); return; }
  const cards = document.querySelectorAll('#mealBody .ml-pcard');
  if (!cards.length) { if (mealAcc.p === pi && mealAcc.pm === mode) { mealAcc.p = -1; mealAcc.pm = ''; } else { mealAcc.p = pi; mealAcc.pm = mode; } renderMeal(); return; }
  mealKeepPos(cards[pi], () => {
    if (mealAcc.p === pi && mealAcc.pm === mode) { mealAcc.p = -1; mealAcc.pm = ''; } else { mealAcc.p = pi; mealAcc.pm = mode; }
    cards.forEach((c, i) => {
      const o = mealAcc.p === i, was = c.classList.contains('open');
      const cv = c.querySelector('.ex-toggle-icon');
      if (cv) cv.classList.toggle('is-open', o);
      const bd = c.querySelector('.ml-bd');
      if (o && bd) bd.innerHTML = mealPresetBody(i);
      if (bd && was !== o) accAnim(bd, o, () => c.classList.add('open'), () => c.classList.remove('open'));
      else c.classList.toggle('open', o);
    });
  });
  if (mealAcc.p === pi) setTimeout(() => mlScrollCardBottom(cards[pi], document.getElementById('mealBody')), 220);
};
window.mealRegister = function (pi) {
  const pr = mealStore.presets[pi];
  if (!pr || !pr.items.length) { window.alert('食品が入ってない'); return; }
  const copy = pr.items.map(it => ({ ...it }));
  if (mealRecordMut(copy, () => {
    if (!mealStore.days[mealDate]) mealStore.days[mealDate] = [];
    mealStore.days[mealDate].push({ items: copy, src: 'preset', srcName: pr.name || 'セット記録' }); /* 由来は記録時点で固定（v409） */
  })) { window.alert('記録した'); renderMeal(); }
};
window.mealDelEntry = async function (ei) {
  if (!(await askConfirm('この登録を削除しますか？', '削除'))) return;
  if (mealEditEntry && ei <= mealEditEntry.e) mealEditEntry = null;
  if (mealMut(() => {
    const arr = mealStore.days[mealDate] || [];
    arr.splice(ei, 1);
    if (!arr.length) delete mealStore.days[mealDate];
  })) { if (mealAcc.e === ei) mealAcc.e = -1; window.alert('削除した'); renderMeal(); }
};
window.mealDelPreset = async function (pi) {
  if (!(await askConfirm('プリセット ' + (pi + 1) + ' を削除しますか？', '削除'))) return;
  if (mealMut(() => { mealStore.presets.splice(pi, 1); })) { mealAcc.p = -1; if (mealEditPreset === pi) mealEditPreset = -1; else if (mealEditPreset > pi) mealEditPreset--; window.alert('削除した'); renderMeal(); }
};
window.mealAddPreset = function () {
  if (mealMut(() => { mealStore.presets.push({ items: [] }); })) {
    mealAcc = { e: -1, p: -1, pm: '' };
    renderMeal();
  }
};
window.mealDelDraftItem = function (ii) { if (mealDraft) { mealItemEditDeleted(ii); mealDraft.items.splice(ii, 1); renderMeal(); } };
/* フォームの読み取り（v381）。空欄は文字列で判定し、PFC空欄は null（不明）、'0' は入力済み0。
   戻り値：{empty:true}＝何も入っていない／{error:'name'|'kcal'}／{item}／
   {confirm:{calc, manual, item, itemCalc}}＝手入力kcalをPFC計算が超えたので上書き確認が要る */
function mealReadFormItem() {
  const val = id => { const e = document.getElementById(id); return e ? e.value : ''; };
  const name = val('mealName').trim();
  const gStr = val('mealG'), kStr = val('mealKcal'), pStr = val('mealP'), fStr = val('mealF'), cStr = val('mealC');
  const hasNums = [gStr, kStr, pStr, fStr, cStr].some(v => v !== '');
  if (!name) return hasNums ? { error: 'name' } : { empty: true };
  const numOrNull = s => { if (s === '') return null; const v = parseFloat(s); return isFinite(v) && v >= 0 ? v : null; };
  const pv = numOrNull(pStr), fv = numOrNull(fStr), cv = numOrNull(cStr);
  const pfcAll = pv !== null && fv !== null && cv !== null;
  const gv = parseFloat(gStr);
  const g = isFinite(gv) && gv > 0 ? Math.min(2000, gv) : 0; /* グラム空欄は不明（100g扱いは廃止） */
  const base = { name: name.slice(0, 60), p: pv, f: fv, c: cv, g: g, label: g > 0 ? g + 'g' : '' };
  /* My辞書候補から選んで手直ししていない品目にだけ由来を付ける（v448。二重の守りで名前一致も見る） */
  if (mfSel && name === mfSel.name) base.mf = mfSel.id;
  /* 微量栄養素の優先順位（v549）：My辞書の登録値 ＞ 履歴品目の値 ＞ 公式辞書の値。
     1回分は固定、100gあたりはグラム比例（グラム空欄の時は表示中の100g分に合わせる） */
  if (mfSel && name === mfSel.name && Array.isArray(mfSel.mi)) {
    const r = mfSel.unit === 'per100' ? (g > 0 ? g : 100) / 100 : 1;
    base.mi = mfSel.mi.map(x => Math.round(x * r * 10000) / 10000);
    if (mfSel.miPartial) base.miPartial = true;
  } else if (histSel && name === histSel.name && Array.isArray(histSel.mi)) {
    base.mi = histSel.mi.slice(); /* 履歴の値は記録時の量分そのまま（グラムを変えても成分固定と同じ） */
    if (histSel.miPartial) base.miPartial = true;
  } else {
    /* 公式辞書から選んだ品目には微量栄養素を付ける（v465。PFC手直し後も名前が同じなら残る） */
    const mcMi = window.mcMiForItem ? window.mcMiForItem(name, g, pfcAll) : null;
    if (mcMi) base.mi = mcMi;
  }
  if (!base.mf && histSel && name === histSel.name && histSel.mf) base.mf = histSel.mf; /* 由来も運ぶ（v549） */
  if (kStr === '') {
    if (!pfcAll) return { error: 'kcal' };
    return { item: Object.assign({ kcal: Math.round((pv * 4 + fv * 9 + cv * 4) * 10) / 10 }, base) };
  }
  const manual = parseFloat(kStr);
  const kcal = isFinite(manual) && manual >= 0 ? manual : 0;
  const item = Object.assign({ kcal: kcal }, base);
  /* 上書き確認は手入力kcalの時だけ（候補の自動kcalは辞書値とのずれで出さない） */
  const kEl = document.getElementById('mealKcal');
  const isManual = !!(kEl && kEl.dataset && kEl.dataset.manual === '1');
  if (isManual && pfcAll) {
    const calc = Math.round(pv * 4 + fv * 9 + cv * 4);
    if (calc > kcal) return { confirm: { calc: calc, manual: kcal, item: item, itemCalc: Object.assign({}, item, { kcal: calc }) } };
  }
  return { item: item };
}
let mealFormBusy = false; /* 上書き確認中の二重タップ防止 */
async function mealFormItemResolve() {
  const r = mealReadFormItem();
  if (r.empty) return { status: 'empty' };
  if (r.error === 'name') { window.alert('食品名を入れて'); return { status: 'abort' }; }
  if (r.error === 'kcal') { window.alert('kcalを入れてください（PFCが全部入っていれば自動計算します）'); return { status: 'abort' }; }
  if (r.confirm) {
    const v = await askChoice('PFCから計算すると' + mlFmt(r.confirm.calc) + 'kcalです。入力した' + mlFmt(r.confirm.manual) + 'kcalを上書きしますか？',
      '上書きする', '入力したkcalのまま');
    if (v === 'ok') return { status: 'item', item: r.confirm.itemCalc };
    if (v === 'alt') return { status: 'item', item: r.confirm.item };
    return { status: 'abort' }; /* 取りやめ：品目追加自体をやめてフォームに戻る */
  }
  return { status: 'item', item: r.item };
}
function mealPushFormItem(item) {
  if (mealEditEntry) { mealEditEntry.items.push(item); return true; }
  if (mealEditRecipe >= 0 && mealRecipeWork) { mealRecipeWork.items.push(item); return true; }
  if (mealEditPreset >= 0 && mealEditWork) { mealEditWork.items.push(item); return true; }
  mealDraft.items.push(item);
  return true;
}
window.mealAddManual = async function () {
  if (mealItemEdit) { window.alert('品目の編集中です。先に「変更を反映」か「キャンセル」を押してください'); return; }
  if (mealFormBusy) return;
  mealFormBusy = true;
  try {
    const r = await mealFormItemResolve();
    if (r.status === 'empty') { window.alert('食品名を入れて'); return; }
    if (r.status !== 'item') return;
    if (!mealPushFormItem(r.item)) return;
    renderMeal();
  } finally { mealFormBusy = false; }
};
window.mealFormDone = async function () {
  if (mealItemEdit) { window.alert('品目の編集中です。先に「変更を反映」か「キャンセル」を押してください'); return; }
  if (mealFormBusy) return;
  mealFormBusy = true;
  try {
    await mealFormDoneInner();
  } finally { mealFormBusy = false; }
};
/* 編集モードの「更新」（v453：新規登録は行き先ボタン mealDest へ移した） */
async function mealFormDoneInner() {
  const r = await mealFormItemResolve();
  if (r.status === 'abort') return;
  if (r.status === 'item' && !mealPushFormItem(r.item)) return;
  if (mealEditRecipe >= 0) {
    const ri = mealEditRecipe, wk = mealRecipeWork;
    if (!wk || !wk.items.length) { window.alert('食品が入ってない'); return; }
    const cur = mealRecipes()[ri];
    const per = recipePer100(wk.items, cur ? cur.finishedG : null);
    if (!per) { window.alert(RECIPE_INCOMPLETE_MSG); return; }
    const recipe = { name: cur ? cur.name : '', items: wk.items, finishedG: cur ? cur.finishedG : null,
      per100: { kcal: per.kcal, p: per.p, f: per.f, c: per.c, mi: per.mi, miPartial: per.miPartial } };
    if (!mealMut(() => { mealStore.recipes[ri] = recipe; })) { renderMeal(); return; }
    mealEditRecipe = -1; mealRecipeWork = null; mealAcc = { e: -1, p: -1, pm: '' };
    mealListOpen = 'recipe'; mealRecipeOpen = ri;
    hubRecipeOpen = -1; hubRecipeGram = '';
    window.alert('更新した');
    renderMeal();
    mealScrollToList('recipe');
    return;
  }
  if (mealEditPreset >= 0) {
    const pi = mealEditPreset, wk = mealEditWork;
    if (!wk || !wk.items.length) { window.alert('食品が入ってない'); return; }
    if (!mealMut(() => { mealStore.presets[pi].items = wk.items; })) { renderMeal(); return; }
    mealEditPreset = -1; mealEditWork = null;
    mealListOpen = 'preset'; mealAcc = { e: -1, p: pi, pm: 'view' };
    window.alert('更新した'); /* v458：Myレシピ編集の更新と揃える */
    renderMeal();
    mealScrollToList('preset');
    return;
  }
}
/* 登録後に開いた一覧が見える所まで送る（v453） */
function mealScrollToList(kind) {
  const body = document.getElementById('mealBody');
  const hd = document.querySelector('#mealBody .ml-listhd[data-list="' + kind + '"]');
  if (!body || !hd) return;
  setTimeout(() => {
    const bd = hd.nextElementSibling;
    const target = (bd && bd.classList.contains('ml-listbd')) ? bd : hd;
    mlScrollCardBottom(target, body);
  }, 30);
}
/* セット/Myレシピ登録直後（v455）：名前入力にフォーカスしてキーボードを出し（決定2変更）、
   配置は上から名前入力欄→トースト→キーボードになるよう送る。
   v454はスクロールだけだったが、内容が画面に収まる時はスクロール可能量が0で
   scrollBy が空振りし、実機で名前欄がトーストに被ったままだった。
   名前編集中は器の下余白を広げて（.ml-nameedit-open）必ず送れる量を確保する */
function mealFocusNameAboveToast(inputId) {
  const body = document.getElementById('mealBody');
  const input = document.getElementById(inputId);
  if (!body || !input) return;
  body.classList.add('ml-nameedit-open');
  try { input.focus({ preventScroll: true }); } catch (e) { input.focus(); }
  const place = () => {
    const i = document.getElementById(inputId);
    if (!i) return;
    const toast = document.getElementById('toast');
    const vv = window.visualViewport;
    const kb = vv ? Math.max(0, window.innerHeight - vv.height - vv.offsetTop) : 0;
    const toastBottom = kb > 80 ? kb + 12 : 96; /* toastFollowKeyboard と同じ逃がし方 */
    const toastH = (toast && toast.classList.contains('show')) ? toast.getBoundingClientRect().height : 73;
    const limit = window.innerHeight - toastBottom - toastH - 16; /* 名前欄の下端はトースト上端より16px上まで */
    const dy = i.getBoundingClientRect().bottom - limit;
    if (dy > 0) body.scrollBy({ top: dy, behavior: 'smooth' });
  };
  requestAnimationFrame(place);
  setTimeout(place, 400); /* キーボードが出て visualViewport が縮んだ後にもう一度合わせる */
}
/* 行き先ボタン（v453）：追加リスト＋フォームの未追加分を、選んだ行き先へ登録する。
   フォーム分は確認が全部通ってから取り込むので、取りやめた時に二重に入らない */
window.mealDest = async function (dest) {
  if (mealItemEdit) { window.alert('品目の編集中です。先に「変更を反映」か「キャンセル」を押してください'); return; }
  if (mealFormBusy) return;
  mealFormBusy = true;
  try {
    const r = await mealFormItemResolve();
    if (r.status === 'abort') return;
    const items = mealDraft.items.concat(r.status === 'item' ? [r.item] : []);
    if (!items.length) { window.alert('食品が入ってない'); return; }
    const copy = JSON.parse(JSON.stringify(items));
    if (dest === 'recipe') {
      if (!recipeItemsComplete(items)) { window.alert(RECIPE_INCOMPLETE_MSG); return; }
      if (mealRecipes().length >= 50) { window.alert('Myレシピは50件までです'); return; }
      const per = recipePer100(copy, null);
      if (!per) { window.alert(RECIPE_INCOMPLETE_MSG); return; }
      const totalG = items.reduce((a, it) => a + (Number(it.g) || 0), 0);
      const v = await askChoice('材料の合計は' + mlFmt(totalG) + 'gです。Myレシピとして登録しますか？', '登録する', 'やめる');
      if (v !== 'ok') return; /* やめたら追加リストもフォームもそのまま */
      const recipe = { name: '', items: copy, finishedG: null,
        per100: { kcal: per.kcal, p: per.p, f: per.f, c: per.c, mi: per.mi, miPartial: per.miPartial } };
      if (!mealMut(() => {
        if (!Array.isArray(mealStore.recipes)) mealStore.recipes = [];
        mealStore.recipes.push(recipe);
      })) { mealDraft.items = items; renderMeal(); return; }
      const ri = mealStore.recipes.length - 1;
      mealDraft = { items: [] };
      mealListOpen = 'recipe'; mealRecipeOpen = ri; mealRecipeNameEdit = ri; /* 名前入力枠を開いてキーボードを出す（決定2変更 v455） */
      hubRecipeOpen = -1; hubRecipeGram = '';
      renderMeal();
      showUndoToast('Myレシピ登録しました', () => mealUndoDest({ dest: 'recipe', idx: ri, items: copy }),
        { label: '取り消して戻す', twoLine: true });
      mealFocusNameAboveToast('mealRecipeNameEditIn');
      return;
    }
    if (dest === 'preset') {
      if (!mealMut(() => { mealStore.presets.push({ name: '', items: copy }); })) {
        mealDraft.items = items; renderMeal(); return;
      }
      const pi = mealStore.presets.length - 1;
      mealDraft = { items: [] };
      mealListOpen = 'preset'; mealAcc = { e: -1, p: pi, pm: 'view' }; mealNameEdit = pi; /* 名前入力枠を開いてキーボードを出す（決定2変更 v455） */
      renderMeal();
      showUndoToast('セット登録しました', () => mealUndoDest({ dest: 'preset', idx: pi, items: copy }),
        { label: '取り消して戻す', twoLine: true });
      mealFocusNameAboveToast('mealNameEditIn');
      return;
    }
    /* 個別記録 */
    const date = mealDate;
    const idx = (mealStore.days[date] || []).length;
    if (!mealRecordMut(copy, () => {
      if (!mealStore.days[date]) mealStore.days[date] = [];
      mealStore.days[date].push({ items: copy, src: 'manual', srcName: '個別記録' }); /* 由来（v409） */
    })) { mealDraft.items = items; renderMeal(); return; }
    mealDraft = { items: [] };
    mealListOpen = 'hist';
    renderMeal();
    mealScrollToList('hist');
    showUndoToast('個別記録しました', () => mealUndoDest({ dest: 'item', date: date, idx: idx, items: copy }),
      { label: '取り消して戻す', twoLine: true });
  } finally { mealFormBusy = false; }
};
/* 取り消して戻す（v453）：登録した枠・行を特定して消し、品目を追加リストの後ろへ戻す。
   特定は番号＋品目の控えの一致（名前・完成重量の変更は対象外）。既に手で消されていたら何もしない */
function mealUndoDest(info) {
  const sameItems = arr => JSON.stringify(arr || []) === JSON.stringify(info.items);
  let removed = false;
  if (info.dest === 'item') {
    const arr = mealStore.days[info.date] || [];
    let ei = (arr[info.idx] && arr[info.idx].src === 'manual' && sameItems(arr[info.idx].items)) ? info.idx : -1;
    if (ei < 0) { for (let i = arr.length - 1; i >= 0; i--) if (arr[i].src === 'manual' && sameItems(arr[i].items)) { ei = i; break; } }
    if (ei < 0) return; /* 先に手で削除されていたら二重に消さない・戻さない */
    removed = transact(['meals', 'myFoods'], () => {
      const a = mealStore.days[info.date] || [];
      a.splice(ei, 1);
      if (!a.length) delete mealStore.days[info.date];
      mfUsesSub(info.items); /* uses巻き戻しは記録削除と同取引 */
    });
    if (!removed) { window.alert('保存できませんでした'); return; }
  } else if (info.dest === 'preset') {
    let pi = (mealStore.presets[info.idx] && sameItems(mealStore.presets[info.idx].items)) ? info.idx : -1;
    if (pi < 0) { for (let i = mealStore.presets.length - 1; i >= 0; i--) if (sameItems(mealStore.presets[i].items)) { pi = i; break; } }
    if (pi < 0) return;
    if (!mealMut(() => { mealStore.presets.splice(pi, 1); })) return;
    if (mealAcc.p === pi) mealAcc.p = -1; else if (mealAcc.p > pi) mealAcc.p--;
    if (mealNameEdit === pi) mealNameEdit = -1; else if (mealNameEdit > pi) mealNameEdit--;
    if (mealEditPreset === pi) { mealEditPreset = -1; mealEditWork = null; } else if (mealEditPreset > pi) mealEditPreset--;
    removed = true;
  } else if (info.dest === 'recipe') {
    const recipes = mealRecipes();
    let ri = (recipes[info.idx] && sameItems(recipes[info.idx].items)) ? info.idx : -1;
    if (ri < 0) { for (let i = recipes.length - 1; i >= 0; i--) if (sameItems(recipes[i].items)) { ri = i; break; } }
    if (ri < 0) return;
    if (!mealMut(() => { mealStore.recipes.splice(ri, 1); })) return;
    if (mealRecipeOpen === ri) mealRecipeOpen = -1; else if (mealRecipeOpen > ri) mealRecipeOpen--;
    const nd = {}; Object.keys(mealRecipeFinDrafts).forEach(k => { const n = Number(k); if (n < ri) nd[n] = mealRecipeFinDrafts[k]; else if (n > ri) nd[n - 1] = mealRecipeFinDrafts[k]; }); mealRecipeFinDrafts = nd;
    if (mealRecipeNameEdit === ri) mealRecipeNameEdit = -1; else if (mealRecipeNameEdit > ri) mealRecipeNameEdit--;
    if (hubRecipeOpen === ri) { hubRecipeOpen = -1; hubRecipeGram = ''; } else if (hubRecipeOpen > ri) hubRecipeOpen--;
    if (mealEditRecipe === ri) { mealEditRecipe = -1; mealRecipeWork = null; } else if (mealEditRecipe > ri) mealEditRecipe--;
    removed = true;
  }
  if (!removed) return;
  /* 戻る品目は今の追加リストの後ろに足す（決定3） */
  JSON.parse(JSON.stringify(info.items)).forEach(it => mealDraft.items.push(it));
  mealListOpen = '';
  renderMeal();
  const body = document.getElementById('mealBody');
  if (body) body.scrollTop = 0;
}

window.mealCommitDraft = function () {
  if (!mealDraft || !mealDraft.items.length) { window.alert('食品が入ってない'); return; }
  const items = mealDraft.items;
  if (mealRecordMut(items, () => {
    if (!mealStore.days[mealDate]) mealStore.days[mealDate] = [];
    mealStore.days[mealDate].push({ items: items, src: 'manual', srcName: '個別記録' }); /* 由来（v409） */
  })) { mealDraft = { items: [] }; window.alert('記録した'); renderMeal(); }
};
/* ================= サプリ（食事ページの流用。フィールドは名前＋グラムのみ、グラムはメモ専用） ================= */
let suppDate = null;
let suppAcc = { e: -1, p: -1, pm: '' };
let suppDraft = { items: [] };
let suppEditPreset = -1;
let suppListOpen = '';          /* 開いている一覧 ''／'hist'／'preset'（排他。ページを離れたら閉じる。v456） */
let suppEditEntry = null;
let suppPendingEdit = null;
let suppSheetEdit = false;      /* 日シートから開いた枠編集は、キャンセル／更新でトップ（カレンダー）へ戻る */
function suppMut(fn) { const ok = transact(['supps'], fn); if (!ok) window.alert('保存できませんでした'); return ok; }
function suppMiText(it) {
  if (!Array.isArray(it.mi) || (it.mi.length !== 10 && it.mi.length !== 13)) return ''; /* 旧10種サプリも表示する（v477） */
  return MICRO_DEFS.map((d, i) => it.mi[i] > 0 ? d.lb + ' ' + (Math.round(it.mi[i] * 100) / 100) + d.unit : '').filter(Boolean).join('・');
}
function suppItemRows(items, delFn) {
  if (!items.length) return '';
  return items.map((it, ii) => '<div class="ml-item"><span class="ml-fn">' + escapeHtml(it.name) + '</span>' +
    (it.g > 0 ? '<span class="ml-fa">' + it.g + 'g</span>' : '') +
    (suppMiText(it) ? '<span class="ml-fa">' + suppMiText(it) + '</span>' : '') +
    (delFn ? '<button type="button" class="ml-del ml-push" aria-label="この品目を削除" onclick="' + delFn + '(' + ii + ')">✕</button>' : '') + '</div>').join('');
}
function suppPresetBody(pi) {
  const pr = suppStore.presets[pi];
  if (!pr) return '';
  const edit = suppAcc.p === pi && suppAcc.pm === 'edit';
  return suppItemRows(pr.items, null) +
    (edit ? '<div class="ml-note">上の入力フォームで追加・削除できるよ</div>' : '');
}
/* セット一覧の中身（v456：畳んだ見出しの下に置く。行の形は現行通り） */
function suppPresetListHtml() {
  if (!suppStore.presets.length) return '<div class="ml-empty">セットなし（上のフォームでサプリを集めて「セット登録」を押すと登録できます）</div>';
  return suppStore.presets.map((pr, pi) => {
    const open = suppAcc.p === pi;
    if (suppNameEdit === pi) return '<div class="ml-card ml-pcard"><div class="ml-hd"><span class="ml-no">' + (pi + 1) + '</span>' +
      '<input id="suppNameEditIn" aria-label="セット名" class="ml-nameedit" type="text" maxlength="4" value="' + escapeHtml(pr.name || '') + '" onblur="suppNameSave(' + pi + ')" onkeydown="if(event.key===\'Enter\'){this.blur();}">' +
      '</div><div class="ml-bd"></div></div>';
    return '<div class="ml-card ml-pcard' + (open ? ' open' : '') + '"><div class="ml-hd">' +
      '<button type="button" class="ml-grow" onclick="suppTogglePreset(' + pi + ',\'view\')"><span class="ml-no">' + (pi + 1) + '</span>' + (pr.name ? '<span class="ml-pname ml-nametap" onclick="event.stopPropagation();suppNameEditStart(' + pi + ')">' + escapeHtml(pr.name) + '</span>' : '<span class="ml-nametap empty" onclick="event.stopPropagation();suppNameEditStart(' + pi + ')">名前をつける</span>') +
      '</button>' +
      '<button type="button" class="ex-edit" onclick="suppTogglePreset(' + pi + ',\'edit\')">編集</button>' +
      '<button type="button" class="ml-icobtn" onclick="suppDelPreset(' + pi + ')" aria-label="プリセットを削除">✕</button>' +
      '<button type="button" class="ml-chevbtn" onclick="suppTogglePreset(' + pi + ',\'view\')" aria-label="セットの中身を開く"><span class="ex-toggle-icon' + (open ? ' is-open' : '') + '"></span></button></div>' +
      '<div class="ml-bd">' + (open ? suppPresetBody(pi) : '') + '</div></div>';
  }).join('');
}
/* 畳んだ一覧の見出し行＋中身（v456、食事側 mealListSectionHtml と同形） */
function suppListSectionHtml(kind, title, inner) {
  const open = suppListOpen === kind;
  return '<button type="button" class="ml-listhd' + (open ? ' open' : '') + '" data-list="' + kind + '" aria-expanded="' + open + '" onclick="suppListToggle(\'' + kind + '\')">' +
    '<span class="ml-listttl">' + title + '</span>' +
    '<span class="ex-toggle-icon' + (open ? ' is-open' : '') + '"></span></button>' +
    (open ? '<div class="ml-listbd">' + inner + '</div>' : '');
}
window.suppListToggle = function (kind) {
  const next = suppListOpen === kind ? '' : kind; /* 排他：同時に開くのは1つ */
  if (next && next !== suppListOpen && next !== 'preset') { suppAcc.p = -1; suppAcc.pm = ''; } /* 履歴へ切り替えたらセットの開いた行は閉じる（v467） */
  const oldBd = document.querySelector('#mealSuppTab .ml-listbd');
  const oldKind = suppListOpen, oldClone = oldBd ? oldBd.cloneNode(true) : null, oldH = oldBd ? oldBd.offsetHeight : 0;
  suppListOpen = next;
  renderSupp();
  listChevAnim('#mealSuppTab', oldKind, next);
  const newBd = document.querySelector('#mealSuppTab .ml-listbd');
  if (newBd && next && next !== oldKind) accAnim(newBd, true, null, null);
  if (oldClone && oldKind && oldKind !== next) accCloneClose(oldClone, document.querySelector('#mealSuppTab .ml-listhd[data-list="' + oldKind + '"]'), oldH);
};
/* 行き先ボタンの有効・無効（v456）：追加リストに品目があるか、フォームに名前・栄養素が入っていれば押せる */
function suppDestSync() {
  const nameEl = document.getElementById('suppName');
  const has = suppDraft.items.length > 0 || !!(nameEl && nameEl.value.trim()) ||
    (typeof suppFormMi !== 'undefined' && suppFormMi.some(r => parseFloat(r.v) > 0));
  document.querySelectorAll('#mealSuppTab .ml-destbtn').forEach(b => { b.disabled = !has; });
}
function renderSupp() {
  const body = document.getElementById('mealSuppTab');
  if (!body || !suppDate) return;
  const today = dstr(new Date());
  if (suppPendingEdit) {
    const pe = suppPendingEdit; suppPendingEdit = null;
    const src = suppEntriesOn(suppDate)[pe.e];
    if (src) { suppEditEntry = { e: pe.e, items: JSON.parse(JSON.stringify(src.items)) }; suppEditPreset = -1; suppAcc = { e: -1, p: -1, pm: '' }; }
  }
  const fEntry = suppEditEntry;
  const dp = suppDate.split('-').map(Number);
  const dlabel = dp[1] + '月' + dp[2] + '日（' + '日月火水木金土'[new Date(dp[0], dp[1] - 1, dp[2]).getDay()] + '）';
  const showDate = suppDate !== today; /* 日付は過去日の時だけ出す（全部共通のルール） */
  let h = '';
  const fEdit = suppEditPreset >= 0 && suppStore.presets[suppEditPreset] ? suppEditPreset : -1;
  const fEditing = !!fEntry || fEdit >= 0; /* 編集中は行き先ボタンを出さない（v456） */
  const fItems = fEntry ? fEntry.items : fEdit >= 0 ? (suppEditWork ? suppEditWork.items : []) : suppDraft.items;
  h += helpBtn('supp');
  h += '<div class="ml-card ml-draft">' +
    (fEntry ? '<div class="ml-hd"><span class="ml-no gold">編集中' + (showDate ? '　' + dlabel : '') + '</span><button type="button" class="ex-edit" onclick="suppCancelEntryEdit()">キャンセル</button></div>'
      : showDate ? '<div class="ml-hd"><span class="ml-no gold">' + dlabel + '</span></div>' : '') +
    (fEdit >= 0 ? '<div class="ml-hd"><span class="ml-no gold">編集中</span>' +
    '<button type="button" class="ex-edit" onclick="suppCancelPresetEdit()">キャンセル</button></div>' : '') +
    '<div class="ml-bd show">' +
    '<div class="ml-frow"><input id="suppName" aria-label="サプリ名" class="ml-namein" type="text" placeholder="サプリ名" autocomplete="off">' +
    '<span class="set-unit gin-unit"><input id="suppG" aria-label="グラム（g）" class="ml-gin" type="text" readonly inputmode="none"><i>g</i></span></div>' +
    '<div class="ml-cap">グラムは空でも記録できます</div>' +
    '<div id="suppMiArea">' + suppMiAreaHtml() + '</div>' +
    suppItemRows(fItems, fEntry ? 'suppDelEntryEditItem' : fEdit >= 0 ? 'suppDelEditWorkItem' : 'suppDelDraftItem') +
    (!fEditing && !fItems.length ? '<div class="ml-note ml-dest-guide">①サプリを追加してここに集める　②下のボタンで行き先を決める</div>' : '') +
    (fEntry ? '<div class="ml-acts"><button type="button" class="ml-addbtn" onclick="suppAddManual()">サプリ追加</button>' +
        '<button type="button" class="ml-go" onclick="suppEntryUpdate()">更新</button></div></div></div>'
      : fEditing ? '<div class="ml-acts"><button type="button" class="ml-addbtn" onclick="suppAddManual()">サプリ追加</button>' +
        '<button type="button" class="ml-go" onclick="suppFormDone()">更新</button></div></div></div>'
      : '<div class="ml-acts ml-acts-one"><button type="button" class="ml-addbtn" onclick="suppAddManual()">サプリ追加</button></div>' +
        '<div class="ml-dest ml-dest2">' +
        '<button type="button" class="ml-go ml-destbtn" data-dest="item" onclick="suppDest(\'item\')">個別記録</button>' +
        '<button type="button" class="ml-addbtn ml-destbtn" data-dest="preset" onclick="suppDest(\'preset\')">セット登録</button></div>' +
        '</div></div>');
  /* 一覧・履歴は全部畳んで置く（v456）。開くのは排他で1つだけ。残量チェッカーは現行の畳んだ見出し行のまま */
  h += suppListSectionHtml('preset', 'セット一覧', suppPresetListHtml()) +
       suppListSectionHtml('hist', '履歴', suppHistoryHtml()); /* 履歴はセット一覧の下（v480。食事ページと揃える） */
  h += stockHtml(); /* 残量チェッカーは現行の畳んだ見出し行のまま維持（決定5） */
  body.innerHTML = h;
  body.classList.toggle('ml-nameedit-open', suppNameEdit >= 0); /* 名前編集中は下余白を広げて送れる量を確保（v455の仕組みをサプリにも） */
  suppDestSync();
  suppStore.presets.forEach((pr, pi) => { window['suppDelPresetItem_' + pi] = ii => { suppMut(() => { suppStore.presets[pi].items.splice(ii, 1); }); renderSupp(); }; });
}
let suppEditWork = null;
let suppNameEdit = -1;
function suppResetMode() { suppListOpen = ''; suppEditPreset = -1; suppEditWork = null; suppNameEdit = -1; suppAcc = { e: -1, p: -1, pm: '' }; } /* 追加リスト（suppDraft）は保持。ページを離れたら一覧は全部閉じる（v456） */
window.suppCancelPresetEdit = function () { const pi = suppEditPreset; suppEditPreset = -1; suppEditWork = null; suppListOpen = 'preset'; suppAcc = { e: -1, p: pi, pm: 'view' }; renderSupp(); }; /* キャンセルしたらセット一覧へ戻って見せる（v456） */
window.suppDelEditWorkItem = function (ii) { if (suppEditWork) { suppEditWork.items.splice(ii, 1); renderSupp(); } };
function suppNameCommit(pi) { const i = document.getElementById('suppNameEditIn'); const v = i ? i.value.trim().slice(0, 4) : (suppStore.presets[pi] ? suppStore.presets[pi].name : ''); let ok = true; if (suppStore.presets[pi] && suppStore.presets[pi].name !== v) ok = suppMut(() => { suppStore.presets[pi].name = v; }); suppNameEdit = -1; return ok; }
window.suppNameEditStart = function (pi) { if (suppNameEdit === pi) return; if (suppNameEdit >= 0 && !suppNameCommit(suppNameEdit)) { renderSupp(); return; } suppNameEdit = pi; renderSupp(); setTimeout(() => { const i = document.getElementById('suppNameEditIn'); if (i) { i.focus(); try { i.select(); } catch (e) {} } }, 30); };
window.suppNameSave = function (pi) { if (suppNameEdit !== pi) return; suppNameCommit(pi); renderSupp(); };
function suppHistoryHtml() {
  const dates = Object.keys(suppStore.days).filter(d => (suppStore.days[d] || []).length).sort().reverse();
  let h = '';
  if (!dates.length) return h + '<div class="ml-empty">サプリの記録はまだありません。上のフォームから記録すると、ここに残ります。</div>'; /* 初回案内（v407） */
  /* 見出しは畳んだ一覧の見出し行（v456）。5件固定・増減なし（v447） */
  h += '<div class="ml-note">記録の修正・削除は、トップのカレンダーで日付をタップ</div>';
  h += dates.slice(0, 5).map(d => {
    const names = [];
    suppStore.days[d].forEach(e => e.items.forEach(it => names.push(it.name)));
    const label = names.slice(0, 3).join('、') + (names.length > 3 ? '、他' + (names.length - 3) + '件' : '');
    return '<div class="hist-row">' +
      '<span class="hist-date">' + formatDate(d) + '</span>' +
      '<span class="hist-vol">' + escapeHtml(label) + '</span></div>';
  }).join('');
  return h;
}
let stockOpen = false, stockEdit = -1;
function stockCalc(it) {
  const days = Math.max(0, Math.round((new Date(dstr(new Date()) + 'T00:00:00') - new Date(it.start + 'T00:00:00')) / 86400000));
  const remain = Math.max(0, it.total - days * it.daily);
  return { remain: remain, daysLeft: it.daily > 0 ? Math.ceil(remain / it.daily) : 0, pct: it.total > 0 ? Math.round(remain / it.total * 100) : 0 };
}
function stockHtml() {
  const ed = stockEdit >= 0 && stockStore[stockEdit] ? stockStore[stockEdit] : null;
  const form = '<div class="ml-bd' + (stockOpen ? ' show' : '') + '">' +
    '<div class="ml-frow"><input id="stockName" aria-label="残量チェックの名前" class="ml-namein" type="text" placeholder="名前（10文字まで）" maxlength="10" autocomplete="off" value="' + (ed ? escapeHtml(ed.name) : '') + '"></div>' +
    '<div class="ml-frow"><span class="set-unit stock-unit"><input id="stockTotal" aria-label="総量（g/粒）" class="ml-namein" type="text" readonly inputmode="none" placeholder="総量" value="' + (ed ? ed.total : '') + '"><i>g/粒</i></span>' +
    '<span class="set-unit stock-unit"><input id="stockDaily" aria-label="1日の使用量（g/粒）" class="ml-namein" type="text" readonly inputmode="none" placeholder="使用" value="' + (ed ? ed.daily : '') + '"><i>g/粒</i></span></div>' +
    '<div class="ml-acts stock-acts' + (ed ? ' editing' : '') + '">' + (ed ? '<button type="button" class="ml-addbtn" onclick="stockDelete()">削除</button>' : '') +
    '<button type="button" class="ml-go" onclick="stockSave()">' + (ed ? '登録し直す' : '登録') + '</button></div></div>';
  const rows = stockStore.map((it, i) => {
    const c = stockCalc(it);
    return '<button type="button" class="stock-row" onclick="stockEditOpen(' + i + ')">' +
      '<span class="stock-nm">' + escapeHtml(it.name) + '</span>' +
      '<span class="stock-st' + (c.remain <= 0 ? ' zero' : '') + '">' + (c.remain <= 0 ? 'なくなりました' : '残り約' + mlFmt(c.remain) + '・あと約' + c.daysLeft + '日分') + '</span><span class="ex-edit">編集</span></button>';
  }).join('');
  return '<div class="stock-card">' +
    '<button type="button" class="stock-hd" onclick="stockToggle()"><span>残量チェッカー</span><span class="ex-toggle-icon' + (stockOpen ? ' is-open' : '') + '"></span></button>' +
    form + '</div>' + rows;
}
window.stockToggle = function () {
  stockOpen = !stockOpen;
  const card = document.querySelector('#mealSuppTab .stock-card');
  if (!card) { if (!stockOpen) stockEdit = -1; renderSupp(); return; }
  const bd = card.querySelector('.ml-bd');
  const cv = card.querySelector('.ex-toggle-icon'); if (cv) cv.classList.toggle('is-open', stockOpen);
  if (!stockOpen) { /* 閉じたら編集中の下書きを破棄（縮み終わってから描き直す） */
    stockEdit = -1;
    if (bd) accAnim(bd, false, null, () => renderSupp()); else renderSupp();
    return;
  }
  if (bd) accAnim(bd, true, () => bd.classList.add('show'), null);
};
window.stockEditOpen = function (i) { stockEdit = i; stockOpen = true; renderSupp(); };
window.stockSave = function () {
  const name = (document.getElementById('stockName').value || '').trim().slice(0, 10);
  const total = Number(document.getElementById('stockTotal').value);
  const daily = Number(document.getElementById('stockDaily').value);
  if (!name) { window.alert('名前を入れてね'); return; }
  if (!(total > 0) || !(daily > 0)) { window.alert('総量と使用量を入れてね'); return; }
  const item = { name: name, total: total, daily: daily, start: dstr(new Date()) };
  if (stockEdit >= 0) {
    if (transact(['stocks'], () => { stockStore[stockEdit] = item; })) { stockEdit = -1; stockOpen = false; window.alert('登録し直した'); renderSupp(); } /* v458：登録し直したらフォームを畳む */
    return;
  }
  if (stockStore.length >= 5) { window.alert('登録は5件まで'); return; }
  if (transact(['stocks'], () => { stockStore.push(item); })) { stockOpen = false; window.alert('登録した'); renderSupp(); } /* v458：登録したらフォームを畳む */
};
window.stockDelete = async function () {
  if (stockEdit < 0 || !stockStore[stockEdit]) return;
  if (!(await window.askConfirm('「' + escapeHtml(stockStore[stockEdit].name) + '」を削除しますか？'))) return;
  if (transact(['stocks'], () => { stockStore.splice(stockEdit, 1); })) { stockEdit = -1; renderSupp(); }
};
window.suppDelEntryEditItem = function (ii) { if (suppEditEntry) { suppEditEntry.items.splice(ii, 1); renderSupp(); } };
window.suppCancelEntryEdit = function () {
  const back = suppSheetEdit; /* 日シートから入った編集は、キャンセルでもトップ（カレンダー）へ戻る */
  suppEditEntry = null; suppSheetEdit = false;
  if (back) { enterTop(); return; }
  renderSupp();
};
window.suppEntryUpdate = function () {
  if (!suppEditEntry) return;
  const e = suppEditEntry.e, items = suppEditEntry.items;
  const ok = suppMut(() => {
    const arr = suppStore.days[suppDate];
    if (!arr || !arr[e]) return;
    if (items.length) arr[e].items = items;
    else { arr.splice(e, 1); if (!arr.length) delete suppStore.days[suppDate]; }
  });
  if (ok) {
    const back = suppSheetEdit; /* 日シートから入った編集は、更新でもトップ（カレンダー）へ戻る（保存に失敗したら編集に残る） */
    suppEditEntry = null; suppSheetEdit = false;
    window.alert('更新した');
    if (back) { enterTop(); return; }
    renderSupp();
  }
};
window.suppToggleEntry = function (ei) {
  const cards = document.querySelectorAll('#mealSuppTab .ml-ecard');
  if (!cards.length) { suppAcc.e = suppAcc.e === ei ? -1 : ei; renderSupp(); return; }
  keepPos(cards[ei], () => {
    suppAcc.e = suppAcc.e === ei ? -1 : ei;
    cards.forEach((c, i) => {
      const o = suppAcc.e === i, was = c.classList.contains('open');
      const cv = c.querySelector('.ex-toggle-icon');
      if (cv) cv.classList.toggle('is-open', o);
      const bd = c.querySelector('.ml-bd');
      if (bd && was !== o) accAnim(bd, o, () => c.classList.add('open'), () => c.classList.remove('open'));
      else c.classList.toggle('open', o);
    });
  });
};
window.suppTogglePreset = function (pi, mode) {
  if (mode === 'edit') {
    if (suppEditPreset === pi) { suppEditPreset = -1; suppEditWork = null; suppListOpen = 'preset'; suppAcc = { e: -1, p: pi, pm: 'view' }; }
    else { suppEditPreset = pi; suppEditWork = { items: JSON.parse(JSON.stringify(suppStore.presets[pi].items)) }; suppEditEntry = null; suppNameEdit = -1; suppListOpen = ''; suppAcc = { e: -1, p: -1, pm: '' }; }
    renderSupp();
    if (suppEditPreset === pi) setTimeout(() => window.scrollTo(0, 0), 30);
    return;
  }
  if (suppNameEdit >= 0) return;
  if (suppEditPreset === pi) { suppEditPreset = -1; suppEditWork = null; suppListOpen = 'preset'; renderSupp(); return; }
  const cards = document.querySelectorAll('#mealSuppTab .ml-pcard');
  if (!cards.length) { if (suppAcc.p === pi && suppAcc.pm === mode) { suppAcc.p = -1; suppAcc.pm = ''; } else { suppAcc.p = pi; suppAcc.pm = mode; } renderSupp(); return; }
  keepPos(cards[pi], () => {
    if (suppAcc.p === pi && suppAcc.pm === mode) { suppAcc.p = -1; suppAcc.pm = ''; } else { suppAcc.p = pi; suppAcc.pm = mode; }
    cards.forEach((c, i) => {
      const o = suppAcc.p === i, was = c.classList.contains('open');
      const cv = c.querySelector('.ex-toggle-icon');
      if (cv) cv.classList.toggle('is-open', o);
      const bd = c.querySelector('.ml-bd');
      if (o && bd) bd.innerHTML = suppPresetBody(i);
      if (bd && was !== o) accAnim(bd, o, () => c.classList.add('open'), () => c.classList.remove('open'));
      else c.classList.toggle('open', o);
    });
  });
  if (suppAcc.p === pi) setTimeout(() => mlScrollCardBottom(cards[pi], null), 220);
};
window.suppRegister = function (pi) {
  const pr = suppStore.presets[pi];
  if (!pr || !pr.items.length) { window.alert('サプリが入ってない'); return; }
  const copy = pr.items.map(it => ({ ...it }));
  if (suppMut(() => {
    if (!suppStore.days[suppDate]) suppStore.days[suppDate] = [];
    suppStore.days[suppDate].push({ items: copy });
  })) { window.alert('記録した'); renderSupp(); }
};
window.suppDelEntry = async function (ei) {
  if (!(await askConfirm('この登録を削除しますか？', '削除'))) return;
  if (suppEditEntry && ei <= suppEditEntry.e) suppEditEntry = null;
  if (suppMut(() => {
    const arr = suppStore.days[suppDate] || [];
    arr.splice(ei, 1);
    if (!arr.length) delete suppStore.days[suppDate];
  })) { if (suppAcc.e === ei) suppAcc.e = -1; window.alert('削除した'); renderSupp(); }
};
window.suppDelPreset = async function (pi) {
  if (!(await askConfirm('プリセット ' + (pi + 1) + ' を削除しますか？', '削除'))) return;
  if (suppMut(() => { suppStore.presets.splice(pi, 1); })) { suppAcc.p = -1; if (suppEditPreset === pi) suppEditPreset = -1; else if (suppEditPreset > pi) suppEditPreset--; window.alert('削除した'); renderSupp(); }
};
window.suppAddPreset = function () {
  if (suppMut(() => { suppStore.presets.push({ name: '', items: [] }); })) {
    suppAcc = { e: -1, p: -1, pm: '' };
    renderSupp();
  }
};
window.suppDelDraftItem = function (ii) { if (suppDraft) { suppDraft.items.splice(ii, 1); renderSupp(); } };
let suppFormMi = []; /* 入力中のサプリ品目の栄養素 [{i: MICRO_DEFSの番号, v: 量}]（v330） */
function suppMiSync() {
  suppFormMi.forEach(r => { const el = document.getElementById('suppMiVal' + r.i); if (el) r.v = el.value; });
}
function suppMiAreaHtml() {
  const chips = MICRO_DEFS.map((d, i) => '<button type="button" class="smi-chip' + (suppFormMi.some(r => r.i === i) ? ' on' : '') + '" onclick="suppMiToggle(' + i + ')">' + d.lb + '</button>').join('');
  const rows = suppFormMi.map(r => { const d = MICRO_DEFS[r.i];
    return '<div class="smi-row"><span class="smi-lb">' + d.lb + '</span>' +
      '<span class="set-unit gin-unit smi-unit"><input id="suppMiVal' + r.i + '" aria-label="' + d.lb + 'の量（' + d.unit + '）" class="ml-gin smi-in" type="text" readonly inputmode="none" value="' + escapeHtml(String(r.v || '')) + '"><i>' + d.unit + '</i></span>' +
      '<button type="button" class="ml-del" onclick="suppMiToggle(' + r.i + ')" aria-label="栄養素を消す">✕</button></div>'; }).join('');
  return '<div class="smi-chips">' + chips + '</div>' + rows;
}
window.suppMiToggle = function (i) {
  suppMiSync();
  const at = suppFormMi.findIndex(r => r.i === i);
  if (at >= 0) suppFormMi.splice(at, 1);
  else { suppFormMi.push({ i: i, v: '' }); suppFormMi.sort((a, b) => a.i - b.i); }
  const area = document.getElementById('suppMiArea');
  if (area) area.innerHTML = suppMiAreaHtml();
  suppDestSync();
};
function suppFormMiValues() {
  suppMiSync();
  const mi = MICRO_DEFS.map(() => 0);
  suppFormMi.forEach(r => { const v = parseFloat(r.v); if (isFinite(v) && v > 0) mi[r.i] = Math.min(99999, v); });
  return mi;
}
function suppReadFormItem() {
  const nameEl = document.getElementById('suppName');
  let name = nameEl ? nameEl.value.trim() : '';
  const mi = suppFormMiValues();
  const hasMi = mi.some(v => v > 0);
  if (!name && hasMi) name = MICRO_DEFS.filter((d, i) => mi[i] > 0).map(d => d.lb).join('・'); /* 名前なしは栄養素名を品目名にする（単体サプリ用、v331） */
  if (!name) return null;
  const gv = parseFloat((document.getElementById('suppG') || {}).value);
  const g = isFinite(gv) && gv > 0 ? Math.min(2000, gv) : 0; /* グラムはメモ専用：空・不正は 0（メモなし） */
  const item = { name: name.slice(0, 60), g: g };
  if (hasMi) item.mi = mi;
  return item;
}
function suppPushFormItem(item) {
  if (suppEditEntry) { suppEditEntry.items.push(item); return true; }
  if (suppEditPreset >= 0 && suppEditWork) { suppEditWork.items.push(item); return true; }
  suppDraft.items.push(item);
  return true;
}
window.suppAddManual = function () {
  const item = suppReadFormItem();
  if (!item) { window.alert('サプリ名を入れて'); return; }
  if (!suppPushFormItem(item)) return;
  suppFormMi = [];
  renderSupp();
};
/* 編集モードの「更新」（v456：新規登録は行き先ボタン suppDest へ移した） */
window.suppFormDone = function () {
  const nameEmpty = !(((document.getElementById('suppName') || {}).value || '').trim());
  const hasNums = ((document.getElementById('suppG') || {}).value || '') !== '';
  if (nameEmpty && hasNums && !suppFormMiValues().some(v => v > 0)) { window.alert('サプリ名を入れて'); return; }
  const item = suppReadFormItem();
  if (item && !suppPushFormItem(item)) return;
  if (item) suppFormMi = [];
  if (suppEditPreset >= 0) {
    const pi = suppEditPreset; const wk = suppEditWork;
    if (!wk || !wk.items.length) { window.alert('サプリが入ってない'); return; }
    if (!suppMut(() => { suppStore.presets[pi].items = wk.items; })) { renderSupp(); return; }
    suppEditPreset = -1; suppEditWork = null;
    suppListOpen = 'preset'; suppAcc = { e: -1, p: pi, pm: 'view' };
    window.alert('更新した'); /* v458：無言だった更新に手応えを足す */
    renderSupp();
    suppScrollToList('preset');
  }
};
/* 登録後に開いた一覧が見える所まで送る（v456。サプリはwindowスクロール） */
function suppScrollToList(kind) {
  const hd = document.querySelector('#mealSuppTab .ml-listhd[data-list="' + kind + '"]');
  if (!hd) return;
  setTimeout(() => {
    const bd = hd.nextElementSibling;
    const target = (bd && bd.classList.contains('ml-listbd')) ? bd : hd;
    mlScrollCardBottom(target, null);
  }, 30);
}
/* セット登録直後（v456）：名前入力にフォーカスしてキーボードを出し、
   配置は上から名前入力欄→トースト→キーボードになるよう送る（食事側 mealFocusNameAboveToast と同形）。
   名前編集中は器の下余白を広げて（.ml-nameedit-open）必ず送れる量を確保する。
   サプリの器はwindowスクロールなので送り先はwindow */
function suppFocusNameAboveToast(inputId) {
  const body = document.getElementById('mealSuppTab');
  const input = document.getElementById(inputId);
  if (!body || !input) return;
  body.classList.add('ml-nameedit-open');
  try { input.focus({ preventScroll: true }); } catch (e) { input.focus(); }
  const place = () => {
    const i = document.getElementById(inputId);
    if (!i) return;
    const toast = document.getElementById('toast');
    const vv = window.visualViewport;
    const kb = vv ? Math.max(0, window.innerHeight - vv.height - vv.offsetTop) : 0;
    const toastBottom = kb > 80 ? kb + 12 : 96; /* toastFollowKeyboard と同じ逃がし方 */
    const toastH = (toast && toast.classList.contains('show')) ? toast.getBoundingClientRect().height : 73;
    const limit = window.innerHeight - toastBottom - toastH - 16; /* 名前欄の下端はトースト上端より16px上まで */
    const dy = i.getBoundingClientRect().bottom - limit;
    if (dy > 0) window.scrollBy({ top: dy, behavior: 'auto' }); /* windowの長い距離はsmoothだと間に合わず名前欄がキーボード裏に残る */
  };
  requestAnimationFrame(place);
  setTimeout(place, 400); /* キーボードが出て visualViewport が縮んだ後にもう一度合わせる */
  if (window.visualViewport) {
    const onVv = () => place();
    window.visualViewport.addEventListener('resize', onVv);
    setTimeout(() => { if (window.visualViewport) window.visualViewport.removeEventListener('resize', onVv); }, 1500);
  }
}
/* 行き先ボタン（v456）：追加リスト＋フォームの未追加分を、選んだ行き先へ登録する */
window.suppDest = function (dest) {
  const nameEmpty = !(((document.getElementById('suppName') || {}).value || '').trim());
  const hasNums = ((document.getElementById('suppG') || {}).value || '') !== '';
  if (nameEmpty && hasNums && !suppFormMiValues().some(v => v > 0)) { window.alert('サプリ名を入れて'); return; }
  const item = suppReadFormItem();
  const items = suppDraft.items.concat(item ? [item] : []);
  if (!items.length) { window.alert('サプリが入ってない'); return; }
  const copy = JSON.parse(JSON.stringify(items));
  if (dest === 'preset') {
    if (!suppMut(() => { suppStore.presets.push({ name: '', items: copy }); })) {
      suppDraft.items = items; renderSupp(); return;
    }
    const pi = suppStore.presets.length - 1;
    suppDraft = { items: [] }; suppFormMi = [];
    suppListOpen = 'preset'; suppAcc = { e: -1, p: pi, pm: 'view' }; suppNameEdit = pi; /* 名前入力枠を開いてキーボードを出す（決定2変更） */
    renderSupp();
    showUndoToast('セット登録しました', () => suppUndoDest({ dest: 'preset', idx: pi, items: copy }),
      { label: '取り消して戻す', twoLine: true });
    suppFocusNameAboveToast('suppNameEditIn');
    return;
  }
  /* 個別記録 */
  const date = suppDate;
  const idx = (suppStore.days[date] || []).length;
  if (!suppMut(() => {
    if (!suppStore.days[date]) suppStore.days[date] = [];
    suppStore.days[date].push({ items: copy });
  })) { suppDraft.items = items; renderSupp(); return; }
  suppDraft = { items: [] }; suppFormMi = [];
  suppListOpen = 'hist';
  renderSupp();
  suppScrollToList('hist');
  showUndoToast('個別記録しました', () => suppUndoDest({ dest: 'item', date: date, idx: idx, items: copy }),
    { label: '取り消して戻す', twoLine: true });
};
/* 取り消して戻す（v456）：登録した枠・行を特定して消し、品目を追加リストの後ろへ戻す。
   特定は番号＋品目の控えの一致。既に手で消されていたら何もしない */
function suppUndoDest(info) {
  const sameItems = arr => JSON.stringify(arr || []) === JSON.stringify(info.items);
  let removed = false;
  if (info.dest === 'item') {
    const arr = suppStore.days[info.date] || [];
    let ei = (arr[info.idx] && sameItems(arr[info.idx].items)) ? info.idx : -1;
    if (ei < 0) { for (let i = arr.length - 1; i >= 0; i--) if (sameItems(arr[i].items)) { ei = i; break; } }
    if (ei < 0) return; /* 先に手で削除されていたら二重に消さない・戻さない */
    removed = suppMut(() => {
      const a = suppStore.days[info.date] || [];
      a.splice(ei, 1);
      if (!a.length) delete suppStore.days[info.date];
    });
    if (!removed) return;
  } else if (info.dest === 'preset') {
    let pi = (suppStore.presets[info.idx] && sameItems(suppStore.presets[info.idx].items)) ? info.idx : -1;
    if (pi < 0) { for (let i = suppStore.presets.length - 1; i >= 0; i--) if (sameItems(suppStore.presets[i].items)) { pi = i; break; } }
    if (pi < 0) return;
    if (!suppMut(() => { suppStore.presets.splice(pi, 1); })) return;
    if (suppAcc.p === pi) suppAcc.p = -1; else if (suppAcc.p > pi) suppAcc.p--;
    if (suppNameEdit === pi) suppNameEdit = -1; else if (suppNameEdit > pi) suppNameEdit--;
    if (suppEditPreset === pi) { suppEditPreset = -1; suppEditWork = null; } else if (suppEditPreset > pi) suppEditPreset--;
    removed = true;
  }
  if (!removed) return;
  /* 戻る品目は今の追加リストの後ろに足す（決定3） */
  JSON.parse(JSON.stringify(info.items)).forEach(it => suppDraft.items.push(it));
  suppListOpen = '';
  renderSupp();
  const suppTab = document.getElementById('mealSuppTab');
  if (suppTab && !suppTab.hidden) window.scrollTo(0, 0); /* 別画面で取り消した時は画面を動かさない */
}
window.suppCommitDraft = function () {
  if (!suppDraft || !suppDraft.items.length) { window.alert('サプリが入ってない'); return; }
  const items = suppDraft.items;
  if (suppMut(() => {
    if (!suppStore.days[suppDate]) suppStore.days[suppDate] = [];
    suppStore.days[suppDate].push({ items: items });
  })) { suppDraft = { items: [] }; window.alert('記録した'); renderSupp(); }
};
window.openEditPage = function () {
  openLayer('edit', () => !editEl && !detailEl && !sheetEl, () => {
    editEl = document.getElementById('editPage');
    editEl.hidden = false;
    const sc = editEl.querySelector('.dt-body'); if (sc) sc.scrollTop = 0; /* 編集は開くたび先頭から（v389：隠して残す作りなので前回の位置が残る。設定と同じ形） */
    ensureMenu();
    initDraft();
    editType = visibleDaysOf(viewSplitId)[0]; /* 初期タブは見ている分割の初日 */
    const o = document.getElementById('menuEditor');
    if (o && !o.dataset.bound) {
      o.dataset.bound = '1';
      o.addEventListener('click', onEditorClick);
      o.addEventListener('input', onEditorInput);
      o.addEventListener('compositionend', onEditorInput);
    }
    return () => safe(() => { renderOtherHide(); renderMenuSummary(); renderEditor(); });
  });
};
function removeEditPage() { if (!editEl) return; editEl.hidden = true; editEl = null; draft = null; override = null; viewTypeSel = null; requestRender({ view: 'home' }); } /* 編集から戻ったらホームの部位選択は今日へ（v389。キャンセルは編集に残る。v458で保存後も閉じてここを通る） */
window.leaveEditPage = async function () {
  if (!editEl) return;
  if (draftDirty() && !(await askConfirm('保存していない変更があります。破棄して閉じますか？', '破棄'))) return;
  removeEditPage(); leaveLayer();
};

