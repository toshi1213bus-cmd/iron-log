/* extras-common.js：共通部品（トースト・ダイアログ・ヘルプ・データ使用量）
   旧extras.jsをv445で8分割したもの。読み込み順（index.htmlの並び）を変えないこと。
   全ファイルで同じ全体スコープを共有するので、新しい宣言名は既存とぶつからないかgrepで確認すること。 */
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
const pad = pad2, dstr = toDateStr, fmtD = formatDate; /* index.html の共通関数 */

/* ===== アコーディオン開閉（v494：アニメーション廃止、タップで即表示） ===== */
window.accAnim = function (body, open, applyOpen, applyClosed) {
  if (open && applyOpen) applyOpen();
  if (!open && applyClosed) applyClosed();
};
window.accCloneClose = function () {}; /* 複製で縮ませる動きも廃止（v494） */

/* ===== トースト / 確認ダイアログ ===== */
const toastEl = document.createElement('div');
toastEl.id = 'toast';
toastEl.setAttribute('role', 'status');
toastEl.setAttribute('aria-live', 'polite');
document.body.appendChild(toastEl);
let toastTimer;
/* キーボードが出ている間はトーストをその上へ逃がす（v455）。
   配置は上から名前入力欄→トースト→キーボード。fixed の bottom はレイアウト
   ビューポート基準なので、そのままだとキーボードの裏に隠れて押せなくなる */
function toastFollowKeyboard() {
  const vv = window.visualViewport;
  if (!vv) return;
  const kb = Math.max(0, window.innerHeight - vv.height - vv.offsetTop);
  toastEl.style.bottom = kb > 80 ? (kb + 12) + 'px' : '';
}
if (window.visualViewport) {
  window.visualViewport.addEventListener('resize', toastFollowKeyboard);
  window.visualViewport.addEventListener('scroll', toastFollowKeyboard);
}
window.addEventListener('resize', toastFollowKeyboard);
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
    toastEl.classList.remove('show', 'undoable', 'undo-two');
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
  btn.textContent = (cur.label || '元に戻す') + ' (' + Math.max(1, Math.ceil((cur.endAt - Date.now()) / 1000)) + 's)';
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
  toastEl.className = 'show undoable' + (cur.twoLine ? ' undo-two' : ''); /* 2行表示（v453 食事の行き先登録） */
  if (!undoTick) {
    undoTick = setInterval(() => {
      const now = Date.now();
      for (let i = undoQueue.length - 1; i >= 0; i--) if (undoQueue[i].endAt <= now) undoQueue.splice(i, 1);
      const c = undoQueue[undoQueue.length - 1] || null;
      if (c !== undoShown) { paintUndo(); return; }
      if (c && undoBtn) undoBtn.textContent = (c.label || '元に戻す') + ' (' + Math.max(1, Math.ceil((c.endAt - now) / 1000)) + 's)';
    }, 250);
  }
}
window.showUndoToast = function (msg, onUndo, opts) {
  clearTimeout(toastTimer);
  undoQueue.push({ msg: msg, onUndo: onUndo, endAt: Date.now() + UNDO_SEC * 1000,
                   label: opts && opts.label, twoLine: !!(opts && opts.twoLine) });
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

/* チェック付き確認（v449 反映ダイアログ）：msg は ask と同じHTML前提（呼び出し側でescapeHtml）。
   戻り値は取りやめ null／チェックOFFで更新 false／チェックONで更新 true。
   初期フォーカスはキャンセル側、背景タップ・Escape（modal._close(false)経由）は取りやめ */
function askReflect(msg) {
  return new Promise(resolve => {
    const o = document.createElement('div');
    o.id = 'modal';
    o.setAttribute('role', 'dialog');
    o.setAttribute('aria-modal', 'true');
    o.setAttribute('aria-label', '更新の確認');
    o.innerHTML = '<div class="modal-box mf-reflect-box">' + msg +
      '<label class="mf-reflect-check"><input type="checkbox" id="mfReflectOn">過去の記録・セット・Myレシピにも反映する</label>' +
      '<div class="mf-reflect-note">チェックしないとMy辞書だけが更新され、過去の記録はそのまま残ります。これからの記録には新しい成分が使われます</div>' +
      '<div class="mf-reflect-warn" hidden>反映すると、それらの名前・成分と合計kcalも変わります</div>' +
      '<div class="modal-actions">' +
      '<button type="button" data-v="cancel">キャンセル</button>' +
      '<button type="button" data-v="ok" class="modal-danger">更新する</button></div></div>';
    let done = false;
    o._close = v => { if (done) return; done = true; o.remove(); restoreModalFocus(); resolve(v === 'ok' ? !!o.querySelector('#mfReflectOn').checked : null); };
    o.addEventListener('change', e => {
      if (e.target && e.target.id === 'mfReflectOn') {
        const w = o.querySelector('.mf-reflect-warn');
        if (w) w.hidden = !e.target.checked;
      }
    });
    o.addEventListener('click', e => {
      const b = e.target.closest('button');
      if (b) o._close(b.dataset.v);
      else if (e.target === o) o._close(null);
    });
    document.body.appendChild(o);
    focusModal(o, '[data-v="cancel"]');
  });
}
window.askReflect = askReflect;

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
const dayLabel = t => t === 'SHOULDER' ? 'Shoulder & Arms' : (isOtherType(t) ? 'Other' : t);
const dayLabelBr = t => t === 'SHOULDER' ? 'Shoulder<br>& Arms' : (isOtherType(t) ? 'Other' : t);

/* ===== 部位分類の選択モーダル（履歴・日付シート共通。ブラウザ標準の <select> は使わない）
   確認ダイアログ（#modal）と同じ黒×金。現在の部位は金文字＋チェック。タップで即反映して閉じる／キャンセル・背景タップで閉じる ===== */
window.pickPpl = function (d) {
  if (document.getElementById('pplPicker')) return; /* 二重表示しない */
  const cur = pplOf(d);
  /* 選択肢は使う分割の日のみ（記録は使う分割が正）。ただし別の種類がすでに付いている日は、
     現在の種類も末尾に並べて表示を落とさない（タップしても現在と同じ種類なので保存は走らず、記録データは変えない） */
  /* v592：「出さない」オンでは今日・未来日の選択肢から Other を外す。過去日は付け替えのため残し、
     既に Other が付いている日は現在の種類として並べて表示を落とさない */
  const opts = (otherHideOn(splitId) && d >= todayStr() && !isOtherType(cur) ? visibleDaysOf(splitId) : splitDef().days).slice();
  const curIsOther = isOtherType(cur);
  if (opts.indexOf(cur) < 0 && !curIsOther) opts.push(cur); /* Other は表示が同じなので、使う分割の Other 1つに寄せる（過去分・他分割分を勝手に移さない） */
  const o = document.createElement('div');
  o.id = 'pplPicker';
  o.setAttribute('role', 'dialog');
  o.setAttribute('aria-modal', 'true');
  o.innerHTML = '<div class="modal-box"><p>部位を選択</p><div class="pk-list">' +
    opts.map(t => { const isCur = t === cur || (curIsOther && isOtherType(t)); return '<button type="button" class="pk-opt' + (isCur ? ' cur' : '') + '" data-v="' + t + '"' +
      (isCur ? ' aria-current="true"' : '') + '>' + dayLabel(t) + '</button>'; }).join('') +
    '</div><div class="modal-actions"><button type="button" data-v="">キャンセル</button></div></div>';
  o.addEventListener('click', e => {
    const b = e.target.closest('button');
    if (!b && e.target !== o) return;
    const v = b ? b.dataset.v : '';
    o.remove(); restoreModalFocus();
    if (v && v !== cur && !(curIsOther && isOtherType(v))) updateDayPpl(d, v); /* 変えたときだけ保存して再描画。Other同士では所属を移さない */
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

/* ===== データ使用量（「設定」タブ：約◯KB）
   このアプリのキー（simple_ ＝記録・有酸素・部位・メニュー・復元前の控え など ／ iron_ ＝最終バックアップ日・達成表示の既読など）だけを、
   保存の窓口の控えから数える（v532：IndexedDB移行で目安5MBの表記と容量警告を廃止）。
   文字を2バイト（UTF-16）で数えるため、（キー名＋中身）の文字数×2 を使う ===== */
const USAGE_PREFIXES = ['simple_', 'iron_'];
function dataUsageBytes() {
  let chars = 0;
  const entries = storeEntries();
  Object.keys(entries).forEach(k => {
    if (!USAGE_PREFIXES.some(p => k.indexOf(p) === 0)) return;
    const v = entries[k];
    chars += k.length + (v == null ? 0 : String(v).length);
  });
  return chars * 2;
}
let usageQuotaMb = null; /* 容量見込みは一度だけ取得して覚える（v533：描き直しで消えないように） */
let usageQuotaAsked = false;
function paintDataUsage() {
  const el = document.getElementById('dataUsageInfo');
  if (!el) return;
  try {
    const bytes = dataUsageBytes();
    const kb = bytes / 1024;
    const base = 'データ使用量：約' + (kb < 100 ? kb.toFixed(1) : Math.round(kb).toLocaleString()) + 'KB';
    el.textContent = usageQuotaMb ? base + '／端末の容量見込み 約' + usageQuotaMb.toLocaleString() + 'MB' : base;
    if (!usageQuotaAsked && storeMode() === 'idb' && navigator.storage && navigator.storage.estimate) {
      usageQuotaAsked = true;
      navigator.storage.estimate().then(est => {
        if (est && est.quota) {
          usageQuotaMb = Math.round(est.quota / 1024 / 1024);
          paintDataUsage();
        }
      }).catch(() => {});
    }
  } catch (err) {
    el.textContent = 'データ使用量：取得できませんでした';
  }
}
window.paintDataUsage = paintDataUsage; /* index.html の exportData（最終バックアップ日の保存）からも呼ぶ。cardioKcalPerMin の公開は extras-analysis.js（宣言側） */

/* ===== ページ別ヘルプ（v350）：本文はここ1か所だけに持ち、各ページの「ヘルプ」とヘルプ目次が同じ showHelp を呼ぶ ===== */
const HELP_PAGES = {
  start: { title: 'はじめに・ホーム画面に追加', sections: [
    ['ホーム画面に追加', 'ホーム画面に追加すると、アプリのようにアイコンから開けます。<br>Android（Chrome）は右上のメニューから「アプリをインストール」または「ホーム画面に追加」、iPhone（Safari）は共有ボタンから「ホーム画面に追加」を選んでください。'],
    ['ヘルプの場所', '多くのページでは、見出しの隣の「ヘルプ」から説明を開けます。<br>トップページとこのページの説明は、下のヘルプアイコンを開いて目次から開けます。'],
    ['注意', '記録は端末の中だけに保存されます。<br>記録を始める前に、ホーム画面へ追加しておくのがおすすめです。']
  ] },
  top: { title: 'トップ', sections: [
    ['カレンダーの操作', '日付をタップすると、その日の記録が開きます。<br>確認・修正・削除・追加や、休息日・チートデイの付け方は、開いた画面の見出し横の「ヘルプ」にあります。<br>年月をタップすると1週間表示と月表示が切り替わります。'],
    ['カレンダーの印', '金の斜線<span class="cal-help-diag" aria-hidden="true"></span>は、左から筋トレ・有酸素・HIIT・食事・サプリの記録です。<br>記録した分だけ斜線が出ます。<br>『休』は休息日の印です。<br>チートデイはマス全体の赤い☓で示します（凡例には並べていません）。'],
    ['部位の表示', '記録のない今日と未来日のマスには、その日に回ってくる部位名が出ます。<br>凡例の下は部位の回し方で、今日の部位が金色です。<br>A/B Full Bodyでは未来の予定は1日おきで、間の日は部位名が出ません。<br>Otherの日を出さない設定がオンの分割では、Otherは回ってきません。'],
    ['サプリ残量の警告', '残量チェッカーで残り14日分以下になったサプリは、回復量の枠の上に出ます。<br>なくなったサプリも同じ場所に出ます。'],
    ['回復量の円', '部位ごとの回復量を円で出します。<br>円の下は回復までの目安時間で、回復しきると「回復済」になります。<br>枠をタップすると詳細ページが開き、詳しい見方はそのページの「ヘルプ」にあります。<br>見出し横の『根拠』では、睡眠平均と目安の見方が見られます。<br>Otherの日を出さない設定がオンの分割では、Otherの円は出ません。'],
    ['今日の一手', '円の下には「今日の一手」が出ます。<br>今日の部位の回復量が90%以上なら強度は通常、70〜89%なら控えめ、70%未満なら軽めが目安です（例：「PULL 回復100％／強度：通常」）。<br>今日の疲労感が『強い』日は強度を一段下げ、「理由：疲労感（強）」を添えます。<br>今日の部位が70%未満で、次の部位が90%以上回復している時は、「入替候補」として次の部位を添えます。<br>入れ替えて記録すると、飛ばした部位は次回に戻ってきて、その次は入れ替えた部位を飛ばして進みます。'],
    ['今日の一手の注意', '回復量は時刻で進むので、文は日中に変わることがあります。<br>今日すでにトレーニングを記録した日、休息日、今日の部位がOtherの日、記録がまだない部位の日は文を出しません。<br>使っている分割と違う分割を見ている間は、今日の一手を出しません。<br>有酸素やHIITだけを記録した日は、今日の一手を出します。<br>すでに強度が軽めの時は、疲労感が『強い』でもそれ以上下げず、理由も添えません。<br>Full Bodyでは入替候補を出しません。<br>A/B Full Bodyでは、反対側が90%以上回復していれば入替候補を出します。<br>Otherの日を出さない設定がオンの間は、入替候補にOtherは出ません。'],
    ['分割法', '枠をタップすると、表示する分割を切り替えられます。<br>現在の分割は「見る分割」で、記録は使う分割で行います。<br>見る分割が使う分割と違う時は、枠の下に「表示中（記録は○○）」と出ます。'],
    ['今日の部位', '枠をタップすると、トレーニングの記録へ進みます。<br>左右の矢印で、今日の部位を付け替えられます。<br>今日すでにトレーニングを記録した日と、見る分割が使う分割と違う間は、矢印が薄くなって付け替えできません。<br>休息日は大きく「休息日」と出て、下に次に回ってくる部位を添えます。<br>今日のメニューを全部終えると、完遂の朱印が出ます。'],
    ['今日の栄養摂取', '枠をタップすると、食事の記録へ進みます。<br>今日の合計と目標カロリーの比べ方、PFCのバー、奨励水分量の目安が出ます。'],
    ['実TDEE', '実TDEEは昨日までの最大42日の食事と体重の記録から逆算した目安で、記録のない日は平均に入れません。<br>食事平均と体重の流れは直近の記録を重視します。<br>記録が薄い時は維持カロリー推定に少し寄せ、数値が大幅に変わらないよう7日前の実TDEEとも少し混ぜます。<br>食事の平均は、最大42日の中で最初の体重記録日から最後の体重記録日までの記録で出します。<br>800kcal未満の日と、記録した日の真ん中の値の半分未満の日は、部分記録の疑いとして平均から除きます。<br>チートデイも食事記録として入りますが、部分記録の疑いに当たる日は除きます。<br>実TDEEが出るのは、平均に入る食事記録が10日以上、体重記録が10件以上あり、最初の体重記録日から最後の体重記録日までが14日以上ある時です。<br>条件が足りない時は「まだ出せません」と、足りない記録を出します。<br>計算結果が800〜6000kcalの範囲を外れた時は、記録の確認が必要として数字を出しません。'],
    ['実TDEEの根拠', '詳しい計算は見出し横の『根拠』で見られます。<br>『根拠』の中から、計算の起点を区切り直すこともできます。'],
    ['体重・摂取kcal推移', '体重と摂取kcalの流れが出ます。<br>見出し横の矢印で週を送れます。<br>枠をタップすると詳細ページが開き、詳しい見方はそのページの「ヘルプ」にあります。'],
    ['下のアイコン', '分析／プロフィール／カレンダー（トップ）／データ／ヘルプ。<br>真ん中の丸を長押しすると、トレーニングトップと生活管理トップを選べます。'],
    ['注意', '記録は端末の中だけに保存されます。<br>機種変更やブラウザのデータ削除に備えて、データからJSONバックアップを残してください。']
  ] },
  day: { title: 'その日の記録', sections: [
    ['できること', 'その日のトレーニング・有酸素・HIIT・食事・サプリをまとめて確認できます。<br>トレーニング・食事・サプリの行は、タップすると中身が開きます。<br>有酸素とHIITの行は開かず、その場に内容が出ます。<br>「編集」ボタンがあるのはトレーニング・食事・サプリで、有酸素とHIITは削除だけできます。<br>✕を押すと、削除の確認が出ます。<br>消した直後は10秒間「元に戻す」が出ます。<br>下の追加ボタンから、その日の記録を足せます。<br>未来日には追加ボタンは出ません。<br>二段目の部位ボタンを押すと、その日の部位を付け替えられます。'],
    ['休息日', '「休息日として記録」を押すと、その日を休息日として記録できます。<br>休息日にしても部位は進まず、次回も同じ部位から始まります。<br>もう一度押すと取り消せます。<br>トレーニングやHIITの記録がある日は休息日にできません。<br>有酸素だけの日は休息日にできます。'],
    ['チートデイ', '二段目の『チートデイ』を押すと、その日をチートデイとして記録できます。<br>目標カロリーの何倍くらい食べたかを選ぶか、自分で全部記録した日は「印だけ」を選びます。<br>もう一度押すと取り消せます。<br>推定の計算や平均への入り方の詳しくは、食事まとめのヘルプ「チートデイ」にあります。'],
    ['注意', '未来日には休息日とチートデイのボタンは出ません。<br>削除するのは選んだ記録だけで、その日の他の記録は消えません。<br>元に戻せるのは、削除直後の10秒間だけです。']
  ] },
  rec: { title: '回復量', sections: [
    ['できること', 'トップの回復量枠の詳細です。<br>一番遅れてる部位と、ゴリラ全身、部位ごとの前回日・経過時間・目安時間・回復予定が見られます。'],
    ['結論の見方', '結論は、回復途中の部位の中で回復までの目安が一番長い部位を出します。<br>全部の部位に記録がない時は「記録がまだありません」と出ます。<br>未実施の部位があっても、記録のある部位が全部回復済なら「記録のある部位は、回復済」と出ます。<br>全部の部位に記録があって回復済なら「全部位、回復済」と出ます。'],
    ['操作方法', '「正面」「背面」でゴリラの向きを切り替えます。<br>ゴリラの部位をタップしても内訳は開かず、選んだ部位が切り替わるだけです。<br>部位の行をタップすると内訳が開きます。<br>効く部位が設定された種目がない行は、タップしても内訳が開きません。<br>戻るのは下の金の丸か、戻る操作です。'],
    ['回復量の計算', '回復量は、前回その部位を鍛えた日からの経過時間と、部位ごとの目安時間から出した割合です。<br>前回実施日の21時を起点にしています。<br>目安時間は、実施日から今日までの睡眠平均で少し伸び縮みします。<br>平均6時間未満だと長く、6時間以上7時間未満だと変わらず、7時間以上だと短く見ます。<br>睡眠記録がない時は時間のみで計算します。<br>睡眠平均は、実施日から今日までのうち睡眠記録のある日だけを平均します。<br>平均5時間未満では目安を1.2倍、5時間以上6時間未満では1.1倍にします。<br>平均7時間以上8時間未満では目安を0.95倍、8時間以上では0.9倍にします。'],
    ['目安の見方', '部位ごとの目安は、その日の目安時間に係数を掛けたものです。<br>疲労感は回復量の計算には入れません。<br>記録がまだない部位は「未実施」と出ます。<br>睡眠平均と目安の見方は、トップの回復量の見出し横の『根拠』でも見られます。<br>内訳は、記録がある部位では前回実施日の種目から出します。<br>未実施の部位では、メニューに登録した種目から出します。<br>効く部位が設定されていない種目は、内訳に入りません。<br>同じ部位に複数の種目がある時は、一番大きい係数を使います。'],
    ['注意', '回復量は時刻で進むので、日中に数字が変わることがあります。<br>あくまで目安なので、体調や疲労感を優先してください。']
  ] },
  graph: { title: '体重・摂取kcal推移', sections: [
    ['できること', '目標体重までの進捗、体重の傾き、摂取kcalの日別の棒が見られます。<br>推移は今日を含めず、昨日までの記録で出します。<br>体重記録がある時は、表示期間は最大42日の中で最初の体重記録日から最後の体重記録日までです。<br>体重記録がない時は、昨日までの最大42日の摂取kcalだけが出ます。'],
    ['操作方法', '見るだけのページです。<br>戻るのは下の金の丸か、戻る操作です。<br>計算の起点を区切り直す時は、実TDEEの『根拠』の中からできます。'],
    ['数字の見方', '体重の点は実測、線は全体の傾きです。<br>1日の上下ではなく、この傾き（週あたり何kg）で見ます。<br>摂取kcalの棒は日別の摂取量で、赤い破線が目標kcalです。<br>薄い棒は部分記録の疑いで平均から除いた日です。<br>平均は実TDEEと同じ平均（直近を重視し、部分記録の日を除く）で、目標との差も添えます。<br>目標体重までの進捗は開始体重から目標体重までの割合で、今のペースの見込みは、実TDEEの条件を満たして傾きの方向が目標と合っている時だけ出ます。<br>平均kcalは、実TDEEが出せる時にだけ出ます。'],
    ['注意', '記録が薄い時は、出ない項目があります。<br>実TDEEの詳しい計算は、AI分析のヘルプと実TDEEの『根拠』にあります。']
  ] },
  home: { title: '筋トレHOME', sections: [
    ['できること', '今日のメニューと完了状況、前回の記録、PRの有無を確認できます。'],
    ['種目の操作', '種目名をタップすると過去記録が開きます。<br>「入力」でその種目の記録画面へ、「詳細」で種目ごとの推移へ進みます。<br>今日の記録がある種目と入力途中の種目は「続き」から、そのままセットを足したり直したりできます。'],
    ['アップ', '一番上の種目の「アップ」を押すと、その種目の過去最大重量の30％・60％・80％を、10回・5回・3回のセットとして入力画面に出します。<br>重量は10kg単位に丸め、0kgになる軽い種目だけ1kg単位に丸めます。<br>アップは記録として保存されず、保存ボタンも押せません。<br>終わったら「キャンセル」で通常の入力に戻ります。<br>過去最大重量の記録がない時は「アップ」を押せません。<br>今日すでに記録した種目や入力途中の種目が一番上にある時は、「アップ」が出ません。<br>入力途中の下書きがある時に「アップ」を押すと、下書きを破棄するか確認が出ます。'],
    ['メニューと部位', 'メニューの編集は右上の「編集」から行います。<br>部位の切り替えはメニュー上部のボタンです。<br>部位は記録するたびに、次の部位へ進みます。<br>休んだ日は進みません。<br>編集ページの上部で、分割ごとにOtherの日を出さなくできます。<br>Otherの記録と登録した種目は消えず、オフに戻すとそのまま戻ります。'],
    ['自重種目の計算', '総負荷量は重量×回数の合計です。<br>種目詳細で★を付けた自重種目は、入力した加重分にその日以前で一番新しい体重を足した重さ（自重だけなら体重そのもの）で、総負荷量・部位別負荷量・推定1RM・PR・スコア・調子ラベルまで全部計算します。<br>表示と計算の食い違いをなくし、実際に挙げている重さで見るためです。<br>腕立てのように実負荷が体重より軽い種目も、係数は付けず全部体重分で数えます。<br>入力と記録自体は変わっていません（自重は0、加重は足した分だけ入力）。'],
    ['過去の数字と体重', '過去の記録も同じ式で計算し直すので、★の付け外しや体重記録の修正・削除で過去を含む全ての数字が変わります。<br>減量で体重が落ちると同じ回数でも負荷量や推定1RMは下がり、調子ラベルが反転することもあります。<br>体重記録が始まる前の日は加重分だけの計算になり、記録が始まった所で段差が出ます。<br>古い体重記録しかない日は、その値をそのまま使い続けます。'],
    ['0kgの種目', '★を付けていない0kgの種目は今までどおり0kgとして数えますが、セット数には数えます。'],
    ['注意', '使っていない分割を見ている間は、記録の入口（入力・続き・アップ）は出ません。<br>過去日の記録の修正・削除は、トップのカレンダーで日付をタップしてください。']
  ] },
  workout: { title: 'トレーニング記録', sections: [
    ['できること', '種目ごとに重量と回数をセット単位で記録できます。<br>インターバルタイマーも使えます。'],
    ['操作方法', 'ホームで種目を選ぶと、名前と前回のセットが入ります。<br>種目名を直接打って保存すると、メニューにも登録されます。<br>「セット追加」で行を増やし、「保存」で記録します。<br>入力途中でアプリを閉じても下書きとして残ります。<br>次に開いた時はトップから始まります。<br>ホームの「続き」から入力途中の種目に戻れます。<br>保存かキャンセルをすると下書きは消えます。'],
    ['総負荷量', '総負荷量は重量×回数の合計で、どの画面でも同じ計算です。<br>★を付けた自重種目は加重分にその日の体重を足した重さで計算し、入力は今までどおり自重0・加重は足した分だけです。'],
    ['推定1RMと目標', '推定1RMは、1回だけ挙げられる重さの目安です。<br>自重種目も体重込みで出ます。<br>種目詳細の目標も体重込みの重さで見ます。<br>以前に加重分のつもりで入れた目標は自動では書き換えないので、必要なら入れ直してください。<br>ダンベル種目の目標は片側分で入れ、表示は合計で見ます。'],
    ['ダンベル種目', 'ダンベルは片側（1個）の重さで記録します。<br>種目詳細で★を付けたダンベル種目は、入力した片側分の重さを2倍換算して、総負荷量・部位別負荷量・推定1RM・PR・スコアまで全部計算します。<br>表示は「40kg × 8回（片側20kg）」の形です。<br>実際に挙げている重さで見るためで、入力と記録自体は変わっていません。<br>合計で記録している種目は★を付けないでください。<br>片手で左右やる種目も、回数は片側の回数で記録してください。'],
    ['注意', '履歴は閲覧専用です。<br>今日の記録はホームの「続き」から足せます。<br>過去日の記録の修正・削除は、トップのカレンダーで日付をタップしてください。']
  ] },
  cardio: { title: '有酸素', sections: [
    ['できること', 'ウォーク／ラン／バイク／その他の時間と、HIITタイマーを記録できます。'],
    ['操作方法', '種類を選んで分数を入れ、「保存」で記録します。<br>HIITは下の「HIITタイマー」で、プリセットか運動・休憩・ラウンドを設定してスタートします。<br>スタートすると全画面のタイマーが開きます。<br>動きの名前を入れると、運動中に大きく表示します（空欄でも使えます）。<br>HIITは最後まで終えた時だけ記録されます。<br>途中で停止したり戻る操作をしたりすると、その分は記録されません。<br>一時停止と再開はできます。'],
    ['数字の見方', '消費kcalは低めの目安です。<br>種類ごとの強さと最新の体重から計算します。<br>HIITはkcalに換算せず、有酸素の合計にも混ぜません。<br>HIITの記録に残るのは、日付と名前、運動・休憩・ラウンドの設定だけです。<br>動きの名前や実際の分数、消費kcalは記録に残りません。'],
    ['注意', '記録の修正・削除は、トップのカレンダーで日付をタップしてください。']
  ] },
  summary: { title: '筋トレまとめ', sections: [
    ['できること', '週間／月間のトレ回数・総負荷量・有酸素の合計と、前週・前月との差を確認できます。'],
    ['操作方法', '上部で週間と月間を切り替えます。<br>推移グラフは指標（トレ回数／有酸素／総負荷量）と期間を切り替えられ、点をタップするとその週・月の数字が出ます。'],
    ['週と差', '週は月曜始まりです。<br>差は「+1日」「-400kg」の形で出します。'],
    ['効く部位', '部位別セット数の帯は、効率よく伸びる範囲の目安です。<br>週4セット未満は少なめ、4〜10セットは効率高、10超〜18セットは効率中、18セット超は効率低と出ます。<br>月間は4倍で見ます。<br>筋肉は週4セットほどから育ち始めます。<br>セットを増やすほど伸びますが、1セットあたりの伸びは小さくなります。<br>18セットを超えても伸びは止まりません。<br>効率が下がるだけです。<br>根拠は2025年のメタ回帰（67研究・2,058人）です。<br>間接的に効くセットを0.5と数える方式が、最もよく当てはまりました。<br>このアプリは係数1.0＝主に効く部位、0.5＝半分くらい、0.3＝少し効くで数えています。<br>研究のセットは、限界近くまで追い込んだものが中心です。<br>このアプリは追い込み具合を見ていないため、軽いセットが多いと刺激は目安より小さくなります。<br>名前から出した候補は、承認するまで部位別の集計に入りません。<br>未分類の一覧か、種目詳細の「効く部位」で承認できます。'],
    ['月間と部位別負荷量', '月間の部位別行の週平均は直近4週の有効セット数の週平均です。<br>4週前比は、係数1.0の種目ごとに、直近14日以内の最新記録と、その28日以上前で一番新しい記録を比べます。<br>推定1RMが出る種目は推定1RMで比べ、出ない種目は推移用の数字で比べます。<br>4週前比は、対象種目の伸びの真ん中の値です。<br>比べる記録が足りない部位は4週前比を出しません。<br>部位別負荷量も、★を付けた自重種目は体重込みの重さで数えます。'],
    ['注意', 'その分割を使い始めた日以降で集計するのは、トレ回数・総負荷量と「今週／今月のセット数」です。<br>効く部位の集計・推移・有酸素は全期間の記録で集計します。']
  ] },
  mealHome: { title: '食事HOME・入力ハブ', sections: [
    ['できること', '体重・睡眠・疲労感の入力と、食事／サプリのセット記録、Myレシピの記録ができます。'],
    ['操作方法', '体重と睡眠は数字を入れて「記録」を押します。<br>日付は矢印で前後に動かせます。<br>上のタブで食事セット一覧・Myレシピ一覧・サプリセット一覧を切り替えられ、選んだタブは覚えています。<br>一覧の下には今日と昨日の履歴が出ます。<br>食事セット／サプリセットは「記録」で今日の分として記録できます。<br>Myレシピは「記録」を押すと開くので、食べた量をグラムで入れて記録します。<br>昨日の食事履歴では、日付の行の「記録」でその日の分を全部、枠の行の「記録」でその枠だけを今日へ追加できます。<br>今日の記録は上書きされず、末尾に追加されます。<br>チート推定の枠はコピーされません。<br>今日の食事が30枠を超える時はコピーできません。<br>サプリ履歴でも、昨日の分を同じように今日へ追加できます。<br>今日のサプリが30枠を超える時はコピーできません。'],
    ['数字の見方', '睡眠は回復量の目安時間に反映されます。<br>実施日から今日までの平均が6時間未満だと目安が長くなり、6時間以上7時間未満だと変わらず、7時間以上だと短くなります。<br>疲労感は計算に入れず、今日が『強い』日はトップの回復量の下の「今日の一手」で強度を一段下げます。'],
    ['注意', '食事セットとMyレシピの登録・編集は食事ページから、サプリセットの登録・編集はサプリページ上部の「セット登録」から行います。']
  ] },
  meals: { title: '食事記録', sections: [
    ['食事記録でできること', '食品名の候補（My辞書・過去の記録・公式辞書524品目）から選ぶか、手入力で食事を記録できます。<br>セット登録とMyレシピもここです。'],
    ['行き先ボタン', '食品は「食品追加」で下に集めて、最後に「個別記録」「セット登録」「Myレシピ登録」のどれか1つを押すと、その行き先に登録されます。<br>食品が1つだけなら、フォームに入れたまま行き先ボタンを押しても登録できます。<br>登録すると、その行き先の一覧が開いて入ったことが確認できます。<br>行き先を押し間違えたら、直後に出る「取り消して戻す」を押すと登録が取り消され、食品が追加リストに戻るので押し直せます。'],
    ['一覧と名前', 'セット一覧・Myレシピ一覧・履歴は見出しをタップすると開閉できます。<br>セットとMyレシピの名前は、登録後に開く一覧の名前入力枠で付けられます。<br>食事セットの名前は4文字までです。<br>Myレシピの名前は10文字までで、同じ名前は付けられません。<br>名前は、一覧で名前をタップすると直せます。<br>セットとMyレシピは、一覧の行の「編集」から中身を直せます。<br>編集は上の入力フォームで行い、「更新」で保存し、「キャンセル」で変更を取りやめます。<br>セットとMyレシピは、一覧の行の✕から削除できます。<br>削除する時は確認が出ます。<br>セットやMyレシピを直したり消したりしても、過去の記録は変わりません。'],
    ['候補の3種類', '食品名を打つと候補が出ます。<br>「My辞書」と付いた候補はMy辞書の食品で、履歴や公式辞書の候補より上に出ます。<br>「履歴」と付いた候補は過去に記録した品目で、選ぶと記録した時のグラム・kcal・PFCがそのまま入ります。<br>履歴候補の右の✕を押すと候補から外れますが、過去の記録は消えません。<br>同じ品目をまた記録すると候補に戻ります。<br>公式辞書の候補を選ぶとkcalとPFCが入ります。<br>公式辞書の食品はPFCだけ手で直せます（袋の表示に寄せる時など）。'],
    ['グラムを変えた時', '100gあたりで登録した食品と公式辞書の食品は、グラムを変えると成分もその量に合わせて計算し直します。<br>公式辞書で手直ししたPFCもグラムに合わせて計算し直し、kcalはPFCから計算し直して、微量栄養素は辞書の値のまま残ります。<br>1回分で登録した食品と履歴の候補は、グラムを変えても成分は変わりません。<br>品目を直す時も、グラムを変えるとkcalとPFCはその量に合わせて計算し直します。'],
    ['手入力', '手入力では、kcalだけでも記録できます。<br>PFCは分かる分だけ入れてください（空欄は未入力として扱い、0にはしません）。<br>PFCが全部入っていてkcalが空なら自動計算します（P×4・F×9・C×4）。<br>kcalを手で入れた場合はその値を優先し、PFCから計算したkcalが入力したkcalを超えた時だけ、上書きするか確認します。<br>グラムは空でも記録できます。<br>食品名が公式辞書の表示名と完全に同じで、グラムとPFCが全部入っている時は、手入力でも微量栄養素に公式辞書の値が入ります。<br>グラムかPFCが欠けている時は、名前が同じでも微量栄養素には入りません。<br>食品名は60文字までです。'],
    ['直す時', '品目行をタップすると入力欄に読み込まれてPFCなどを直せます。<br>「変更を反映」でその品目だけ差し替わるので、kcalだけ記録した品目も後からPFCを埋められます。<br>記録枠の編集では、反映した後に「更新」を押すと保存されます。<br>My辞書の候補は、名前・kcal・PFCのどれかを手で直すとつながりが外れます。<br>グラムだけを変えても、My辞書とのつながりは外れません。<br>公式辞書の候補は、名前かkcalを手で直すと連動が外れます。<br>公式辞書の候補は、PFCだけなら手で直しても連動が残ります。<br>記録済みの品目や、セット・Myレシピの中の品目は、名前・グラム・kcal・PFCのどれかが変わるとMy辞書とのつながりが外れます。'],
    ['Myレシピの登録', 'Myレシピ登録の時は、食べた分ではなく材料の全部の量で入れてください。<br>材料の総量を集めて「Myレシピ登録」を押すと、材料の合計グラムの確認が出て、そのまま一覧に入って登録できます。'],
    ['名前と完成後の総量', '名前は一覧で名前をタップすると入力枠になり、離れると保存されます（10文字まで）。<br>行をタップして開くと完成後の総量を入れて「保存」できます。<br>保存すると閉じて、名前の横に完成後の総量が出ます。<br>完成後の総量は任意で、空にすると材料の合計で100gあたりに換算します。<br>名前も完成後の総量も空のままでも、ホームのMyレシピ一覧から食べた量をグラムで入れて記録できます。'],
    ['登録の条件と固定', '材料のPFCとグラムが全部そろっていないと登録できません。<br>家族分の材料の総量で登録しておけば、自分の取り分け分だけグラムで記録できます。<br>記録した栄養値はその時点で固定され、後でレシピを直しても過去の記録は変わりません。'],
    ['My辞書', 'よく買う商品は、右上の「My辞書追加」からMy辞書に登録できます。<br>登録した食品は、食品名を打った時に「My辞書」と付いて候補の一番上に出ます。<br>食事ホームの履歴で個別記録を開くと、品目ごとに「My辞書に登録」ボタンも出ます。<br>My辞書には微量栄養素も登録できます。<br>袋の表示をそのまま入れてください。<br>登録した微量栄養素は、候補や履歴から記録した時と、セット・Myレシピの材料にした時に食事まとめへ入ります。<br>単位の選び方や編集の詳しくは、My辞書ページのヘルプにあります。'],
    ['注意', '「目安」と付いた食品は推定値です。<br>Myレシピの材料は、微量栄養素が付いた品目と、公式辞書の表示名と完全に同じ材料が微量栄養素に入ります。<br>どちらも無い材料がある料理は、微量栄養素が一部不明として扱われます。<br>PFC未入力のある日は、PFCの平均やトレ日・休息日の比較には入れません（kcalの平均と実TDEEには入ります）。<br>記録の修正・削除は、トップのカレンダーで日付をタップしてください。']
  ] },
  myFoods: { title: 'My辞書', sections: [
    ['My辞書でできること', 'よく買う商品の名前と成分を登録しておくと、食事の記録やセット・Myレシピの材料で、食品名の候補の一番上に出ます。<br>登録した食品は下の「登録済み」一覧に、よく使う順に並びます。<br>行を開くと単位・成分・使った回数が見られます。'],
    ['履歴からの登録', '食事ホームの履歴で個別記録を開くと、品目ごとに「My辞書に登録」ボタンが出ます。<br>既に同じ名前・同じ成分が登録されている品目は「登録済み」、同じ名前で成分が違う品目は「My辞書を更新」と出ます。<br>履歴から登録・更新した品目はMy辞書とつながり、後でMy辞書を編集した時の反映対象になります。<br>つながるのは、登録・更新の元になった品目だけです。<br>同じ名前の他の過去記録は、自動ではつながりません。<br>登録・更新の途中で名前を変えた時は、元の品目にもつながりません。'],
    ['単位の選び方', '単位はパッケージの成分表示に合わせてください。<br>1個・1杯あたりの表示なら「1回分」、100gあたりの表示なら「100gあたり」です。<br>100gあたりを選ぶとグラム欄は100g固定になります。<br>1回分のグラムは空でも登録できます。'],
    ['PFCと上書き', 'PFCは全部入れてください。<br>kcalが空ならPFCから自動計算します。<br>同じ名前が既にある時は、上書きするか確認が出ます。'],
    ['微量栄養素', 'フォームの下に13種の入力欄があります。<br>袋の表示をそのまま入れてください。<br>単位は成分と同じで、1回分なら1回分の量、100gあたりなら100gあたりの量です。<br>空欄の栄養素は不明として扱い、食事まとめでは一部不明と出ます。<br>0と入れた栄養素は0として確定します。<br>全部空欄のまま登録すると、微量栄養素は登録されません。<br>登録済みの食品には、一覧と候補に「微量」の印が付きます。'],
    ['候補からの記録', '「My辞書」と付いた候補を選ぶと、名前・グラム・成分が入力欄に入ります。<br>100gあたりで登録した食品は、記録する時にグラムを変えると成分もその量に合わせて計算し直します。<br>1回分で登録した食品は、グラムを変えても成分は変わりません。<br>名前やPFC・kcalを手で直すと、その品目はMy辞書とのつながりが外れて手入力扱いになります。'],
    ['名前と成分の編集', '名前をタップすると名前を変更できます。<br>「編集」で成分を直しても、食事の記録はされません。'],
    ['過去への反映', '名前や成分を変えて更新する時は、過去の記録・セット・Myレシピにも反映するか確認が出ます。<br>チェックしないとMy辞書だけが更新され、過去の記録はそのまま残ります。<br>これからの記録には新しい成分が使われます。<br>チェックすると、My辞書から記録した品目の名前・成分と合計kcalも変わります。<br>同名でも手入力で記録した品目は変わりません。'],
    ['削除', '削除しても過去の記録・セット・Myレシピはそのまま残ります。'],
    ['注意', '微量栄養素を登録していない食品でも、食品名が公式辞書の表示名と完全に同じで、グラムとPFCが全部入っている時は、公式辞書の微量栄養素が入ります。<br>My辞書はバックアップの書き出しに含まれます。']
  ] },
  supp: { title: 'サプリ', sections: [
    ['できること', 'サプリの記録とセット登録、残量チェッカーが使えます。'],
    ['サプリの登録', 'サプリ追加で下に集めて、行き先ボタン（個別記録／セット登録）で登録します。<br>名前を入れただけでも行き先ボタンを押せます。<br>グラムはメモ用で、空でも記録できます。<br>名前なしでも、栄養素だけで登録できます。<br>栄養素は食事まとめのゲージに反映されます。<br>サプリ名は60文字までです。'],
    ['一覧と取り消し', 'セット一覧と履歴は畳んであり、登録した先が自動で開きます。<br>セットの名前は一覧の行でつけられます。<br>押し間違えたら、直後に出る「取り消して戻す」で品目が追加リストに戻ります。<br>サプリセットの名前は4文字までです。<br>名前は、一覧で名前をタップすると直せます。<br>セットは、一覧の行の「編集」から中身を直せます。<br>編集は上の入力フォームで行い、「更新」で保存し、「キャンセル」で変更を取りやめます。<br>セットは、一覧の行の✕から削除できます。<br>削除する時は確認が出ます。<br>セットを直したり消したりしても、過去の記録は変わりません。'],
    ['残量チェッカー', '総量と1日分を登録すると、登録した日から1日分ずつ自動で減る目安を表示します。<br>飲んだ記録とは連動しません。<br>残量チェッカーに登録できるのは5件までです。<br>残量チェッカーの名前は10文字までです。<br>登録した行をタップすると、内容を直したり削除したりできます。<br>「登録し直す」を押すと、その日から数え直します。'],
    ['注意', '記録の修正・削除は、トップのカレンダーで日付をタップしてください。']
  ] },
  mealSummary: { title: '食事まとめ', sections: [
    ['できること', '直近28日の記録一覧（食事・休息日・体重・睡眠の日数）と、微量栄養素13種の充足率（今日と直近7日平均の切り替え）、不足している栄養素を補える食品、直近28日のトレ日と休息日の平均kcal・PFCの差を確認できます。'],
    ['記録一覧', '記録一覧は今日を含む28日の記録日数です。<br>食事・体重・睡眠は28日中の日数で、休息日は休息日として記録した日数です。'],
    ['微量栄養素', 'バーは1日の目安量に対する割合です。<br>7日平均は昨日までの7日のうち食事を記録した日だけの平均です。<br>70%未満の栄養素は「不足栄養素」に低い順で出ます。<br>サプリで登録した栄養素も合算します。<br>7日平均は、昨日までの7日に食事記録が3日以上ある時だけ出ます。<br>目安量は身体データの性別で切り替わり、未設定の時は男性の目安量を使います。'],
    ['トレ日と休息日', '直近28日のトレ日と休息日で、平均kcalとPFCの差を確認できます。<br>食事を記録した日だけの平均です。<br>比較の休息日は、休息日として記録して食事も記録した日だけを数えるため、記録一覧の休息日と日数が違うことがあります。<br>記録していない日は、どちらにも入れません。<br>PFC未入力のある日も比較に入れず、除いた日数を表示します。'],
    ['運動消費', '運動消費は、筋トレの記録セット数に休憩込み3分を掛け、MET3.5と最新の体重で換算した推定に、有酸素の消費を足したものです。<br>HIITは含みません。<br>種目や休憩の長さ、強さによって実際の消費は変わるため、あくまで目安で正確な値ではありません。<br>目標カロリーや実TDEEの計算には使っていません。'],
    ['チートデイ', 'たくさん食べた日は、日付をタップした画面の『チートデイ』から、目標カロリーの何倍くらい食べたかを選ぶだけで記録できます。<br>足りない分は「チートミール（推定）」として食事に入ります（P10%・F45%・C45%の配分で、4倍以上は4倍として計算します）。<br>自分で全部記録した日は「印だけ」を選んでください。<br>チートデイはトレ日と休息日の比較と、AI分析の摂取平均から除きます。<br>実TDEEや記録一覧、摂取kcalの推移にはそのまま入ります。<br>もう一度『チートデイ』を押すと、印と推定が一緒に消えます。'],
    ['注意', '手入力の食品は、公式辞書の表示名と完全に同じで、グラムとPFCが全部入っている時だけ微量栄養素に入ります。<br>My辞書に微量栄養素を登録した食品と、その履歴から記録した品目は、その値で入ります。<br>それ以外の手入力食品と、微量栄養素の無い材料を含むMyレシピは、微量栄養素の一部が不明として扱われます。<br>Myレシピは記録時点の数字で合算します。']
  ] },
  profile: { title: 'プロフィール', sections: [
    ['できること', 'レベル・経験値・実績・得意種目と、身体データへの入口があります。<br>レベルに応じて称号が変わります。<br>実績は「継続」「成長」「挑戦」「HIIT」の4分類です。'],
    ['数字の見方', '経験値は記録から自動で計算します（トレ1日、総負荷、PR更新、有酸素で増えます）。<br>★を付けた自重種目の総負荷には体重分が含まれるため、★を付けるとレベルや実績の達成日が遡って変わることがあります。<br>記録自体は変わっていません。<br>称号は、Lv.1「駆け出し」、Lv.3「鍛錬者」、Lv.5「鉄の挑戦者」、Lv.7「筋力の求道者」、Lv.9「鉄人」、Lv.12「鋼の番人」、Lv.15「伝説の鍛錬者」、Lv.20「神話級」です。<br>「継続」は通算トレ日数と連続週の実績です。<br>「成長」は総負荷とPR更新回数の実績です。<br>「挑戦」は種目数と有酸素の日数・分数の実績です。<br>「HIIT」はHIITの累計回数の実績です。<br>達成した実績には達成日が出て、未達成の実績には進み具合が出ます。'],
    ['操作方法', '身体データ（身長・年齢・性別・目標など）は「身体データ」から設定します。<br>目標カロリーと目標PFCの計算に使います。<br>「ゴリラカードを共有」から、今日・今週・今月・累計のカード画像を作って共有できます。'],
    ['注意', 'レベルや実績は記録から計算するだけなので、記録を修正すると数字も変わります。']
  ] },
  ai: { title: 'AI分析', sections: [
    ['できること', '端末内の記録だけから、直近4週程度の結論と根拠4つを自動で作ります。<br>この分析自体は外部AIや通信を使っていません。<br>末尾の「相談文を作る」から、外部のAIへ貼るための相談文も作れます。'],
    ['結論の判定', '回転の切れ目で分けた前半と後半を比べ、体重の平均と総負荷の合計の変化で判定します。<br>全部位（Other含む）が1回ずつそろった所を1回転とし、順番の入れ替えは許します。<br>結論見出しの上のボタンで、分割ごとにOtherを結論の計算からだけ外せます。<br>Otherの日と記録は今まで通り残り、外した日数は根拠に書きます。<br>編集ページでOtherの日を出さない設定がオンの間は、結論からも自動で外れてボタンは出ません。<br>部位を飛ばした回転や同じ部位が重なった回転は未完成として数えず、そのトレ日は合計に入れずに根拠へ日数を書きます。<br>期間が28日に一番近くなる偶数回転を選び、前半と後半は同じ回転数にします。<br>終わりは昨日までに完了した最後の回転の最後の日で、今日と途中の回転は入れません。<br>分割を変えた後は、その分割が有効になった日以降の記録だけを使います。<br>材料の条件（完了した回転が2回以上、期間が18日以上42日以下、最後の完了回転が昨日から7日以内、前半・後半とも体重記録3件以上・トレ日数2日以上、前半の総負荷が0でないこと）を外れたら、結論は出さずに理由を出します。<br>体重は前半と後半の平均差が±0.5kg以内なら横ばい、総負荷は合計の変化が±3％以内なら横ばいとして判定します。<br>窓の決め方が変わったため、同じ記録でも数字が変わることがあります。<br>記録自体は変わっていません。'],
    ['リコンプと目標', '体重が横ばいか緩やかに減っていて総負荷が増えている時はリコンプの兆候と出ます。<br>目標（減量・増量・リコンプ）を設定していると、体重の動きが目標の方向に沿っているかも一言添えます。<br>リコンプの兆候は、総負荷が+3％以上で、体重平均の変化が−1.5kgから+0.5kgの範囲にある時に出ます。'],
    ['総負荷の注意', '総負荷には、★を付けた自重種目の体重分が含まれます。<br>減量で体重が落ちると総負荷も下がって見えることがあるため、その分は割り引いて読んでください。'],
    ['停滞の切り分け', '総負荷が横ばい・低下（前半と比べて+3％以下）の時に出ます。<br>疲労・kcal・刺激不足の3候補に0〜4点を付け、順位だけを出します（同点は疲労、kcal、刺激不足の順）。<br>材料が足りない候補は順位に入れず理由を書きます。<br>判定できる候補が0件か1件の時は、順位を付けず、材料が足りない理由を出します。<br>因果の断定ではなく、次に試す順番の目安です。<br>総負荷が+3％を超えて伸びている時は、切り分け自体を出しません。'],
    ['疲労の点数', '後半の睡眠記録が5件以上（窓の終わりから7日に2件以上）ある時に判定します。<br>睡眠平均7時間以上で0点、6.5〜7時間で1点、6〜6.5時間で2点、6時間未満で3点。<br>前半より平均が0.5時間以上短いと1点上がり、0.5時間以上長いと1点下がります（前半の睡眠記録が5件未満の時は比べません）。<br>疲労感の記録が5件以上あって「強い」が30％以上だと1点、50％以上だとさらに1点上がります。<br>前半より悪化しておらず、疲労感の記録が5件未満か、「強い」が30％未満の時は2点までです。'],
    ['kcalの点数の判定', '後半の期間のうち、部分記録の疑いとチートデイを除いた食事記録が7日以上あって、目標kcalが出せる時に判定します。<br>800kcal未満の日と、記録した日の真ん中の値の半分未満の日は、部分記録の疑いとして平均から外します。<br>チートデイも平均から外します。<br>前半との比較は、前半の期間のうち同じ条件で残った食事記録が7日以上ある時だけ行います。'],
    ['不足の点数', '摂取平均が目標を100kcalを超えて下回ると1点、250kcalを超えて下回ると2点、400kcalを超えて下回ると3点です。<br>不足が前半より100kcal以上悪化すると1点上がり、100kcal以上改善すると1点下がります。<br>前半との比較で増減しても、点数は0〜4点の範囲に収めます。'],
    ['行き過ぎの点数', '摂取平均が目標を100kcalを超えて上回ると1点、250kcalを超えると2点、400kcalを超えると3点です。<br>前半より100kcal以上悪化すると1点上がり、100kcal以上改善すると1点下がります。<br>ただし、行き過ぎに点を付けるのは、減量で体重が横ばい・増の時、リコンプで体重が増えている時、増量で体重が増えていて総負荷が横ばい・低下の時だけです。<br>目標を設定していない時は行き過ぎを判定しません。'],
    ['刺激不足の点数', '前半にセット記録がある時に判定します。<br>週あたりは、前半・後半それぞれの期間の日数で割って出します（頻度の落ちも見るためです）。<br>週あたり総セット数が前半より15％以上減ると3点、5％以上15％未満減ると2点です。<br>5％未満の減少から5％の増加までは1点、5％を超えて増えていれば0点です。<br>後半のセットのうち効く部位が設定された割合が70％以上で、胸・背中・脚・肩腕のどれかが週あたり有効セット数で20％以上減っていると1点上がります。<br>前半が週5セット未満の大筋群は数えません。<br>週あたりセット数が減っていても、1セットあたりの負荷が前半より10％以上上がっている時は1点下がります。'],
    ['舵取りの言い方', '結論が出る時は、今週の舵取りも出ます。<br>一番高い点数が3点以上の候補は、優先として強く言います。<br>一番高い点数が2点の時は、総負荷が3％を超えて下がっていれば切り分けの1位を優先と言い、そうでなければこのまま維持で大丈夫と出し、気になる所を添えます。<br>一番高い点数が1点以下の時は、総負荷が3％を超えて下がっていなければ、このまま維持と言います。<br>材料が足りない候補があっても、3点以上・2点の言い方は弱めません。<br>「判定できる範囲では」は、総負荷が大きく下がっておらず、一番高い点数が1点以下か、判定できる候補がなく、材料不足の候補がある時だけ付けます。<br>総負荷が3％を超えて下がっていて、一番高い点数が1点以下の時は、維持と言わず、体重が増えていればkcalを目標に戻すこと、減っていれば目標まで食べること、横ばいならセット数を増やすより重さか回数を前の水準に戻すことを優先と言います。<br>切り分けの1位と舵取りの優先が違うのは、この一番高い点数が1点以下の時だけです。<br>総負荷が伸びている時は切り分けを出しませんが、舵取りは同じ点数で判定します。'],
    ['トレーニング量の上限', '疲労が優先の時は、睡眠平均が6.5時間以上でも、疲労感の記録が5件以上あって「強い」が30％以上なら、睡眠ではなくトレーニング量を少し落とすか、次回を軽めにすると言います。<br>それ以外の疲労優先では、まず睡眠を戻すと言います。<br>週あたり総セット数が20以上の時はトレーニング量を少し落とし、20未満の時は次回を軽めにするところまで言います。<br>刺激不足が優先の時は、減った大筋群のうち、セットを増やす対象から外れていない群があり、疲労が2点未満なら、その群のセットを少し増やすと言います。<br>それ以外の刺激不足優先では、重さか回数のどちらかを少し上げると言います。<br>減った大筋群の中に、週平均20セット以上の部位がある群は、セットを増やす対象から外します。<br>疲労が2点以上ある時はセットを増やすと言いませんが、重さか回数を少し上げる言い方は止めません。<br>週あたり総セット数が20未満でも、刺激不足が優先ならセットを少し増やすと言うことがあります。'],
    ['PFCの数字', '目標まで食べること・kcalを目標に戻すことが優先の時は、目標に届いていない（超えている）PFCと不足（超過）グラム、不足（超過）の半分まで寄せた1日の合計グラムも結論に出します。<br>PFCが全部そろった日が後半5日未満の時は出しません。'],
    ['根拠の全体', '結論と切り分けの根拠は、回転の切れ目で分けた前半→後半の比較です。<br>根拠のトレーニングには前半と後半の実際の日付を出します。<br>種目の動きは全記録から見ます。<br>実TDEEは昨日までの最大42日で計算します。<br>頭の判定の一言は切り分けの点数と対応しています（結論が出せない時は判定の一言を出さず、数字と不足理由だけ出します）。<br>回転がそろわず期間が決まらない時は、根拠のうち窓を使う3つも数字を出さず理由だけ出します。'],
    ['種目の動き', '種目の動きは、直近4週程度ではなく全記録から見ます。<br>種目ごとに記録日単位でまとめ、直近2〜3回の変化で判定します。<br>推定1RMが出る種目は推定1RMで判定し、最新値と前回比を出します。<br>推定1RMが出ない日は判定から外します。<br>推定1RMが全く出ない種目は、最新日の総回数を出します。<br>★を付けた自重種目の推定1RMには、その日の体重分が含まれます。<br>プラトー、上昇傾向、下降傾向、横ばいの順に、最大5件まで出します。<br>プラトーは、推定1RMなどが直近3回横ばいの時です。<br>記録が1回だけの種目は出しません。<br>判定できる種目がない時は、その旨を出します。'],
    ['大筋群の増減', '大筋群の増減％は、週あたりセット数で比べます。<br>効く部位が設定された割合が70％未満の時は出しません。<br>前半が0セットの群は「—」で、前半が週5セット未満の群も％は出します。'],
    ['PFCの達成率', 'PFCの達成率はPFCが全部そろった日だけの平均で、チートデイは除きます。<br>完全日が5日未満の側は出しません。'],
    ['睡眠と摂取の差', '睡眠の6時間未満の日数は、睡眠記録がある日の中で数えます。<br>摂取平均と目標kcalとの差は、今の目標に対して食べている量の差です。<br>実TDEEと摂取平均との差は、維持カロリーの目安に対して食べている量の差です。<br>この2つの差は意味が違います。'],
    ['実TDEE', '実TDEEは昨日までの最大42日の記録から逆算した目安で、記録のない日は平均に入れません。<br>直近の記録を重視し、記録が薄い時は維持カロリー推定に少し寄せ、7日前の実TDEEとも少し混ぜます。<br>800kcal未満の日と、食事記録の真ん中の値の半分未満の日は、部分記録の疑いとして平均から外します。<br>チートデイの推定分は、実TDEEの食事平均に入ります。<br>計算期間は、昨日までの最大42日の中で、最初の体重記録日から最後の体重記録日までです。'],
    ['目標kcalの自動更新', '自動更新の記録条件は、食事カバー60％以上・体重14件以上・期間14日以上・最新の体重記録が昨日から7日未満です。<br>食事カバーは、部分記録の疑いを除いた食事日数で数えます。<br>この条件だけでは更新されません。<br>実TDEEが出せること、手入力で固定していないこと、更新日が来ていることも必要です。<br>自動目標がまだ始まっていない時は、条件を満たした時点で開始します。<br>更新では、実TDEEに目標の調整を足し引きした行き先へ、最大100kcalまで寄せます。<br>自動目標が始まった後に記録条件を満たさない週は、今の目標を維持します。<br>自動目標が始まった後に目標やペースを変えると、調整幅の差分だけをすぐ目標へ反映します。<br>この差分反映には100kcalの上限がありません。<br>記録条件を満たしていない時でも、調整幅の差分は反映します。<br>実TDEEの見直し日は変わりません。<br>手入力で固定している間は、目標やペースを変えても差分を反映しません。'],
    ['調整幅', '調整を100kcal弱めるのは、減量と増量の時だけです。<br>リコンプは調整が±0kcalのため、弱める対象にはなりません。<br>弱める材料は、リコンプの兆候がある時と、体重の動きが設定ペースの見込みより0.5kg以上速く総負荷が+3％以下の時です。<br>弱めるかどうかは週1回の更新時に決めて、次回更新まで固定します。<br>ただし、目標やペースを変えた時は、その場で判定し直します。<br>停滞の守りは、減量で体重が横ばい・増、または増量で体重が横ばい・減の時に働くことがあります。<br>守りが働くのは、摂取平均が今の目標から150kcal以上離れていて、今の目標が実TDEEより目標の方向にある時だけです。<br>守りが働いても止めるのは、調整を深くする方向だけです。<br>調整を浅くする方向へは寄せることがあります。<br>リコンプでは停滞の守りは働きません。'],
    ['固定と理由', '手入力で固定中は目標を動かしません。<br>自動目標の減量では、目標を基礎代謝より下げません。<br>手入力した目標は、基礎代謝を下回っていてもそのまま使います。<br>自動目標が始まる前の仮の目標も、基礎代謝を下回ることがあります。<br>理由は結論に1文だけ出し、計算は今日の栄養摂取の実TDEEの根拠に出します。<br>身体データで目標カロリーを手入力すると固定され、空欄に戻すと自動に戻ります。'],
    ['相談文', '末尾の「相談文を作る」を押すと、相談したいことを選んで、直近4週程度の結論と根拠をまとめた文を作ります。<br>相談したいことは、「今週の一手」「停滞の原因」「食事と体重」「回復と頻度」「部位バランス」「自分で書く」の6つから選びます。<br>停滞の切り分けが出る時は「停滞の原因」に、それ以外の時は「今週の一手」に「おすすめ」が付きます。<br>選んだ後は、相談文の全文を確認してからコピーや共有を押します。<br>文は端末内で組み立て、コピーや共有を押すまで外へ出ません。<br>送るかどうかは自分で決められます。<br>入っているのは、対象期間・目標・分割名・結論と根拠の全文・相談したいことの文・記録が欠けている日数・答え方の指示です。<br>種目名や推定1RMも入ります。<br>名前・食品名・日ごとの生記録は入りません。<br>「自分で書く」の文は200字までで、保存されません。<br>共有で相手のアプリに文がそのまま入るかは相手次第のため、入らない時はコピーして貼ってください。<br>結論が出せない時は、結論の代わりに出せない理由が入ります。<br>トレーニング・有酸素・HIITの記録が1つもない時は、「相談文を作る」ボタン自体が出ません。'],
    ['注意', '分析は目安です。<br>体調や疲労感を優先してください。']
  ] },
  settings: { title: 'データ（バックアップ・復元）', sections: [
    ['できること', 'CSV出力と、バックアップの出力・復元があります。'],
    ['操作方法', 'CSV出力は、トレーニング／食事／身体データ／有酸素・HIITの記録を、表計算ソフトで開ける表のファイルで書き出します。<br>記録を外で見るためのもので、復元には使えません。<br>単位は、重量と体重がkg、食事の量とPFCがg、エネルギーがkcal、睡眠がh、有酸素が分です。<br>「出力（JSON）」でバックアップファイルを作ります。<br>機種変更の時は、古い端末で「出力（JSON）」をして、新しい端末で「ファイルから復元」を選びます。<br>復元はファイルを選ぶか、JSONを貼り付けて「復元実行」を押します。<br>復元の確認画面で、件数と期間を見て、古いファイルではないか確かめてください。<br>スナップショットは、日付の行の「復元」から戻せます。<br>スナップショットから復元しても、現在の記録は置き換わります。'],
    ['数字の見方', 'スナップショットは端末内の控えで、最大7世代残ります。<br>記録がない日や、前回から内容が変わっていない日は新しく作りません。<br>容量が足りない時は最新1世代だけ残ることがあります。<br>クラウドは使いません。<br>スナップショットは、筋トレか有酸素の記録がある場合に作られます。<br>食事や体重だけの記録では、スナップショットは作られません。<br>同じ日のスナップショットは上書きされません。'],
    ['注意', '記録はブラウザ内に自動保存されますが、ブラウザのデータ削除や端末変更で消えます。<br>JSONバックアップを端末の外にも残してください。<br>復元すると現在の記録は置き換わります。<br>復元前の控えは自動で残りますが、データページからその控えへ戻す入口はまだありません。<br>「出力（JSON）」の下には、最後にバックアップを出力した日が出ます。<br>バックアップがまだない時と、最後の出力から14日以上たった時は赤く知らせます。<br>最終バックアップ日が更新されるのは、JSON出力が完了した時だけです。<br>CSV出力やスナップショットでは、最終バックアップ日は更新されません。']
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
  /* 「はじめに」だけ、注意の下にスポットライト案内の開始ボタンを足し、閉じるは控えめにする（v471） */
  const isStart = key === 'start';
  o.innerHTML = '<div class="modal-box help-box"><div class="help-title">' + p.title + '</div>' +
    p.sections.map(s => '<div class="help-sec"><div class="help-t">' + s[0] + '</div><div class="help-d">' + s[1] + '</div></div>').join('') +
    (isStart ? '<button type="button" class="help-guide-btn">トップの案内を見る ›</button>' : '') +
    '<div class="modal-actions"><button type="button" class="' + (isStart ? 'help-close-sub' : 'modal-danger') + '">閉じる</button></div></div>';
  o.addEventListener('click', e => {
    if (e.target.closest('.help-guide-btn')) {
      /* 案内開始：ヘルプの履歴は戻さず、案内側で履歴を差し替える（history.back と競合させない） */
      o.remove(); helpHist = false; restoreModalFocus();
      if (typeof window.startSpotlight === 'function') window.startSpotlight();
      return;
    }
    if (e.target === o || e.target.closest('button')) closeHelpModal();
  });
  document.body.appendChild(o);
  focusModal(o, isStart ? '.help-guide-btn' : '.modal-actions button', { preventScroll: true }); /* 開いた時は必ず一番上から（v384） */
  const hbox = o.querySelector('.help-box'); if (hbox) hbox.scrollTop = 0;
  if (!helpHist) {
    try {
      history.pushState(Object.assign({}, history.state || {}, { help: 1 }), '');
      helpHist = true;
      helpBackGen = helpGen;
    } catch (e) { /* 履歴が使えない環境では従来モーダルと同じ挙動に落ちる */ }
  }
};

