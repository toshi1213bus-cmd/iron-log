/* =====================================================================
   extras.js：画面（ホーム／カレンダー／日付シート／メニュー編集／テンキー／タブ）と、描画の入口
   index.html のスクリプトの後ろに読み込む。index.html の関数は上書き（ラップ）しない

   ■ extras.js が index.html に公開するもの（index.html はこれ以外の中身を知らない）
     requestRender(scope)  … 画面更新の唯一の入口（下の paint）
     askConfirm / alert    … 確認ダイアログ・トースト
     todayType / menuAddExercise / tplExport / tplImport … 部位・メニュー（PARTS.menu もここで登録）
     Numpad                … テンキーの窓口（close / followNewRow / release）
   ■ PR演出：prSnap / prCheck / showPRModal（保存時の判定と、金色の「記録更新！！」モーダル＋ゴリ朱印の押印アニメ＋バイブ。初回記録は出さない）
   ■ ホームの種目行には開閉にかかわらず常に「詳細」ボタンがあり、種目別の詳細ページ（全画面）へ移動できる（openDetail）
     switchTab / enterFitness / openSetPage / showHelp など … HTML の onclick から呼ばれるもの
   ===================================================================== */
(function () {
const pad = pad2, dstr = toDateStr, fmtD = formatDate; /* index.html の共通関数 */

/* ===== トースト / 確認ダイアログ ===== */
const toastEl = document.createElement('div');
toastEl.id = 'toast';
toastEl.setAttribute('role', 'status');
toastEl.setAttribute('aria-live', 'polite');
document.body.appendChild(toastEl);
let toastTimer;
let undoTick = null; /* 「元に戻す」の残り秒数を更新するタイマー */
const undoQueue = []; /* 取り消し待ち（削除ごとに1件積む。末尾が表示中で、新しいものから順に戻す） */
let undoShown = null; /* いまトーストに表示している取り消し */
let undoBtn = null; /* 表示中の「元に戻す」ボタン */
/* 取り消しの待ち行列とタイマーを止める（別の通知が出たときに必ず通す） */
function clearUndo() {
  undoQueue.length = 0;
  undoShown = null;
  undoBtn = null;
  if (undoTick) { clearInterval(undoTick); undoTick = null; }
}
/* kind: 'ok'（保存できた）／'err'（失敗）。省略時は文言から判定 */
window.alert = function (msg, ms, kind) {
  const m = String(msg);
  toastEl.textContent = m;
  toastEl.className = 'show' + (kind ? ' ' + kind : /できません|失敗/.test(m) ? ' err' : '');
  clearTimeout(toastTimer);
  clearUndo(); /* 別の通知が出たら、取り消しの残り時間表示も止める */
  toastTimer = setTimeout(() => toastEl.classList.remove('show'), ms || 2200);
};
/* 削除の取り消し用トースト（「元に戻す (10s)」ボタンつき。残り秒数が減り、10秒で消える）
   連続で削除しても前の取り消しは消えない：削除ごとに待ち行列へ積み、新しいものから順に戻せる。
   期限は削除ごとに個別（押した時点から10秒）で、表示中のものが終わると前のものが残り時間つきで出る */
const UNDO_SEC = 10;
function paintUndo() {
  const cur = undoQueue[undoQueue.length - 1] || null;
  if (!cur) {
    if (undoTick) { clearInterval(undoTick); undoTick = null; }
    undoShown = null;
    undoBtn = null;
    toastEl.classList.remove('show', 'undoable');
    toastEl.innerHTML = '';
    return;
  }
  if (undoShown === cur) return; /* 表示中のものはそのまま（秒数だけ tick で更新） */
  undoShown = cur;
  toastEl.innerHTML = '';
  const span = document.createElement('span');
  span.textContent = cur.msg + (undoQueue.length > 1 ? '（あと' + (undoQueue.length - 1) + '件も戻せます）' : '');
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'toast-undo';
  btn.textContent = '元に戻す (' + Math.max(1, Math.ceil((cur.endAt - Date.now()) / 1000)) + 's)';
  btn.addEventListener('click', () => {
    const i = undoQueue.indexOf(cur);
    if (i >= 0) undoQueue.splice(i, 1);
    undoShown = null;
    paintUndo();
    if (cur.onUndo) cur.onUndo();
  });
  undoBtn = btn;
  toastEl.appendChild(span);
  toastEl.appendChild(btn);
  toastEl.className = 'show undoable';
  if (!undoTick) {
    undoTick = setInterval(() => {
      const now = Date.now();
      for (let i = undoQueue.length - 1; i >= 0; i--) if (undoQueue[i].endAt <= now) undoQueue.splice(i, 1);
      const c = undoQueue[undoQueue.length - 1] || null;
      if (c !== undoShown) { paintUndo(); return; }
      if (c && undoBtn) undoBtn.textContent = '元に戻す (' + Math.max(1, Math.ceil((c.endAt - now) / 1000)) + 's)';
    }, 250);
  }
}
window.showUndoToast = function (msg, onUndo) {
  clearTimeout(toastTimer);
  undoQueue.push({ msg: msg, onUndo: onUndo, endAt: Date.now() + UNDO_SEC * 1000 });
  undoShown = null; /* 新しく積んだ末尾を必ず表示し直す */
  paintUndo();
};
/* ===== ダイアログのフォーカスとEscape（v372）=====
   開いたら安全側のボタンへフォーカスし、閉じたら開いた要素へ戻す（再描画で消えていたら戻さない）。
   重なって開く場合（日シート→選択モーダル等）に備えて戻し先は積み重ねる */
const modalFocusStack = [];
function focusModal(o, sel, opts) {
  modalFocusStack.push(document.activeElement);
  const t = (sel && o.querySelector(sel)) || o.querySelector('button');
  /* preventScroll：長いダイアログで下のボタンへフォーカスした時に中身が下までスクロールするのを止める（v384） */
  if (t) { try { t.focus(opts && opts.preventScroll ? { preventScroll: true } : undefined); } catch (e) { t.focus(); } }
}
function restoreModalFocus() {
  const t = modalFocusStack.pop();
  if (t && document.contains(t) && typeof t.focus === 'function') t.focus();
}
document.addEventListener('keydown', e => {
  if (e.key !== 'Escape') return;
  const modal = document.getElementById('modal');
  if (modal) {
    e.preventDefault();
    if (modal.dataset.helpGen) closeHelpModal();
    else if (typeof modal._close === 'function') modal._close(false);
    else { modal.remove(); restoreModalFocus(); }
    return;
  }
  const picker = document.getElementById('pplPicker') || document.getElementById('hiitPicker') ||
    document.getElementById('splitPicker') || document.getElementById('useSplitPicker') ||
    document.getElementById('sharePicker');
  if (picker) { e.preventDefault(); picker.remove(); restoreModalFocus(); return; }
  if (sheetEl) { e.preventDefault(); closeSheet(); }
});

/* ask のルール：msg はHTMLとしてそのまま出す。呼び出し側は、ユーザー由来の文字列を必ず escapeHtml してから渡すこと。
   <br> など意図的なHTMLは呼び出し側が書いたリテラルだけにする（生のユーザー入力をそのまま渡さない） */
function ask(msg, ok) {
  return new Promise(resolve => {
    const o = document.createElement('div');
    o.id = 'modal';
    o.setAttribute('role', 'dialog');
    o.setAttribute('aria-modal', 'true');
    o.setAttribute('aria-label', '確認');
    o.innerHTML = '<div class="modal-box"><p>' + msg + '</p><div class="modal-actions">' +
      '<button type="button" data-v="0">キャンセル</button>' +
      '<button type="button" data-v="1" class="modal-danger">' + (ok || '削除') + '</button></div></div>';
    let done = false;
    o._close = v => { if (done) return; done = true; o.remove(); restoreModalFocus(); resolve(!!v); };
    o.addEventListener('click', e => {
      const b = e.target.closest('button');
      if (b || e.target === o) o._close(!!b && b.dataset.v === '1');
    });
    document.body.appendChild(o);
    focusModal(o, '[data-v="0"]'); /* 危険側に初期フォーカスを置かない（Enter誤爆防止） */
  });
}
window.askConfirm = ask;

/* 3択の確認（v381）：okLabel＝変更する側（金）、altLabel＝そのまま側（黒＋金枠）。
   背景タップ・Escape は取りやめ（null）として、alt と区別する。初期フォーカスは alt 側 */
function askChoice(msg, okLabel, altLabel) {
  return new Promise(resolve => {
    const o = document.createElement('div');
    o.id = 'modal';
    o.setAttribute('role', 'dialog');
    o.setAttribute('aria-modal', 'true');
    o.setAttribute('aria-label', '確認');
    o.innerHTML = '<div class="modal-box"><p>' + msg + '</p><div class="modal-actions">' +
      '<button type="button" data-v="alt">' + altLabel + '</button>' +
      '<button type="button" data-v="ok" class="modal-danger">' + okLabel + '</button></div></div>';
    let done = false;
    o._close = v => { if (done) return; done = true; o.remove(); restoreModalFocus(); resolve(v); };
    o.addEventListener('click', e => {
      const b = e.target.closest('button');
      if (b) o._close(b.dataset.v);
      else if (e.target === o) o._close(null);
    });
    document.body.appendChild(o);
    focusModal(o, '[data-v="alt"]');
  });
}

/* 日タイプの表示名：内部キー SHOULDER は保存・集計の名前なので変えず、画面表示だけ Shoulder & Arms にする。
   横幅が足りない場所（大見出し・チップ・タブ・52px列・セット数の列）は & Arms を2行目に落とす */
const dayLabel = t => t === 'SHOULDER' ? 'Shoulder & Arms' : t;
const dayLabelBr = t => t === 'SHOULDER' ? 'Shoulder<br>& Arms' : t;

/* ===== 部位分類の選択モーダル（履歴・日付シート共通。ブラウザ標準の <select> は使わない）
   確認ダイアログ（#modal）と同じ黒×金。現在の部位は金文字＋チェック。タップで即反映して閉じる／キャンセル・背景タップで閉じる ===== */
window.pickPpl = function (d) {
  if (document.getElementById('pplPicker')) return; /* 二重表示しない */
  const cur = pplOf(d);
  /* 選択肢は使う分割の日のみ（記録は使う分割が正）。ただし別の種類がすでに付いている日は、
     現在の種類も末尾に並べて表示を落とさない（タップしても現在と同じ種類なので保存は走らず、記録データは変えない） */
  const opts = splitDef().days.slice();
  if (opts.indexOf(cur) < 0) opts.push(cur);
  const o = document.createElement('div');
  o.id = 'pplPicker';
  o.setAttribute('role', 'dialog');
  o.setAttribute('aria-modal', 'true');
  o.innerHTML = '<div class="modal-box"><p>部位を選択</p><div class="pk-list">' +
    opts.map(t => '<button type="button" class="pk-opt' + (t === cur ? ' cur' : '') + '" data-v="' + t + '"' +
      (t === cur ? ' aria-current="true"' : '') + '>' + dayLabel(t) + '</button>').join('') +
    '</div><div class="modal-actions"><button type="button" data-v="">キャンセル</button></div></div>';
  o.addEventListener('click', e => {
    const b = e.target.closest('button');
    if (!b && e.target !== o) return;
    const v = b ? b.dataset.v : '';
    o.remove(); restoreModalFocus();
    if (v && v !== cur) updateDayPpl(d, v); /* 変えたときだけ保存して再描画 */
  });
  document.body.appendChild(o);
  focusModal(o, '.pk-opt.cur');
};

/* ===== HIITの種類の選択モーダル（日付シートの「HIIT追加」用。部位選択と同じ黒×金。タップで即追加して閉じる） ===== */
window.pickHiit = function (d) {
  if (document.getElementById('hiitPicker')) return; /* 二重表示しない */
  const o = document.createElement('div');
  o.id = 'hiitPicker';
  o.setAttribute('role', 'dialog');
  o.setAttribute('aria-modal', 'true');
  o.innerHTML = '<div class="modal-box"><p>HIITの種類を選択</p><div class="pk-list">' +
    HIIT_PRESETS.map(p => '<button type="button" class="pk-opt" data-v="' + p.name + '">' + p.name + '</button>').join('') +
    '</div><div class="modal-actions"><button type="button" data-v="">キャンセル</button></div></div>';
  o.addEventListener('click', e => {
    const b = e.target.closest('button');
    if (!b && e.target !== o) return;
    const v = b ? b.dataset.v : '';
    o.remove(); restoreModalFocus();
    if (v) {
      const pr = HIIT_PRESETS.find(p => p.name === v);
      markHiitDay(d, v, pr ? { w: pr.work, r: pr.rest, n: pr.rounds } : null);
      renderSheet();
      requestRender('all');
    }
  });
  document.body.appendChild(o);
  focusModal(o, '.pk-opt');
};

/* ===== チートデイ（v380）：日シート見出しのボタンで付け外しする。
   OFF→倍率ダイアログ（1.5/2/3/4倍以上/印だけ）。選ぶとその日の合計が目標kcal×倍率になるよう
   残りを「チートミール（推定）」として食事に足す（P10/F45/C45、品目上限以下に分割）。
   ON→再タップで印と推定を一緒に消す（推定を手で編集していた時だけ確認を挟む）。
   トレ・有酸素・HIIT・休息日など他の記録とは排他にしない。未来日には付けない ===== */
function cheatEstimateItems(kcal) {
  const items = [];
  let rest = Math.round(kcal);
  while (rest > 0) {
    const k = Math.min(6000, rest); /* 1品目6,000kcal以下：C45%でも675gでPFC上限999gに当たらない */
    const pp = Math.round(k * 0.10 / 4 * 10) / 10, ff = Math.round(k * 0.45 / 9 * 10) / 10, cc = Math.round(k * 0.45 / 4 * 10) / 10;
    items.push({ name: 'チートミール（推定）', kcal: k, p: pp, f: ff, c: cc, g: Math.max(1, Math.round(pp + ff + cc)), label: '推定' });
    rest -= k;
  }
  return items;
}
function cheatApply(d, m) {
  if (!isRealDate(d) || d > dstr(new Date()) || cheatDays[d] || ![0, 1.5, 2, 3, 4].includes(m)) return { ok: false };
  if (m === 0) { /* 印だけ：推定は足さない */
    const ok0 = transact(['cheat'], () => { cheatDays[d] = { m: 0, k: 0 }; });
    return { ok: ok0, added: 0 };
  }
  const bc = bodyCalc();
  if (!bc || !(bc.kcal > 0)) return { ok: false, noTarget: true };
  const remain = Math.round(bc.kcal * m) - mealDayKcal(d);
  if (remain <= 0) { /* 記録済みが既に倍率以上：推定は足さず印だけ */
    const ok1 = transact(['cheat'], () => { cheatDays[d] = { m: m, k: 0 }; });
    return { ok: ok1, added: 0, over: true };
  }
  if (mealEntriesOn(d).length >= 30) { /* 食事の記録単位の上限（sanitizeMeals）に当たる日は印だけにする */
    const ok2 = transact(['cheat'], () => { cheatDays[d] = { m: m, k: 0 }; });
    return { ok: ok2, added: 0, capped: true };
  }
  const ok = transact(['cheat', 'meals'], () => {
    if (!mealStore.days[d]) mealStore.days[d] = [];
    mealStore.days[d].push({ items: cheatEstimateItems(remain), cheat: 1, src: 'cheat', srcName: 'チート推定' }); /* 由来（v409） */
    cheatDays[d] = { m: m, k: remain };
  });
  return { ok: ok, added: ok ? remain : 0 };
}
function cheatEdited(d) {
  const cur = cheatDays[d];
  if (!cur) return false;
  const ents = mealEntriesOn(d).filter(e => e.cheat === 1);
  if (!ents.length) return false; /* 推定を自分で削除済みなら印だけ消える（確認なし） */
  const sum = ents.reduce((a, e) => a + mealItemsKcal(e.items), 0);
  return sum !== (cur.k || 0); /* 推定を手で編集していたら保存した推定kcalと食い違う */
}
async function cheatRemove(d) {
  if (!cheatDays[d]) return false;
  if (cheatEdited(d) && !(await askConfirm('編集した推定も一緒に消えます。よろしいですか？', '消す'))) return false;
  const ok = transact(['cheat', 'meals'], () => {
    if (mealStore.days[d]) {
      mealStore.days[d] = mealStore.days[d].filter(e => e.cheat !== 1);
      if (!mealStore.days[d].length) delete mealStore.days[d];
    }
    delete cheatDays[d];
  });
  if (ok) { if (sheetDate === d) renderSheet(); requestRender('all'); }
  return ok;
}
window.pickCheat = function (d) {
  if (cheatDays[d]) { cheatRemove(d); return; } /* ON時は再タップで外す（休息日と同じトグル） */
  if (document.getElementById('cheatPicker')) return; /* 二重表示しない */
  const bc = bodyCalc();
  const o = document.createElement('div');
  o.id = 'cheatPicker';
  o.setAttribute('role', 'dialog');
  o.setAttribute('aria-modal', 'true');
  let opts;
  if (bc && bc.kcal > 0) {
    const lb = m => m + '倍（約' + nf(Math.round(bc.kcal * m)) + 'kcal）';
    opts = [1.5, 2, 3].map(m => '<button type="button" class="pk-opt" data-v="' + m + '">' + lb(m) + '</button>').join('') +
      '<button type="button" class="pk-opt" data-v="4">4倍以上（約' + nf(Math.round(bc.kcal * 4)) + 'kcal〜）</button>' +
      '<button type="button" class="pk-opt" data-v="0">印だけ</button>';
    o.innerHTML = '<div class="modal-box"><p>目標' + nf(bc.kcal) + 'kcalの何倍くらい食べた？</p><div class="pk-list">' + opts +
      '</div><div class="modal-actions"><button type="button" data-v="">キャンセル</button></div></div>';
  } else {
    o.innerHTML = '<div class="modal-box"><p>目標カロリーが計算できると倍率で記録できます</p><div class="pk-list">' +
      '<button type="button" class="pk-opt" data-v="0">印だけ</button>' +
      '</div><div class="modal-actions"><button type="button" data-v="">キャンセル</button></div></div>';
  }
  o.addEventListener('click', e => {
    const b = e.target.closest('button');
    if (!b && e.target !== o) return;
    const v = b ? b.dataset.v : '';
    o.remove(); restoreModalFocus();
    if (v === '') return;
    const r = cheatApply(d, Number(v));
    if (!r.ok) return;
    if (sheetDate === d) renderSheet();
    requestRender('all');
    if (r.over) window.alert('記録済みの分が既に' + v + '倍を超えています', 4000, 'ok');
    else if (r.capped) window.alert('食事の記録が多いため、印だけ付けました', 4000, 'ok');
  });
  document.body.appendChild(o);
  focusModal(o, '.pk-opt');
};

/* ===== データ使用量（「設定」タブ：約◯KB／目安5MB）
   このアプリのキー（simple_ ＝記録・有酸素・部位・メニュー・復元前の控え など ／ iron_ ＝最終バックアップ日・達成表示の既読など）だけを数える。
   localStorage は文字を2バイト（UTF-16）で数えるため、（キー名＋中身）の文字数×2 を使う ===== */
const USAGE_PREFIXES = ['simple_', 'iron_'];
function dataUsageBytes() {
  let chars = 0;
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i);
    if (!k || !USAGE_PREFIXES.some(p => k.indexOf(p) === 0)) continue;
    const v = localStorage.getItem(k);
    chars += k.length + (v == null ? 0 : v.length);
  }
  return chars * 2;
}
const USAGE_GUIDE_BYTES = 5 * 1024 * 1024; /* データ使用量の目安（5MB） */
function usageWarn(bytes) { return bytes >= USAGE_GUIDE_BYTES * 0.8; } /* 目安の8割で警告 */
function paintDataUsage() {
  const el = document.getElementById('dataUsageInfo');
  if (!el) return;
  try {
    const bytes = dataUsageBytes();
    const kb = bytes / 1024;
    let h = 'データ使用量：約' + (kb < 100 ? kb.toFixed(1) : Math.round(kb).toLocaleString()) + 'KB／目安5MB';
    if (usageWarn(bytes)) h += '<br><span style="color:#e5484d">⚠ 目安の8割を超えています。JSONバックアップを書き出して保存してください</span>';
    el.innerHTML = h;
  } catch (err) {
    el.textContent = 'データ使用量：取得できませんでした';
  }
}
window.paintDataUsage = paintDataUsage; window.cardioKcalPerMin = cardioKcalPerMin; /* index.html の exportData（最終バックアップ日の保存）からも呼ぶ */

/* ===== ページ別ヘルプ（v350）：本文はここ1か所だけに持ち、各ページの「ヘルプ」と設定の目次が同じ showHelp を呼ぶ ===== */
const HELP_PAGES = {
  start: { title: 'はじめに・ホーム画面に追加', sections: [
    ['ホーム画面に追加', 'ホーム画面に追加すると、アプリのようにアイコンから開けます。Android（Chrome）は右上のメニューから「アプリをインストール」または「ホーム画面に追加」、iPhone（Safari）は共有ボタンから「ホーム画面に追加」を選んでください。'],
    ['ヘルプの場所', '各ページの説明は、見出しの隣の「ヘルプ」から開けます。全体の目次は、下の設定アイコンを開いて下部の「ヘルプ」にあります。トップページの説明も目次の中です。'],
    ['注意', '記録は端末の中だけに保存されます。記録を始める前に、ホーム画面へ追加しておくのがおすすめです。']
  ] },
  top: { title: 'トップ・カレンダー', sections: [
    ['できること', 'カレンダー、回復量、今日の部位、体重・摂取kcalの推移、今日の栄養を1画面で確認できます。'],
    ['操作方法', '日付をタップすると、その日の記録の確認・修正・削除・追加ができます。年月をタップすると1週間表示と月表示が切り替わります。現在の分割は「見る分割」で、記録は使う分割で行います。『今日の部位』カードの『休息日』を押すと、今日を休息日として記録できます。休息日にしても部位は進まず、次回も同じ部位から始まります。もう一度押すと取り消せます。過去の日は、カレンダーで日付をタップして休息日にできます。カレンダーの金の斜線<span class="cal-help-diag" aria-hidden="true"></span>は、左から筋トレ・有酸素・HIIT・食事・サプリの記録です。記録した分だけ斜線が出ます。カレンダーの『休』は休息日の印です。日付をタップした画面の見出しにある『チートデイ』を押すと、その日をチートデイとして記録できます。カレンダーではマス全体の赤い☓で示します（凡例には並べていません）。トレーニングやHIITの記録がある日は休息日にできません。有酸素だけの日は休息日にできます。'],
    ['数字の見方', '回復量は、前回その部位を鍛えた日からの経過時間と、部位ごとの目安時間から出した割合です。睡眠と疲労感は記録だけして、回復量の計算にはまだ入っていません。回復量の枠をタップすると、ゴリラ全身と部位ごとの根拠（前回日・経過時間と目安時間・回復予定）が見られる詳細ページが開きます。記録がまだない部位は「未実施」と出ます。詳細の行をタップすると、前回入った部位ごとの内訳が開きます。実TDEEは昨日までの42日の食事と体重の記録から逆算した目安で、記録のない日は平均に入れません。実TDEEの「根拠」の中から、計算の起点を区切り直すこともできます。体重・摂取kcal推移の枠をタップすると、体重の傾きと実TDEEの内訳の詳細ページが開きます。目標カロリーとはまだ連動していません。'],
    ['注意', '記録は端末の中だけに保存されます。機種変更やブラウザのデータ削除に備えて、設定からJSONバックアップを残してください。'],
    ['下のアイコン', '分析／プロフィール／カレンダー（トップ）／設定。']
  ] },
  home: { title: '筋トレHOME', sections: [
    ['できること', '今日のメニューと完了状況、前回の記録、PRの有無を確認できます。'],
    ['操作方法', '種目名をタップすると過去記録が開きます。「入力」でその種目の記録画面へ、「詳細」で種目ごとの推移へ進みます。今日の記録がある種目と入力途中の種目は「続き」から、そのままセットを足したり直したりできます。メニューの編集は右上の「編集」から行います。部位の切り替えはメニュー上部のボタンです。部位は記録するたびに、次の部位へ進みます。休んだ日は進みません。'],
    ['数字の見方', '総負荷量は重量×回数の合計です。自重だけの種目は0kgとして数えますが、セット数には数えます。'],
    ['注意', '使っていない分割を見ている間は、記録の入口（入力・続き・アップ）は出ません。過去日の記録の修正・削除は、トップのカレンダーで日付をタップしてください。']
  ] },
  workout: { title: 'トレーニング記録', sections: [
    ['できること', '種目ごとに重量と回数をセット単位で記録できます。インターバルタイマーも使えます。'],
    ['操作方法', 'ホームで種目を選ぶと、名前と前回のセットが入ります。種目名を直接打って保存すると、メニューにも登録されます。「セット追加」で行を増やし、「保存」で記録します。入力途中でアプリを閉じても下書きとして残り、次に開いた時にこの画面へ戻ります。保存かキャンセルをすると下書きは消えます。'],
    ['数字の見方', '総負荷量は重量×回数の合計で、どの画面でも同じ計算です。ダンベルは片側（1個）の重さで記録し、総負荷量や推定1RMもその重さで計算します。'],
    ['注意', '履歴は閲覧専用です。今日の記録はホームの「続き」から足せます。過去日の記録の修正・削除は、トップのカレンダーで日付をタップしてください。']
  ] },
  cardio: { title: '有酸素', sections: [
    ['できること', 'ウォーク／ラン／バイク／その他の時間と、HIITタイマーを記録できます。'],
    ['操作方法', '種類を選んで分数を入れ、「保存」で記録します。HIITは下の「HIITタイマー」で、プリセットか運動・休憩・ラウンドを設定してスタートします。スタートすると全画面のタイマーが開きます。動きの名前を入れると、運動中に大きく表示します（空欄でも使えます）。'],
    ['数字の見方', '消費kcalは低めの目安です。種類ごとの強さと最新の体重から計算します。HIITはkcalに換算せず、有酸素の合計にも混ぜません。'],
    ['注意', '記録の修正・削除は、トップのカレンダーで日付をタップしてください。']
  ] },
  summary: { title: '筋トレまとめ', sections: [
    ['できること', '週間／月間のトレ回数・総負荷量・有酸素の合計と、前週・前月との差を確認できます。'],
    ['操作方法', '上部で週間と月間を切り替えます。推移グラフは指標（トレ回数／有酸素／総負荷量）と期間を切り替えられ、点をタップするとその週・月の数字が出ます。'],
    ['数字の見方', '週は月曜始まりです。差は「+1日」「-400kg」の形で出します。部位別のセット数の帯は目安の範囲です。効く部位の数字は、1.0＝主に効く部位、0.5＝半分くらいという目安です。名前から出した候補は、承認するまで部位別の集計に入りません。未分類の一覧か、種目詳細の「効く部位」で承認できます。月間の部位別行の週平均は直近4週の有効セット数の週平均、4週前比は主に効く種目の推定1RMを4週前と比べた伸びの真ん中の値です。比べる記録が足りない部位は4週前比を出しません。'],
    ['注意', '見ている分割のまとめは、その分割を使い始めた日以降の記録で集計します。']
  ] },
  mealHome: { title: '食事HOME・入力ハブ', sections: [
    ['できること', '体重・睡眠・疲労感の入力と、食事／サプリのセット記録、マイレシピの記録ができます。'],
    ['操作方法', '体重と睡眠は数字を入れて「記録」を押します。日付は矢印で前後に動かせます。食事セット／サプリセットは「記録」で今日の分として記録できます。マイレシピは「記録」を押すと開くので、食べた量をグラムで入れて記録します。'],
    ['数字の見方', '睡眠と疲労感は記録だけして、回復量の計算にはまだ入っていません。'],
    ['注意', 'セットの登録・編集は、食事／サプリページ上部の「セット登録」から、マイレシピの登録・編集は食事ページ上部の「マイレシピ」から行います。']
  ] },
  meals: { title: '食事記録', sections: [
    ['できること', '食品名の候補（辞書486品目と過去の記録）から選ぶか、手入力で食事を記録できます。セット登録とマイレシピもここです。'],
    ['操作方法', '食品名を打つと候補が出ます。「履歴」と付いた候補は過去に記録した品目で、選ぶと記録した時のグラム・kcal・PFCがそのまま入ります（グラムを変えても計算し直しません）。履歴候補の右の✕を押すと候補から外れますが、過去の記録は消えません。同じ品目をまた記録すると候補に戻ります。辞書の候補を選ぶとkcalとPFCが入り、グラムを変えるとその量に合わせて計算し直します。手入力では、kcalだけでも記録できます。PFCは分かる分だけ入れてください（空欄は未入力として扱い、0にはしません）。PFCが全部入っていてkcalが空なら自動計算します（P×4・F×9・C×4）。kcalを手で入れた場合はその値を優先し、PFCから計算したkcalが入力したkcalを超えた時だけ、上書きするか確認します。グラムは空でも記録できます。品目行をタップすると入力欄に読み込まれてPFCなどを直せます。「変更を反映」でその品目だけ差し替わるので、kcalだけ記録した品目も後からPFCを埋められます。記録枠の編集では、反映した後に「更新」を押すと保存されます。'],
    ['マイレシピ', '食事ページ上部の「マイレシピ」で、材料の総量を集めて「完了」を押すと、そのまま一覧に入って登録できます。名前は一覧で名前をタップすると入力枠になり、離れると保存されます（10文字まで）。行をタップして開くと完成後の総量を入れて「保存」できます。保存すると閉じて、名前の横に完成後の総量が出ます。完成後の総量は任意で、空にすると材料の合計で100gあたりに換算します。名前も完成後の総量も空のままでも、ホームのマイレシピ一覧から食べた量をグラムで入れて記録できます。材料のPFCとグラムが全部そろっていないと登録できません。家族分の材料の総量で登録しておけば、自分の取り分け分だけグラムで記録できます。記録した栄養値はその時点で固定され、後でレシピを直しても過去の記録は変わりません。'],
    ['注意', '「目安」と付いた食品は推定値です。手入力の材料を含む料理は、微量栄養素が一部不明として扱われます。PFC未入力のある日は、PFCの平均やトレ日・休息日の比較には入れません（kcalの平均と実TDEEには入ります）。記録の修正・削除は、トップのカレンダーで日付をタップしてください。']
  ] },
  supp: { title: 'サプリ', sections: [
    ['できること', 'サプリの記録とセット登録、残量チェッカーが使えます。'],
    ['操作方法', '名前と栄養素を入れて記録します。グラムはメモ用で、空でも記録できます。名前なしでも、栄養素だけで登録できます。栄養素は食事まとめのゲージに反映されます。'],
    ['残量チェッカー', '総量と1日分を登録すると、登録した日から1日分ずつ自動で減る目安を表示します。飲んだ記録とは連動しません。'],
    ['注意', '記録の修正・削除は、トップのカレンダーで日付をタップしてください。']
  ] },
  mealSummary: { title: '食事まとめ', sections: [
    ['できること', '直近28日の記録一覧（食事・休息日・体重・睡眠の日数）と、微量栄養素10種の充足率（今日と直近7日平均の切り替え）、不足している栄養素を補える食品、直近28日のトレ日と休息日の平均kcal・PFCの差を確認できます。'],
    ['数字の見方', '記録一覧は今日を含む28日の記録日数です。食事・体重・睡眠は28日中の日数で、休息日は休息日として記録した日数です。バーは1日の目安量に対する割合です。7日平均は昨日までの7日のうち食事を記録した日だけの平均です。70%未満の栄養素は「不足栄養素」に低い順で出ます。サプリで登録した栄養素も合算します。直近28日のトレ日と休息日で、平均kcalとPFCの差を確認できます。食事を記録した日だけの平均です。比較の休息日は、休息日として記録して食事も記録した日だけを数えるため、記録一覧の休息日と日数が違うことがあります。記録していない日は、どちらにも入れません。PFC未入力のある日も比較に入れず、除いた日数を表示します。運動消費は、筋トレの記録セット数に休憩込み3分を掛け、MET3.5と最新の体重で換算した推定に、有酸素の消費を足したものです。HIITは含みません。種目や休憩の長さ、強さによって実際の消費は変わるため、あくまで目安で正確な値ではありません。目標カロリーや実TDEEの計算には使っていません。'],
    ['チートデイ', 'たくさん食べた日は、日付をタップした画面の『チートデイ』から、目標カロリーの何倍くらい食べたかを選ぶだけで記録できます。足りない分は「チートミール（推定）」として食事に入ります（P10%・F45%・C45%の配分で、4倍以上は4倍として計算します）。自分で全部記録した日は「印だけ」を選んでください。チートデイはトレ日と休息日の比較と、AI分析のトレ日・休息日の平均からだけ除きます。実TDEEや記録一覧、摂取kcalの推移にはそのまま入ります。もう一度『チートデイ』を押すと、印と推定が一緒に消えます。'],
    ['注意', '手入力の食品は微量栄養素の計算に含まれません。マイレシピは記録時点の数字で合算します。']
  ] },
  profile: { title: 'プロフィール', sections: [
    ['できること', 'レベル・経験値・実績・得意種目と、身体データへの入口があります。'],
    ['数字の見方', '経験値は記録から自動で計算します（トレ1日、総負荷、PR更新、有酸素で増えます）。実績は達成した日が残ります。'],
    ['操作方法', '身体データ（身長・年齢・性別・目標など）は「身体データ」から設定します。目標カロリーと目標PFCの計算に使います。「ゴリラカードを共有」から、今日・今週・今月・累計のカード画像を作って共有できます。'],
    ['注意', 'レベルや実績は記録から計算するだけなので、記録を修正すると数字も変わります。']
  ] },
  ai: { title: 'AI分析', sections: [
    ['できること', '端末内の記録だけから、週間／月間の分析文章を自動で作ります。外部AIや通信は使っていません。'],
    ['操作方法', '上部で週間と月間を切り替えます。'],
    ['数字の見方', 'データ量の表示は、判定のもとになった記録日数です。記録が少ない間は参考程度に見てください。実TDEEは昨日までの42日の記録から逆算した目安で、記録のない日は平均に入れません。目標カロリーとはまだ連動していません。食事の分析でいう休息日は、休息日として記録した日だけです。チートデイとして記録した日は、トレ日・休息日の平均から除きます。記録のない日を休息日として推定することはありません。'],
    ['注意', '分析は目安です。体調や疲労感を優先してください。']
  ] },
  settings: { title: '設定', sections: [
    ['できること', 'CSV出力、バックアップの出力・復元と、各ページヘルプの目次があります。'],
    ['操作方法', 'CSV出力は、トレーニング／食事／身体データ／有酸素・HIITの記録を、表計算ソフトで開ける表のファイルで書き出します。記録を外で見るためのもので、復元には使えません。「出力（JSON）」でバックアップファイルを作ります。復元はファイルを選ぶか、JSONを貼り付けて「復元実行」を押します。'],
    ['数字の見方', 'スナップショットは毎日自動で作られる端末内の控えで、最大7日分残ります。クラウドは使いません。'],
    ['注意', '記録はブラウザ内に自動保存されますが、ブラウザのデータ削除や端末変更で消えます。JSONバックアップを端末の外にも残してください。復元すると現在の記録は置き換わります（復元前の控えは自動で残ります）。']
  ] }
};
function helpBtn(key, cls) {
  const p = HELP_PAGES[key];
  return '<button type="button" class="pg-help' + (cls ? ' ' + cls : '') + '" data-help="' + key + '" aria-label="' + (p ? p.title : '') + 'のヘルプ" onclick="showHelp(\'' + key + '\')">ヘルプ</button>';
}
function paintHelpIndex() {
  const el = document.getElementById('helpIndex');
  if (el) el.innerHTML = helpIndexHtml();
}
function helpIndexHtml() {
  return Object.keys(HELP_PAGES).map(k =>
    '<button type="button" class="help-idx-row" onclick="showHelp(\'' + k + '\')"><span>' + HELP_PAGES[k].title + '</span><span class="help-idx-chev">›</span></button>').join('');
}
/* 戻る操作（案A）：ヘルプ表示中だけ履歴に1つ積み、戻るでヘルプだけ閉じる。
   背後のレイヤーのフラグは state に残すので、popstate でレイヤーは閉じない。
   閉じるボタン→history.back() の完了前に開き直された場合は、popstate で履歴を積み直して開いたままにする */
let helpHist = false, helpGen = 0, helpBackGen = 0;
function closeHelpModal() {
  const o = document.getElementById('modal');
  if (o && o.dataset.helpGen) { o.remove(); restoreModalFocus(); }
  if (helpHist) { try { history.back(); } catch (e) { helpHist = false; } }
}
window.showHelp = function (key) {
  const p = HELP_PAGES[key];
  if (!p || document.getElementById('modal')) return;
  closePad();
  helpGen++;
  const o = document.createElement('div');
  o.id = 'modal';
  o.setAttribute('role', 'dialog');
  o.setAttribute('aria-modal', 'true');
  o.dataset.helpGen = String(helpGen);
  o.innerHTML = '<div class="modal-box help-box"><div class="help-title">' + p.title + '</div>' +
    p.sections.map(s => '<div class="help-sec"><div class="help-t">' + s[0] + '</div><div class="help-d">' + s[1] + '</div></div>').join('') +
    '<div class="modal-actions"><button type="button" class="modal-danger">閉じる</button></div></div>';
  o.addEventListener('click', e => {
    if (e.target === o || e.target.closest('button')) closeHelpModal();
  });
  document.body.appendChild(o);
  focusModal(o, '.modal-actions button', { preventScroll: true }); /* 開いた時は必ず一番上から（v384） */
  const hbox = o.querySelector('.help-box'); if (hbox) hbox.scrollTop = 0;
  if (!helpHist) {
    try {
      history.pushState(Object.assign({}, history.state || {}, { help: 1 }), '');
      helpHist = true;
      helpBackGen = helpGen;
    } catch (e) { /* 履歴が使えない環境では従来モーダルと同じ挙動に落ちる */ }
  }
};

/* ===== 編集・分析（「編集・分析/設定」タブの上サブタブ「編集・分析」）
   週は月曜始まり、月は YYYY-MM 単位。既存の workouts / dayPplMap（pplOf）/ cardios から毎回算出し、新しい保存キーは作らない。
   差分は「+1日／-400kg／+30分」の形だけ（％は使わない）。0件・比較元なしでも NaN は出さず「記録なし」または差分で表示する ===== */
let anMode = 'days'; /* 推移グラフの表示：'days'＝トレ回数 ／ 'cardio'＝有酸素 ／ 'vol'＝総負荷量。週間・月間で共通 */
let anMonths = 3; /* 月間推移グラフの表示月数：3／6／12（初期は3） */
let anSel = null; /* 月間推移グラフで選択中の月（ym）。null＝最新月 */
let anWeekSel = null; /* 週間推移グラフで選択中の週（週の開始日 ws）。null＝今週 */
let anPeriod = 'week'; /* 分析カードの期間：'week'＝週間分析（初期） ／ 'month'＝月間分析 */
const nf = n => Math.round(n).toLocaleString();
const sgn = (v, u) => v === 0 ? '±0' + u : (v > 0 ? '+' : '-') + Math.abs(v).toLocaleString() + u;
function bdg(cur, prev, u) {
  if (!cur && !prev) return '<span class="an-bd none">記録なし</span>';
  const v = Math.round(cur - prev);
  return '<span class="an-bd ' + (v > 0 ? 'up' : v < 0 ? 'down' : 'same') + '">' + sgn(v, u) + '</span>';
}
/* 日付ごとの総負荷（OTHER の日も含む） */
function volByDay() {
  const m = {};
  workouts.forEach(w => { m[w.dateStr] = (m[w.dateStr] || 0) + w.setList.reduce((a, s) => a + s.weight * s.reps, 0); });
  return m;
}
/* 見る分割の「時代」：日タイプ単位のまとめ（trainIn 系と部位別セット数）は、その分割が有効になった日（anchor）以降の記録だけを数える。
   OTHER のように両分割で共有の種類でも、別の分割の時代の記録はその分割のまとめに出さない。
   anchor がある分割は anchor 以降のみ。使う分割で anchor が無い場合は従来どおり全記録を数える。
   使っていない分割で anchor が無い場合は、その分割の時代はまだ始まっていないので記録は数えない。
   部位別の集計（muscleAgg 系）と推移グラフの系列（anWeekSeries／anSeries）は対象外で、従来どおり全期間ぶんを出す */
function inViewEra(d) {
  const a = splitAnchors[viewSplitId] || null;
  if (a) return d >= a;
  return viewSplitId === splitId;
}
/* 期間 test(dateStr) 内のトレ集計：全体と日タイプ別の日数・総負荷（部位別を丸めてから全体へ足す＝内訳と合計が必ず合う）。
   バケツは全語彙ぶん用意し、types を渡したときは全体（days/vol）をその集合の分だけで集計する（まとめの表示行と合計を一致させるため）。
   types を渡さないときは従来どおり全バケツの合計。
   対象は期間 test に加えて見る分割の時代（inViewEra）の中だけ。all を渡したときは時代で絞らない（推移グラフの系列専用） */
function trainIn(vol, test, types, all) {
  const r = { days: 0, vol: 0, by: {} };
  PPL_TYPES.forEach(t => { r.by[t] = { days: 0, vol: 0 }; });
  Object.keys(vol).forEach(d => {
    if (!test(d) || (!all && !inViewEra(d))) return;
    const t = r.by[pplOf(d)] ? pplOf(d) : 'OTHER';
    r.by[t].days++;
    r.by[t].vol += vol[d];
  });
  PPL_TYPES.forEach(t => { r.by[t].vol = Math.round(r.by[t].vol); });
  (types || PPL_TYPES).forEach(t => { const b = r.by[t]; if (b) { r.days += b.days; r.vol += b.vol; } });
  return r;
}
function metKcalPerMin(met) {
  /* MET→1分あたり消費kcal。MET×3.5×最新体重÷200。体重記録が無ければ固定値（MET5＝KCAL_PER_MIN）をMET比で換算 */
  try {
    if (weightData && weightData.length) {
      const kg = Number(weightData[weightData.length - 1].kg);
      if (kg > 0) return met * 3.5 * kg / 200;
    }
  } catch (e) {}
  return KCAL_PER_MIN * met / 5;
}
function cardioKcalPerMin(kind) {
  /* 有酸素1分あたりの消費kcal。種目の MET（低めの目安）で換算。kind 省略時は 'other'（MET 5＝従来の統一値） */
  const met = (typeof window.cardioMetOf === 'function') ? window.cardioMetOf(kind) : 5;
  return metKcalPerMin(met);
}
function exerciseKcalOn(d) {
  /* その日の運動消費（目安・v376）：筋トレ推定（記録セット数×休憩込み3分×MET3.5換算）＋有酸素（既存の種目MET換算）。
     HIITは含めない。目標・実TDEEには使わない、見える化だけの数字 */
  let sets = 0;
  workouts.forEach(w => { if (w.dateStr === d) sets += (w.setList || []).length; });
  let cardio = 0;
  cardios.forEach(c => { if (c.dateStr === d) cardio += c.minutes * cardioKcalPerMin(cardioKindIdOf(c)); });
  return { strength: sets * 3 * metKcalPerMin(3.5), cardio: cardio };
}
function cardioKindLabelOf(c) { return (typeof window.cardioLabelOf === 'function') ? window.cardioLabelOf(c && c.kind) : 'その他'; }
function cardioKindIdOf(c) { return (typeof window.cardioKindOf === 'function') ? window.cardioKindOf(c) : 'other'; }
function cardioIn(test) {
  /* kcal は種目ごとに分数を合計してから丸める（旧記録は全部 'other' なので従来の計算と完全一致する） */
  let min = 0; const perKind = {};
  cardios.forEach(c => { if (test(c.dateStr)) { min += c.minutes; const k = cardioKindIdOf(c); perKind[k] = (perKind[k] || 0) + c.minutes; } });
  let kcal = 0;
  Object.keys(perKind).forEach(k => { kcal += Math.round(perKind[k] * cardioKcalPerMin(k)); });
  return { min: min, kcal: kcal };
}
function anCell(k, v, u, bd, gold) {
  return '<div class="dt-cell"><div class="hm-lb' + (gold ? ' an-gold' : '') + '">' + k + '</div><div class="an-vr"><span class="dt-v">' + v + '<span class="dt-u">' + u + '</span></span>' + bd + '</div></div>';
}
function anSection(note, cur, prev, cc, cp) {
  let h = '<div class="bg-gray-800 border border-gray-700 rounded-2xl an-sum"><div class="hm-sub dt-pad an-note">' + note + '</div>' +
    '<div class="dt-grid">' + anCell('全部位 トレ回数', cur.days, '日', bdg(cur.days, prev.days, '日'), true) +
    anCell('全部位 総負荷量', nf(cur.vol), 'kg', bdg(cur.vol, prev.vol, 'kg'), true) + '</div>' +
    '<div class="an-hd"><span class="hm-lb">部位別</span><span class="hm-lb an-r">回数</span><span class="hm-lb an-r">総負荷量</span></div>';
  viewDef().days.forEach(t => {
    const a = cur.by[t], b = prev.by[t];
    h += '<div class="an-part"><span class="an-t' + (t === 'SHOULDER' ? ' an-t-long' : '') + '">' + dayLabelBr(t) + '</span>' +
      '<div class="an-c"><span class="dt-v">' + a.days + '<span class="dt-u">日</span></span>' + bdg(a.days, b.days, '日') + '</div>' +
      '<div class="an-c"><span class="dt-v">' + nf(a.vol) + '<span class="dt-u">kg</span></span>' + bdg(a.vol, b.vol, 'kg') + '</div></div>';
  });
  h += '<div class="an-hd"><span class="hm-lb an-gold">有酸素</span></div>' +
    '<div class="dt-grid">' + anCell('合計時間', nf(cc.min), '分', bdg(cc.min, cp.min, '分')) +
    anCell('消費（約）', nf(cc.kcal), 'kcal', bdg(cc.kcal, cp.kcal, 'kcal')) + '</div></div>';
  return h;
}
/* 指定した月数（当月を含む）の月別：トレ実施日数・有酸素の合計分・総負荷量（全記録の1日あたり合計 weight × reps を月ごとに合算） */
function anSeries(months) {
  const n = new Date(), vol = volByDay(), out = [];
  for (let i = (months || 6) - 1; i >= 0; i--) {
    const dt = new Date(n.getFullYear(), n.getMonth() - i, 1), ym = dt.getFullYear() + '-' + pad(dt.getMonth() + 1);
    let dn = 0, min = 0, vl = 0;
    Object.keys(vol).forEach(d => { if (d.slice(0, 7) === ym) { dn++; vl += vol[d]; } });
    cardios.forEach(c => { if (c.dateStr.slice(0, 7) === ym) min += c.minutes; });
    out.push({ ym: ym, days: dn, min: min, vol: Math.round(vl) });
  }
  return out;
}
/* 直近4週（今週を含む）の週別：トレ実施日数・有酸素の合計分・総負荷量。週は月曜始まりで、今週の月曜から7日ずつさかのぼって古い順に作る（並べ替えは使わない）。
   推移は分割と関係ない全体の数字なので、trainIn は時代フィルタなし（all）で使い、cardioIn ともども全記録ぶんを出す。
   使う分割を見ている間は、今週の点の数字が週間まとめと一致する */
function anWeekSeries() {
  const r = anRanges(), vol = volByDay(), out = [];
  const p = r.ws.split('-').map(Number), mon = new Date(p[0], p[1] - 1, p[2]); /* 今週の月曜 */
  for (let i = 3; i >= 0; i--) {
    const st = new Date(mon.getFullYear(), mon.getMonth(), mon.getDate() - i * 7);
    const ws = dstr(st), we = dstr(new Date(st.getFullYear(), st.getMonth(), st.getDate() + 6));
    const test = d => d >= ws && d <= we;
    const t = trainIn(vol, test, null, true), c = cardioIn(test);
    out.push({ ws: ws, we: we, days: t.days, min: c.min, vol: t.vol });
  }
  return out;
}
/* モードごとのグラフ設定：凡例（単位入り）・縦軸の最小値（0固定）・最大値の下限（floor）と上限（cap） */
const AN_MODES = {
  days: { label: 'トレ回数', leg: 'トレーニング日数（日）', floor: 10, cap: 31, get: x => x.days },
  cardio: { label: '有酸素', leg: '有酸素 合計時間（分）', floor: 60, cap: Infinity, get: x => x.min },
  vol: { label: '総負荷量', leg: '総負荷量（kg）', floor: 1000, cap: Infinity, get: x => x.vol }
};
/* 週間推移の縦軸だけ週用に差し替える（ラベル・凡例・取り方は AN_MODES と共通）。days は1週間＝最大7日なので上限7で固定、cardio は小さい週でも変化が見えるよう下限30分、vol は月間と同じ */
const AN_WEEK_SCALE = {
  days: { floor: 7, cap: 7 },
  cardio: { floor: 30, cap: Infinity },
  vol: { floor: 1000, cap: Infinity }
};
/* 縦軸の最大値：データの最大（floor 以上）をキリのよい数（1・2・4・5・10 × 10のべき乗）に切り上げる */
function niceMax(x, floor, cap) {
  const t = Math.max(x, floor), p = Math.pow(10, Math.floor(Math.log10(t)));
  let r = 10 * p;
  for (const k of [1, 2, 4, 5, 10]) { if (k * p >= t) { r = k * p; break; } }
  return Math.min(r, cap);
}
function anGraphHtml() {
  if (anPeriod === 'week') return anWeekGraphHtml();
  const md = AN_MODES[anMode] || AN_MODES.days, s = anSeries(anMonths), v = s.map(md.get);
  if (v.filter(x => x > 0).length < 2) return '<div class="hm-sub">2か月以上の記録で推移グラフを表示</div>';
  let si = anSel ? s.findIndex(x => x.ym === anSel) : s.length - 1;
  if (si < 0) si = s.length - 1;
  return '<div class="hm-leg"><span class="lg-g">' + md.leg + '</span></div>' +
    line(v, 320, 138, s.map(x => x.ym), null, ym => parseInt(ym.slice(5), 10) + '月',
      { min: 0, max: niceMax(Math.max(...v), md.floor, md.cap), fmtV: nf }, { a: 'an', sel: si });
}
/* 週間推移グラフ（直近4週）。空状態の条件は月間と同じ（記録のある週が2週未満なら文言だけ）。選択した週が直近4週から外れていたら今週（最新週）として扱う */
function anWeekGraphHtml() {
  const md = AN_MODES[anMode] || AN_MODES.days, sc = AN_WEEK_SCALE[anMode] || AN_WEEK_SCALE.days;
  const s = anWeekSeries(), v = s.map(md.get);
  if (v.filter(x => x > 0).length < 2) return '<div class="hm-sub">2週以上の記録で推移グラフを表示</div>';
  let si = anWeekSel ? s.findIndex(x => x.ws === anWeekSel) : s.length - 1;
  if (si < 0) si = s.length - 1;
  return '<div class="hm-leg"><span class="lg-g">' + md.leg + '</span></div>' +
    line(v, 320, 138, s.map(x => x.ws), null, ws => fmtD(ws),
      { min: 0, max: niceMax(Math.max(...v), sc.floor, sc.cap), fmtV: nf }, { a: 'an', sel: si });
}
/* 推移グラフ下の固定欄：選択中の月（初期は最新月）の3指標 */
function anInfoHtml() {
  if (anPeriod === 'week') return anWeekInfoHtml();
  const s = anSeries(anMonths);
  if (s.length < 2) return '';
  const x = (anSel && s.find(e => e.ym === anSel)) || s[s.length - 1], p = x.ym.split('-').map(Number);
  /* 年月は1行目に独立させる（週間側と同じ flex-basis:100%。3指標は2行目に並ぶ） */
  return '<span class="gr-d" style="flex-basis:100%">' + p[0] + '年' + p[1] + '月</span><span>トレ <b>' + x.days + '日</b></span>' +
    '<span>総負荷 <b>' + nf(x.vol) + 'kg</b></span><span>有酸素 <b>' + nf(x.min) + '分</b></span>';
}
/* 週間推移の情報欄：選択中の週（初期は今週）の範囲＋3指標。範囲は開始・終了の両方に月日を書き、年をまたぐ週だけ開始側に年も付ける。選択した週が直近4週から外れていたら今週として扱う */
function anWeekInfoHtml() {
  const s = anWeekSeries();
  if (s.length < 2) return '';
  const x = (anWeekSel && s.find(e => e.ws === anWeekSel)) || s[s.length - 1];
  const a = x.ws.split('-').map(Number), b = x.we.split('-').map(Number);
  const rng = (a[0] !== b[0] ? a[0] + '年' : '') + a[1] + '月' + a[2] + '日〜' + b[1] + '月' + b[2] + '日の週';
  /* 週の範囲は1行目に独立させる（flex-basis:100% で .gr-info の折り返し先頭に1行を取り、3指標は2行目に並ぶ）。月間側の情報欄も同じ2行形式 */
  return '<span class="gr-d" style="flex-basis:100%">' + rng + '</span><span>トレ <b>' + x.days + '日</b></span>' +
    '<span>総負荷 <b>' + nf(x.vol) + 'kg</b></span><span>有酸素 <b>' + nf(x.min) + '分</b></span>';
}
/* グラフだけ描き直す（切替ボタン）。分析カード全体や画面のスクロールは触らない */
function paintAnGraph() {
  const g = document.getElementById('anGraph');
  if (g) g.innerHTML = anGraphHtml();
  const inf = document.getElementById('anInfo');
  if (inf) inf.innerHTML = anInfoHtml();
  document.querySelectorAll('#analysisBody [data-an="span"]').forEach(b => {
    const on = parseInt(b.dataset.m, 10) === anMonths;
    b.classList.toggle('on', on);
    b.setAttribute('aria-pressed', on ? 'true' : 'false');
  });
  const card = g && g.closest('.rounded-2xl'), tt = card && card.querySelector('.dt-sec');
  if (tt) tt.textContent = anPeriod === 'week' ? '週間推移（直近4週）' : '月間推移（直近' + anMonths + 'か月）';
  document.querySelectorAll('#analysisBody [data-an="mode"]').forEach(b => {
    const on = b.dataset.m === anMode;
    b.classList.toggle('on', on);
    b.setAttribute('aria-pressed', on ? 'true' : 'false');
  });
}
/* 今週（月曜始まり）・前週・今月・前月の範囲 */
function anRanges() {
  const n = new Date(), y = n.getFullYear(), m = n.getMonth(), dd = n.getDate();
  const mon = new Date(y, m, dd - (n.getDay() + 6) % 7); /* 今週の月曜 */
  const pl = new Date(y, m - 1, 1);
  return {
    ws: dstr(mon), we: dstr(new Date(mon.getFullYear(), mon.getMonth(), mon.getDate() + 6)),
    pws: dstr(new Date(mon.getFullYear(), mon.getMonth(), mon.getDate() - 7)), pwe: dstr(new Date(mon.getFullYear(), mon.getMonth(), mon.getDate() - 1)),
    ms: dstr(new Date(y, m, 1)), me: dstr(new Date(y, m + 1, 0)),
    ym: y + '-' + pad(m + 1), pym: pl.getFullYear() + '-' + pad(pl.getMonth() + 1)
  };
}
/* 分析のまとめ部分（週間／月間）。期間の日付は上のタブに出るのでカード内には出さない（並び順変更で anCardHtml から分割） */
function anSummaryHtml() {
  const r = anRanges(), vol = volByDay();
  if (anPeriod === 'month') {
    const mo = d => d.slice(0, 7) === r.ym, pmo = d => d.slice(0, 7) === r.pym;
    return anSection('差分は前月比（有酸素は先月比）', trainIn(vol, mo, viewDef().days), trainIn(vol, pmo, viewDef().days), cardioIn(mo), cardioIn(pmo));
  }
  const wk = d => d >= r.ws && d <= r.we, pwk = d => d >= r.pws && d <= r.pwe;
  return anSection('週は月曜始まり・差分は前週比', trainIn(vol, wk, viewDef().days), trainIn(vol, pwk, viewDef().days), cardioIn(wk), cardioIn(pwk));
}
/* 分析の下段（PPLセット数＋部位別ブロック）。推移グラフの下に置く */
function anLowerHtml() {
  return partSetsHtml() + '<div id="musBlock">' + muscleBlockHtml() + '</div>';
}
/* 部位ごとのセット数（目安との比較つき。週間は目安10〜20／物差し25、月間は目安40〜80／物差し100：月間もゲージ＋ラベルを付けて統一。行を 部位名／セット数＋ラベル／ゲージ の3段に組み替え、ラベルはまとめの差分チップ（.an-bd）と同物に。負荷量は週間・月間とも出さない）。OTHERは目安の対象外なので出さない */
function partSetsHtml() {
  const r = anRanges(), wkMode = anPeriod !== 'month';
  const test = wkMode ? (d => d >= r.ws && d <= r.we) : (d => d.slice(0, 7) === r.ym);
  const lo = wkMode ? 10 : 40, hi = wkMode ? 20 : 80, scale = wkMode ? 25 : 100;
  const aDays = viewDef().analysisDays; /* 集計する日の列は見ている分割の定義から引く（PPL では PUSH/PULL/LEGS） */
  const c = {};
  aDays.forEach(t => { c[t] = 0; });
  workouts.forEach(w => { if (!test(w.dateStr) || !inViewEra(w.dateStr)) return; const p = pplOf(w.dateStr); if (Object.prototype.hasOwnProperty.call(c, p)) c[p] += (w.setList || []).length; }); /* 見る分割の時代の中だけ数える（trainIn と同じ） */
  let h = '<div class="bg-gray-800 border border-gray-700 rounded-2xl" style="margin-top:8px"><div class="dt-sec">' + (wkMode ? '今週のセット数' : '今月のセット数') + '</div><div class="hm-sub" style="padding:0 16px 6px">目安 ' + lo + '〜' + hi + 'セット（帯の範囲）</div><div class="dt-n' + (aDays.length > 3 ? ' dt-n-wrap' : '') + '">';
  aDays.forEach(t => {
    const n = c[t];
    /* ラベルはチップ化：少なめ=down（赤字赤枠）／目安内=up（金枠金字）／多め=same（薄灰の枠と字） */
    const st = n < lo ? '<span class="an-bd down">少なめ</span>' : (n <= hi ? '<span class="an-bd up">目安内</span>' : '<span class="an-bd same">多め</span>');
    h += '<div style="margin-bottom:8px"><div><span class="hm-lb">' + dayLabelBr(t) + '</span></div>' +
      '<div style="display:flex;align-items:center;margin-top:2px"><span style="white-space:nowrap"><span class="dt-v">' + n + '</span><span class="dt-u">セット</span></span><span style="margin-left:8px">' + st + '</span></div>';
    const pct = Math.min(n, scale) / scale * 100;
    h += '<div style="position:relative;height:6px;border-radius:3px;background:var(--line);margin-top:4px">' +
      '<div style="position:absolute;left:40%;width:40%;top:0;bottom:0;border-radius:3px;background:var(--band)"></div>' +
      '<div style="position:absolute;left:0;top:0;bottom:0;width:' + pct + '%;border-radius:3px;background:linear-gradient(90deg,var(--gold-lo),var(--gold-hi) 55%,var(--gold-hi-h))"></div></div>';
    h += '</div>';
  });
  return h + '</div></div>';
}
/* 部位別の有効セット数の集計：期間の判定関数 test を渡し、部位ごとの合計・未分類のセット数と種目名を返す */
function muscleAgg(test) {
  const tot = {};
  MUSCLES.forEach(m => { tot[m.id] = 0; });
  let un = 0;
  const names = [];
  workouts.forEach(w => {
    if (!test(w.dateStr)) return;
    const n = (w.setList || []).length, nm = w.name.trim(), mp = muscleData[nm];
    if (!mp) { un += n; if (!names.includes(nm)) names.push(nm); return; }
    Object.keys(mp).forEach(id => { if (Object.prototype.hasOwnProperty.call(tot, id)) tot[id] += n * mp[id]; });
  });
  return { tot: tot, un: un, names: names };
}
function muscleAggPeriod(period) {
  const r = anRanges();
  return muscleAgg(period === 'month' ? (d => d.slice(0, 7) === r.ym) : (d => d >= r.ws && d <= r.we));
}
/* 部位別の負荷量の集計：期間の判定関数 test を渡し、部位ごとの Σ（セット負荷 × reps × 係数）を返す。
   セット負荷は記録した重量のみ（自重セットの体重代用は廃止。重量0のセットは負荷量0だが、記録として残り、セット数には muscleAgg 側で従来どおり数える）。
   対応の無い種目はどの部位にも入れない（未分類の知らせは muscleAgg 側が担う）。内部値は丸めず、表示時に nf() で丸める */
function muscleVolAgg(test) {
  const tot = {};
  MUSCLES.forEach(m => { tot[m.id] = 0; });
  workouts.forEach(w => {
    if (!test(w.dateStr)) return;
    const mp = muscleData[w.name.trim()];
    if (!mp) return;
    (w.setList || []).forEach(s => {
      const v = (s.weight || 0) * (s.reps || 0);
      if (!v) return;
      Object.keys(mp).forEach(id => { if (Object.prototype.hasOwnProperty.call(tot, id)) tot[id] += v * mp[id]; });
    });
  });
  return { tot: tot };
}
function muscleVolAggPeriod(period) {
  const r = anRanges();
  return muscleVolAgg(period === 'month' ? (d => d.slice(0, 7) === r.ym) : (d => d >= r.ws && d <= r.we));
}
/* 前の期間（先週／先月）の部位別負荷量（部位別ブロックの前期間比に使う。計算は当期間と全く同じ muscleVolAgg） */
function muscleVolAggPrev(period) {
  const r = anRanges();
  return muscleVolAgg(period === 'month' ? (d => d.slice(0, 7) === r.pym) : (d => d >= r.pws && d <= r.pwe));
}
let musUnList = []; /* 未分類一覧→詳細ページ用：直近に描いた未設定の種目名（承認・直す・設定の対象） */
/* 部位対応が未設定の種目（期間関係なし）：記録がある種目＋メニュー表示中スロットの on（off は除く）。
   並びは最近記録した順、記録なし（メニューのみ）は後ろ。同名は1件にまとめる */
function muscleUnsetNames() {
  const last = {};
  workouts.forEach(w => {
    const nm = w.name.trim();
    if (!nm) return;
    if (!last[nm] || w.dateStr > last[nm]) last[nm] = w.dateStr;
  });
  ensureMenu();
  MENU_KEYS.forEach(k => { activeSlot(k).on.forEach(n => { const nm = n.trim(); if (nm && !(nm in last)) last[nm] = ''; }); });
  return Object.keys(last)
    .filter(nm => { const mp = muscleData[nm]; return !mp || !Object.keys(mp).length; })
    .sort((a, b) => (last[b] || '') < (last[a] || '') ? -1 : (last[b] || '') > (last[a] || '') ? 1 : 0);
}
/* 候補の文字（係数の大きい順に全部出す。詳細の設定済み表示と同じ「部位名＋数字」の形） */
function muscleCandText(mp) {
  return Object.keys(mp).map(id => [id, mp[id]]).sort((a, b) => b[1] - a[1])
    .map(e => muscleName(e[0]) + e[1].toFixed(1)).join('・');
}
function fmtMuscleSets(v) { const r = Math.round(v * 10) / 10; return Number.isInteger(r) ? String(r) : String(r); }
/* 刺激量×種目成長（v398）：部位の成長%（4週前比）。
   その部位が主動筋（係数1.0）の種目だけを対象に、種目ごとに最新記録（直近14日以内）と
   その28日以上前で一番新しい記録の推定1RM（自重種目はスコア系列。軸の定義は aiMoves と同じ）を比べ、
   対象種目の中央値を返す。材料が足りなければ null（表示側は週平均だけ出す） */
function muscleGrowthPct(mid) {
  const today = dstr(new Date());
  const pcts = [];
  Object.keys(muscleData).forEach(name => {
    const mp = muscleData[name];
    if (!mp || mp[mid] !== 1) return;
    const s = seriesAll(name);
    if (!s.length) return;
    const useRm = s.some(x => x.rm > 0);
    const vs = useRm ? s.filter(x => x.rm > 0) : s;
    if (!vs.length) return;
    const last = vs[vs.length - 1];
    if (last.d < shiftDate(today, -14)) return; /* 最新が古い種目は今の成長として出さない */
    const limit = shiftDate(last.d, -28);
    let base = null;
    for (let i = vs.length - 2; i >= 0; i--) { if (vs[i].d <= limit) { base = vs[i]; break; } }
    if (!base) return;
    const lv = useRm ? last.rm : last.v, bv = useRm ? base.rm : base.v;
    if (!(lv > 0 && bv > 0)) return;
    pcts.push((lv - bv) / bv * 100);
  });
  if (!pcts.length) return null;
  pcts.sort((a, b) => a - b);
  const c = pcts.length >> 1;
  return pcts.length % 2 ? pcts[c] : (pcts[c - 1] + pcts[c]) / 2;
}
/* 月間の部位行の週平均行（週平均＋4週前比＋傾向チップ、今月行の上）。agg28 は直近28日の muscleAgg 結果 */
function muscleStimulusHtml(mid, agg28) {
  const avg = agg28.tot[mid] / 4;
  let h = '<div class="mv-row" style="display:flex;align-items:center;flex-wrap:nowrap;margin-top:-3px">' + /* v400：部位名行（詳細ボタンの高さ）の空き分を詰め、塊の中の見た目を9pxにそろえる */
    '<span style="white-space:nowrap"><span class="dt-u" style="margin-left:0">週平均</span> <span class="dt-v">' + fmtMuscleSets(avg) + '</span><span class="dt-u">セット</span></span>';
  const gp = muscleGrowthPct(mid);
  if (gp !== null) {
    const r = Math.round(gp * 10) / 10;
    const gs = r === 0 ? '±0%' : (r > 0 ? '+' + r.toFixed(1) + '%' : '−' + Math.abs(r).toFixed(1) + '%');
    /* チップ判定は丸める前の値：+1%以上＝上昇傾向（金）／−1%以下＝下降傾向（赤）／間＝停滞（白） */
    const gc = gp >= 1 ? 'up' : (gp <= -1 ? 'down' : 'same');
    const gt = gp >= 1 ? '上昇傾向' : (gp <= -1 ? '下降傾向' : '停滞');
    h += '<span style="margin-left:10px;white-space:nowrap"><span class="dt-u" style="margin-left:0">4週前比</span> <span class="dt-v">' + gs + '</span></span>' +
      '<span style="margin-left:8px"><span class="an-bd ' + gc + '">' + gt + '</span></span>';
  }
  return h + '</div>';
}
/* 部位別ブロックのグループ分けは、見ている分割の定義（musGroups）から引く（PPL の表は従来の MUS_GROUPS と完全一致）。
   並びは定義側で持つ：三角筋後部はPULLの先頭、三頭はPUSHの最後。MUSCLES 本体の順序は他の画面で使うので変えない。
   定義で部位リストが null の見出し（UL の OTHER）は「残りの部位全部」をこの関数で展開する */
/* 部位別ブロックの部位行（1行目＝部位名だけ、月間だけ2行目＝週平均＋4週前比＋傾向チップ（v398、v399で今月行の上へ）、次の行＝今週／今月＋セット数・ラベル（チップ）・負荷量・比率（チップ）、最後＝ゲージ。2行目の数字は17px（theme.css の .mus-grid .mv-row .dt-v）。月間もゲージ＋ラベルを付け、週間と見た目を統一。.mus-grid の中身だけ。未分類行は含まない） */
function muscleRowsHtml(agg, volAgg, prevVolAgg) {
  const wkMode = anPeriod !== 'month';
  /* 目安と物差し：週間は 10〜20／25満タン、月間は 40〜80／100満タン（目安帯はどちらも 40%〜80% の位置） */
  const lo = wkMode ? 10 : 40, hi = wkMode ? 20 : 80, scale = wkMode ? 25 : 100;
  /* 月間の週平均行用：直近28日（今日含む）の有効セット数。週間では計算しない */
  const agg28 = wkMode ? null : muscleAgg(d => d >= shiftDate(dstr(new Date()), -27) && d <= dstr(new Date()));
  let h = '';
  viewDef().musGroups.forEach(g => {
    /* 部位リストが null の見出し（OTHER）は「他の見出しに入らない残りの部位全部」（MUSCLES の順）。固定リストにすると、定義から漏れた部位がブロックから消えてしまうため */
    let mids = g[1];
    if (!mids) {
      const used = new Set();
      viewDef().musGroups.forEach(x => { if (x[1]) x[1].forEach(id => used.add(id)); });
      mids = MUSCLES.map(m => m.id).filter(id => !used.has(id));
    }
    if (!mids.length) return; /* 展開後に部位が0件の見出しはブロックごと出さない（FB の OTHER は FULL が全部位を含むため残りが無い） */
    const grpBtn = wkMode ? '' : '<button type="button" class="hm-dt mus-dt" data-an="musgraph" data-kind="grp" data-mid="' + g[0] + '" aria-expanded="false" aria-label="' + dayLabel(g[0]) + 'の詳細">詳細<span class="hm-chev"></span></button>';
    h += '<div class="mus-grp" data-musgrp="' + g[0] + '"><div class="mus-grp-hd"' + (wkMode ? '' : ' data-an="musgraph" data-kind="grp" data-mid="' + g[0] + '"') + '><span class="an-t">' + dayLabel(g[0]) + '</span>' + grpBtn + '</div>' + (wkMode ? '' : '<div class="mus-g" hidden></div>') + '</div>'; /* v411：見出し行全体タップ（詳細ボタンは内側なので二重発火しない） */
    mids.forEach(mid => { const m = MUSCLES.find(x => x.id === mid); if (!m) return;
    const v = agg.tot[m.id];
    const vol = volAgg.tot[m.id], pv = prevVolAgg.tot[m.id];
    /* ラベルはまとめの差分チップ（.an-bd）と同物のチップ：少なめ=down／目安内=up／多め=same。条件は現行どおり */
    const st = v < lo ? '<span class="an-bd down">少なめ</span>' : (v <= hi ? '<span class="an-bd up">目安内</span>' : '<span class="an-bd same">多め</span>');
    /* 比率もチップ化：直前に「先週比／先月比」の小さい薄字を置き、チップの中身は符号付き%。前の期間の負荷量が0なら出さない。今が0で前があれば −100%（0%はアプリの差分作法に合わせて ±0%） */
    let ratio = '';
    if (pv > 0) {
      const pct = Math.round((vol - pv) / pv * 100);
      const rs = pct === 0 ? '±0%' : (pct > 0 ? '+' + pct + '%' : '−' + Math.abs(pct) + '%');
      const rc = pct === 0 ? 'same' : (pct > 0 ? 'up' : 'down');
      ratio = '<span style="margin-left:10px;white-space:nowrap"><span class="dt-u" style="margin-left:0">' + (wkMode ? '先週比' : '先月比') + '</span> <span class="an-bd ' + rc + '">' + rs + '</span></span>';
    }
    const dtBtn = wkMode ? '' : '<button type="button" class="hm-dt mus-dt" data-an="musgraph" data-kind="mus" data-mid="' + m.id + '" aria-expanded="false" aria-label="' + m.name + 'の詳細">詳細<span class="hm-chev"></span></button>';
    h += '<div data-musrow="' + m.id + '"><div class="mus-hdwrap"' + (wkMode ? '' : ' data-an="musgraph" data-kind="mus" data-mid="' + m.id + '"') + '><div style="display:flex;justify-content:space-between;align-items:center"><span class="hm-lb mus-name" style="white-space:nowrap">' + m.name + '</span>' + dtBtn + '</div>' /* v400：塊と塊の間を広げ、部位名は藤紫（theme.css .mus-name）。v411：見出し塊を包んで全体タップ＋開いた時の膜の範囲にする（グラフは包みの外） */;
    if (!wkMode) h += muscleStimulusHtml(m.id, agg28);
    h += '<div class="mv-row" style="display:flex;align-items:center;flex-wrap:nowrap;margin-top:' + (wkMode ? 2 : 0) + 'px">' + /* v400：月間は週平均行との見た目を9pxに（週間は現行2pxで9px前後） */
      '<span class="dt-u" style="margin-left:0;margin-right:6px;white-space:nowrap">' + (wkMode ? '今週' : '今月') + '</span>' +
      '<span style="white-space:nowrap"><span class="dt-v">' + fmtMuscleSets(v) + '</span><span class="dt-u">セット</span></span>' +
      '<span style="margin-left:8px">' + st + '</span>' +
      '<span style="margin-left:10px;white-space:nowrap"><span class="dt-v">' + nf(vol) + '</span><span class="dt-u">kg</span></span>' + ratio + '</div>';
    const pct = Math.min(v, scale) / scale * 100;
    h += '<div style="position:relative;height:6px;border-radius:3px;background:var(--line);margin-top:4px">' +
      '<div style="position:absolute;left:40%;width:40%;top:0;bottom:0;border-radius:3px;background:var(--band)"></div>' +
      '<div style="position:absolute;left:0;top:0;bottom:0;width:' + pct + '%;border-radius:3px;background:linear-gradient(90deg,var(--gold-lo),var(--gold-hi) 55%,var(--gold-hi-h))"></div></div>';
    h += '</div>'; /* v411：見出し塊（.mus-hdwrap）の終わり。グラフは包みの外で、タップしても閉じない */
    if (!wkMode) h += '<div class="mus-g" hidden></div>';
    h += '</div>';
    });
  });
  return h;
}
let musOpen = null; /* 部位別アコーディオンで開いているキー（grp:PUSH／mus:chest。同時に1つだけ。ブロックを描き直すたび閉じる） */
/* 部位ごとの今月（月間集計と同じ anRanges().ym）の実施日ごとの総負荷量（古い順）。実施日はその部位のセット数が0より大きい日で、
   自重で負荷0の日も含める。負荷量は muscleVolAgg と同じ配分係数で按分する。sets は自重のみ判定に使う */
function muscleSessionVolSeries(mid) {
  const ym = anRanges().ym, per = {};
  workouts.forEach(w => {
    if (w.dateStr.slice(0, 7) !== ym) return;
    const mp = muscleData[w.name.trim()], coef = mp && mp[mid];
    if (!coef) return;
    const sets = w.setList || [];
    if (!sets.length) return;
    const e = per[w.dateStr] || (per[w.dateStr] = { d: w.dateStr, vol: 0, sets: 0 });
    e.sets += sets.length * coef;
    sets.forEach(s => { e.vol += (s.weight || 0) * (s.reps || 0) * coef; });
  });
  return Object.keys(per).sort().map(d => ({ d: d, vol: Math.round(per[d].vol), sets: per[d].sets }));
}
/* 分割グループ（PUSH等）の今月の実施日ごとの総負荷量（古い順）。その日タイプの記録日の全種目の Σ weight × reps */
function partSessionVolSeries(t) {
  const ym = anRanges().ym, per = {};
  workouts.forEach(w => {
    if (w.dateStr.slice(0, 7) !== ym) return;
    if (pplOf(w.dateStr) !== t) return;
    per[w.dateStr] = (per[w.dateStr] || 0) + (w.setList || []).reduce((a, s) => a + (s.weight || 0) * (s.reps || 0), 0);
  });
  return Object.keys(per).sort().map(d => ({ d: d, vol: Math.round(per[d]) }));
}
/* 月間まとめ詳細グラフの共通描画（16部位・グループとも同じ部品）。その月の1日〜末日を横軸にし、点は実施日だけを日付どおりの位置に打つ（休んだ日は0に落とさない）。
   横軸の日付は1日・10日・20日・末日の4つだけ、点の数字は最大と最新だけ（月末に点が増えてもぐちゃぐちゃにならないため）。
   点の近くをタップすると一番近い点が選ばれ、下の情報行に日付と総負荷が出る（初期は最新）。共有の line() は詳細ページ等と共用なので触らない */
function monthGraphHtml(label, s, ym) {
  const y = parseInt(ym.slice(0, 4), 10), mo = parseInt(ym.slice(5, 7), 10);
  const lastDay = new Date(y, mo, 0).getDate();
  const w = 320, h = 132, px = 38, pr = 16, pt = 20, pb = 26, bot = h - pb;
  const v = s.map(x => x.vol), mx = niceMax(Math.max(...v), 1000, Infinity);
  const X = d => px + (parseInt(d.slice(8, 10), 10) - 1) / (lastDay - 1) * (w - px - pr);
  const Y = val => bot - val / mx * (bot - pt);
  const f = x => x.toFixed(1);
  const cs = getComputedStyle(document.documentElement);
  const AG = (cs.getPropertyValue('--gold') || '').trim() || '#c9a96a';
  const AH = (cs.getPropertyValue('--gold-hi') || '').trim() || '#dcc28a';
  const P = s.map(x => [X(x.d), Y(x.vol)]), li = P.length - 1, L = P[li];
  let mi = li; /* 最大の点（同値なら一番新しい点。最大＝最新なら数字は1つになる） */
  v.forEach((val, i) => { if (val >= v[mi]) mi = i; });
  let grid = '';
  [0, mx / 2, mx].forEach(t => {
    const gy = Y(t);
    grid += '<line x1="' + px + '" y1="' + f(gy) + '" x2="' + (w - pr) + '" y2="' + f(gy) + '" stroke="#2a2a2c"/>' +
      '<text x="' + (px - 6) + '" y="' + f(gy + 3.5) + '" text-anchor="end" font-size="10.5" fill="#ddd6c4" font-family="Barlow Condensed,sans-serif">' + nf(t) + '</text>';
  });
  let svg = '<div class="hm-leg"><span class="lg-g">' + label + ' 総負荷量（' + mo + '月）</span></div>' +
    '<svg width="100%" viewBox="0 0 ' + w + ' ' + h + '">' + grid;
  if (P.length > 1) {
    const d = curvePath(P), id = 'g' + (++gid);
    svg += '<defs><linearGradient id="' + id + '" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="' + AG + '" stop-opacity=".3"/><stop offset="1" stop-color="' + AG + '" stop-opacity="0"/></linearGradient></defs>' +
      '<path d="' + d + ' L' + f(L[0]) + ',' + bot + ' L' + f(P[0][0]) + ',' + bot + ' Z" fill="url(#' + id + ')"/>' +
      '<path class="ln" pathLength="1" d="' + d + '" fill="none" stroke="' + AG + '" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>';
  }
  P.forEach((q, i) => { if (i < li) svg += '<circle cx="' + f(q[0]) + '" cy="' + f(q[1]) + '" r="2.5" fill="' + AG + '"/>'; });
  svg += '<circle cx="' + f(L[0]) + '" cy="' + f(L[1]) + '" r="9" fill="' + AG + '" opacity=".18"/>' +
    '<circle cx="' + f(L[0]) + '" cy="' + f(L[1]) + '" r="3.5" fill="' + AH + '"/>' +
    '<circle class="mus-g-sel" cx="' + f(L[0]) + '" cy="' + f(L[1]) + '" r="7" fill="none" stroke="' + AH + '" stroke-width="1.6"/>' +
    '<line x1="' + px + '" y1="' + (bot + 6) + '" x2="' + (w - pr) + '" y2="' + (bot + 6) + '" stroke="#2a2a2c"/>';
  [1, 10, 20, lastDay].forEach(day => {
    const ax = px + (day - 1) / (lastDay - 1) * (w - px - pr);
    svg += '<text x="' + f(ax) + '" y="' + (h - 4) + '" text-anchor="middle" font-size="11" fill="#ddd6c4" font-family="Barlow Condensed,sans-serif">' + day + '日</text>';
  });
  /* 数字は最大と最新だけ。近いときは最新を点の下へ逃がし、それも収まらなければ最大をさらに上へ */
  const labX = q => Math.min(Math.max(q[0], 28), w - 28);
  let mLy = Math.max(11, Math.min(bot - 2, P[mi][1] - 9));
  let lLy = Math.max(11, Math.min(bot - 2, L[1] - 9));
  if (mi !== li && Math.abs(labX(P[mi]) - labX(L)) < 46 && Math.abs(mLy - lLy) < 14) {
    lLy = L[1] + 17;
    if (lLy > bot - 2) { lLy = Math.max(11, Math.min(bot - 2, L[1] - 9)); mLy = Math.max(11, mLy - 14); }
  }
  svg += '<text x="' + f(labX(P[mi])) + '" y="' + f(mLy) + '" text-anchor="middle" font-size="11" fill="' + (mi === li ? '#ece8dd' : '#ddd6c4') + '" font-family="Barlow Condensed,sans-serif">' + nf(v[mi]) + 'kg</text>';
  if (mi !== li) svg += '<text x="' + f(labX(L)) + '" y="' + f(lLy) + '" text-anchor="middle" font-size="11" fill="#ece8dd" font-family="Barlow Condensed,sans-serif">' + nf(v[li]) + 'kg</text>';
  const pts = s.map((x, i) => f(P[i][0]) + ',' + f(P[i][1]) + ',' + x.d + ',' + x.vol).join(';');
  svg += '<rect data-an="muspt" data-pts="' + pts + '" x="' + px + '" y="0" width="' + (w - px - pr) + '" height="' + h + '" fill="#fff" opacity="0"/></svg>';
  return svg + '<div class="mus-g-info" style="font-size:14px;color:var(--text);margin-top:2px">' + fmtD(s[li].d) + '　総負荷 ' + nf(v[li]) + '</div>';
}
function grpGraphHtml(t) {
  const s = partSessionVolSeries(t);
  if (!s.length) return '<div class="hm-sub">' + dayLabel(t) + ' は今月まだ記録がありません。</div>';
  return monthGraphHtml(dayLabel(t), s, anRanges().ym);
}
function musGraphHtml(mid) {
  const s = muscleSessionVolSeries(mid), v = s.map(x => x.vol);
  if (s.length && v.every(x => x === 0) && s.some(x => x.sets > 0)) return '<div class="hm-sub">自重のみのため負荷量は0です</div>';
  if (!s.length) return '<div class="hm-sub">今月はまだ記録がありません</div>';
  return monthGraphHtml(muscleName(mid), s, anRanges().ym);
}
/* 部位別アコーディオンの開閉（その部位だけ差し替える。ブロック全体を描き直すとシェブロンの回転が再生されないため） */
function toggleMusGraph(b) {
  const wrap = b.closest('[data-musrow],[data-musgrp]'), root = document.getElementById('musBlock');
  if (!wrap || !root) return;
  const box = wrap.querySelector('.mus-g');
  if (!box) return;
  const key = (b.dataset.kind === 'grp' ? 'grp:' : 'mus:') + b.dataset.mid;
  const wasOpen = musOpen === key;
  root.querySelectorAll('[data-musrow],[data-musgrp]').forEach(w2 => {
    const bx = w2.querySelector('.mus-g');
    if (bx) { bx.hidden = true; bx.innerHTML = ''; }
    w2.classList.remove('mus-open');
    const bt = w2.querySelector('button[data-an="musgraph"]');
    if (bt) bt.setAttribute('aria-expanded', 'false');
  });
  musOpen = null;
  if (wasOpen) return;
  box.innerHTML = b.dataset.kind === 'grp' ? grpGraphHtml(b.dataset.mid) : musGraphHtml(b.dataset.mid);
  box.hidden = false;
  wrap.classList.add('mus-open');
  const btn = wrap.querySelector('button[data-an="musgraph"]'); /* v411：全体タップでも aria-expanded は詳細ボタンに付ける */
  if (btn) btn.setAttribute('aria-expanded', 'true');
  musOpen = key;
}
/* 未分類の中身（v395）：未設定の種目を期間関係なく全部出し、候補をその場で承認できる。
   見出しの右は今週／今月の未分類セット数（期間の集計は従来どおり agg.un）。行は musUnList と対応させる */
function muscleUnInnerHtml(agg, wkMode) {
  const rows = musUnList.map((n, i) => {
    const sug = muscleSuggest(n);
    const cand = sug
      ? '<div class="mus-un-cand">候補：' + muscleCandText(sug) + '</div>' +
        '<div class="mus-un-btns"><button type="button" class="mus-approve-btn" data-an="musapprove" data-i="' + i + '" aria-label="' + escapeHtml(n) + 'の効く部位候補を承認">承認</button>' +
        '<button type="button" class="mus-fix-btn" data-an="musopen" data-i="' + i + '" aria-label="' + escapeHtml(n) + 'の効く部位を直す">直す</button></div>'
      : '<div class="mus-un-none">候補なし</div>' +
        '<div class="mus-un-btns"><button type="button" class="mus-fix-btn" data-an="musopen" data-i="' + i + '" aria-label="' + escapeHtml(n) + 'の効く部位を設定">設定</button></div>';
    return '<div class="mus-un-row"><div class="mus-un-name">' + escapeHtml(n) + '</div>' + cand + '</div>';
  }).join('');
  return '<div class="mus-un-head"><span class="hm-lb">未分類 ' + musUnList.length + '種目</span>' +
    '<span class="mus-un-period">' + (wkMode ? '今週' : '今月') + ' <span class="dt-v">' + agg.un + '</span><span class="dt-u">セット</span></span></div>' +
    '<div class="hm-guide">候補は目安です。承認すると部位別の集計に入ります。</div>' + rows; /* 初回案内（v407）：一覧は短い1行 */
}
/* 部位別ブロック（切り替え式をやめ、セット数のゲージ＋負荷量と前期間比の数字を1ブロックに統合。バーだらけで見にくいという指摘への対応）。未設定の種目は末尾に「未分類」で出す */
function muscleBlockHtml() {
  musOpen = null; /* 描き直すたびアコーディオンは閉じた状態に戻る（別ページへ行く・期間切替もここを通る） */
  const wkMode = anPeriod !== 'month';
  const agg = muscleAggPeriod(anPeriod);
  musUnList = muscleUnsetNames();
  const volAgg = muscleVolAggPeriod(anPeriod);
  const prevVolAgg = muscleVolAggPrev(anPeriod);
  let h = '<div class="bg-gray-800 border border-gray-700 rounded-2xl" style="margin-top:8px"><div class="dt-sec">' + (wkMode ? '今週の部位別セット数/負荷量' : '今月の部位別セット数/負荷量') + '</div><div class="hm-sub" style="padding:0 16px 6px">目安 ' + (wkMode ? '10〜20' : '40〜80') + 'セット（帯の範囲）</div><div class="mus-grid" style="padding:0 10px 8px">';
  h += muscleRowsHtml(agg, volAgg, prevVolAgg);
  if (musUnList.length) {
    h += '<div style="grid-column:1/-1;margin-top:2px">' + muscleUnInnerHtml(agg, wkMode) + '</div>';
  }
  h += '</div></div>';
  return h;
}
/* 週間分析／月間分析の下線タブ（上サブタブと同じ .hm-ord）。分析の横に対象の日だけを同じ文字サイズで並べる */
function anTabsHtml() {
  const r = anRanges();
  return '<div class="hm-pad"><div class="hm-ord an-tabs" id="anPeriodTabs" role="tablist">' +
    [['week', '週間まとめ', fmtD(r.ws) + '〜' + fmtD(r.we)], ['month', '月間まとめ', fmtD(r.ms) + '〜' + fmtD(r.me)]].map(x =>
      '<button type="button" role="tab" data-an="period" data-p="' + x[0] + '" class="' + (x[0] === anPeriod ? 'cur' : '') +
      '" aria-selected="' + (x[0] === anPeriod ? 'true' : 'false') + '">' + x[1] + ' ' + x[2] + '</button>').join('') + '</div></div>';
}
/* 推移カードの中身（タイトル＋モードボタン＋期間ボタン＋グラフ＋情報欄）。週間は「週間推移（直近4週）」で期間ボタンなし、月間は現行どおり。グラフ本体の大きさは週・月とも同じなので、切り替えで変わる高さは期間ボタンの1行分だけ */
function anTrendHtml() {
  const wk = anPeriod === 'week';
  let h = '<div class="dt-sec">' + (wk ? '週間推移（直近4週）' : '月間推移（直近' + anMonths + 'か月）') + '</div><div class="dt-n an-modes">' +
    Object.keys(AN_MODES).map(k => '<button type="button" class="gr-btn' + (k === anMode ? ' on' : '') + '" data-an="mode" data-m="' + k +
      '" aria-pressed="' + (k === anMode ? 'true' : 'false') + '">' + AN_MODES[k].label + '</button>').join('') + '</div>';
  if (!wk) h += '<div class="dt-n an-pers">' + [3, 6, 12].map(m => '<button type="button" class="gr-btn' + (m === anMonths ? ' on' : '') + '" data-an="span" data-m="' + m + '" aria-pressed="' + (m === anMonths ? 'true' : 'false') + '">' + m + 'か月</button>').join('') + '</div>';
  return h + '<div class="dt-graph" id="anGraph">' + anGraphHtml() + '</div><div class="gr-info" id="anInfo">' + anInfoHtml() + '</div>';
}
/* 分析の期間依存部分（まとめ＋推移＋下段）だけ描き直す（週間／月間の切替）。その場で中身を差し替えるだけで、スクロール位置は触らない */
function paintAnCard() {
  const s = document.getElementById('anSummary');
  if (s) s.innerHTML = anSummaryHtml();
  const t = document.getElementById('anTrend');
  if (t) t.innerHTML = anTrendHtml();
  const l = document.getElementById('anLower');
  if (l) l.innerHTML = anLowerHtml();
  document.querySelectorAll('#analysisBody [data-an="period"]').forEach(b => {
    const on = b.dataset.p === anPeriod;
    b.classList.toggle('cur', on);
    b.setAttribute('aria-selected', on ? 'true' : 'false');
  });
}
function renderAnalysis() {
  const el = document.getElementById('analysisBody');
  if (!el) return;
  const trend = '<div id="anTrend" class="bg-gray-800 border border-gray-700 rounded-2xl" style="margin-top:8px">' + anTrendHtml() + '</div>';
  /* 並び：期間タブ → まとめ → 推移 → PPL＋部位別（部位別負荷量の推移カードは廃止）。推移は期間タブに連動する（週間まとめ＝週間推移（直近4週）／月間まとめ＝月間推移）（「分析させる」は廃止し、入口はトップの下タブ「分析」へ） */
  el.innerHTML = viewNoteHtml() + anTabsHtml() + '<div id="anSummary">' + anSummaryHtml() + '</div>' + trend + '<div id="anLower">' + anLowerHtml() + '</div>';
}
document.addEventListener('click', e => {
  const b = e.target.closest('[data-an]');
  if (!b || !b.closest('#analysisBody')) return;
  if (b.dataset.an === 'mode') {
    const md = b.dataset.m;
    if (!AN_MODES[md] || md === anMode) return;
    anMode = md;
    paintAnGraph();
  } else if (b.dataset.an === 'span') {
    const m = parseInt(b.dataset.m, 10);
    if (![3, 6, 12].includes(m) || m === anMonths) return;
    anMonths = m; anSel = null;
    paintAnGraph();
  } else if (b.dataset.an === 'pt') {
    if (anPeriod === 'week') {
      const s = anWeekSeries(), x = s[parseInt(b.dataset.gi, 10)];
      if (x && x.ws !== anWeekSel) { anWeekSel = x.ws; paintAnGraph(); }
    } else {
      const s = anSeries(anMonths), x = s[parseInt(b.dataset.gi, 10)];
      if (x && x.ym !== anSel) { anSel = x.ym; paintAnGraph(); }
    }
  } else if (b.dataset.an === 'ach') {
    openAchievements();
  } else if (b.dataset.an === 'ai') {
    openAiAnalysis();
  } else if (b.dataset.an === 'period') {
    const p = b.dataset.p;
    if ((p !== 'week' && p !== 'month') || p === anPeriod) return;
    anPeriod = p;
    paintAnCard();
  } else if (b.dataset.an === 'muspt') {
    /* 月間詳細グラフの点タップ：押した横位置に一番近い点を選び、輪と情報行を差し替える（グラフ全体は描き直さない） */
    const box = b.closest('.mus-g'), svg = b.ownerSVGElement;
    if (!box || !svg) return;
    const r = svg.getBoundingClientRect(), vx = (e.clientX - r.left) / r.width * 320;
    let best = null;
    (b.dataset.pts || '').split(';').forEach(p => {
      const a = p.split(',');
      if (a.length === 4 && (!best || Math.abs(parseFloat(a[0]) - vx) < Math.abs(best[0] - vx))) best = [parseFloat(a[0]), parseFloat(a[1]), a[2], parseInt(a[3], 10)];
    });
    if (!best) return;
    const ring = box.querySelector('.mus-g-sel'), info = box.querySelector('.mus-g-info');
    if (ring) { ring.setAttribute('cx', best[0]); ring.setAttribute('cy', best[1]); }
    if (info) info.textContent = fmtD(best[2]) + '　総負荷 ' + nf(best[3]);
  } else if (b.dataset.an === 'musgraph') {
    toggleMusGraph(b);
  } else if (b.dataset.an === 'musapprove') {
    const n = musUnList[parseInt(b.dataset.i, 10)];
    if (n) approveMuscle(n); /* 候補をそのまま保存し、未分類から消して集計へ即反映（元に戻す付き） */
  } else if (b.dataset.an === 'musopen') {
    const n = musUnList[parseInt(b.dataset.i, 10)];
    if (n) openDetail(n, true); /* 直す・設定：詳細ページの効く部位の編集画面を直接開く（候補プリフィル済み） */
  }
});
/* ===== プロフィール（経験値・レベル・称号・得意種目。全部「記録から計算」する＝記録そのものが成長になる） =====
   経験値の式：トレ1日=100XP／総負荷100kgごとに1XP／PR更新=50XP／有酸素10分ごとに1XP */
const XP_RULE = { day: 100, volPer: 100, pr: 50, cardioPer: 10 };
const TITLES = [[1, '駆け出し'], [3, '鍛錬者'], [5, '鉄の挑戦者'], [7, '筋力の求道者'], [9, '鉄人'], [12, '鋼の番人'], [15, '伝説の鍛錬者'], [20, '神話級']];
const MASTERY_DAYS = [1, 3, 5, 10, 20, 35, 50, 75, 100]; /* 得意種目レベル：実施日数が届いた段の数 */
function levelFor(xp) { let lv = 1; while (500 * lv * (lv + 1) <= xp) lv++; return lv; } /* Lv.n の必要累計XP = 500×(n-1)×n */
function profileStats() {
  const byDateId = (a, b) => a.dateStr === b.dateStr ? idNumDiff(a, b) : (a.dateStr < b.dateStr ? -1 : 1);
  const ws = [...workouts].sort(byDateId);
  const dayList = [...new Set(ws.map(w => w.dateStr))].sort();
  let vol = 0;
  ws.forEach(w => w.setList.forEach(s => { vol += (s.weight || 0) * (s.reps || 0); }));
  const byName = {};
  ws.forEach(w => {
    const n = w.name.trim();
    (byName[n] = byName[n] || {});
    (byName[n][w.dateStr] = byName[n][w.dateStr] || []).push(...w.setList);
  });
  let prTotal = 0; const prDates = [];
  const exList = Object.keys(byName).map(n => {
    const ds = Object.keys(byName[n]).sort();
    let best = null, pr = 0, rm = 0;
    ds.forEach(d => {
      const sets = byName[n][d];
      const v = metric(sets);
      rm = Math.max(rm, est1RM(sets));
      if (best === null) best = v;
      else if (v > best) { best = v; pr++; prDates.push(d); }
    });
    prTotal += pr;
    return { name: n, days: ds.length, pr: pr, rm: rm };
  });
  const monday = ds => { const p = ds.split('-').map(Number), d = new Date(p[0], p[1] - 1, p[2]); d.setDate(d.getDate() - (d.getDay() + 6) % 7); return d; };
  const weekSet = new Set(dayList.map(d => monday(d).getTime()));
  const weekTimes = [...weekSet].sort((a, b) => a - b);
  let run = 0, maxRun = 0, lastRun = 0, prevT = null;
  weekTimes.forEach(t => {
    run = (prevT !== null && t - prevT === 7 * 864e5) ? run + 1 : 1;
    prevT = t;
    lastRun = run;
    if (run > maxRun) maxRun = run;
  });
  const thisMon = monday(toDateStr(new Date())).getTime();
  const curRun = weekTimes.length && weekTimes[weekTimes.length - 1] >= thisMon - 7 * 864e5 ? lastRun : 0;
  let mins = 0;
  cardios.forEach(c => { mins += c.minutes || 0; });
  const xp = dayList.length * XP_RULE.day + Math.floor(vol / XP_RULE.volPer) + prTotal * XP_RULE.pr + Math.floor(mins / XP_RULE.cardioPer);
  const lv = levelFor(xp);
  const title = TITLES.reduce((a, t) => lv >= t[0] ? t[1] : a, TITLES[0][1]);
  let ageDays = 0;
  if (dayList.length) {
    const p = dayList[0].split('-').map(Number), n = new Date();
    ageDays = Math.round((new Date(n.getFullYear(), n.getMonth(), n.getDate()) - new Date(p[0], p[1] - 1, p[2])) / 864e5) + 1;
  }
  const top = exList.slice().sort((a, b) => b.days - a.days || b.pr - a.pr).slice(0, 3);
  const ace = exList.reduce((a, x) => x.rm > 0 && (!a || x.rm > a.rm) ? x : a, null);
  return { days: dayList.length, vol: vol, prTotal: prTotal, prDates: prDates, mins: mins, xp: xp, lv: lv, title: title, curRun: curRun, maxRun: maxRun, ageDays: ageDays, top: top, ace: ace };
}
/* 共有カードのタイトル用 金毛筆ロゴ（白背景を透明化した webp を埋め込み。外部読み込みなし） */
const SHARE_LOGO_URI = 'data:image/webp;base64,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';
function withShareLogo(cb) {
  const im = new Image();
  im.onload = () => cb(im);
  im.onerror = () => cb(null); /* 読めなければ従来の文字タイトルに落とす */
  im.src = SHARE_LOGO_URI;
}
function drawShareLogo(c, logo, cy, fallbackY) {
  if (logo) {
    const lw = 900, lh = lw * logo.height / logo.width;
    c.drawImage(logo, (1080 - lw) / 2, cy - lh / 2, lw, lh);
  } else {
    c.font = '700 64px sans-serif'; c.fillText('ゴリラフィットネス', 540, fallbackY);
  }
}
/* ===== 共有カード（v386）：入口はプロフィールの「ゴリラカードを共有」だけ。
   ダイアログで今日／今週／今月／累計を選ぶと、そのまま画像を生成して共有シート（不可ならダウンロード）。
   4枚とも配置共通（ロゴ・金文字・ゴリラ約○頭分・補助行・日付・右上朱印）。
   週は分析と同じ月曜始まり、今月は1日から今日まで。体重・食事は入れない。保存データは増やさない ===== */
const mdJP = ds => { const p = ds.split('-').map(Number); return p[1] + '月' + p[2] + '日'; };
const rangeJP = (a, b) => mdJP(a) + '〜' + (a.slice(0, 7) === b.slice(0, 7) ? b.split('-').map(Number)[2] + '日' : mdJP(b));
const volT = vol => (Math.round(vol / 100) / 10) + 't';
function shareStats(from, to, p) {
  const inR = d => d >= from && d <= to;
  const ws = workouts.filter(w => inR(w.dateStr));
  let vol = 0;
  ws.forEach(w => w.setList.forEach(s => { vol += (s.weight || 0) * (s.reps || 0); }));
  let mins = 0;
  cardios.forEach(c => { if (inR(c.dateStr)) mins += c.minutes || 0; });
  return { days: new Set(ws.map(w => w.dateStr)).size, vol: vol, mins: Math.round(mins),
    pr: p.prDates.filter(inR).length };
}
/* カードの中身。enabled=false の期間はダイアログで薄くして選べない（トレ記録がない期間） */
function shareCardData(kind) {
  const p = profileStats(), today = dstr(new Date()), r = anRanges();
  const periodSub = st => '総負荷 ' + volT(st.vol) + ' ／ トレ' + st.days + '日 ／ 有酸素 ' + st.mins + '分 ／ PR ' + st.pr + '回';
  if (kind === 'today') {
    const items = workouts.filter(w => w.dateStr === today);
    let vol = 0, setN = 0;
    items.forEach(w => w.setList.forEach(s => { vol += (s.weight || 0) * (s.reps || 0); setN++; }));
    let sub = '総負荷 ' + volT(vol) + ' ／ ' + items.length + '種目 ' + setN + 'セット';
    if (p.curRun > 0) sub += ' ／ ' + p.curRun + '週連続';
    return { kind: kind, label: '今日', aux: mdJP(today), enabled: items.length > 0,
      gold: mdJP(today) + ' ' + dayLabel(pplOf(today)), vol: vol, sub: sub, file: 'gorilla-card-today.png' };
  }
  if (kind === 'week' || kind === 'month') {
    const from = kind === 'week' ? r.ws : r.ms, to = kind === 'week' ? r.we : today;
    const st = shareStats(from, to, p);
    return { kind: kind, label: kind === 'week' ? '今週' : '今月',
      aux: kind === 'week' ? rangeJP(r.ws, r.we) : mdJP(today).split('月')[0] + '月',
      enabled: st.days > 0,
      gold: kind === 'week' ? '今週 ' + rangeJP(r.ws, r.we) : '今月 ' + mdJP(today).split('月')[0] + '月',
      vol: st.vol, sub: periodSub(st), file: 'gorilla-card-' + kind + '.png' };
  }
  const st = { days: p.days, vol: p.vol, mins: Math.round(p.mins), pr: p.prTotal };
  return { kind: 'total', label: '累計', aux: 'はじめから今日まで', enabled: p.vol > 0,
    gold: 'Lv.' + p.lv + ' ' + p.title, vol: st.vol, sub: periodSub(st), file: 'gorilla-card.png' };
}
function pickShareCard() {
  if (document.getElementById('sharePicker')) return; /* 二重表示しない */
  const opts = ['today', 'week', 'month', 'total'].map(shareCardData);
  const o = document.createElement('div');
  o.id = 'sharePicker';
  o.setAttribute('role', 'dialog');
  o.setAttribute('aria-modal', 'true');
  o.setAttribute('aria-label', 'ゴリラカードを共有');
  o.innerHTML = '<div class="modal-box"><p>ゴリラカードを共有</p><div class="pk-list">' +
    opts.map(d => '<button type="button" class="pk-opt" data-v="' + d.kind + '"' + (d.enabled ? '' : ' disabled') + '>' +
      d.label + '<span class="pk-line">' + d.aux + '</span></button>').join('') +
    '</div><div class="modal-actions"><button type="button" data-v="">キャンセル</button></div></div>';
  o.addEventListener('click', e => {
    const b = e.target.closest('button');
    if (!b && e.target !== o) return;
    const v = b ? b.dataset.v : '';
    o.remove(); restoreModalFocus();
    if (v) shareCard(v);
  });
  document.body.appendChild(o);
  focusModal(o, '.pk-opt:not(:disabled)');
}
function shareCard(kind) {
  try {
    const d = shareCardData(kind);
    if (!d.enabled) return;
    const bgUri = cssImageUri(el => { el.style.background = 'var(--bgimg-cardio)'; });
    if (!bgUri) { alert('カードを作れませんでした'); return; }
    const sealUri = cssImageUri(el => { el.className = 'seal'; });
    const bg = new Image();
    bg.onload = () => {
      const draw = (sealImg, logo) => {
        try {
          const cv = document.createElement('canvas'); cv.width = 1080; cv.height = 1350;
          const c = cv.getContext('2d');
          c.fillStyle = '#0a0a0b'; c.fillRect(0, 0, 1080, 1350);
          const sc = Math.max(1080 / bg.width, 1350 / bg.height);
          const dw = bg.width * sc, dh = bg.height * sc;
          c.drawImage(bg, (1080 - dw) / 2, (1350 - dh) / 2, dw, dh);
          const gr = c.createLinearGradient(0, 0, 0, 1350);
          gr.addColorStop(0, 'rgba(0,0,0,0.42)');
          gr.addColorStop(0.45, 'rgba(0,0,0,0.12)');
          gr.addColorStop(1, 'rgba(0,0,0,0.58)');
          c.fillStyle = gr; c.fillRect(0, 0, 1080, 1350);
          c.strokeStyle = '#c9a96a'; c.lineWidth = 3; c.strokeRect(36, 36, 1008, 1278);
          c.textAlign = 'center'; c.fillStyle = '#ece8dd';
          drawShareLogo(c, logo, 825, 880);
          const fit = (text, size, weight) => {
            let s = size;
            c.font = weight + ' ' + s + 'px sans-serif';
            while (s > 28 && c.measureText(text).width > 960) { s -= 2; c.font = weight + ' ' + s + 'px sans-serif'; }
          };
          c.fillStyle = '#c9a96a'; fit(d.gold, 44, '400');
          c.fillText(d.gold, 540, 985);
          c.fillStyle = '#ece8dd'; c.font = '700 92px sans-serif';
          c.fillText('ゴリラ約' + gorillaHeads(d.vol) + '頭分', 540, 1112);
          c.fillStyle = '#b9b4a6'; fit(d.sub, 40, '400');
          c.fillText(d.sub, 540, 1192);
          c.font = '400 34px sans-serif';
          c.fillText(dstr(new Date()), 540, 1268);
          if (sealImg) {
            c.save(); c.translate(890, 215); c.rotate(-0.12);
            c.drawImage(sealImg, -85, -85, 170, 170);
            c.restore();
          }
          cv.toBlob(async b => {
            try {
              const f = new File([b], d.file, { type: 'image/png' });
              if (navigator.canShare && navigator.canShare({ files: [f] })) { await navigator.share({ files: [f] }); return; }
              throw new Error('no-share');
            } catch (e) {
              if (e && e.name === 'AbortError') return;
              const a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = d.file;
              document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
            }
          }, 'image/png');
        } catch (e) { alert('カードを作れませんでした'); }
      };
      const drawWithLogo = sealImg => withShareLogo(logo => draw(sealImg, logo));
      if (sealUri) {
        const s = new Image();
        s.onload = () => drawWithLogo(s);
        s.onerror = () => drawWithLogo(null);
        s.src = sealUri;
      } else drawWithLogo(null);
    };
    bg.onerror = () => alert('カードを作れませんでした');
    bg.src = bgUri;
  } catch (e) { alert('カードを作れませんでした'); }
}
/* CSSに埋め込まれた絵（背景・朱印）の data URI を取り出す。カード生成用 */
function cssImageUri(setup) {
  try {
    const el = document.createElement('span');
    el.style.cssText = 'position:absolute;left:-9999px;top:0;width:8px;height:8px;';
    setup(el);
    document.body.appendChild(el);
    const bg = getComputedStyle(el).backgroundImage || '';
    el.remove();
    const m = bg.match(/url\(["']?(data:[^"')]+)["']?\)/);
    return m ? m[1] : '';
  } catch (e) { return ''; }
}

function profileCardHtml() {
  const p = profileStats();
  const prev = 500 * (p.lv - 1) * p.lv, next = 500 * p.lv * (p.lv + 1);
  const pct = Math.min(100, Math.floor((p.xp - prev) / (next - prev) * 100));
  const stat = (k, v) => '<div><div class="hm-lb">' + k + '</div><div class="pf-sv">' + v + '</div></div>';
  let h = '<div class="pf-card"><div class="pf-top"><div class="pf-lv"><span class="pf-lvn">' + p.lv + '</span><span class="pf-lvl">LEVEL</span></div>' +
    '<div class="pf-main"><div class="pf-title">' + escapeHtml(p.title) + '</div>' +
    '<div class="pf-xp">経験値 ' + p.xp.toLocaleString() + ' XP（次のレベルまで あと' + (next - p.xp).toLocaleString() + '）</div>' +
    '<div class="pf-bar"><i style="width:' + pct + '%"></i></div></div></div>' +
    '<div class="pf-stats">' +
    stat('トレ歴', p.ageDays ? p.ageDays + '日' : '—') +
    stat('通算トレ日数', p.days + '日') +
    stat('総負荷', (Math.round(p.vol / 100) / 10) + 't') +
    stat('現在の連続週', p.curRun + '週') +
    stat('最長連続週', p.maxRun + '週') +
    stat('PR更新', p.prTotal + '回') +
    '</div>';
  if (p.vol > 0) h += '<div class="pf-line">総負荷はゴリラ約' + gorillaHeads(p.vol) + '頭分（1頭＝160kg）</div><button type="button" class="pf-share" data-ach="gcard">ゴリラカードを共有</button>';
  if (p.ace) h += '<div class="pf-line">看板種目：' + escapeHtml(p.ace.name) + '（推定1RM ' + p.ace.rm + 'kg）</div>';
  const bc0 = bodyCalc(), bw0 = latestWeight();
  h += '<button type="button" class="ach-entry ach-entry-gold pf-body" data-ach="body"><span>身体データ</span><span class="ach-entry-r"><span class="ach-entry-n">' +
    (bw0 ? fmtKg(bw0.kg) + 'kg' + (bc0 ? '・目標 ' + nf(bc0.kcal) + 'kcal' : '') : '未入力') +
    '</span><span class="ach-entry-ar">›</span></span></button>';
  if (p.top.length) {
    h += '<div class="pf-sec">得意種目</div>' + p.top.map(x => {
      const mlv = MASTERY_DAYS.filter(t => x.days >= t).length;
      return '<div class="pf-ex"><span>' + escapeHtml(x.name) + '</span><span class="pf-exd">Lv.' + mlv + '（' + x.days + '日・PR ' + x.pr + '回）</span></div>';
    }).join('');
  }
  return h + '</div>';
}
/* ===== 実績（記録から計算するだけ。保存データは増やさない） =====
   各実績は { name, got（達成日 dateStr／未達成は null）, prog（未達成時の進み具合） } */
function achTierDates(pairs, tiers) {
  /* pairs … [dateStr, 累計値] を日付順に並べたもの。累計が各 tiers に初めて届いた日を返す */
  return tiers.map(t => {
    const hit = pairs.find(p => p[1] >= t);
    return hit ? hit[0] : null;
  });
}
function achievements() {
  const ws = [...workouts].sort((a, b) => a.dateStr === b.dateStr ? idNumDiff(a, b) : (a.dateStr < b.dateStr ? -1 : 1));
  const cs = [...cardios].sort((a, b) => a.dateStr === b.dateStr ? idNumDiff(a, b) : (a.dateStr < b.dateStr ? -1 : 1));
  /* トレーニング日数（累計） */
  const dayList = [...new Set(ws.map(w => w.dateStr))].sort();
  const dayPairs = dayList.map((d, i) => [d, i + 1]);
  /* 総負荷（累計 kg） */
  let vol = 0; const volPairs = [];
  ws.forEach(w => { vol += w.setList.reduce((s, x) => s + (x.weight || 0) * (x.reps || 0), 0); volPairs.push([w.dateStr, vol]); });
  /* 種目数（累計） */
  const seen = new Set(); const exPairs = [];
  ws.forEach(w => { const n = w.name.trim(); if (!seen.has(n)) { seen.add(n); exPairs.push([w.dateStr, seen.size]); } });
  /* PR更新回数（種目ごとに、日単位のスコアが過去最高を超えた回数。初回は数えない） */
  const byName = {};
  ws.forEach(w => {
    const n = w.name.trim();
    if (!byName[n]) byName[n] = {};
    (byName[n][w.dateStr] = byName[n][w.dateStr] || []).push(...w.setList);
  });
  /* PRが起きた日を全種目まとめて集め、日付順に並べてから累計にする（種目ごとに集めると日付順が崩れ、達成日がズレる） */
  const prDates = [];
  Object.keys(byName).forEach(n => {
    let best = null;
    Object.keys(byName[n]).sort().forEach(d => {
      const v = metric(byName[n][d]);
      if (best === null) { best = v; return; }
      if (v > best) { best = v; prDates.push(d); }
    });
  });
  prDates.sort();
  const prCount = prDates.length;
  const prPairs = prDates.map((d, i) => [d, i + 1]);
  /* 連続週（週1回以上トレした週の連続。週の始まりは月曜） */
  const monday = ds => { const p = ds.split('-').map(Number), d = new Date(p[0], p[1] - 1, p[2]); d.setDate(d.getDate() - (d.getDay() + 6) % 7); return d; };
  const weekFirst = {};
  dayList.forEach(d => { const m = monday(d); const k = m.getFullYear() + '-' + String(m.getMonth() + 1).padStart(2, '0') + '-' + String(m.getDate()).padStart(2, '0'); if (!weekFirst[k]) weekFirst[k] = d; });
  const weekKeys = Object.keys(weekFirst).sort();
  let run = 0, prevT = null; const runPairs = [];
  weekKeys.forEach(k => {
    const t = monday(k).getTime();
    run = (prevT !== null && t - prevT === 7 * 864e5) ? run + 1 : 1;
    prevT = t;
    runPairs.push([weekFirst[k], run]);
  });
  const curRun = run;
  /* 有酸素：日数と累計分 */
  const cDayList = [...new Set(cs.map(c => c.dateStr))].sort();
  const cDayPairs = cDayList.map((d, i) => [d, i + 1]);
  let mins = 0; const minPairs = [];
  cs.forEach(c => { mins += c.minutes || 0; minPairs.push([c.dateStr, mins]); });
  /* HIIT：累計回数（hiitDays は日付順に整列済み） */
  const hPairs = hiitDays.map((x, i) => [x.d, i + 1]);
  const mk = (tiers, pairs, cur, fmtLeft) => tiers.map((t, i) => {
    const got = achTierDates(pairs, tiers)[i];
    return { name: '', got: got, prog: got ? '' : fmtLeft(t, cur) };
  });
  const left = u => (t, cur) => 'あと' + (t - cur) + u;
  const pct = (t, cur) => Math.floor(cur / t * 100) + '%';
  const cats = [
    { label: '継続', items: [
      ...mk([10, 30, 50, 100, 200, 365], dayPairs, dayList.length, left('日')).map((x, i) => ({ ...x, name: '通算' + [10, 30, 50, 100, 200, 365][i] + '日' })),
      ...mk([4, 8, 12], runPairs, curRun, () => '現在' + curRun + '週').map((x, i) => ({ ...x, name: '連続' + [4, 8, 12][i] + '週' }))
    ]},
    { label: '成長', items: [
      ...mk([10000, 50000, 100000, 500000, 1000000], volPairs, vol, pct).map((x, i) => ({ ...x, name: '総負荷' + [10, 50, 100, 500, 1000][i] + 't' })),
      ...mk([10, 30, 50, 100], prPairs, prCount, left('回')).map((x, i) => ({ ...x, name: 'PR更新' + [10, 30, 50, 100][i] + '回' }))
    ]},
    { label: '挑戦', items: [
      ...mk([10, 20, 30], exPairs, seen.size, left('種目')).map((x, i) => ({ ...x, name: '' + [10, 20, 30][i] + '種目制覇' })),
      ...mk([10, 30, 100], cDayPairs, cDayList.length, left('日')).map((x, i) => ({ ...x, name: '有酸素' + [10, 30, 100][i] + '日' })),
      ...mk([600, 3000, 10000], minPairs, mins, pct).map((x, i) => ({ ...x, name: '有酸素' + [600, 3000, 10000][i] + '分' }))
    ]},
    { label: 'HIIT', items: [
      ...mk([1, 10, 30, 100], hPairs, hiitDays.length, left('回')).map((x, i) => ({ ...x, name: ['初HIIT', 'HIIT10回', 'HIIT30回', 'HIIT100回'][i] }))
    ]}
  ];
  return cats;
}
/* 新着メダルの目印：最後にプロフィールを開いた時点の達成数を、数字1個だけ端末内に保存する（バックアップ・スナップショットには入れない） */
const ACH_SEEN_KEY = 'iron_ach_seen';
function achSeenGet() { try { const v = storeGet(ACH_SEEN_KEY); return v === null ? null : (parseInt(v, 10) || 0); } catch (e) { return null; } }
function achSeenSet(n) { try { storeSet(ACH_SEEN_KEY, String(n)); } catch (e) {} }
function achGotCount(cats) { let n = 0; cats.forEach(c => c.items.forEach(x => { if (x.got) n++; })); return n; }
/* 未見の新着数。初回（未保存）は今の数を保存して0。復元などで減っていたら合わせ直す */
function achNewCount(cats) {
  const got = achGotCount(cats), seen = achSeenGet();
  if (seen === null || got < seen) { achSeenSet(got); return 0; }
  return got - seen;
}
/* 新着メダルの名前（達成日の新しい順に newN 個。同日は元の並び順で安定） */
function achNewNames(cats, newN) {
  const got = [];
  cats.forEach(c => c.items.forEach(x => { if (x.got) got.push(x); }));
  got.sort((a, b) => a.got === b.got ? 0 : (a.got < b.got ? 1 : -1));
  return new Set(got.slice(0, newN).map(x => x.name));
}
let achNewSnapshot = null; /* この訪問で光らせる新着メダル名（プロフィールを開いた瞬間に確定） */
function achMedal(got) {
  /* 実績メダルはバナナ一房（ひでぴ提供のイラスト。画像は theme.css の .ach-medal に埋め込み） */
  return '<span class="ach-medal' + (got ? '' : ' off') + '" aria-hidden="true"></span>';
}
function achPageHtml() {
  const cats = achievements();
  let total = 0, gotN = 0;
  cats.forEach(c => c.items.forEach(x => { total++; if (x.got) gotN++; }));
  let h = '<div class="dt-head"><div class="dt-ttl"><span class="pg-h">PROFILE</span><span class="pg-sub">（実績 ' + gotN + '/' + total + '）</span>' + helpBtn('profile') + '</div>' +
    '<button type="button" class="dt-x" data-ach="close" aria-label="閉じる">✕</button></div><div class="dt-body">' + profileCardHtml();
  const newNames = achNewSnapshot || new Set();
  cats.forEach(c => {
    h += '<div class="dt-sec">' + c.label + '</div><div class="ach-grid">' + c.items.map(x =>
      '<div class="ach-item' + (x.got ? '' : ' off') + (newNames.has(x.name) ? ' new' : '') + '">' + achMedal(!!x.got) +
      '<div class="ach-name">' + escapeHtml(x.name) + '</div>' +
      '<div class="ach-sub">' + (x.got ? fmtD(x.got) + ' 達成' : x.prog) + '</div></div>').join('') + '</div>';
  });
  return h + '</div>';
}
/* ===== ローカル分析（「分析させる」）：端末内の記録だけから文章を組み立てる。外部AI・通信は一切なし ===== */
let aiEl = null; /* ローカル分析ページ（全画面） */
/* 種目の動き：調子ラベル（全種目）・目標・デビュー・長期空きを目立つ順に最大8件 */
function aiMoves(inCur, P, wk) {
  const today = dstr(new Date());
  const B = { plat: [], hot: [], goalDone: [], goalNear: [], down: [], flat: [], up: [], debut: [], absent: [] };
  const names = [...new Set(workouts.map(w => w.name.trim()).filter(Boolean))];
  names.forEach(name => {
    const s = seriesAll(name);
    if (!s.length) return;
    const last = s[s.length - 1];
    const ago = Math.round((Date.parse(today) - Date.parse(last.d)) / 86400000);
    /* 判定軸はホームと統一：推定1RM（自重種目はスコア系列。metric が全種目統一式になったため、総回数の表示は実回数を別途数える）。成長率は表示値の系列で測る */
    const useRm = s.some(x => x.rm > 0);
    const tr = trendOf(s.map(x => useRm ? x.rm : x.v));
    const vs = useRm ? s.filter(x => x.rm > 0) : s;
    const lastV = vs[vs.length - 1];
    const repsSum = workouts.filter(w => w.name.trim() === name && w.dateStr === lastV.d).reduce((a, w) => a + (w.setList || []).reduce((b, x) => b + (x.reps || 0), 0), 0);
    const valTxt = useRm ? '推定1RM ' + fmtKg(lastV.rm) + 'kg' : '総回数 ' + repsSum + '回';
    let growth = '';
    const back = wk ? 1 : 5; /* 比率は回数ベース（週間=前回比、月間=5回前比）。判定は今まで通り */
    if (vs.length > back) {
      const lv = useRm ? lastV.rm : lastV.v;
      const b0 = vs[vs.length - 1 - back];
      const bv = useRm ? b0.rm : b0.v;
      if (bv > 0 && lv > 0) { const pct = (lv - bv) / bv * 100; growth = '（' + (wk ? '前回比 ' : '5回前比 ') + (pct >= 0 ? '+' : '−') + Math.abs(pct).toFixed(1) + '%）'; }
    }
    if (tr) {
      if (tr.cls === 'plat') B.plat.push(escapeHtml(name) + '：プラトー。' + valTxt + 'が直近3回横ばい');
      else if (tr.cls === 'hot') B.hot.push(escapeHtml(name) + '：上昇傾向。' + valTxt + growth);
      else if (tr.cls === 'down') B.down.push(escapeHtml(name) + '：下降傾向。' + valTxt + growth);
      else if (tr.cls === 'flat') B.flat.push(escapeHtml(name) + '：横ばい。' + valTxt + '（変化なし）');
      else if (tr.cls === 'up') B.up.push(escapeHtml(name) + '：上昇傾向。' + valTxt + growth);
    }
    const g = goalsData[name];
    if (g) {
      const best = maxWeightOf(name);
      if (best >= g) B.goalDone.push(escapeHtml(name) + '：目標' + fmtKg(g) + 'kg達成済み！');
      else if (best > 0 && best / g >= 0.8) B.goalNear.push(escapeHtml(name) + '：目標まであと' + fmtKg(g - best) + 'kg（達成率' + Math.round(best / g * 100) + '%）');
    }
    if (inCur(s[0].d)) B.debut.push(escapeHtml(name) + '：' + P + 'デビュー');
    if (ago >= 14 && s.length >= 3) B.absent.push(escapeHtml(name) + '：' + ago + '日空いています（最終 ' + fmtD(last.d) + '）');
  });
  return [...B.plat, ...B.hot, ...B.goalDone, ...B.goalNear, ...B.down, ...B.flat, ...B.up, ...B.debut, ...B.absent].slice(0, 8);
}
/* ハイライト：期間内の自己ベスト更新と、推定1RMの伸び */
function aiHighlights(inCur, startStr) {
  const prs = [], gains = [];
  const names = [...new Set(workouts.map(w => w.name.trim()).filter(Boolean))];
  names.forEach(name => {
    const s = seriesAll(name);
    let runMax = -Infinity, prIn = false, rmBefore = 0, rmIn = 0;
    s.forEach((x, i) => {
      if (i > 0 && x.v > runMax && inCur(x.d)) prIn = true;
      if (x.v > runMax) runMax = x.v;
      if (x.d < startStr) rmBefore = Math.max(rmBefore, x.rm);
      else if (inCur(x.d)) rmIn = Math.max(rmIn, x.rm);
    });
    if (prIn) prs.push(escapeHtml(name) + 'で自己ベスト更新！');
    if (rmBefore > 0 && rmIn > rmBefore) gains.push({ name: name, d: rmIn - rmBefore });
  });
  const lines = prs.slice(0, 3);
  if (gains.length) {
    const best = gains.reduce((a, b) => b.d > a.d ? b : a, gains[0]);
    lines.push('推定1RMが最も伸びたのは' + escapeHtml(best.name) + '（+' + fmtKg(best.d) + 'kg）');
  }
  return lines;
}
/* 通算・節目：レベル・連続週・次の実績メダル（プロフィールと実績の計算を流用） */
function aiTotals() {
  const p = profileStats();
  if (!p.days) return [];
  const lines = [];
  const nextXp = 500 * p.lv * (p.lv + 1);
  lines.push('現在 Lv.' + p.lv + '「' + p.title + '」。あと' + nf(nextXp - p.xp) + 'XPで Lv.' + (p.lv + 1) + '。');
  const nt = TITLES.find(t => t[0] > p.lv);
  if (nt && nt[0] !== p.lv + 1) lines.push('Lv.' + nt[0] + 'で称号「' + nt[1] + '」。');
  if (p.curRun >= 2) lines.push('連続' + p.curRun + '週継続中（最長' + p.maxRun + '週）。');
  let bestPct = null, firstLeft = null, allGot = true;
  achievements().forEach(c => c.items.forEach(x => {
    if (x.got) return;
    allGot = false;
    if (!firstLeft) firstLeft = x;
    const m = /^(\d+)%$/.exec(x.prog || '');
    if (m && (!bestPct || +m[1] > bestPct.pct)) bestPct = { name: x.name, pct: +m[1] };
  }));
  if (bestPct) lines.push('次の実績メダル：' + bestPct.name + '（進捗' + bestPct.pct + '%）');
  else if (firstLeft) lines.push('次の実績メダル：' + firstLeft.name + '（' + firstLeft.prog + '）');
  else if (allGot) lines.push('実績メダルは全制覇！');
  return lines;
}
/* 分析レポート（セクション構成）。集計は分析カードと同じ trainIn / cardioIn を使う */
/* 分析の信頼度：通算トレ日数から（記録が増えるほど分析が当たる、の目安表示） */
function aiConfidence() {
  try {
    const days = profileStats().days;
    if (!days) return null;
    return { lv: days >= 30 ? '高' : days >= 10 ? '中' : '低', days: days };
  } catch (e) { return null; }
}
/* ゴリラの一言：今日の記録の状態に反応する一言。同じ日は同じ文（日付シードで選択） */
function plateauEx() {
  try {
    const byName = {};
    workouts.forEach(w => { const n = w.name.trim(); if (!byName[n]) byName[n] = {}; (byName[n][w.dateStr] = byName[n][w.dateStr] || []).push(...w.setList); });
    for (const n of Object.keys(byName)) {
      const ds = Object.keys(byName[n]).sort();
      if (ds.length < 3) continue;
      const top = d => { const ss = byName[n][d]; const mw = Math.max(...ss.map(x => x.weight || 0)); const rp = Math.max(...ss.filter(x => (x.weight || 0) === mw).map(x => x.reps || 0)); return mw + 'x' + rp; };
      const a = ds.slice(-3);
      if (top(a[0]) === top(a[1]) && top(a[1]) === top(a[2])) {
        const ss = byName[n][a[2]]; const mw = Math.max(...ss.map(x => x.weight || 0));
        const rp = Math.max(...ss.filter(x => (x.weight || 0) === mw).map(x => x.reps || 0));
        return { name: n, mw, rp };
      }
    }
    return null;
  } catch (e) { return null; }
}
function gorillaHeads(volKg) { return volKg > 0 ? Math.max(1, Math.round(volKg / 160)) : 0; } /* 記録があるのに0頭分にはしない */
function trendWord(tr) {
  if (!tr) return '最初の一歩だ！';
  switch (tr.cls) {
    case 'hot': return '最高潮だ！';
    case 'up': return 'いい流れだ！';
    case 'down': return '下がってるぞ！';
    case 'flat': return '止まるな！';
    case 'plat': return 'やる気を出せ！';
    default: return tr.txt;
  }
}
function gorillaWord() {
  try { return gorillaWordPick(); } catch (e) { return '今日も積む。それだけでいい。'; }
}
function gorillaWordPick() {
  const today = dstr(new Date());
  const days = dayList();
  const seed = today.split('').reduce((a, c) => a + c.charCodeAt(0), 0);
  const pick = arr => arr[seed % arr.length];
  if (!days.length && !cardios.length) return pick(['最初の一歩が一番重い。軽い日でいい、始めよう。', '記録はゼロでも、やる気はここにある。']);
  if (days.includes(today)) {
    const names = [...new Set(workouts.filter(w => w.dateStr === today).map(w => w.name.trim()))];
    if (names.some(n => isPR4(n, today))) return pick(['新記録だ。昨日の自分を超えた日は、静かに誇っていい。', '記録更新。積み上げてきた者だけが立てる場所だ。', '限界は昨日までの話。今日も強くなった。']);
    const vol = volByDay();
    const prevDay = days.filter(d => d < today).pop();
    if (prevDay && (vol[today] || 0) > (vol[prevDay] || 0)) return pick(['前回より重い一日だった。確実に前に進んでいる。', '総負荷アップ。地味だが、これが一番強い。']);
    return pick(['今日も積んだ。それだけで十分すごい。', '淡々とやる者が最後に残る。今日もその一日。', '派手さはいらない。続けることが力だ。']);
  }
  if (cardios.some(c => c.dateStr === today)) return pick(['有酸素の日。心臓も筋肉のうちだ。', '走る日も鍛える日。いいリズムだ。']);
  const pl = plateauEx();
  if (pl) return pick(['『' + pl.name + '』、3回つづけて ' + pl.mw + 'kg×' + pl.rp + '回。次は+1回か+2.5kg、いけるはず。', '『' + pl.name + '』が3回同じ数字で止まっている。壁は薄い。次に破ろう。']);
  const last = days[days.length - 1];
  if (!last) return pick(['有酸素からでもいい。体を動かす日を作ろう。']);
  const gap = Math.round((new Date(today) - new Date(last)) / 864e5);
  if (gap === 1) return pick(['昨日よくやった。今日は休んで育てる日。', '休むのも訓練のうち。食べて、寝て、育て。']);
  if (gap >= 4) return pick(['少し空いたな。でも戻ってくれば、それで続いていることになる。', '間が空いても終わりじゃない。軽い日から再開しよう。']);
  return pick(['今日はどうする？ 動くなら軽くてもいい。', '整える日。次の一回のために体を休めよう。']);
}
/* AI分析のHIITセクション：有酸素・活動量には混ぜず、セットの内容と回数だけを材料にする（kcal換算はしない） */
function aiHiit(inCur, inPrev, P, PP) {
  try {
    const cur = hiitDays.filter(x => inCur(x.d)), prev = hiitDays.filter(x => inPrev(x.d));
    if (!cur.length && !prev.length) return [];
    if (!cur.length) return ['HIITは' + P + 'まだ実施なし（' + PP + 'は' + prev.length + '回）。'];
    const days = new Set(cur.map(x => x.d)).size;
    let s = 'HIITは' + P + ' ' + cur.length + '回・' + days + '日。';
    if (prev.length) { const df = cur.length - prev.length; s += PP + '比 ' + (df >= 0 ? '+' : '') + df + '回。'; }
    const secs = cur.map(hiitSeconds).filter(v => v !== null);
    if (secs.length) {
      const tot = secs.reduce((a, b) => a + b, 0);
      s += 'セット時間の合計は約' + Math.max(1, Math.round(tot / 60)) + '分';
      s += secs.length === cur.length ? '。' : '（設定の記録がある' + secs.length + '回分）。';
    }
    const lines = [s];
    const groups = new Map();
    cur.forEach(x => {
      const label = (x.name || 'HIIT') + (typeof x.w === 'number' ? '（' + x.w + '秒/' + x.r + '秒×' + x.n + '）' : '');
      groups.set(label, (groups.get(label) || 0) + 1);
    });
    const det = Array.from(groups.entries()).sort((a, b) => b[1] - a[1]).map(([label, c]) => escapeHtml(label) + ' ×' + c + '回');
    lines.push('内訳：' + det.join('、') + '。');
    return lines;
  } catch (e) { return []; }
}
/* 食事セクション：記録した日の実数だけ（平均は記録日の平均。目標は身体データの bodyCalc を参照） */
function aiMeal(inCur, inPrev, P, PP) {
  try {
    const daysOf = f => Object.keys(mealStore.days).filter(d => f(d) && mealEntriesOn(d).length);
    /* kcal平均は記録した全日、PFC平均・達成率はP/F/C全部そろった日だけ（v381） */
    const stat = ds => {
      if (!ds.length) return null;
      let k = 0, p = 0, f = 0, c = 0, pfcN = 0;
      ds.forEach(d => {
        k += mealDayKcal(d);
        const s = mealDayPfc(d);
        if (s.complete) { pfcN++; p += s.p; f += s.f; c += s.c; }
      });
      const n = ds.length;
      return { n: n, kcal: k / n, pfcN: pfcN, pfcMiss: n - pfcN,
        p: pfcN ? p / pfcN : 0, f: pfcN ? f / pfcN : 0, c: pfcN ? c / pfcN : 0 };
    };
    const curD = daysOf(inCur), prevD = daysOf(inPrev);
    const cur = stat(curD), prev = stat(prevD);
    if (!cur && !prev) return ['食事は' + P + 'まだ記録がありません。'];
    if (!cur) return ['食事は' + P + 'まだ記録がありません（' + PP + 'は' + prev.n + '日記録）。'];
    const lines = [];
    let s1 = P + 'は' + cur.n + '日記録、1日平均' + nf(Math.round(cur.kcal)) + 'kcal（記録した日の平均）。';
    if (prev) { const df = Math.round(cur.kcal - prev.kcal); s1 += PP + '比 ' + (df >= 0 ? '+' : '') + nf(df) + 'kcal。'; }
    else s1 += PP + 'の記録はないため、比較は次回から。';
    lines.push(s1);
    if (cur.pfcN > 0) {
      let s2 = 'PFCの平均はP' + mlFmt1(cur.p) + 'g・F' + mlFmt1(cur.f) + 'g・C' + mlFmt1(cur.c) + 'g。';
      const bc = bodyCalc();
      if (bc) {
        const rates = [];
        if (bc.pG > 0) rates.push('P' + Math.round(cur.p / bc.pG * 100) + '%');
        if (bc.fG > 0) rates.push('F' + Math.round(cur.f / bc.fG * 100) + '%');
        if (bc.cG > 0) rates.push('C' + Math.round(cur.c / bc.cG * 100) + '%');
        if (rates.length) s2 += '目標達成率は' + rates.join('・') + '。';
      }
      if (cur.pfcMiss) s2 += 'PFC未入力のある' + cur.pfcMiss + '日は除いています。';
      lines.push(s2);
    } else {
      lines.push('PFCは未入力のある日だけのため、平均は出していません。');
    }
    /* トレ日／休息日は dayKind の分類だけを使う（休息日はマーク済みの日だけ。不明の日はどちらにも入れない。v375）。
       チートデイは普段の食べ方ではないので平均から外し、除いた日数を添える（v380）。週/月の平均そのものは実績として含める */
    const cheatN = curD.filter(d => cheatDays[d]).length;
    /* トレ日／休息日の平均も完全日だけで統一する（v381。食事まとめの比較と揃える） */
    const pfcMissN = curD.filter(d => !cheatDays[d] && (dayKind(d) === 'train' || dayKind(d) === 'rest') && !mealDayPfc(d).complete).length;
    const td = curD.filter(d => !cheatDays[d] && dayKind(d) === 'train' && mealDayPfc(d).complete),
          rd = curD.filter(d => !cheatDays[d] && dayKind(d) === 'rest' && mealDayPfc(d).complete);
    if (td.length && rd.length) {
      const tk = td.reduce((a, d) => a + mealDayKcal(d), 0) / td.length;
      const rk = rd.reduce((a, d) => a + mealDayKcal(d), 0) / rd.length;
      const df = Math.round(tk - rk);
      lines.push('トレ日（' + td.length + '日）の平均は' + nf(Math.round(tk)) + 'kcal、休息日（' + rd.length + '日）は' + nf(Math.round(rk)) + 'kcalで、差は' + (df >= 0 ? '+' : '') + nf(df) + 'kcal。' +
        (cheatN ? 'チート' + cheatN + '日は除いています。' : '') +
        (pfcMissN ? 'PFC未入力' + pfcMissN + '日は除いています。' : ''));
    }
    return lines;
  } catch (e) { return []; }
}
function aiReport() {
  if (!workouts.length && !cardios.length) {
    const out0 = [];
    if (!hiitDays.length) out0.push({ t: '', lines: ['まだ記録がありません。トレーニングか有酸素を記録すると、ここに分析が出ます。'] });
    const r0 = anRanges(), wk0 = anPeriod === 'week';
    const inC0 = wk0 ? (d => d >= r0.ws && d <= r0.we) : (d => d.slice(0, 7) === r0.ym);
    const inP0 = wk0 ? (d => d >= r0.pws && d <= r0.pwe) : (d => d.slice(0, 7) === r0.pym);
    const hi0 = aiHiit(inC0, inP0, wk0 ? '今週' : '今月', wk0 ? '前週' : '前月');
    if (hi0.length) out0.push({ t: 'HIIT', lines: hi0 });
    const bd0 = aiBody();
    if (bd0.length) out0.push({ t: '身体・栄養', lines: bd0 });
    out0.push({ t: '食事', lines: aiMeal(inC0, inP0, wk0 ? '今週' : '今月', wk0 ? '前週' : '前月') });
    return out0;
  }
  const r = anRanges(), vol = volByDay(), wk = anPeriod === 'week';
  const inCur = wk ? (d => d >= r.ws && d <= r.we) : (d => d.slice(0, 7) === r.ym);
  const inPrev = wk ? (d => d >= r.pws && d <= r.pwe) : (d => d.slice(0, 7) === r.pym);
  const cur = trainIn(vol, inCur, viewDef().days), prev = trainIn(vol, inPrev, viewDef().days), cc = cardioIn(inCur), cp = cardioIn(inPrev);
  const P = wk ? '今週' : '今月', PP = wk ? '前週' : '前月';
  const secs = [];
  const sum = [];
  const active = !(cur.days === 0 && cc.min === 0 && !hiitDays.some(x => inCur(x.d)));
  if (!active) {
    sum.push(P + 'はまだ記録がありません。最初の1回を記録すると分析が始まります。');
  } else if (cur.days === 0 && cc.min === 0) {
    sum.push(P + 'はHIITのみ実施しています。');
  } else {
    let s1 = P + 'はトレ' + cur.days + '日・総負荷' + nf(cur.vol) + 'kg。';
    if (prev.vol > 0) { const pc = Math.round((cur.vol - prev.vol) / prev.vol * 100); s1 += PP + '比 ' + (pc >= 0 ? '+' : '') + pc + '%。'; }
    else if (cur.vol > 0) s1 += PP + 'の記録はないため、比較は次回から。';
    sum.push(s1);
    let bd = null, bv = -1;
    Object.keys(vol).forEach(d => { if (inCur(d) && vol[d] > bv) { bv = vol[d]; bd = d; } });
    if (bd) sum.push((cur.days > 1 ? 'ベストデーは' : '実施日は') + fmtD(bd) + '（総負荷' + nf(Math.round(bv)) + 'kg）。');
  }
  secs.push({ t: '期間サマリー', lines: sum });
  if (active) {
    if (cur.days > 0) {
      const parts = viewDef().analysisDays.map(t => ({ t: t, d: cur.by[t].days })); /* バランスを見る日の列は見ている分割の定義から引く */
      const zeros = parts.filter(x => x.d === 0).map(x => x.t);
      const mx = parts.reduce((a, b) => b.d > a.d ? b : a, parts[0]);
      const mn = parts.reduce((a, b) => b.d < a.d ? b : a, parts[0]);
      const bl = [];
      if (zeros.length && zeros.length < parts.length) {
        bl.push('部位バランス：' + zeros.map(dayLabel).join('・') + 'は' + P + 'まだ実施なし。最多は' + dayLabel(mx.t) + '（' + mx.d + '日）。');
        bl.push('次に' + dayLabel(zeros[0]) + 'を入れると全体のバランスが整います。');
      } else if (mx.d === mn.d) bl.push('部位バランス：' + parts.map(x => dayLabel(x.t)).join('・') + 'を均等に回せています。');
      else bl.push('部位バランス：' + dayLabel(mx.t) + 'が最多（' + mx.d + '日）、' + dayLabel(mn.t) + 'が最少（' + mn.d + '日）。');
      secs.push({ t: '部位バランス', lines: bl });
    }
    const cl = [];
    if (cc.min > 0) {
      const cDays = new Set(cardios.filter(c => inCur(c.dateStr)).map(c => c.dateStr)).size;
      let s3 = '有酸素は合計' + nf(cc.min) + '分（約' + nf(cc.kcal) + 'kcal）・実施' + cDays + '日、1回平均' + Math.round(cc.min / Math.max(1, cDays)) + '分。';
      if (cp.min > 0) { const df = cc.min - cp.min; s3 += PP + '比 ' + (df >= 0 ? '+' : '') + df + '分。'; }
      cl.push(s3);
    } else {
      cl.push('有酸素は' + P + 'まだ実施なし。');
    }
    secs.push({ t: '有酸素', lines: cl });
    const mv = aiMoves(inCur, P, wk);
    if (mv.length) secs.push({ t: '種目の動き', lines: mv });
    const hl = aiHighlights(inCur, wk ? r.ws : r.ms);
    if (hl.length) secs.push({ t: 'ハイライト', lines: hl });
  }
  const hi = aiHiit(inCur, inPrev, P, PP);
  if (hi.length) secs.push({ t: 'HIIT', lines: hi });
  const bd = aiBody();
  if (bd.length) secs.push({ t: '身体・栄養', lines: bd });
  secs.push({ t: '食事', lines: aiMeal(inCur, inPrev, P, PP) });
  const tt = aiTotals();
  if (tt.length) secs.push({ t: '通算・節目', lines: tt });
  return secs;
}
function aiPageHtml() {
  const r = anRanges(), wk = anPeriod === 'week';
  const cf = aiConfidence();
  const confHtml = cf ? '<div class="ai-conf">データ量<span class="ai-conf-b">' + cf.lv + '</span><span>記録' + cf.days + '日分をもとに判定</span></div>' : '';
  const range = wk ? fmtD(r.ws) + '〜' + fmtD(r.we) : fmtD(r.ms) + '〜' + fmtD(r.me);
  return '<div class="dt-head"><div class="dt-ttl"><span class="pg-h">AI</span><span class="pg-sub">（' + (wk ? '週間' : '月間') + ' ' + range + '）</span>' + helpBtn('ai') + '</div>' +
    '<button type="button" class="dt-x" data-ai="close" aria-label="閉じる">✕</button></div>' +
    '<div class="dt-body">' + viewNoteHtml() + '<div class="ai-per">' +
    ['week', 'month'].map(p => '<button type="button" class="gr-btn' + (anPeriod === p ? ' on' : '') + '" data-ai="per" data-p="' + p + '">' + (p === 'week' ? '週間' : '月間') + '</button>').join('') + '</div>' + confHtml +
    aiReport().map(s => (s.t ? '<div class="dt-sec">' + s.t + '</div>' : '') + '<div class="ai-card">' + s.lines.map(t => '<div class="ai-line"><span class="ai-dot">◆</span><span>' + t + '</span></div>').join('') + '</div>').join('') +
    '<div class="ai-note">この分析は端末内の記録だけから自動生成しています（外部AI・通信は使っていません）。</div></div>';
}
window.openAiAnalysis = function () {
  openLayer('ai', () => !aiEl && !detailEl && !sheetEl && !editorOpen(), () => {
    if (achEl) removeAch(); /* プロフィールからも開けるよう身体ページと同じ作りに */
    aiEl = document.createElement('div');
    aiEl.id = 'aiPage';
    aiEl.setAttribute('role', 'dialog');
    aiEl.setAttribute('aria-modal', 'true');
    aiEl.addEventListener('click', onAiClick);
    document.body.appendChild(aiEl);
    return () => { aiEl.innerHTML = aiPageHtml(); };
  });
}
function removeAiPage() {
  if (!aiEl) return;
  aiEl.remove();
  aiEl = null;
}
function leaveAiPage() {
  if (!aiEl) return;
  removeAiPage();
  leaveLayer();
}
function onAiClick(e) {
  if (e.target.closest('.pg-help')) return; /* ヘルプは見出し行の中にあるが、ページは閉じない */
  const b = e.target.closest('[data-ai]');
  if (b && b.dataset.ai === 'close') { leaveAiPage(); return; }
  if (b && b.dataset.ai === 'per') {
    const p = b.dataset.p;
    if ((p === 'week' || p === 'month') && p !== anPeriod) { anPeriod = p; aiEl.innerHTML = aiPageHtml(); paintAnCard(); }
    return;
  }
  if (e.target === aiEl || e.target.classList.contains('dt-body') || e.target.closest('.dt-ttl')) leaveAiPage();
}
let achEl = null; /* 実績ページ（全画面） */
function openAchievements() {
  openLayer('ach', () => !achEl && !detailEl && !sheetEl && !editorOpen(), () => {
    achEl = document.createElement('div');
    achEl.id = 'achPage';
    achEl.setAttribute('role', 'dialog');
    achEl.setAttribute('aria-modal', 'true');
    achEl.addEventListener('click', onAchClick);
    document.body.appendChild(achEl);
    return () => {
      const cats = achievements(), gotN = achGotCount(cats), seen = achSeenGet();
      const newN = (seen === null || gotN < seen) ? 0 : gotN - seen;
      achNewSnapshot = newN > 0 ? achNewNames(cats, newN) : new Set();
      achEl.innerHTML = achPageHtml();
      achSeenSet(gotN);
    };
  });
}
function removeAch() {
  if (!achEl) return;
  achEl.remove();
  achEl = null;
  achNewSnapshot = null;
}
function leaveAch() {
  if (!achEl) return;
  removeAch();
  leaveLayer();
}
function onAchClick(e) {
  if (e.target.closest('.pg-help')) return; /* ヘルプは見出し行の中にあるが、ページは閉じない */
  if (e.target.closest('[data-ach="body"]')) { openBodyPage(); return; }
  if (e.target.closest('[data-ach="gcard"]')) { pickShareCard(); return; }
  if (e.target.closest('[data-ach="close"]')) { leaveAch(); return; }
  if (e.target === achEl || e.target.classList.contains('dt-body') || e.target.closest('.dt-ttl')) leaveAch();
}
/* ===== トップページ（玄関）と共通ページ（設定／食事／種目の編集） =====
   起動はトップ（カレンダー＋筋トレ・食事・設定の入口）。筋トレ側は今まで通り下タブで動き、
   トップへは下タブの「トップ」で戻る。共通ページは他の全画面ページと同じ履歴レイヤー（戻るで閉じる） */
let setEl = null, mealEl = null, editEl = null, fitEntered = false;
/* トップの栄養枠の中身（v425で対比表示に）：合計と実TDEEを同じ32pxで横並びにし、
   結論行は目標までの残り（超過時は「○kcal多い」、赤くしない）。水分行は呼び出し側。
   実TDEEが出せない時・信頼度が低い時・提案が無い時は従来の文言と扱いのまま。
   計算は mealDayKcal／mealDayPfc／bodyCalc／realTdeeCalc／tdeeProposal のままで変えない */
function topNutritionHtml(d) {
  const tk = mealDayKcal(d);
  const s = mealDayPfc(d); /* PFCは入力済み分だけ合計し、未入力は赤注記で示す（v381） */
  const bc = bodyCalc();
  const r = realTdeeCalc();
  const prop = r.ok ? tdeeProposal(r, bc) : null;
  const bar = (v, t) => '<div class="ml-bar"><i style="width:' + (t > 0 ? Math.min(100, v / t * 100) : 0) + '%"></i></div>';
  const pf1 = (lb, has, v, t) => '<div class="ml-pf1"><span>' + lb + '</span>' + bar(v, t) + '<b>' + (has ? mlFmt1(v) : '—') + '/' + t + 'g</b></div>';
  const diff = bc ? bc.kcal - tk : 0;
  const concl = !bc ? '' : diff > 0 ? '目標' + mlFmt(bc.kcal) + 'kcalまであと' + mlFmt(diff) + 'kcal'
    : diff < 0 ? '目標' + mlFmt(bc.kcal) + 'kcalより' + mlFmt(-diff) + 'kcal多い'
    : '目標' + mlFmt(bc.kcal) + 'kcalちょうど';
  const propHtml = !prop ? '' : prop.same
    ? '<span class="rt-prop">今の目標のままでOK</span>'
    : '<span class="rt-prop">提案 <b>' + nf(prop.proposal) + 'kcal</b></span>';
  const rightNum = r.ok
    ? '<div class="rt-num"><span class="rt-approx">約</span> <b>' + nf(r.tdee) + '</b> <span>kcal</span></div>'
    : '<div class="rt-num rt-none">まだ出せません</div>';
  const sub = r.ok
    ? '<div class="rt-sub rt-subrow tc-sub"><span>信頼度 ' + r.conf + (r.conf === '低' ? '（参考値）' : '') +
      '・食事' + r.mealN + '日／体重' + r.weightN + '件</span>' + propHtml + '</div>'
    : '<div class="rt-sub tc-sub">' + (r.outOfRange ? '記録の確認が必要です' : r.missing.join('・')) + '</div>';
  /* 案内は必要な時だけ（v384）：途切れ・古さがある時は区切り直しの場所を教え、
     区切り直し済みでまだ出せない時はその理由を出す */
  let note = '';
  if (r.ok && (r.gap || (r.stale !== null && r.stale >= 7))) {
    note = '<div class="rt-note">' + (r.gap
      ? '記録が途切れています。根拠から区切り直せます。'
      : '記録が古くなっています。根拠から区切り直せます。') + '</div>';
  } else if (!r.ok && r.from) {
    note = '<div class="rt-note">' + fmtD(r.from) + 'から区切り直し済みです。記録がそろうとここに出ます。</div>';
  } else if (!r.ok) {
    note = '<div class="rt-note">あなたの記録から出すため、昨日までの42日の記録がそろうと、ここに内訳が出ます。</div>';
  }
  /* 根拠は出せない時も常に出す（v384）：区切り直し・取り消しの導線を根拠の中に置くため */
  return '<div class="tc-grid"><div class="tc-lb">合計</div>' +
    '<div class="tc-lb"><span>実TDEE</span><button type="button" class="rt-basis" onclick="event.stopPropagation();showRealTdeeBasis()">根拠 ›</button></div>' +
    '<div class="tc-num ml-kcal"><b>' + mlFmt(tk) + '</b> kcal</div>' +
    '<div class="tc-num">' + rightNum + '</div></div>' +
    (bc ? '<div class="tc-concl"><span>' + concl + '</span>' + pfcNoteHtml(s, '') + '</div>' + bar(tk, bc.kcal) +
      '<div class="ml-pfc1">' + pf1('P', s.hasP, s.p, bc.pG) + pf1('F', s.hasF, s.f, bc.fG) + pf1('C', s.hasC, s.c, bc.cG) + '</div>'
      : '<div class="ml-note">身体データ（プロフィール内）で体重を入れると、目標と比べて表示します' + pfcNoteHtml(s) + '</div>') +
    sub + note;
}
/* 完遂朱印（トップの「今日の部位」へ移動。部位の右に置き、1行目・2行目にまたがる大きさにする。出す条件は今までと同じ「今日のメニューを全完了したときだけ」） */
const TT_MEDAL_HTML = '<span class="hm-medal tt-medal"><span class="seal" role="img" aria-label="今日のメニュー全完了"></span><span class="hm-medal-lb">完遂</span></span>';
/* トップ3カードのタップ：まず白い光漏れ（.top-pressed）を見せてから、少し遅らせて本来の動作へ。
   即座に切り替えると :active のグローが見える前に画面が消えてしまうため（v274）。
   遅延中の再タップは無視して二重遷移・二重ダイアログを防ぐ。矢印（部位切替）は対象外で即時。 */
let topCardBusy = false;
window.topCardGo = function (kind, ev) {
  if (ev && ev.type === 'keydown') {
    if (ev.key !== 'Enter' && ev.key !== ' ') return;
    ev.preventDefault();
  }
  if (ev && ev.target && ev.target.closest && ev.target.closest('.tt-arrow, .tt-rest')) return; /* 矢印は部位切替専用、「休息日」はマーク専用（遅延・遷移・発光なし） */
  if (topCardBusy) return;
  topCardBusy = true;
  const card = document.getElementById({ split: 'topViewSplit', today: 'topToday', meal: 'topMeal', graph: 'topGraph', recovery: 'topRecovery' }[kind]);
  if (card) { card.classList.remove('no-glow'); card.classList.add('top-pressed'); } /* 矢印押下の no-glow が残っていてもカードタップでは光らせる */
  setTimeout(() => {
    if (card) card.classList.remove('top-pressed'); /* 遷移・ダイアログの前に外す（戻った時に光りっぱなしにしない） */
    topCardBusy = false;
    if (kind === 'split') pickViewSplit();
    else if (kind === 'today') enterFitness();
    else if (kind === 'graph') openGraphPage();
    else if (kind === 'recovery') openRecPage();
    else enterMealMode();
  }, 230);
};
/* トップの枠見出し（v418）：fieldset の legend を枠の上辺の真ん中に食い込ませる原生の切り方。
   背景色の patch で枠線を隠さないので、背景の上でも継ぎ目が出ない。
   操作（切替・休息日・開く・週送り）は見出しの横に並べる。legend は fieldset の最初の子でないと効かない */
function topLegendHtml(title, actsHtml, titleCls) {
  return '<legend class="top-legend"><span class="' + (titleCls || 'mh-h') + '">' + title + '</span>' + (actsHtml || '') + '</legend>';
}
/* サプリ残量の警告（旧・体重/睡眠/疲労度カードの最上段。v319でカード廃止に伴い回復量の上へ。
   v418で回復量が枠になったため、警告は枠の外・上（#topStockWarn）に出す） */
function stockWarnHtml() {
  const warns = [];
  if (typeof stockStore !== 'undefined' && Array.isArray(stockStore)) {
    stockStore.forEach(it => {
      if (!it) return;
      const c = stockCalc(it);
      if (c.remain <= 0) warns.push(escapeHtml(String(it.name || '')) + ' なくなった');
      else if (c.daysLeft <= 14) warns.push(escapeHtml(String(it.name || '')) + ' 残りあと' + c.daysLeft + '日分');
    });
  }
  return warns.length ? '<div class="tc-warn">' + warns.join('・') + '</div>' : '';
}
/* トップの回復量セクション（v319、v418で枠＋legend見出し）：睡眠・疲労の表示は v418 で外した
   （記録・保存はそのまま。年明けの分析用）。円グラフは recoveryHtml */
function topRecoveryHtml() {
  return topLegendHtml('回復量', '<span class="top-act">開く ›</span>') + viewNoteHtml() + recoveryHtml();
}
/* トップの体重・摂取kcal推移セクション（v319、v418で枠＋legend見出しに週送りを添える）：
   平均kcalと凡例を同じ行に */
function topGraphHtml() {
  const st = mhStats(mhDays()), pv = mhStats(mhPrevDays());
  const kStat = st.k === null ? '<span></span>' : '<span class="combo-stat">平均 ' + nf(st.k) + 'kcal' + mhDiff(st.k, pv.k, v => Math.round(v)) + '</span>';
  return topLegendHtml('体重・摂取kcal推移', '<span class="mh-spans">' + mhPagerBtns() + '</span><span class="top-act">開く ›</span>') +
    '<div class="combo-stats">' + kStat + comboLegendHtml() + '</div>' + comboGraphHtml();
}
/* 初回案内カード（v385）：トレ・有酸素・食事・体重の記録が全部ゼロの間だけトップ最上部に出す。
   どれか1つでも記録が入れば消える。ホーム画面から開いている時は出さない（追加済みのため）。
   本文は HELP_PAGES.start が正本で、設定のヘルプ目次の一番上にも同じものが並ぶ */
function startGuideOn() {
  const standalone = (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) || navigator.standalone === true;
  if (standalone) return false;
  if (workouts.length || cardios.length || weightData.length) return false;
  const days = (mealStore && mealStore.days) || {};
  return !Object.keys(days).some(d => Array.isArray(days[d]) && days[d].length);
}
function paintTopStart() {
  const el = document.getElementById('topStart');
  if (!el) return;
  el.innerHTML = startGuideOn()
    ? '<button type="button" class="top-start" aria-label="はじめに：ホーム画面への追加とヘルプの場所を開く" onclick="showHelp(\'start\')">' +
      '<span><span class="top-start-h">はじめに</span><span class="top-start-t">ホーム画面への追加とヘルプの場所</span></span>' +
      '<span class="top-start-act">開く ›</span></button>'
    : '';
}
/* フォーム説明行（v407／v442）：トレ記録0件の間は種目名と重量の案内＋ダンベルの決まり、記録が入ればダンベルの決まりだけを常時出す（種目名では判定しない） */
function paintWorkoutCap() {
  const el = document.getElementById('workoutFormCap');
  if (!el) return;
  el.textContent = workouts.length === 0
    ? '種目名を入れて、下の行に重量と回数を入れてください。ダンベルは片側（1個）の重さで記録します。'
    : 'ダンベルは片側（1個）の重さで記録します';
}
function renderTop() {
  const frame = document.getElementById('topSplitToday');
  if (!frame) return;
  paintTopStart(); /* 初回案内カード（v385）：記録が入ればここで消える */
  paintWorkoutCap(); /* 初回案内（v407） */
  ensureMenu();
  /* 今日の部位は見る分割に追従させる（見る＝使うの間は従来どおり使う分割の今日）。ここは表示だけで、記録は使う分割のまま */
  const viewing = viewSplitId !== splitId;
  const type = viewing ? todayTypeForView(viewSplitId) : todayType(true), names = menuData[menuKey(viewSplitId, type)].on, today = dstr(new Date()); /* 表示している分割のメニューで数える（見る＝使うの間は viewSplitId＝splitId） */
  const doneN = names.filter(n => workouts.some(w => w.dateStr === today && w.name.trim() === n)).length;
  const TT_SUB = viewDef().sub; /* 部位の説明文も表示している分割の定義から引く（見る＝使うの時は splitDef と同じ。OTHER は両分割とも「その他」＝なんでもいいカテゴリ） */
  const allDone = names.length > 0 && doneN === names.length;
  /* 今日の部位を矢印で切り替える入口。出すのは「見るモードでなく、今日トレーニング記録が無い」時だけ
     （有酸素・HIIT のみの日は出す。記録後の付け替えは従来通りカレンダーの日シートから）。
     セクション自体がボタン（enterFitness）なので、矢印は span にして伝播を止める（button の入れ子にしない）。
     出さない時も空きを残して部位名の位置を跳ねさせない */
  const arrowsOn = !viewing && !workouts.some(w => w.dateStr === today);
  /* 休息日（v375）：見出し行の真ん中に「休息日」ボタン。今日が休息日の間は大きい表示を「休息日」にし、
     小さい表示で止まっている部位（次は○○）を見せる。部位そのものは進めない（todayType は変えない）。
     トレ・HIIT記録がある日は付けられないので無効表示。付いているマークは外せる */
  const restMarked = !!restDays[today];
  const restToday = dayKind(today) === 'rest';
  const restCan = restMarked || dayKind(today) !== 'train';
  const restHtml = restCan
    ? '<span class="tt-rest' + (restMarked ? ' on' : '') + '" role="button" aria-pressed="' + restMarked + '" aria-label="' + (restMarked ? '今日の休息日の記録を取り消す' : '今日を休息日として記録する') + '" onpointerdown="event.stopPropagation();document.getElementById(\'topToday\').classList.add(\'no-glow\')" onpointerup="document.getElementById(\'topToday\').classList.remove(\'no-glow\')" onpointercancel="document.getElementById(\'topToday\').classList.remove(\'no-glow\')" onpointerleave="document.getElementById(\'topToday\').classList.remove(\'no-glow\')" onclick="event.stopPropagation();toggleRestDay(\'' + today + '\')">休息日</span>'
    : '<span class="tt-rest tt-rest-off" aria-hidden="true">休息日</span>';
  /* 矢印は常設（v305）。効かない時は薄表示で、押してもカード側の入口として働く */
  const arrowHtml = (dir, cls, label, glyph) => arrowsOn
    ? '<span class="tt-arrow ' + cls + '" role="button" aria-label="' + label + '" onpointerdown="event.stopPropagation();document.getElementById(\'topToday\').classList.add(\'no-glow\')" onpointerup="document.getElementById(\'topToday\').classList.remove(\'no-glow\')" onpointercancel="document.getElementById(\'topToday\').classList.remove(\'no-glow\')" onpointerleave="document.getElementById(\'topToday\').classList.remove(\'no-glow\')" onclick="event.stopPropagation();shiftTodayType(' + dir + ')">' + glyph + '</span>'
    : '<span class="tt-arrow ' + cls + ' tt-arrow-off" aria-hidden="true">' + glyph + '</span>';
  /* 進捗「○/○ 種目完了」は部位の説明文（例：胸・肩・三頭）の右に出す（見出し行の右端に進捗と完遂朱印が並ぶとゴチャゴチャするため）。
     全部完了したら進捗は消えて、同じ場所に完遂朱印が出る。
     メニューが空の時の入力の案内は、部位名と説明文の長さで横に付いたり折り返したりしないよう、
     どの分割でも必ず部位＋説明の下の行（グリッドの3行目）に置く */
  frame.innerHTML = topLegendHtml('現在の分割・今日の部位', restHtml + '<span class="top-act" role="button" aria-label="表示する分割を切り替える" onclick="event.stopPropagation();topCardGo(\'split\',event)">切替 ⇄</span><span class="top-act tt-act">開く ›</span>') +
    '<div class="ts-cells"><div id="topViewSplit" role="button" tabindex="0" aria-label="表示する分割を切り替える" onclick="topCardGo(\'split\',event)" onkeydown="topCardGo(\'split\',event)">' + viewSplitHtml() + '</div>' +
    '<div id="topToday" role="button" tabindex="0" aria-label="トレーニングページを開く" onclick="topCardGo(\'today\',event)" onkeydown="topCardGo(\'today\',event)"><span class="tt-grid">' +
    arrowHtml(-1, 'tt-arrow-prev', '前の部位へ', '‹') +
    '<span class="tt-main"><span class="tt-part">' + (restToday ? '休息日' : (viewDef().labels && viewDef().labels[type] || dayLabelBr(type))) + '</span><span class="tt-sub">' + (restToday ? '次は' + (viewDef().labels && viewDef().labels[type] || dayLabel(type)) : (TT_SUB[type] || '')) + '</span>' +
    (names.length && !allDone && !restToday ? '<span class="tt-prog">' + doneN + '/' + names.length + ' 種目完了</span>' : '') + '</span>' +
    (allDone && !restToday ? TT_MEDAL_HTML : '') +
    arrowHtml(1, 'tt-arrow-next', '次の部位へ', '›') +
    (names.length || restToday ? '' : '<span class="tt-prog tt-prog-empty">種目を入力してください</span>') + '</span></div></div>' +
    '<div class="ts-rot" aria-hidden="true">' + viewDef().days.map(t => '<span class="ts-rot-day' + (t === type ? ' cur' : '') + '">' + (DAY_LINE_LABEL[t] || t) + '</span>').join('<span class="ts-rot-arrow"> → </span>') + '</div>'; /* 回し方（v422）：今日の部位だけ金。反応なし */
  const sw = document.getElementById('topStockWarn');
  if (sw) sw.innerHTML = stockWarnHtml(); /* サプリ残量の警告は回復量の枠の外・上（v418） */
  const tr = document.getElementById('topRecovery');
  if (tr) tr.innerHTML = topRecoveryHtml();
  const tg = document.getElementById('topGraph');
  if (tg) tg.innerHTML = topGraphHtml();
  const pb = document.getElementById('topProfBadge');
  if (pb) { const nn = achNewCount(achievements()); pb.textContent = nn > 0 ? '＋' + nn : ''; pb.style.display = nn > 0 ? '' : 'none'; }
  const tm = document.getElementById('topMeal');
  if (tm) tm.innerHTML = topLegendHtml('今日の栄養摂取', '<span class="top-act">開く ›</span>') + waterHtml() + topNutritionHtml(dstr(new Date())); /* 水分量はトップへ移動。合計と実TDEEは対比表示（v425） */
}
function enterTop() {
  calResetWeek(); /* トップを開き直したら必ず1週間表示から（v319） */
  homeOpen = null; /* トップへ出たらホームの種目アコーディオンも閉じる（v413。別ページ経由と揃える） */
  exitMealMode();
  override = null; /* トップへ戻ったら部位の閲覧切替を今日に戻す */
  closePad();
  Object.keys(TABS).forEach(k => { const el = document.getElementById(TABS[k]); if (el) el.classList.add('hidden'); });
  document.querySelectorAll('#bottomNav button').forEach(b => b.classList.remove('on'));
  const tp = document.getElementById('topPage');
  if (tp) { tp.classList.remove('hidden'); tp.classList.remove('view-in'); void tp.offsetWidth; tp.classList.add('view-in'); }
  const tn = document.getElementById('topNav');
  if (tn) { tn.classList.remove('hidden'); tn.querySelectorAll('button').forEach(b => b.classList.remove('on')); }
  topOpenPage = ''; syncTopNav(); /* トップではカレンダーが光る */
  document.body.classList.add('at-top');
  requestRender({ view: 'calendar' });
  window.scrollTo(0, 0);
}
window.enterTop = enterTop;
/* フィットネス側の中央の丸：軽く振動してからトップ（カレンダー）へ */
window.navHome = function () { try { navigator.vibrate && navigator.vibrate(10); } catch (e) {} enterTop(); };
/* トップの下バー：カレンダーへ直接戻る（開いているページを全部閉じる） */
window.goCalendar = function () {
  calResetWeek();
  removeBodyPage(); removeMealPage(); removeAch(); removeSetPage(); removeHubPage(); removeAiPage();
  topOpenPage = '';
  try { history.replaceState({}, ''); } catch (e) {}
  document.body.classList.remove('gate-switch');
  syncTopNav();
};
/* トップの下バー：押した瞬間に光を移し、そのまま移動する（鍛錬側の下タブと同じ速さ） */
window.gateGo = function (btn, fn) {
  if (btn) {
    if (btn.classList.contains('on')) return;
    const tn = document.getElementById('topNav');
    if (tn) tn.querySelectorAll('button').forEach(b => b.classList.remove('on')); /* 光は押した瞬間に移す（鍛錬側の下タブと同じ） */
    btn.classList.add('on');
    if (btn.classList.contains('nav-c')) { try { navigator.vibrate && navigator.vibrate(10); } catch (e) {} } /* 中央の丸：戻った感触 */
  }
  (() => {
    document.body.classList.add('gate-switch'); /* バーからの切替では出現アニメを止める。外すのはトップに戻ったときだけ（途中で外すとアニメが再始動して透ける） */
    const bMeal = mealEl, bAch = achEl, bSet = setEl, bHub = hubEl, bAi = aiEl;
    const before = bMeal ? 'meal' : bAch ? 'ach' : bSet ? 'set' : bHub ? 'hub' : bAi ? 'ai' : '';
    try { fn(); } catch (e) { console.log(e); }
    const whichNow = () => {
      const tp = document.getElementById('topPage');
      if (tp && tp.classList.contains('hidden')) return ''; /* 鍛錬（フィットネス側）へ出た */
      if (mealEl && mealEl !== bMeal) return 'meal';
      if (achEl && achEl !== bAch) return 'ach';
      if (setEl && setEl !== bSet) return 'set';
      if (hubEl && hubEl !== bHub) return 'hub';
      if (aiEl && aiEl !== bAi) return 'ai';
      return before;
    };
    const dropBefore = () => {
      if (before === 'meal') removeMealPage(); else if (before === 'ach') removeAch(); else if (before === 'hub') removeHubPage(); else if (before === 'ai') removeAiPage(); else removeSetPage();
      if (bodyEl) removeBodyPage();
    };
    const now = whichNow();
    if (before && before !== now) {
      /* 新しいページが実際に描かれてから前のページを消す（間にカレンダーを挟まない） */
      requestAnimationFrame(() => requestAnimationFrame(() => { dropBefore(); syncTopNav(); }));
      if (!now) { try { history.replaceState({}, ''); } catch (e) {} } /* 鍛錬へ出たときは重なりの印も消す */
    } else if (before) {
      /* 開く処理が完了待ちに回った場合の保険：少し待ってから残っていたら消す */
      setTimeout(() => { if (whichNow() !== before) { dropBefore(); syncTopNav(); } }, 700);
    }
    syncTopNav();
  })();
};
window.enterFitness = function () {
  exitMealMode();
  document.body.classList.remove('gate-switch');
  const tp = document.getElementById('topPage');
  if (tp) tp.classList.add('hidden');
  const tn = document.getElementById('topNav');
  if (tn) tn.classList.add('hidden');
  document.body.classList.remove('at-top');
  if (!fitEntered) { fitEntered = true; showTab('home', { w: true, c: true }); }
  else showTab('home');
};
window.openAchievements = openAchievements;
window.openBodyPage = openBodyPage;
window.openSetPage = function () {
  openLayer('set', () => !setEl && !detailEl && !sheetEl && !editorOpen(), () => {
    setEl = document.getElementById('setPage');
    setEl.hidden = false;
    const sc = setEl.querySelector('.dt-body'); if (sc) sc.scrollTop = 0; /* 設定は開くたび先頭から（v385：隠して残す作りなので前回の位置が残る） */
    return () => { safe(paintDataUsage); safe(paintSnapshots); };
  });
};
function removeSetPage() { if (!setEl) return; setEl.hidden = true; setEl = null; }
window.leaveSetPage = function () { if (!setEl) return; removeSetPage(); leaveLayer(); };
window.openMealPage = function (d0) { enterMealMode('record', d0); };
window.openSuppPage = function (d0) { enterMealMode('supp', d0); };
/* ===== 食事モード（トップのカロリー枠から入る。ホーム／食事／サプリの3タブ＋専用下バー） ===== */
let mealMode = false;
let mealCurTab = 'home';
function hideMealEl() {
  if (mealEl) { mealEl.hidden = true; mealEl = null; }
  mealAcc = { e: -1, p: -1, pm: '' };
  mealEditPreset = -1;
  mealRecipeOpen = -1; mealEditRecipe = -1; mealRecipeWork = null; mealNewRecipe = null;
}
window.mealTab = function (tab, d0) {
  if (tab !== 'home') { hubAcc = { meal: false, supp: false }; hubMealHistOpen = ''; hubMealEntOpen = -1; hubPAcc = { m: -1, s: -1 }; hubRecipeOpen = -1; hubRecipeGram = ''; } /* ホームを離れたら一覧アコーディオンは閉じる（v328） */
  if (mealCurTab === 'record' && tab !== 'record') mealResetMode();
  if (mealCurTab === 'supp' && tab !== 'supp') { suppResetMode(); stockOpen = false; stockEdit = -1; }
  if (tab !== 'supp' && mealCurTab !== 'supp') { stockOpen = false; stockEdit = -1; } /* サプリ以外へ移ったら残量チェッカーを閉じる */
  mealCurTab = tab;
  const mn = document.getElementById('mealNav');
  if (mn) mn.querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.m === tab));
  const home = document.getElementById('mealHomeTab'), supp = document.getElementById('mealSuppTab'), sum = document.getElementById('mealSumTab');
  if (tab === 'record') {
    if (home) home.hidden = true;
    if (supp) supp.hidden = true;
    if (sum) sum.hidden = true;
    mealEl = document.getElementById('mealPage');
    mealEl.hidden = false;
    mealDate = d0 || dstr(new Date());
    mealEditEntry = null;
    mealAcc = { e: -1, p: -1, pm: '' };
    mealHistDays = 5; /* ページに入るたび、履歴の表示日数は初期（5日）に戻す（描画より前に戻す） */
    safe(renderMeal);
    const mb = document.getElementById('mealBody'); if (mb) mb.scrollTop = 0; /* 食事ページは中の箱（#mealBody）がスクロールするので、先頭に戻す */
  } else if (tab === 'supp') {
    hideMealEl();
    if (home) home.hidden = true;
    if (sum) sum.hidden = true;
    if (supp) supp.hidden = false;
    suppDate = d0 || dstr(new Date());
    suppEditEntry = null;
    suppAcc = { e: -1, p: -1, pm: '' };
    suppHistDays = 5; /* ページに入るたび、履歴の表示日数は初期（5日）に戻す（描画より前に戻す） */
    safe(renderSupp);
  } else if (tab === 'summary') {
    hideMealEl();
    if (home) home.hidden = true;
    if (supp) supp.hidden = true;
    if (sum) sum.hidden = false;
    safe(renderMealHome);
  } else {
    hideMealEl();
    if (home) home.hidden = tab !== 'home';
    if (supp) supp.hidden = true;
    if (sum) sum.hidden = true;
    if (tab === 'home') { sleepDate = dstr(new Date()); safe(renderHub); } /* 入力は食事ホームの中へ */
  }
  window.scrollTo(0, 0);
};
/* 回復表示：行は見ている分割の日のみ。回復目安（h）は見ている分割の定義（recH）から引き、振り分けはラベルの完全一致
   （従来の「PUSH/PULL/LEGS 以外は OTHER へ」振り分けは廃止。PPL を見ている時・PPL のみの記録では従来と一致する）
   形は全分割で統一（v360）：円の中は部位名＋％、ステータス（○時間／回復済）は円の下。
   円が3個以下（Full Body・Upper-Lower）は中央寄せ（.rc-center）。4個・5個は両端合わせのまま */
const REC_LABEL = { FULL: 'FULL', UPPER: 'Upper', LOWER: 'Lower', CHEST: 'Chest', BACK: 'Back', LEG: 'Legs', SHOULDER: 'Shoulder & Arms' };
const recLabel = t => REC_LABEL[t] || t;
/* 回復計算の共通化（v443）：トップの円と回復量詳細は同じ結果を読む（画面で数字が食い違わないため）。
   式は従来どおり：前回実施日の21:00起点、％＝min(100, floor(経過÷目安×100))、あと＝max(0, ceil(目安−経過))。
   記録が無い日は last/pct/remain/elapsed が null（「未実施」。従来の100%・回復済表示は廃止） */
function recoveryCalc() {
  const vd = viewDef();
  return vd.days.map(t => {
    let last = null;
    workouts.forEach(w => {
      if (pplOf(w.dateStr) === t && (!last || w.dateStr > last)) last = w.dateStr;
    });
    const recH = vd.recH[t];
    if (!last) return { type: t, last: null, pct: null, remain: null, elapsed: null, recH: recH, eta: null };
    const start = new Date(last + 'T21:00:00').getTime();
    const elapsed = Math.max(0, (Date.now() - start) / 3600000); /* 実施日の21:00起点（目安） */
    return { type: t, last: last, pct: Math.min(100, Math.floor(elapsed / recH * 100)),
      remain: Math.max(0, Math.ceil(recH - elapsed)), elapsed: elapsed, recH: recH,
      eta: new Date(start + recH * 3600000) };
  });
}
function recoveryHtml() {
  const vd = viewDef();
  const LB = { FULL: 'FULL', UPPER: 'Upper', LOWER: 'Lower', CHEST: 'Chest', BACK: 'Back', LEG: 'Legs' };
  const C = 2 * Math.PI * 26; /* 円周（r=26） */
  const cells = recoveryCalc().map((r, i) => {
    const t = r.type, pct = r.pct;
    const stTxt = pct === null ? '未実施' : (pct >= 100 ? '回復済' : r.remain + '時間');
    const pctTxt = pct === null ? '—' : pct + '%';
    const gid = 'rcg' + i;
    let inner;
    if (t === 'SHOULDER') {
      inner = '<text x="32" y="25" text-anchor="middle" font-size="9.5" font-weight="700" textLength="42" lengthAdjust="spacingAndGlyphs" fill="#dcc28a">Shoulder</text>' +
        '<text x="32" y="37" text-anchor="middle" font-size="9.5" font-weight="700" fill="#dcc28a">&amp; Arms</text>' +
        '<text x="32" y="52" text-anchor="middle" font-size="13" fill="#dcc28a">' + pctTxt + '</text>';
    } else {
      inner = '<text x="32" y="29" text-anchor="middle" font-size="11" font-weight="700" fill="#dcc28a">' + (LB[t] || t) + '</text>' +
        '<text x="32" y="46" text-anchor="middle" font-size="14" fill="#dcc28a">' + pctTxt + '</text>';
    }
    return '<div class="rc-cell"><svg class="rc-circ" viewBox="0 0 64 64" width="64" height="64" role="img" aria-label="' + (LB[t] || t) + ' ' + (pct === null ? '未実施' : pct + '% ' + stTxt) + '">' +
      '<defs><linearGradient id="' + gid + '" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ffffff"/><stop offset="1" stop-color="#8f8a7d"/></linearGradient></defs>' +
      '<circle cx="32" cy="32" r="26" fill="none" stroke="#2a2a2c" stroke-width="6"/>' +
      '<circle cx="32" cy="32" r="26" fill="none" stroke="url(#' + gid + ')" stroke-width="6" stroke-linecap="round" stroke-dasharray="' + (C * (pct || 0) / 100).toFixed(1) + ' ' + C.toFixed(1) + '" transform="rotate(-90 32 32)"/>' +
      inner + '</svg><div class="rc-under' + (pct !== null && pct >= 90 ? ' done' : (pct !== null && pct < 70 ? ' rest' : '')) + '">' + stTxt + '</div></div>';
  }).join('');
  return '<div class="rc-circs' + (vd.days.length <= 3 ? ' rc-center' : '') + '">' + cells + '</div>';
}
/* ===== 回復量詳細ページ（v443）：トップの回復量枠タップで開く全画面。見るだけ（導線なし）。
   結論1行→大420ゴリラ（正面／背面、部位タップと行タップが双方向同期、選んだ日の部位だけ回復色で発光）→部位ごとの一覧。
   数字は recoveryCalc（トップの円と共通）。部位→日の対応は見ている分割の musGroups から引く ===== */
let recEl = null, recSel = null, recView = 'front', recOpen = null; /* recOpen＝16部位内訳を開いている行（排他。詳細を開くたび null） */
/* 当たり判定（モックv3の座標。viewBox 400×600）と筋肉IDの対応 */
const REC_ZONES = {
  front: [
    ['shoulder', ['deltFront', 'deltSide'], '<ellipse cx="102" cy="198" rx="42" ry="40" transform="rotate(18 102 198)"/><ellipse cx="298" cy="198" rx="42" ry="40" transform="rotate(-18 298 198)"/>'],
    ['biceps', ['biceps'], '<ellipse cx="88" cy="262" rx="30" ry="52" transform="rotate(14 88 262)"/><ellipse cx="312" cy="262" rx="30" ry="52" transform="rotate(-14 312 262)"/>'],
    ['forearm', ['forearm'], '<ellipse cx="66" cy="356" rx="28" ry="58" transform="rotate(10 66 356)"/><ellipse cx="334" cy="356" rx="28" ry="58" transform="rotate(-10 334 356)"/>'],
    ['chest', ['chest', 'upperChest'], '<path d="M132,182 Q200,164 268,182 Q272,228 238,244 Q200,254 162,244 Q128,228 132,182 Z"/>'],
    ['abs', ['abs'], '<ellipse cx="200" cy="306" rx="56" ry="62"/>'],
    ['quad', ['quads'], '<ellipse cx="158" cy="420" rx="40" ry="62" transform="rotate(6 158 420)"/><ellipse cx="242" cy="420" rx="40" ry="62" transform="rotate(-6 242 420)"/>'],
    ['calf', ['calves'], '<ellipse cx="156" cy="516" rx="30" ry="48"/><ellipse cx="244" cy="516" rx="30" ry="48"/>']
  ],
  back: [
    ['reardelt', ['deltRear'], '<ellipse cx="104" cy="192" rx="42" ry="42" transform="rotate(16 104 192)"/><ellipse cx="296" cy="192" rx="42" ry="42" transform="rotate(-16 296 192)"/>'],
    ['triceps', ['triceps'], '<ellipse cx="86" cy="266" rx="30" ry="54" transform="rotate(13 86 266)"/><ellipse cx="314" cy="266" rx="30" ry="54" transform="rotate(-13 314 266)"/>'],
    ['forearm', ['forearm'], '<ellipse cx="64" cy="360" rx="28" ry="58" transform="rotate(10 64 360)"/><ellipse cx="336" cy="360" rx="28" ry="58" transform="rotate(-10 336 360)"/>'],
    ['upperback', ['upperBack'], '<path d="M146,142 Q200,128 254,142 Q262,196 228,220 Q200,230 172,220 Q138,196 146,142 Z"/>'],
    ['lats', ['lats'], '<path d="M128,206 Q160,196 196,214 L196,298 Q152,292 132,258 Q124,228 128,206 Z"/><path d="M272,206 Q240,196 204,214 L204,298 Q248,292 268,258 Q276,228 272,206 Z"/>'],
    ['erector', ['erector'], '<rect x="186" y="292" width="28" height="66" rx="13"/>'],
    ['glute', ['glutes'], '<ellipse cx="164" cy="356" rx="40" ry="46"/><ellipse cx="236" cy="356" rx="40" ry="46"/>'],
    ['ham', ['hams'], '<ellipse cx="158" cy="440" rx="38" ry="52"/><ellipse cx="242" cy="440" rx="38" ry="52"/>'],
    ['calf', ['calves'], '<ellipse cx="156" cy="522" rx="30" ry="46"/><ellipse cx="244" cy="522" rx="30" ry="46"/>']
  ]
};
/* その日に属する筋肉ID。musGroups の null（OTHER）は「他の日に属さない残り全部」（FBでは0件） */
function recMusclesOf(type) {
  const vd = viewDef();
  const g = vd.musGroups.find(x => x[0] === type);
  if (!g) return [];
  if (g[1]) return g[1];
  const used = new Set();
  vd.musGroups.forEach(x => { if (x[1]) x[1].forEach(id => used.add(id)); });
  return MUSCLE_IDS.filter(id => !used.has(id));
}
function recTypeOfMuscle(mid) {
  const vd = viewDef();
  for (const g of vd.musGroups) if (g[1] && g[1].includes(mid)) return g[0];
  const rest = vd.musGroups.find(x => x[1] === null);
  return rest ? rest[0] : null;
}
/* 一番遅れてる部位：記録ありで回復途中のうち、あと時間が最大（同点は％が低い方、それも同点は並び順） */
function recSlowest(calc) {
  let best = null;
  calc.forEach(r => {
    if (r.pct === null || r.pct >= 100) return;
    if (!best || r.remain > best.remain || (r.remain === best.remain && r.pct < best.pct)) best = r;
  });
  return best;
}
function recConclusionHtml(calc) {
  const slow = recSlowest(calc);
  if (slow) return '一番遅れてるのは <b>' + recLabel(slow.type) + '</b>、あと' + slow.remain + '時間';
  if (calc.every(r => r.pct === null)) return '記録がまだありません';
  if (calc.some(r => r.pct === null)) return '記録のある部位は、回復済';
  return '全部位、回復済';
}
function recFaceHas(type, view) {
  const ms = recMusclesOf(type);
  return REC_ZONES[view].some(z => z[1].some(id => ms.includes(id)));
}
/* 選択した日の部位が現在の面に無く反対面にある時だけ面を切り替える（両面とも無い FB の OTHER は現状維持） */
function recEnsureFace(type) {
  const other = recView === 'front' ? 'back' : 'front';
  if (!recFaceHas(type, recView) && recFaceHas(type, other)) recView = other;
}
function recGlowCls(r) {
  if (!r || r.pct === null) return 'dim';
  return r.pct < 70 ? 'red' : (r.pct < 90 ? 'white' : 'gold');
}
function recDaysAgo(ds) {
  const p = ds.split('-').map(Number), t = dstr(new Date()).split('-').map(Number);
  const diff = Math.round((Date.UTC(t[0], t[1] - 1, t[2]) - Date.UTC(p[0], p[1] - 1, p[2])) / 86400000);
  return diff <= 0 ? '今日' : (diff === 1 ? '昨日' : diff + '日前');
}
/* 16部位内訳（v444）：前回入った部位と係数。記録がある日は前回実施日の種目、未実施の日は登録種目（メニュー）から集め、
   部位ごとに最大の係数を取る。係数未設定の種目はどちらも集計に入らない。並びは係数の大きい順、同点は MUSCLES の定義順 */
function recSubMuscles(r) {
  let names;
  if (r.last) {
    names = workouts.filter(w => w.dateStr === r.last && pplOf(w.dateStr) === r.type).map(w => w.name.trim());
  } else {
    ensureMenu();
    const m = menuData && menuData[menuKey(viewSplitId, r.type)];
    names = (m && Array.isArray(m.on)) ? m.on : [];
  }
  const best = {};
  names.forEach(nm => {
    const mp = muscleData[nm];
    if (!mp) return;
    Object.keys(mp).forEach(id => {
      if (mp[id] > 0 && (!best[id] || mp[id] > best[id])) best[id] = mp[id];
    });
  });
  return Object.keys(best).map(id => ({ id: id, coef: best[id], target: Math.ceil(r.recH * best[id]) }))
    .sort((a, b) => b.coef - a.coef || MUSCLES.findIndex(m => m.id === a.id) - MUSCLES.findIndex(m => m.id === b.id));
}
function recSubHtml(r) {
  return recSubMuscles(r).map(m => {
    let pctTxt, stTxt, stCls, line2;
    if (r.pct === null) {
      pctTxt = '—'; stTxt = '未実施'; stCls = 'dim';
      line2 = '記録がまだありません・目安' + m.target + '時間';
    } else {
      const pct = Math.min(100, Math.floor(r.elapsed / m.target * 100));
      pctTxt = pct + '%';
      if (pct >= 100) {
        stTxt = '回復済'; stCls = 'gold';
        line2 = '前回 ' + formatDate(r.last) + '（' + recDaysAgo(r.last) + '）・経過' + Math.floor(r.elapsed) + '／目安' + m.target + '時間';
      } else {
        const remain = Math.max(0, Math.ceil(m.target - r.elapsed));
        const eta = new Date(new Date(r.last + 'T21:00:00').getTime() + m.target * 3600000);
        stTxt = 'あと' + remain + '時間'; stCls = pct < 70 ? 'red' : (pct >= 90 ? 'gold' : '');
        line2 = '前回 ' + formatDate(r.last) + '（' + recDaysAgo(r.last) + '）・経過' + Math.floor(r.elapsed) + '／目安' + m.target + '時間・予定 ' +
          (eta.getMonth() + 1) + '/' + eta.getDate() + ' ' + eta.getHours() + '時ごろ';
      }
    }
    return '<div class="rec-mrow"><span class="rec-r1"><span><span class="rec-mname">' + muscleName(m.id) + '</span>' +
      '<span class="rec-coef">係数 ' + m.coef.toFixed(1) + '</span></span>' +
      '<span><span class="rec-mpct">' + pctTxt + '</span>' +
      '<span class="rec-st' + (stCls ? ' ' + stCls : '') + '">' + stTxt + '</span></span></span>' +
      '<span class="rec-r2 rec-mr2">' + line2 + '</span></div>';
  }).join('');
}
function recRowHtml(r, todayTypeStr) {
  const vd = viewDef();
  const sub = vd.sub[r.type] || '';
  const isToday = todayTypeStr === r.type;
  let pctTxt, stTxt, stCls, line2;
  if (r.pct === null) {
    pctTxt = '—'; stTxt = '未実施'; stCls = 'dim';
    line2 = '記録がまだありません・目安' + r.recH + '時間';
  } else if (r.pct >= 100) {
    pctTxt = r.pct + '%'; stTxt = '回復済'; stCls = 'gold';
    line2 = '前回 ' + formatDate(r.last) + '（' + recDaysAgo(r.last) + '）・経過' + Math.floor(r.elapsed) + '／目安' + r.recH + '時間';
  } else {
    pctTxt = r.pct + '%'; stTxt = 'あと' + r.remain + '時間'; stCls = r.pct < 70 ? 'red' : '';
    line2 = '前回 ' + formatDate(r.last) + '（' + recDaysAgo(r.last) + '）・経過' + Math.floor(r.elapsed) + '／目安' + r.recH + '時間・予定 ' +
      (r.eta.getMonth() + 1) + '/' + r.eta.getDate() + ' ' + r.eta.getHours() + '時ごろ';
  }
  const aria = recLabel(r.type) + ' ' + sub + ' ' + (r.pct === null ? '未実施' : pctTxt + ' ' + stTxt) +
    (r.last ? ' 前回' + formatDate(r.last) : '') + (isToday ? ' 今日の部位' : '');
  const subs = recSubHtml(r);
  const open = recOpen === r.type && !!subs;
  return '<div class="rec-item"><button type="button" class="rec-row' + (recSel === r.type ? ' sel' : '') + (open ? ' open' : '') + '" data-rec-row="' + r.type + '"' +
    ' aria-pressed="' + (recSel === r.type) + '"' + (subs ? ' aria-expanded="' + open + '"' : '') + ' aria-label="' + escapeHtml(aria) + '">' +
    '<span class="rec-r1"><span class="rec-l"><span class="rec-part">' + recLabel(r.type) + '</span>' +
    '<span class="rec-sub">' + sub + '</span>' + (isToday ? '<span class="rec-chip">今日</span>' : '') + '</span>' +
    '<span class="rec-r"><span class="rec-pct">' + pctTxt + '</span>' +
    '<span class="rec-st' + (stCls ? ' ' + stCls : '') + '">' + stTxt + '</span></span>' +
    (subs ? '<span class="rec-chev" aria-hidden="true"></span>' : '') + '</span>' +
    '<span class="rec-r2">' + line2 + '</span></button>' +
    (subs ? '<div class="rec-subs"' + (open ? '' : ' hidden') + '>' + subs + '</div>' : '') + '</div>';
}
function recZonesHtml(view, calc) {
  const byType = {};
  calc.forEach(r => { byType[r.type] = r; });
  return REC_ZONES[view].map(z => {
    const type = recTypeOfMuscle(z[1][0]);
    const on = type !== null && type === recSel;
    return '<g class="rec-zone' + (on ? ' sel ' + recGlowCls(byType[type]) : '') + '" data-rec-part="' + z[0] + '" filter="url(#recSoft)">' + z[2] + '</g>';
  }).join('');
}
function recPageHtml() {
  const calc = recoveryCalc();
  const slow = recSlowest(calc);
  const todayT = (viewSplitId === splitId) ? todayType(true) : null;
  recSel = slow ? slow.type : (todayT && calc.some(r => r.type === todayT) ? todayT : calc[0].type);
  recView = 'front';
  recOpen = null;
  recEnsureFace(recSel);
  const rows = calc.map(r => recRowHtml(r, todayT)).join('');
  return '<div class="dt-head"><div class="dt-ttl gd-head"><span class="gd-ttl">回復量</span>' +
    '<span class="gd-sub">' + viewDef().name + '</span></div>' +
    '<button type="button" class="dt-x" data-rec="close" aria-label="閉じる">✕</button></div>' +
    '<div class="dt-body rec-body">' +
    '<div class="rec-concl">' + recConclusionHtml(calc) + '</div>' +
    '<div class="rec-stage" id="recStage" aria-hidden="true">' +
    '<img id="recImg" alt="" src="gorilla-' + recView + '.webp" onerror="recImgFail()">' +
    '<svg viewBox="0 0 400 600" preserveAspectRatio="none"><defs><filter id="recSoft" x="-40%" y="-40%" width="180%" height="180%"><feGaussianBlur stdDeviation="7"/></filter></defs>' +
    '<g id="recFrontZ"' + (recView === 'front' ? '' : ' style="display:none"') + '>' + recZonesHtml('front', calc) + '</g>' +
    '<g id="recBackZ"' + (recView === 'back' ? '' : ' style="display:none"') + '>' + recZonesHtml('back', calc) + '</g>' +
    '</svg></div>' +
    '<div class="rec-fb"><button type="button" data-rec-view="front" aria-pressed="' + (recView === 'front') + '" class="' + (recView === 'front' ? 'on' : '') + '">正面</button>' +
    '<button type="button" data-rec-view="back" aria-pressed="' + (recView === 'back') + '" class="' + (recView === 'back' ? 'on' : '') + '">背面</button></div>' +
    '<div class="rec-rows">' + rows + '</div>' +
    viewNoteHtml() +
    '<div class="rec-note">前回実施日の21時を起点にした固定の目安です。部位ごとの目安は、その日の目安時間に係数を掛けたものです。睡眠と疲労感はまだ入っていません。</div>' +
    '</div>';
}
/* 選択・面の切替は画面を作り直さずその場で更新する（発光の遷移を殺さないため） */
function recPaint() {
  if (!recEl) return;
  const calc = recoveryCalc();
  const byType = {};
  calc.forEach(r => { byType[r.type] = r; });
  recEl.querySelectorAll('[data-rec-row]').forEach(el => {
    const on = el.dataset.recRow === recSel;
    el.classList.toggle('sel', on);
    el.setAttribute('aria-pressed', String(on));
  });
  recEl.querySelectorAll('.rec-zone').forEach(el => {
    const zone = REC_ZONES.front.concat(REC_ZONES.back).find(z => z[0] === el.dataset.recPart &&
      recTypeOfMuscle(z[1][0]) !== null);
    const type = zone ? recTypeOfMuscle(zone[1][0]) : null;
    const on = type !== null && type === recSel;
    el.setAttribute('class', 'rec-zone' + (on ? ' sel ' + recGlowCls(byType[type]) : ''));
  });
  const img = recEl.querySelector('#recImg');
  if (img && !img.src.endsWith('gorilla-' + recView + '.webp')) img.src = 'gorilla-' + recView + '.webp';
  const fz = recEl.querySelector('#recFrontZ'), bz = recEl.querySelector('#recBackZ');
  if (fz) fz.style.display = recView === 'front' ? '' : 'none';
  if (bz) bz.style.display = recView === 'back' ? '' : 'none';
  recEl.querySelectorAll('[data-rec-view]').forEach(el => {
    const on = el.dataset.recView === recView;
    el.classList.toggle('on', on);
    el.setAttribute('aria-pressed', String(on));
  });
}
/* 16部位内訳の開閉（排他）。ゴリラの部位タップでは呼ばない（選択だけ） */
function recToggle(type) {
  recOpen = (recOpen === type) ? null : type;
  if (!recEl) return;
  recEl.querySelectorAll('[data-rec-row]').forEach(el => {
    const open = el.dataset.recRow === recOpen;
    el.classList.toggle('open', open);
    if (el.hasAttribute('aria-expanded')) el.setAttribute('aria-expanded', String(open));
    const subs = el.parentElement.querySelector('.rec-subs');
    if (subs) subs.hidden = !open;
  });
}
function recSelect(type) {
  if (!type) return;
  recSel = type;
  recEnsureFace(type);
  recPaint();
}
window.recImgFail = function () {
  const st = document.getElementById('recStage');
  if (st) st.style.display = 'none'; /* 絵が読めない時は枠ごと畳む（見えない当たり判定を残さない） */
};
function openRecPage() {
  openLayer('rec', () => !recEl && !aiEl && !detailEl && !sheetEl && !editorOpen(), () => {
    recEl = document.createElement('div');
    recEl.id = 'recPage';
    recEl.setAttribute('role', 'dialog');
    recEl.setAttribute('aria-modal', 'true');
    recEl.setAttribute('aria-label', '回復量の詳細');
    recEl.addEventListener('click', e => {
      if (e.target.closest('[data-rec="close"]') || e.target === recEl) { leaveRecPage(); return; }
      const vb = e.target.closest('[data-rec-view]');
      if (vb) { recView = vb.dataset.recView; recPaint(); return; }
      const row = e.target.closest('[data-rec-row]');
      if (row) { recSelect(row.dataset.recRow); if (row.hasAttribute('aria-expanded')) recToggle(row.dataset.recRow); return; }
      const zone = e.target.closest('[data-rec-part]');
      if (zone) {
        const z = REC_ZONES[recView].find(x => x[0] === zone.dataset.recPart);
        if (z) recSelect(recTypeOfMuscle(z[1][0]));
      }
    });
    document.body.appendChild(recEl);
    return () => { recEl.innerHTML = recPageHtml(); };
  });
}
window.openRecPage = openRecPage;
function removeRecPage() {
  if (!recEl) return;
  recEl.remove();
  recEl = null;
}
function leaveRecPage() {
  if (!recEl) return;
  removeRecPage();
  leaveLayer();
}

function waterHtml() {
  const today = dstr(new Date());
  const lw = weightData.length ? weightData[weightData.length - 1].kg : 0;
  let ml = lw > 0 ? Math.round(lw * 40) : 2400;
  if (workouts.some(w => w.dateStr === today)) {
    const p = pplOf(today);
    ml += (p === 'LEGS' || p === 'PULL' || p === 'UPPER' || p === 'LOWER' || p === 'FULL' || p === 'BACK' || p === 'LEG') ? 600 : 400; /* 大きい筋肉の日は +600ml。それ以外（PUSH/CHEST/SHOULDER/OTHER）は +400ml */
  }
  ml += cardios.filter(c => c.dateStr === today).reduce((a, c) => a + (Number(c.minutes) || 0), 0) * 15;
  hiitDays.filter(x => x.d === today).forEach(x => { ml += (typeof x.n === 'number' && x.n > 0) ? x.n * 50 : 400; });
  const names = [];
  mealEntriesOn(today).forEach(e => e.items.forEach(it => names.push(it.name)));
  suppEntriesOn(today).forEach(e => e.items.forEach(it => names.push(it.name)));
  if (names.some(n => n.includes('クレアチン'))) ml += 500;
  if (names.some(n => (n.includes('カフェイン') || n.includes('プレワークアウト')) && !n.includes('レス') && !n.includes('デカフェ'))) ml += 200;
  return '<div class="mh-water"><span>奨励水分量（目安）</span><b>' + mlFmt(ml) + ' ml</b></div>';
}
function weightFormHtml() {
  const d = bodyState.date || dstr(new Date());
  const cur = weightOn(d), today = dstr(new Date());
  return '<div class="mh-wform">' +
    '<button type="button" class="snap-btn" aria-label="前の日の体重" onclick="mhWPrev()">◀</button>' +
    '<span class="bd-date">' + fmtD(d) + (d === today ? '（今日）' : '') + '</span>' +
    '<button type="button" class="snap-btn" aria-label="次の日の体重" onclick="mhWNext()"' + (d >= today ? ' disabled' : '') + '>▶</button>' +
    '<span class="set-unit mh-unit"><input id="bdWeight" aria-label="体重（kg）" class="bd-input weight-input" type="text" readonly inputmode="none" value="' + (cur !== null ? cur : '') + '"><i>kg</i></span>' +
    '<button type="button" class="goal-btn" onclick="mhWSave()">記録</button>' +
    (cur !== null ? '<button type="button" class="goal-btn danger" aria-label="体重の記録を削除" onclick="mhWDel()">✕</button>' : '') + '</div>';
}
let mhWeekOff = 0; /* 食事ホームのグラフ表示週：0＝今週、-1＝先週…。表示は常に1週間固定で、週単位でページ送りする */
function mhDays() { const end = shiftDate(dstr(new Date()), 7 * mhWeekOff), out = []; for (let i = 6; i >= 0; i--) out.push(shiftDate(end, -i)); return out; }
function mhEarliest() { /* 体重・食事を通じた最古の記録日（なければ null） */
  let e = null;
  if (weightData.length) e = weightData[0].d;
  if (typeof mealStore !== 'undefined' && mealStore && mealStore.days) {
    const ks = Object.keys(mealStore.days).sort();
    if (ks.length && (!e || ks[0] < e)) e = ks[0];
  }
  return e;
}
function mhCanPrev() { const e = mhEarliest(); return !!e && mhDays()[0] > e; }
function mhPagerBtns() {
  return '<button type="button" class="gr-btn" onclick="event.stopPropagation();mhWeekMove(-1)"' + (mhCanPrev() ? '' : ' disabled') + ' aria-label="前の週">◀</button>' +
    '<button type="button" class="gr-btn' + (mhWeekOff === 0 ? ' on' : '') + '" onclick="event.stopPropagation();mhWeekToday()">今日</button>' +
    '<button type="button" class="gr-btn" onclick="event.stopPropagation();mhWeekMove(1)"' + (mhWeekOff === 0 ? ' disabled' : '') + ' aria-label="次の週">▶</button>';
}
window.mhWeekMove = function (dir) { if (dir > 0 && mhWeekOff === 0) return; if (dir < 0 && !mhCanPrev()) return; mhWeekOff += dir; renderTop(); };
window.mhWeekToday = function () { if (mhWeekOff === 0) return; mhWeekOff = 0; renderTop(); };
window.mhWPrev = function () { const base = bodyState.date || dstr(new Date()); const nd = shiftDate(base, -1); if (nd <= dstr(new Date())) { bodyState.date = nd; renderHub(); } };
window.mhWNext = function () { const base = bodyState.date || dstr(new Date()); const nd = shiftDate(base, 1); if (nd <= dstr(new Date())) { bodyState.date = nd; renderHub(); } };
window.mhWSave = function () {
  const inp = document.getElementById('bdWeight');
  const v = inp ? parseFloat(inp.value) : NaN;
  if (!isFinite(v) || v < 30 || v > 300) { alert('体重は30〜300kgで入れてください。'); return; }
  const kg = Math.round(v * 10) / 10, d = bodyState.date || dstr(new Date());
  const recTitle = weightRecordTitle(kg, d);
  const ok = transact(['weight'], () => {
    const i = weightData.findIndex(x => x.d === d);
    if (i >= 0) weightData[i].kg = kg; else { weightData.push({ d: d, kg: kg }); weightData.sort((a, z) => a.d < z.d ? -1 : 1); }
  });
  if (ok) { renderHub(); if (recTitle) showPRModal(recTitle, '実測 ' + fmtKg(kg) + 'kg'); else alert('体重を保存しました。'); }
};
window.mhWDel = async function () {
  const d = bodyState.date || dstr(new Date());
  if (!(await ask(fmtD(d) + 'の体重記録を削除しますか？', '削除'))) return;
  const ok = transact(['weight'], () => { const i = weightData.findIndex(x => x.d === d); if (i >= 0) weightData.splice(i, 1); });
  if (ok) renderHub();
};
function mhPrevDays() { const end = shiftDate(dstr(new Date()), 7 * (mhWeekOff - 1)), out = []; for (let i = 6; i >= 0; i--) out.push(shiftDate(end, -i)); return out; }
function mhStats(days) { /* 表示週の数字行用（体重＝記録日の平均、kcal＝記録した日の平均、睡眠＝記録日の平均） */
  const d0 = days[0], d1 = days[days.length - 1];
  const w = weightData.filter(x => x.d >= d0 && x.d <= d1);
  const kd = days.filter(d => mealEntriesOn(d).length);
  const s = sleepData.filter(x => x.d >= d0 && x.d <= d1);
  return {
    w: w.length ? w.reduce((a, x) => a + x.kg, 0) / w.length : null,
    k: kd.length ? Math.round(kd.reduce((a, d) => a + mealDayKcal(d), 0) / kd.length) : null,
    s: s.length ? s.reduce((a, x) => a + x.h, 0) / s.length : null
  };
}
function mhDiff(cur, prev, fmt) { if (cur === null || prev === null) return ''; const d = fmt(cur - prev); return '（先週比 ' + (d > 0 ? '+' : '') + d + '）'; }
/* ===== 微量栄養素ゲージ（v312。辞書の食品だけ反映、手入力は不明） ===== */
const MICRO_DEFS = [
  { lb: 'ビタミンB1', unit: 'mg', m: 1.4, f: 1.1, dec: 2 },
  { lb: 'ビタミンB6', unit: 'mg', m: 1.4, f: 1.1, dec: 2 },
  { lb: 'ビタミンD', unit: 'μg', m: 8.5, f: 8.5, dec: 1 },
  { lb: 'ビタミンC', unit: 'mg', m: 100, f: 100, dec: 0 },
  { lb: '鉄', unit: 'mg', m: 7.5, f: 6.5, dec: 1 },
  { lb: '亜鉛', unit: 'mg', m: 11, f: 8, dec: 1 },
  { lb: 'マグネシウム', unit: 'mg', m: 370, f: 290, dec: 0 },
  { lb: 'カリウム', unit: 'mg', m: 3000, f: 2600, dec: 0 },
  { lb: 'カルシウム', unit: 'mg', m: 750, f: 650, dec: 0 },
  { lb: '食物繊維', unit: 'g', m: 25, f: 25, dec: 1 } /* 目標は厳しめに男女とも25g（v329、ひでぴ決定） */
];
let miMode = 'today'; /* 微量栄養素の表示切り替え：'today'＝今日 ／ 'avg'＝直近7日平均（昨日まで・v378） */
window.miSetMode = function (m) {
  miMode = (m === 'avg') ? 'avg' : 'today';
  const el = document.getElementById('microSec');
  if (el) el.outerHTML = microHtml(); /* 微量栄養素のセクションだけ描き直す（スクロール位置を触らない） */
};
function microHtml() {
  const D = window.PPLFoodData;
  if (!D) return '';
  const byName = {};
  const all = [];
  const unitOf = {}; /* 補える食品の重複除去用：グループ名から脂有・脂無・皮有・皮無を除いた単位（v318） */
  D.groups.forEach(g => {
    const unit = g.n.replace(/脂有|脂無|皮有|皮無/g, '').replace(/\s+/g, ' ').trim();
    g.ks.forEach(k => { if (k.mi) { byName[k.fn] = k; all.push(k); unitOf[k.fn] = unit; } });
  });
  const today = dstr(new Date());
  const avg = miMode === 'avg';
  /* 7日平均は昨日までの7日（今日は食事の途中なので入れない）。分母は食事記録のある日数 */
  const days = avg ? [-7, -6, -5, -4, -3, -2, -1].map(n => shiftDate(today, n)).filter(d => mealEntriesOn(d).length) : [today];
  const head = '<div class="mh-sec" id="microSec"><div class="mh-h">微量栄養素</div>' +
    '<div class="dt-n mi-modes">' +
    [['today', '今日'], ['avg', '7日平均']].map(x =>
      '<button type="button" class="gr-btn' + (miMode === x[0] ? ' on' : '') + '" data-mi="' + x[0] +
      '" aria-pressed="' + (miMode === x[0] ? 'true' : 'false') + '" onclick="miSetMode(\'' + x[0] + '\')">' + x[1] + '</button>').join('') + '</div>';
  if (avg && days.length < 3) {
    return head + '<div class="mi-note">食事記録があと' + (3 - days.length) + '日分たまると7日平均が出ます</div></div>';
  }
  const sums = MICRO_DEFS.map(() => 0);
  const eaten = {};
  let unknown = 0, partial = 0;
  days.forEach(day => mealEntriesOn(day).forEach(e => e.items.forEach(it => {
    if (Array.isArray(it.mi) && (it.mi.length === 9 || it.mi.length === 10)) { /* マイレシピ記録：その時点の数字をそのまま合算（旧9種は食物繊維なし） */
      it.mi.forEach((v, i) => { sums[i] += Number(v) || 0; });
      if (it.miPartial || it.mi.length === 9) partial++; /* 旧9種記録は食物繊維が不明 */
      return;
    }
    const k = byName[it.name];
    /* PFC・グラム未入力の品目は、辞書名と一致しても量が分からないので「含みません」側へ（v381） */
    if (!k || !mealItemPfcComplete(it) || !(it.g > 0)) { unknown++; return; }
    eaten[it.name] = 1;
    k.mi.forEach((v, i) => { sums[i] += v * it.g / 100; });
  })));
  days.forEach(day => suppEntriesOn(day).forEach(e => e.items.forEach(it => { /* サプリの栄養素（v330）：登録した1回分の量をそのまま合算 */
    if (Array.isArray(it.mi) && it.mi.length === 10) it.mi.forEach((v, i) => { sums[i] += Number(v) || 0; });
  })));
  if (avg) for (let i = 0; i < sums.length; i++) sums[i] /= days.length; /* 1日平均に直す（不足・提案もこの数字に追随） */
  const sex = (typeof bodyData !== 'undefined' && bodyData && bodyData.sex === 'f') ? 'f' : 'm';
  const pcts = [];
  const rows = MICRO_DEFS.map((d, i) => {
    const target = d[sex];
    const pct = Math.round(sums[i] / target * 100);
    pcts.push(pct);
    const cur = sums[i].toFixed(d.dec);
    return '<div class="mi-row"><span class="mi-lb">' + d.lb + '</span>' +
      '<span class="rc-bar"><i style="width:' + Math.min(100, pct) + '%"></i></span>' +
      '<span class="mi-num">' + cur + ' / ' + target + d.unit + '（' + pct + '%）</span></div>';
  }).join('');
  /* 不足栄養素（v314）：70%未満を低い順に全部出し、各栄養素に食材を3つまで付ける */
  const lows = MICRO_DEFS.map((d, i) => ({ i: i, pct: pcts[i] }))
    .filter(x => x.pct < 70)
    .sort((a, b) => a.pct - b.pct || a.i - b.i);
  let rec = '';
  if (lows.length) {
    rec = '<div class="mi-rec"><div class="mi-rec-h">不足栄養素</div>' + lows.map(x => {
      /* 同じ単位（調理違い・脂や皮の有無違い）は含有量が一番多い1つだけ採用して3つ集める（v318） */
      const seen = {};
      const top = [];
      all.filter(k => !eaten[k.fn] && k.mi[x.i] > 0)
        .sort((a, b) => b.mi[x.i] - a.mi[x.i])
        .forEach(k => {
          const unit = unitOf[k.fn] || k.fn;
          if (top.length < 3 && !seen[unit]) { seen[unit] = 1; top.push(k); }
        });
      return '<div class="mi-rec-item"><div>' + MICRO_DEFS[x.i].lb + '（' + x.pct + '%）</div>' +
        (top.length ? '<div>' + top.map(k => escapeHtml(k.fn)).join('、') + '</div>' : '') + '</div>';
    }).join('') + '</div>';
  }
  const noteParts = [];
  if (unknown) noteParts.push('手入力の' + unknown + '件は含みません');
  if (partial) noteParts.push('マイレシピの' + partial + '件は一部含みません');
  const note = noteParts.length ? '<div class="mi-note">' + noteParts.join('／') + '（辞書から選んだ食品・マイレシピ・サプリだけ反映）</div>' : '';
  return head + rows + rec + note + '</div>';
}
/* 記録一覧（v379）：直近28日（今日を含む28日）の記録日数。比較と同じ窓に揃える。
   食事・体重・睡眠は28日中の日数、休息日はマークした日数だけ（達成率ではないので分母なし）。
   比較側の休息日は食事記録もある日だけなので、こちらの休息日と数が違うことがある（ヘルプに明記） */
function recordListCalc(endDs) {
  const end = endDs || dstr(new Date());
  const days = [];
  for (let i = 27; i >= 0; i--) days.push(shiftDate(end, -i));
  const inWin = new Set(days);
  const uniq = list => new Set((list || []).filter(x => x && inWin.has(x.d)).map(x => x.d)).size;
  return {
    meal: days.filter(d => mealEntriesOn(d).length).length,
    rest: days.filter(d => restDays[d]).length,
    weight: uniq(weightData),
    sleep: uniq(sleepData)
  };
}
function recordListHtml() {
  const r = recordListCalc(null);
  const cell = (lb, num) => '<div class="rec-cell"><span>' + lb + '</span><span class="rec-num">' + num + '</span></div>';
  return '<div class="mh-sec rec-sec"><div class="mh-h">記録一覧（直近28日）</div><div class="rec-grid">' +
    cell('食事', r.meal + '/28日') + cell('休息日', r.rest + '日') +
    cell('体重', r.weight + '/28日') + cell('睡眠', r.sleep + '/28日') +
    '</div></div>';
}
/* トレ日と休息日の食事比較（v375）：直近28日（今日を含む28日）のうち、食事記録のある日だけを
   dayKind で分けて平均する。不明の日（記録漏れ・マーク開始前）はどちらにも入れず、日数だけ出す。
   目標kcal・PFCは休息日で切り替えない。P達成率は休息日の平均P÷目標P（目標が計算できなければ出さない） */
function restCompareCalc(endDs, pTarget) {
  const end = endDs || dstr(new Date());
  const acc = { train: { n: 0, kcal: 0, p: 0, f: 0, c: 0, exS: 0, exC: 0 }, rest: { n: 0, kcal: 0, p: 0, f: 0, c: 0, exS: 0, exC: 0 }, unknown: 0, cheat: 0, pfcMiss: 0 };
  for (let i = 27; i >= 0; i--) {
    const d = shiftDate(end, -i);
    if (!mealEntriesOn(d).length) continue; /* 食事記録のある日だけ */
    if (cheatDays[d]) { acc.cheat++; continue; } /* チートデイは普段の食べ方ではないので比較から外す（運動消費の分母からも外れる。v380） */
    const s = mealDayPfc(d);
    if (!s.complete) { acc.pfcMiss++; continue; } /* PFC未入力の日は比較そのものから外す（完全日で統一。v381） */
    const kind = dayKind(d);
    if (kind === 'unknown') { if (d !== end) acc.unknown++; continue; } /* 今日（end）はトレするか未定なので不明に数えない（v377） */
    const a = acc[kind];
    a.n++;
    a.kcal += mealDayKcal(d);
    const ex = exerciseKcalOn(d); a.exS += ex.strength; a.exC += ex.cardio; /* 運動消費も食事記録のある同じ日だけ（分母は摂取と完全一致） */
    a.p += s.p; a.f += s.f; a.c += s.c;
  }
  const r10 = v => Math.round(v / 10) * 10; /* 運動消費は推定なので10kcal単位。内訳を丸めてから足し、合計と内訳を必ず一致させる */
  const avg = a => {
    if (!a.n) return { n: 0, kcal: 0, p: 0, f: 0, c: 0, ex: { strength: 0, cardio: 0, total: 0 } };
    const exS = r10(a.exS / a.n), exC = r10(a.exC / a.n);
    return { n: a.n, kcal: a.kcal / a.n, p: a.p / a.n, f: a.f / a.n, c: a.c / a.n, ex: { strength: exS, cardio: exC, total: exS + exC } };
  };
  const train = avg(acc.train), rest = avg(acc.rest);
  const enough = train.n >= 3 && rest.n >= 3; /* どちらか3日未満は平均が極端になるので比較を出さない */
  return {
    train: train, rest: rest, unknown: acc.unknown, cheat: acc.cheat, pfcMiss: acc.pfcMiss, enough: enough,
    diff: enough ? { kcal: rest.kcal - train.kcal, p: rest.p - train.p, f: rest.f - train.f, c: rest.c - train.c, ex: rest.ex.total - train.ex.total } : null, /* 運動消費差は表示値（丸めた合計）同士の差 */
    pRate: (enough && pTarget > 0) ? rest.p / pTarget * 100 : null
  };
}
function restCompareHtml() {
  const bc = bodyCalc();
  const r = restCompareCalc(null, bc ? bc.pG : null);
  const line = (lb, a) => '<div class="rc-line"><span class="rc-lb">' + lb + '（' + a.n + '日）</span>平均 ' + nf(a.kcal) + 'kcal・P' + Math.round(a.p) + 'g・F' + Math.round(a.f) + 'g・C' + Math.round(a.c) + 'g</div>';
  const exLine = (a, max, lb) => {
    const parts = [];
    if (a.ex.strength > 0) parts.push('筋トレ約' + nf(a.ex.strength));
    if (a.ex.cardio > 0) parts.push('有酸素約' + nf(a.ex.cardio));
    const bd = parts.length ? '<span class="rc-ex-bd">（' + parts.join('＋') + '）</span>' : '';
    /* max が null のときは比較相手がいない単独表示：棒は出さず、どちらの平均か分かるよう名前を付ける（v377） */
    const bar = (max === null) ? '' :
      '<div class="rc-ex-bar" aria-hidden="true"><i style="width:' + (max > 0 ? Math.round(a.ex.total / max * 100) : 0) + '%"></i></div>';
    return '<div class="rc-line rc-ex">' + (lb || '') + '運動消費 約' + nf(a.ex.total) + 'kcal' + bd + bar + '</div>';
  };
  let body;
  if (r.enough) {
    const sg = v => (v > 0 ? '+' : '') + nf(v);
    const exMax = Math.max(r.train.ex.total, r.rest.ex.total);
    body = line('トレ日', r.train) + exLine(r.train, exMax) + line('休息日', r.rest) + exLine(r.rest, exMax) +
      '<div class="rc-line rc-diff">差 <span class="rc-diff-num">' + sg(r.diff.kcal) + 'kcal</span>（P' + sg(r.diff.p) + '・F' + sg(r.diff.f) + '・C' + sg(r.diff.c) + 'g）運動消費差 ' + sg(r.diff.ex) + 'kcal' +
      (r.pRate !== null ? ' P達成率 休息日' + Math.round(r.pRate) + '%' : '') + '</div>' +
      '<div class="rc-note">運動消費は目安です（HIITは含みません）</div>';
  } else {
    const lack = [];
    if (r.train.n < 3) lack.push('トレ日の食事記録があと' + (3 - r.train.n) + '日分');
    if (r.rest.n < 3) lack.push('休息日の記録があと' + (3 - r.rest.n) + '日分');
    /* 比較が出ない間も、3日以上たまっている側の運動消費だけは出す（摂取の平均と差は出さない） */
    const avgLine = (lb, a) => '<div class="rc-line">' + lb + '平均 ' + nf(a.kcal) + 'kcal・P' + Math.round(a.p) + 'g・F' + Math.round(a.f) + 'g・C' + Math.round(a.c) + 'g</div>';
    const solo = (r.train.n >= 3 ? exLine(r.train, null, 'トレ日の') + avgLine('トレ日', r.train) : '') +
      (r.rest.n >= 3 ? exLine(r.rest, null, '休息日の') + avgLine('休息日', r.rest) : '');
    body = solo + /* 記録日数の行は記録一覧（v379）へ移したので、ここには出さない */
      '<div class="rc-note">' + lack.join('、') + 'たまると比較が出ます</div>' +
      (solo ? '<div class="rc-note">運動消費は目安です（HIITは含みません）</div>' : '');
  }
  return '<div class="mh-sec rc-sec"><div class="mh-h">トレ日と休息日（直近28日）</div>' + body +
    (r.cheat > 0 ? '<div class="rc-note">チート' + r.cheat + '日は除いています</div>' : '') +
    (r.pfcMiss > 0 ? '<div class="rc-note">PFC未入力' + r.pfcMiss + '日は除いています</div>' : '') +
    (r.unknown > 0 ? '<div class="rc-note">不明' + r.unknown + '日は比較に入れていません</div>' : '') + '</div>';
}
function renderMealHome() {
  const el = document.getElementById('mealSumTab');
  if (!el) return;
  el.innerHTML = helpBtn('mealSummary') + recordListHtml() + restCompareHtml() + microHtml(); /* 記録一覧（v379）→比較（v375）→微量栄養素。体重グラフと回復量はトップへ移設（v319） */
}

/* ===== 入力ハブ（トップの下タブ「入力」から開く全画面：体重・睡眠・疲労感の入力＋食事/サプリのプリセット記録と履歴） ===== */
let hubEl = null;
function removeHubPage() { if (!hubEl) return; hubEl.hidden = true; hubEl = null; hubAcc = { meal: false, supp: false }; hubMealHistOpen = ''; hubMealEntOpen = -1; hubPAcc = { m: -1, s: -1 }; hubRecipeOpen = -1; hubRecipeGram = ''; } /* レイヤー掃除・復元ガードからの呼び出し用に残す（hubEl は常時 null で無動作） */
let sleepDate = null;            /* 睡眠フォームの日付（開くたび今日） */
let hubAcc = { meal: false, supp: false }; /* サプリ履歴アコーディオンの開閉（ページを離れたら閉じる） */
let hubMealHistOpen = ''; /* 食事履歴で開いている日（''＝全部閉じている。v409） */
let hubMealEntOpen = -1; /* 開いている日の中で開いている枠番号（-1＝なし。v409） */
let hubPAcc = { m: -1, s: -1 }; /* セットの中身アコーディオン（見るだけ。ページを離れたら閉じる） */
let hubRecipeOpen = -1;          /* ホームで展開中のマイレシピ番号（-1 = 全部閉じている。ページを離れたら閉じる） */
let hubRecipeGram = '';          /* ホームのマイレシピのグラム入力途中（ページを離れたら破棄） */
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
  if (!mealStore.presets.length) return '<div class="hm-empty-ttl">まだ食事セットがありません</div><button type="button" class="hm-empty-btn" onclick="hubGoMealPreset()">食事セットを登録する</button><div class="hm-empty-note">次からは食事ページ上部の『セット登録』からも登録できます</div>';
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
  if (!suppStore.presets.length) return '<div class="hm-empty-ttl">まだサプリセットがありません</div><button type="button" class="hm-empty-btn" onclick="hubGoSuppPreset()">サプリセットを登録する</button><div class="hm-empty-note">次からはサプリページ上部の『セット登録』からも登録できます</div>';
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
window.hubGoMealPreset = function () { mealTab('record'); mealTabMode('preset'); };
window.hubGoSuppPreset = function () { mealTab('supp'); suppTabMode('preset'); };
/* セット行タップでも開閉：ボタン類（記録・シェブロン）のタップは元の動作だけにする（二重開閉の防止） */
window.hubRowTap = function (e, kind, pi) { if (e.target.closest('button')) return; hubTogglePreset(kind, pi); };
/* セットの中身アコーディオンの開閉：履歴と同じく、その場でクラスを切り替えて回転アニメを効かせる */
window.hubTogglePreset = function (kind, pi) {
  const pre = kind === 'm' ? 'hubMealP' : 'hubSuppP';
  const cur = hubPAcc[kind];
  if (cur >= 0 && cur !== pi) {
    const ob = document.getElementById(pre + 'Bd' + cur), oi = document.getElementById(pre + 'Ic' + cur);
    if (ob) ob.classList.remove('show');
    if (oi) oi.classList.remove('is-open');
  }
  hubPAcc[kind] = cur === pi ? -1 : pi;
  const bd = document.getElementById(pre + 'Bd' + pi), ic = document.getElementById(pre + 'Ic' + pi);
  if (bd) {
    if (hubPAcc[kind] === pi && !bd.innerHTML) bd.innerHTML = kind === 'm' ? mealItemRows(mealStore.presets[pi].items, null) : suppItemRows(suppStore.presets[pi].items, null);
    bd.classList.toggle('show', hubPAcc[kind] === pi);
  }
  if (ic) ic.classList.toggle('is-open', hubPAcc[kind] === pi);
};
window.hubMealRegister = function (pi) {
  const pr = mealStore.presets[pi];
  if (!pr || !pr.items.length) { window.alert('食品が入ってない'); return; }
  const copy = pr.items.map(it => ({ ...it }));
  const t = dstr(new Date());
  if (mealMut(() => { if (!mealStore.days[t]) mealStore.days[t] = []; mealStore.days[t].push({ items: copy, src: 'preset', srcName: pr.name || 'セット記録' }); })) { window.alert('記録した'); renderHub(); } /* 由来は記録時点で固定（v409） */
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
  if (mealMut(() => { if (!mealStore.days[t]) mealStore.days[t] = []; copies.forEach(c => mealStore.days[t].push(c)); })) {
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
    if (ob) ob.classList.remove('show');
    if (oi) oi.classList.remove('is-open');
  }
  hubMealHistOpen = cur === d ? '' : d;
  hubMealEntOpen = -1; /* 日を切り替えたら枠の二段目は閉じる */
  const bd = document.getElementById('hubMealHistBd' + hubMealHistId(d)), ic = document.getElementById('hubMealHistIc' + hubMealHistId(d));
  if (bd) bd.classList.toggle('show', hubMealHistOpen === d);
  if (ic) ic.classList.toggle('is-open', hubMealHistOpen === d);
  if (hubMealHistOpen === d && bd) bd.querySelectorAll('.hub-entbd.show').forEach(x => x.classList.remove('show'));
  if (hubMealHistOpen === d && bd) bd.querySelectorAll('.hub-ent .ex-toggle-icon.is-open').forEach(x => x.classList.remove('is-open'));
};
window.hubMealHistToggleEntry = function (d, ei) {
  if (hubMealHistOpen !== d) return;
  const cur = hubMealEntOpen;
  if (cur >= 0 && cur !== ei) {
    const ob = document.getElementById('hubMealEntBd' + hubMealHistId(d, cur)), oi = document.getElementById('hubMealEntIc' + hubMealHistId(d, cur));
    if (ob) ob.classList.remove('show');
    if (oi) oi.classList.remove('is-open');
  }
  hubMealEntOpen = cur === ei ? -1 : ei;
  const bd = document.getElementById('hubMealEntBd' + hubMealHistId(d, ei)), ic = document.getElementById('hubMealEntIc' + hubMealHistId(d, ei));
  if (bd) {
    if (hubMealEntOpen === ei && !bd.innerHTML) { const e = mealEntriesOn(d)[ei]; if (e) bd.innerHTML = mealItemRows(e.items, null); }
    bd.classList.toggle('show', hubMealEntOpen === ei);
  }
  if (ic) ic.classList.toggle('is-open', hubMealEntOpen === ei);
};
function hubMealHistoryHtml() {
  const t = dstr(new Date());
  const dates = [0, -1, -2, -3].map(n => shiftDate(t, n)).filter(d => mealEntriesOn(d).length); /* 今日＋過去3日、記録のある日だけ（v409） */
  if (!dates.length) {
    const ever = Object.keys(mealStore.days || {}).some(d => (mealStore.days[d] || []).length);
    return ever ? '<div class="ml-empty">今日はまだ記録がない</div>'
      : '<div class="ml-empty">今日の食事はまだ記録がありません。上の食事セットの『記録』か、食事ページから記録できます。</div>'; /* 初回案内（v407） */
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
      return '<div class="hub-ent hub-ment" onclick="hubMealEntRowTap(event,\'' + d + '\',' + i + ')"><span class="ml-no">' + (i + 1) + '</span>' +
        (label ? '<span class="hist-vol hub-src">' + label + '</span>' : '') +
        '<span class="hist-vol">' + mlFmt(mealItemsKcal(e.items)) + ' kcal</span>' +
        '<span class="hist-vol">' + pfcTripleText(s, ' ', Math.round, '') + pfcNoteHtml(s) + '</span>' +
        '<span class="hub-entbtns">' +
        (d < t && e.cheat !== 1 ? '<button type="button" class="ex-edit" onclick="hubMealHistCopyEntry(\'' + d + '\',' + i + ')">記録</button>' : '') +
        '<button type="button" class="ml-chevbtn" onclick="hubMealHistToggleEntry(\'' + d + '\',' + i + ')" aria-label="枠の中身を開く"><span class="ex-toggle-icon' + (eopen ? ' is-open' : '') + '" id="hubMealEntIc' + hubMealHistId(d, i) + '"></span></button></span></div>' +
        '<div class="ml-bd hub-entbd' + (eopen ? ' show' : '') + '" id="hubMealEntBd' + hubMealHistId(d, i) + '">' + (eopen ? mealItemRows(e.items, null) : '') + '</div>';
    }).join('');
    return '<div class="hub-hist"><div class="hist-row hub-histhd" onclick="hubMealHistRowTap(event,\'' + d + '\')">' +
      '<span class="hist-date">' + formatDate(d) + (d === t ? '（今日）' : '') + '</span>' +
      '<span class="hist-vol">総kcal: ' + mlFmt(K) + ' kcal</span>' +
      '<span class="hist-vol">総PFC: ' + pfcTripleText(dayS, ' ', Math.round, '') + pfcNoteHtml(dayS) + '</span>' +
      '<span class="hub-entbtns">' +
      (copyable ? '<button type="button" class="ex-edit" onclick="hubMealHistCopyDay(\'' + d + '\')">記録</button>' : '') +
      '<button type="button" class="ml-chevbtn" onclick="hubMealHistToggleDay(\'' + d + '\')" aria-label="この日の記録を開く"><span class="ex-toggle-icon hub-chev' + (open ? ' is-open' : '') + '" id="hubMealHistIc' + hubMealHistId(d) + '"></span></button></span></div>' +
      '<div class="hub-histbd' + (open ? ' show' : '') + '" id="hubMealHistBd' + hubMealHistId(d) + '">' + body + '</div></div>';
  }).join('');
}
function hubSuppHistoryHtml() {
  const t = dstr(new Date());
  const entries = suppEntriesOn(t);
  if (!entries.length) {
    const ever = Object.keys(suppStore.days || {}).some(d => (suppStore.days[d] || []).length);
    return ever ? '<div class="ml-empty">今日はまだ記録がない</div>'
      : '<div class="ml-empty">今日のサプリはまだ記録がありません。上のサプリセットの『記録』か、サプリページから記録できます。</div>'; /* 初回案内（v407） */
  }
  const names = [];
  entries.forEach(e => e.items.forEach(it => names.push(it.name)));
  const label = names.slice(0, 3).join('、') + (names.length > 3 ? '、他' + (names.length - 3) + '件' : '');
  const body = entries.map((e, i) =>
    '<div class="hub-ent"><span class="ml-no">' + (i + 1) + '</span>' +
    '<span class="hist-vol">' + escapeHtml(e.items.map(it => it.name).join('、')) + '</span></div>').join('');
  return '<div class="hub-hist"><button type="button" class="hist-row hub-histhd" onclick="hubHistToggle(\'supp\')">' +
    '<span class="hist-date">' + formatDate(t) + '</span>' +
    '<span class="hist-vol">' + escapeHtml(label) + '</span>' +
    '<span class="ex-toggle-icon hub-chev' + (hubAcc.supp ? ' is-open' : '') + '" id="hubSuppHistIc"></span></button>' +
    '<div class="hub-histbd' + (hubAcc.supp ? ' show' : '') + '" id="hubSuppHistBd">' + body + '</div></div>';
}
window.hubHistToggle = function (kind) { /* サプリ履歴専用（食事は hubMealHistToggleDay。v409） */
  hubAcc[kind] = !hubAcc[kind];
  const bd = document.getElementById('hubSuppHistBd');
  const ic = document.getElementById('hubSuppHistIc');
  if (bd) bd.classList.toggle('show', hubAcc[kind]);
  if (ic) ic.classList.toggle('is-open', hubAcc[kind]);
};
function renderHub() {
  const el = document.getElementById('hubBody');
  if (!el) return;
  el.innerHTML =
    '<div class="hub-sec"><div class="hub-h">体重入力</div>' + weightFormHtml() + '</div>' +
    '<div class="hub-sec"><div class="hub-h">睡眠入力</div>' + sleepFormHtml() + fatigueHtml() + '</div>' +
    '<div class="hub-sec"><div class="hub-h">食事セット一覧</div>' + hubMealPresetsHtml() + hubMealHistoryHtml() + '</div>' +
    '<div class="hub-sec"><div class="hub-h">マイレシピ一覧</div>' + hubRecipesHtml() + '</div>' +
    '<div class="hub-sec"><div class="hub-h">サプリセット一覧</div>' + hubSuppPresetsHtml() + hubSuppHistoryHtml() + '</div>';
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
  hubAcc = { meal: false, supp: false }; hubMealHistOpen = ''; hubMealEntOpen = -1; hubPAcc = { m: -1, s: -1 }; hubRecipeOpen = -1; hubRecipeGram = ''; /* 食事モードを出たらホームの一覧アコーディオンも閉じる（v328） */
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
  mealEditPreset = -1;
}
window.leaveMealPage = function () { if (!mealEl) return; removeMealPage(); leaveLayer(); };

/* ===== 食事管理（サンプルv5の形：合計→登録欄→プリセット。保存先は app-core の simple_meals） ===== */
let mealDate = null;                 /* 表示中の日付（開くたび今日） */
let mealAcc = { e: -1, p: -1, pm: '' }; /* 開いているアコーディオン */
let mealDraft = { items: [] };       /* 入力フォームで作っている食事 {items}（常時表示・日付を変えても残す） */
let mealEditPreset = -1;        /* フォームで編集中のプリセット番号（-1 = 通常の記録フォーム） */
let mealNewPreset = null;       /* セット登録タブで作成中の新規プリセット {name, items}（完了を押すまで登録されない） */
let mealEditEntry = null;       /* 枠編集中 {e, items:作業コピー}（null = 通常）。入口は日シートだけ */
let mealPendingEdit = null;     /* 日シートから開いた時の枠編集予約 {e} */
let mealSheetEdit = false;      /* 日シートから開いた枠編集は、キャンセル／更新でトップ（カレンダー）へ戻る */
let mealNewRecipe = null;       /* マイレシピタブで作成中の新規マイレシピ {items}（「完了」でそのまま一覧に入って登録される） */
let mealRecipeOpen = -1;        /* 展開中のマイレシピ番号（-1 = 全部閉じている） */
let mealRecipeFinDrafts = {};   /* 開いた中の完成重量の未保存入力 {番号: 文字列}（開閉・画面移動でも消さない） */
let mealRecipeNameEdit = -1;    /* 一覧で名前編集中のマイレシピ番号（-1 = 通常。セット一覧と同じ形） */
let mealEditRecipe = -1;        /* フォームで編集中のマイレシピ番号（-1 = 通常） */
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
  if (mealNewRecipe) return { mode: 'newrecipe', items: mealNewRecipe.items };
  if (mealEditPreset >= 0 && mealStore.presets[mealEditPreset]) return { mode: 'edit', items: mealEditWork ? mealEditWork.items : [] };
  if (mealNewPreset) return { mode: 'new', items: mealNewPreset.items };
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
                   form: form, loaded: Object.assign({}, form), justLoaded: true };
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
    /* 微量栄養素は名前とグラムが同じ時だけ引き継ぐ（変わったら古い値が嘘になるため落とす） */
    if ((orig.mi || orig.miPartial) && (item.name !== orig.name || item.g !== orig.g)) {
      delete item.mi; delete item.miPartial;
    }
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

/* ===== マイレシピ（v324、v401でタブ化。材料の総量で登録し、グラムで小分けして1品として記録） ===== */
function mealRecipes() { return (mealStore && Array.isArray(mealStore.recipes)) ? mealStore.recipes : []; }
function recipeDictByName() {
  const byName = {}, D = window.PPLFoodData;
  if (D) D.groups.forEach(g => g.ks.forEach(k => { if (k.mi) byName[k.fn] = k; }));
  return byName;
}
const mrRound = (v, d) => { const m = Math.pow(10, d); return Math.round(v * m) / m; };
/* 材料合計から100gあたりの確定値を作る。完成重量が無ければ材料合計で割る。
   微量栄養素は辞書名と一致する材料だけ合算し、一致しない材料があれば一部不明にする */
const RECIPE_INCOMPLETE_MSG = 'PFCやグラムが未入力の材料があるため、マイレシピに登録できません。材料をそろえてください';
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
    const k = byName[it.name];
    if (k) k.mi.forEach((v, i) => { mi[i] += v * it.g / 100; });
    else partial = true;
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
  if (v && mealRecipes().some((x, xi) => xi !== ri && x.name === v)) { window.alert('同じ名前のマイレシピがあります'); return false; }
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
  renderMeal();
};
/* マイレシピの中身（材料・総量）。グラム入力と記録はホームだけ（ctx = 'hub'）。
   マイレシピタブ（ctx = 'meal'）では記録せず、完成重量と保存を出す（v404） */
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
  if (!recipes.length) return '<div class="hub-h ml-pset-h">マイレシピ一覧</div>' +
    '<div class="ml-empty">マイレシピなし（上のフォームで材料の総量を集めて「完了」を押すと登録できます）</div>';
  return '<div class="hub-h ml-pset-h">マイレシピ一覧</div>' + recipes.map((r, ri) => {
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
      '<button type="button" class="ml-icobtn" onclick="mealRecipeDelete(' + ri + ')" aria-label="マイレシピを削除">✕</button>' +
      '<button type="button" class="ml-chevbtn" onclick="mealToggleRecipe(' + ri + ')" aria-label="マイレシピを開く"><span class="ex-toggle-icon' + (open ? ' is-open' : '') + '"></span></button></div>' +
      '<div class="ml-bd">' + (open ? mealRecipeBody(ri, 'meal') : '') + '</div></div>';
  }).join('');
}
window.mealRecipeRowTap = function (e, ri) { if (e.target.closest('button') || e.target.closest('.ml-nametap')) return; mealToggleRecipe(ri); };
/* ホームのマイレシピ一覧：記録専用（編集・赤✕なし）。行は食事セット一覧と同じ形で、
   左に番号・名前、右にkcal・記録・シェブロン。記録を押すと開いてグラム入力が出る */
function hubRecipesHtml() {
  const recipes = mealRecipes();
  if (!recipes.length) return '<div class="ml-empty">マイレシピなし</div>';
  return recipes.map((r, ri) => {
    const open = hubRecipeOpen === ri;
    return '<div class="ml-card ml-pcard hub-rcard' + (open ? ' open' : '') + '"><div class="ml-hd" onclick="hubRecipeRowTap(event,' + ri + ')">' +
    '<span class="ml-no">' + (ri + 1) + '</span>' +
    '<span class="ml-pname mr-hname">' + escapeHtml(r.name || '名前なし') + '</span>' +
    '<span class="ml-mk"><b>' + mlFmt(r.per100.kcal) + '</b> kcal<span class="mr-per">/100g</span></span>' +
    '<button type="button" class="ex-edit" onclick="hubRecipeRecordStart(' + ri + ')">記録</button>' +
    '<button type="button" class="ml-chevbtn" onclick="hubToggleRecipe(' + ri + ')" aria-label="マイレシピを開く"><span class="ex-toggle-icon' + (open ? ' is-open' : '') + '"></span></button>' +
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
      const o = mealRecipeOpen === i;
      c.classList.toggle('open', o);
      const cv = c.querySelector('.ex-toggle-icon');
      if (cv) cv.classList.toggle('is-open', o);
      if (o) { const bd = c.querySelector('.ml-bd'); if (bd) bd.innerHTML = mealRecipeBody(i, 'meal'); }
    });
  });
  if (next >= 0) mlScrollCardBottom(cards[next], document.getElementById('mealBody'));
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
    if (bd) {
      bd.classList.toggle('show', o);
      if (o) bd.innerHTML = mealRecipeBody(i, 'hub');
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
    mealStore.days[t].push({ items: [item], src: 'recipe', srcName: r.name || 'マイレシピ' }); /* 由来は記録時点で固定（v409） */
  })) { closePad(); hubRecipeGram = ''; hubRecipeOpen = -1; window.alert('記録した'); renderHub(); }
};
window.mealRecipeDelete = async function (ri) {
  closePad();
  const r = mealRecipes()[ri];
  if (!r) return;
  if (!(await askConfirm('マイレシピ「' + escapeHtml(r.name) + '」を削除しますか？', '削除'))) return;
  if (mealMut(() => { mealStore.recipes.splice(ri, 1); })) {
    if (mealRecipeOpen === ri) mealRecipeOpen = -1; else if (mealRecipeOpen > ri) mealRecipeOpen--;
    const nd = {}; Object.keys(mealRecipeFinDrafts).forEach(k => { const n = Number(k); if (n < ri) nd[n] = mealRecipeFinDrafts[k]; else if (n > ri) nd[n - 1] = mealRecipeFinDrafts[k]; }); mealRecipeFinDrafts = nd;
    if (mealRecipeNameEdit === ri) mealRecipeNameEdit = -1; else if (mealRecipeNameEdit > ri) mealRecipeNameEdit--;
    if (hubRecipeOpen === ri) { hubRecipeOpen = -1; hubRecipeGram = ''; } else if (hubRecipeOpen > ri) hubRecipeOpen--;
    if (mealEditRecipe === ri) { mealEditRecipe = -1; mealRecipeWork = null; mealNewRecipe = { items: [] }; } else if (mealEditRecipe > ri) mealEditRecipe--;
    window.alert('削除した');
    renderMeal();
  }
};
window.mealRecipeEditStart = function (ri) {
  const r = mealRecipes()[ri];
  if (!r) return;
  mealEditRecipe = ri;
  mealRecipeWork = { items: JSON.parse(JSON.stringify(r.items)) };
  mealEditPreset = -1; mealEditWork = null; mealNewPreset = null; mealNewRecipe = null; mealEditEntry = null; mealNameEdit = -1; mealRecipeNameEdit = -1;
  mealAcc = { e: -1, p: -1, pm: '' };
  renderMeal();
  const b = document.getElementById('mealBody');
  if (b) setTimeout(() => { b.scrollTop = 0; }, 30);
};
window.mealCancelRecipeEdit = function () {
  mealItemEdit = null;
  mealEditRecipe = -1; mealRecipeWork = null;
  mealNewRecipe = { items: [] }; /* キャンセルでもマイレシピタブに残る（空の新規作成へ） */
  renderMeal();
};
window.mealDelRecipeWorkItem = function (ii) { if (mealRecipeWork) { mealItemEditDeleted(ii); mealRecipeWork.items.splice(ii, 1); renderMeal(); } };
window.mealDelNewRecipeItem = function (ii) { if (mealNewRecipe) { mealItemEditDeleted(ii); mealNewRecipe.items.splice(ii, 1); renderMeal(); } };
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
  const fNewRecipe = (!fEntry && fEdit < 0 && fRecipe < 0 && mealNewRecipe) ? mealNewRecipe : null;
  const fNew = (!fEntry && fEdit < 0 && fRecipe < 0 && !fNewRecipe && mealNewPreset) ? mealNewPreset : null;
  const fSetMode = fEdit >= 0 || fNew; /* セット登録タブ */
  const fRecipeMode = fRecipe >= 0 || fNewRecipe; /* マイレシピタブ（新規作成中／編集中） */
  const fItems = fEntry ? fEntry.items : fRecipe >= 0 ? mealRecipeWork.items : fNewRecipe ? fNewRecipe.items : fEdit >= 0 ? (mealEditWork ? mealEditWork.items : []) : fNew ? fNew.items : mealDraft.items;
  const fMode = fEntry ? 'entry' : fRecipe >= 0 ? 'recipe' : fNewRecipe ? 'newrecipe' : fEdit >= 0 ? 'edit' : fNew ? 'new' : 'draft';
  if (mealItemEdit && (mealItemEdit.mode !== fMode || mealItemEdit.idx >= fItems.length)) mealItemEdit = null;
  h += helpBtn('meals') + '<div class="hm-ord"><button type="button" class="' + (!fSetMode && !fRecipeMode ? 'cur' : '') + '" onclick="mealTabMode(\'item\')">個別記録</button>' +
    '<button type="button" class="' + (fSetMode ? 'cur' : '') + '" onclick="mealTabMode(\'preset\')">セット登録</button>' +
    '<button type="button" class="' + (fRecipeMode ? 'cur' : '') + '" onclick="mealTabMode(\'recipe\')">マイレシピ</button></div>';
  h += '<div class="ml-card ml-draft">' +
    (fEntry ? '<div class="ml-hd"><span class="ml-no gold">編集中' + (showDate ? '　' + dlabel : '') + '</span><button type="button" class="ex-edit" onclick="mealCancelEntryEdit()">キャンセル</button></div>'
      : showDate ? '<div class="ml-hd"><span class="ml-no gold">' + dlabel + '</span></div>' : '') +
    (fRecipe >= 0 ? '<div class="ml-hd"><span class="ml-no gold">編集中　' + escapeHtml(mealRecipes()[fRecipe].name || '名前なし') + '</span>' +
    '<button type="button" class="ex-edit" onclick="mealCancelRecipeEdit()">キャンセル</button></div>'
      : fEdit >= 0 ? '<div class="ml-hd"><span class="ml-no gold">編集中</span>' +
    '<button type="button" class="ex-edit" onclick="mealCancelPresetEdit()">キャンセル</button></div>'
      : fNewRecipe ? '<div class="ml-hd"><span class="ml-no gold">新規マイレシピ</span></div>'
      : fNew ? '<div class="ml-hd"><span class="ml-no gold">新規セット</span></div>' : '') +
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
    mealItemRows(fItems, fEntry ? 'mealDelEntryEditItem' : fRecipe >= 0 ? 'mealDelRecipeWorkItem' : fNewRecipe ? 'mealDelNewRecipeItem' : fEdit >= 0 ? 'mealDelEditWorkItem' : fNew ? 'mealDelNewPresetItem' : 'mealDelDraftItem',
      mealItemEdit ? mealItemEdit.idx : -1) +
    (mealItemEdit ? '<div class="ml-acts"><button type="button" class="ml-go" onclick="mealItemEditApply()">変更を反映</button>' +
        '<button type="button" class="ml-addbtn" onclick="mealItemEditCancel()">キャンセル</button></div>' +
        '</div></div>'
      : fEntry ? '<div class="ml-acts"><button type="button" class="ml-addbtn" onclick="mealAddManual()">食品追加</button>' +
        '<button type="button" class="ml-go" onclick="mealEntryUpdate()">更新</button></div></div></div>'
      : '<div class="ml-acts"><button type="button" class="ml-addbtn" onclick="mealAddManual()">食品追加</button>' +
        '<button type="button" class="ml-go" onclick="mealFormDone()">' + (fSetMode || fRecipeMode ? '完了' : '記録') + '</button></div>' +
        '</div></div>');
  if (fRecipeMode) h += mealRecipesHtml(); /* マイレシピ一覧はマイレシピタブの時だけ出す */
  if (fSetMode) h += (mealStore.presets.length ? '<div class="hub-h ml-pset-h">セット一覧</div>' : '') + mealStore.presets.map((pr, pi) => { /* セット一覧はセット登録の時だけ出す（個別記録では二重になるため） */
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
  if (!fSetMode && !fRecipeMode) h += mealHistoryHtml(); /* セット登録・マイレシピの時は履歴を隠す（部品自体は残す） */
  body.innerHTML = h;
  mealCandReset();
  if (mealItemEdit) { mealFormRestore(mealItemEdit.form); mealItemEdit.justLoaded = false; }
  mealStore.presets.forEach((pr, pi) => { window['mealDelPresetItem_' + pi] = ii => { mealMut(() => { mealStore.presets[pi].items.splice(ii, 1); }); renderMeal(); }; });
}
let mealEditWork = null;      /* preset edit working copy */
let mealNameEdit = -1;        /* list name-editing preset index */
function mealResetMode() { mealItemEdit = null; mealNewPreset = null; mealEditPreset = -1; mealEditWork = null; mealNameEdit = -1; mealNewRecipe = null; mealRecipeOpen = -1; mealEditRecipe = -1; mealRecipeNameEdit = -1; /* 完成重量の未保存入力は画面を離れても残す（保存で確定するまで） */ mealRecipeWork = null; mealAcc = { e: -1, p: -1, pm: '' }; }
window.mealCancelPresetEdit = function () { mealItemEdit = null; mealEditPreset = -1; mealEditWork = null; mealNewPreset = { name: '', items: [] }; renderMeal(); }; /* キャンセルでもセット登録に残る（空の新規セットへ） */
window.mealDelEditWorkItem = function (ii) { if (mealEditWork) { mealItemEditDeleted(ii); mealEditWork.items.splice(ii, 1); renderMeal(); } };
function mealNameCommit(pi) { const i = document.getElementById('mealNameEditIn'); const v = i ? i.value.trim().slice(0, 4) : (mealStore.presets[pi] ? mealStore.presets[pi].name : ''); let ok = true; if (mealStore.presets[pi] && mealStore.presets[pi].name !== v) ok = mealMut(() => { mealStore.presets[pi].name = v; }); mealNameEdit = -1; return ok; }
window.mealNameEditStart = function (pi) { if (mealNameEdit === pi) return; if (mealNameEdit >= 0 && !mealNameCommit(mealNameEdit)) { renderMeal(); return; } mealNameEdit = pi; renderMeal(); setTimeout(() => { const i = document.getElementById('mealNameEditIn'); if (i) { i.focus(); try { i.select(); } catch (e) {} } }, 30); };
window.mealNameSave = function (pi) { if (mealNameEdit !== pi) return; mealNameCommit(pi); renderMeal(); };
let mealHistDays = 5; /* 履歴の表示日数（この画面を開いている間だけ保持） */
function mealHistoryHtml() {
  const dates = Object.keys(mealStore.days).filter(d => (mealStore.days[d] || []).length).sort().reverse();
  let h = '';
  if (!dates.length) return h + '<div class="ml-empty">食事の記録はまだありません。上のフォームから記録すると、ここに残ります。</div>'; /* 初回案内（v407） */
  h += '<div class="hist-pager"><button type="button" class="hist-pbtn"' + (mealHistDays <= 5 ? ' disabled' : '') + ' onclick="mealHistStep(-5)">− 5日</button>' +
    '<button type="button" class="hist-pbtn"' + (mealHistDays >= dates.length ? ' disabled' : '') + ' onclick="mealHistStep(5)">＋ 5日</button></div>';
  h += '<div class="ml-note">記録の修正・削除は、トップのカレンダーで日付をタップ</div>';
  h += dates.slice(0, mealHistDays).map(d => {
    const s = mealDayPfc(d);
    return '<div class="hist-row">' +
      '<span class="hist-date">' + formatDate(d) + '</span>' +
      '<span class="hist-vol">総kcal: ' + mlFmt(mealDayKcal(d)) + ' kcal</span>' +
      '<span class="hist-vol">総PFC: ' + pfcTripleText(s, ' ', Math.round, '') + pfcNoteHtml(s) + '</span></div>';
  }).join('');
  return h;
}
window.mealHistStep = function (n) { mealHistDays = Math.max(5, mealHistDays + n); renderMeal(); };
window.mealTabMode = function (mode) {
  if (mealItemEdit) { window.alert('品目の編集中です。先に「変更を反映」か「キャンセル」を押してください'); return; }
  if (mealEditEntry) return; /* 枠編集は個別記録側の扱いのまま（タブ切替では離れない） */
  const cur = (mealEditRecipe >= 0 || mealNewRecipe) ? 'recipe' : (mealEditPreset >= 0 || mealNewPreset) ? 'preset' : 'item';
  if (mode === cur) return;
  /* 完了を押さずに他タブへ離れたら、セット／マイレシピの作りかけと編集中は破棄する。
     個別記録の作りかけ（mealDraft）は保持する */
  mealNewPreset = null; mealEditPreset = -1; mealEditWork = null;
  mealNewRecipe = null; mealEditRecipe = -1; mealRecipeWork = null;
  mealRecipeOpen = -1; /* 完成重量の未保存入力（mealRecipeFinDrafts）はタブを離れても残す */
  mealNameEdit = -1; mealRecipeNameEdit = -1;
  mealAcc = { e: -1, p: -1, pm: '' };
  if (mode === 'preset') mealNewPreset = { name: '', items: [] };
  else if (mode === 'recipe') mealNewRecipe = { items: [] };
  renderMeal();
};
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
/* 開いたカードの下端（ボタン）が下タブに隠れていたら、見える所まで送る（v328。v326のマイレシピと同じ送り方） */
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
      const o = mealAcc.e === i;
      c.classList.toggle('open', o);
      const cv = c.querySelector('.ex-toggle-icon');
      if (cv) cv.classList.toggle('is-open', o);
    });
  });
};
window.mealTogglePreset = function (pi, mode) {
  if (mode === 'edit') {
    if (mealEditPreset === pi) { mealEditPreset = -1; mealEditWork = null; }
    else { mealEditPreset = pi; mealEditWork = { items: JSON.parse(JSON.stringify(mealStore.presets[pi].items)) }; mealEditEntry = null; mealNewPreset = null; mealNewRecipe = null; mealEditRecipe = -1; mealRecipeWork = null; mealNameEdit = -1; mealAcc = { e: -1, p: -1, pm: '' }; }
    renderMeal();
    if (mealEditPreset === pi) { const b = document.getElementById('mealBody'); if (b) setTimeout(() => { b.scrollTop = 0; }, 30); }
    return;
  }
  if (mealNameEdit >= 0) return;
  if (mealEditPreset === pi) { mealEditPreset = -1; mealEditWork = null; renderMeal(); return; }
  const cards = document.querySelectorAll('#mealBody .ml-pcard');
  if (!cards.length) { if (mealAcc.p === pi && mealAcc.pm === mode) { mealAcc.p = -1; mealAcc.pm = ''; } else { mealAcc.p = pi; mealAcc.pm = mode; } renderMeal(); return; }
  mealKeepPos(cards[pi], () => {
    if (mealAcc.p === pi && mealAcc.pm === mode) { mealAcc.p = -1; mealAcc.pm = ''; } else { mealAcc.p = pi; mealAcc.pm = mode; }
    cards.forEach((c, i) => {
      const o = mealAcc.p === i;
      c.classList.toggle('open', o);
      const cv = c.querySelector('.ex-toggle-icon');
      if (cv) cv.classList.toggle('is-open', o);
      if (o) { const bd = c.querySelector('.ml-bd'); if (bd) bd.innerHTML = mealPresetBody(i); }
    });
  });
  if (mealAcc.p === pi) mlScrollCardBottom(cards[pi], document.getElementById('mealBody'));
};
window.mealRegister = function (pi) {
  const pr = mealStore.presets[pi];
  if (!pr || !pr.items.length) { window.alert('食品が入ってない'); return; }
  const copy = pr.items.map(it => ({ ...it }));
  if (mealMut(() => {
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
  if (mealNewRecipe) { mealNewRecipe.items.push(item); return true; }
  if (mealNewPreset) { mealNewPreset.items.push(item); return true; }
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
    mealNewRecipe = { items: [] }; mealRecipeOpen = ri;
    hubRecipeOpen = -1; hubRecipeGram = '';
    window.alert('更新した');
    renderMeal(); return;
  }
  if (mealNewRecipe) {
    if (!mealNewRecipe.items.length) { window.alert('食品が入ってない'); return; }
    if (!recipeItemsComplete(mealNewRecipe.items)) { window.alert(RECIPE_INCOMPLETE_MSG); return; }
    if (mealRecipes().length >= 50) { window.alert('マイレシピは50件までです'); return; }
    const items = JSON.parse(JSON.stringify(mealNewRecipe.items));
    const per = recipePer100(items, null);
    if (!per) { window.alert(RECIPE_INCOMPLETE_MSG); return; }
    const recipe = { name: '', items: items, finishedG: null,
      per100: { kcal: per.kcal, p: per.p, f: per.f, c: per.c, mi: per.mi, miPartial: per.miPartial } };
    if (!mealMut(() => {
      if (!Array.isArray(mealStore.recipes)) mealStore.recipes = [];
      mealStore.recipes.push(recipe);
    })) { renderMeal(); return; }
    const ri = mealStore.recipes.length - 1;
    mealNewRecipe = { items: [] }; /* 完了でもマイレシピタブに残り、空の新規作成に戻る */
    mealRecipeOpen = -1; /* 一覧に入れた直後はアコーディオンを閉じたまま */
    hubRecipeOpen = -1; hubRecipeGram = '';
    window.alert('登録した');
    renderMeal();
    const card = document.querySelector('#mealBody .ml-rcard[data-ri="' + ri + '"]');
    const body = document.getElementById('mealBody');
    if (card && body) {
      const dy = card.getBoundingClientRect().bottom - (body.getBoundingClientRect().bottom - 104);
      if (dy > 0) body.scrollBy({ top: dy, behavior: 'smooth' });
    }
    return;
  }
  if (mealNewPreset) {
    const np = mealNewPreset;
    if (!np.items.length) { window.alert('食品が入ってない'); return; }
    if (mealMut(() => { mealStore.presets.push({ name: '', items: np.items }); })) {
      mealNewPreset = { name: '', items: [] }; /* 完了でもセット登録に残る（空の新規セットへ。作ったセットは下の一覧で開いて見せる） */
      mealAcc = { e: -1, p: mealStore.presets.length - 1, pm: 'view' };
    }
    renderMeal(); return;
  }
  if (mealEditPreset >= 0) { const pi = mealEditPreset; const wk = mealEditWork; if (wk && !wk.items.length) { window.alert('食品が入ってない'); return; } if (wk && !mealMut(() => { mealStore.presets[pi].items = wk.items; })) { renderMeal(); return; } mealEditPreset = -1; mealEditWork = null; mealAcc = { e: -1, p: -1, pm: '' }; mealNewPreset = { name: '', items: [] }; renderMeal(); return; } /* 完了でもセット登録に残る（空の新規セットへ） */
  mealCommitDraft();
}
window.mealDelNewPresetItem = function (ii) { if (mealNewPreset) { mealItemEditDeleted(ii); mealNewPreset.items.splice(ii, 1); renderMeal(); } };
window.mealCommitDraft = function () {
  if (!mealDraft || !mealDraft.items.length) { window.alert('食品が入ってない'); return; }
  const items = mealDraft.items;
  if (mealMut(() => {
    if (!mealStore.days[mealDate]) mealStore.days[mealDate] = [];
    mealStore.days[mealDate].push({ items: items, src: 'manual', srcName: '個別記録' }); /* 由来（v409） */
  })) { mealDraft = { items: [] }; window.alert('記録した'); renderMeal(); }
};
/* ================= サプリ（食事ページの流用。フィールドは名前＋グラムのみ、グラムはメモ専用） ================= */
let suppDate = null;
let suppAcc = { e: -1, p: -1, pm: '' };
let suppDraft = { items: [] };
let suppEditPreset = -1;
let suppNewPreset = null;       /* セット登録タブで作成中の新規プリセット（完了まで登録されない） */
let suppEditEntry = null;
let suppPendingEdit = null;
let suppSheetEdit = false;      /* 日シートから開いた枠編集は、キャンセル／更新でトップ（カレンダー）へ戻る */
function suppMut(fn) { const ok = transact(['supps'], fn); if (!ok) window.alert('保存できませんでした'); return ok; }
function suppMiText(it) {
  if (!Array.isArray(it.mi) || it.mi.length !== 10) return '';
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
  const fNew = (!fEntry && fEdit < 0 && suppNewPreset) ? suppNewPreset : null;
  const fItems = fEntry ? fEntry.items : fEdit >= 0 ? (suppEditWork ? suppEditWork.items : []) : fNew ? fNew.items : suppDraft.items;
  h += helpBtn('supp') + '<div class="hm-ord"><button type="button" class="' + ((fEdit >= 0 || fNew) ? '' : 'cur') + '" onclick="suppTabMode(\'item\')">個別記録</button>' +
    '<button type="button" class="' + ((fEdit >= 0 || fNew) ? 'cur' : '') + '" onclick="suppTabMode(\'preset\')">セット登録</button></div>';
  h += '<div class="ml-card ml-draft">' +
    (fEntry ? '<div class="ml-hd"><span class="ml-no gold">編集中' + (showDate ? '　' + dlabel : '') + '</span><button type="button" class="ex-edit" onclick="suppCancelEntryEdit()">キャンセル</button></div>'
      : showDate ? '<div class="ml-hd"><span class="ml-no gold">' + dlabel + '</span></div>' : '') +
    (fEdit >= 0 ? '<div class="ml-hd"><span class="ml-no gold">編集中</span>' +
    '<button type="button" class="ex-edit" onclick="suppCancelPresetEdit()">キャンセル</button></div>'
      : fNew ? '<div class="ml-hd"><span class="ml-no gold">新規セット</span></div>' : '') +
    '<div class="ml-bd show">' +
    '<div class="ml-frow"><input id="suppName" aria-label="サプリ名" class="ml-namein" type="text" placeholder="サプリ名" autocomplete="off">' +
    '<span class="set-unit gin-unit"><input id="suppG" aria-label="グラム（g）" class="ml-gin" type="text" readonly inputmode="none"><i>g</i></span></div>' +
    '<div class="ml-cap">グラムは空でも記録できます</div>' +
    '<div id="suppMiArea">' + suppMiAreaHtml() + '</div>' +
    suppItemRows(fItems, fEntry ? 'suppDelEntryEditItem' : fEdit >= 0 ? 'suppDelEditWorkItem' : fNew ? 'suppDelNewPresetItem' : 'suppDelDraftItem') +
    (fEntry ? '<div class="ml-acts"><button type="button" class="ml-addbtn" onclick="suppAddManual()">サプリ追加</button>' +
        '<button type="button" class="ml-go" onclick="suppEntryUpdate()">更新</button></div></div></div>'
      : '<div class="ml-acts"><button type="button" class="ml-addbtn" onclick="suppAddManual()">サプリ追加</button>' +
        '<button type="button" class="ml-go" onclick="suppFormDone()">' + ((fEdit >= 0 || fNew) ? '完了' : '記録') + '</button></div></div></div>');
  if (fEdit >= 0 || fNew) h += (suppStore.presets.length ? '<div class="hub-h ml-pset-h">セット一覧</div>' : '') + suppStore.presets.map((pr, pi) => { /* セット一覧はセット登録の時だけ出す */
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
  if (!(fEdit >= 0 || fNew)) h += suppHistoryHtml(); /* セット登録の時は履歴だけ隠す */
  h += stockHtml(); /* 残量チェッカーは履歴ではないので両タブとも残す */
  body.innerHTML = h;
  suppStore.presets.forEach((pr, pi) => { window['suppDelPresetItem_' + pi] = ii => { suppMut(() => { suppStore.presets[pi].items.splice(ii, 1); }); renderSupp(); }; });
}
let suppEditWork = null;
let suppNameEdit = -1;
function suppResetMode() { suppNewPreset = null; suppEditPreset = -1; suppEditWork = null; suppNameEdit = -1; suppAcc = { e: -1, p: -1, pm: '' }; }
window.suppCancelPresetEdit = function () { suppEditPreset = -1; suppEditWork = null; suppNewPreset = { name: '', items: [] }; renderSupp(); }; /* キャンセルでもセット登録に残る（空の新規セットへ） */
window.suppDelEditWorkItem = function (ii) { if (suppEditWork) { suppEditWork.items.splice(ii, 1); renderSupp(); } };
function suppNameCommit(pi) { const i = document.getElementById('suppNameEditIn'); const v = i ? i.value.trim().slice(0, 4) : (suppStore.presets[pi] ? suppStore.presets[pi].name : ''); let ok = true; if (suppStore.presets[pi] && suppStore.presets[pi].name !== v) ok = suppMut(() => { suppStore.presets[pi].name = v; }); suppNameEdit = -1; return ok; }
window.suppNameEditStart = function (pi) { if (suppNameEdit === pi) return; if (suppNameEdit >= 0 && !suppNameCommit(suppNameEdit)) { renderSupp(); return; } suppNameEdit = pi; renderSupp(); setTimeout(() => { const i = document.getElementById('suppNameEditIn'); if (i) { i.focus(); try { i.select(); } catch (e) {} } }, 30); };
window.suppNameSave = function (pi) { if (suppNameEdit !== pi) return; suppNameCommit(pi); renderSupp(); };
let suppHistDays = 5;
function suppHistoryHtml() {
  const dates = Object.keys(suppStore.days).filter(d => (suppStore.days[d] || []).length).sort().reverse();
  let h = '';
  if (!dates.length) return h + '<div class="ml-empty">サプリの記録はまだありません。上のフォームから記録すると、ここに残ります。</div>'; /* 初回案内（v407） */
  h += '<div class="hist-pager"><button type="button" class="hist-pbtn"' + (suppHistDays <= 5 ? ' disabled' : '') + ' onclick="suppHistStep(-5)">− 5日</button>' +
    '<button type="button" class="hist-pbtn"' + (suppHistDays >= dates.length ? ' disabled' : '') + ' onclick="suppHistStep(5)">＋ 5日</button></div>';
  h += '<div class="ml-note">記録の修正・削除は、トップのカレンダーで日付をタップ</div>';
  h += dates.slice(0, suppHistDays).map(d => {
    const names = [];
    suppStore.days[d].forEach(e => e.items.forEach(it => names.push(it.name)));
    const label = names.slice(0, 3).join('、') + (names.length > 3 ? '、他' + (names.length - 3) + '件' : '');
    return '<div class="hist-row">' +
      '<span class="hist-date">' + formatDate(d) + '</span>' +
      '<span class="hist-vol">' + escapeHtml(label) + '</span></div>';
  }).join('');
  return h;
}
window.suppHistStep = function (n) { suppHistDays = Math.max(5, suppHistDays + n); renderSupp(); };
window.suppTabMode = function (mode) {
  if (mode === 'preset') {
    if (suppEditEntry || suppEditPreset >= 0 || suppNewPreset) return;
    suppNewPreset = { name: '', items: [] };
    suppNameEdit = -1;
    suppAcc = { e: -1, p: -1, pm: '' };
    renderSupp();
  } else {
    suppResetMode();
    renderSupp();
  }
};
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
  if (!stockOpen) { stockEdit = -1; renderSupp(); return; } /* 閉じたら編集中の下書きを破棄 */
  const card = document.querySelector('#mealSuppTab .stock-card');
  if (!card) { renderSupp(); return; }
  const bd = card.querySelector('.ml-bd'); if (bd) bd.classList.toggle('show', stockOpen);
  const cv = card.querySelector('.ex-toggle-icon'); if (cv) cv.classList.toggle('is-open', stockOpen);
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
    if (transact(['stocks'], () => { stockStore[stockEdit] = item; })) { stockEdit = -1; window.alert('登録し直した'); renderSupp(); }
    return;
  }
  if (stockStore.length >= 5) { window.alert('登録は5件まで'); return; }
  if (transact(['stocks'], () => { stockStore.push(item); })) { window.alert('登録した'); renderSupp(); }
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
      const o = suppAcc.e === i;
      c.classList.toggle('open', o);
      const cv = c.querySelector('.ex-toggle-icon');
      if (cv) cv.classList.toggle('is-open', o);
    });
  });
};
window.suppTogglePreset = function (pi, mode) {
  if (mode === 'edit') {
    if (suppEditPreset === pi) { suppEditPreset = -1; suppEditWork = null; }
    else { suppEditPreset = pi; suppEditWork = { items: JSON.parse(JSON.stringify(suppStore.presets[pi].items)) }; suppEditEntry = null; suppNewPreset = null; suppNameEdit = -1; suppAcc = { e: -1, p: -1, pm: '' }; }
    renderSupp();
    if (suppEditPreset === pi) setTimeout(() => window.scrollTo(0, 0), 30);
    return;
  }
  if (suppNameEdit >= 0) return;
  if (suppEditPreset === pi) { suppEditPreset = -1; suppEditWork = null; renderSupp(); return; }
  const cards = document.querySelectorAll('#mealSuppTab .ml-pcard');
  if (!cards.length) { if (suppAcc.p === pi && suppAcc.pm === mode) { suppAcc.p = -1; suppAcc.pm = ''; } else { suppAcc.p = pi; suppAcc.pm = mode; } renderSupp(); return; }
  keepPos(cards[pi], () => {
    if (suppAcc.p === pi && suppAcc.pm === mode) { suppAcc.p = -1; suppAcc.pm = ''; } else { suppAcc.p = pi; suppAcc.pm = mode; }
    cards.forEach((c, i) => {
      const o = suppAcc.p === i;
      c.classList.toggle('open', o);
      const cv = c.querySelector('.ex-toggle-icon');
      if (cv) cv.classList.toggle('is-open', o);
      if (o) { const bd = c.querySelector('.ml-bd'); if (bd) bd.innerHTML = suppPresetBody(i); }
    });
  });
  if (suppAcc.p === pi) mlScrollCardBottom(cards[pi], null);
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
  if (suppNewPreset) { suppNewPreset.items.push(item); return true; }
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
window.suppFormDone = function () {
  const nameEmpty = !(((document.getElementById('suppName') || {}).value || '').trim());
  const hasNums = ((document.getElementById('suppG') || {}).value || '') !== '';
  if (nameEmpty && hasNums && !suppFormMiValues().some(v => v > 0)) { window.alert('サプリ名を入れて'); return; }
  const item = suppReadFormItem();
  if (item && !suppPushFormItem(item)) return;
  if (item) suppFormMi = [];
  if (suppNewPreset) {
    const np = suppNewPreset;
    if (!np.items.length) { window.alert('サプリが入ってない'); return; }
    if (suppMut(() => { suppStore.presets.push({ name: '', items: np.items }); })) {
      suppNewPreset = { name: '', items: [] }; /* 完了でもセット登録に残る（空の新規セットへ。作ったセットは下の一覧で開いて見せる） */
      suppAcc = { e: -1, p: suppStore.presets.length - 1, pm: 'view' };
    }
    renderSupp(); return;
  }
  if (suppEditPreset >= 0) { const pi = suppEditPreset; const wk = suppEditWork; if (wk && !wk.items.length) { window.alert('サプリが入ってない'); return; } if (wk && !suppMut(() => { suppStore.presets[pi].items = wk.items; })) { renderSupp(); return; } suppEditPreset = -1; suppEditWork = null; suppAcc = { e: -1, p: -1, pm: '' }; suppNewPreset = { name: '', items: [] }; renderSupp(); return; } /* 完了でもセット登録に残る（空の新規セットへ） */
  suppCommitDraft();
};
window.suppDelNewPresetItem = function (ii) { if (suppNewPreset) { suppNewPreset.items.splice(ii, 1); renderSupp(); } };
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
    editType = viewDef().days[0]; /* 初期タブは見ている分割の初日 */
    const o = document.getElementById('menuEditor');
    if (o && !o.dataset.bound) {
      o.dataset.bound = '1';
      o.addEventListener('click', onEditorClick);
      o.addEventListener('input', onEditorInput);
      o.addEventListener('compositionend', onEditorInput);
    }
    return () => safe(() => { renderMenuSummary(); renderEditor(); });
  });
};
function removeEditPage() { if (!editEl) return; editEl.hidden = true; editEl = null; draft = null; override = null; viewTypeSel = null; requestRender({ view: 'home' }); } /* 編集から戻ったらホームの部位選択は今日へ（v389。保存・キャンセルは編集に残るので対象外） */
window.leaveEditPage = async function () {
  if (!editEl) return;
  if (draftDirty() && !(await askConfirm('保存していない変更があります。破棄して閉じますか？', '破棄'))) return;
  removeEditPage(); leaveLayer();
};

/* ===== 画面更新の入口（描画はここだけ。データを変える側は requestRender を1操作につき1回呼ぶ）
   scope … 文字列 'w' | 'c' | 'menu' | 'all'、または { w, c, menu, view }
     w … トレ記録・部位が変わった ／ c … 有酸素が変わった ／ menu … メニュー（テンプレート）が変わった
     view … データは変えず、その画面の表示だけ更新する（'home' | 'settings' | 'calendar'）
   どの変更でどの画面を描くか（見えていないホーム／月間・設定は描かず、タブを開いたとき view 付きで描く）
     履歴リスト … w ／ 有酸素リスト … c ／ 分析（今週・今月・週間推移・月間推移） … w, c, view=settings
     カレンダー＋トップ … w, c, view=calendar（トップ表示中のみ） ／ メニュー表示 … menu, view=settings
     ホーム … w, menu, view=home ／ 開いている日付シート … w, c
   描く順は固定（リスト → 分析 → カレンダー → メニュー → ホーム → シート）。1つ失敗しても後続は描く ===== */
const isShown = id => { const e = document.getElementById(id); return !!e && !e.classList.contains('hidden'); };
const safe = fn => { try { fn(); } catch (e) { console.log(e); } };
const SCOPES = { w: { w: true }, c: { c: true }, menu: { menu: true }, all: { w: true, c: true, menu: true } };
function paint(s) {
  const data = !!(s.w || s.c);
  if (s.w) { safe(drawWorkoutList); safe(paintWorkoutCap); } /* 初回案内（v407）：保存・削除の直後に説明行を切り替える */
  if (s.c) safe(drawCardioList);
  if (isShown('tabContentSettings')) {
    if (data || s.view === 'settings') safe(renderAnalysis);
  }
  if (isShown('topPage')) {
    if (data || s.view === 'calendar' || s.view === 'top') { safe(renderCalendar); safe(renderTop); }
  }
  if (s.menu || s.view === 'settings') safe(renderMenuSummary);
  if (data || s.menu || s.view === 'settings') safe(paintDataUsage); /* 保存・削除・復元・メニュー変更のたびに最新へ */
  if ((s.w || s.menu || s.view === 'home') && isShown('tabContentHome')) safe(renderHome);
  if (data && sheetEl) safe(renderSheet); /* 日付ボトムシートが開いていれば最新化 */
}
window.requestRender = function (scope) {
  paint(typeof scope === 'string' ? (SCOPES[scope] || {}) : (scope || {}));
};

/* ===== 履歴の開閉（シェブロン） ===== */
function keepPos(el, fn) {
  if (!el) { fn(); return; }
  const y = el.getBoundingClientRect().top;
  fn();
  const dy = el.getBoundingClientRect().top - y;
  if (dy) window.scrollBy(0, dy);
}
function toggle(h, sel) {
  const body = h && h.nextElementSibling;
  if (!body) return;
  const hidden = body.classList.toggle('hidden');
  const ic = h.querySelector(sel);
  if (ic) ic.classList.toggle('is-open', !hidden);
}
/* シェブロンの向きを、開閉の実際の状態（.hidden の有無）に必ず合わせる（種目行 ∨＝閉 / ∧＝開） */
function syncChev(root) {
  if (!root) return;
  const all = sel => [...(root.matches(sel) ? [root] : []), ...root.querySelectorAll(sel)]; /* root 自身も対象に含める */
  all('[data-id]').forEach(r => {
    const c = r.querySelector('.ex-content'), ic = r.querySelector('.ex-toggle-icon');
    if (c && ic) ic.classList.toggle('is-open', !c.classList.contains('hidden'));
  });
}
window.toggleExerciseAccordion = h => {
  const sb = h.closest('#daySheet .sheet-box');
  if (sb && !sb.style.height) sb.style.height = sb.offsetHeight + 'px';
  closeSheetOthers(sb, h.closest('[data-id]')); /* v412：日シート内は区切りを跨いで1つだけ開く */
  toggle(h, '.ex-toggle-icon');
  syncChev(h.closest('[data-id]'));
};
/* 日シートのアコーディオン排他（v412）：開く行以外（トレーニング・食事・サプリ全部）を閉じる */
function closeSheetOthers(sb, keep) {
  if (!sb) return;
  sb.querySelectorAll('[data-id], [data-mid], [data-sid]').forEach(f => {
    if (f === keep) return;
    const c = f.querySelector('.ex-content');
    if (c && !c.classList.contains('hidden')) {
      c.classList.add('hidden');
      const ic = f.querySelector('.ex-toggle-icon');
      if (ic) ic.classList.remove('is-open');
    }
  });
}

/* ===== タイマー：終了時の発光・振動／時間表示を左右ボタンのギリギリまで拡大（要素が無くても止まらない） ===== */
const disp = document.getElementById('timerDisplay');
const card = disp ? disp.closest('.bg-gray-800') : null;
const tmCenter = disp ? disp.closest('.tm-center') : null;
/* 終了時の発光（timer-done）は timerSync が状態変化のときに切り替える（常時ポーリングしない） */
/* 中央の枠いっぱいに '00:00' が収まる文字サイズを決める。
   埋め込みフォント（DSEG7）で '00:00' を 100px 表示したときの幅は 346.4px（実測値）で固定のため、
   フォントの読み込み完了を待たず、最初からこの比率で計算する（待ち時間なし・はみ出しなし）。
   読み込み後に実測して、想定とズレていたら実測で決め直す（将来フォントを替えたときの保険） */
const DSEG_BASE = 346.4;
let fitW = 0, fitBase = 0;
function fitTimer(force) {
  if (!disp || !tmCenter) return;
  const w = tmCenter.clientWidth;
  if (!w) return;
  if (!force && w === fitW) return;
  fitW = w;
  disp.style.fontSize = Math.floor(Math.max(24, Math.min(140, 100 * (w - 2) / (fitBase || DSEG_BASE)))) + 'px';
}
function fitTimerVerify() {
  if (!disp || !tmCenter || !tmCenter.clientWidth) return;
  const prev = disp.style.fontSize;
  const keep = disp.textContent;
  disp.textContent = '00:00';
  disp.style.fontSize = '100px';
  const base = disp.getBoundingClientRect().width;
  disp.textContent = keep;
  disp.style.fontSize = prev;
  if (base && Math.abs(base - DSEG_BASE) / DSEG_BASE > 0.02) { fitBase = base; fitTimer(true); }
}
if (tmCenter) {
  window.addEventListener('resize', () => fitTimer(true));
  if (typeof ResizeObserver === 'function') {
    try {
      const ro = new ResizeObserver(() => fitTimer());
      ro.observe(tmCenter);
      if (disp) ro.observe(disp);
    } catch (e) {}
  }
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => fitTimerVerify()).catch(() => {});
  if (document.fonts && document.fonts.load) { try { document.fonts.load('700 100px DSEG7', '00:00').then(() => fitTimerVerify()).catch(() => {}); } catch (e) {} }
  setTimeout(fitTimerVerify, 1500);
}
document.addEventListener('click', e => { if (e.target.closest('button')) buzz(10); });

/* ===== タイマー：数字の背後の円形・放射状の目盛りリング（計器風）
   残り時間 ÷ セット時間 に合わせて目盛りが点灯。START で12時の位置から時計回りに消えていく（待機中＝全点灯／0秒・アラーム中＝全消灯）
   数字の大きさ・タイマーの動作・音・バイブには触らない（index.html の変数 targetEndTime / lastTimerSec / alarmInterval を読むだけ） ===== */
const RING_N = 60;
let ringTicks = [], ringLit = -1;
function buildRing() {
  if (!tmCenter) return;
  const NS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('class', 'tm-ring');
  svg.setAttribute('viewBox', '0 0 100 100');
  svg.setAttribute('aria-hidden', 'true');
  const rc = document.createElementNS(NS, 'circle');
  rc.setAttribute('class', 'tm-rc');
  rc.setAttribute('cx', '50'); rc.setAttribute('cy', '50'); rc.setAttribute('r', '39');
  svg.appendChild(rc);
  for (let i = 0; i < RING_N; i++) {
    const a = i / RING_N * Math.PI * 2, major = i % 5 === 0, r0 = major ? 42 : 45, r1 = 48.5;
    const t = document.createElementNS(NS, 'line');
    t.setAttribute('class', 'tm-tk' + (major ? ' mj' : ''));
    t.setAttribute('x1', (50 + Math.sin(a) * r0).toFixed(2)); t.setAttribute('y1', (50 - Math.cos(a) * r0).toFixed(2));
    t.setAttribute('x2', (50 + Math.sin(a) * r1).toFixed(2)); t.setAttribute('y2', (50 - Math.cos(a) * r1).toFixed(2));
    svg.appendChild(t);
    ringTicks.push(t);
  }
  tmCenter.insertBefore(svg, tmCenter.firstChild);
}
function paintRing() {
  if (!ringTicks.length || !isShown('tabContentWorkout')) return;
  let frac = 0;
  if (targetEndTime && lastTimerSec > 0) frac = Math.max(0, Math.min(1, (targetEndTime - Date.now()) / (lastTimerSec * 1000)));
  else if (!alarmInterval && lastTimerSec > 0) frac = 1;
  const lit = frac > 0 ? Math.max(1, Math.ceil(frac * RING_N - 1e-9)) : 0;
  if (lit === ringLit) return;
  ringLit = lit;
  const off = RING_N - lit;
  ringTicks.forEach((t, i) => { const on = i >= off; t.classList.toggle('on', on); t.classList.toggle('hd', on && i === off); });
}
safe(buildRing);
/* タイマーの状態が変わったときだけ呼ばれる（app-core.js の syncTimerUi）。
   カウントダウン中だけ 100ms ごとにリングを描き、止まったらタイマーも止める */
let ringTimer = null;
function timerSync() {
  safe(paintRing);
  if (card) card.classList.toggle('timer-done', !!alarmInterval);
  if (targetEndTime) {
    if (!ringTimer) ringTimer = setInterval(() => { if (!targetEndTime) timerSync(); else safe(paintRing); }, 100);
  } else if (ringTimer) {
    clearInterval(ringTimer);
    ringTimer = null;
  }
}
window.timerSync = timerSync;
timerSync();

/* ===== 専用テンキー（kg／回／有酸素の分。OSのキーボードは出さない） =====
   ・入力欄は readonly。タップで金枠ハイライト＋画面下にテンキー
   ・. は kg のときだけ有効（1回だけ／小数点以下は2桁まで）
   ・完了：kg → 同じ行の回へ移動（テンキーは開いたまま）／回・分 → 閉じる ===== */
const PAD_SEL = '.weight-input, .reps-input, #cardioMinutes, #hiitWork, #hiitRest, #hiitRounds, #mealG, #mealKcal, #mealP, #mealF, #mealC, #suppG, #stockTotal, #stockDaily, .mr-gin, .mr-fin, .smi-in';
const CARDIO_MAX = 1440;
const padEl = document.createElement('div');
padEl.id = 'numpad';
padEl.setAttribute('aria-hidden', 'true');
padEl.innerHTML =
  '<button type="button" class="np-k" data-k="1">1</button>' +
  '<button type="button" class="np-k" data-k="2">2</button>' +
  '<button type="button" class="np-k" data-k="3">3</button>' +
  '<button type="button" class="np-k np-fn" data-k="back" aria-label="1文字削除">⌫</button>' +
  '<button type="button" class="np-k" data-k="4">4</button>' +
  '<button type="button" class="np-k" data-k="5">5</button>' +
  '<button type="button" class="np-k" data-k="6">6</button>' +
  '<button type="button" class="np-k np-fn" data-k="clear" aria-label="クリア">C</button>' +
  '<button type="button" class="np-k" data-k="7">7</button>' +
  '<button type="button" class="np-k" data-k="8">8</button>' +
  '<button type="button" class="np-k" data-k="9">9</button>' +
  '<button type="button" class="np-k np-fn" data-k="dot">.</button>' +
  '<button type="button" class="np-k np-w2" data-k="0">0</button>' +
  '<button type="button" class="np-k np-w2 np-ok" data-k="ok">完了</button>';
document.body.appendChild(padEl);
let padInput = null;
const padKind = el => (el.id === 'stockTotal' || el.id === 'stockDaily') ? 'amt' : el.classList.contains('mr-fin') ? 'fg' : (el.id === 'mealG' || el.id === 'suppG' || el.classList.contains('mr-gin')) ? 'g' : el.id === 'mealKcal' ? 'mealkcal' : (el.id === 'mealP' || el.id === 'mealF' || el.id === 'mealC') ? 'pfc' : el.classList.contains('smi-in') ? 'smi' : el.id === 'cardioMinutes' ? 'min' : el.id === 'bdKcal' ? 'kcal' : (el.id === 'hiitWork' || el.id === 'hiitRest') ? 'sec' : el.id === 'hiitRounds' ? 'round' : el.classList.contains('weight-input') ? 'kg' : 'rep';
function padLimitOk(kind, str) {
  const n = parseFloat(str);
  if (!isFinite(n)) return false;
  return kind === 'kg' ? n <= LIMITS.weight : kind === 'rep' ? n <= LIMITS.reps : kind === 'mealkcal' ? n <= 20000 : kind === 'kcal' ? n <= 6000 : kind === 'sec' ? n <= 3600 : kind === 'round' ? n <= 99 : kind === 'g' ? n <= 2000 : kind === 'fg' ? n <= 10000 : kind === 'pfc' ? n <= 999 : kind === 'smi' ? n <= 99999 : kind === 'amt' ? n <= 999999 : n <= CARDIO_MAX;
}
function syncPad() {
  const dot = padEl.querySelector('[data-k="dot"]');
  dot.disabled = !padInput || (padKind(padInput) !== 'kg' && padKind(padInput) !== 'pfc' && padKind(padInput) !== 'smi');
}
/* 下タブ(#bottomNav)は出したまま、その上にテンキーを載せる。高さを測って CSS 変数に渡す（本文の下余白に使う） */
const navEl = document.getElementById('bottomNav');
function padMetrics() {
  const st = document.documentElement.style;
  st.setProperty('--nav-h', (navEl ? navEl.offsetHeight : 0) + 'px');
  st.setProperty('--np-h', padEl.offsetHeight + 'px');
}
window.addEventListener('resize', () => { if (padInput) padMetrics(); });
function openPad(el) {
  if (padInput && padInput !== el) padInput.classList.remove('np-active');
  padInput = el;
  /* マイレシピのグラム欄・完成重量欄は、テンキーをボタンの下に差し込む（v325。画面下固定だとボタンが隠れてスクロールもできない） */
  const host = (el.classList.contains('mr-gin') || el.classList.contains('mr-fin')) ? el.closest('.ml-rcard, .hub-rcard') : null;
  const slot = host ? host.querySelector('.mr-padslot') : null;
  if (slot) { slot.appendChild(padEl); padEl.classList.add('np-inline'); }
  else { document.body.appendChild(padEl); padEl.classList.remove('np-inline'); }
  padEl.classList.toggle('np-over', !!(el.closest && el.closest('#exDetail, #achPage, #menuEditor, #bodyPage, #mealPage, #mealSuppTab, #mealHomeTab, #hubPage'))); /* 全画面ページの中の入力欄では、テンキーをページより手前に出す */
  padMetrics();
  el.classList.add('np-active');
  padEl.classList.add('show');
  padEl.setAttribute('aria-hidden', 'false');
  if (!padEl.classList.contains('np-inline')) document.body.classList.add('np-open');
  syncPad();
  setTimeout(() => {
    if (padInput !== el) return;
    if (padEl.classList.contains('np-inline')) {
      /* テンキー全体が下バー（中央の丸のはみ出し分まで）に隠れない所まで送る（v405）。
         食事タブは #mealBody の中、ホームは文書全体がスクロールする */
      const nav = [document.getElementById('mealNav'), navEl].find(n => n && getComputedStyle(n).display !== 'none');
      let limit = window.innerHeight;
      if (nav) {
        limit = nav.getBoundingClientRect().top;
        const c = nav.querySelector('.nav-c');
        if (c) limit = Math.min(limit, c.getBoundingClientRect().top);
      }
      const dy = padEl.getBoundingClientRect().bottom - (limit - 8);
      if (dy > 0) (el.closest('#mealBody') || window).scrollBy({ top: dy, behavior: 'smooth' });
    }
    else if (el.scrollIntoView) el.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }, 30);
}
function closePad() {
  if (padInput) padInput.classList.remove('np-active');
  padInput = null;
  padEl.classList.remove('np-inline');
  document.body.appendChild(padEl); /* 差し込み先が再描画で消えても、テンキー本体は失わない */
  padEl.classList.remove('np-over');
  padEl.classList.remove('show');
  padEl.setAttribute('aria-hidden', 'true');
  document.body.classList.remove('np-open');
}
function padPress(k) {
  if (!padInput || !padInput.isConnected) { closePad(); return; }
  const kind = padKind(padInput);
  let v = padInput.value;
  if (/^\d$/.test(k)) {
    const di = v.indexOf('.');
    if (di >= 0 && v.length - di - 1 >= 2) return; /* 小数点以下は2桁まで */
    const nx = v === '0' && di < 0 ? k : v + k;
    if (!padLimitOk(kind, nx)) return;
    v = nx;
  } else if (k === 'dot') {
    if (kind !== 'kg' && kind !== 'pfc' && kind !== 'smi') return;
    if (v.indexOf('.') >= 0) return; /* . は1回だけ */
    const nx = (v === '' ? '0' : v) + '.';
    if (!padLimitOk(kind, nx)) return;
    v = nx;
  } else if (k === 'back') {
    v = v.slice(0, -1);
  } else if (k === 'clear') {
    v = '';
  } else if (k === 'ok') {
    if (kind === 'kg') {
      const row = padInput.closest('.set-row');
      const next = row && row.querySelector('.reps-input');
      if (next) { openPad(next); return; }
    }
    if (kind === 'mealkcal') {
      const nx = document.getElementById('mealP');
      if (nx) { openPad(nx); return; }
    }
    if (kind === 'pfc') {
      const nx = padInput.id === 'mealP' ? document.getElementById('mealF') : padInput.id === 'mealF' ? document.getElementById('mealC') : null;
      if (nx) { openPad(nx); return; }
    }
    closePad();
    return;
  }
  padInput.value = v;
  padInput.dispatchEvent(new Event('input', { bubbles: true }));
}
document.addEventListener('click', e => {
  const t = e.target.closest(PAD_SEL);
  if (t) { openPad(t); return; }
  const k = e.target.closest('#numpad [data-k]');
  if (k && !k.disabled) padPress(k.dataset.k);
});
/* テンキーの窓口（index.html のフォームから呼ばれる）
   ・followNewRow … ＋セットのボタン：テンキーが開いていれば、追加した行の kg へ移す（古い行や画面外に残さない）。開いていなければ何もしない
   ・release … 行を削除するとき、テンキーがその行を指していれば閉じる */
window.Numpad = {
  close: closePad,
  followNewRow: function () {
    if (!padInput) return;
    const rows = document.querySelectorAll('#setsContainer .set-row');
    const next = rows.length && rows[rows.length - 1].querySelector('.weight-input');
    if (next) openPad(next); else closePad();
  },
  release: function (row) {
    if (row && padInput && row.contains(padInput)) closePad();
  }
};
/* 種目名など、通常のキーボードを使う欄に触れたらテンキーは閉じる */
document.addEventListener('focusin', e => {
  const t = e.target;
  if (t && t.closest && !t.closest(PAD_SEL) && /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName)) closePad();
});

/* ===== 折れ線グラフ（メイン線＝総合は金色・赤の実線＝推定1RMは固定） ===== */
let gid = 0;
function curvePath(P) {
  /* 折れ線：全データ点を直線で結ぶ（滑らかな曲線は実在しない値を描くため廃止。ひでぴ決定 2026-11-27） */
  const f = x => x.toFixed(1);
  return 'M' + P.map(p => f(p[0]) + ',' + f(p[1])).join(' L');
}
function line(v, w, h, dates, rm, lab, ax, tap, goal) {
  const n = v.length;
  if (n < 2) return '';
  const big = !!dates, fmtL = lab || fmtD; /* lab … x軸ラベルの整形（省略時は M/D） */
  const hasRm = big && Array.isArray(rm) && rm.length === n && rm.some(x => x > 0);
  const cs = getComputedStyle(document.documentElement);
  const AG = (cs.getPropertyValue('--gold') || '').trim() || '#c9a96a';
  const AH = (cs.getPropertyValue('--gold-hi') || '').trim() || '#dcc28a';
  const useAx = big && !!ax && ax.max > ax.min, fv = (ax && ax.fmtV) || (x => x); /* ax … 縦軸 { min, max, fmtV }。指定時は最小〜最大を固定し、左に目盛りを出す */
  const px = big ? (useAx ? 38 : 22) : 5, pt = big ? 26 : 8, pb = big ? (hasRm ? 36 : 24) : 8;
  const ppx = (useAx && ax.plotPx != null) ? ax.plotPx : px; /* 描画範囲だけ広げる場合（体重グラフ） */
  const xsOk = useAx && Array.isArray(ax.xs) && ax.xs.length === n; /* 日付軸モード：点の横位置を期間内の割合（0〜1）で指定する（食事ホームの体重グラフが摂取グラフと軸を合わせるため） */
  const toPts = arr => {
    const mn = useAx ? ax.min : Math.min(...arr), mx = useAx ? ax.max : Math.max(...arr), r = (mx - mn) || 1;
    return arr.map((y, i) => [ppx + (xsOk ? ax.xs[i] : i / (n - 1)) * (w - 2 * ppx), h - pb - (y - mn) / r * (h - pt - pb)]);
  };
  const f = x => x.toFixed(1);
  const P = toPts(v), d = curvePath(P);
  const id = 'g' + (++gid), L = P[n - 1];
  let grid = '';
  if (useAx) { /* 最小・中間・最大の目盛り線とラベル（単位は凡例側に出す） */
    [ax.min, (ax.min + ax.max) / 2, ax.max].forEach(t => {
      const y = h - pb - (t - ax.min) / (ax.max - ax.min) * (h - pt - pb);
      grid += '<line x1="' + ppx + '" y1="' + f(y) + '" x2="' + (w - ppx) + '" y2="' + f(y) + '" stroke="#2a2a2c"/>' +
        '<text x="' + (px - 6) + '" y="' + f(y + 3.5) + '" text-anchor="end" font-size="10.5" fill="#ddd6c4" font-family="Barlow Condensed,sans-serif">' + fv(t) + '</text>';
    });
  }
  let s = (hasRm ? '<div class="hm-leg"><span class="lg-g">総合</span><span class="lg-r">推定1RM</span></div>' : '') +
    '<svg ' + (big ? 'width="100%"' : 'width="' + w + '" height="' + h + '"') + ' viewBox="0 0 ' + w + ' ' + h + '">' +
    '<defs><linearGradient id="' + id + '" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="' + AG + '" stop-opacity=".3"/><stop offset="1" stop-color="' + AG + '" stop-opacity="0"/></linearGradient></defs>' + grid +
    '<path d="' + d + ' L' + f(L[0]) + ',' + (h - pb) + ' L' + f(P[0][0]) + ',' + (h - pb) + ' Z" fill="url(#' + id + ')"/>' +
    '<path class="ln" pathLength="1" d="' + d + '" fill="none" stroke="' + AG + '" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>';
  let P2 = null;
  if (hasRm) {
    P2 = toPts(rm);
    const d2 = curvePath(P2), L2 = P2[n - 1];
    s += '<path class="ln-rm" pathLength="1" d="' + d2 + '" fill="none" stroke="#d96b66" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>' +
      '<circle cx="' + f(L2[0]) + '" cy="' + f(L2[1]) + '" r="8" fill="#d96b66" opacity=".18"/>' +
      '<circle cx="' + f(L2[0]) + '" cy="' + f(L2[1]) + '" r="3.2" fill="#c0605a"/>';
  }
  s += '<circle cx="' + f(L[0]) + '" cy="' + f(L[1]) + '" r="' + (big ? 9 : 7) + '" fill="' + AG + '" opacity=".18"/>' +
    '<circle cx="' + f(L[0]) + '" cy="' + f(L[1]) + '" r="' + (big ? 3.5 : 2.5) + '" fill="' + AH + '"/>';
  if (big && goal > 0 && hasRm) { /* 目標ライン（推定1RMの目盛りに合わせた破線＋左端にラベル。範囲外は端に寄せる） */
    const mn = Math.min(...rm), mx = Math.max(...rm), r = (mx - mn) || 1;
    let gy = h - pb - (goal - mn) / r * (h - pt - pb);
    gy = Math.max(pt - 2, Math.min(h - pb + 2, gy));
    const gtxt = '目標' + (Math.round(goal * 10) / 10) + 'kg';
    const lw = [...gtxt].reduce((a, c) => a + (c.charCodeAt(0) > 255 ? 11 : 6.2), 0) + 10;
    const ly = gy - 15 < pt - 8 ? gy + 5 : gy - 16;
    s += '<line x1="' + ppx + '" y1="' + f(gy) + '" x2="' + (w - ppx) + '" y2="' + f(gy) + '" stroke="#ece8dd" stroke-width="1.2" stroke-dasharray="5 4" opacity=".85"/>' +
      '<rect x="' + f(px + 2) + '" y="' + f(ly) + '" width="' + f(lw) + '" height="15" rx="3" fill="#101012" opacity=".82"/>' +
      '<text x="' + f(px + 7) + '" y="' + f(ly + 11.5) + '" font-size="11" font-weight="700" fill="' + AH + '" font-family="Barlow Condensed,sans-serif">' + gtxt + '</text>';
  }
  if (big) {
    /* 日付の上の区切り線。目盛りあり（useAx）は0（min）の目盛り線と6px差で2重線になるため引かない（v397）。目盛りなしの詳細グラフはこの1本だけ */
    if (!useAx) s += '<line x1="' + ppx + '" y1="' + (h - pb + 6) + '" x2="' + (w - ppx) + '" y2="' + (h - pb + 6) + '" stroke="#2a2a2c"/>';
    const step = Math.max(1, Math.ceil(n / Math.max(1, Math.floor((w - 2 * ppx) / 26)))); /* 点が多いときは数字・日付を間引く（最新は必ず出す） */
    P.forEach((q, i) => {
      const last = i === n - 1;
      if ((n - 1 - i) % step !== 0) return;
      const lx = Math.min(Math.max(q[0], 15), w - 15); /* 端のラベルが切れないよう内側に寄せる */
      let ly = q[1] - 10, y2 = P2 ? Math.min(h - pb - 2, P2[i][1] + 15) : 0;
      if (P2 && Math.abs(ly - y2) < 13) { /* 2本の線が近いときは数字同士が重ならないよう上下へ逃がす */
        const mid = (ly + y2) / 2, top = ly <= y2;
        ly = mid + (top ? -7 : 7); y2 = mid + (top ? 7 : -7);
        ly = Math.max(11, Math.min(h - pb - 2, ly)); y2 = Math.max(11, Math.min(h - pb - 2, y2));
        if (Math.abs(ly - y2) < 13) { if (ly <= y2) y2 = Math.min(h - pb - 2, ly + 13); else ly = Math.min(h - pb - 2, y2 + 13); }
        if (Math.abs(ly - y2) < 13) { if (ly <= y2) ly = Math.max(11, y2 - 13); else y2 = Math.max(11, ly - 13); }
      }
      s += '<text x="' + f(lx) + '" y="' + f(ly) + '" text-anchor="middle" font-size="11" fill="' +
        (last ? '#ece8dd' : '#ddd6c4') + '" font-family="Barlow Condensed,sans-serif">' + fv(v[i]) + '</text>' +
        '<text x="' + f(lx) + '" y="' + (h - 5) + '" text-anchor="middle" font-size="11" fill="' + (tap && tap.sel === i ? AH : '#ddd6c4') + '" font-family="Barlow Condensed,sans-serif">' + fmtL(dates[i]) + '</text>';
      if (tap && tap.a) {
        const sp = (w - 2 * ppx) / (n - 1), hw = Math.min(48, sp);
        s += '<rect class="pt-hit" data-' + tap.a + '="pt" data-gi="' + i + '" x="' + f(q[0] - hw / 2) + '" y="' + (h - pb + 2) + '" width="' + f(hw) + '" height="' + (pb - 2) + '" fill="#fff" opacity="0"/>';
      }
      if (P2) {
        s += '<text x="' + f(P2[i][0]) + '" y="' + f(y2) + '" text-anchor="middle" font-size="10.5" fill="' +
          (last ? '#f29b96' : '#e89a95') + '" font-family="Barlow Condensed,sans-serif">' + rm[i] + '</text>';
      }
    });
  }
  let hits = '';
  if (tap && big) {
    if (tap.sel != null && P[tap.sel]) {
      hits += '<circle class="pt-sel" cx="' + f(P[tap.sel][0]) + '" cy="' + f(P[tap.sel][1]) + '" r="7"/>';
      if (P2 && P2[tap.sel]) hits += '<circle class="pt-sel-rm" cx="' + f(P2[tap.sel][0]) + '" cy="' + f(P2[tap.sel][1]) + '" r="6"/>';
    }

  }
  return s + hits + '</svg>';
}

/* ===== 推移の計算式（総回数フォールバックを廃止し、全種目を Σ(重量+回数×0.1) で統一。自重種目も他の種目と足並みを揃える） ===== */
function metric(sets) {
  return Number(sets.reduce((a, s) => a + s.weight + s.reps * 0.1, 0).toFixed(1));
}

/* ===== 推定1RM（その日の全セット中の最大値：重量 × (1 + 回数 / 30)） ===== */
function est1RM(sets) {
  let max = 0;
  sets.forEach(s => {
    if (s.weight > 0 && s.reps > 0) {
      const v = s.weight * (1 + s.reps / 30);
      if (v > max) max = v;
    }
  });
  return Number(max.toFixed(1));
}
function seriesAll(name) {
  const map = {};
  workouts.filter(w => w.name.trim() === name).forEach(w => { (map[w.dateStr] = map[w.dateStr] || []).push(...w.setList); });
  return Object.keys(map).sort().map(d => ({ d, v: metric(map[d]), rm: est1RM(map[d]) }));
}
function series(name) { return seriesAll(name).slice(-5); } /* ホームの展開グラフは直近5回 */

/* ===== 調子ラベル（日別推移 v の末尾で判定。同日は series() で合算済み。上から順に最初に当てはまったものを出す）
   プラトー検知！！：3回連続横ばい（n>=3 かつ a=b=c）                   plat（文字赤・枠金）
   絶好調！！　　　：2回連続で上昇（n>=3 かつ a>b>c）                   hot （金文字・金枠）
   上昇傾向　　　　：直近が上昇（a>b）                                  up  （金文字・金枠）
   停滞注意　　　　：2回横ばい（a=b。3回連続は上でプラトー）            flat（赤文字・赤枠）
   下降傾向　　　　：直近が下降（a<b）                                  down（赤文字・赤枠）
   記録なし　　　　：その種目の記録が1件もない                          none（白系・枠なし）
   記録が1回だけのときは比べる相手がないのでラベルは出さない ===== */
function trendOf(v) {
  const n = v.length;
  if (n === 0) return { cls: 'none', txt: '記録なし' };
  if (n < 2) return null;
  const a = v[n - 1], b = v[n - 2];
  if (n >= 3) {
    const c = v[n - 3];
    if (a === b && b === c) return { cls: 'plat', txt: 'プラトー検知！！' };
    if (a > b && b > c) return { cls: 'hot', txt: '絶好調！！' };
  }
  if (a > b) return { cls: 'up', txt: '上昇傾向' };
  if (a === b) return { cls: 'flat', txt: '停滞注意' };
  return { cls: 'down', txt: '下降傾向' };
}

function dayMetrics(name) {
  const map = {};
  workouts.filter(w => w.name.trim() === name).forEach(w => { (map[w.dateStr] = map[w.dateStr] || []).push(...w.setList); });
  return map;
}
/* ===== PRの種類判定：最大重量／推定1RM／同重量回数（自重は1セット最大回数）／総負荷量 ===== */
function prStats(sets) {
  const st = { maxW: 0, rm: est1RM(sets), vol: metric(sets), repsAt: {}, maxRep: 0 };
  sets.forEach(x => {
    if (x.weight > st.maxW) st.maxW = x.weight;
    if (x.reps > st.maxRep) st.maxRep = x.reps;
    if (x.weight > 0 && x.reps > 0) { const k = String(x.weight); if (!st.repsAt[k] || x.reps > st.repsAt[k]) st.repsAt[k] = x.reps; }
  });
  return st;
}
function prPastBest(map, self) {
  const best = { maxW: 0, rm: 0, vol: 0, maxRep: 0, repsAt: {} };
  let has = false;
  Object.keys(map).forEach(d => {
    if (d === self) return;
    has = true;
    const st = prStats(map[d]);
    if (st.maxW > best.maxW) best.maxW = st.maxW;
    if (st.rm > best.rm) best.rm = st.rm;
    if (st.vol > best.vol) best.vol = st.vol;
    if (st.maxRep > best.maxRep) best.maxRep = st.maxRep;
    Object.keys(st.repsAt).forEach(w => { if (!best.repsAt[w] || st.repsAt[w] > best.repsAt[w]) best.repsAt[w] = st.repsAt[w]; });
  });
  return { has: has, best: best };
}
const PR_ZERO = { maxW: 0, rm: 0, vol: 0, maxRep: 0, repsAt: {} };
function prJudgeTypes(now, best, before) {
  const over = (cur, b, bf) => cur > b && cur > bf;
  if (over(now.maxW, best.maxW, before.maxW)) return 'maxW';
  if (over(now.rm, best.rm, before.rm)) return 'rm';
  if (now.maxW > 0) {
    const ws = Object.keys(now.repsAt);
    for (let i = 0; i < ws.length; i++) { if (over(now.repsAt[ws[i]], best.repsAt[ws[i]] || 0, before.repsAt[ws[i]] || 0)) return 'reps'; }
  } else if (over(now.maxRep, best.maxRep, before.maxRep)) return 'reps';
  if (over(now.vol, best.vol, before.vol)) return 'vol';
  return null;
}
const PR_TITLES = { maxW: '最大重量PR！', rm: '推定1RM PR！', reps: '回数PR！', vol: '総負荷量PR！' };
/* ===== 保存時のPR演出（saveWorkout から呼ばれる）
   prSnap(name, dateStr) … 保存の前に呼ぶ。「その日以外の記録日があるか」「その最高値」「その日の保存前の値」を控える
   prCheck(snap)         … 保存の後に呼ぶ。他の日の記録があり、その日の値が過去最高を超え、かつ保存前より上がっていれば true（初回記録は false） */
window.prSnap = function (name, dateStr) {
  const map = dayMetrics(name);
  const past = prPastBest(map, dateStr);
  return { name: name, dateStr: dateStr, hasPrev: past.has, best: past.best, before: map[dateStr] ? prStats(map[dateStr]) : PR_ZERO };
};
function prJudge(snap) {
  if (!snap || !snap.hasPrev) return null;
  const sets = dayMetrics(snap.name)[snap.dateStr];
  if (!sets) return null;
  return prJudgeTypes(prStats(sets), snap.best, snap.before);
}
window.prCheck = function (snap) { return prJudge(snap) !== null; }; /* 診断ページ互換のため真偽値を返す */
window.prTitle = function (snap) { const t = prJudge(snap); return t ? PR_TITLES[t] : null; };
/* その日がPR日か（種類不問）：ゴリラのひと言とホームのPRメダルの点灯条件（新しい判定に統一） */
function isPR4(name, today) {
  const map = dayMetrics(name);
  if (!map[today]) return false;
  const past = prPastBest(map, today);
  if (!past.has) return false;
  return prJudgeTypes(prStats(map[today]), past.best, PR_ZERO) !== null;
}
window.isPR4 = isPR4;
/* 金色のモーダル（画面中央）＋バイブ＋ゴリ朱印の押印アニメ。余計な数値や差分は出さない。タップか約2.4秒で閉じる */
window.showPRModal = function (title, msg) {
  if (document.getElementById('prModal')) return;
  const o = document.createElement('div');
  o.id = 'prModal';
  o.setAttribute('role', 'alert');
  const prMsgs = ['自己ベスト更新！！ 昨日の自分を超えたな！！', '限界突破！！ その一回が全てを変える！！', 'よくやった！！ 積み重ねが実を結んだ！！'];
    const dust = Array.from({ length: 14 }, (_, i) => '<i style="--x:' + ((i * 37) % 81 - 40) + 'px;--dl:' + (i % 5) * 0.12 + 's"></i>').join('');
    const burst = Array.from({ length: 10 }, (_, i) => { const a = (Math.PI * 2 * i) / 10 + (i % 3) * 0.12, d = 54 + (i % 4) * 15; return '<i style="--dx:' + Math.round(Math.cos(a) * d) + 'px;--dy:' + Math.round(Math.sin(a) * d) + 'px"></i>'; }).join('');
    const msgHtml = msg === null ? '' : '<div class="pr-msg">' + (msg || prMsgs[Math.floor(Math.random() * prMsgs.length)]) + '</div>'; /* msg=null でメッセージ行なし（有酸素用） */
    o.innerHTML = '<div class="pr-box"><div class="pr-tw"><div class="pr-t">' + (title || '記録更新！！') + '</div><span class="pr-sealpos"><span class="seal pr-seal"></span></span><span class="pr-burst">' + burst + '</span></div>' + msgHtml + '<span class="pr-dust">' + dust + '</span></div>';
  const close = () => { clearTimeout(t); o.remove(); };
  const t = setTimeout(close, 2400);
  o.addEventListener('click', close);
  document.body.appendChild(o);
  try { navigator.vibrate && navigator.vibrate([80, 50, 80, 50, 160]); } catch (err) {}
};
/* 有酸素の保存ご褒美：PRと同じハンコ演出、文字は「有酸素 +やった分！」だけ */
window.showCardioModal = function (minutes) { showPRModal('有酸素 +' + minutes + '分！', null); };
/* 体重の実測新記録（目標方向だけ。減量=最小値更新、増量=最大値更新。初回記録は出さない） */
function weightRecordTitle(kg, date) {
  const others = weightData.filter(x => x.d !== date);
  if (!others.length) return null;
  const goal = bodyData.goal || 'recomp';
  if (goal === 'cut' && kg < Math.min.apply(null, others.map(x => x.kg))) return '最小体重を更新！';
  if (goal === 'bulk' && kg > Math.max.apply(null, others.map(x => x.kg))) return '最大体重を更新！';
  return null;
}
const fmtSet = s => (s.weight ? s.weight + 'kg × ' + s.reps + '回' : s.reps + '回');
const bestSet = sets => sets.reduce((b, s) => (!b || s.weight > b.weight || (s.weight === b.weight && s.reps > b.reps)) ? s : b, null);

/* ===== ホーム ===== */
const TYPES = splitDef().days; /* 現在の分割の日の並び。ホーム・メニュー・ローテーションのタイプ走査はこれを正とする（PPL では PPL_TYPES と同じ並び） */
/* ===== 見る切り替え（表示だけの対象分割）=====
   viewSplitId はメモリのみで保存しない（再読み込み・開き直しで使う分割に戻る）。
   「見る」面（分析・部位別・回復・メニュー一覧と編集・トップの今日の部位・ホームの並び）だけが viewDef() を読み、
   「使う」面（記録・保存・ローテーション・日の選択肢）は従来どおり splitDef() / TYPES を正とする。
   見るモードの間、ホームから記録の入口（入力・アップ）は出さない */
let viewSplitId = splitId;
let viewTypeSel = null; /* 見るモードでホームに表示する日のタイプ（チップ切替）。null の間は見る分割の今日を表示する。使う側の override とは別物で、記録まわりには効かない */
function viewDef() { return SPLITS[viewSplitId] || SPLITS.PPL; }
/* 見る分割 ≠ 使う分割の時に、見る面へ出す小さな注記（記録は使う分割で行う旨） */
function viewNoteHtml() {
  if (viewSplitId === splitId) return '';
  return '<div class="hm-sub" style="padding:8px 16px 0">' + viewDef().name + ' を表示しています。記録は ' + splitDef().name + ' で行います。</div>';
}
/* 回し方の並びに出す部位ごとの表示名（定義の daysLine と同じ表記。組み立てた並びが daysLine と一致することを診断で検証する） */
const DAY_LINE_LABEL = { PUSH: 'PUSH', PULL: 'PULL', LEGS: 'LEGS', OTHER: 'Other', UPPER: 'Upper', LOWER: 'Lower', FULL: 'Full Body', CHEST: 'Chest', BACK: 'Back', LEG: 'Legs', SHOULDER: 'Shoulder & Arms' };
function daysLineOf(def) { return def.days.map(t => DAY_LINE_LABEL[t] || t).join(' → '); }
/* トップの「現在の分割」カード：「今日の部位」と同じ体裁（枠の上辺の見出し＋大きい分割名＋注記）。
   カード全体のタップで選択ダイアログを開き、見る分割だけを切り替える（使う分割・保存には効かない） */
function viewSplitHtml() {
  const vd = viewDef();
  const viewing = viewSplitId !== splitId;
  return '<div class="vs-main"><span class="vs-name">' + vd.name + '</span></div>' +
    '<div class="vs-note">' + (viewing ? '表示中（記録は ' + splitDef().name + '）' : '使用中') + '</div>';
}
/* 分割選択の表示順（定義の並びとは別。選択画面の2か所だけこの順で出す。将来分割が増えたら末尾に付く） */
const SPLIT_PICK_ORDER = ['BRO', 'PPL', 'UL', 'FB'].filter(id => SPLITS[id])
  .concat(SPLIT_IDS.filter(id => !['BRO', 'PPL', 'UL', 'FB'].includes(id)));
/* ===== 表示する分割の選択モーダル（部位選択 pickPpl と同じ黒×金。現在の分割は金文字＋チェック）
   ここで選ぶのは「見る分割」だけ。使う分割の変更はしない（保存もしない） ===== */
window.pickViewSplit = function () {
  if (document.getElementById('splitPicker')) return; /* 二重表示しない */
  const cur = viewSplitId;
  const o = document.createElement('div');
  o.id = 'splitPicker';
  o.setAttribute('role', 'dialog');
  o.setAttribute('aria-modal', 'true');
  o.innerHTML = '<div class="modal-box"><p>表示する分割を選択</p><div class="pk-list">' +
    SPLIT_PICK_ORDER.map(id => '<button type="button" class="pk-opt' + (id === cur ? ' cur' : '') + '" data-v="' + id + '"' +
      (id === cur ? ' aria-current="true"' : '') + '>' + SPLITS[id].name + '</button>').join('') +
    '</div><div class="modal-actions"><button type="button" data-v="">キャンセル</button></div></div>';
  o.addEventListener('click', e => {
    const b = e.target.closest('button');
    if (!b && e.target !== o) return;
    const v = b ? b.dataset.v : '';
    o.remove(); restoreModalFocus();
    if (v && v !== cur) setViewSplit(v); /* 変えたときだけ見る分割を切り替える（保存は一切しない） */
  });
  document.body.appendChild(o);
  focusModal(o, '.pk-opt.cur');
};
/* 見る分割の切替（分割選択モーダルから）。保存は一切しない。開いている見る面があれば描き直す */
window.setViewSplit = function (id) {
  if (!SPLITS[id] || id === viewSplitId) return;
  viewSplitId = id;
  viewTypeSel = null; /* 見る分割を変えたら、ホームの表示タイプはその分割の今日へ戻す */
  renderTop();
  if (isShown('tabContentHome')) renderHome();
  if (document.getElementById('anSummary')) renderAnalysis();
  if (aiEl) aiEl.innerHTML = aiPageHtml();
  if (document.getElementById('menuSummary')) renderMenuSummary();
  if (document.getElementById('mealSumTab')) renderMealHome();
};
/* ===== 使う分割の変更（トレーニングホーム最上段左上のボタン）=====
   見る切り替え（pickViewSplit）と違い、こちらは「使う分割」そのものを変える。
   別の分割を選んだら確認ダイアログを挟み、確定したら選んだ分割の anchor を今日にして保存し、再読み込みする
   （変更した日から新しい分割の初日から回し直す。元の分割のメニュー・anchor は消さないので、戻せば残っている）。
   同じ分割を選んだらダイアログなしで閉じるだけ */
window.pickUseSplit = function () {
  if (document.getElementById('useSplitPicker')) return; /* 二重表示しない */
  const cur = splitId;
  const o = document.createElement('div');
  o.id = 'useSplitPicker';
  o.setAttribute('role', 'dialog');
  o.setAttribute('aria-modal', 'true');
  o.innerHTML = '<div class="modal-box"><p>使う分割を選択</p><div class="pk-list">' +
    SPLIT_PICK_ORDER.map(id => '<button type="button" class="pk-opt' + (id === cur ? ' cur' : '') + '" data-v="' + id + '"' +
      (id === cur ? ' aria-current="true"' : '') + '><span class="pk-name">' + SPLITS[id].name + '</span><span class="pk-line">' + SPLITS[id].daysLine + '</span></button>').join('') +
    '</div><div class="modal-actions"><button type="button" data-v="">キャンセル</button></div></div>';
  o.addEventListener('click', e => {
    const b = e.target.closest('button');
    if (!b && e.target !== o) return;
    const v = b ? b.dataset.v : '';
    o.remove(); restoreModalFocus();
    if (v && v !== cur) confirmUseSplit(v); /* 別の分割のときだけ確認へ。同じ分割・キャンセルは閉じるだけ */
  });
  document.body.appendChild(o);
  focusModal(o, '.pk-opt.cur');
};
/* 変更の確認ダイアログ（askConfirm の色ルール：変更する＝金グラデーション＋濃い文字、キャンセル＝黒＋金枠＋金文字） */
async function confirmUseSplit(id) {
  const from = splitDef(), to = SPLITS[id];
  const first = to.daysLine.split(' → ')[0]; /* 初日の表示名（UL なら Upper、PPL なら PUSH） */
  const msg = '分割法を変更しますか？<br><span style="display:inline-block;margin-top:8px;font-size:12px;line-height:1.6;letter-spacing:.08em;color:var(--muted)">' +
    from.name + ' から ' + to.name + ' に変更します。変更した日から、新しい分割の初日（' + first + '）から回し直します。今までの記録やメニューは消えません。</span>';
  if (!(await askConfirm(msg, '変更する'))) return;
  if (applyUseSplit(id)) location.reload(); /* 保存失敗の通知は transact 側で出す */
}
/* 使う分割の変更を保存する（選んだ分割の anchor は今日。元の分割の anchor はそのまま残す）。
   今日の部位も新しい分割の初日へ付け替える：付け替えないと、変更前に今日へ付いていた部位
   （どの分割にもある OTHER など）や今日の記録の部位が初日より優先されてしまうため。
   今日すでに記録があっても記録自体は消さず、部位の付け替えだけを行う。
   分割と今日の部位は transact でまとめて保存し、失敗したら両方とも元に戻す */
function applyUseSplit(id) {
  const today = dstr(new Date());
  return transact(['split', 'dayPpl'], () => {
    splitId = sanitizeSplitId(id);
    splitAnchors[splitId] = today;
    splitAnchor = splitAnchors[splitId];
    dayPplMap[today] = SPLITS[splitId].days[0];
  });
}
let override = null;
const dayList = () => [...new Set(workouts.map(w => w.dateStr))].sort();
function todayType(noOverride) {
  const today = dstr(new Date());
  if (!noOverride && override && override.day === today) return override.type; /* ホームの閲覧切替（homeType）はトップの「今日の部位」には効かせない */
  const days = dayList();
  if (days.includes(today)) return pplOf(today);
  const def = splitDef();
  /* 今日の部位を先に決めた場合（トップの矢印・日シートの先行指定）：今日のラベルが先行登録されていて、
     使う分割の並びに含まれていればそれを今日の部位とする。並びに無いラベル（別分割の時代のもの等）は無視する。
     記録しなければ翌日以降の導出には効かない（導出は記録した日だけを見るため） */
  if (def.days.includes(dayPplMap[today])) return dayPplMap[today];
  /* anchor（分割が有効になった日）があるときは、それ以降の記録日だけから導出する。anchor 以降に記録が無ければ分割の初日。
     anchor が無い（従来の利用者）は従来どおり全記録日から導出する */
  const last = days.filter(d => d < today && (!splitAnchor || d >= splitAnchor)).pop();
  if (!last) return def.days[0];
  const i = def.days.indexOf(pplOf(last));
  return i >= 0 ? def.days[(i + 1) % def.days.length] : def.days[0];
}
window.todayType = todayType; /* index.html の saveWorkout が、保存前に今日の部位を決めるのに使う */
/* 見る切り替え用：指定した分割での「今日のタイプ」導出。使う側の todayType は変えず、こちらは
   その分割の anchor 以降・その分割の定義に含まれるラベルの記録日だけから導出する。
   今日の記録ラベルがその分割の定義に無い場合は「その分割では今日はまだ実施なし」として導出を続ける */
function todayTypeForView(id) {
  const def = SPLITS[id] || SPLITS.PPL;
  const today = dstr(new Date());
  const days = dayList();
  if (days.includes(today) && def.days.includes(pplOf(today))) return pplOf(today);
  const anchor = splitAnchors[id] || null;
  const last = days.filter(d => d < today && (!anchor || d >= anchor) && def.days.includes(pplOf(d))).pop();
  if (!last) return def.days[0];
  return def.days[(def.days.indexOf(pplOf(last)) + 1) % def.days.length];
}
/* トップの矢印で今日の部位を切り替える（dir は -1＝前の部位／+1＝次の部位。回し方の並びの中で一周する）。
   選んだ部位は今日のラベルとして先行登録するだけ（新しい保存キーは作らない）。記録すればそのまま確定し、
   記録しなければ翌日以降には効かない。見るモードと、今日すでに記録がある時は切り替えない */
window.shiftTodayType = function (dir) {
  if (viewSplitId !== splitId) return;
  const today = dstr(new Date());
  if (workouts.some(w => w.dateStr === today)) return;
  const days = splitDef().days;
  const i = days.indexOf(todayType(true));
  const next = days[((i < 0 ? 0 : i) + (dir < 0 ? -1 : 1) + days.length) % days.length];
  override = null; /* ホームの閲覧切替を消して、ホームも切り替えた部位に揃える */
  updateDayPpl(today, next); /* 保存して再描画（トップ・ホーム・目印が一括で揃う） */
};
window.homeType = function (t) { override = { day: dstr(new Date()), type: t }; homeOpen = null; requestRender({ view: 'home' }); };
/* 見るモード専用のホーム表示タイプ切替。使う側の override（homeType）には触れないので、記録まわりへは効かない */
window.homeViewType = function (t) { viewTypeSel = t; homeOpen = null; requestRender({ view: 'home' }); };

/* ===== 固定メニュー・テンプレート
   各部位に4枠（名前＋種目リスト on/off）。選択中の枠の中身を menuData（simple_menu）へ常に同期する ===== */
const SLOT_N = 4, TPL_KEY = 'simple_menu_tpl', NAME_W = 10;
let tplData = null;
/* テンプレート名：全角=2・半角=1として合計10まで（全角5文字／半角10文字） */
function fitName(s) {
  let w = 0, out = '';
  for (const ch of String(s == null ? '' : s)) {
    const c = ch.charCodeAt(0);
    const a = (c <= 0x7e || (c >= 0xff61 && c <= 0xff9f)) ? 1 : 2;
    if (w + a > NAME_W) break;
    w += a;
    out += ch;
  }
  return out;
}
function cleanList(a) {
  const out = [];
  (Array.isArray(a) ? a : []).forEach(v => {
    const n = String(v == null ? '' : v).trim();
    if (n && n.length <= LIMITS.name && !out.includes(n)) out.push(n);
  });
  return out;
}
/* メニューの保持は全語彙が対象：選んでいない分割の日のメニューも保存データから落とさない。
   ホームの表示は見る＝使うの間は TYPES（使う分割）、見るモードでは viewDef()（見ている分割）の走査。設定の一覧と編集も viewDef()（normMenu/normTpl/syncMenuFromTpl/tplFromMenu/buildFromHistory だけが保持側） */
/* メニューの保存キー：「その他（OTHER）」だけは分割ごとに分けて持つ（各分割は1から種目を入れる）。
   PPL 用は 'OTHER'、それ以外の分割は 'OTHER_' + 分割ID（OTHER_UL／OTHER_FB／OTHER_BRO）という別キーで持ち、共有しない。
   キーの集合は SPLIT_IDS から導出するので、将来分割を足してもこの箇所は無変更で済む。
   記録側の OTHER（日のラベル・履歴・集計）は従来どおり1種類のままで、分けるのはメニューだけ */
const MENU_KEYS = PPL_TYPES.concat(SPLIT_IDS.filter(id => id !== 'PPL').map(id => 'OTHER_' + id));
function menuKey(split, t) { return t === 'OTHER' && split !== 'PPL' ? 'OTHER_' + split : t; }
function normMenu(m) {
  const out = {};
  MENU_KEYS.forEach(t => {
    const x = (m && m[t]) || {};
    const on = cleanList(x.on);
    out[t] = { on: on, off: cleanList(x.off).filter(n => !on.includes(n)) };
  });
  return out;
}
function normTpl(raw) {
  const out = {};
  MENU_KEYS.forEach(t => {
    const x = (raw && typeof raw === 'object' && raw[t]) || {};
    const src = Array.isArray(x.slots) ? x.slots : [];
    const slots = [];
    for (let i = 0; i < SLOT_N; i++) {
      const s = (src[i] && typeof src[i] === 'object') ? src[i] : {};
      const l = normMenu({ [t]: s })[t];
      slots.push({ name: fitName(String(s.name == null ? '' : s.name).trim()) || ('枠' + (i + 1)), on: l.on, off: l.off });
    }
    let idx = parseInt(x.idx, 10);
    if (!(idx >= 0 && idx < SLOT_N)) idx = 0;
    out[t] = { idx: idx, slots: slots };
  });
  return out;
}
const activeSlot = t => tplData[t].slots[tplData[t].idx];
function syncMenuFromTpl() {
  const m = {};
  MENU_KEYS.forEach(t => { const s = activeSlot(t); m[t] = { on: s.on.slice(), off: s.off.slice() }; });
  menuData = m;
}
/* 旧データ（simple_menu だけ／何も無い）の取り込み：各部位の1枠目へ入れる。
   OTHER_UL／OTHER_FB／OTHER_BRO は旧データに無いので空のまま（その分割の「その他」は1から入れる） */
function tplFromMenu(base) {
  const t = normTpl(null);
  MENU_KEYS.forEach(k => { const s = t[k].slots[0]; s.on = base[k].on; s.off = base[k].off; });
  return t;
}
function buildFromHistory() {
  const m = normMenu(null), days = dayList();
  PPL_TYPES.forEach(t => {
    const d = days.filter(x => pplOf(x) === t).pop();
    if (d) workouts.filter(w => w.dateStr === d).forEach(w => { const n = w.name.trim(); if (!m[t].on.includes(n)) m[t].on.push(n); });
  });
  return m;
}
/* メモリ上のテンプレートを作る（保存はしない）：保存済みの枠データ → 無ければ simple_menu → 無ければ履歴から */
function loadTpl() {
  const raw = loadJson(TPL_KEY, null);
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) return normTpl(raw);
  if (raw) keepBroken(TPL_KEY, raw); /* 形が違う保存値は退避してから作り直す */
  return tplFromMenu(menuData ? normMenu(menuData) : buildFromHistory());
}
function ensureMenu() {
  if (tplData) return;
  tplData = loadTpl();
  syncMenuFromTpl();
  if (!schemaFuture) persistParts(['menu']); /* 失敗しても動作は続ける（保存領域は元のまま）。未来版では書き戻さない */
}
/* メニュー（テンプレート simple_menu_tpl ＋ simple_menu）を、index.html の保存の窓口（transact）へ登録。
   2つの保存はセット：片方でも失敗したら persistParts が保存領域の2つとも元の中身に戻す */
PARTS.menu = {
  keys: [TPL_KEY, 'simple_menu'],
  get: () => { ensureMenu(); return { tpl: tplData, menu: menuData }; },
  set: v => { tplData = v.tpl; menuData = v.menu; },
  save: () => { syncMenuFromTpl(); return writeJson(TPL_KEY, tplData) && writeJson('simple_menu', menuData); }
};
/* ===== 種目別の目標重量（simple_goals：{ 種目名: 目標kg }）。保存の窓口（transact）へ登録 ===== */
const rawGoals = loadJson('simple_goals', {});
let goalsData = {};
if (!rawGoals || typeof rawGoals !== 'object' || Array.isArray(rawGoals)) { if (rawGoals) keepBroken('simple_goals', rawGoals); }
else if (typeof sanitizeGoals === 'function') { const gst = { skipped: 0 }; goalsData = sanitizeGoals(rawGoals, gst); if (gst.skipped > 0) keepBroken('simple_goals', rawGoals); } /* 復元時と同じ検証を、起動時の読み込みにもかける。捨てた分があれば退避 */
PARTS.goals = {
  keys: ['simple_goals'],
  get: () => goalsData,
  set: v => { goalsData = (v && typeof v === 'object' && !Array.isArray(v)) ? v : {}; },
  save: () => writeJson('simple_goals', goalsData)
};
/* ===== 種目→効く部位の対応（simple_muscle：{ 種目名: { 部位ID: 係数 } }）。保存の窓口（transact）へ登録
   判定の正はこの保存データ。名前からの推測は初回の候補出し専用で、ユーザーが確認して保存するまでは使わない ===== */
const MUSCLES = [
  { id: 'chest', name: '胸' }, { id: 'upperChest', name: '上部胸' },
  { id: 'deltFront', name: '三角筋前部' }, { id: 'deltSide', name: '三角筋中部' }, { id: 'deltRear', name: '三角筋後部' },
  { id: 'triceps', name: '三頭' }, { id: 'lats', name: '広背筋' }, { id: 'upperBack', name: '背中上部' },
  { id: 'erector', name: '脊柱起立筋' }, { id: 'biceps', name: '二頭' }, { id: 'forearm', name: '前腕' },
  { id: 'quads', name: '大腿四頭' }, { id: 'hams', name: 'ハム' }, { id: 'glutes', name: '臀筋' },
  { id: 'calves', name: 'カーフ' }, { id: 'abs', name: '腹筋' }
];
function muscleName(id) { const m = MUSCLES.find(x => x.id === id); return m ? m.name : id; }
const rawMuscleMap = loadJson('simple_muscle', {});
let muscleData = {};
if (!rawMuscleMap || typeof rawMuscleMap !== 'object' || Array.isArray(rawMuscleMap)) { if (rawMuscleMap) keepBroken('simple_muscle', rawMuscleMap); }
else if (typeof sanitizeMuscle === 'function') { const mst = { skipped: 0 }; muscleData = sanitizeMuscle(rawMuscleMap, mst); if (mst.skipped > 0) keepBroken('simple_muscle', rawMuscleMap); } /* 起動時も復元時と同じ検証をかける。捨てた分があれば退避 */
PARTS.muscle = {
  keys: ['simple_muscle'],
  get: () => muscleData,
  set: v => { muscleData = (v && typeof v === 'object' && !Array.isArray(v)) ? v : {}; },
  save: () => writeJson('simple_muscle', muscleData)
};
/* 候補推測のための名前の正規化：全角英数→半角、半角カタカナ→全角、空白・中点の除去、ロウ→ロー／レーズ→レイズの表記ゆれ吸収 */
function muscleNormName(name) {
  let s = String(name == null ? '' : name);
  s = s.split('ｰ').join('ー');
  s = s.replace(/[Ａ-Ｚａ-ｚ０-９]/g, c => String.fromCharCode(c.charCodeAt(0) - 0xFEE0));
  const HWK = 'ｱｲｳｴｵｶｷｸｹｺｻｼｽｾｿﾀﾁﾂﾃﾄﾅﾆﾇﾈﾉﾊﾋﾌﾍﾎﾏﾐﾑﾒﾓﾔﾕﾖﾗﾘﾙﾚﾛﾜｦﾝｧｨｩｪｫｯｬｭｮ';
  const FWK = 'アイウエオカキクケコサシスセソタチツテトナニヌネノハヒフヘホマミムメモヤユヨラリルレロワヲンァィゥェォッャュョ';
  const DAKU = { 'カ': 'ガ', 'キ': 'ギ', 'ク': 'グ', 'ケ': 'ゲ', 'コ': 'ゴ', 'サ': 'ザ', 'シ': 'ジ', 'ス': 'ズ', 'セ': 'ゼ', 'ソ': 'ゾ', 'タ': 'ダ', 'チ': 'ヂ', 'ツ': 'ヅ', 'テ': 'デ', 'ト': 'ド', 'ハ': 'バ', 'ヒ': 'ビ', 'フ': 'ブ', 'ヘ': 'ベ', 'ホ': 'ボ', 'ウ': 'ヴ' };
  const HANDA = { 'ハ': 'パ', 'ヒ': 'ピ', 'フ': 'プ', 'ヘ': 'ペ', 'ホ': 'ポ' };
  let out = '';
  for (let i = 0; i < s.length; i++) {
    const idx = HWK.indexOf(s[i]);
    let c = idx >= 0 ? FWK[idx] : s[i];
    if (idx >= 0 && i + 1 < s.length && (s[i + 1] === 'ﾞ' || s[i + 1] === 'ﾟ')) {
      const comb = s[i + 1] === 'ﾞ' ? DAKU[c] : HANDA[c];
      if (comb) { c = comb; i++; }
    }
    out += c;
  }
  return out.replace(/[\s　・]+/g, '').toUpperCase().split('ロウ').join('ロー').split('レーズ').join('レイズ').replace(/ー+$/, '');
}
/* キーワード表（specific なものから順に照合し、最初に当たったものを候補にする。「エクステンション」単独は腕・脚で逆になるため候補を出さない＝承認ポイントC） */
const MUSCLE_RULES = [
  /* 具体的な名前を先に：インクラインカール／インクラインサイドレイズが上部胸に誤爆しないよう、
     カール・サイドレイズ系はインクラインより前に置く（v395）。グルートキックバックはキックバックより前 */
  ['グルートキックバック', { glutes: 1, hams: 0.3 }],
  ['サイドレイズ', { deltSide: 1, deltFront: 0.2 }],
  ['レッグカール', { hams: 1 }],
  ['ハンマーカール', { forearm: 1, biceps: 0.8 }],
  ['ゾットマン', { biceps: 1, forearm: 0.9 }],
  ['ワイドラット', { lats: 1, upperBack: 0.4, deltRear: 0.3, biceps: 0.3 }],
  ['パラレルラット', { lats: 1, biceps: 0.6, upperBack: 0.4, deltRear: 0.3 }],
  ['ラット', { lats: 1, biceps: 0.5, deltRear: 0.3 }],
  ['プルオーバ', { lats: 1, chest: 0.4, triceps: 0.3 }] /* 正規化で末尾の「ー」が落ちるためキーワードも末尾なし */,
  ['ハンギングツイスト', { abs: 1, forearm: 0.4 }],
  ['ハンギング', { abs: 0.9, forearm: 0.4 }],
  ['ルーマニアン', { hams: 1, glutes: 0.9, erector: 0.7, forearm: 0.4 }],
  ['ブルガリアン', { glutes: 1, quads: 0.9, hams: 0.4 }],
  ['ベントオーバー', { upperBack: 1, lats: 0.8, biceps: 0.5, deltRear: 0.5, erector: 0.4 }],
  ['ワンハンド', { lats: 1, upperBack: 0.6, biceps: 0.4, deltRear: 0.4 }],
  ['シーテッド', { upperBack: 0.9, lats: 0.7, biceps: 0.5, deltRear: 0.5 }],
  ['カール', { biceps: 1, forearm: 0.3 }],
  ['インクラインフライ', { upperChest: 1, chest: 0.6, triceps: 0.5, deltFront: 0.6 }] /* 従来のインクライン判定と同じ候補を保つ */,
  ['インクライン', { upperChest: 1, chest: 0.6, triceps: 0.5, deltFront: 0.6 }],
  ['レッグエクステンション', { quads: 1 }],
  ['レッグプレス', { quads: 1, glutes: 0.6, hams: 0.3 }],
  ['レッグレイズ', { abs: 1 }],
  ['ヒップスラスト', { glutes: 1, hams: 0.5 }],
  ['アブダクション', { glutes: 1 }], /* アダクションは対応部位が16部位にないので候補を出さない（部分一致もしない） */
  ['バックエクステンション', { erector: 1, glutes: 0.6, hams: 0.5 }],
  ['デッドリフト', { glutes: 1, erector: 1, hams: 0.9, upperBack: 0.6, forearm: 0.5, lats: 0.4 }],
  ['スクワット', { quads: 1, glutes: 0.8, hams: 0.4, erector: 0.4 }],
  ['ランジ', { glutes: 1, quads: 0.8, hams: 0.4 }],
  ['カーフ', { calves: 1 }],
  ['ナロー', { triceps: 1, chest: 0.6, deltFront: 0.4 }],
  ['デクライン', { chest: 1, triceps: 0.5, deltFront: 0.3 }],
  ['ダンベルベンチ', { chest: 1, upperChest: 0.3, triceps: 0.4, deltFront: 0.3 }],
  ['ベンチ', { chest: 1, upperChest: 0.3, triceps: 0.5, deltFront: 0.4 }],
  ['ランドマイン', { deltFront: 1, upperChest: 0.8, triceps: 0.5, chest: 0.4 }],
  ['ディップス', { chest: 1, triceps: 0.7, deltFront: 0.3 }],
  ['チェストプレス', { chest: 1, triceps: 0.4, deltFront: 0.3 }],
  ['ペックデック', { chest: 1, deltFront: 0.2 }],
  ['クロスオーバ', { chest: 1, deltFront: 0.2 }],
  ['腕立て伏せ', { chest: 1, triceps: 0.5, deltFront: 0.4, upperChest: 0.2 }],
  ['プッシュアップ', { chest: 1, triceps: 0.5, deltFront: 0.4, upperChest: 0.2 }],
  ['フライ', { chest: 1, upperChest: 0.3, deltFront: 0.2 }],
  ['ショルダー', { deltFront: 1, deltSide: 0.7, triceps: 0.5 }],
  ['リアレイズ', { deltRear: 1, upperBack: 0.3 }],
  ['リア', { deltRear: 1, upperBack: 0.3 }],
  ['フェイスプル', { deltRear: 1, upperBack: 0.6, deltSide: 0.4 }],
  ['シュラッグ', { upperBack: 1, forearm: 0.4 }],
  ['プレスダウン', { triceps: 1 }],
  ['トライセプスエクステンション', { triceps: 1 }],
  ['フレンチプレス', { triceps: 1 }],
  ['キックバック', { triceps: 1 }],
  ['スカルクラッシャー', { triceps: 1 }],
  ['懸垂', { lats: 1, biceps: 0.6, upperBack: 0.4, deltRear: 0.4 }],
  ['チンニング', { lats: 1, biceps: 0.6, upperBack: 0.4, deltRear: 0.4 }],
  ['プルアップ', { lats: 1, biceps: 0.6, upperBack: 0.4, deltRear: 0.4 }],
  ['アップライトロ', { deltSide: 1, upperBack: 0.6, biceps: 0.3 }] /* 同上：末尾の「ー」なし */,
  ['ロー', { upperBack: 0.9, lats: 0.8, biceps: 0.5, deltRear: 0.4 }],
  ['レイズ', { deltSide: 0.8, deltFront: 0.4 }],
  ['アブドミナル', { abs: 1 }],
  ['シットアップ', { abs: 1 }],
  ['クランチ', { abs: 1 }],
  ['ツイスト', { abs: 1 }]
];
/* 名前から候補を推測する（候補出し専用。当たらなければ null。返り値は毎回新しいオブジェクト） */
function muscleSuggest(name) {
  const n = muscleNormName(name);
  if (!n) return null;
  for (const r of MUSCLE_RULES) { if (n.includes(r[0])) return Object.assign({}, r[1]); }
  return null;
}
/* 候補の1タップ承認（v395）：未設定の種目だけ、候補をそのまま保存する。設定済み・候補なし・連打は無効。
   保存できたら「元に戻す」トーストを出し、取り消しで未設定に戻す（承認後に直していたら取り消しでは消さない）。
   描き直しは分析カードと、開いている詳細ページ（同じ種目）が対象 */
function approveMuscle(name) {
  const nm = String(name == null ? '' : name).trim();
  if (!nm) return false;
  const cur = muscleData[nm];
  if (cur && Object.keys(cur).length) return false; /* すでに設定済み（連打の2回目もここで止まる） */
  const sug = muscleSuggest(nm);
  if (!sug) return false;
  if (!transact(['muscle'], () => { muscleData[nm] = Object.assign({}, sug); })) return false;
  const repaint = () => {
    safe(paintAnCard);
    if (detailEl && detailState && detailState.name.trim() === nm && !detailState.muscleEdit) renderDetail();
  };
  repaint();
  if (typeof window.showUndoToast === 'function') {
    window.showUndoToast('効く部位を承認しました', () => {
      const now = muscleData[nm];
      if (now && JSON.stringify(now) === JSON.stringify(sug)) {
        if (transact(['muscle'], () => { delete muscleData[nm]; })) repaint();
      }
    });
  }
  return true;
}
/* ===== 身体データ（simple_body：設定／simple_weight：体重ログ）。保存の窓口（transact）へ登録 ===== */
let bodyData = loadJson('simple_body', null);
if (!bodyData || typeof bodyData !== 'object' || Array.isArray(bodyData)) { if (bodyData) keepBroken('simple_body', bodyData); bodyData = {}; } /* 形が違う保存値は退避（項目ごとの丸めは通常の整形なので対象外） */
if (typeof sanitizeBody === 'function') bodyData = sanitizeBody(bodyData);
const rawWeight = loadJson('simple_weight', null);
const wst = { skipped: 0 };
let weightData = (typeof sanitizeWeightLog === 'function') ? sanitizeWeightLog(rawWeight, wst) : [];
if (wst.skipped > 0) keepBroken('simple_weight', rawWeight); /* 捨てた記録があれば元の中身を退避 */
PARTS.body = {
  keys: ['simple_body'],
  get: () => bodyData,
  set: v => { bodyData = (v && typeof v === 'object' && !Array.isArray(v)) ? v : {}; },
  save: () => writeJson('simple_body', bodyData)
};
PARTS.weight = {
  keys: ['simple_weight'],
  get: () => weightData,
  set: v => { weightData = Array.isArray(v) ? v : []; },
  save: () => writeJson('simple_weight', weightData)
};
/* ===== 睡眠・疲労感（simple_sleep / simple_fatigue：体重ログと同じ形の日次ログ）。保存の窓口（transact）へ登録 ===== */
const rawSleep = loadJson('simple_sleep', null);
const slst = { skipped: 0 };
let sleepData = (typeof sanitizeSleepLog === 'function') ? sanitizeSleepLog(rawSleep, slst) : [];
if (slst.skipped > 0) keepBroken('simple_sleep', rawSleep);
const rawFatigue = loadJson('simple_fatigue', null);
const fast = { skipped: 0 };
let fatigueData = (typeof sanitizeFatigueLog === 'function') ? sanitizeFatigueLog(rawFatigue, fast) : [];
if (fast.skipped > 0) keepBroken('simple_fatigue', rawFatigue);
PARTS.sleep = {
  keys: ['simple_sleep'],
  get: () => sleepData,
  set: v => { sleepData = Array.isArray(v) ? v : []; },
  save: () => writeJson('simple_sleep', sleepData)
};
PARTS.fatigue = {
  keys: ['simple_fatigue'],
  get: () => fatigueData,
  set: v => { fatigueData = Array.isArray(v) ? v : []; },
  save: () => writeJson('simple_fatigue', fatigueData)
};
function sleepOn(d) { const e = sleepData.find(x => x.d === d); return e ? e.h : null; }
function fatigueOn(d) { const e = fatigueData.find(x => x.d === d); return e ? e.f : null; }

window.tplExport = function () { ensureMenu(); return JSON.parse(JSON.stringify(tplData)); };
/* 復元：新形式はそのまま、旧形式（menuのみ）は各部位の1枠目へ。メモリ上に作るだけ（保存は呼び出し側の transact） */
window.tplImport = function (rawTpl, rawMenu) {
  if (rawTpl && typeof rawTpl === 'object' && !Array.isArray(rawTpl)) tplData = normTpl(rawTpl);
  else if (rawMenu && typeof rawMenu === 'object') tplData = tplFromMenu(normMenu(rawMenu));
  else tplData = tplFromMenu(buildFromHistory()); /* どちらも無ければ、復元後の履歴から作る */
  syncMenuFromTpl();
};
/* 保存した種目がメニューに無ければ、部位 type の選択中の枠へ足す（saveWorkout の transact の中で呼ぶ。保存は transact） */
window.menuAddExercise = function (type, name) {
  ensureMenu();
  const s = activeSlot(menuKey(splitId, type)); /* 記録面なので使う分割の枠へ足す */
  if (!s.on.includes(name) && !s.off.includes(name)) s.on.push(name);
};
/* 枠（1〜4）の切り替え。保存できなければ元の枠のまま */
window.tplSelect = async function (t, i) {
  ensureMenu();
  if (!viewDef().days.includes(t) || !(i >= 0 && i < SLOT_N)) return; /* 一覧は見ている分割の行だけ出すので、選べるのもその範囲 */
  const k = menuKey(viewSplitId, t); /* 一覧は見ている分割の行なので、枠も見ている分割のものを切り替える */
  if (tplData[k].idx === i) return;
  if (editEl && draftDirty()) {
    if (!(await askConfirm('保存していない変更があります。破棄して枠を切り替えますか？', '破棄'))) return;
  }
  transact(['menu'], () => { tplData[k].idx = i; });
  if (editEl) { initDraft(); renderEditor(); }
  requestRender('menu');
};
function lastRec(name, today) {
  return workouts.filter(w => w.name.trim() === name && w.dateStr < today).sort((a, b) => (a.dateStr < b.dateStr ? -1 : 1)).pop() || null;
}

/* ===== ホーム：表示の状態（ホームの「入力」からのフォーム操作は homeFill のみ。フォームの状態は index.html） ===== */
let homeOpen = null, homeNames = [];
window.homeFill = async function (i) {
  const name = homeNames[i];
  if (name === undefined) return;
  const d = draftInfo();
  if (d && d.date === dstr(new Date()) && d.name.trim() === name) { switchTab('workout'); return; }
  if (d && !(await confirmDiscardDraft())) return;
  if (editingId !== null) resetForm(true); /* 編集は中断（日付指定は維持） */
  switchTab('workout');
  const rec = lastRec(name, dstr(new Date()));
  if (rec) await applySuggestion(rec.id);
  else {
    resetForm(true);
    const nameEl = document.getElementById('exerciseName');
    if (nameEl) nameEl.value = name;
  }
  homeInput = true;
  homeInputName = name;
  hideSuggest();
  setDraftBaseline(); /* 前回セットを呼び出しただけでは下書きにしない */
  renderFormHeader();
};
/* ホームの「続き」：今日分の下書きがあればそれを、無ければ今日の保存済み記録を呼び出す */
window.homeContinue = async function (i) {
  const name = homeNames[i];
  if (name === undefined) return;
  const today = dstr(new Date());
  const d = draftInfo();
  if (d && d.date === today && d.name.trim() === name) { switchTab('workout'); return; }
  if (d && !(await confirmDiscardDraft())) return;
  const rec = workouts.find(w => w.dateStr === today && w.name.trim() === name);
  if (!rec) { window.homeFill(i); return; }
  switchTab('workout');
  editWorkout(rec.id); /* 空セット行は自動で足さない。足す時は「＋ セット」 */
};
/* ===== アップ（ホームの1番上の種目の過去最大重量から 30%・60%・80% をフォームへセット）
   WARMUP … [最大重量に対する割合, 回数]。重量は一の位を四捨五入して 10kg 単位にする（0kg になる軽い種目だけ 1kg 単位に丸める）
   フォームの状態の切り替えは index.html の startWarmup（入力中＋キャンセル／保存ボタンの無効化もそこ） ===== */
const WARMUP = [[0.3, 10], [0.6, 5], [0.8, 3]];
function maxWeightOf(name) {
  let m = 0;
  workouts.forEach(w => {
    if (w.name.trim() === name) w.setList.forEach(s => { if (s.weight > m) m = s.weight; });
  });
  return m;
}
window.homeWarmup = async function () {
  const name = homeNames[0]; /* ホームで1番上の種目 */
  if (name === undefined) return;
  const max = maxWeightOf(name);
  if (!(max > 0)) return; /* 過去最大重量の記録がなければ何もしない */
  if (draftInfo() && !(await confirmDiscardDraft())) return;
  if (editingId !== null) resetForm(true); /* 編集は中断（日付指定は維持） */
  switchTab('workout');
  startWarmup(WARMUP.map(p => ({ weight: Math.round(max * p[0] / 10) * 10 || Math.max(1, Math.round(max * p[0])), reps: p[1] })));
};
/* ===== 完遂バッジ（朱印）はトップの「今日の部位」へ移動した（renderTop の TT_MEDAL_HTML） ===== */
/* PRミニ勲章（種目名の右。CSS で約24px。下に小さく PR） */
const prMedal = i => '<span class="hm-pr"><span class="seal" role="img" aria-label="PR更新"></span><span class="hm-medal-lb">PR</span></span>';

function renderHome() {
  const el = document.getElementById('tabContentHome');
  if (!el) return;
  ensureMenu();
  const today = dstr(new Date());
  /* ホームの並びは見る分割に従う。見る＝使うの間は従来どおり（TYPES・todayType・override が正）。
     見るモードでは使う側の override を読まず、表示タイプは viewTypeSel（無ければ見る分割の今日） */
  const viewing = viewSplitId !== splitId;
  const vDays = viewing ? viewDef().days : TYPES;
  const type = viewing ? (vDays.includes(viewTypeSel) ? viewTypeSel : todayTypeForView(viewSplitId)) : todayType();
  const chipFn = viewing ? 'homeViewType' : 'homeType';
  const chips = vDays.map(t => '<button type="button" class="' + (t === type ? 'cur' : '') + '" onclick="' + chipFn + '(\'' + t + '\')">' + dayLabelBr(t) + '</button>').join('');
  const names = menuData[menuKey(viewSplitId, type)].on; /* ホームの並びは見る分割に従うので、メニューも見る分割のものを出す */
  homeNames = names;
  const todays = workouts.filter(w => w.dateStr === today);
  const draft = draftInfo();
  const doneN = names.filter(n => todays.some(t => t.name.trim() === n)).length;
  /* 完遂朱印はトップの「今日の部位」へ移動した（renderTop）。ホーム最上段には出さない */
  /* 分割変更ボタンは見るモード（使っていない分割を表示中）の時だけ「編集」の左に出す（v422：左上だと見出しHOMEと重なるため）。普段は出さず、編集だけを右端に残す */
  let h = helpBtn('home') + '<div class="hm-util">' + (viewing ? '<button type="button" class="hm-split-btn" onclick="pickUseSplit()">分割法：' + splitDef().name + ' を変更</button>' : '') + '<button type="button" class="hm-util-btn gold" onclick="openEditPage()">編集</button></div><div class="hm-card"><div class="hm-pad hm-pad-flush"><div class="hm-top"><div class="hm-big' + (type === 'SHOULDER' ? ' hm-big-long' : '') + '">' + (viewDef().labels && viewDef().labels[type] || dayLabel(type)) +
    '</div></div><div class="hm-word"><span class="hm-word-lb">ゴリラの一言</span>' + escapeHtml(gorillaWord()) + '</div><div class="hm-ord">' + chips + '</div>' +
    (!viewing && workouts.length === 0 ? '<div class="hm-guide">部位は記録するたびに、次の部位へ進みます。休んだ日は進みません。</div>' : '') + '</div></div>'; /* 初回案内（v407）：分割の回転。トレ記録0件かつ見るモードでない間だけ */
  if (!names.length) {
    if (viewing) {
      /* 見るモードで空の時：記録できる旨は書かず、入力の案内だけにする（編集は見る分割の編集としてそのまま開ける） */
      el.innerHTML = h + '<div class="hm-card"><div class="hm-pad"><div class="hm-empty-ttl">' + dayLabel(type) + ' のメニューはまだ空です</div><div class="hm-empty-txt">種目を入力してください。登録すると、ここに ' + dayLabel(type) + ' のメニューが並びます。</div><button type="button" class="hm-empty-btn" onclick="openEditPage()">種目・メニューを編集</button><div class="hm-empty-note">編集はホーム右上の「編集」からもできます。</div></div></div>';
    } else {
      el.innerHTML = h + '<div class="hm-card"><div class="hm-pad"><div class="hm-empty-ttl">' + dayLabel(type) + ' のメニューはまだ空です</div><div class="hm-empty-txt">まずは種目を登録しましょう。登録すると、ここに今日のメニューが並んで、そのまま記録できるようになります。</div><button type="button" class="hm-empty-btn" onclick="openEditPage()">種目・メニューを編集</button><div class="hm-empty-note">次からも、編集はホーム右上の「編集」からできます。</div></div></div>';
    }
    return;
  }
  h += '<div class="hm-card"><div class="hm-pad" style="padding-bottom:8px"><div class="hm-exh"><div class="hm-lb">今日のメニュー</div><div class="hm-lb hm-gold">' +
    doneN + ' / ' + names.length + ' 完了</div></div><div class="hm-prog"><div style="width:' +
    Math.round(doneN / names.length * 100) + '%"></div></div></div>';
  names.forEach((n, i) => {
    const t = todays.find(x => x.name.trim() === n);
    const rec = t || lastRec(n, today);
    const b = rec ? bestSet(rec.setList) : null;
    const s = series(n);
    const sAll = seriesAll(n);
    const useRm = sAll.some(x => x.rm > 0); /* 調子言葉の主軸は推定1RM（自重種目は総負荷スコア。metric 統一） */
    const open = homeOpen === n;
    const pr = !!t && isPR4(n, today);
    const tr = trendOf(s.map(x => useRm ? x.rm : x.v));
    const volMark = sAll.length >= 2 ? '<span class="hm-tr">総負荷量' + (sAll[sAll.length - 1].v > sAll[sAll.length - 2].v ? '↗' : sAll[sAll.length - 1].v < sAll[sAll.length - 2].v ? '↘' : '→') + '</span>' : ''; /* 総負荷量の併記（直近2日の比較） */
    /* 「アップ」は1番上の種目の「入力」ボタンの左。過去最大重量の記録がなければ押せない状態。
       見るモードでは記録の入口（アップ・入力）は出さない */
    const hasDraft = !!draft && draft.date === today && draft.name.trim() === n;
    const up = (!viewing && i === 0 && !t && !hasDraft) ? '<button type="button" class="hm-in hm-up"' + (maxWeightOf(n) > 0 ? ' onclick="homeWarmup()"' : ' disabled aria-disabled="true"') + '>アップ</button>' : '';
    const actBtn = viewing ? '' : ((t || hasDraft)
      ? '<button type="button" class="hm-in" onclick="homeContinue(' + i + ')">続き</button>'
      : '<button type="button" class="hm-in" onclick="homeFill(' + i + ')">入力</button>');
    h += '<div class="hm-ex' + (open ? ' open' : '') + '" data-i="' + i + '"><div class="hm-exh"><div class="hm-row2"><span class="hm-chk' + (t ? ' f' : '') + '"></span><div class="hm-en' + (t ? ' dn' : '') + '">' +
      escapeHtml(n) + '</div>' + (pr ? prMedal(i) : '') + '</div><div class="hm-act">' + up + actBtn +
      '<button type="button" class="hm-dt">詳細</button>' +
      '<span class="hm-chev"></span></div></div><div class="hm-mini"><div class="hm-st">' +
      (b ? (t ? '今日 ' : '前回 ') + fmtSet(b) : '') +
      (tr ? (tr.cls === 'plat' && open
        ? '<span class="hm-trw"><span class="hm-tr plat">' + trendWord(tr) + '</span><span class="hm-tip">レスト+1分or重量-10%</span></span>'
        : '<span class="hm-tr ' + tr.cls + '">' + trendWord(tr) + '</span>') : '<span class="hm-tr none">' + trendWord(null) + '</span>') + volMark + '</div>' +
      '</div>' +
      (open && s.length ? '<div class="hm-past">' + detailDaysHtml(detailStats(n), 3) + '</div>' : '') +
      '</div>';
  });
  el.innerHTML = h + '</div>';
}
/* シェブロンの動き：ホームは開閉のたびに描き直すので、描き直し後に「開く／閉じる」の動きを付ける（履歴のシェブロンと同じ 0.2 秒） */
function animateChevs(prev, cur) {
  const root = document.getElementById('tabContentHome');
  if (!root) return;
  const mark = (name, cls) => {
    const i = homeNames.indexOf(name);
    const c = i < 0 ? null : root.querySelector('.hm-ex[data-i="' + i + '"] .hm-chev');
    if (c) c.classList.add(cls);
  };
  if (prev !== null && prev !== cur) mark(prev, 'hm-chev-close');
  if (cur !== null && cur !== prev) mark(cur, 'hm-chev-open');
}
document.addEventListener('click', e => {
  const r = e.target.closest('.hm-ex');
  if (!r) return;
  const n = homeNames[parseInt(r.dataset.i, 10)];
  if (n === undefined) return;
  if (e.target.closest('.hm-dt')) { openDetail(n); return; } /* 詳細：別ページ（全画面）へ。ホームの展開状態はそのまま（閉じるのは戻ったとき） */
  const dh = e.target.closest('.dt-dh');
  if (dh) { /* 過去記録の日タップ：セット内訳だけ開閉する（アコーディオンは閉じない） */
    const body = dh.nextElementSibling, ic = dh.querySelector('.ex-toggle-icon');
    if (body) { const hidden = body.classList.toggle('hidden'); if (ic) ic.classList.toggle('is-open', !hidden); }
    return;
  }
  if (e.target.closest('.hm-in')) return;
  const rowEl = e.target.closest('.hm-ex');
  const y = rowEl ? rowEl.getBoundingClientRect().top : 0;
  const prev = homeOpen;
  homeOpen = prev === n ? null : n;
  requestRender({ view: 'home' });
  animateChevs(prev, homeOpen);
  if (rowEl) {
    const now = document.querySelector('#tabContentHome .hm-ex[data-i="' + rowEl.dataset.i + '"]');
    if (now) { const dy = now.getBoundingClientRect().top - y; if (dy) window.scrollBy(0, dy); }
  }
});

/* ===== 種目の編集（画面全体。保存まで確定しない。戻る操作＝キャンセル）
   各部位で「現在オンの枠」を開く。種目リストとテンプレート名をまとめて保存 ===== */
let draft = null, editType = 'PUSH', pastCache = [], meSug = [], recCache = [];
/* 追加フォームの検索候補：入力に部分一致する履歴の種目名（この枠に入っていないもの）を最大8件。
   空欄のときは候補なし＝候補チップは出ない（旧仕様の常時表示チップは廃止） */
function calcMeSug(q) {
  const s = String(q || '').trim().toLowerCase();
  meSug = s ? pastCache.filter(n => n.toLowerCase().includes(s)).slice(0, 8) : [];
}
function meSugHtml() {
  return meSug.map((n, i) => '<button type="button" class="me-chip" data-act="addpast" data-i="' + i + '">' + escapeHtml(n) + '</button>').join('');
}
function paintMeSug() {
  const el = document.getElementById('meSug');
  if (!el) return;
  el.innerHTML = meSugHtml();
  el.style.display = meSug.length ? '' : 'none';
}
/* 記録のある種目の引き継ぎ候補（v433）：部位対応の係数0.7以上の部位が、その日の部位グループに入る種目だけ。
   微妙な種目（デッドリフト等）は複数日に出る。部位対応が未設定の種目は「その他」の日だけ */
function recCandidates(splitId, type, names) {
  const def = SPLITS[splitId] || viewDef();
  const grp = def.musGroups.find(g => g[0] === type);
  let ids = grp ? grp[1] : null;
  if (!ids) { /* OTHER の null は残りの部位全部 */
    const used = new Set();
    def.musGroups.forEach(g => { if (g[1]) g[1].forEach(id => used.add(id)); });
    ids = MUSCLE_IDS.filter(id => !used.has(id));
  }
  return names.filter(n => {
    const mp = muscleData[n];
    if (!mp || !Object.keys(mp).length) return type === 'OTHER';
    return Object.keys(mp).some(id => mp[id] >= 0.7 && ids.includes(id));
  });
}
function renderEditor() {
  const o = document.getElementById('menuEditor');
  if (!o || !draft) return;
  const keep = (document.getElementById('meInput') || {}).value || '';
  const m = draft[editType];
  const seen = new Set();
  pastCache = [];
  [...workouts].sort((a, b) => (a.dateStr < b.dateStr ? 1 : -1)).forEach(w => {
    const n = w.name.trim();
    if (seen.has(n)) return;
    seen.add(n);
    if (!m.on.includes(n) && !m.off.includes(n)) pastCache.push(n);
  });
  recCache = recCandidates(viewSplitId, editType, pastCache);
  calcMeSug(keep);
  const tabs = viewDef().days.map(t => '<button type="button" data-act="type" data-t="' + t + '" class="' + (t === editType ? 'cur' : '') + '">' + dayLabelBr(t) + '</button>').join(''); /* タブは見ている分割の日のみ */
  const rows = m.on.map((n, i) => '<div class="me-row"><div class="me-name">' + escapeHtml(n) + '</div><div class="me-ops">' +
    '<button type="button" data-act="up" data-i="' + i + '"' + (i === 0 ? ' disabled' : '') + '>▲</button>' +
    '<button type="button" data-act="down" data-i="' + i + '"' + (i === m.on.length - 1 ? ' disabled' : '') + '>▼</button>' +
    '<button type="button" data-act="hide" data-i="' + i + '" class="me-del">非表示</button></div></div>').join('') || '<div class="hm-sub me-pad">種目がありません。</div>';
  const offs = m.off.map((n, i) => '<div class="me-row"><div class="me-name dn">' + escapeHtml(n) + '</div><div class="me-ops"><button type="button" data-act="restore" data-i="' + i + '">戻す</button></div></div>').join('');
  const past = meSugHtml();
  o.innerHTML = '<div class="me-head"><div class="me-tabs">' + tabs + '</div></div><div class="me-body">' +
    '<div class="me-sec me-gold">テンプレート名<div class="me-sub">全角5文字まで</div></div><div class="me-add"><input type="text" id="meName" aria-label="テンプレート名" placeholder="テンプレート名" autocomplete="off" value="' +
    escapeHtml(m.name) + '"></div>' +
    '<div class="me-sec me-gold">メニュー<div class="me-sub">上から順に表示</div></div>' + rows +
    '<div class="me-sec me-gold">種目を追加</div><div class="me-add"><input type="text" id="meInput" aria-label="種目名" placeholder="種目名を入力" autocomplete="off" value="' + escapeHtml(keep) +
    '"><button type="button" data-act="add">追加</button></div>' +
    '<div class="me-chips" id="meSug"' + (past ? '' : ' style="display:none"') + '>' + past + '</div>' +
    (recCache.length ? '<div class="me-sec">記録のある種目<div class="me-sub">タップで引き継ぐ</div></div><div class="me-chips">' +
      recCache.map((n, i) => '<button type="button" class="me-chip" data-act="addrec" data-i="' + i + '">' + escapeHtml(n) + '</button>').join('') + '</div>' : '') +
    (offs ? '<div class="me-sec">非表示の種目</div>' + offs : '') +
    '</div><div class="me-foot"><button type="button" data-act="cancel">キャンセル</button><button type="button" data-act="save" class="primary">保存</button></div>';
}
function addName(raw) {
  const n = String(raw || '').trim(), m = draft[editType];
  if (!n) return;
  if (n.length > LIMITS.name) { window.alert('種目名は' + LIMITS.name + '文字以内で入力してください'); return; }
  if (m.on.includes(n)) { window.alert('すでにメニューにあります'); return; }
  const k = m.off.indexOf(n);
  if (k >= 0) m.off.splice(k, 1);
  m.on.push(n);
}
function closeEditor() { draft = null; }
const editorOpen = () => !!editEl;
/* 下書きを現在の枠から作り直す（開いた時・保存後・キャンセル・枠切替後） */
function initDraft() {
  draft = {};
  PPL_TYPES.forEach(t => { const s = activeSlot(menuKey(viewSplitId, t)); draft[t] = { name: s.name, on: s.on.slice(), off: s.off.slice() }; }); /* 下書きは全タイプ分（保持用）。「その他」は見ている分割の枠から取る。編集・保存の対象は見ている分割の日だけ */
}
/* 未保存の変更があるか（見ている分割の日だけ比べる） */
function draftDirty() {
  if (!draft) return false;
  return viewDef().days.some(t => {
    const s = activeSlot(menuKey(viewSplitId, t)), d = draft[t];
    if (!d) return false;
    const name = fitName(String(d.name || '').trim()) || s.name;
    return name !== s.name || d.on.join('\n') !== s.on.join('\n') || d.off.join('\n') !== s.off.join('\n');
  });
}

/* ===== 画面の重なり防止（メニュー編集／日付シート）と履歴スタックの同期
   ・重なる画面は同時に1つだけ。履歴の重なり用エントリ（state: {me:1} か {sheet:1}）も常に1つだけ
   ・閉じる操作（✕／キャンセル／保存／背景タップ）は画面をすぐ消して履歴を1つ戻す。ブラウザの戻る操作は popstate で画面を消す
   ・history.back() の完了（popstate）を待つあいだに開く操作が来たら、完了後に実行する ===== */
let navBusy = false, navQueue = [], navTimer = null;
let detailEl = null, detailState = null; /* 種目別の詳細ページ（全画面）と、その表示状態（開くたびに初期状態から作る） */
function navDone() {
  navBusy = false;
  clearTimeout(navTimer);
  const q = navQueue;
  navQueue = [];
  q.forEach(f => { try { f(); } catch (e) { console.log(e); } });
}
function layerFlagged() { const s = history.state; return !!(s && (s.sheet || s.me || s.ex || s.ach || s.ai || s.body || s.set || s.meal || s.edit || s.hub || s.hiit || s.graph || s.rec)); }
let topOpenPage = ''; /* 最後に開いたトップ側ページ（下バーの光はこれだけで決める） */
function syncTopNav() {
  const tn = document.getElementById('topNav');
  if (!tn) return;
  const kids = tn.children; /* 空き枠（span）を含む子要素で数える。button だけで数えると番号がずれて光とタップ判定が壊れる */
  if (!kids.length) return;
  tn.querySelectorAll('button').forEach(b => b.classList.remove('on'));
  const t = topOpenPage === 'ai' ? kids[0] : topOpenPage === 'ach' ? kids[1] : topOpenPage === 'set' ? kids[3] : kids[2]; /* 分析0・プロフ1・丸2・設定3・保存表示4（span） */
  if (t && t.tagName === 'BUTTON') t.classList.add('on');
}
function enterLayer(flag) {
  try {
    if (layerFlagged()) history.replaceState({ [flag]: 1 }, ''); /* すでに重なり用の履歴があれば差し替え（増やさない） */
    else history.pushState({ [flag]: 1 }, '');
  } catch (e) {}
  if (flag === 'meal' || flag === 'ach' || flag === 'set' || flag === 'hub' || flag === 'ai') topOpenPage = flag;
  [mealEl, achEl, setEl, bodyEl, hubEl, aiEl, graphEl, recEl].forEach(el => { if (el) el.style.zIndex = ''; });
  const topEl = flag === 'meal' ? mealEl : flag === 'ach' ? achEl : flag === 'set' ? setEl : flag === 'body' ? bodyEl : flag === 'hub' ? hubEl : flag === 'ai' ? aiEl : flag === 'graph' ? graphEl : flag === 'rec' ? recEl : null;
  if (topEl) topEl.style.zIndex = '121'; /* 切替中は新しいページを必ず最前面に */
  syncTopNav();
}
function leaveLayer() {
  if (!layerFlagged()) return;
  navBusy = true;
  clearTimeout(navTimer);
  navTimer = setTimeout(navDone, 600); /* popstate が来なくても止まらないように */
  try { history.back(); } catch (e) { navDone(); }
}
function afterNav(fn) { if (navBusy) navQueue.push(fn); else fn(); }
/* 重なる画面（メニュー編集／日付シート）を開く共通の入口
   ・canOpen() が false なら何もしない（同時に開かない）。戻る操作の完了待ちなら、完了後にもう一度確かめて開く
   ・開く前にテンキーを閉じ、build()（画面を作って取り付け、描画関数を返す）→ 履歴の重なり用エントリ → 描画 の順 */
function openLayer(flag, canOpen, build) {
  if (!canOpen()) return;
  afterNav(() => {
    if (!canOpen()) return;
    closePad();
    const paintLayer = build();
    enterLayer(flag);
    if (paintLayer) paintLayer();
  });
}
window.addEventListener('popstate', () => {
  const s = history.state || {};
  if (!s.help && helpHist) {
    helpHist = false;
    const ho = document.getElementById('modal');
    if (ho && ho.dataset.helpGen) {
      if (Number(ho.dataset.helpGen) > helpBackGen) {
        /* 閉じる操作の完了前に開き直された分：履歴を積み直して開いたままにする */
        try { history.pushState(Object.assign({}, s, { help: 1 }), ''); helpHist = true; helpBackGen = Number(ho.dataset.helpGen); } catch (e) {}
      } else { ho.remove(); restoreModalFocus(); }
    }
  }
  if (!s.sheet) removeSheet();
  if (!s.me) closeEditor();
  if (!s.ex) removeDetail();
  if (!s.ach) removeAch();
  if (!s.ai) removeAiPage();
  if (!s.body) removeBodyPage();
  if (!s.set) removeSetPage();
  if (!s.hub) removeHubPage();
  if (!s.graph) removeGraphPage();
  if (!s.rec) removeRecPage();
  if (!s.meal) removeMealPage();
  if (!s.edit) removeEditPage();
  if (!s.hiit && hiitState) hiitBackStop(); /* HIIT全画面で戻る操作＝終了（記録しない） */
  if (!layerFlagged()) { topOpenPage = ''; document.body.classList.remove('gate-switch'); syncTopNav(); } /* ページを閉じてトップに戻ったら、カレンダーの光にする */
  navDone();
});
function leaveEditor() { closeEditor(); }
/* テンプレート名の入力：変換中は触らず、確定したら文字数を超えた分を切って下書きへ */
function onEditorInput(e) {
  if (!draft || !e.target || e.isComposing) return;
  if (e.target.id === 'meInput') { calcMeSug(e.target.value); paintMeSug(); return; }
  if (e.target.id !== 'meName') return;
  const v = fitName(e.target.value);
  if (v !== e.target.value) e.target.value = v;
  draft[editType].name = v;
}
function onEditorClick(e) {
  const b = e.target.closest('button');
  if (!b || !draft) return;
  const act = b.dataset.act, m = draft[editType], i = parseInt(b.dataset.i, 10);
  if (act === 'cancel') { initDraft(); renderEditor(); return; }
  if (act === 'save') {
    /* 保存できなければ、メモリ・保存領域とも元に戻し、編集画面は開いたまま（成功の通知は出さない） */
    const ok = transact(['menu'], () => {
      viewDef().days.forEach(t => { /* 保存するのは見ている分割の日だけ。他の日の枠には触らない */
        const k = menuKey(viewSplitId, t), s = activeSlot(k), d = draft[t]; /* 「その他」は見ている分割の保存キーへ書く */
        s.name = fitName(String(d.name || '').trim()) || ('枠' + (tplData[k].idx + 1));
        const l = normMenu({ [k]: d })[k];
        s.on = l.on;
        s.off = l.off;
      });
    });
    if (!ok) return;
    initDraft();
    renderEditor();
    requestRender('menu');
    window.alert('メニューを保存しました', 0, 'ok');
    return;
  }
  if (act === 'type') editType = b.dataset.t;
  else if (act === 'up' && i > 0) { const t = m.on[i - 1]; m.on[i - 1] = m.on[i]; m.on[i] = t; }
  else if (act === 'down' && i < m.on.length - 1) { const t = m.on[i + 1]; m.on[i + 1] = m.on[i]; m.on[i] = t; }
  else if (act === 'hide') m.off.push(m.on.splice(i, 1)[0]);
  else if (act === 'restore') m.on.push(m.off.splice(i, 1)[0]);
  else if (act === 'addpast') addName(meSug[i]);
  else if (act === 'addrec') addName(recCache[i]);
  else if (act === 'add') { const inp = document.getElementById('meInput'); if (inp) { addName(inp.value); inp.value = ''; } }
  renderEditor();
}
/* 「編集・分析/設定」タブ：各部位の4枠ボタン（オン＝ゴールド塗り、オフ＝金枠）。タップで即切り替え */
function renderMenuSummary() {
  const el = document.getElementById('menuSummary');
  if (!el) return;
  ensureMenu();
  el.innerHTML = viewDef().days.map(t => { const td = tplData[menuKey(viewSplitId, t)]; return '<div class="ms-row"><span class="ms-t' + (t === 'SHOULDER' ? ' ms-t-long' : '') + '">' + dayLabelBr(t) + '</span><div class="ms-slots">' +
    td.slots.map((s, i) => '<button type="button" class="ms-slot' + (i === td.idx ? ' on' : '') + '" onclick="tplSelect(\'' + t + '\',' + i + ')">' + escapeHtml(s.name) +
      '</button>').join('') +
    '</div></div>'; }).join('');
}

/* ===== カレンダー（編集・分析/設定タブの一番上。記録の編集・削除はここから開く日付シートに一本化） ===== */
let cal = (() => { const n = new Date(); return { y: n.getFullYear(), m: n.getMonth() }; })();
let calOpen = false; /* false=1週間表示（普段）／true=月表示。保存しない（開き直しで1週間へ） */
let calWeek = null; /* 1週間表示の週の初日（日曜）。null の間は今週 */
function calSundayOf(ds) { const d = new Date(ds + 'T00:00:00'); return shiftDate(ds, -d.getDay()); }
function calResetWeek() {
  const n = new Date();
  calOpen = false;
  calWeek = calSundayOf(dstr(n));
  cal = { y: n.getFullYear(), m: n.getMonth() };
}
window.calToggle = function () {
  calOpen = !calOpen;
  if (calOpen) { const d = new Date((calWeek || calSundayOf(dstr(new Date()))) + 'T00:00:00'); d.setDate(d.getDate() + 3); cal = { y: d.getFullYear(), m: d.getMonth() }; }
  requestRender({ view: 'calendar' });
};
window.calShift = function (d) {
  if (!calOpen) { /* 1週間表示中の矢印は週送り。今週より未来へは送らない */
    const cur = calSundayOf(dstr(new Date()));
    const next = shiftDate(calWeek || cur, 7 * d);
    if (next > cur) return;
    calWeek = next;
    requestRender({ view: 'calendar' });
    return;
  }
  const n = new Date(), t = cal.y * 12 + cal.m + d;
  if (t > n.getFullYear() * 12 + n.getMonth()) return;
  cal = { y: Math.floor(t / 12), m: t % 12 };
  requestRender({ view: 'calendar' });
};
/* 未来日の回転予定：今日の部位（見る分割）から数えるだけ。保存しないので記録しなければ翌日も同じ部位にずれる。
   今日が休息日なら部位は進めないので、未来日の表示は1日分ずらす（明日＝今日の部位、明後日＝次の部位。v375） */
function calPartOf(ds, today) {
  const vd = viewDef();
  const cur = viewSplitId !== splitId ? todayTypeForView(viewSplitId) : todayType(true);
  const i = vd.days.indexOf(cur);
  const off = Math.round((new Date(ds + 'T00:00:00') - new Date(today + 'T00:00:00')) / 86400000) - (dayKind(today) === 'rest' ? 1 : 0);
  const t = vd.days[(((i < 0 ? 0 : i) + off) % vd.days.length + vd.days.length) % vd.days.length];
  return t === 'SHOULDER' ? 'Shoulder' : t === 'FULL' ? 'FULL' : t;
}
function renderCalendar() {
  const el = document.getElementById('calendarCard');
  if (!el) return;
  const tDays = new Set(workouts.map(w => w.dateStr)), cDays = new Set(cardios.map(c => c.dateStr)), hDays = new Set(hiitDays.map(x => x.d));
  const mDays = new Set(Object.keys(mealStore.days).filter(k => mealStore.days[k] && mealStore.days[k].length));
  const sDays = new Set(Object.keys(suppStore.days).filter(k => suppStore.days[k] && suppStore.days[k].length));
  const n = new Date(), today = dstr(n);
  /* 記録の印は金の斜線（v435）：左上から筋トレ・有酸素・HIIT・食事・サプリの5本。
     記録がある帯だけ金、ない帯は地色。帯の間は黒い細い隙間で線として読ませる。
     判定は旧アイコンと同じ記録集合。凡例はカレンダーの下に斜線の図＋順番（v436） */
  const CAL_BANDS = ['筋トレ', '有酸素', 'HIIT', '食事', 'サプリ'];
  const bandsOf = s => [tDays.has(s), cDays.has(s), hDays.has(s), mDays.has(s), sDays.has(s)];
  const stripeBg = bands => {
    if (!bands.some(Boolean)) return '';
    const stops = [];
    bands.forEach((on, i) => {
      stops.push((on ? 'var(--gold)' : 'var(--surface)') + ' ' + (i * 20 + 2) + '% ' + ((i + 1) * 20 - 2) + '%');
      if (i < 4) stops.push('#0a0a0b ' + ((i + 1) * 20 - 2) + '% ' + ((i + 1) * 20 + 2) + '%');
    });
    return ' style="background:linear-gradient(135deg,' + stops.join(',') + ')"';
  };
  const cell = s => {
    const d = Number(s.slice(8, 10));
    const bands = bandsOf(s), rest = dayKind(s) === 'rest';
    const hasMark = rest || bands.some(Boolean);
    /* 今日・未来日も、記録が入った時点で部位名を斜線・「休」に入れ替える（v323）。
       記録が何もない間だけ部位名。全部消えれば描画時に自然と部位名へ戻る */
    const sub = hasMark || s < today
      ? (rest ? '<span class="cal-rest">休</span>' : '')
      : '<span class="cal-part' + (s === today ? ' cal-part-today' : '') + '">' + calPartOf(s, today) + '</span>';
    const names = CAL_BANDS.filter((_, i) => bands[i]);
    const label = s + (rest ? ' 休息日' : '') + (names.length ? ' ' + names.join('・') : '') + (cheatDays[s] ? ' チートデイ' : '');
    return '<div class="cal-d' + (s === today ? ' today' : '') + (bands.some(Boolean) ? ' has-stripes' : '') + '" data-d="' + s + '" data-marks="' + bands.map(b => b ? '1' : '0').join('') + '" role="button" aria-label="' + label + '"' + stripeBg(bands) + '>' +
      (cheatDays[s] ? '<i class="cal-cheat" aria-hidden="true"></i>' : '') + /* チートデイはマス全体に真っ赤な☓。日付と「休」は上に残す（v380） */
      '<span class="cal-date">' + d + '</span><span class="cal-m">' + sub + '</span></div>';
  };
  let g = '日月火水木金土'.split('').map(w => '<div class="cal-w">' + w + '</div>').join('');
  let title, atCur;
  if (!calOpen) {
    const ws = calWeek || calSundayOf(today);
    for (let i = 0; i < 7; i++) g += cell(shiftDate(ws, i));
    const mid = new Date(shiftDate(ws, 3) + 'T00:00:00');
    title = mid.getFullYear() + '年' + (mid.getMonth() + 1) + '月';
    atCur = ws >= calSundayOf(today);
  } else {
    const first = new Date(cal.y, cal.m, 1).getDay(), len = new Date(cal.y, cal.m + 1, 0).getDate();
    atCur = cal.y * 12 + cal.m >= n.getFullYear() * 12 + n.getMonth();
    g += '<div></div>'.repeat(first);
    for (let d = 1; d <= len; d++) g += cell(cal.y + '-' + pad(cal.m + 1) + '-' + pad(d));
    g += '<div></div>'.repeat((7 - (first + len) % 7) % 7); /* 月末の余りマス（月初の空白と同じ。金の格子の下地が透けないように） */
    title = cal.y + '年' + (cal.m + 1) + '月';
  }
  el.innerHTML = '<div class="cal-head"><button type="button" onclick="calShift(-1)" aria-label="' + (calOpen ? '前の月' : '前の週') + '">‹</button>' +
    '<button type="button" class="cal-title" onclick="calToggle()" aria-expanded="' + calOpen + '">' + title + '<span class="cal-chev">' + (calOpen ? '▲' : '▼') + '</span></button>' +
    '<button type="button" onclick="calShift(1)"' + (atCur ? ' disabled' : '') + ' aria-label="' + (calOpen ? '次の月' : '次の週') + '">›</button></div><div class="cal-grid">' + g +
    '</div><div class="cal-legend"><span class="cal-legend-diag" aria-hidden="true"></span><span>左から 筋トレ・有酸素・HIIT・食事・サプリ</span></div>'; /* 凡例は斜線の図＋順番（v436）。「休」は文字で分かるため入れない */
}

/* ===== 日付タップ：ボトムシート
   上＝日付＋PUSH/PULL/LEGS/OTHER、中＝トレ種目アコーディオン、下＝有酸素、最下部＝追加ボタン（未来日なし）
   閉じる：背景タップ／✕／ブラウザの戻る ===== */
let sheetEl = null, sheetDate = null;
function sheetHtml(d) {
  const today = dstr(new Date());
  const items = workouts.filter(w => w.dateStr === d);
  const cs = cardios.filter(c => c.dateStr === d);
  const cur = pplOf(d);
  let h = '<div class="sh-head"><span class="text-sm font-bold text-orange-400">' + fmtD(d) + '</span>' +
    '<button type="button" class="ppl-btn" aria-haspopup="dialog" onclick="pickPpl(\'' + d + '\')">' + dayLabel(cur) + '</button>' +
    (d <= today ? '<button type="button" class="cheat-btn' + (cheatDays[d] ? ' on' : '') + '" data-sh="cheat" aria-haspopup="dialog" aria-pressed="' + !!cheatDays[d] + '">チートデイ</button>' : '') + /* 部位ボタンの隣。未来日には出さない（v380） */
    '<button type="button" class="sh-x" data-sh="close" aria-label="閉じる">✕</button></div><div class="sh-body">';
  /* 休息日トグル（v375）：見出し行の下の最上部。未来日には出さない（実績専用）。
     トレ・HIIT記録がある日は無効表示で理由を添える（付いているマークは外せる） */
  if (d <= today) {
    const marked = !!restDays[d];
    const hasTrain = items.length > 0, hasHiit = hiitEntriesOn(d).length > 0;
    const can = marked || (!hasTrain && !hasHiit);
    const note = marked ? 'もう一度で取り消し' : can ? '有酸素だけの日も可' : (hasTrain && hasHiit ? 'トレ・HIIT記録があるため不可' : hasTrain ? 'トレ記録があるため不可' : 'HIIT記録があるため不可');
    h += '<div class="sh-rest"><button type="button" class="sh-rest-btn' + (marked ? ' on' : '') + '" data-sh="rest" aria-pressed="' + marked + '"' + (can ? '' : ' disabled') + '>休息日として記録</button>' +
      '<span class="sh-rest-note">' + note + '</span></div>';
  }
  h += '<div class="sh-sec">トレーニング</div>';
  if (items.length) {
    h += '<div class="space-y-2">' + items.map(item => {
      const sets = item.setList.map((s, i) => '<div class="text-xs text-gray-300 font-semibold flex items-center gap-2"><span class="text-gray-500 w-4">' + (i + 1) +
        '.</span><span class="text-white">' + s.weight + ' kg</span> × <span class="text-white">' + s.reps + ' 回</span></div>').join('');
      return '<div class="bg-gray-900 border border-gray-700 rounded-xl p-3" data-id="' + item.id + '">' +
        '<div class="flex justify-between items-center cursor-pointer select-none" onclick="toggleExerciseAccordion(this)">' +
        '<div class="flex items-center gap-2"><span class="text-sm font-bold text-white">' + escapeHtml(item.name) + '</span><span class="text-xs text-white">(' + item.setList.length + 'セット)</span></div>' +
        '<div class="flex items-center gap-2">' +
        '<button type="button" onclick="event.stopPropagation(); sheetEdit(\'' + item.id + '\')" class="ex-edit">編集</button>' +
        '<button type="button" onclick="event.stopPropagation(); deleteWorkout(\'' + item.id + '\')" class="del-x p-1" aria-label="このトレーニング記録を削除">✕</button><span class="text-xs text-gray-400 ex-toggle-icon">▼</span></div></div>' +
        '<div class="ex-content hidden mt-2 pt-2 border-t border-gray-800 space-y-1">' + sets + '</div></div>';
    }).join('') + '</div>';
  } else {
    h += '<div class="hm-sub">記録なし</div>';
  }
  h += '<div class="sh-sec">有酸素</div>';
  if (cs.length) {
    h += '<div class="space-y-2">' + cs.map(c => '<div class="flex justify-between items-center bg-gray-900 border border-gray-700 rounded-xl p-3"><span class="text-xs text-white">' +
      cardioKindLabelOf(c) + ' ' + c.minutes + '分 / 約' + Math.round(c.minutes * cardioKcalPerMin(cardioKindIdOf(c))) + 'kcal</span><button type="button" onclick="deleteCardio(\'' + c.id + '\')" class="del-x p-1" aria-label="この有酸素記録を削除">✕</button></div>').join('') + '</div>';
  } else {
    h += '<div class="hm-sub">記録なし</div>';
  }
  h += '<div class="sh-sec">HIIT</div>';
  const hes = hiitEntriesOn(d);
  if (hes.length) {
    h += '<div class="space-y-2">' + hes.map(x => '<div class="flex justify-between items-center bg-gray-900 border border-gray-700 rounded-xl p-3"><span class="text-xs text-white">🔥 ' +
      escapeHtml(x.name || 'HIIT') + (typeof x.w === 'number' ? '（' + x.w + '秒/' + x.r + '秒×' + x.n + '）' : '') + '</span><button type="button" data-sh="hdel:' + escapeHtml(x.name) + '" class="del-x p-1" aria-label="このHIIT記録を削除">✕</button></div>').join('') + '</div>';
  } else {
    h += '<div class="hm-sub">記録なし</div>';
  }
  h += '<div class="sh-sec">食事</div>';
  const ments = mealEntriesOn(d);
  const dayS = mealDayPfc(d);
  if (ments.length) {
    h += '<div class="space-y-2">' + ments.map((e, ei) => {
      const s = mealPfcSum(e.items);
      return '<div class="bg-gray-900 border border-gray-700 rounded-xl p-3" data-mid="' + ei + '">' +
        '<div class="flex justify-between items-center cursor-pointer select-none" onclick="toggleMealAccordion(this)">' +
        '<div class="flex items-center gap-2"><span class="text-sm font-bold text-white">' + (ei + 1) + '</span><span class="text-xs text-white">' + mlFmt(mealItemsKcal(e.items)) + ' kcal</span><span class="text-xs text-white">（' + pfcTripleText(s, '/', mlFmt1, 'g') + pfcNoteHtml(s, '・') + '）</span></div>' +
        '<div class="flex items-center gap-2">' +
        '<button type="button" onclick="event.stopPropagation(); sheetMealEdit(' + ei + ')" class="ex-edit">編集</button>' +
        '<button type="button" onclick="event.stopPropagation(); sheetDelMealEntry(\'' + d + '\', ' + ei + ')" class="del-x p-1" aria-label="この食事記録を削除">✕</button><span class="text-xs text-gray-400 ex-toggle-icon">▼</span></div></div>' +
        '<div class="ex-content hidden mt-2 pt-2 border-t border-gray-800 space-y-1">' +
        e.items.map(it => '<div class="flex justify-between items-start gap-2"><span class="text-xs text-gray-300 flex-1 min-w-0">' + escapeHtml(it.name) + (it.label ? '（' + escapeHtml(it.label) + '）' : '') + ' <span class="text-gray-500 whitespace-nowrap">' + pfcTripleText(mealPfcSum([it]), '/', mlFmt1, 'g') + '</span></span><span class="text-xs text-gray-500 shrink-0">' + mlFmt(mealItemKcal(it)) + '</span></div>').join('') +
        '</div></div>';
    }).join('') + '</div>' +
      '<div class="sh-meal-total">合計 ' + mlFmt(mealDayKcal(d)) + ' kcal（' + pfcTripleText(dayS, '/', mlFmt1, 'g') + pfcNoteHtml(dayS, '・') + '）</div>';
  } else {
    h += '<div class="hm-sub">記録なし</div>';
  }
  h += '<div class="sh-sec">サプリ</div>';
  const sents = suppEntriesOn(d);
  if (sents.length) {
    h += '<div class="space-y-2">' + sents.map((e, ei) => {
      return '<div class="bg-gray-900 border border-gray-700 rounded-xl p-3" data-sid="' + ei + '">' +
        '<div class="flex justify-between items-center cursor-pointer select-none" onclick="toggleSuppAccordion(this)">' +
        '<div class="flex items-center gap-2"><span class="text-sm font-bold text-white">' + (ei + 1) + '</span><span class="text-xs text-white">' + e.items.length + ' 品</span></div>' +
        '<div class="flex items-center gap-2">' +
        '<button type="button" onclick="event.stopPropagation(); sheetSuppEdit(' + ei + ')" class="ex-edit">編集</button>' +
        '<button type="button" onclick="event.stopPropagation(); sheetDelSuppEntry(\'' + d + '\', ' + ei + ')" class="del-x p-1" aria-label="このサプリ記録を削除">✕</button><span class="text-xs text-gray-400 ex-toggle-icon">▼</span></div></div>' +
        '<div class="ex-content hidden mt-2 pt-2 border-t border-gray-800 space-y-1">' +
        e.items.map(it => '<div class="flex justify-between items-start gap-2"><span class="text-xs text-gray-300 flex-1 min-w-0">' + escapeHtml(it.name) + (it.g > 0 ? '（' + it.g + 'g）' : '') + '</span></div>').join('') +
        '</div></div>';
    }).join('') + '</div>';
  } else {
    h += '<div class="hm-sub">記録なし</div>';
  }
  h += '</div>';
  if (d <= today) {
    h += '<div class="sh-foot five"><button type="button" data-sh="addw">トレーニング追加</button><button type="button" data-sh="addc">有酸素追加</button>' +
      '<button type="button" data-sh="addh">HIIT追加</button><button type="button" data-sh="addm">食事追加</button><button type="button" data-sh="adds">サプリ追加</button></div>';
  }
  return h;
}
function renderSheet() {
  if (!sheetEl || !sheetDate) return;
  const box = sheetEl.firstElementChild;
  if (!box) return;
  const openIds = [...box.querySelectorAll('.ex-content:not(.hidden)')].map(e => { const c = e.closest('[data-id]'); return c ? c.dataset.id : null; }).filter(Boolean);
  const openMids = [...box.querySelectorAll('[data-mid]')].filter(f => { const c = f.querySelector('.ex-content'); return c && !c.classList.contains('hidden'); }).map(f => f.dataset.mid);
  const openSids = [...box.querySelectorAll('[data-sid]')].filter(f => { const c = f.querySelector('.ex-content'); return c && !c.classList.contains('hidden'); }).map(f => f.dataset.sid);
  const oldBody = box.querySelector('.sh-body');
  const top = oldBody ? oldBody.scrollTop : 0;
  box.innerHTML = sheetHtml(sheetDate);
  openIds.forEach(id => {
    const c = box.querySelector('[data-id="' + id + '"]');
    const content = c && c.querySelector('.ex-content'), icon = c && c.querySelector('.ex-toggle-icon');
    if (content) content.classList.remove('hidden');
    if (icon) icon.classList.add('is-open');
  });
  openMids.forEach(mid => {
    const f = box.querySelector('[data-mid="' + mid + '"]');
    const content = f && f.querySelector('.ex-content'), icon = f && f.querySelector('.ex-toggle-icon');
    if (content) content.classList.remove('hidden');
    if (icon) icon.classList.add('is-open');
  });
  openSids.forEach(sid => {
    const f = box.querySelector('[data-sid="' + sid + '"]');
    const content = f && f.querySelector('.ex-content'), icon = f && f.querySelector('.ex-toggle-icon');
    if (content) content.classList.remove('hidden');
    if (icon) icon.classList.add('is-open');
  });
  const nb = box.querySelector('.sh-body');
  if (nb) nb.scrollTop = top;
  syncChev(box);
}
function removeSheet() {
  const pk = document.getElementById('pplPicker'); /* 部位選択モーダルが開いたままシートが閉じても残さない */
  if (pk) { pk.remove(); restoreModalFocus(); }
  const hp = document.getElementById('hiitPicker'); /* HIIT選択モーダルも同様 */
  if (hp) { hp.remove(); restoreModalFocus(); }
  const cp = document.getElementById('cheatPicker'); /* チートデイの倍率モーダルも同様 */
  if (cp) { cp.remove(); restoreModalFocus(); }
  if (sheetEl) { sheetEl.remove(); restoreModalFocus(); }
  sheetEl = null;
  sheetDate = null;
}
function closeSheet() {
  if (!sheetEl) return;
  removeSheet();
  leaveLayer();
}
function openSheet(d) {
  /* メニュー編集が開いている間は開かない（編集中の内容を守る） */
  openLayer('sheet', () => !sheetEl && !editorOpen() && !detailEl, () => {
    sheetDate = d;
    sheetEl = document.createElement('div');
    sheetEl.id = 'daySheet';
    sheetEl.setAttribute('role', 'dialog');
    sheetEl.setAttribute('aria-modal', 'true');
    sheetEl.setAttribute('aria-label', '日付の記録');
    sheetEl.innerHTML = '<div class="sheet-box"></div>';
    sheetEl.addEventListener('click', async e => {
      if (e.target === sheetEl) { closeSheet(); return; }
      const b = e.target.closest('[data-sh]');
      if (!b) return;
      const day = sheetDate, a = b.dataset.sh;
      if (a === 'close') closeSheet();
      else if (a === 'rest') { toggleRestDay(day); }
      else if (a === 'cheat') { pickCheat(day); }
      else if (a === 'addw') { if (draftInfo() && !(await confirmDiscardDraft())) return; closeSheet(); enterFitness(); switchTab('workout'); resetForm(); setFormDate(day); }
      else if (a === 'addc') { closeSheet(); enterFitness(); switchTab('cardio'); setCardioDate(day); }
      else if (a === 'addh') { pickHiit(day); }
      else if (a === 'addm') { closeSheet(); openMealPage(day); }
      else if (a === 'adds') { closeSheet(); openSuppPage(day); }
      else if (a.indexOf('hdel:') === 0) { sheetDelHiit(day, a.slice(5)); }
    });
    document.body.appendChild(sheetEl);
    return () => { renderSheet(); focusModal(sheetEl, '[data-sh="close"]'); };
  });
}
/* 編集：シートを閉じてトレーニングタブの編集状態へ */
/* 日付シートのHIIT欄：その日の実施マークを1件取り消す（他の削除と同じく確認ダイアログ＋元に戻すトースト） */
window.sheetDelHiit = async function (d, name) {
  if (!d) return;
  if (!(await askConfirm('このHIITの記録を削除しますか？'))) return;
  const entry = hiitEntriesOn(d).find(x => x.name === name) || null;
  const ok = removeHiitDay(d, name);
  if (sheetDate === d) renderSheet();
  requestRender('all');
  if (ok && window.showUndoToast) {
    showUndoToast('HIITの記録を削除しました', () => {
      markHiitDay(d, name, entry);
      requestRender('all');
      if (sheetDate === d) renderSheet();
    });
  }
};
/* 日シートの食事枠アコーディオン：日シート内は1つだけ開く（再描画せずクラス切替＝シェブロンがアニメーションする） */
window.toggleMealAccordion = h => {
  const sb = h.closest('#daySheet .sheet-box');
  if (sb && !sb.style.height) sb.style.height = sb.offsetHeight + 'px';
  closeSheetOthers(sb, h.closest('[data-mid]')); /* v412：区切りを跨いで1つだけ開く */
  toggle(h, '.ex-toggle-icon');
};
window.toggleSuppAccordion = h => {
  const sb = h.closest('#daySheet .sheet-box');
  if (sb && !sb.style.height) sb.style.height = sb.offsetHeight + 'px';
  closeSheetOthers(sb, h.closest('[data-sid]')); /* v412：区切りを跨いで1つだけ開く */
  toggle(h, '.ex-toggle-icon');
};
/* 枠の編集：シートを閉じて食事ページの枠編集モードへ（入口はここだけ） */
window.sheetMealEdit = function (ei) {
  const d = sheetDate;
  closeSheet();
  mealPendingEdit = { e: ei };
  mealSheetEdit = true; /* キャンセル／更新したらトップ（カレンダー）へ戻る */
  openMealPage(d);
};
window.sheetSuppEdit = function (ei) {
  const d = sheetDate;
  closeSheet();
  suppPendingEdit = { e: ei };
  suppSheetEdit = true; /* キャンセル／更新したらトップ（カレンダー）へ戻る */
  openSuppPage(d);
};
window.sheetDelSuppEntry = async function (d, ei) {
  if (!d) return;
  const dayArr = suppStore.days[d];
  if (!dayArr || !dayArr[ei]) return;
  if (!(await askConfirm('このサプリを削除しますか？'))) return;
  const before = JSON.parse(JSON.stringify(dayArr));
  const ok = suppMut(() => {
    suppStore.days[d].splice(ei, 1);
    if (!suppStore.days[d].length) delete suppStore.days[d];
  });
  if (!ok) return;
  if (sheetDate === d) renderSheet();
  requestRender('all');
  if (window.showUndoToast) {
    showUndoToast('サプリを削除しました', () => {
      suppMut(() => { suppStore.days[d] = before; });
      requestRender('all');
      if (sheetDate === d) renderSheet();
    });
  }
};
/* 枠ごと削除（確認＋元に戻す） */
window.sheetDelMealEntry = async function (d, ei) {
  if (!d) return;
  const dayArr = mealStore.days[d];
  if (!dayArr || !dayArr[ei]) return;
  if (!(await askConfirm('この食事を削除しますか？'))) return;
  const before = JSON.parse(JSON.stringify(dayArr));
  const ok = mealMut(() => {
    mealStore.days[d].splice(ei, 1);
    if (!mealStore.days[d].length) delete mealStore.days[d];
  });
  if (!ok) return;
  if (sheetDate === d) renderSheet();
  requestRender('all');
  if (window.showUndoToast) {
    showUndoToast('食事を削除しました', () => {
      mealMut(() => { mealStore.days[d] = before; });
      requestRender('all');
      if (sheetDate === d) renderSheet();
    });
  }
};
window.sheetEdit = async function (id) {
  const d = draftInfo();
  if (d && d.editingId === id) {
    closeSheet();
    enterFitness();
    switchTab('workout'); /* 同じ記録の下書きは上書きせず、そのまま続きを開く */
    window.__sheetEditTop = true;
    return;
  }
  if (d && !(await confirmDiscardDraft())) return;
  closeSheet();
  enterFitness(); /* トップのカレンダーが上に残らないよう、フィットネスへ入ってから編集する */
  switchTab('workout');
  editWorkout(id);
  window.__sheetEditTop = true; /* 更新したらトップページへ戻る */
};
document.addEventListener('click', e => {
  const c = e.target.closest('.cal-d[data-d]');
  if (!c) return;
  if (calOpen) { calWeek = calSundayOf(c.dataset.d); calOpen = false; renderCalendar(); } /* 月表示で選んだ日を含む週へ戻る */
  openSheet(c.dataset.d);
});

/* ===== 種目別の詳細ページ（ホームの種目行を開いて「詳細」→ 独立した全画面。右上の金の「✕」／戻る操作／余白タップで閉じる）
   ・閉じるとホームの種目の展開は閉じた状態に戻る。もう一度開くと、グラフの件数（5件）は初期状態から始まる（状態は開くたびに作り直す）
   ・内容：基本サマリー（総実施回数・累計総負荷）／自己ベスト（PR）／グラフ・推移（5・10・20件）と前回比
   ・グラフは既存の line()（金＝総合・赤＝推定1RM。色は固定）をそのまま使う ===== */
const DETAIL_COUNTS = [5, 10, 20];
function detailStats(name) {
  const map = {};
  workouts.filter(w => w.name.trim() === name).forEach(w => { (map[w.dateStr] = map[w.dateStr] || []).push(...w.setList); });
  const days = Object.keys(map).sort();
  const st = { days, map, vol: 0, pw: null, p1: null, ps: null };
  days.forEach(d => { /* 古い日から順に見て「より大きい」ときだけ更新する＝同値なら最初に達成した日 */
    const sets = map[d];
    sets.forEach(s => {
      st.vol += s.weight * s.reps;
      if (s.weight > 0 && (!st.pw || s.weight > st.pw.v)) st.pw = { v: s.weight, d };
    });
    const rm = est1RM(sets), mt = metric(sets);
    if (rm > 0 && (!st.p1 || rm > st.p1.v)) st.p1 = { v: rm, d };
    if (!st.ps || mt > st.ps.v) st.ps = { v: mt, d };
  });
  return st;
}
const r1 = x => Math.round(x * 10) / 10;
function diffHtml(d, unit) {
  const v = r1(d);
  if (v === 0) return '<span class="dt-d same">±0</span>';
  return '<span class="dt-d ' + (v > 0 ? 'up' : 'down') + '">' + (v > 0 ? '+' : '−') + Math.abs(v) + unit + '</span>';
}
function detailGraphHtml(name, n) {
  const s = seriesAll(name).slice(-n);
  if (s.length < 2) return '<div class="hm-sub">2回以上の記録でグラフが出ます。</div>';
  const sel = detailState && detailState.g != null && detailState.g < s.length ? detailState.g : s.length - 1;
  return line(s.map(x => x.v), 320, 132, s.map(x => x.d), s.map(x => x.rm), null, null, { a: 'dt', sel: sel }, goalsData[name] || null); /* グラフ高さ 138→132（詳細ページの余白詰め） */
}
/* 詳細グラフ下の固定欄：選択中の日（初期は最新日）の詳細 */
function detailInfoHtml(name, n) {
  const s = seriesAll(name).slice(-n);
  if (s.length < 2) return '';
  const sel = detailState && detailState.g != null && detailState.g < s.length ? detailState.g : s.length - 1;
  const x = s[sel], sets = detailStats(name).map[x.d] || [];
  const b = sets.length ? bestSet(sets) : null, vol = sets.reduce((a, t) => a + t.weight * t.reps, 0);
  const parts = ['スコア ' + x.v];
  if (x.rm) parts.push('推定1RM ' + x.rm + 'kg');
  if (b) parts.push('ベスト ' + fmtSet(b));
  parts.push('総負荷 ' + Math.round(vol).toLocaleString() + 'kg');
  return '<span class="gr-d">' + fmtD(x.d) + '</span><span>' + parts.join(' / ') + '</span>';
}
function detailCompareHtml(st) {
  const n = st.days.length;
  if (n < 2) return '<div class="hm-sub dt-pad">2回以上の記録で前回との比較が出ます。</div>';
  const a = st.map[st.days[n - 1]], b = st.map[st.days[n - 2]], ba = bestSet(a), bb = bestSet(b);
  const seg = (k, cur, d, u) => k + ':' + cur + u + ' ' + diffHtml(d, u);
  return '<div class="hm-sub dt-pad cmp-aux">' + fmtD(st.days[n - 2]) + ' → ' + fmtD(st.days[n - 1]) + '（ベストセット）</div>' +
    '<div class="dt-line">' + seg('重量', ba.weight, ba.weight - bb.weight, 'kg') + '　' +
    seg('回数', ba.reps, ba.reps - bb.reps, '回') + '　' +
    seg('推定1RM', est1RM(a), est1RM(a) - est1RM(b), 'kg') + '</div>';
}
/* 種目名の横：最終実施日と今日との日数差（当日＝今日／未実施＝未実施） */
function lastDoneHtml(st) {
  if (!st.days.length) return '<span class="hm-sub">未実施</span>';
  const d = st.days[st.days.length - 1], p = d.split('-').map(Number), n = new Date();
  const diff = Math.round((new Date(n.getFullYear(), n.getMonth(), n.getDate()) - new Date(p[0], p[1] - 1, p[2])) / 864e5);
  return '<span class="hm-sub">最終実施: ' + fmtD(d) + '（' + (diff <= 0 ? '今日' : diff + '日前') + '）</span>';
}
/* 過去記録（ホームの開いた行に表示。新しい日から visible 件。タップでセット内訳） */
function detailDaysHtml(st, visible) {
  return st.days.slice().reverse().slice(0, visible).map(d => {
    const sets = st.map[d], b = bestSet(sets), vol = sets.reduce((a, s) => a + s.weight * s.reps, 0);
    return '<div class="dt-day" data-d="' + d + '"><div class="dt-dh" data-dt="day"><span class="dt-dd">' + fmtD(d) + '</span><span class="dt-sum">' +
      '<span><i>ベスト</i>' + fmtSet(b) + '</span><span><i>1RM</i>' + est1RM(sets) + 'kg</span><span><i>総負荷</i>' + Math.round(vol).toLocaleString() + 'kg</span></span>' +
      '<span class="ex-toggle-icon"></span></div><div class="dt-sets hidden">' +
      sets.map((s, i) => '<div class="dt-set"><span class="dt-sn">' + (i + 1) + '.</span><span>' + fmtSet(s) + '</span></div>').join('') + '</div></div>';
  }).join('');
}
/* ===== 種目名の変更・統合（詳細ページの「名前変更」から）
   記録・目標・メニューの名前を一括で書き換える。既存の名前に変えると統合になる（元に戻せないので確認を強めにし、変更前の控えを残す） ===== */
function renameCandidates() {
  const cur = detailState.name.trim();
  const set = new Set();
  workouts.forEach(w => { const n = w.name.trim(); if (n && n !== cur) set.add(n); });
  return [...set].sort();
}
function renameEditorHtml() {
  const others = renameCandidates();
  return '<div class="dt-sec">種目名の変更</div><div class="ren-box">' +
    '<input id="renInput" class="ren-input" type="text" aria-label="新しい種目名" placeholder="新しい種目名">' +
    '<div class="ren-note">既存の種目名に変更すると、その種目と統合されます（統合は元に戻せません）。</div>' +
    (others.length ? '<div class="ren-chips">' + others.map((n, i) => '<button type="button" class="ren-chip" data-dt="rename-pick" data-i="' + i + '">' + escapeHtml(n) + '</button>').join('') + '</div>' : '') +
    '<div class="ren-btns"><button type="button" class="goal-btn" data-dt="rename-save">変更する</button><button type="button" class="goal-btn" data-dt="rename-cancel">キャンセル</button></div></div>';
}
function renameInMenu(oldName, newName) {
  ensureMenu();
  if (!tplData) return;
  /* 対象は使う分割の日（従来どおり）＋「その他」の全分割の保存キー。
     OTHER は記録側では1種類なので、名前変更が一部のメニューにだけ残らないよう全分割へ効かせる */
  TYPES.concat(SPLIT_IDS.filter(id => id !== 'PPL').map(id => 'OTHER_' + id)).forEach(t => {
    tplData[t].slots.forEach(s => {
      const mapped = { on: s.on.map(n => String(n).trim() === oldName ? newName : n), off: s.off.map(n => String(n).trim() === oldName ? newName : n) };
      const fixed = normMenu({ [t]: mapped })[t]; /* 重複の除去と on/off の競合解消は既存の正規化に任せる */
      s.on = fixed.on;
      s.off = fixed.off;
    });
  });
  syncMenuFromTpl();
}
/* 名前書き換えの実処理（記録・目標・メニュー・部位対応）。呼び出し側の transact の中で使う */
function applyRename(oldName, newName, goalKeys) {
  workouts.forEach(w => { if (w.name.trim() === oldName) w.name = newName; });
  (goalKeys || [oldName]).forEach(k => {
    if (Object.prototype.hasOwnProperty.call(goalsData, k)) {
      if (!Object.prototype.hasOwnProperty.call(goalsData, newName)) goalsData[newName] = goalsData[k];
      delete goalsData[k];
    }
    if (Object.prototype.hasOwnProperty.call(muscleData, k)) { /* 部位対応も目標と同じ規則で一緒に移る（統合時は新名側を優先） */
      if (!Object.prototype.hasOwnProperty.call(muscleData, newName)) muscleData[newName] = muscleData[k];
      delete muscleData[k];
    }
  });
  renameInMenu(oldName, newName);
}
async function renameExercise(rawName, newName) {
  const oldName = rawName.trim();
  const cnt = n => workouts.filter(w => w.name.trim() === n).length;
  const oldCount = cnt(oldName), targetCount = cnt(newName);
  const merging = targetCount > 0;
  const msg = merging
    ? '『' + escapeHtml(oldName) + '』の記録 ' + oldCount + '件を、既存の『' + escapeHtml(newName) + '』（' + targetCount + '件）と統合します。合計 ' + (oldCount + targetCount) + '件になります。<br>統合は元に戻せません。よろしいですか？'
    : '『' + escapeHtml(oldName) + '』の記録 ' + oldCount + '件の名前を『' + escapeHtml(newName) + '』に変更します。よろしいですか？';
  if (!(await ask(msg, merging ? '統合' : '変更'))) return;
  const goalKeys = [...new Set([rawName, oldName])];
  const ok = transact(['workouts', 'goals', 'menu', 'muscle'], () => {
    if (!writeJson('simple_pre_restore', { workouts: workouts, cardios: cardios, dayPplMap: dayPplMap, menu: menuData, goals: goalsData, muscle: muscleData })) return false;
    applyRename(oldName, newName, goalKeys);
  }, { failMsg: '名前の変更に失敗しました。元のデータに戻しました。' });
  if (ok) {
    renameWorkoutDraft(oldName, newName); /* 下書き側も新しい名前へ追随させる */
    detailState.name = newName;
    detailState.rename = false;
    detailState.muscleEdit = false;
    detailState.g = null;
    renderDetail();
    requestRender('all');
    alert('種目名を' + (merging ? '統合' : '変更') + 'しました');
  }
}
/* 目標の行（自己ベストの下に1行＋細いバーだけ。スクロール無しで見える今の詳細ページを崩さない） */
function fmtKg(v) { return String(Math.round(v * 10) / 10); }
function goalRowHtml(st) {
  const g = goalsData[detailState.name];
  const bestW = st.pw ? st.pw.v : 0;
  if (detailState.goalEdit) {
    return '<div class="dt-row"><div class="hm-lb">目標</div><div class="goal-edit">' +
      '<input id="goalInput" aria-label="目標重量（kg）" class="goal-input weight-input" type="text" readonly inputmode="none" placeholder="目標kg" value="' + (g ? fmtKg(g) : '') + '">' +
      '<button type="button" class="goal-btn" data-dt="goal-save">保存</button>' +
      '<button type="button" class="goal-btn" data-dt="goal-cancel">取消</button>' +
      (g ? '<button type="button" class="goal-btn danger" data-dt="goal-del">削除</button>' : '') +
      '</div></div>';
  }
  if (!g) {
    return '<div class="dt-row goal-row" data-dt="goal" role="button"><div class="hm-lb">目標</div><div><span class="goal-chip">未設定</span></div></div>';
  }
  const pct = Math.floor(bestW / g * 100);
  const sub = bestW >= g ? '<span class="dt-date goal-done">達成！</span>' : '<span class="dt-date goal-sub">あと' + fmtKg(g - bestW) + 'kg・' + pct + '%</span>';
  return '<div class="dt-row goal-row" data-dt="goal" role="button"><div class="hm-lb">目標</div><div><span class="dt-v">' + fmtKg(g) + 'kg</span>' + sub + '</div></div>' +
    '<div class="goal-bar"><i style="width:' + Math.min(100, pct) + '%"></i></div>';
}
/* 効く部位の行（目標行の下。設定済み／未設定・候補なしは1行でタップで編集へ。
   未設定で候補がある時だけ候補と［承認］［直す］を出す（v395。背が高くなるのは未設定の間だけ） */
function muscleRowHtml(nameArg) {
  if (nameArg === undefined && detailState && detailState.muscleEdit) return muscleEditorHtml();
  const nm = (nameArg === undefined ? detailState.name : nameArg).trim();
  const mp = muscleData[nm];
  if (!mp || !Object.keys(mp).length) {
    const sug = muscleSuggest(nm);
    if (sug) {
      return '<div class="mus-cand-row"><div class="hm-lb">効く部位</div>' +
        '<div class="mus-un-cand">候補：' + muscleCandText(sug) + '</div>' +
        '<div class="mus-un-btns"><button type="button" class="mus-approve-btn" data-dt="mus-approve" aria-label="' + escapeHtml(nm) + 'の効く部位候補を承認">承認</button>' +
        '<button type="button" class="mus-fix-btn" data-dt="muscle" aria-label="' + escapeHtml(nm) + 'の効く部位を直す">直す</button></div>' +
        '<div class="hm-guide">候補は種目名から出した目安です。合っていれば『承認』、違う時は『直す』から変えられます。承認するまで、この種目は部位別の集計に入りません。</div></div>'; /* 初回案内（v407）：詳細にフル説明 */
    }
    return '<div class="dt-row goal-row mus-line" data-dt="muscle" role="button"><div class="hm-lb">効く部位</div><div><span class="goal-chip">未設定</span></div></div>';
  }
  const ents = Object.keys(mp).map(id => [id, mp[id]]).sort((a, b) => b[1] - a[1]);
  let s = ents.slice(0, 2).map(e => muscleName(e[0]) + ' ' + e[1].toFixed(1)).join('・');
  if (ents.length > 2) s += ' ほか';
  return '<div class="dt-row goal-row mus-line" data-dt="muscle" role="button"><div class="hm-lb">効く部位</div><div><span class="mus-set-val">' + s + '</span></div></div>';
}
/* 効く部位の編集（16部位×なし/0.3/0.5/1.0。候補の 0.4 等はボタンを押すまで現在値として保持する＝承認ポイントA） */
function muscleEditorHtml() {
  const draft = detailState.musDraft || {};
  let h = '<div class="dt-sec">効く部位</div><div class="ren-box">';
  if (detailState.musSuggest) h += '<div class="ren-note">候補から作りました。違ったら直してください。</div>';
  MUSCLES.forEach(m => {
    const cur = draft[m.id];
    h += '<div class="mus-row"><span class="hm-lb">' + m.name + '</span><span class="mus-cur">' + (cur === undefined ? '' : cur.toFixed(1)) + '</span><span class="mus-btns">' +
      [0, 0.3, 0.5, 1].map(v => '<button type="button" class="gr-btn' + ((cur === undefined ? 0 : cur) === v ? ' on' : '') + '" data-dt="mus-set" data-m="' + m.id + '" data-v="' + v + '">' + (v === 0 ? 'なし' : (v === 1 ? '1.0' : String(v))) + '</button>').join('') + '</span></div>';
  });
  return h + '<div class="ren-btns"><button type="button" class="goal-btn" data-dt="mus-save">保存</button><button type="button" class="goal-btn" data-dt="mus-cancel">取消</button></div></div>';
}
function renderDetail() {
  if (!detailEl || !detailState) return;
  const st = detailStats(detailState.name);
  let h = '<div class="dt-head"><div class="dt-ttl"><span class="hm-en">' + escapeHtml(detailState.name) + '</span>' + lastDoneHtml(st) + '</div>' +
    '<button type="button" class="dt-ren" data-dt="rename">名前変更</button><button type="button" class="dt-x" data-dt="close" aria-label="閉じる">✕</button></div><div class="dt-body">';
  if (!st.days.length) {
    detailEl.innerHTML = h + (detailState.rename ? renameEditorHtml() : '') + muscleRowHtml() + '<div class="hm-sub dt-pad">この種目の記録がまだありません。</div></div>';
    return;
  }
  const best = x => x ? '<div class="dt-row pr-row"><div class="hm-lb">' + x.k + '</div><div><span class="dt-v">' + x.v + '</span><span class="dt-date">（' + fmtD(x.d) + '）</span></div></div>' : '';
  h += (detailState.rename ? renameEditorHtml() : '') + '<div class="dt-sec">基本サマリー</div>' +
    '<div class="dt-line">総実施回数: ' + st.days.length + '回<br>累計総負荷: ' + Math.round(st.vol).toLocaleString() + 'kg</div>' +
    '<div class="dt-sec">自己ベスト（PR）</div>' +
    best(st.pw && { k: '最大重量', v: st.pw.v + 'kg', d: st.pw.d }) +
    best(st.p1 && { k: '推定1RM', v: st.p1.v + 'kg', d: st.p1.d }) +
    best(st.ps && { k: '1日スコア', v: st.ps.v, d: st.ps.d }) +
    goalRowHtml(st) +
    muscleRowHtml() +
    '<div class="dt-sec dt-sec-row"><span>グラフ・推移</span><div class="dt-n">' +
    DETAIL_COUNTS.map(n => '<button type="button" class="gr-btn' + (n === detailState.n ? ' on' : '') + '" data-dt="n" data-n="' + n + '" aria-pressed="' + (n === detailState.n ? 'true' : 'false') + '">' + n + '件</button>').join('') +
    '</div></div><div class="dt-graph" id="dtGraph">' + detailGraphHtml(detailState.name, detailState.n) + '</div><div class="gr-info" id="dtInfo">' + detailInfoHtml(detailState.name, detailState.n) + '</div>' +
    '<div class="dt-sec cmp-sec">前回との比較</div>' + detailCompareHtml(st) +
    '</div>';
  detailEl.innerHTML = h;
}
/* グラフだけ描き直す（件数ボタン）。ページのスクロール位置や過去記録の開閉は触らない */
function paintDetailGraph() {
  if (!detailEl || !detailState) return;
  const g = detailEl.querySelector('#dtGraph');
  if (g) g.innerHTML = detailGraphHtml(detailState.name, detailState.n);
  const inf = detailEl.querySelector('#dtInfo');
  if (inf) inf.innerHTML = detailInfoHtml(detailState.name, detailState.n);
  detailEl.querySelectorAll('[data-dt="n"]').forEach(b => {
    const on = parseInt(b.dataset.n, 10) === detailState.n;
    b.classList.toggle('on', on);
    b.setAttribute('aria-pressed', on ? 'true' : 'false');
  });
}
function onDetailClick(e) {
  /* 余白（ページ本体・見出しのタイトル部分）をタップしたら閉じる。ボタンや日付行のタップはそのまま */
  if (e.target === detailEl || e.target.classList.contains('dt-body') || e.target.closest('.dt-ttl')) { leaveDetail(); return; }
  const b = e.target.closest('[data-dt]');
  if (!b || !detailState) return;
  const a = b.dataset.dt;
  if (a === 'close') leaveDetail();
  else if (a === 'n') {
    const n = parseInt(b.dataset.n, 10);
    if (DETAIL_COUNTS.includes(n) && n !== detailState.n) { detailState.n = n; detailState.g = null; paintDetailGraph(); }
  } else if (a === 'pt') {
    const i = parseInt(b.dataset.gi, 10);
    if (!isNaN(i)) { detailState.g = i; paintDetailGraph(); }
  } else if (a === 'rename') {
    detailState.rename = true;
    detailState.muscleEdit = false;
    detailState.musDraft = null;
    renderDetail();
    const rin = detailEl.querySelector('#renInput');
    if (rin) { rin.value = detailState.name; }
  } else if (a === 'rename-cancel') {
    detailState.rename = false;
    renderDetail();
  } else if (a === 'rename-pick') {
    const rin = detailEl.querySelector('#renInput');
    const picked = renameCandidates()[parseInt(b.dataset.i, 10)];
    if (rin && picked) rin.value = picked;
  } else if (a === 'rename-save') {
    const rin = detailEl.querySelector('#renInput');
    const newName = rin ? rin.value.trim().slice(0, LIMITS.name) : '';
    if (!newName) { alert('新しい種目名を入力してください。'); return; }
    if (newName === detailState.name.trim()) { detailState.rename = false; renderDetail(); return; }
    renameExercise(detailState.name, newName);
  } else if (a === 'goal') {
    detailState.goalEdit = true;
    detailState.muscleEdit = false;
    detailState.musDraft = null;
    renderDetail();
    const inp = detailEl.querySelector('#goalInput');
    if (inp) { inp.focus(); inp.select(); }
  } else if (a === 'goal-cancel') {
    detailState.goalEdit = false;
    renderDetail();
  } else if (a === 'goal-save') {
    const inp = detailEl.querySelector('#goalInput');
    const v = inp ? parseFloat(String(inp.value).replace(/[^0-9.]/g, '')) : NaN;
    if (!(v > 0) || v > LIMITS.weight) { alert('目標は 0 より大きく ' + LIMITS.weight + 'kg 以下で入力してください。'); return; }
    const nm = detailState.name;
    if (transact(['goals'], () => { goalsData[nm] = Math.round(v * 10) / 10; })) { detailState.goalEdit = false; renderDetail(); }
  } else if (a === 'goal-del') {
    const nm = detailState.name;
    if (transact(['goals'], () => { delete goalsData[nm]; })) { detailState.goalEdit = false; renderDetail(); }
  } else if (a === 'mus-approve') {
    approveMuscle(detailState.name); /* 保存後は設定済み表示へ描き直る（approveMuscle 側） */
  } else if (a === 'muscle') {
    detailState.goalEdit = false;
    detailState.rename = false;
    detailState.muscleEdit = true;
    const cur = muscleData[detailState.name.trim()];
    if (cur && Object.keys(cur).length) { detailState.musDraft = Object.assign({}, cur); detailState.musSuggest = false; }
    else { const sug = muscleSuggest(detailState.name); detailState.musDraft = sug || {}; detailState.musSuggest = !!sug; } /* 未設定なら候補を初期値にする（保存はまだしない） */
    renderDetail();
  } else if (a === 'mus-set') {
    const id = b.dataset.m, v = parseFloat(b.dataset.v);
    if (!MUSCLES.some(m => m.id === id) || isNaN(v)) return;
    if (!detailState.musDraft) detailState.musDraft = {};
    if (v > 0) detailState.musDraft[id] = v; else delete detailState.musDraft[id];
    const row = b.closest('.mus-row'); /* 描き直さず、その行のボタンの光と現在値だけ更新する（スクロール位置を保つ） */
    if (row) {
      row.querySelectorAll('[data-dt="mus-set"]').forEach(x => x.classList.toggle('on', parseFloat(x.dataset.v) === v));
      const curEl = row.querySelector('.mus-cur');
      if (curEl) curEl.textContent = v > 0 ? v.toFixed(1) : '';
    }
  } else if (a === 'mus-save') {
    const nm = detailState.name.trim(), draft = detailState.musDraft || {}, clean = {};
    Object.keys(draft).forEach(id => { if (draft[id] > 0) clean[id] = Math.round(draft[id] * 10) / 10; });
    if (transact(['muscle'], () => { if (Object.keys(clean).length) muscleData[nm] = clean; else delete muscleData[nm]; })) { detailState.muscleEdit = false; detailState.musDraft = null; renderDetail(); }
  } else if (a === 'mus-cancel') {
    detailState.muscleEdit = false;
    detailState.musDraft = null; /* 取消は下書きを破棄（保存しない） */
    renderDetail();
  } else if (a === 'day') {
    const body = b.nextElementSibling, ic = b.querySelector('.ex-toggle-icon');
    if (!body) return;
    const hidden = body.classList.toggle('hidden');
    if (ic) ic.classList.toggle('is-open', !hidden);
  }
}
function openDetail(name, openMuscleEdit) {
  if (name === undefined) return;
  openLayer('ex', () => !detailEl && !sheetEl && !editorOpen(), () => {
    detailState = { name: name, n: DETAIL_COUNTS[0], g: null, muscleEdit: false, musDraft: null, musSuggest: false }; /* グラフ件数は 5 件から。g は選択中の点（null＝最新） */
    if (openMuscleEdit) { /* 未分類の直す・設定から：効く部位の編集画面を候補プリフィルで直接開く（v395） */
      const cur = muscleData[name.trim()];
      detailState.muscleEdit = true;
      if (cur && Object.keys(cur).length) { detailState.musDraft = Object.assign({}, cur); detailState.musSuggest = false; }
      else { const sug = muscleSuggest(name); detailState.musDraft = sug || {}; detailState.musSuggest = !!sug; }
    }
    detailEl = document.createElement('div');
    detailEl.id = 'exDetail';
    detailEl.setAttribute('role', 'dialog');
    detailEl.setAttribute('aria-modal', 'true');
    detailEl.addEventListener('click', onDetailClick);
    document.body.appendChild(detailEl);
    return renderDetail;
  });
}
/* 閉じる：ホームで開いていた種目は閉じた状態に戻す（ホームを描き直す） */
function removeDetail() {
  if (!detailEl) return;
  closePad(); /* 目標入力のテンキーが開いたままページだけ消えないように */
  detailEl.remove();
  detailEl = null;
  detailState = null;
  homeOpen = null;
  requestRender({ view: 'home' });
  safe(paintAnCard); /* 分析の未分類から開いて部位対応を変えた場合に、分析カードの集計も最新にする（隠れている間は描き直しても見た目は変わらない） */
}
function leaveDetail() {
  if (!detailEl) return;
  removeDetail();
  leaveLayer();
}

/* ===== 下タブ ===== */
const TABS = { home: 'tabContentHome', workout: 'tabContentWorkout', cardio: 'tabContentCardio', settings: 'tabContentSettings' };
/* 画面の切り替え。extra … 同時に描き直すもの（起動時の { w, c } など） */
function showTab(name, extra) {
  if (alarmInterval) stopTimer();
  closePad(); /* 下タブが前面にあっても、移動先にテンキーを残さない */
  if (name !== 'cardio' && typeof window.resetCardioKindSel === 'function') window.resetCardioKindSel(); /* 有酸素を離れたら種目選択は初期（ウォーク）に戻す */
  if (name !== 'home') homeOpen = null;
  if (name !== 'home') override = null; /* 別ページへ行ったら部位の閲覧切替を今日に戻す */ /* ホームの種目の展開（グラフ）も閉じる。次にホームへ戻ったときは閉じた状態で描く */
  const paging = resetPaging(); /* 履歴の表示件数は基準に戻す（トレーニング＝5件、有酸素＝5件） */
  Object.keys(TABS).forEach(k => {
    const el = document.getElementById(TABS[k]);
    if (el) el.classList.toggle('hidden', k !== name);
  });
  document.querySelectorAll('#bottomNav button').forEach(b => b.classList.toggle('on', b.dataset.t === name));
  const shownEl = document.getElementById(TABS[name]);
  if (shownEl) { shownEl.classList.remove('view-in'); void shownEl.offsetWidth; shownEl.classList.add('view-in'); }
  if (name === 'settings') { anPeriod = 'week'; anSel = null; anWeekSel = null; anMode = 'days'; anMonths = 3; } /* 「分析」を開いたときは、分析カードは週間分析から＋推移グラフの状態（選択・モード・期間）も初期状態に戻す。ページ内のタブ切替では保持される */
  /* 件数を戻した履歴と、見えるようになった画面（ホーム／月間・設定）を、最新の内容で1回だけ描く */
  const e = extra || {};
  requestRender({ w: !!e.w || paging.w, c: !!e.c || paging.c, view: name });
  fitTimer(); /* トレーニング画面が見えるようになったとき、タイマーの文字サイズを合わせる */
  safe(paintRing); /* 目盛りリングも最新の状態に */
  window.scrollTo(0, 0);
}
window.switchTab = function (name) { showTab(name); };

/* ===== スナップショット世代管理（端末内のみ・クラウドなし）
   毎日「その日最初に触れた時点」のデータを1世代として自動保存し、最大7世代を保つ。
   その日に作った世代は上書きしない＝当日の事故（誤削除・誤復元）の前の状態が残る。
   復元は JSON 復元の仕組み（検証・件数確認・復元前の控え保存）をそのまま使う ===== */
const SNAP_KEY = 'simple_snapshots', SNAP_MAX = 7;
function snapData() { return buildBackupData(); } /* 組み立ては app-core.js の buildBackupData に一本化 */
function loadSnaps() {
  const s = loadJson(SNAP_KEY, []);
  return Array.isArray(s) ? s.filter(x => x && typeof x.date === 'string' && x.data && typeof x.data === 'object') : [];
}
function ensureDailySnapshot() {
  try { if (localStorage.getItem('iron_test_guard') && sessionStorage.getItem('iron_diag_running') !== '1') return; } catch (e) {} /* 診断中断の退避コピーが残っている間は、ダミー状態の世代を作らない（診断実行中は除く） */
  if (schemaFuture) return; /* 未来版では、未知項目が落ちた状態を世代に残さない */
  try {
    if (!workouts.length && !cardios.length) return; /* 空データの日は世代を作らない */
    const today = dstr(new Date());
    let snaps = loadSnaps();
    if (snaps.some(s => s.date === today)) return; /* 今日の分は作成済み（上書きしない） */
    const data = snapData(), ser = JSON.stringify(data);
    const last = snaps[snaps.length - 1];
    if (last && JSON.stringify(last.data) === ser) return; /* 前の世代から変化なし */
    snaps.push({ date: today, ts: new Date().toISOString(), data: data });
    snaps.sort((a, b) => a.date < b.date ? -1 : a.date > b.date ? 1 : 0);
    while (snaps.length > SNAP_MAX) snaps.shift();
    if (!writeJson(SNAP_KEY, snaps)) writeJson(SNAP_KEY, snaps.slice(-1)); /* 容量不足なら最新1世代だけでも残す */
    paintSnapshots();
  } catch (e) {}
}
window.ensureDailySnapshot = ensureDailySnapshot; /* index.html（app-core.js）の保存処理が「保存前にスナップショット」を呼ぶための公開 */
/* スナップショットからの復元：JSON を取り込み欄に渡して、既存の復元処理（検証→確認→控え保存つき）に任せる */
async function restoreSnapshot(date) {
  const s = loadSnaps().find(x => x.date === date);
  if (!s) return;
  const el = document.getElementById('importText');
  if (!el) return;
  const keep = el.value;
  el.value = JSON.stringify(s.data);
  await importFromJsonText();
  el.value = keep;
  paintSnapshots();
}
window.restoreSnapshot = restoreSnapshot; /* 設定のスナップショット欄の「復元」ボタン（onclick）から呼ぶため */
let saveState = { saved: false, capWarn: false }, persistState = null;
function paintSaveLine() { /* 下バー右端に保存済み・データ永続化を2行で（v319）。永続化できていない時だけ赤警告 */
  const el = document.getElementById('navSave');
  if (!el) return;
  if (persistState === false) {
    el.innerHTML = '<span class="ns-warn">⚠ データ永続化</span><span class="ns-warn">されていません</span>';
  } else if (saveState.capWarn) {
    el.innerHTML = '<span class="ns-warn">⚠ 保存上限8割</span><span>データ永続化</span>';
  } else {
    el.innerHTML = '<span class="ns-ok">' + (saveState.saved ? '✓ 保存済み' : '保存なし') + '</span><span>データ永続化</span>';
  }
}
function paintSaveMark() {
  const snaps = loadSnaps();
  let capWarn = false;
  try { const lim = Math.floor(730 * 0.8); if (Object.keys(mealStore.days).length >= lim || Object.keys(suppStore.days).length >= lim) capWarn = true; } catch (e) {}
  saveState = { saved: snaps.length > 0, capWarn: capWarn };
  paintSaveLine();
}
function paintPersist() {
  const info = document.getElementById('snapPersistInfo');
  const apply = p => {
    persistState = p;
    if (info) { info.textContent = p ? 'データ保持：永続化されています' : 'データ保持：永続化されていません（ブラウザの判断で消える場合があります）';
      info.classList.toggle('persist-warn', !p); }
    paintSaveLine();
  };
  if (navigator.storage && navigator.storage.persisted) navigator.storage.persisted().then(apply).catch(() => {});
}
function paintSnapshots() {
  paintSaveMark();
  paintPersist();
  const list = document.getElementById('snapList');
  if (!list) return;
  const snaps = loadSnaps();
  if (!snaps.length) {
    list.innerHTML = '<div class="text-xs text-gray-500">まだスナップショットがありません。記録がある日に自動で作られます。</div>';
    return;
  }
  list.innerHTML = snaps.slice().reverse().map(s =>
    '<div class="snap-row"><span>' + s.date.replace(/-/g, '/') + '（トレ' + (Array.isArray(s.data.workouts) ? s.data.workouts.length : 0) + '件・有酸素' + (Array.isArray(s.data.cardios) ? s.data.cardios.length : 0) + '件）</span>' +
    '<button type="button" class="snap-btn" onclick="restoreSnapshot(\'' + s.date + '\')">復元</button></div>').join('');
}
/* ブラウザにデータの永続化を頼む（許可されるかはブラウザの判断） */
function requestPersist() {
  try {
    if (!navigator.storage || !navigator.storage.persist) return;
    navigator.storage.persisted().then(p => { if (!p) return navigator.storage.persist(); }).catch(() => {});
  } catch (e) {}
}


/* ===== 身体データ（トップの下バーから開く専用ページ）
   simple_body … 設定 { heightCm, age, sex, goal, pace, life, targetKg, kcalManual, adjKcal, adjDate, tdeeFrom }
   simple_weight … 体重ログ [{ d, kg }]（1日1件・日付順）
   計算は目安：基礎代謝（ミフリン式）×活動量（日常の動き＋直近4週の運動量）→ 維持カロリー → 目標タイプで調整 → PFC配分 ===== */
/* 目標ペース（v392）：方向は目標、幅はペースが決める。標準は従来値（減量-400／増量+250／リコンプ±0）で、未設定・不正値は標準扱い＝今まで通り */
const BODY_PACES = { slow: { label: 'ゆっくり' }, std: { label: '標準' }, fast: { label: '速め' } };
const BODY_GOALS = { cut: { label: '減量', adj: { slow: -250, std: -400, fast: -550 } }, bulk: { label: '増量', adj: { slow: 150, std: 250, fast: 350 } }, recomp: { label: 'リコンプ', adj: { slow: 0, std: 0, fast: 0 } } };
function paceOf(b) { return (b && BODY_PACES[b.pace]) ? b.pace : 'std'; }
function goalAdj(goal, pace) { return BODY_GOALS[BODY_GOALS[goal] ? goal : 'recomp'].adj[BODY_PACES[pace] ? pace : 'std']; }
const BODY_LIFE = { low: { label: '座り中心', f: 1.2 }, mid: { label: '普通', f: 1.375 }, high: { label: 'よく動く', f: 1.55 } };
function weightOn(ds) { const e = weightData.find(x => x.d === ds); return e ? e.kg : null; }
function latestWeight() { return weightData.length ? weightData[weightData.length - 1] : null; }
function weightAvg(fromDs, toDs) {
  const xs = weightData.filter(x => x.d >= fromDs && x.d <= toDs);
  return xs.length ? xs.reduce((a, x) => a + x.kg, 0) / xs.length : null;
}
function weeklyAvgWeight() { return weightAvg(dstr(new Date(Date.now() - 6 * 86400000)), dstr(new Date())); }
function bmrOf(b, kg) { const base = 10 * kg + 6.25 * b.heightCm - 5 * b.age; return b.sex === 'f' ? base - 161 : base + 5; }
/* 活動量：日常の動き（設定）＋運動分（直近4週のトレ日数・有酸素から自動。上限つき） */
function activityFactor() {
  let f = (BODY_LIFE[bodyData.life] || BODY_LIFE.mid).f;
  const since = dstr(new Date(Date.now() - 27 * 86400000));
  const days = new Set(workouts.filter(w => w.dateStr >= since).map(w => w.dateStr)).size;
  const cmin = cardios.filter(c => c.dateStr >= since).reduce((a, c) => a + c.minutes, 0);
  const bonus = Math.min(0.17, (days / 4) * 0.03 + (cmin / 4 / 60) * 0.01);
  return { f: f + bonus, trainWk: days / 4, cardioWk: Math.round(cmin / 4) };
}
/* 推奨カロリー・PFCの計算。材料（身長・年齢・性別・体重）が足りなければ null */
function bodyCalc() {
  const b = bodyData, lw = latestWeight();
  if (!lw || !(b.heightCm > 0) || !(b.age > 0) || (b.sex !== 'm' && b.sex !== 'f')) return null;
  const kg = lw.kg;
  const act = activityFactor();
  const maint = Math.round(bmrOf(b, kg) * act.f / 10) * 10;
  const goal = BODY_GOALS[b.goal] ? b.goal : 'recomp';
  const pace = paceOf(b);
  const kcal = b.kcalManual > 0 ? b.kcalManual : maint + goalAdj(goal, pace) + (b.adjKcal || 0);
  const pG = Math.round(kg * 2), fG = Math.round(kcal * 0.25 / 9);
  const cG = Math.max(0, Math.round((kcal - pG * 4 - fG * 9) / 4));
  return { kg: kg, date: lw.d, avg: weeklyAvgWeight(), bmi: Math.round(kg / Math.pow(b.heightCm / 100, 2) * 10) / 10,
    bmr: Math.round(bmrOf(b, kg)), factor: act.f, maint: maint, goal: goal, pace: pace, kcal: kcal, manual: b.kcalManual > 0, adj: b.adjKcal || 0,
    pG: pG, fG: fG, cG: cG, trainWk: act.trainWk, cardioWk: act.cardioWk, targetKg: b.targetKg || 0 };
}

/* ===== 実TDEE逆算（v304、v367で全件方式へ、v384で途切れ表示と区切り直し）：
   昨日までの最大42日の記録から、実際の消費カロリーを逆算して表示だけする。
   目標kcal・自動補正には連動しない。新しい入力は増やさない（区切り直しの起点日だけ身体設定に保存）。
   計算期間は体重記録の最初〜最後の日で区切り、食事平均も同じ期間にそろえる。
   体重は期間内の全件から、変な1日に引っ張られない傾き（Huber回帰）で週あたりの変化を出す。
   記録のない日は平均に入れず、その日数と7日以上の途切れ区間を根拠に出す。
   区切り直し（tdeeFrom）がある時は、その日より前の記録を計算に入れない。記録自体は消さない。
   今日は食事が途中のため含めない ===== */
function realTdeeCalc(endDs, mealDays, weights, fromDs) {
  const endLimit = endDs || shiftDate(dstr(new Date()), -1);
  const winStart0 = shiftDate(endLimit, -41); /* 昨日までの最大42日（6週間で曜日を均等化。v426で28日から延長） */
  /* 起点日は通常呼び出し（引数なし）だけ身体設定から読む。診断が明示データを渡した時は読まない */
  let from = (fromDs !== undefined) ? fromDs
    : (endDs === undefined && mealDays === undefined && weights === undefined &&
       typeof bodyData !== 'undefined' && bodyData) ? bodyData.tdeeFrom : null;
  if (!from || !/^\d{4}-\d{2}-\d{2}$/.test(from)) from = null;
  const winStart = (from && from > winStart0) ? from : winStart0;
  const days = mealDays || ((typeof mealStore !== 'undefined' && mealStore && mealStore.days) || {});
  const ws = (weights || weightData || []).filter(x => x && x.d >= winStart && x.d <= endLimit && x.kg > 0)
    .slice().sort((a, b) => a.d < b.d ? -1 : 1);
  const dayNo = ds => { const p = ds.split('-').map(Number); return Date.UTC(p[0], p[1] - 1, p[2]) / 86400000; };
  const start = ws.length ? ws[0].d : winStart;
  const end = ws.length ? ws[ws.length - 1].d : endLimit;
  const span = ws.length ? dayNo(end) - dayNo(start) : 0;
  const periodDays = ws.length ? span + 1
    : (winStart <= endLimit ? dayNo(endLimit) - dayNo(winStart) + 1 : 0);
  let mealN = 0, mealSum = 0, lowN = 0, noMealN = 0;
  const dayKcals = [], dayMeals = [];
  for (let i = 0; i < periodDays; i++) {
    const ds = shiftDate(start, i), ents = days[ds];
    if (!ents || !ents.length) { noMealN++; dayMeals.push({ d: ds, kcal: null, excluded: false }); continue; } /* 記録のない日は平均に入れない（日数は根拠に出す） */
    let kcal = 0;
    ents.forEach(e => (e.items || []).forEach(it => { kcal += Math.round(it.kcal || 0); }));
    dayKcals.push(kcal);
    dayMeals.push({ d: ds, kcal: kcal, excluded: false });
  }
  /* 部分記録の疑い（v426）：800kcal未満に加え、その人の食事中央値の半分未満も平均から外す。
     中央値は記録のある日全部から1回だけ出す（繰り返し除外しない）。高い日はそのまま入れる */
  const sortedK = dayKcals.slice().sort((a, b) => a - b);
  const medK = sortedK.length ? (sortedK.length % 2 ? sortedK[sortedK.length >> 1]
    : (sortedK[sortedK.length / 2 - 1] + sortedK[sortedK.length / 2]) / 2) : 0;
  const lowTh = Math.max(800, medK / 2);
  dayMeals.forEach(dm => {
    if (dm.kcal === null) return;
    if (dm.kcal < lowTh) { lowN++; dm.excluded = true; } /* 部分記録の疑い：平均から外し、日数だけ内訳に出す */
    else { mealN++; mealSum += dm.kcal; }
  });
  /* 途切れ区間（v384）：窓の中で食事記録のない連続日。7日以上の最長区間だけを出す。
     区切り直しの候補日はその区間の翌日（再開した日）。候補が無い時は今日から */
  let gap = null, runStart = null, runLen = 0;
  /* 記録が始まる前の空白は途切れに数えない（v426：42日窓で記録開始前が途切れ扱いになるのを防ぐ） */
  let gapFrom = winStart;
  while (gapFrom <= endLimit && !(days[gapFrom] && days[gapFrom].length)) gapFrom = shiftDate(gapFrom, 1);
  for (let d = gapFrom; d <= endLimit; d = shiftDate(d, 1)) {
    const ents = days[d];
    if (!ents || !ents.length) {
      if (!runStart) { runStart = d; runLen = 0; }
      runLen++;
      if (!gap || runLen > gap.len) gap = { start: runStart, end: d, len: runLen };
    } else { runStart = null; runLen = 0; }
  }
  if (gap && gap.len < 7) gap = null;
  const gapInPeriod = (gap && gap.end >= start && gap.start <= end) ? gap : null;
  let resetCand = shiftDate(endLimit, 1); /* 今日 */
  if (gap) {
    const cand = shiftDate(gap.end, 1);
    if (cand > winStart && (!from || cand > from)) resetCand = cand;
  }
  const stale = ws.length ? dayNo(endLimit) - dayNo(end) : null; /* 最新の体重記録が昨日から何日前か */
  /* 全件の傾き（Huber回帰）：外れ値の日の重みを下げて、暴飲暴食翌日などの1日に引っ張られないようにする */
  let slope = null, weightErrKcal = null, slopeInter = null;
  if (ws.length >= 3 && span > 0) {
    const xs = ws.map(x => dayNo(x.d) - dayNo(start)), ys = ws.map(x => x.kg);
    const med = a => { const s = a.slice().sort((p, q) => p - q), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
    let w = xs.map(() => 1), inter = ys[0], sigma = 0, sxx = 0;
    slopeInter = inter;
    slope = 0;
    for (let it = 0; it < 10; it++) {
      const sw = w.reduce((a, v) => a + v, 0);
      const mx = xs.reduce((a, x, i) => a + w[i] * x, 0) / sw;
      const my = ys.reduce((a, y, i) => a + w[i] * y, 0) / sw;
      sxx = xs.reduce((a, x, i) => a + w[i] * (x - mx) * (x - mx), 0);
      if (!(sxx > 0)) { slope = null; break; }
      slope = xs.reduce((a, x, i) => a + w[i] * (x - mx) * (ys[i] - my), 0) / sxx;
      inter = my - slope * mx; slopeInter = inter;
      const resid = ys.map((y, i) => y - (inter + slope * xs[i]));
      const rMed = med(resid);
      sigma = 1.4826 * med(resid.map(r => Math.abs(r - rMed)));
      const c = 1.345 * Math.max(sigma, 0.05);
      w = resid.map(r => Math.abs(r) <= c ? 1 : c / Math.abs(r));
    }
    if (slope !== null && sxx > 0) {
      /* 体重ブレ分の誤差：ブレ幅（下限0.1kg）から傾きの標準誤差をkcal換算する（全体誤差は下で合算） */
      weightErrKcal = 7700 * Math.max(sigma, 0.1) / Math.sqrt(sxx);
    }
  }
  const base = { ok: false, start: start, end: end, mealN: mealN, lowN: lowN, noMealN: noMealN,
    weightN: ws.length, periodDays: periodDays, missing: [],
    gap: gapInPeriod, stale: stale, from: from, resetCand: resetCand,
    points: ws.map(x => ({ d: x.d, kg: x.kg })), dayMeals: dayMeals,
    slope: slope, slopeInter: slopeInter };
  if (mealN < 10) base.missing.push('食事記録あと' + (10 - mealN) + '日分');
  if (ws.length < 10) base.missing.push('体重記録あと' + (10 - ws.length) + '件');
  else if (periodDays < 14) base.missing.push('記録期間あと' + (14 - periodDays) + '日');
  if (base.missing.length || slope === null) return base;
  const intake = mealSum / mealN;
  const tdee = Math.round((intake - slope * 7700) / 10) * 10;
  if (!(tdee >= 800 && tdee <= 6000)) { base.outOfRange = true; return base; }
  /* 全体誤差（v368）：体重ブレ×1.5（水分が数日定着する分）・食事記録のずれ（平均摂取の4%）・
     1kg=7700kcal仮定のずれ（体重変化分の10%）を二乗和で合算する。体重ブレだけだと小さく出過ぎるため */
  const errKcal = Math.round(Math.sqrt(
    Math.pow(1.5 * (weightErrKcal || 0), 2) +
    Math.pow(0.04 * intake, 2) +
    Math.pow(0.10 * Math.abs(slope * 7700), 2)) / 10) * 10;
  const mealCover = mealN / periodDays;
  /* 最新の体重が7日以上古い時は、古い数字で提案しないよう信頼度を低に落とす（v384） */
  const conf = (stale !== null && stale >= 7) ? '低'
    : (mealCover >= 0.8 && ws.length >= 20 && periodDays >= 21 && errKcal <= 150 && stale <= 3) ? '高'
    : (mealCover >= 0.6 && ws.length >= 14 && periodDays >= 14 && errKcal <= 250) ? '中' : '低';
  return Object.assign(base, { ok: true, tdee: tdee, conf: conf,
    intake: Math.round(intake), slopeWeek: slope * 7, errKcal: errKcal });
}

/* ===== 目標提案・ペース予測・停滞の説明（v369、ロードマップ3）：
   提案kcal＝実TDEE＋目標調整（身体データの設定の減量/増量/リコンプ）。
   自動では目標を書き換えず、ボタンで手入力kcalとして保存した時だけ反映する ===== */
function tdeeProposal(rt, bc) {
  if (!rt || !rt.ok || rt.conf === '低' || !bc) return null; /* 信頼度が中以上の時だけ提案する */
  if (rt.periodDays < 21) return null; /* 提案は記録期間21日から（v426。表示は14日から） */
  const goal = BODY_GOALS[bc.goal] ? bc.goal : 'recomp';
  const paceKey = paceOf(bc);
  const adj = goalAdj(goal, paceKey);
  let proposal = rt.tdee + adj, floored = false;
  if (goal === 'cut' && proposal < bc.bmr) { proposal = Math.ceil(bc.bmr / 10) * 10; floored = true; /* 切り上げて基礎代謝を下回らない */ } /* 基礎代謝を下回らない */
  const diff = proposal - bc.kcal;
  const same = Math.abs(diff) < 50;
  const applyKcal = Math.round((bc.kcal + Math.max(-300, Math.min(300, diff))) / 10) * 10; /* 一度に±300まで */
  const pace = adj * 7 / 7700, paceHalf = (rt.errKcal || 0) * 7 / 7700;
  let weeks = null;
  const diffKg = (bc.targetKg > 0) ? bc.targetKg - bc.kg : 0;
  if (pace !== 0 && Math.abs(diffKg) >= 0.1 && (diffKg > 0) === (pace > 0)) {
    const magHi = Math.abs(pace) + paceHalf, magLo = Math.abs(pace) - paceHalf;
    weeks = { lo: Math.max(1, Math.round(Math.abs(diffKg) / magHi)),
              hi: magLo > 0 ? Math.max(1, Math.round(Math.abs(diffKg) / magLo)) : null };
  }
  /* 今の実績ペースのままなら、の到達目安（提案のペースとは別。リコンプでも出せる） */
  let nowWeeks = null;
  if (Math.abs(rt.slopeWeek) >= 0.05 && Math.abs(diffKg) >= 0.1 && (diffKg > 0) === (rt.slopeWeek > 0)) {
    const mag = Math.abs(rt.slopeWeek);
    nowWeeks = { lo: Math.max(1, Math.round(Math.abs(diffKg) / (mag + paceHalf))),
                 hi: mag - paceHalf > 0 ? Math.max(1, Math.round(Math.abs(diffKg) / (mag - paceHalf))) : null };
  }
  const plateau = goal !== 'recomp' && rt.periodDays >= 14 && Math.abs(rt.slopeWeek) < 0.1;
  return { goal: goal, pace: paceKey, adj: adj, proposal: proposal, floored: floored, diff: diff, same: same,
    applyKcal: applyKcal, capped: Math.abs(diff) > 300,
    paceLo: pace - paceHalf, paceHi: pace + paceHalf, weeks: weeks, nowWeeks: nowWeeks, plateau: plateau };
}
window.applyTdeeProposal = function () {
  const p = tdeeProposal(realTdeeCalc(), bodyCalc());
  if (!p || p.same) return;
  const today = dstr(new Date());
  /* 手入力kcalとして保存。自動補正の累積は0に戻して二重補正を防ぎ、基準日を今日にする */
  const ok = transact(['body'], () => {
    bodyData = Object.assign({}, bodyData, { kcalManual: p.applyKcal, adjKcal: 0, adjDate: today });
  });
  if (!ok) return;
  const m = document.getElementById('modal'); if (m) m.remove();
  renderTop();
  alert('目標を' + nf(p.applyKcal) + 'kcalにしました');
};
/* 実TDEEの根拠（v315、v316で見出しの右へ、v384で出せない時も開けて区切り直しを置く）：
   トップには出さず、見出しの右の「根拠 ›」からいつものダイアログで出す */
function closeRealTdeeBasis() {
  const m = document.getElementById('modal');
  if (m) { m.remove(); restoreModalFocus(); }
}
window.resetRealTdee = async function () {
  const cand = realTdeeCalc().resetCand;
  closeRealTdeeBasis();
  const after = realTdeeCalc(null, null, null, cand);
  const msg = fmtD(cand) + 'から計算し直します。<br>' +
    'それ前の記録は実TDEEに入れません（記録自体は消えません）。<br>' +
    (after.ok ? '記録はそろっているので、すぐに新しい数字が出ます。'
      : after.outOfRange ? '記録の確認が必要な状態です。'
      : '実TDEEが出るまで、' + after.missing.join('・') + 'が必要です。');
  if (!(await askConfirm(msg, '区切り直す'))) { showRealTdeeBasis(); return; }
  const ok = transact(['body'], () => {
    bodyData = Object.assign({}, bodyData, { tdeeFrom: cand });
  });
  if (!ok) return;
  renderTop();
  showRealTdeeBasis(); /* 区切り直し後の状態（起点日・足りない分）をそのまま見せる */
};
window.undoRealTdeeReset = async function () {
  closeRealTdeeBasis();
  const msg = '区切り直しを取り消します。<br>' +
    'それ前の記録も実TDEEの計算に戻ります。数字が大きく変わることがあります。';
  if (!(await askConfirm(msg, '取り消す'))) { showRealTdeeBasis(); return; }
  const ok = transact(['body'], () => {
    const nb = Object.assign({}, bodyData);
    delete nb.tdeeFrom;
    bodyData = nb;
  });
  if (!ok) return;
  renderTop();
  showRealTdeeBasis();
};
window.showRealTdeeBasis = function () {
  if (document.getElementById('modal')) return;
  const r = realTdeeCalc();
  const bc = bodyCalc();
  const lines = ['目標は今日食べる量の目安、実TDEEは維持カロリーの実測目安です。普段は目標までの残りを見てください。'];
  let p = null;
  if (r.ok) {
    const wk = Math.round(r.slopeWeek * 10) / 10;
    lines.push(fmtD(r.start) + '〜' + fmtD(r.end) + '（' + r.periodDays + '日）、食事' + r.mealN + '日平均 ' + nf(r.intake) + 'kcal');
    lines.push('体重' + r.weightN + '件全部から、週' + (wk > 0 ? '+' : '') + fmtKg(wk) + 'kgペース');
    lines.push(nf(r.tdee - r.errKcal) + '〜' + nf(r.tdee + r.errKcal) + 'kcalくらいの幅で見てください');
    if (bc && !bc.manual) lines.push('仮定の維持' + nf(bc.maint) + 'kcalとの差は' +
      (r.tdee - bc.maint >= 0 ? '+' : '−') + nf(Math.abs(r.tdee - bc.maint)) + 'kcal');
    p = tdeeProposal(r, bc);
    const fmtPace = v => (v > 0 ? '+' : v < 0 ? '−' : '±') + fmtKg(Math.abs(Math.round(v * 10) / 10));
    if (p) {
      const adjTxt = p.adj === 0 ? '実TDEEそのまま'
        : '実TDEE' + (p.adj > 0 ? '＋' : '−') + BODY_GOALS[p.goal].label + '・' + BODY_PACES[p.pace].label + nf(Math.abs(p.adj)) + 'kcal';
      lines.push('提案は' + nf(p.proposal) + 'kcalです（' + adjTxt + '）');
      if (p.floored) lines.push('基礎代謝を下回らないよう、ここで止めています');
      if (p.same) lines.push('今の目標' + nf(bc.kcal) + 'kcalとほぼ同じです。今の目標のままでOKです');
      else {
        lines.push('今の目標' + nf(bc.kcal) + 'kcalから' + (p.diff > 0 ? '+' : '−') + nf(Math.abs(p.diff)) + 'kcalです');
        if (p.capped) lines.push('一度に変えず、まず' + nf(p.applyKcal) + 'kcalまで寄せるのがおすすめです');
      }
      lines.push('提案通りに食べると週' + fmtPace(p.paceLo) + '〜' + fmtPace(p.paceHi) + 'kgペースの見込みです');
      if (p.weeks) lines.push('目標' + fmtKg(bc.targetKg) + 'kgまで約' + p.weeks.lo +
        (p.weeks.hi && p.weeks.hi !== p.weeks.lo ? '〜' + p.weeks.hi : '') + '週間の見込みです');
      if (p.nowWeeks) lines.push('今のペース（週' + fmtPace(r.slopeWeek) + 'kg）のままなら、目標' +
        fmtKg(bc.targetKg) + 'kgまで約' + p.nowWeeks.lo +
        (p.nowWeeks.hi && p.nowWeeks.hi !== p.nowWeeks.lo ? '〜' + p.nowWeeks.hi : '') + '週間の見込みです');
      if (p.plateau) lines.push('体重が横ばいぎみです。水分で数日〜1週間ほど横ばいに見えることがあります。' +
        '食事の付け忘れや活動量の変化でも止まって見えます。体重が減ると消費も少しずつ下がります');
    } else if (r.conf === '低') {
      lines.push('目標の提案は、信頼度が中以上になってから出します');
    } else if (r.periodDays < 21) {
      lines.push('目標の提案は、記録期間が21日になってから出します');
    }
  } else {
    lines.push(r.outOfRange
      ? '記録の確認が必要です（数字が通常の範囲を外れています）'
      : 'まだ出せません。' + r.missing.join('・') + 'が必要です');
    if (r.mealN || r.weightN) lines.push(fmtD(r.start) + '〜' + fmtD(r.end) + '、食事' + r.mealN + '日・体重' + r.weightN + '件');
  }
  /* 途切れの扱いを見せる（v384）。記録が何も無い時は途切れ扱いにしない */
  const hasRecord = !!(r.mealN || r.weightN || r.lowN);
  if (hasRecord && r.noMealN) lines.push('記録のない' + r.noMealN + '日は平均に入れていません');
  if (r.lowN) lines.push('部分記録の疑いで' + r.lowN + '日除きました');
  if (hasRecord && r.gap) lines.push(fmtD(r.gap.start) + '〜' + fmtD(r.gap.end) + 'の' + r.gap.len + '日間、記録が途切れています');
  if (r.stale !== null && r.stale >= 7) lines.push('最新の体重記録は' + fmtD(r.end) + 'です。古いため信頼度は低（参考値）にしています');
  if (r.from) lines.push(fmtD(r.from) + 'から区切り直し済みです（それ前の記録は入れていません）');
  else if (hasRecord && r.gap) lines.push('途切れの前を入れずに区切り直すこともできます');
  if (r.ok) lines.push('水分でもぶれます。食事の付け忘れがあると低く出ます。活動量が変わると実TDEEはずれます。');
  /* 区切り直し・取り消しは説明文の下の文字ボタン（v384）。下の提案・閉じるの列とは分けて誤タップを防ぐ */
  let resetBtns = '';
  /* 区切り直し済みの時は取り消しだけ。新しい途切れが起点より後にある時だけ再度の区切り直しも出す */
  if ((hasRecord || r.from) && (!r.from || (r.gap && r.resetCand > r.from))) {
    resetBtns += '<button type="button" class="rt-reset" onclick="resetRealTdee()">' +
      fmtD(r.resetCand) + 'から区切り直す</button>';
  }
  if (r.from) {
    resetBtns += '<button type="button" class="rt-reset" onclick="undoRealTdeeReset()">区切り直しを取り消す</button>';
  }
  if (resetBtns) lines.push('仕事や活動量、食事のフェーズが大きく変わったら、区切り直しがおすすめです（それ前の記録は計算に入れなくなります）');
  const o = document.createElement('div');
  o.id = 'modal';
  o.setAttribute('role', 'dialog');
  o.setAttribute('aria-modal', 'true');
  o.setAttribute('aria-label', '実TDEEの根拠');
  o.innerHTML = '<div class="modal-box rt-basis-box"><div class="rt-basis-h">実TDEEの根拠</div>' +
    lines.map(l => '<div class="rt-basis-line">' + l + '</div>').join('') + resetBtns +
    '<div class="modal-actions">' +
    (p && !p.same ? '<button type="button" class="modal-danger rt-apply" onclick="applyTdeeProposal()">' +
      nf(p.applyKcal) + 'kcalを目標にする</button>' : '') +
    '<button type="button"' + (p && !p.same ? '' : ' class="modal-danger"') + '>閉じる</button></div></div>';
  o.addEventListener('click', e => {
    if (e.target.closest('.rt-reset')) return; /* 区切り直し・取り消しは各ボタンの処理に任せる */
    if (e.target === o || e.target.closest('button')) { o.remove(); restoreModalFocus(); }
  });
  document.body.appendChild(o);
  focusModal(o, '.modal-actions button:last-child', { preventScroll: true }); /* 安全側＝閉じる。開いた時は一番上から */
  const rbox = o.querySelector('.rt-basis-box'); if (rbox) rbox.scrollTop = 0;
};

/* ===== グラフ詳細ページ（v427、ロードマップ8位）：トップの体重・摂取kcal推移枠タップで開く全画面。
   グラフ中心で説明は最小限。操作（提案適用・区切り直し）は根拠ダイアログに残す。
   期間・傾き・除外日は実TDEE計算（realTdeeCalc）の結果をそのまま使う ===== */
let graphEl = null;
function openGraphPage() {
  openLayer('graph', () => !graphEl && !aiEl && !detailEl && !sheetEl && !editorOpen(), () => {
    graphEl = document.createElement('div');
    graphEl.id = 'graphPage';
    graphEl.setAttribute('role', 'dialog');
    graphEl.setAttribute('aria-modal', 'true');
    graphEl.setAttribute('aria-label', '体重・摂取kcal推移の詳細');
    graphEl.addEventListener('click', e => {
      if (e.target.closest('[data-graph="close"]') || e.target === graphEl) leaveGraphPage();
    });
    document.body.appendChild(graphEl);
    return () => { graphEl.innerHTML = graphPageHtml(); };
  });
}
window.openGraphPage = openGraphPage;
function removeGraphPage() {
  if (!graphEl) return;
  graphEl.remove();
  graphEl = null;
}
function leaveGraphPage() {
  if (!graphEl) return;
  removeGraphPage();
  leaveLayer();
}
function graphPageHtml() {
  const r = realTdeeCalc();
  const bc = bodyCalc();
  const f1 = x => Math.round(x * 10) / 10;
  const dayNo = ds => { const p = ds.split('-').map(Number); return Date.UTC(p[0], p[1] - 1, p[2]) / 86400000; };
  const hasMeal = r.dayMeals.some(dm => dm.kcal !== null);
  const sub = (r.points.length || hasMeal)
    ? '<span class="gd-sub">食事' + (r.mealN + r.lowN) + '日／体重' + r.weightN + '件' +
      (r.ok ? '・信頼度 ' + r.conf + (r.conf === '低' ? '（参考値）' : '') : '') + '</span>' : '';
  let h = '<div class="dt-head"><div class="dt-ttl gd-head"><span class="gd-ttl">体重・摂取kcal推移</span>' + sub + '</div>' +
    '<button type="button" class="dt-x" data-graph="close" aria-label="閉じる">✕</button></div><div class="dt-body gd-body">';
  if (!r.points.length && !hasMeal) {
    return h + '<div class="ai-card"><div class="ai-line"><span>体重・食事の記録がまだありません。記録が入ると、ここに傾きと内訳が出ます。</span></div></div></div>';
  }

  /* 1. 実TDEEの内訳バー：向きで足し算・引き算を切り替える */
  let secBreak = '';
  if (!r.ok) {
    secBreak += '<div class="ai-card"><div class="ai-line"><span>' +
      (r.outOfRange ? '記録の確認が必要です（数字が通常の範囲を外れています）。'
        : 'まだ出せません。' + r.missing.join('・') + 'が必要です。') + '</span></div></div>';
  } else {
    const body = r.tdee - r.intake; /* 正＝体から出た分、負＝体に付いた分 */
    const seg = (pct, cls, label) => '<div class="gd-seg ' + cls + '" style="width:' + f1(pct) + '%">' + label + '</div>';
    if (body >= 10) {
      secBreak += '<div class="gd-bar gd-bar-cal">' + seg(r.intake / r.tdee * 100, 'gd-seg-w', '食べた分 平均' + nf(r.intake)) +
        seg(body / r.tdee * 100, 'gd-seg-g', '体から ' + nf(body)) + '</div>' +
        '<div class="gd-total"><b>約' + nf(r.tdee) + 'kcal</b>（' + nf(r.tdee - r.errKcal) + '〜' + nf(r.tdee + r.errKcal) + 'くらいの幅）</div>';
    } else if (body <= -10) {
      secBreak += '<div class="gd-bar gd-bar-cal">' + seg(r.tdee / r.intake * 100, 'gd-seg-g', '実TDEE 約' + nf(r.tdee)) +
        seg(-body / r.intake * 100, 'gd-seg-w', '体へ ' + nf(-body)) + '</div>' +
        '<div class="gd-total"><b>約' + nf(r.tdee) + 'kcal</b>（' + nf(r.tdee - r.errKcal) + '〜' + nf(r.tdee + r.errKcal) + 'くらいの幅）</div>';
    } else {
      secBreak += '<div class="gd-bar gd-bar-cal">' + seg(100, 'gd-seg-g', '実TDEE 約' + nf(r.tdee)) + '</div>' +
        '<div class="gd-total"><b>約' + nf(r.tdee) + 'kcal</b>（' + nf(r.tdee - r.errKcal) + '〜' + nf(r.tdee + r.errKcal) + 'くらいの幅）</div>';
    }
  }

  /* 2. 信頼度の内訳：食事カバー率・体重件数・期間 */
  const cover = r.periodDays ? Math.round(r.mealN / r.periodDays * 100) : 0;
  const gauge = (label, pct, val) => '<div class="gd-gauge"><span class="gd-glb">' + label + '</span>' +
    '<span class="gd-gtrack"><i style="width:' + f1(Math.min(100, Math.max(0, pct))) + '%"></i></span>' +
    '<span class="gd-gval">' + val + '</span></div>';
  const secConf = '<div class="gd-h">信頼度の内訳</div>' +
    gauge('食事カバー', cover, cover + '%') +
    gauge('体重記録', r.weightN / 42 * 100, r.weightN + '件') +
    gauge('記録期間', r.periodDays / 42 * 100, r.periodDays + '日') +
    '<div class="gd-note">記録がそろうほど、実TDEEの数字は安定します。</div>';

  /* 3. 体重の傾き：実測点＋Huber回帰の直線 */
  let secTrend = '';
  if (r.points.length >= 2 && r.slope !== null) {
    const W = 340, H = 150, L = 38, R = W - 6, T = 14, B = H - 24;
    const span = Math.max(1, dayNo(r.end) - dayNo(r.start));
    const xOf = ds => L + (dayNo(ds) - dayNo(r.start)) / span * (R - L);
    const lineKg = ds => r.slopeInter + r.slope * (dayNo(ds) - dayNo(r.start));
    const vals = r.points.map(p => p.kg).concat([lineKg(r.start), lineKg(r.end)]);
    let mn = Math.min.apply(null, vals), mx = Math.max.apply(null, vals);
    mn = Math.floor((mn - 0.3) * 10) / 10; mx = Math.ceil((mx + 0.3) * 10) / 10;
    if (mx - mn < 1) { const mid = (mx + mn) / 2; mn = mid - 0.5; mx = mid + 0.5; }
    const yOf = v => B - (v - mn) / (mx - mn) * (B - T);
    const wk = Math.round(r.slope * 7 * 10) / 10;
    secTrend = '<div class="gd-h">体重の傾き</div><svg viewBox="0 0 ' + W + ' ' + H + '" width="100%" role="img" aria-label="体重の実測点と傾きの線">' +
      '<line x1="' + L + '" y1="' + T + '" x2="' + L + '" y2="' + B + '" stroke="#2a2a2c"/>' +
      '<line x1="' + L + '" y1="' + B + '" x2="' + R + '" y2="' + B + '" stroke="#2a2a2c"/>' +
      '<text x="' + (L - 4) + '" y="' + (T + 4) + '" text-anchor="end" font-size="11" fill="#ece8dd" font-family="Barlow Condensed,sans-serif">' + fmtKg(mx) + '</text>' +
      '<text x="' + (L - 4) + '" y="' + B + '" text-anchor="end" font-size="11" fill="#ece8dd" font-family="Barlow Condensed,sans-serif">' + fmtKg(mn) + '</text>' +
      '<line x1="' + f1(xOf(r.start)) + '" y1="' + f1(yOf(lineKg(r.start))) + '" x2="' + f1(xOf(r.end)) + '" y2="' + f1(yOf(lineKg(r.end))) + '" stroke="#a59aca" stroke-width="2"/>' +
      r.points.map(p => '<circle cx="' + f1(xOf(p.d)) + '" cy="' + f1(yOf(p.kg)) + '" r="3" fill="#dcc28a"/>').join('') +
      '<text x="' + L + '" y="' + (H - 6) + '" font-size="11" fill="#ece8dd" font-family="Barlow Condensed,sans-serif">' + fmtD(r.start) + '</text>' +
      '<text x="' + R + '" y="' + (H - 6) + '" text-anchor="end" font-size="11" fill="#ece8dd" font-family="Barlow Condensed,sans-serif">' + fmtD(r.end) + '</text>' +
      '<text x="' + R + '" y="' + (T + 2) + '" text-anchor="end" font-size="12" fill="#a59aca" font-family="Barlow Condensed,sans-serif">傾き 週' +
      (wk > 0 ? '+' : wk < 0 ? '−' : '±') + fmtKg(Math.abs(wk)) + 'kg</text></svg>' +
      '<div class="gd-note">点は実測の体重、線は全体の傾きです。1日の上下ではなく、この傾きで出しています。</div>';
  }

  /* 6. 目標体重までの進捗：身体データページと同じ開始体重→目標体重 */
  let secProg = '';
  const lw = latestWeight(), first = weightData[0];
  if (lw && first && bodyData.targetKg > 0 && first.kg !== bodyData.targetKg) {
    const p = Math.round((first.kg - lw.kg) / (first.kg - bodyData.targetKg) * 100);
    const diff = Math.round((lw.kg - bodyData.targetKg) * 10) / 10;
    let pace = '';
    if (r.ok && Math.abs(r.slopeWeek) >= 0.05 && Math.abs(diff) >= 0.1 && (diff > 0) === (r.slopeWeek < 0)) {
      pace = '今のペースのままだと、目標まで約' + Math.max(1, Math.round(Math.abs(diff / r.slopeWeek))) + '週間の見込みです。';
    }
    secProg = '<div class="gd-h">目標体重までの進捗</div>' +
      '<div class="gd-gauge"><span class="gd-glb">' + fmtKg(first.kg) + 'kg</span>' +
      '<span class="gd-gtrack"><i style="width:' + f1(Math.min(100, Math.max(0, p))) + '%"></i></span>' +
      '<span class="gd-gval">目標' + fmtKg(bodyData.targetKg) + 'kg</span></div>' +
      '<div class="gd-note">現在' + fmtKg(lw.kg) + 'kg' +
      (diff === 0 ? '・達成！' : '・あと' + fmtKg(Math.abs(diff)) + 'kg') +
      (pace ? '。' + pace : '。') + '</div>';
  }

  /* 4. 摂取kcalの日別棒：計算期間と同じ並び。除外日は薄く */
  let secBars = '';
  if (hasMeal) {
    const W = 340, H = 116, B = H - 22, T = 20;
    const goalK = bc ? bc.kcal : 0;
    const mxK = Math.max.apply(null, r.dayMeals.map(dm => dm.kcal || 0).concat(goalK > 0 ? [goalK] : [])) * 1.1;
    const bw = W / r.dayMeals.length;
    let bars = '';
    r.dayMeals.forEach((dm, i) => {
      if (dm.kcal === null) return;
      const bh = Math.max(1, dm.kcal / mxK * (B - T));
      bars += '<rect x="' + f1(i * bw + 1) + '" y="' + f1(B - bh) + '" width="' + f1(Math.max(1, bw - 2)) +
        '" height="' + f1(bh) + '" rx="1" fill="url(#gdBarGrad)"' + (dm.excluded ? ' opacity=".3"' : '') + '/>';
    });
    secBars = '<div class="gd-h">摂取kcal（日別）</div><svg viewBox="0 0 ' + W + ' ' + H + '" width="100%" role="img" aria-label="摂取kcalの日別棒グラフ">' +
      '<defs><linearGradient id="gdBarGrad" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffffff" stop-opacity=".9"/><stop offset="1" stop-color="#9aa0a6" stop-opacity=".35"/></linearGradient></defs>' +
      (goalK > 0 ? '<line x1="0" x2="' + W + '" y1="' + f1(B - goalK / mxK * (B - T)) + '" y2="' + f1(B - goalK / mxK * (B - T)) +
        '" stroke="#d96b66" stroke-width="1" stroke-dasharray="4 3"/><text x="' + (W - 2) + '" y="' + f1(B - goalK / mxK * (B - T) - 4) +
        '" text-anchor="end" font-size="11" fill="#e89a95" font-family="Barlow Condensed,sans-serif">目標 ' + nf(goalK) + 'kcal</text>' : '') +
      bars + '<line x1="0" x2="' + W + '" y1="' + B + '" y2="' + B + '" stroke="#2a2a2c"/>' +
      '<text x="0" y="' + (H - 6) + '" font-size="11" fill="#ece8dd" font-family="Barlow Condensed,sans-serif">' + fmtD(r.start) + '</text>' +
      '<text x="' + W + '" y="' + (H - 6) + '" text-anchor="end" font-size="11" fill="#ece8dd" font-family="Barlow Condensed,sans-serif">' + fmtD(r.end) + '</text></svg>' +
      (r.lowN ? '<div class="gd-note">薄い棒は部分記録の疑いで平均から除いた日です。</div>' : '');
  }

  /* 5. 摂取平均の位置：目標・食事平均・実TDEEの3点を1本の物差しに */
  let secPos = '';
  if (r.ok && bc) {
    const pts = [{ v: bc.kcal, lb: '目標', cls: 'gd-pt-r' }, { v: r.intake, lb: '平均', cls: 'gd-pt-w' },
      { v: r.tdee, lb: '実TDEE', cls: 'gd-pt-g' }];
    const vs = pts.map(p => p.v), lo = Math.min.apply(null, vs), hi = Math.max.apply(null, vs);
    const pad = Math.max(100, (hi - lo) * 0.25);
    const xOf = v => (v - (lo - pad)) / ((hi + pad) - (lo - pad)) * 100;
    const sorted = pts.slice().sort((a, b) => a.v - b.v);
    sorted.forEach((p, i) => { p.lo = i > 0 && xOf(p.v) - xOf(sorted[i - 1].v) < 20 && !sorted[i - 1].lo; });
    secPos = '<div class="gd-scale">' +
      pts.map(p => '<span class="gd-pt ' + p.cls + (p.lo ? ' gd-pt-lo' : '') + '" style="left:' + f1(xOf(p.v)) + '%"><i></i><em>' +
        p.lb + ' ' + nf(p.v) + '</em></span>').join('') + '</div>' +
      '<div class="gd-note">目標と維持カロリーの間で、今の平均がどこにあるかです。</div>';
  }

  /* 並び順（2026-12-19決定）：信頼度→傾き→進捗→内訳→位置→日別棒（カロリー情報をまとめる） */
  return h + secConf + secTrend + secProg + secBreak + secPos + secBars + '</div>';
}
/* ===== 自動補正（第2弾）：体重の週平均の動きが目標の想定とずれたら、目標カロリーを少しずつ寄せる。
   「目標通りに食べている」前提の目安補正。1回 ±150kcal まで・週1回まで・累積 ±600kcal まで。
   目標カロリーを手入力している間は止まる ===== */
function bodyAdjustCalc() {
  const b = bodyData;
  if (b.kcalManual > 0) return null;
  if (weightData.length < 2) return null;
  const today = dstr(new Date());
  if (weightData[0].d > shiftDate(today, -13)) return null; /* 記録が14日分に届いていない */
  const aNow = weightAvg(shiftDate(today, -6), today);
  const aPrev = weightAvg(shiftDate(today, -13), shiftDate(today, -7));
  if (aNow === null || aPrev === null) return null;
  const goal = BODY_GOALS[b.goal] ? b.goal : 'recomp';
  const expected = goalAdj(goal, paceOf(b)) * 7 / 7700; /* 想定の週変化(kg)。ペース込み */
  const actual = aNow - aPrev;
  const gapKcal = (actual - expected) * 1100; /* ズレの1日あたりkcal換算（1kg＝7700kcal÷7日） */
  let step = -Math.round(gapKcal * 0.5 / 10) * 10;
  step = Math.max(-150, Math.min(150, step));
  return { step: step, actual: Math.round(actual * 100) / 100, expected: Math.round(expected * 100) / 100 };
}
function applyBodyCorrection() {
  try {
    if (bodyData.kcalManual > 0) return;
    const today = dstr(new Date());
    if (bodyData.adjDate && bodyData.adjDate > shiftDate(today, -7)) return; /* 前回から7日たっていない */
    const r = bodyAdjustCalc();
    if (!r || r.step === 0) return;
    const next = Math.max(-600, Math.min(600, (bodyData.adjKcal || 0) + r.step));
    if (next === (bodyData.adjKcal || 0)) return;
    transact(['body'], () => { bodyData = Object.assign({}, bodyData, { adjKcal: next, adjDate: today }); });
  } catch (e) {}
}
/* AI分析の「身体・栄養」セクション。身体データが無い・途中でも落ちず、ある分だけ返す */
function aiBody() {
  const lines = [];
  try {
    applyBodyCorrection();
    const b = bodyData, lw = latestWeight();
    if (!lw) return lines;
    const wn = weightData.length;
    lines.push('体重データの信頼度：' + (wn >= 14 ? '高' : wn >= 4 ? '中' : '低') + '（記録' + wn + '件）');
    const avg = weeklyAvgWeight();
    lines.push('最新体重は' + fmtKg(lw.kg) + 'kg（' + fmtD(lw.d) + '）' + (avg !== null ? '、週平均は' + fmtKg(Math.round(avg * 10) / 10) + 'kg' : '') + '。');
    const today = dstr(new Date());
    const aPrev = weightAvg(shiftDate(today, -13), shiftDate(today, -7));
    if (avg !== null && aPrev !== null) {
      const d = Math.round((avg - aPrev) * 10) / 10;
      const goal = BODY_GOALS[b.goal] ? b.goal : 'recomp';
      let judge = '';
      if (goal === 'cut') judge = d < 0 ? '減量の方向に進んでいます。' : d > 0 ? '減量目標とは逆方向です。' : '横ばいです。';
      else if (goal === 'bulk') judge = d > 0 ? '増量の方向に進んでいます。' : d < 0 ? '増量目標とは逆方向です。' : '横ばいです。';
      else judge = Math.abs(d) <= 0.5 ? 'リコンプの範囲で安定しています。' : (d > 0 ? 'やや増加傾向です。' : 'やや減少傾向です。');
      lines.push('週平均は前週比' + (d > 0 ? '+' : '') + fmtKg(d) + 'kg。' + judge);
    }
    if (b.targetKg > 0) {
      const diff = Math.round((lw.kg - b.targetKg) * 10) / 10;
      lines.push(diff === 0 ? '目標体重' + fmtKg(b.targetKg) + 'kgに到達しています！' : '目標体重' + fmtKg(b.targetKg) + 'kgまであと' + fmtKg(Math.abs(diff)) + 'kg。');
    }
    const c = bodyCalc();
    if (c) {
      lines.push('目標カロリーは' + nf(c.kcal) + 'kcal（P' + c.pG + 'g／F' + c.fG + 'g／C' + c.cG + 'g）。');
      if (c.manual) lines.push('目標カロリーは手入力のため、自動補正は止まっています。');
      else if (c.adj) lines.push('体重の動きに合わせて、目標カロリーを' + (c.adj > 0 ? '+' : '') + c.adj + 'kcal補正中です。');
    }
    const rt = realTdeeCalc();
    if (rt.ok) {
      const p = tdeeProposal(rt, c);
      lines.push('実TDEEは約' + nf(rt.tdee) + 'kcalです（信頼度' + rt.conf + '、' + fmtD(rt.start) + '〜' + fmtD(rt.end) + 'の記録から逆算' + (rt.from ? '、' + fmtD(rt.from) + 'から区切り直し済み' : '') + '）。' +
        (!p ? '目標の提案は信頼度が中以上になってから出します。'
          : p.same ? '提案は今の目標とほぼ同じです。'
          : '提案は' + nf(p.proposal) + 'kcal（' + BODY_GOALS[p.goal].label + (p.goal === 'recomp' ? '' : '・' + BODY_PACES[p.pace].label) + '）で、目標への反映は手動です。'));
    } else {
      lines.push('実TDEEはまだ出せません（' + (rt.outOfRange ? '記録の確認が必要です' : rt.missing.join('・')) + '）。');
    }
  } catch (e) { return []; }
  return lines;
}
let bodyEl = null; /* 身体データページ（全画面） */
let bodyState = { date: null, form: null };
function shiftDate(ds, n) { const p = ds.split('-').map(Number); return dstr(new Date(p[0], p[1] - 1, p[2] + n)); }
function openBodyPage() {
  applyBodyCorrection();
  openLayer('body', () => !bodyEl && !aiEl && !detailEl && !sheetEl && !editorOpen(), () => {
    if (achEl) removeAch();
    bodyState = { date: dstr(new Date()),
      form: { height: bodyData.heightCm || '', age: bodyData.age || '', sex: bodyData.sex || '',
        goal: bodyData.goal || 'recomp', pace: paceOf(bodyData), life: bodyData.life || 'mid',
        target: bodyData.targetKg || '', kcal: bodyData.kcalManual || '' } };
    bodyEl = document.createElement('div');
    bodyEl.id = 'bodyPage';
    bodyEl.setAttribute('role', 'dialog');
    bodyEl.setAttribute('aria-modal', 'true');
    bodyEl.addEventListener('click', onBodyClick);
    document.body.appendChild(bodyEl);
    return () => { bodyEl.innerHTML = bodyPageHtml(); };
  });
}
function removeBodyPage() {
  if (!bodyEl) return;
  closePad();
  bodyEl.remove();
  bodyEl = null;
}
function leaveBodyPage() {
  if (!bodyEl) return;
  removeBodyPage();
  leaveLayer();
}
function paintBodyPage() { if (bodyEl) bodyEl.innerHTML = bodyPageHtml(); }
/* 再描画の前に、設定フォームの入力途中を下書きへ退避する（描き直しで消えないように） */
function stashBodyForm() {
  if (!bodyEl || !bodyState.form) return;
  const g = id => { const e = bodyEl.querySelector(id); return e ? e.value : ''; };
  bodyState.form.height = g('#bdHeight'); bodyState.form.age = g('#bdAge');
  bodyState.form.target = g('#bdTarget'); bodyState.form.kcal = g('#bdKcal');
}
/* 体重・摂取kcalの重ねグラフ（白グラデーションの棒＝摂取kcal、金の線＝体重、赤の線＝週平均。
   目標kcal・目標体重の破線と数字、体重目盛りは従来の2グラフのまま。記録なしの日は棒なし） */
function comboLegendHtml() {
  const days = mhDays();
  const hasW = weightData.filter(x => x.d >= days[0] && x.d <= days[days.length - 1]).length >= 2;
  const hasK = days.some(d => mealEntriesOn(d).length);
  return '<div class="bd-leg">' + (hasW ? '<span class="lg-g">体重</span><span class="lg-r">週平均</span>' : '') +
    (hasK ? '<span class="lg-w">摂取kcal</span>' : '') + '</div>';
}
/* 体重・摂取kcal推移（v319で圧縮）：体重目盛りは記録範囲の周辺だけに絞り、摂取kcal棒は下部の短い帯にし、
   目標体重の破線は棒の下部付近に置く（目標までの距離は実寸ではなく圧縮した見え方になる） */
function comboGraphHtml() {
  const days = mhDays(), N = days.length, d0 = days[0];
  const vals = days.map(d => mealEntriesOn(d).length ? mealDayKcal(d) : null);
  const rec = vals.filter(v => v !== null);
  const xs = weightData.filter(x => x.d >= d0 && x.d <= days[N - 1]);
  const hasW = xs.length >= 2;
  if (!rec.length && !hasW) return '<div class="mh-note">' + (mhWeekOff === 0 ? '体重・食事の記録がまだありません。' : 'この週の記録はありません。') + '</div>';
  const b = bodyData, c = bodyCalc(), goalK = c ? c.kcal : 0;
  const W = 340, H = 132, base = H - 22, top = 30, bw = W / N;
  const f1 = x => Math.round(x * 10) / 10;
  const cx = i => i * bw + bw / 2;
  const halo = ' paint-order="stroke" stroke="#101012" stroke-width="3" stroke-linejoin="round"';
  let g = '';
  /* 摂取kcalの棒（白グラデーション・下部の短い帯。目標に届いているかの確認が役割） */
  if (rec.length) {
    const mxK = Math.max.apply(null, rec.concat(goalK > 0 ? [goalK] : [])) * 1.1;
    const bandH = 46; /* v321：摂取kcal棒をさらに伸ばす（v320で30→38） */
    vals.forEach((v, i) => {
      if (v === null) return;
      const bh = Math.max(1, v / mxK * bandH);
      g += '<rect x="' + f1(i * bw + 2) + '" y="' + f1(base - bh) + '" width="' + f1(bw - 4) + '" height="' + f1(bh) + '" rx="1" fill="url(#kcalBarGrad)"/>';
    });
    if (goalK > 0) {
      const gy = f1(base - goalK / mxK * bandH);
      g += '<line x1="0" x2="' + W + '" y1="' + gy + '" y2="' + gy + '" stroke="#d96b66" stroke-width="1" stroke-dasharray="4 3"/>' +
        '<text x="' + (W - 2) + '" y="' + f1(gy + 12) + '" text-anchor="end" font-size="10.5" fill="#c0605a" font-family="Barlow Condensed,sans-serif"' + halo + '>目標 ' + nf(goalK) + 'kcal</text>';
    }
  }
  /* 体重の線・週平均・目標体重 */
  if (hasW) {
    const vs = xs.map(x => x.kg);
    const av = xs.map(x => { const a = weightAvg(shiftDate(x.d, -6), x.d); return a === null ? x.kg : Math.round(a * 10) / 10; });
    let mn = Math.min.apply(null, vs.concat(av)), mx = Math.max.apply(null, vs.concat(av));
    mn = Math.floor((mn - 0.3) * 10) / 10; mx = Math.ceil((mx + 0.3) * 10) / 10;
    if (mx - mn < 1) { const mid = (mx + mn) / 2; mn = mid - 0.5; mx = mid + 0.5; }
    const yW = v => (base - 50) - (v - mn) / (mx - mn) * (base - 50 - top); /* v321：折れ線をもうちょっと上へ詰める（v320で下限を8px上） */
    const idx = xs.map(x => Math.round((new Date(x.d) - new Date(d0)) / 864e5));
    const P = xs.map((x, i) => [cx(idx[i]), yW(x.kg)]);
    const P2 = xs.map((x, i) => [cx(idx[i]), yW(av[i])]);
    g += '<path d="' + curvePath(P2) + '" fill="none" stroke="#d96b66" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>' +
      '<path d="' + curvePath(P) + '" fill="none" stroke="#c9a96a" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>';
    P.forEach((q, i) => {
      const last = i === P.length - 1;
      if (last) g += '<circle cx="' + f1(q[0]) + '" cy="' + f1(q[1]) + '" r="9" fill="#c9a96a" opacity=".18"/>';
      g += '<circle cx="' + f1(q[0]) + '" cy="' + f1(q[1]) + '" r="' + (last ? 3.5 : 3) + '" fill="#dcc28a"/>';
      const lx = Math.min(Math.max(q[0], 15), W - 15);
      g += '<text x="' + f1(lx) + '" y="' + f1(Math.max(11, q[1] - 10)) + '" text-anchor="middle" font-size="11" fill="#ece8dd" font-family="Barlow Condensed,sans-serif"' + halo + '>' + vs[i] + '</text>' +
        '<text x="' + f1(lx) + '" y="' + f1(Math.min(base - 52, P2[i][1] + 15)) + '" text-anchor="middle" font-size="10.5" fill="#e89a95" font-family="Barlow Condensed,sans-serif"' + halo + '>' + av[i] + '</text>';
    });
    if (b.targetKg > 0) {
      const gy = base - 14; /* 目標体重の破線は棒の下部付近（圧縮表示） */
      const gtxt = '目標' + (Math.round(b.targetKg * 10) / 10) + 'kg';
      const lw = gtxt.split('').reduce((a, ch) => a + (ch.charCodeAt(0) > 255 ? 11 : 6.2), 0) + 10;
      g += '<line x1="0" x2="' + W + '" y1="' + gy + '" y2="' + gy + '" stroke="#ece8dd" stroke-width="1.2" stroke-dasharray="5 4" opacity=".85"/>' +
        '<rect x="34" y="' + (gy - 8) + '" width="' + f1(lw) + '" height="15" rx="3" fill="#101012" opacity=".82"/>' +
        '<text x="39" y="' + (gy + 3.5) + '" font-size="11" font-weight="700" fill="#dcc28a" font-family="Barlow Condensed,sans-serif">' + gtxt + '</text>';
    }
  }
  g += '<line x1="0" x2="' + W + '" y1="' + base + '" y2="' + base + '" stroke="#2a2a2c"/>';
  days.forEach((d, i) => {
    g += '<text x="' + f1(cx(i)) + '" y="' + (H - 5) + '" text-anchor="middle" font-size="11" fill="#ece8dd" font-family="Barlow Condensed,sans-serif">' + fmtD(d) + '</text>';
  });
  return '<div class="bd-graph"><svg viewBox="0 0 ' + W + ' ' + H + '" width="100%" role="img"><defs><linearGradient id="kcalBarGrad" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffffff" stop-opacity=".9"/><stop offset="1" stop-color="#9aa0a6" stop-opacity=".35"/></linearGradient></defs>' + g + '</svg></div>';
}
function bodyPageHtml() {
  const b = bodyData, f = bodyState.form, c = bodyCalc(), lw = latestWeight();
  const row = (k, v) => '<div class="dt-row"><div class="hm-lb">' + k + '</div><div><span class="dt-v">' + v + '</span></div></div>';
  let h = '<div class="dt-head"><div class="dt-ttl"><span class="pg-h">BODYDATA</span></div>' +
    '<button type="button" class="dt-x" data-bd="close" aria-label="閉じる">✕</button></div><div class="dt-body">';
  /* 現在 */
  h += '<div class="dt-sec">現在</div>';
  if (lw) {
    h += row('最新体重', fmtKg(lw.kg) + 'kg') + '<div class="dt-row"><div class="hm-lb">記録日</div><div><span class="dt-date">' + fmtD(lw.d) + '</span></div></div>';
    const avg = weeklyAvgWeight();
    if (avg !== null) h += row('週平均体重', fmtKg(Math.round(avg * 10) / 10) + 'kg');
    if (b.heightCm > 0) h += row('BMI', String(Math.round(lw.kg / Math.pow(b.heightCm / 100, 2) * 10) / 10));
    if (b.targetKg > 0) {
      const diff = Math.round((lw.kg - b.targetKg) * 10) / 10;
      let prog = '';
      const first = weightData[0];
      if (first && first.kg !== b.targetKg) {
        const p = Math.round((first.kg - lw.kg) / (first.kg - b.targetKg) * 100);
        if (p > 0 && p < 100) prog = '<div class="pf-bar"><i style="width:' + p + '%"></i></div>';
      }
      h += row('目標体重', fmtKg(b.targetKg) + 'kg') +
        row('目標まで', diff === 0 ? '達成！' : 'あと' + fmtKg(Math.abs(diff)) + 'kg') + prog;
    }
  } else {
    h += '<div class="ai-card"><div class="ai-line"><span>まだ体重の記録がありません。入力ページから入れてください。</span></div></div>';
  }
  /* 体重の記録フォームと推移グラフは食事ホームへ移設 */
  /* 設定 */
  const chips = (key, opts, val, dis) => '<span class="bd-chips">' + opts.map(o =>
    '<button type="button" class="gr-btn' + (val === o[0] ? ' on' : '') + '" data-bd="' + key + '" data-v="' + o[0] + '"' + (dis ? ' disabled' : '') + '>' + o[1] + '</button>').join('') + '</span>';
  const frow = (k, inner) => '<div class="dt-row"><div class="hm-lb">' + k + '</div><div>' + inner + '</div></div>';
  h += '<div class="dt-sec">設定</div>' +
    frow('身長', '<span class="set-unit"><input id="bdHeight" aria-label="身長（cm）" class="bd-input reps-input" type="text" readonly inputmode="none" value="' + f.height + '"><i>cm</i></span>') +
    frow('年齢', '<span class="set-unit"><input id="bdAge" aria-label="年齢（歳）" class="bd-input reps-input" type="text" readonly inputmode="none" value="' + f.age + '"><i>歳</i></span>') +
    frow('性別', chips('sex', [['m', '男'], ['f', '女']], f.sex)) +
    frow('目標', chips('goal', [['cut', '減量'], ['bulk', '増量'], ['recomp', 'リコンプ']], f.goal)) +
    frow('目標ペース', chips('pace', [['slow', 'ゆっくり'], ['std', '標準'], ['fast', '速め']], f.pace, f.goal === 'recomp')) +
    frow('日常の動き', chips('life', [['low', '座り中心'], ['mid', '普通'], ['high', 'よく動く']], f.life)) +
    frow('目標体重', '<span class="set-unit"><input id="bdTarget" aria-label="目標体重（kg）" class="bd-input weight-input" type="text" readonly inputmode="none" value="' + f.target + '"><i>kg</i></span>') +
    frow('目標カロリー', '<span class="set-unit"><input id="bdKcal" aria-label="目標カロリー（kcal）" class="bd-input reps-input" type="text" readonly inputmode="none" placeholder="自動" value="' + f.kcal + '"><i>kcal</i></span>') +
    '<div class="bd-saverow"><button type="button" class="goal-btn" data-bd="save">設定を保存</button></div>' +
    '<div class="ai-note">目標カロリーを空にすると自動計算になります。手入力した間は自動補正（第2弾）も止まります。リコンプでは目標ペースによらず±0です。</div>';
  /* 推奨 */
  h += '<div class="dt-sec">推奨</div>';
  if (c) {
    h += row('基礎代謝', nf(c.bmr) + 'kcal') +
      row('維持カロリー推定', nf(c.maint) + 'kcal') +
      '<div class="ai-card"><div class="ai-line"><span>活動量は「' + (BODY_LIFE[b.life] || BODY_LIFE.mid).label + '」＋運動分（直近4週：トレ週' + (Math.round(c.trainWk * 10) / 10) + '回・有酸素週' + c.cardioWk + '分）で計算しています。</span></div></div>' +
      row('目標カロリー', nf(c.kcal) + 'kcal' + (c.manual ? '（手入力）' : '')) +
      row('目標PFC', 'P ' + c.pG + 'g ／ F ' + c.fG + 'g ／ C ' + c.cG + 'g') +
      '<div class="ai-note">P＝体重×2g、F＝目標カロリーの25%、残りをCで計算した目安です。</div>' +
      (c.adj ? '<div class="ai-card"><div class="ai-line"><span>体重の動きに合わせて、目標カロリーを' + (c.adj > 0 ? '+' : '') + c.adj + 'kcal補正中です。</span></div></div>' : '');
  } else {
    h += '<div class="ai-card"><div class="ai-line"><span>身長・年齢・性別と体重がそろうと、推奨カロリーと目標PFCを計算します。</span></div></div>';
  }
  return h + '</div>';
}
async function onBodyClick(e) {
  const btn = e.target.closest('[data-bd]');
  if (!btn) {
    if (e.target === bodyEl || e.target.classList.contains('dt-body') || e.target.closest('.dt-ttl')) leaveBodyPage();
    return;
  }
  const act = btn.dataset.bd;
  if (act === 'close') { leaveBodyPage(); return; }
  if (act === 'sex' || act === 'goal' || act === 'life' || act === 'pace') {
    bodyState.form[act] = btn.dataset.v;
    btn.parentElement.querySelectorAll('.gr-btn').forEach(x => x.classList.toggle('on', x === btn));
    if (act === 'goal') bodyEl.querySelectorAll('[data-bd="pace"]').forEach(x => { x.disabled = btn.dataset.v === 'recomp'; }); /* リコンプではペースは効かないので薄く押せなくする（行は残して跳ねさせない） */
    return;
  }
  if (act === 'dprev' || act === 'dnext') {
    stashBodyForm();
    const nd = shiftDate(bodyState.date, act === 'dprev' ? -1 : 1);
    if (nd <= dstr(new Date())) { bodyState.date = nd; paintBodyPage(); }
    return;
  }
  if (act === 'wload') { stashBodyForm(); bodyState.date = btn.dataset.d; paintBodyPage(); const sc = bodyEl.querySelector('.dt-body'); if (sc) sc.scrollTop = 0; return; }
  if (act === 'wsave') {
    const inp = bodyEl.querySelector('#bdWeight');
    const v = inp ? parseFloat(inp.value) : NaN;
    if (!isFinite(v) || v < 30 || v > 300) { alert('体重は30〜300kgで入れてください。'); return; }
    const kg = Math.round(v * 10) / 10, d = bodyState.date;
    const recTitle = weightRecordTitle(kg, d);
    const ok = transact(['weight'], () => {
      const i = weightData.findIndex(x => x.d === d);
      if (i >= 0) weightData[i].kg = kg; else { weightData.push({ d: d, kg: kg }); weightData.sort((a, z) => a.d < z.d ? -1 : 1); }
    });
    if (ok) { stashBodyForm(); paintBodyPage(); if (recTitle) showPRModal(recTitle, '実測 ' + fmtKg(kg) + 'kg'); else alert('体重を保存しました。'); }
    return;
  }
  if (act === 'wdel') {
    const d = bodyState.date;
    if (!(await ask(fmtD(d) + 'の体重記録を削除しますか？', '削除'))) return;
    const ok = transact(['weight'], () => { const i = weightData.findIndex(x => x.d === d); if (i >= 0) weightData.splice(i, 1); });
    if (ok) { stashBodyForm(); paintBodyPage(); }
    return;
  }
  if (act === 'save') {
    stashBodyForm();
    const f = bodyState.form;
    const height = numVal(f.height), age = numVal(f.age), target = numVal(f.target), kcal = numVal(f.kcal);
    if (height !== null && (height < 100 || height > 230)) { alert('身長は100〜230cmで入れてください。'); return; }
    if (age !== null && (age < 10 || age > 100)) { alert('年齢は10〜100で入れてください。'); return; }
    if (target !== null && (target < 30 || target > 300)) { alert('目標体重は30〜300kgで入れてください。'); return; }
    if (kcal !== null && (kcal < 800 || kcal > 6000)) { alert('目標カロリーは800〜6000kcalで入れてください。'); return; }
    const nb = {};
    if (height !== null) nb.heightCm = Math.round(height);
    if (age !== null) nb.age = Math.round(age);
    if (f.sex === 'm' || f.sex === 'f') nb.sex = f.sex;
    nb.goal = BODY_GOALS[f.goal] ? f.goal : 'recomp';
    nb.pace = BODY_PACES[f.pace] ? f.pace : 'std';
    nb.life = BODY_LIFE[f.life] ? f.life : 'mid';
    if (target !== null) nb.targetKg = Math.round(target * 10) / 10;
    if (kcal !== null) nb.kcalManual = Math.round(kcal);
    if (nb.goal === bodyData.goal && nb.pace === paceOf(bodyData) && bodyData.adjKcal) { nb.adjKcal = bodyData.adjKcal; if (bodyData.adjDate) nb.adjDate = bodyData.adjDate; } /* 目標とペースが同じなら自動補正を引き継ぐ。どちらか変えたら二重補正防止でリセット */
    if (bodyData.tdeeFrom) nb.tdeeFrom = bodyData.tdeeFrom; /* 実TDEEの区切り直し起点は設定保存で消さない（v384） */
    const ok = transact(['body'], () => { bodyData = nb; });
    if (ok) { bodyState.form = { height: nb.heightCm || '', age: nb.age || '', sex: nb.sex || '', goal: nb.goal, pace: nb.pace, life: nb.life, target: nb.targetKg || '', kcal: nb.kcalManual || '' }; paintBodyPage(); alert('設定を保存しました。'); }
    return;
  }
}

/* ===== テスト用窓口（test.html 専用。通常の画面からは使われない）
   自己診断ページがアプリ本体の計算・集計をそのまま借りてチェックするための入口。
   swap/restore はテスト用データへの差し替えと原状復帰（実データはテスト側で退避される） ===== */
/* ===== HIITタイマー（有酸素タブで設定し、スタートで全画面ページを開いて実行する。v362）
   保存するのは「実施した日付」だけ（app-core の simple_hiit_days）。分数・kcal・設定内容は記録に残さない。
   設定（前回値）だけは端末内に覚える（iron_hiit_cfg。バックアップには入れない） ===== */
const HIIT_PRESETS = [
  { name: 'タバタ', work: 20, rest: 10, rounds: 8 },
  { name: 'ハード', work: 30, rest: 15, rounds: 10 },
  { name: 'イージー', work: 30, rest: 30, rounds: 6 }
];
const HIIT_PREP_SEC = 10;
const HIIT_MOVES_MAX = 8; /* 動きリストの上限（hiitCfg 読み込みより前に置く：読み込み時の検証で使うため） */
let hiitCfg = { name: 'タバタ', work: 20, rest: 10, rounds: 8, moves: [] };
try {
  const sv = JSON.parse(storeGet('iron_hiit_cfg') || 'null');
  if (sv && isFinite(sv.work) && isFinite(sv.rest) && isFinite(sv.rounds)) {
    hiitCfg = { name: typeof sv.name === 'string' ? sv.name : 'カスタム', work: sv.work | 0, rest: sv.rest | 0, rounds: sv.rounds | 0, moves: hiitCleanMoves(sv.moves) };
  }
} catch (e) {}
let hiitState = null; /* 実行中：{ cfg, phases, i, endAt, timer, paused, remainMs, totalSec, dateStr, wake } */

function hiitSaveCfg() { try { storeSet('iron_hiit_cfg', JSON.stringify(hiitCfg)); } catch (e) {} }
/* 動きリスト：最大8件・各16字・前後空白を除き、空欄は詰める。実行中はラウンドがこのリストを順に繰り返す */
function hiitCleanMoves(raw) {
  if (!Array.isArray(raw)) return [];
  const out = [];
  raw.forEach(v => {
    const s = String(v == null ? '' : v).trim().slice(0, 16);
    if (s) out.push(s);
  });
  return out.slice(0, HIIT_MOVES_MAX);
}
function hiitMoveRowHtml(v) {
  return '<div class="hiit-mv-row">' +
    '<span class="hiit-mv-num"></span>' +
    '<input type="text" class="border hiit-mv-input" maxlength="16" aria-label="動きの名前" placeholder="動きの名前" value="' + escapeHtml(v || '') + '">' +
    '<button type="button" class="del-x" onclick="hiitMoveDel(this)" aria-label="この動きを削除">✕</button>' +
    '</div>';
}
function hiitMoveNums() {
  const rows = document.querySelectorAll('#hiitMoves .hiit-mv-row');
  rows.forEach((row, i) => {
    const num = row.querySelector('.hiit-mv-num');
    if (num) num.textContent = (i + 1) + '.';
    const del = row.querySelector('button');
    if (del) del.style.visibility = rows.length <= 1 ? 'hidden' : 'visible';
  });
  const add = document.getElementById('hiitMoveAdd');
  if (add) add.disabled = rows.length >= HIIT_MOVES_MAX;
}
function hiitMovesFromInputs() {
  const vals = [];
  document.querySelectorAll('#hiitMoves .hiit-mv-input').forEach(inp => vals.push(inp.value));
  return hiitCleanMoves(vals);
}
/* 欄の再描画。入力中（キーボード使用中）の欄がある時は壊さないよう描き直さない */
function hiitRenderMoves(animateLast) {
  const box = document.getElementById('hiitMoves');
  if (!box) return;
  const act = document.activeElement;
  if (act && box.contains(act)) return;
  const list = (hiitCfg.moves && hiitCfg.moves.length) ? hiitCfg.moves : [''];
  box.innerHTML = list.map(v => hiitMoveRowHtml(v)).join('');
  box.querySelectorAll('.hiit-mv-input').forEach(inp => {
    inp.addEventListener('input', hiitMoveOnInput);
    inp.addEventListener('change', hiitMoveOnInput);
  });
  if (animateLast) {
    const rows = box.querySelectorAll('.hiit-mv-row');
    const last = rows[rows.length - 1];
    if (last) last.classList.add('row-in');
  }
  hiitMoveNums();
}
function hiitMoveOnInput() {
  hiitCfg = Object.assign({}, hiitCfg, { moves: hiitMovesFromInputs() });
  hiitSaveCfg();
}
window.hiitMoveAdd = function () {
  const box = document.getElementById('hiitMoves');
  if (!box) return;
  if (box.querySelectorAll('.hiit-mv-row').length >= HIIT_MOVES_MAX) return;
  const div = document.createElement('div');
  div.innerHTML = hiitMoveRowHtml('');
  const row = div.firstElementChild;
  box.appendChild(row);
  row.classList.add('row-in');
  const inp = row.querySelector('.hiit-mv-input');
  if (inp) {
    inp.addEventListener('input', hiitMoveOnInput);
    inp.addEventListener('change', hiitMoveOnInput);
  }
  hiitMoveNums();
  hiitMoveOnInput();
};
window.hiitMoveDel = function (btn) {
  const box = document.getElementById('hiitMoves');
  if (!box || !btn) return;
  const rows = box.querySelectorAll('.hiit-mv-row');
  if (rows.length <= 1) return;
  const row = btn.closest ? btn.closest('.hiit-mv-row') : null;
  if (!row) return;
  row.remove();
  hiitMoveNums();
  hiitMoveOnInput();
};
function hiitPhases(cfg) {
  const ph = [{ k: 'prep', sec: HIIT_PREP_SEC, round: 0 }];
  for (let r = 1; r <= cfg.rounds; r++) {
    ph.push({ k: 'work', sec: cfg.work, round: r });
    if (r < cfg.rounds && cfg.rest > 0) ph.push({ k: 'rest', sec: cfg.rest, round: r });
  }
  return ph;
}
function hiitTotalSec(cfg) { return HIIT_PREP_SEC + cfg.work * cfg.rounds + (cfg.rest > 0 ? cfg.rest * (cfg.rounds - 1) : 0); }
function hiitCfgFromInputs() {
  const w = parseInt(document.getElementById('hiitWork').value, 10);
  const r = parseInt(document.getElementById('hiitRest').value, 10);
  const n = parseInt(document.getElementById('hiitRounds').value, 10);
  const work = isFinite(w) ? w : 0, rest = isFinite(r) ? r : 0, rounds = isFinite(n) ? n : 0;
  if (work < 5 || work > 3600 || rest < 0 || rest > 3600 || rounds < 1 || rounds > 99) return null;
  const hit = HIIT_PRESETS.find(pp => pp.work === work && pp.rest === rest && pp.rounds === rounds);
  return { name: hit ? hit.name : 'カスタム', work: work, rest: rest, rounds: rounds, moves: hiitMovesFromInputs() };
}
function hiitPaintChips() {
  const w = parseInt(document.getElementById('hiitWork').value, 10);
  const r = parseInt(document.getElementById('hiitRest').value, 10);
  const n = parseInt(document.getElementById('hiitRounds').value, 10);
  document.querySelectorAll('#hiitBody .hiit-chip').forEach(ch => { /* HIIT内だけ。有酸素の種目チップ（同じクラス）を巻き込まない */
    const pp = HIIT_PRESETS[+ch.dataset.hp];
    ch.classList.toggle('on', !!pp && pp.work === w && pp.rest === r && pp.rounds === n);
  });
}
function hiitPaintTotal() {
  const c = hiitCfgFromInputs();
  const tot = c ? hiitTotalSec(c) : 0;
  document.getElementById('hiitTotal').innerHTML = c
    ? '<span class="hiit-total-main">合計 <b>' + (tot >= 60 ? '約' + Math.round(tot / 60) + '分' : tot + '秒') + '</b></span><span class="hiit-total-note">（準備' + HIIT_PREP_SEC + '秒を含む）</span>'
    : '<span class="hiit-total-main">合計 ―</span>';
}
function hiitOnInput() {
  const c = hiitCfgFromInputs();
  if (c) { hiitCfg = c; hiitSaveCfg(); }
  hiitPaintChips();
  hiitPaintTotal();
}
function hiitSyncSetup() {
  document.getElementById('hiitWork').value = hiitCfg.work;
  document.getElementById('hiitRest').value = hiitCfg.rest;
  document.getElementById('hiitRounds').value = hiitCfg.rounds;
  hiitRenderMoves(false);
  hiitPaintChips();
  hiitPaintTotal();
}
window.hiitPreset = function (i) {
  const pp = HIIT_PRESETS[i];
  if (!pp) return;
  document.getElementById('hiitWork').value = pp.work;
  document.getElementById('hiitRest').value = pp.rest;
  document.getElementById('hiitRounds').value = pp.rounds;
  hiitOnInput();
};
function hiitLockWake() {
  try {
    if (navigator.wakeLock && navigator.wakeLock.request) {
      navigator.wakeLock.request('screen').then(w => { if (hiitState) hiitState.wake = w; }).catch(() => {});
    }
  } catch (e) {}
}
const HF_RING_C = 2 * Math.PI * 151; /* 全画面リング（r=151・太さ14）の円周 */
function hiitSecFontRatio(sec) { /* 秒だけ表示：桁が増えたら数字を縮める（リング径に対する比） */
  return sec >= 1000 ? .235 : sec >= 100 ? .30 : .37;
}
function hiitMoveFontSize(txt) { /* 主役の動き名は長さで縮める（16字まで・2行以内） */
  const n = txt.length;
  return n <= 5 ? 46 : n <= 8 ? 40 : n <= 11 ? 34 : 28;
}
function hiitNextInfo(st, ph) { /* 下部カード：{ lb, nm, sec } */
  const mv = st.moves || [], cfg = st.cfg, nx = st.phases[st.i + 1];
  if (!mv.length) {
    if (!nx) return { lb: '次は', nm: '終了', sec: '' };
    return { lb: '次は', nm: (nx.k === 'work' ? '運動' : '休憩') + ' ' + nx.sec + '秒', sec: '' };
  }
  if (ph.k === 'work') {
    if (ph.round >= cfg.rounds) return { lb: '次は', nm: '終了', sec: '' };
    return { lb: '次は', nm: mv[ph.round % mv.length], sec: cfg.rest > 0 ? '休憩' + cfg.rest + '秒のあと' : '' };
  }
  /* 準備・休憩中は主役が次の動きなので、下部はその次 */
  const afterRound = ph.k === 'prep' ? 2 : ph.round + 2;
  if (afterRound > cfg.rounds) return { lb: 'その次', nm: '終了', sec: '' };
  return { lb: 'その次', nm: mv[(afterRound - 1) % mv.length], sec: '' };
}
function hiitRenderRun() {
  const st = hiitState;
  if (!st) return;
  const ph = st.phases[st.i];
  const remainMs = st.paused ? st.remainMs : Math.max(0, st.endAt - Date.now());
  const remainSec = Math.ceil(remainMs / 1000);
  const page = document.getElementById('hiitPage');
  const mv = st.moves || [];
  page.classList.toggle('hf-nomove', !mv.length);
  document.getElementById('hfTitle').textContent = 'HIIT ' + st.cfg.name;
  document.getElementById('hfRound').innerHTML = ph.k === 'prep'
    ? 'まもなく開始'
    : 'ラウンド <b>' + ph.round + '</b> / ' + st.cfg.rounds;
  /* ラウンド進捗：24周までは帯を並べ、それ以上は1本のバー */
  const segs = document.getElementById('hfSegs');
  const doneRounds = ph.k === 'prep' ? 0 : ph.k === 'work' ? ph.round - 1 : ph.round;
  if (st.cfg.rounds <= 24) {
    let h = '';
    for (let r = 1; r <= st.cfg.rounds; r++) {
      h += '<i class="' + (r <= doneRounds ? 'done' : (ph.k === 'work' && r === ph.round) ? 'now' : '') + '"></i>';
    }
    if (segs.dataset.h !== h) { segs.innerHTML = h; segs.dataset.h = h; }
  } else {
    const pct = Math.round(doneRounds / st.cfg.rounds * 100);
    const h = '<span class="hf-segbar"><i style="width:' + pct + '%"></i></span>';
    if (segs.dataset.h !== h) { segs.innerHTML = h; segs.dataset.h = h; }
  }
  const phaseEl = document.getElementById('hfPhase');
  phaseEl.textContent = ph.k === 'prep' ? '準備' : ph.k === 'work' ? '運動' : '休憩';
  phaseEl.style.color = ph.k === 'work' ? 'var(--np-red)' : ph.k === 'rest' ? 'var(--gold)' : '';
  const mvEl = document.getElementById('hfMove');
  let mvTxt = '';
  if (mv.length) {
    if (ph.k === 'prep') mvTxt = '次は ' + mv[0];
    else if (ph.k === 'work') mvTxt = mv[(ph.round - 1) % mv.length];
    else mvTxt = '次は ' + mv[ph.round % mv.length];
  }
  if (mvEl.textContent !== mvTxt) {
    mvEl.textContent = mvTxt;
    mvEl.style.fontSize = hiitMoveFontSize(mvTxt) + 'px';
  }
  const disp = document.getElementById('hfDisplay');
  const dispTxt = String(remainSec); /* 分は出さず秒だけ */
  if (disp.textContent !== dispTxt) {
    disp.textContent = dispTxt;
    disp.style.fontSize = 'calc(var(--hf-ring) * ' + hiitSecFontRatio(remainSec) + ')';
  }
  /* 残り3・2・1：脈打ち＋短いバイブ＋画面の端の赤い膜。0で音と長めのバイブ（切替側） */
  if (!st.paused && remainSec !== st.lastSec) {
    if (remainSec <= 3 && remainSec > 0 && remainSec < st.lastSec) {
      disp.classList.remove('hf-pulse');
      void disp.offsetWidth;
      disp.classList.add('hf-pulse');
      buzz(90);
    }
    st.lastSec = remainSec;
  }
  page.classList.toggle('hf-cd1', !st.paused && remainSec === 3);
  page.classList.toggle('hf-cd2', !st.paused && remainSec === 2);
  page.classList.toggle('hf-cd3', !st.paused && remainSec === 1);
  document.getElementById('hfSub').textContent = st.paused ? '一時停止中' : '残り';
  const ring = document.getElementById('hfRingFg');
  const frac = ph.sec > 0 ? Math.min(1, Math.max(0, remainMs / (ph.sec * 1000))) : 0;
  ring.style.strokeDasharray = HF_RING_C;
  ring.style.strokeDashoffset = HF_RING_C * (1 - frac);
  ring.style.stroke = ph.k === 'work' ? 'var(--np-red)' : 'var(--gold)';
  const ni = hiitNextInfo(st, ph);
  document.getElementById('hfNextLb').textContent = ni.lb;
  document.getElementById('hfNext').textContent = ni.nm;
  document.getElementById('hfNextSec').textContent = ni.sec;
}
function hiitPhaseFx(k) { /* 切替の合図：動き名の入れ替わり＋画面の縁の光（準備では出さない） */
  if (k === 'prep') return;
  const page = document.getElementById('hiitPage');
  const mvEl = document.getElementById('hfMove');
  const ringWrap = document.querySelector('.hf-ringwrap');
  mvEl.classList.remove('hf-move-in');
  ringWrap.classList.remove('hf-impact');
  page.classList.remove('hf-flash-work', 'hf-flash-rest');
  void page.offsetWidth;
  mvEl.classList.add('hf-move-in');
  ringWrap.classList.add('hf-impact');
  page.classList.add(k === 'work' ? 'hf-flash-work' : 'hf-flash-rest');
}
function hiitBeginPhase(i) {
  const st = hiitState;
  if (!st) return;
  st.i = i;
  st.paused = false;
  st.lastSec = st.phases[i].sec;
  st.endAt = Date.now() + st.phases[i].sec * 1000;
  document.getElementById('hfPauseBtn').textContent = '一時停止';
  const ring = document.getElementById('hfRingFg');
  ring.classList.add('hf-noanim'); /* リングの巻き戻しアニメを出さず満タンから始める */
  hiitRenderRun();
  void ring.getBoundingClientRect().width;
  ring.classList.remove('hf-noanim');
  hiitPhaseFx(st.phases[i].k);
  if (st.timer) clearInterval(st.timer);
  st.timer = setInterval(hiitTick, 200);
}
function hiitTick() {
  const st = hiitState;
  if (!st || st.paused) return;
  if (st.endAt - Date.now() > 0) { hiitRenderRun(); return; }
  if (st.i >= st.phases.length - 1) { hiitFinish(); return; }
  playSingleBeep();
  buzz(150);
  hiitBeginPhase(st.i + 1);
}
window.hiitStart = function () {
  if (hiitState) return; /* 連打で二重に開かない */
  const cfg = hiitCfgFromInputs();
  if (!cfg) { alert('運動は5秒以上・ラウンドは1以上で入力してください'); return; }
  try { getAudioContext(); } catch (e) {} /* iOS対策：タップ直後の処理の中で音の仕組みを用意しておく（後から作ると無音になることがある） */
  hiitCfg = cfg;
  hiitSaveCfg();
  hiitState = {
    cfg: cfg, phases: hiitPhases(cfg), i: 0, endAt: 0, timer: null, paused: false, remainMs: 0,
    totalSec: hiitTotalSec(cfg), dateStr: cardioDate || dstr(new Date()), wake: null,
    moves: hiitCleanMoves(cfg.moves)
  };
  closePad(); /* 設定のテンキーが開いていたら閉じてから全画面へ */
  document.getElementById('hiitPage').hidden = false;
  enterLayer('hiit'); /* 戻る操作で閉じられるよう履歴に積む */
  try { document.getElementById('hfPauseBtn').focus({ preventScroll: true }); } catch (e) {} /* 読み上げ・キーボードの焦点を全画面側へ */
  hiitLockWake();
  hiitBeginPhase(0);
  const ringEl = document.getElementById('hfRingFg');
  ringEl.classList.remove('hf-draw');
  void ringEl.getBoundingClientRect().width;
  ringEl.classList.add('hf-draw'); /* 開始時だけリングが描かれるように満ちる */
  setTimeout(() => ringEl.classList.remove('hf-draw'), 750);
};
window.hiitPause = function () {
  const st = hiitState;
  if (!st) return;
  if (st.paused) {
    st.paused = false;
    st.endAt = Date.now() + st.remainMs;
    document.getElementById('hfPauseBtn').textContent = '一時停止';
    hiitRenderRun();
  } else {
    st.paused = true;
    st.remainMs = Math.max(0, st.endAt - Date.now());
    document.getElementById('hfPauseBtn').textContent = '再開';
    hiitRenderRun();
  }
};
function hiitCleanup() {
  if (hiitState && hiitState.timer) clearInterval(hiitState.timer);
  if (hiitState && hiitState.wake) { try { hiitState.wake.release(); } catch (e) {} }
  hiitState = null;
}
function hiitShowSetup() {
  const page = document.getElementById('hiitPage');
  page.hidden = true;
  page.classList.remove('hf-flash-work', 'hf-flash-rest', 'hf-cd1', 'hf-cd2', 'hf-cd3');
  hiitSyncSetup();
}
function hiitFocusStart() { try { document.getElementById('hiitStartBtn').focus({ preventScroll: true }); } catch (e) {} }
window.hiitStop = function () {
  if (!hiitState) return;
  hiitCleanup();
  hiitShowSetup();
  leaveLayer(); /* 履歴を1つ戻す（popstate側は hiitState が無いので何もしない） */
  hiitFocusStart();
};
function hiitBackStop() { /* 戻る操作で閉じた時。履歴はすでに1つ戻っている */
  hiitCleanup();
  hiitShowSetup();
  hiitFocusStart();
}
function hiitFinish() {
  const st = hiitState;
  if (!st) return;
  const d = st.dateStr;
  playSingleBeep();
  setTimeout(playSingleBeep, 280);
  setTimeout(playSingleBeep, 560);
  buzz([160, 90, 160, 90, 320]);
  hiitCleanup();
  hiitShowSetup();
  leaveLayer();
  markHiitDay(d, st.cfg.name, { w: st.cfg.work, r: st.cfg.rest, n: st.cfg.rounds });
  requestRender('all');
  /* HIIT完了のご褒美：トーストの代わりにPRと同じハンコ演出。文字は「HIIT完了！○ラウンド！」だけ */
  try { showPRModal('HIIT完了！' + st.cfg.rounds + 'ラウンド！', null); } catch (e) { console.log(e); }
}
(function hiitInit() {
  if (!document.getElementById('hiitWork')) return;
  hiitSyncSetup();
  hiitRenderMoves(false);
  ['hiitWork', 'hiitRest', 'hiitRounds'].forEach(id => document.getElementById(id).addEventListener('input', hiitOnInput));
})();

/* ===== CSV出力（v408）：記録を種類ごとの表で書き出す。読むだけで保存形式・計算は触らない。
   Excelで日本語が化けないようBOM付きUTF-8。カンマ・引用符・改行は引用符で逃がし、
   表計算ソフトで式として動く先頭文字（= + - @）は ' を付けて文字として出す ===== */
function csvCell(v) {
  if (v === null || v === undefined) return '';
  if (typeof v === 'number') return isFinite(v) ? String(v) : '';
  let s = String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
  return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}
function csvTextOf(rows) {
  return '\uFEFF' + rows.map(r => r.map(csvCell).join(',')).join('\r\n') + '\r\n';
}
const csvNum = v => (typeof v === 'number' && isFinite(v)) ? v : null; /* 不明（null）は空欄。0とは区別する */
function csvRows(kind) {
  if (kind === 'training') {
    const rows = [['日付', '部位', '種目', 'セット', '重量kg', '回数']];
    workouts.slice().sort((a, b) => a.dateStr < b.dateStr ? -1 : a.dateStr > b.dateStr ? 1 : 0).forEach(w => {
      (w.setList || []).forEach((s, i) => rows.push([w.dateStr, dayPplMap[w.dateStr] || '', w.name, i + 1, csvNum(s.weight), csvNum(s.reps)]));
    });
    return rows;
  }
  if (kind === 'meal') {
    const rows = [['日付', '区分', '食品名', 'グラム', 'kcal', 'P', 'F', 'C']];
    const days = (mealStore && mealStore.days) || {};
    Object.keys(days).sort().forEach(d => (days[d] || []).forEach(m => (m.items || []).forEach(it =>
      rows.push([d, '食事', it.name, it.g > 0 ? it.g : null, csvNum(it.kcal), csvNum(it.p), csvNum(it.f), csvNum(it.c)]))));
    const sdays = (suppStore && suppStore.days) || {};
    Object.keys(sdays).sort().forEach(d => (sdays[d] || []).forEach(m => (m.items || []).forEach(it =>
      rows.push([d, 'サプリ', it.name, it.g > 0 ? it.g : null, null, null, null, null])))); /* サプリはkcal・PFCを品目に持たない */
    rows.splice(1, rows.length - 1, ...rows.slice(1).sort((a, b) => a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
    return rows;
  }
  if (kind === 'body') {
    const rows = [['日付', '体重kg', '睡眠時間', '疲労感']];
    const byDay = {};
    (weightData || []).forEach(x => { (byDay[x.d] = byDay[x.d] || {}).kg = csvNum(x.kg); });
    (sleepData || []).forEach(x => { (byDay[x.d] = byDay[x.d] || {}).h = csvNum(x.h); });
    (fatigueData || []).forEach(x => { (byDay[x.d] = byDay[x.d] || {}).f = ['なし', '少し', '強い'][x.f] || null; });
    Object.keys(byDay).sort().forEach(d => rows.push([d, byDay[d].kg, byDay[d].h, byDay[d].f]));
    return rows;
  }
  /* cardio：有酸素とHIITを1回1行。HIITはkcalに換算しない決まりなので消費kcalは空欄 */
  const rows = [['日付', '種類', '名前', '時間分', '消費kcal']];
  const list = [];
  (cardios || []).forEach(c => list.push([c.dateStr, '有酸素', cardioLabelOf(cardioKindOf(c)), csvNum(c.minutes),
    Math.round(c.minutes * cardioKcalPerMin(cardioKindOf(c)))]));
  (hiitDays || []).forEach(e => {
    const sec = (typeof hiitSeconds === 'function') ? hiitSeconds(e) : null;
    list.push([e.d, 'HIIT', e.name || '', sec === null ? null : Math.round(sec / 6) / 10, null]);
  });
  list.sort((a, b) => a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0);
  return rows.concat(list);
}
function csvFileName(kind) { return 'gorilla-' + kind + '-' + todayStr() + '.csv'; }
async function exportCsv(kind) {
  if (!['training', 'meal', 'body', 'cardio'].includes(kind)) return;
  const fileName = csvFileName(kind);
  const text = csvTextOf(csvRows(kind));
  try {
    /* 共有シートはボタンを押した直後にしか開けないため、ここまでawaitを置かない（バックアップ出力と同じ） */
    if (typeof File === 'function' && navigator.canShare && navigator.share) {
      const file = new File([text], fileName, { type: 'text/csv' });
      if (navigator.canShare({ files: [file] })) {
        try { await navigator.share({ files: [file], title: fileName }); return; }
        catch (e) { if (e && e.name === 'AbortError') return; }
      }
    }
    const url = URL.createObjectURL(new Blob([text], { type: 'text/csv' }));
    const a = document.createElement('a');
    a.href = url; a.download = fileName;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
  } catch (e) { console.log(e); }
}
window.exportCsv = exportCsv;

window.PPLTest = {
  version: 'extras v123',
  csvRows: csvRows, csvTextOf: csvTextOf, csvFileName: csvFileName, /* 診断用：CSV出力（v408） */
  dstr: dstr, fmtD: fmtD, trendOf: trendOf, seriesAll: seriesAll, maxWeightOf: maxWeightOf,
  volByDay: volByDay, trainIn: trainIn, cardioIn: cardioIn, cardioKcalPerMin: cardioKcalPerMin,
  achievements: achievements, profileStats: profileStats, shareCardData: shareCardData, pickShareCard: pickShareCard, /* 診断用：共有カード（v386） */
  loadSnaps: loadSnaps, ensureDailySnapshot: ensureDailySnapshot,
  beginVirtual: beginVirtualStore, endVirtual: endVirtualStore, /* 診断用：仮想保存の開始／終了（v441） */
  setVirtualFail: function (b) { virtualFail = !!b; },
  store: { get: storeGet, set: storeSet, remove: storeRemove },
  migrateStorage: migrateStorage, schemaState: function () { return { version: SCHEMA_VERSION, future: schemaFuture, warn: schemaWarnMsg }; },
  sanitizeGoals: (typeof sanitizeGoals === 'function') ? sanitizeGoals : null,
  sanitizeMuscle: (typeof sanitizeMuscle === 'function') ? sanitizeMuscle : null,
  muscleSuggest: muscleSuggest, muscleAgg: muscleAgg, muscleAggPeriod: muscleAggPeriod,
  muscleVolAgg: muscleVolAgg, muscleVolAggPeriod: muscleVolAggPeriod, muscleVolAggPrev: muscleVolAggPrev,
  muscleBlockHtml: muscleBlockHtml, muscleGrowthPct: muscleGrowthPct, renderAnalysis: renderAnalysis, /* 診断用：刺激量×種目成長（v398） */
  lineGraph: line, /* 診断用：グラフ下の線が1本だけか出力HTMLで確認（v397） */
  muscleUnsetNames: muscleUnsetNames, muscleCandText: muscleCandText, approveMuscle: approveMuscle, muscleRowHtml: muscleRowHtml, /* 診断用：1タップ承認（v395） */
  HELP_PAGES: HELP_PAGES, helpBtn: helpBtn, helpIndexHtml: helpIndexHtml, startGuideOn: startGuideOn, paintTopStart: paintTopStart, paintWorkoutCap: paintWorkoutCap, muscleUnInnerHtml: muscleUnInnerHtml, hubSuppHistoryHtml: hubSuppHistoryHtml, suppHistoryHtml: suppHistoryHtml, /* 診断用：初回案内（v385） */ achPageHtml: achPageHtml, aiPageHtml: aiPageHtml, /* 診断用：ページ別ヘルプ（v350） */
  muscleSessionVolSeries: muscleSessionVolSeries, musGraphHtml: musGraphHtml, grpGraphHtml: grpGraphHtml, partSessionVolSeries: partSessionVolSeries, monthGraphHtml: monthGraphHtml,
  anWeekSeries: anWeekSeries, anWeekGraphHtml: anWeekGraphHtml, anWeekInfoHtml: anWeekInfoHtml, anSeries: anSeries,
  getAnPeriod: function () { return anPeriod; },
  setAnPeriod: function (p) { anPeriod = (p === 'month') ? 'month' : 'week'; }, /* 診断用：メモリだけ差し替える（保存はしない） */
  sanitizeWorkouts: (typeof sanitizeWorkouts === 'function') ? sanitizeWorkouts : null,
  sanitizeCardios: (typeof sanitizeCardios === 'function') ? sanitizeCardios : null,
  sanitizeHiitDays: (typeof sanitizeHiitDays === 'function') ? sanitizeHiitDays : null,
  sanitizeMeals: (typeof sanitizeMeals === 'function') ? sanitizeMeals : null,
  recipePer100: recipePer100, recipePortionItem: recipePortionItem, recipeParseFinished: recipeParseFinished, recipeItemsComplete: recipeItemsComplete, mealRecipesHtml: mealRecipesHtml, hubRecipesHtml: hubRecipesHtml, /* 診断用：マイレシピタブ化（v401）・一覧で名前と完成重量を保存（v402） */ microHtml: microHtml, setMicroMode: function (m) { miMode = (m === 'avg') ? 'avg' : 'today'; },
  mealPfcSum: mealPfcSum, mealDayPfc: mealDayPfc, pfcNoteText: pfcNoteText, topNutritionHtml: topNutritionHtml, mealItemRows: mealItemRows,
  mealHistoryHtml: mealHistoryHtml, hubMealHistoryHtml: hubMealHistoryHtml, mealReadFormItem: mealReadFormItem, /* 診断用：PFC未入力（v381） */
  mealItemEditState: function () { return mealItemEdit ? { mode: mealItemEdit.mode, idx: mealItemEdit.idx } : null; }, /* 診断用：品目編集（v382） */
  mealDayKcal: (typeof mealDayKcal === 'function') ? mealDayKcal : null,
  hiitSeconds: (typeof hiitSeconds === 'function') ? hiitSeconds : null,
  hiitNextInfo: hiitNextInfo, hiitMoveFontSize: hiitMoveFontSize, hiitSecFontRatio: hiitSecFontRatio, /* 診断用：HIIT全画面の次表示と動き名サイズ（v362） */
  sanitizeDayPpl: (typeof sanitizeDayPpl === 'function') ? sanitizeDayPpl : null,
  sanitizeRestDays: (typeof sanitizeRestDays === 'function') ? sanitizeRestDays : null,
  sanitizeCheatDays: (typeof sanitizeCheatDays === 'function') ? sanitizeCheatDays : null,
  cheatApply: cheatApply, cheatRemove: cheatRemove, cheatEdited: cheatEdited, cheatEstimateItems: cheatEstimateItems, aiMeal: aiMeal,
  dayKind: (typeof dayKind === 'function') ? dayKind : null,
  toggleRestDay: (typeof toggleRestDay === 'function') ? toggleRestDay : null,
  restCompareCalc: restCompareCalc, restCompareHtml: restCompareHtml, recordListCalc: recordListCalc, recordListHtml: recordListHtml, exerciseKcalOn: exerciseKcalOn, calPartOf: calPartOf, sheetHtml: sheetHtml,
  sanitizeSplitId: (typeof sanitizeSplitId === 'function') ? sanitizeSplitId : null,
  sanitizeSplitAnchor: (typeof sanitizeSplitAnchor === 'function') ? sanitizeSplitAnchor : null,
  sanitizeSplitAnchors: (typeof sanitizeSplitAnchors === 'function') ? sanitizeSplitAnchors : null,
  splits: (typeof SPLITS !== 'undefined') ? SPLITS : null,
  splitDef: (typeof splitDef === 'function') ? splitDef : null,
  splitState: function () { return { id: splitId, anchor: splitAnchor, anchors: Object.assign({}, splitAnchors) }; },
  setSplit: function (id, anchor) { splitId = sanitizeSplitId(id); splitAnchors[splitId] = sanitizeSplitAnchor(anchor); splitAnchor = splitAnchors[splitId]; }, /* 診断用：メモリだけ差し替える（保存はしない） */
  applyUseSplit: applyUseSplit, /* 診断用：使う分割の変更の保存そのもの（再読み込みはしない） */
  todayType: todayType, todayTypeForView: todayTypeForView, normMenu: normMenu, normTpl: normTpl,
  shiftTodayType: window.shiftTodayType, daysLineOf: daysLineOf, /* 診断用：矢印の切り替えと並びの組み立て */
  menuKey: menuKey, MENU_KEYS: MENU_KEYS, waterHtml: waterHtml, /* 診断用：メニューキー一般化と水分の確認 */
  viewDef: viewDef, getViewSplit: function () { return viewSplitId; },
  setViewSplit: function (id) { viewSplitId = SPLITS[id] ? id : 'PPL'; viewTypeSel = null; }, /* 診断用：メモリだけ差し替える（保存はしない） */
  anSummaryHtml: anSummaryHtml, partSetsHtml: partSetsHtml, recoveryHtml: recoveryHtml, recoveryCalc: recoveryCalc, recPageHtml: recPageHtml, recConclusionHtml: recConclusionHtml, recSlowest: recSlowest, recMusclesOf: recMusclesOf, recTypeOfMuscle: recTypeOfMuscle, recSubMuscles: recSubMuscles, renderTop: renderTop, renderCalendar: renderCalendar, renderHome: renderHome, renderMenuSummary: renderMenuSummary,
  applyRename: applyRename, draftInfo: draftInfo, syncWorkoutDraft: syncWorkoutDraft, sanitizeWorkoutDraft: sanitizeWorkoutDraft, clearWorkoutDraft: clearWorkoutDraft, setDraftBaseline: setDraftBaseline, restoreWorkoutDraft: restoreWorkoutDraft, /* 診断用：下書き復元・今日の続き（v414） */
  bodyCalc: bodyCalc, realTdeeCalc: realTdeeCalc, graphPageHtml: graphPageHtml, weightRecordTitle: weightRecordTitle, recCandidates: recCandidates, tdeeProposal: tdeeProposal, weeklyAvgWeight: weeklyAvgWeight, bodyAdjustCalc: bodyAdjustCalc, aiReport: aiReport, aiBody: aiBody, aiConfidence: aiConfidence, gorillaWord: gorillaWord, plateauEx: plateauEx, gorillaHeads: gorillaHeads, trendWord: trendWord, snapData: snapData, buildBackupData: (typeof buildBackupData === 'function') ? buildBackupData : null, usageWarn: usageWarn, KCAL_PER_MIN: typeof KCAL_PER_MIN !== 'undefined' ? KCAL_PER_MIN : null,
  sanitizeBody: (typeof sanitizeBody === 'function') ? sanitizeBody : null,
  sanitizeWeightLog: (typeof sanitizeWeightLog === 'function') ? sanitizeWeightLog : null,
  data: function () { return { workouts: workouts, cardios: cardios, dayPplMap: dayPplMap, restDays: restDays, cheatDays: cheatDays, hiitDays: hiitDays, goalsData: goalsData, muscleData: muscleData, bodyData: bodyData, weightData: weightData, sleepData: sleepData }; },
  swap: function (fx) {
    const keep = { w: workouts, c: cardios, p: dayPplMap, g: goalsData, m: muscleData, b: bodyData, wt: weightData, sl: sleepData, ft: fatigueData, h: hiitDays, ms: mealStore, ss: suppStore, rd: restDays, cd: cheatDays, tpl: tplData, menu: menuData };
    workouts = fx.workouts || []; cardios = fx.cardios || []; dayPplMap = fx.dayPplMap || {}; goalsData = fx.goalsData || {}; restDays = fx.restDays || {};
    if (fx.muscleData !== undefined) muscleData = fx.muscleData;
    if (fx.bodyData !== undefined) bodyData = fx.bodyData;
    if (fx.weightData !== undefined) weightData = fx.weightData;
    if (fx.sleepData !== undefined) sleepData = fx.sleepData;
    if (fx.fatigueData !== undefined) fatigueData = fx.fatigueData;
    if (fx.hiitDays !== undefined) hiitDays = fx.hiitDays;
    if (fx.mealStore !== undefined) mealStore = fx.mealStore;
    if (fx.suppStore !== undefined) suppStore = fx.suppStore;
    if (fx.cheatDays !== undefined) cheatDays = fx.cheatDays;
    if (fx.tplData !== undefined) { tplData = fx.tplData; syncMenuFromTpl(); } /* 診断用：メニューを差し替えて未分類一覧を実データから切り離す（v395） */
    return keep;
  },
  restore: function (keep) {
    workouts = keep.w; cardios = keep.c; dayPplMap = keep.p; goalsData = keep.g;
    if (keep.m !== undefined) muscleData = keep.m;
    if (keep.b !== undefined) bodyData = keep.b;
    if (keep.wt !== undefined) weightData = keep.wt;
    if (keep.sl !== undefined) sleepData = keep.sl;
    if (keep.ft !== undefined) fatigueData = keep.ft;
    if (keep.h !== undefined) hiitDays = keep.h;
    if (keep.ms !== undefined) mealStore = keep.ms;
    if (keep.ss !== undefined) suppStore = keep.ss;
    if (keep.rd !== undefined) restDays = keep.rd;
    if (keep.cd !== undefined) cheatDays = keep.cd;
    if (keep.tpl !== undefined) { tplData = keep.tpl; menuData = keep.menu; }
  }
};

/* 起動：1手順ずつ実行し、要素が無いなどで1つ失敗しても後続の初期化を止めない
   （履歴・有酸素・ホームを showTab で1回ずつ描く） */
function step(fn) { try { fn(); } catch (e) { console.log(e); } }
step(() => { const s = history.state; if (layerFlagged() || (s && s.help)) history.replaceState(null, ''); }); /* 再読み込みで残った重なり用・ヘルプ用の履歴状態を消す */
step(() => enterTop()); /* 起動はトップページ（カレンダー＋入口）。筋トレ側は入ったときに描く */
step(() => { ensureDailySnapshot(); requestPersist(); paintSnapshots(); paintHelpIndex(); }); /* その日のスナップショット作成と永続化の要求 */
step(() => fitTimer(true));
step(() => { if (storageWarn) window.alert('保存データの一部を読み込めませんでした。バックアップから復元してください。', 7000); });
step(() => { if (schemaWarnMsg) window.alert(schemaWarnMsg, 7000); }); /* 保存形式の警告（未来版／壊れた番号／変換失敗） */
step(() => { try { if (localStorage.getItem('iron_test_guard') && sessionStorage.getItem('iron_diag_running') !== '1') window.alert('自己診断の退避コピーが残っています。今の記録がダミーデータの可能性があります。記録救出ページ（rescue.html）で控えを書き出してから復旧してください。', 10000); } catch (e) {} }); /* 診断中断の警告 */
})();

/* ================= 食品候補（food試作の検索を食事フォームへ、2026-12-07） =================
   ・食品名を打つと候補を出すだけの補助。選ばなければ手入力が従来通り使える（手入力は無改造）
   ・候補タップで食品名とPFC（グラム換算）が既存の欄に入る。グラム変更で再換算、PFCを手直しすると連動は切れる
   ・データは foods-data.js（window.PPLFoodData、成分表から整理した486件）
   ・v393：辞書候補の上に過去の食事記録の候補（履歴）を出す。選ぶと記録時の値がそのまま入る（連動なし）。
     右の赤い✕で候補からだけ外せる（記録は消えない。除外は mealStore.candHidden に組み合わせキーと
     外した時点の記録件数を保存し、同じ組み合わせをまた記録して件数が増えたら候補に戻る） */
const MC_STATE_LABEL = { 'ゆで':'茹','焼き':'焼','蒸し':'蒸','油いため':'炒','から揚げ':'唐揚','塩ゆで':'塩茹','電子レンジ調理':'レンジ','つくだ煮':'佃煮','いり':'煎','水煮缶詰':'水煮缶' };
function mcStateLabel(st){ return st ? (MC_STATE_LABEL[st] || st) : null; }
function mcToHira(s){ return s.replace(/[ァ-ヶ]/g, c => String.fromCharCode(c.charCodeAt(0) - 0x60)); }
function mcNorm(s){ return mcToHira(s).toLowerCase().replace(/[ 　・\-ー_]/g, '').replace(/（/g, '(').replace(/）/g, ')'); }
function mcTokens(s){ return s.split(/[ 　]+/).map(mcNorm).filter(Boolean); }
function mcGroups(){
  const D = window.PPLFoodData;
  if (!D) return [];
  return D.groups.map(g => ({
    name: g.n, disp: g.d, fishGroup: !!g.fg,
    kids: g.ks.map(k => ({ name: k.tn, dispName: k.fn, state: k.st || null, label: k.lb || null, wide: !!k.w, ord: k.ord, kcal: k.kcal, p: k.p, f: k.f, c: k.c, custom: !!k.cu }))
  }));
}
function mcSearch(q){
  const D = window.PPLFoodData;
  if (!D) return [];
  const raw = q.trim();
  if (!raw) return [];
  const termSets = [mcTokens(raw)];
  const alias = (D.alias || {})[mcNorm(raw)];
  if (alias) termSets.push(mcTokens(alias));
  const out = [];
  for (const g of mcGroups()){
    const nameTokens = mcTokens(g.name).concat(mcTokens(g.disp));
    const kidTokens = g.kids.flatMap(k => mcTokens(k.name));
    const hit = termSets.some(ts => ts.every(t => nameTokens.some(nt => nt.includes(t)) || kidTokens.some(kt => kt.includes(t))));
    if (hit) out.push(g);
  }
  return out;
}
let mcSel = null;    /* 選択中の食品 {fn, kcal, p, f, c}（100gあたり） */
let mcLinked = false;
function mealCandReset(){
  mcSel = null; mcLinked = false;
  const el = document.getElementById('mealCand');
  if (el) el.innerHTML = '';
}
function mcPfcText(k){ return 'P' + k.p + ' F' + k.f + ' C' + k.c; }
/* 過去品目の組み合わせキー（同名でも値が違えば別候補。除外の照合にも使う） */
function mcHistKey(it){ return JSON.stringify([it.name, it.g || 0, it.kcal, it.p, it.f, it.c]); }
/* 過去の食事記録から候補を引く（新しい順・最大10件・組み合わせごとに最新1件）。
   チート推定品目は候補にしない。除外済みは記録件数が外した時点を超えたら戻す */
function mcHistSearch(q){
  const raw = (q || '').trim();
  if (!raw || typeof mealStore === 'undefined' || !mealStore || !mealStore.days) return [];
  const tokens = mcTokens(raw);
  if (!tokens.length) return [];
  const hidden = {};
  if (Array.isArray(mealStore.candHidden)) mealStore.candHidden.forEach(x => { if (x && typeof x.k === 'string') hidden[x.k] = x.n; });
  const byKey = new Map();
  const dates = Object.keys(mealStore.days).sort().reverse();
  for (const d of dates){
    const entries = mealStore.days[d] || [];
    for (let ei = entries.length - 1; ei >= 0; ei--){
      const items = (entries[ei] && entries[ei].items) || [];
      for (let ii = items.length - 1; ii >= 0; ii--){
        const it = items[ii];
        if (!it || !it.name || (it.name === 'チートミール（推定）' && it.label === '推定')) continue; /* チート推定は候補にしない（mealIsCheatItem と同じ判定。この節はIIFE外のため直接書く） */
        const norm = mcNorm(it.name);
        if (!tokens.every(t => norm.includes(t))) continue;
        const key = mcHistKey(it);
        const cur = byKey.get(key);
        if (cur) cur.count++;
        else byKey.set(key, { key: key, name: it.name, g: it.g || 0, kcal: it.kcal, p: it.p, f: it.f, c: it.c, date: d, count: 1 });
      }
    }
  }
  const perName = {};
  return Array.from(byKey.values())
    .filter(h => !(h.key in hidden) || h.count > hidden[h.key])
    .filter(h => { const n = mcNorm(h.name); perName[n] = (perName[n] || 0) + 1; return perName[n] <= 3; }) /* 同名は新しい順に3件まで（v394） */
    .slice(0, 10);
}
function mcHistSelect(h){
  mcSel = null; mcLinked = false; /* 辞書のグラム連動とは別扱い（記録時の値をそのまま入れる） */
  const set = (id, v) => { const e = document.getElementById(id); if (e) e.value = v; };
  set('mealName', h.name);
  set('mealG', h.g > 0 ? String(h.g) : '');
  set('mealP', h.p === null || h.p === undefined ? '' : String(h.p));
  set('mealF', h.f === null || h.f === undefined ? '' : String(h.f));
  set('mealC', h.c === null || h.c === undefined ? '' : String(h.c));
  const kEl = document.getElementById('mealKcal');
  if (kEl) { kEl.value = String(h.kcal); kEl.dataset.manual = ''; } /* 自動値扱い＝上書き確認を出さない */
  const el = document.getElementById('mealCand');
  if (el) el.innerHTML = '';
}
function mcRenderForQuery(q){
  const el = document.getElementById('mealCand');
  if (!el) return;
  if (!q){ el.innerHTML = ''; return; }
  mcRenderCand(mcSearch(q).slice(0, 40), mcHistSearch(q));
}
function mcHistHide(h){
  const prev = Array.isArray(mealStore.candHidden)
    ? mealStore.candHidden.find(x => x && x.k === h.key) : null;
  const prevN = prev ? prev.n : null;
  const ok = transact(['meals'], () => {
    if (!Array.isArray(mealStore.candHidden)) mealStore.candHidden = [];
    const ex = mealStore.candHidden.find(x => x && x.k === h.key);
    if (ex) ex.n = h.count;
    else mealStore.candHidden.push({ k: h.key, n: h.count });
  });
  if (!ok) { window.alert('保存できませんでした'); return; }
  const nameEl = document.getElementById('mealName');
  mcRenderForQuery(nameEl ? nameEl.value.trim() : '');
  window.showUndoToast('「' + h.name + '」を候補から外した', () => {
    transact(['meals'], () => {
      if (!Array.isArray(mealStore.candHidden)) return;
      if (prevN === null) mealStore.candHidden = mealStore.candHidden.filter(x => !(x && x.k === h.key));
      else { const ex = mealStore.candHidden.find(x => x && x.k === h.key); if (ex) ex.n = prevN; }
      if (!mealStore.candHidden.length) delete mealStore.candHidden;
    });
    const el2 = document.getElementById('mealName');
    mcRenderForQuery(el2 ? el2.value.trim() : '');
  });
}
function mcRenderCand(list, hist){
  const el = document.getElementById('mealCand');
  if (!el) return;
  el.innerHTML = '';
  for (const h of (hist || [])){
    const row = document.createElement('div');
    row.className = 'mc-hist';
    const pick = document.createElement('button');
    pick.type = 'button'; pick.className = 'mc-hpick';
    const l1 = document.createElement('div'); l1.className = 'mc-hl1';
    const tag = document.createElement('span'); tag.className = 'mc-htag'; tag.textContent = '履歴'; l1.appendChild(tag);
    const nm = document.createElement('span'); nm.className = 'mc-hnm'; nm.textContent = h.name; l1.appendChild(nm);
    pick.appendChild(l1);
    const l2 = document.createElement('div'); l2.className = 'mc-hl2';
    const fv = v => (v === null || v === undefined) ? '—' : v;
    const md = h.date.slice(5).replace('-', '/').replace(/^0/, '').replace(/\/(0)/, '/');
    l2.textContent = (h.g > 0 ? h.g + 'g　' : '') + h.kcal + 'kcal　P' + fv(h.p) + '　F' + fv(h.f) + '　C' + fv(h.c) + '　' + md + '記録';
    pick.appendChild(l2);
    pick.onclick = () => mcHistSelect(h);
    row.appendChild(pick);
    const del = document.createElement('button');
    del.type = 'button'; del.className = 'mc-hdel'; del.textContent = '✕';
    del.setAttribute('aria-label', '「' + h.name + '」を候補から外す');
    del.onclick = () => mcHistHide(h);
    row.appendChild(del);
    el.appendChild(row);
  }
  for (const g of list){
    if (g.kids.length === 1){
      const k = g.kids[0];
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'mc-flat';
      const nm = document.createElement('span'); nm.textContent = g.disp; b.appendChild(nm);
      if (k.state){ const s = document.createElement('span'); s.className = 'mc-st'; s.textContent = mcStateLabel(k.state); b.appendChild(s); }
      if (k.custom){ const s = document.createElement('span'); s.className = 'mc-n'; s.textContent = '目安'; b.appendChild(s); }
      const pf = document.createElement('span'); pf.className = 'mc-pfc'; pf.textContent = mcPfcText(k); b.appendChild(pf);
      b.onclick = () => mcSelect(k);
      el.appendChild(b);
    } else {
      const d = document.createElement('div');
      d.className = 'mc-parent';
      const h = document.createElement('button');
      h.type = 'button'; h.className = 'mc-phead';
      const nm = document.createElement('span'); nm.className = 'mc-nm'; nm.textContent = g.disp; h.appendChild(nm);
      const n = document.createElement('span'); n.className = 'mc-n'; n.textContent = g.kids.length + '種'; h.appendChild(n);
      const cv = document.createElement('span'); cv.className = 'mc-chev'; cv.textContent = '›'; h.appendChild(cv);
      h.onclick = () => {
        const open = d.classList.toggle('open');
        let body = d.querySelector('.mc-body');
        if (open && !body){
          body = document.createElement('div'); body.className = 'mc-body';
          const ORDER = { '生': 0, '焼き': 1, 'ゆで': 2 };
          const kids = [...g.kids].sort((a, b2) => (a.ord ?? ORDER[a.state] ?? 9) - (b2.ord ?? ORDER[b2.state] ?? 9));
          for (const k of kids){
            const c = document.createElement('button');
            c.type = 'button'; c.className = 'mc-child';
            const chip = document.createElement('span'); chip.className = k.wide ? 'mc-chip wide' : 'mc-chip'; chip.textContent = k.label || mcStateLabel(k.state) || '—'; c.appendChild(chip);
            if (k.label && k.state){ const s = document.createElement('span'); s.className = 'mc-st'; s.textContent = mcStateLabel(k.state); c.appendChild(s); }
            const pf = document.createElement('span'); pf.textContent = mcPfcText(k); c.appendChild(pf);
            if (k.custom){ const s = document.createElement('span'); s.className = 'mc-n'; s.textContent = '目安'; c.appendChild(s); }
            const kc = document.createElement('span'); kc.className = 'mc-pfc'; kc.textContent = k.kcal + 'kcal'; c.appendChild(kc);
            c.onclick = () => mcSelect(k);
            body.appendChild(c);
          }
          d.appendChild(body);
        } else if (body){ body.style.display = open ? '' : 'none'; }
      };
      d.appendChild(h);
      el.appendChild(d);
    }
  }
}
function mcFill(){
  if (!mcSel) return;
  const gEl = document.getElementById('mealG');
  const gv = gEl ? parseFloat(gEl.value) : NaN;
  const gram = isFinite(gv) && gv > 0 ? gv : 100;
  const r1 = v => (Math.round(v * gram / 10) / 10).toString();
  const set = (id, v) => { const e = document.getElementById(id); if (e) e.value = v; };
  set('mealP', r1(mcSel.p)); set('mealF', r1(mcSel.f)); set('mealC', r1(mcSel.c));
  /* kcal欄にも辞書kcalのグラム換算値を自動値として入れる（手入力の印は消す。v381） */
  const kEl = document.getElementById('mealKcal');
  if (kEl) { kEl.value = String(Math.round(mcSel.kcal * gram / 100)); kEl.dataset.manual = ''; }
}
function mcSelect(k){
  const nameEl = document.getElementById('mealName');
  const gEl = document.getElementById('mealG');
  mcSel = { fn: k.dispName, kcal: k.kcal, p: k.p, f: k.f, c: k.c };
  mcLinked = true;
  if (nameEl) nameEl.value = k.dispName;
  if (gEl && !gEl.value) gEl.value = '100';
  mcFill();
  const el = document.getElementById('mealCand');
  if (el) el.innerHTML = '';
}
document.addEventListener('input', e => {
  const t = e.target;
  if (!t || !t.id) return;
  if (t.id === 'mealName'){
    if (mcSel && t.value !== mcSel.fn){ mcSel = null; mcLinked = false; }
    const q = t.value.trim();
    if (!q){ const el = document.getElementById('mealCand'); if (el) el.innerHTML = ''; return; }
    mcRenderForQuery(q);
  } else if (t.id === 'mealG'){
    if (mcLinked && t.value !== '') mcFill(); /* グラムを空にしても連動は切らない（v403）。空の間はkcal・PFCをそのまま置き、入れ直したら計算し直す。空のまま追加・記録すれば表示中の値が品目の値になる */
  } else if (t.id === 'mealKcal'){
    t.dataset.manual = '1'; /* 手入力kcalの印（上書き確認はこの時だけ出す） */
    if (mcLinked) mcLinked = false; /* kcalを手直ししたら連動を切る */
  } else if (t.id === 'mealP' || t.id === 'mealF' || t.id === 'mealC'){
    if (mcLinked) mcLinked = false; /* PFCを手直ししたら連動を切る（手で入れた値を守る） */
  }
});
(function mcStyle(){
  const st = document.createElement('style');
  st.textContent =
    '#mealCand{margin:2px 0 4px;}' +
    '.mc-flat,.mc-phead{display:flex;align-items:center;gap:8px;width:100%;background:rgba(255,255,255,.03);border:1px solid #2a2a2c;border-radius:3px;color:#ece8dd;font-size:14px;text-align:left;padding:8px 12px;margin-bottom:6px;cursor:pointer;}' +
    '.mc-parent{border:1px solid #2a2a2c;border-radius:3px;margin-bottom:6px;overflow:hidden;background:rgba(255,255,255,.02);}' +
    '.mc-phead{border:none;margin:0;background:none;border-radius:0;}' +
    '.mc-nm{flex:1;min-width:0;}' +
    '.mc-chev{color:#c9a96a;font-weight:700;transition:transform .2s;}' +
    '.mc-parent.open .mc-chev{transform:rotate(90deg);}' +
    '.mc-n{font-size:11px;color:#b8b2a2;border:1px solid #2a2a2c;border-radius:3px;padding:1px 7px;flex:none;}' +
    '.mc-st{flex:none;font-size:11px;color:#c9a96a;border:1px solid rgba(201,169,106,.5);border-radius:3px;padding:1px 7px;}' +
    '.mc-pfc{margin-left:auto;font-size:11px;color:#b8b2a2;flex:none;}' +
    '.mc-child{display:flex;align-items:center;gap:8px;width:100%;background:none;border:none;border-top:1px solid #2a2a2c;color:#ece8dd;font-size:14px;text-align:left;padding:8px 12px 8px 20px;cursor:pointer;}' +
    '.mc-chip{flex:none;font-size:12px;font-weight:700;color:#c9a96a;width:64px;}' +
    '.mc-chip.wide{width:auto;}' +
    '.mc-hist{display:flex;align-items:stretch;width:100%;background:rgba(255,255,255,.03);border:1px solid #2a2a2c;border-radius:3px;margin-bottom:6px;overflow:hidden;}' +
    '.mc-hpick{flex:1;min-width:0;background:none;border:none;color:#ece8dd;text-align:left;padding:8px 4px 8px 12px;cursor:pointer;font-family:inherit;}' +
    '.mc-hl1{display:flex;align-items:center;gap:8px;font-size:14px;letter-spacing:.02em;}' +
    '.mc-htag{flex:none;font-size:11px;color:#c9a96a;border:1px solid rgba(201,169,106,.5);border-radius:3px;padding:1px 7px;letter-spacing:.08em;}' +
    '.mc-hnm{white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}' +
    '.mc-hl2{font-size:11px;color:#b8b2a2;margin-top:3px;letter-spacing:.02em;line-height:1.5;}' +
    '.mc-hdel{flex:none;width:44px;background:none;border:none;border-left:1px solid #2a2a2c;color:#e5484d;font-size:16px;cursor:pointer;font-family:inherit;}';
  document.head.appendChild(st);
})();

window.PPLTest.mcSearch = mcSearch; /* 診断用：推定品目が食品候補に混ざらないことの確認（v380） */
window.PPLTest.mcHistSearch = mcHistSearch; /* 診断用：過去品目候補（v393） */
window.PPLTest.mcHistKey = mcHistKey;
window.PPLTest.mcHistSelect = mcHistSelect;
window.PPLTest.mcHistHide = mcHistHide;
