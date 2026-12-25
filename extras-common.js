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

/* ===== アコーディオン開閉アニメーション共通部品（v484） =====
   開く・閉じるとも200ms。applyOpen で中身を表示状態にし、applyClosed で非表示に戻す。
   動きの途中での逆向きタップにも対応する（現在の高さから続ける） */
window.accAnim = function (body, open, applyOpen, applyClosed) {
  if (!body) { if (open && applyOpen) applyOpen(); if (!open && applyClosed) applyClosed(); return; }
  if (body._accT) { clearTimeout(body._accT); body._accT = null; }
  if (body._accWA) { body._accWA.cancel(); body._accWA = null; }
  const curH = body.offsetHeight;
  const cs = getComputedStyle(body);
  const mt = parseFloat(cs.marginTop) || 0;
  const pad = [parseFloat(cs.paddingTop) || 0, parseFloat(cs.paddingBottom) || 0,
    parseFloat(cs.borderTopWidth) || 0, parseFloat(cs.borderBottomWidth) || 0];
  if (open && applyOpen) applyOpen();
  body.style.display = 'block';
  body.style.overflow = 'hidden';
  body.style.boxSizing = 'border-box';
  body.style.animation = 'none'; /* 元々の出現アニメーションと重ねない（v486） */
  body.style.transition = 'none';
  let targetH = 0, targetMt = 0, targetPad = [0, 0, 0, 0];
  if (!open && !body._accAnimating) {
    /* 閉じる時は測り直さない（閉じ始めの遅れを減らす、v493） */
    const keepFrame0 = pad[2] > 0;
    if (keepFrame0) { targetH = pad[0] + pad[1] + pad[2] + pad[3]; targetMt = mt; targetPad = pad; }
    body.style.display = 'block'; body.style.overflow = 'hidden'; body.style.boxSizing = 'border-box';
    body.style.animation = 'none'; body.style.transition = 'none';
    body.style.height = curH + 'px'; body.style.marginTop = mt + 'px';
    body.style.paddingTop = pad[0] + 'px'; body.style.paddingBottom = pad[1] + 'px';
    body.style.borderTopWidth = pad[2] + 'px'; body.style.borderBottomWidth = pad[3] + 'px';
    void body.offsetHeight;
    body._accAnimating = true;
    const ease0 = 'cubic-bezier(.4,0,.2,1)';
    if (keepFrame0) {
      const fr = { height: targetH + 'px', marginTop: mt + 'px', paddingTop: pad[0] + 'px', paddingBottom: pad[1] + 'px' };
      const zero = { height: (pad[2] + pad[3]) + 'px', marginTop: mt + 'px', paddingTop: '0px', paddingBottom: '0px' };
      const full = { height: curH + 'px', marginTop: mt + 'px', paddingTop: pad[0] + 'px', paddingBottom: pad[1] + 'px' };
      body._accWA = body.animate([Object.assign({}, full, { offset: 0 }), Object.assign({}, fr, { offset: 0.75 }), Object.assign({}, zero, { offset: 1 })], { duration: 200, easing: ease0, fill: 'forwards' });
    } else {
      body.style.transition = ['height','margin-top','padding-top','padding-bottom','border-top-width','border-bottom-width'].map(p => p + ' .2s ' + ease0).join(', ');
      body.style.height = '0px'; body.style.marginTop = '0px';
      body.style.paddingTop = '0px'; body.style.paddingBottom = '0px';
      body.style.borderTopWidth = '0px'; body.style.borderBottomWidth = '0px';
    }
    const finish0 = () => {
      if (!body._accAnimating) return;
      if (body._accT) { clearTimeout(body._accT); body._accT = null; }
      if (body._accWA) { body._accWA.cancel(); body._accWA = null; }
      body._accAnimating = false;
      body.style.transition = ''; body.style.height = ''; body.style.marginTop = '';
      body.style.paddingTop = ''; body.style.paddingBottom = '';
      body.style.borderTopWidth = ''; body.style.borderBottomWidth = '';
      body.style.overflow = ''; body.style.boxSizing = ''; body.style.display = '';
      body.style.animation = '';
      if (applyClosed) applyClosed();
    };
    body._accEnd = e => { if (e.propertyName === 'height') finish0(); };
    body.addEventListener('transitionend', body._accEnd);
    if (body._accWA) body._accWA.onfinish = finish0;
    body._accT = setTimeout(finish0, 280);
    return;
  }
  body.style.height = 'auto';
  body.style.marginTop = '';
  body.style.paddingTop = ''; body.style.paddingBottom = '';
  body.style.borderTopWidth = ''; body.style.borderBottomWidth = '';
  const natH = body.offsetHeight;
  const ncs = getComputedStyle(body);
  const natMt = parseFloat(ncs.marginTop) || 0;
  const natPad = [parseFloat(ncs.paddingTop) || 0, parseFloat(ncs.paddingBottom) || 0,
    parseFloat(ncs.borderTopWidth) || 0, parseFloat(ncs.borderBottomWidth) || 0];
  /* 仕切り線のある中身（セット行・日シートの行）は線と余白を固定し、
     中身だけ仕切り線の下で伸び縮みさせる（v488） */
  const keepFrame = natPad[2] > 0;
  const frameH = natPad[0] + natPad[1] + natPad[2] + natPad[3];
  if (open) { targetH = natH; targetMt = natMt; targetPad = natPad; }
  else if (keepFrame) { targetH = frameH; targetMt = natMt; targetPad = natPad; }
  const startH = body._accAnimating ? curH : (open ? (keepFrame ? frameH : 0) : curH);
  const startMt = body._accAnimating ? mt : (open ? (keepFrame ? natMt : 0) : mt);
  body.style.height = startH + 'px';
  body.style.marginTop = startMt + 'px';
  /* 上下余白・枠線も一緒に縮める（残ると閉まる最後に跳ねる、v486） */
  const startPad = body._accAnimating ? pad : (open ? (keepFrame ? natPad : [0, 0, 0, 0]) : pad);
  body.style.paddingTop = startPad[0] + 'px'; body.style.paddingBottom = startPad[1] + 'px';
  body.style.borderTopWidth = startPad[2] + 'px'; body.style.borderBottomWidth = startPad[3] + 'px';
  void body.offsetHeight;
  body._accAnimating = true;
  const ease = 'cubic-bezier(.4,0,.2,1)'; /* 高さの動きだけ緩やかな型（v486。--ease-b は最初が急すぎてカクつく） */
  if (keepFrame) {
    /* 2段階（v489）：仕切り線が先に出て中身が伸びる／中身が縮んでから線が消える。
       高さは途切れず0⇄自然な高さまで動く */
    const fr = { height: frameH + 'px', marginTop: natMt + 'px', paddingTop: natPad[0] + 'px', paddingBottom: natPad[1] + 'px' };
    const zero = { height: (natPad[2] + natPad[3]) + 'px', marginTop: natMt + 'px', paddingTop: '0px', paddingBottom: '0px' }; /* 上余白は一定（v491。膜の下端と区切りをずらさない） */
    const full = { height: natH + 'px', marginTop: natMt + 'px', paddingTop: natPad[0] + 'px', paddingBottom: natPad[1] + 'px' };
    const frames = open
      ? [Object.assign({}, zero, { offset: 0 }), Object.assign({}, fr, { offset: 0.25 }), Object.assign({}, full, { offset: 1 })]
      : [Object.assign({}, full, { offset: 0 }), Object.assign({}, fr, { offset: 0.75 }), Object.assign({}, zero, { offset: 1 })];
    body.style.height = open ? (natPad[2] + natPad[3]) + 'px' : natH + 'px';
    body._accWA = body.animate(frames, { duration: 200, easing: ease, fill: 'forwards' });
  } else {
    body.style.transition = ['height','margin-top','padding-top','padding-bottom','border-top-width','border-bottom-width'].map(p => p + ' .2s ' + ease).join(', ');
    body.style.height = targetH + 'px';
    body.style.marginTop = targetMt + 'px';
    body.style.paddingTop = targetPad[0] + 'px'; body.style.paddingBottom = targetPad[1] + 'px';
    body.style.borderTopWidth = targetPad[2] + 'px'; body.style.borderBottomWidth = targetPad[3] + 'px';
  }
  const finish = () => {
    if (!body._accAnimating) return;
    if (body._accT) { clearTimeout(body._accT); body._accT = null; }
    body.removeEventListener('transitionend', body._accEnd);
    if (body._accWA) { body._accWA.cancel(); body._accWA = null; }
    body._accAnimating = false;
    body.style.transition = ''; body.style.height = ''; body.style.marginTop = '';
    body.style.paddingTop = ''; body.style.paddingBottom = '';
    body.style.borderTopWidth = ''; body.style.borderBottomWidth = '';
    body.style.overflow = ''; body.style.boxSizing = ''; body.style.display = '';
    body.style.animation = '';
    if (!open && applyClosed) applyClosed();
  };
  body._accEnd = e => { if (e.propertyName === 'height') finish(); };
  body.addEventListener('transitionend', body._accEnd);
  if (body._accWA) body._accWA.onfinish = finish;
  body._accT = setTimeout(finish, 280); /* 終わり判定が来ない時の保険 */
};
/* 再描画で消える中身を複製して縮ませる（排他切り替え・閉じる時） */
window.accCloneClose = function (clone, afterEl, h) {
  if (!clone || !afterEl || !afterEl.parentNode) return;
  clone.removeAttribute('id');
  clone.classList.add('acc-clone');
  clone.setAttribute('aria-hidden', 'true');
  clone.style.pointerEvents = 'none';
  if (h) clone.style.height = h + 'px';
  clone.style.display = 'block';
  afterEl.parentNode.insertBefore(clone, afterEl.nextSibling);
  accAnim(clone, false, null, () => clone.remove());
};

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
  const opts = splitDef().days.slice();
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
window.paintDataUsage = paintDataUsage; /* index.html の exportData（最終バックアップ日の保存）からも呼ぶ。cardioKcalPerMin の公開は extras-analysis.js（宣言側） */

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
    ['数字の見方', '総負荷量は重量×回数の合計で、どの画面でも同じ計算です。推定1RMは、1回だけ挙げられる重さの目安です。ダンベルは片側（1個）の重さで記録し、総負荷量や推定1RMもその重さで計算します。'],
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
    ['数字の見方', '週は月曜始まりです。差は「+1日」「-400kg」の形で出します。部位別のセット数の帯は目安の範囲です。効く部位の数字は、1.0＝主に効く部位、0.5＝半分くらい、0.3＝少し効くという目安です。名前から出した候補は、承認するまで部位別の集計に入りません。未分類の一覧か、種目詳細の「効く部位」で承認できます。月間の部位別行の週平均は直近4週の有効セット数の週平均、4週前比は主に効く種目の推定1RMを4週前と比べた伸びの真ん中の値です。比べる記録が足りない部位は4週前比を出しません。'],
    ['注意', '見ている分割のまとめは、その分割を使い始めた日以降の記録で集計します。']
  ] },
  mealHome: { title: '食事HOME・入力ハブ', sections: [
    ['できること', '体重・睡眠・疲労感の入力と、食事／サプリのセット記録、Myレシピの記録ができます。'],
    ['操作方法', '体重と睡眠は数字を入れて「記録」を押します。日付は矢印で前後に動かせます。「食事セット、Myレシピ一覧」と「サプリセット一覧」は見出しをタップすると開きます。食事側はタブでセット一覧とMyレシピ一覧を切り替えられ、選んだタブは覚えています。食事セット／サプリセットは「記録」で今日の分として記録できます。Myレシピは「記録」を押すと開くので、食べた量をグラムで入れて記録します。'],
    ['数字の見方', '睡眠と疲労感は記録だけして、回復量の計算にはまだ入っていません。'],
    ['注意', '食事セットとMyレシピの登録・編集は食事ページから、サプリセットの登録・編集はサプリページ上部の「セット登録」から行います。']
  ] },
  meals: { title: '食事記録', sections: [
    ['できること', '食品名の候補（My辞書・過去の記録・公式辞書524品目）から選ぶか、手入力で食事を記録できます。セット登録とMyレシピもここです。'],
    ['操作方法', '食品名を打つと候補が出ます。「My辞書」と付いた候補はMy辞書の食品で、履歴や公式辞書の候補より上に出ます。100gあたりで登録した食品はグラムを変えると成分も計算し直し、1回分で登録した食品はグラムを変えても成分は変わりません。名前やPFC・kcalを手で直すとMy辞書とのつながりは外れます。「履歴」と付いた候補は過去に記録した品目で、選ぶと記録した時のグラム・kcal・PFCがそのまま入ります（グラムを変えても計算し直しません）。履歴候補の右の✕を押すと候補から外れますが、過去の記録は消えません。同じ品目をまた記録すると候補に戻ります。公式辞書の候補を選ぶとkcalとPFCが入り、グラムを変えるとその量に合わせて計算し直します。公式辞書の食品はPFCだけ手で直せます（袋の表示に寄せる時など）。直したPFCもグラムに合わせて計算し直し、kcalはPFCから計算し直して、微量栄養素は辞書の値のまま残ります。名前を変えると公式辞書とのつながりは外れて手入力扱いになります。手入力では、kcalだけでも記録できます。PFCは分かる分だけ入れてください（空欄は未入力として扱い、0にはしません）。PFCが全部入っていてkcalが空なら自動計算します（P×4・F×9・C×4）。kcalを手で入れた場合はその値を優先し、PFCから計算したkcalが入力したkcalを超えた時だけ、上書きするか確認します。グラムは空でも記録できます。品目行をタップすると入力欄に読み込まれてPFCなどを直せます。グラムを変えると、kcalとPFCもその量に合わせて計算し直します。「変更を反映」でその品目だけ差し替わるので、kcalだけ記録した品目も後からPFCを埋められます。記録枠の編集では、反映した後に「更新」を押すと保存されます。食品は「食品追加」で下に集めて、最後に「個別記録」「セット登録」「Myレシピ登録」のどれか1つを押すと、その行き先に登録されます。食品が1つだけなら、フォームに入れたまま行き先ボタンを押しても登録できます。登録すると、その行き先の一覧が開いて入ったことが確認できます。行き先を押し間違えたら、直後に出る「取り消して戻す」を押すと登録が取り消され、食品が追加リストに戻るので押し直せます。セット一覧・Myレシピ一覧・履歴は見出しをタップすると開閉できます。セットとMyレシピの名前は、登録後に開く一覧の名前入力枠で付けられます。'],
    ['Myレシピ', '材料の総量を集めて「Myレシピ登録」を押すと、材料の合計グラムの確認が出て、そのまま一覧に入って登録できます。Myレシピ登録の時は、食べた分ではなく材料の全部の量で入れてください。名前は一覧で名前をタップすると入力枠になり、離れると保存されます（10文字まで）。行をタップして開くと完成後の総量を入れて「保存」できます。保存すると閉じて、名前の横に完成後の総量が出ます。完成後の総量は任意で、空にすると材料の合計で100gあたりに換算します。名前も完成後の総量も空のままでも、ホームのMyレシピ一覧から食べた量をグラムで入れて記録できます。材料のPFCとグラムが全部そろっていないと登録できません。家族分の材料の総量で登録しておけば、自分の取り分け分だけグラムで記録できます。記録した栄養値はその時点で固定され、後でレシピを直しても過去の記録は変わりません。'],
    ['My辞書', 'よく買う商品は、右上の「My辞書追加」からMy辞書に登録できます。登録した食品は、食品名を打った時に「My辞書」と付いて候補の一番上に出ます。食事ホームの履歴で個別記録を開くと、品目ごとに「My辞書に登録」ボタンも出ます。My辞書の食品はPFCだけを登録するので、微量栄養素には反映されません。'],
    ['注意', '「目安」と付いた食品は推定値です。手入力の材料を含む料理は、微量栄養素が一部不明として扱われます。PFC未入力のある日は、PFCの平均やトレ日・休息日の比較には入れません（kcalの平均と実TDEEには入ります）。記録の修正・削除は、トップのカレンダーで日付をタップしてください。']
  ] },
  myFoods: { title: 'My辞書', sections: [
    ['できること', 'よく買う商品の名前と成分を登録しておくと、食事の記録やセット・Myレシピの材料で、食品名の候補の一番上に出ます。登録した食品は下の「登録済み」一覧に、よく使う順に並びます。行を開くと単位・成分・使った回数が見られます。食事ホームの履歴で個別記録を開くと、品目ごとに「My辞書に登録」ボタンが出ます。既に同じ名前・同じ成分が登録されている品目は「登録済み」、同じ名前で成分が違う品目は「My辞書を更新」と出ます。履歴から登録・更新した品目はMy辞書とつながり、後でMy辞書を編集した時の反映対象になります。'],
    ['単位の選び方', '単位はパッケージの成分表示に合わせてください。1個・1杯あたりの表示なら「1回分」、100gあたりの表示なら「100gあたり」です。100gあたりを選ぶとグラム欄は100g固定になります。1回分のグラムは空でも登録できます。PFCは全部入れてください。kcalが空ならPFCから自動計算します。同じ名前が既にある時は、上書きするか確認が出ます。'],
    ['候補からの記録', '「My辞書」と付いた候補を選ぶと、名前・グラム・成分が入力欄に入ります。100gあたりで登録した食品は、記録する時にグラムを変えると成分もその量に合わせて計算し直します。1回分で登録した食品は、グラムを変えても成分は変わりません。名前やPFC・kcalを手で直すと、その品目はMy辞書とのつながりが外れて手入力扱いになります。'],
    ['編集・削除', '名前をタップすると名前を変更できます。「編集」で成分を直しても、食事の記録はされません。名前や成分を変えて更新する時は、過去の記録・セット・Myレシピにも反映するか確認が出ます。チェックしないとMy辞書だけが更新され、過去の記録はそのまま残ります。これからの記録には新しい成分が使われます。チェックすると、My辞書から記録した品目の名前・成分と合計kcalも変わります。同名でも手入力で記録した品目は変わりません。削除しても過去の記録・セット・Myレシピはそのまま残ります。'],
    ['注意', 'My辞書の食品はPFCだけを登録するので、微量栄養素には反映されません。My辞書はバックアップの書き出しに含まれます。']
  ] },
  supp: { title: 'サプリ', sections: [
    ['できること', 'サプリの記録とセット登録、残量チェッカーが使えます。'],
    ['操作方法', 'サプリ追加で下に集めて、行き先ボタン（個別記録／セット登録）で登録します。名前を入れただけでも行き先ボタンを押せます。グラムはメモ用で、空でも記録できます。名前なしでも、栄養素だけで登録できます。栄養素は食事まとめのゲージに反映されます。セット一覧と履歴は畳んであり、登録した先が自動で開きます。セットの名前は一覧の行でつけられます。押し間違えたら、直後に出る「取り消して戻す」で品目が追加リストに戻ります。'],
    ['残量チェッカー', '総量と1日分を登録すると、登録した日から1日分ずつ自動で減る目安を表示します。飲んだ記録とは連動しません。'],
    ['注意', '記録の修正・削除は、トップのカレンダーで日付をタップしてください。']
  ] },
  mealSummary: { title: '食事まとめ', sections: [
    ['できること', '直近28日の記録一覧（食事・休息日・体重・睡眠の日数）と、微量栄養素13種の充足率（今日と直近7日平均の切り替え）、不足している栄養素を補える食品、直近28日のトレ日と休息日の平均kcal・PFCの差を確認できます。'],
    ['数字の見方', '記録一覧は今日を含む28日の記録日数です。食事・体重・睡眠は28日中の日数で、休息日は休息日として記録した日数です。バーは1日の目安量に対する割合です。7日平均は昨日までの7日のうち食事を記録した日だけの平均です。70%未満の栄養素は「不足栄養素」に低い順で出ます。サプリで登録した栄養素も合算します。直近28日のトレ日と休息日で、平均kcalとPFCの差を確認できます。食事を記録した日だけの平均です。比較の休息日は、休息日として記録して食事も記録した日だけを数えるため、記録一覧の休息日と日数が違うことがあります。記録していない日は、どちらにも入れません。PFC未入力のある日も比較に入れず、除いた日数を表示します。運動消費は、筋トレの記録セット数に休憩込み3分を掛け、MET3.5と最新の体重で換算した推定に、有酸素の消費を足したものです。HIITは含みません。種目や休憩の長さ、強さによって実際の消費は変わるため、あくまで目安で正確な値ではありません。目標カロリーや実TDEEの計算には使っていません。'],
    ['チートデイ', 'たくさん食べた日は、日付をタップした画面の『チートデイ』から、目標カロリーの何倍くらい食べたかを選ぶだけで記録できます。足りない分は「チートミール（推定）」として食事に入ります（P10%・F45%・C45%の配分で、4倍以上は4倍として計算します）。自分で全部記録した日は「印だけ」を選んでください。チートデイはトレ日と休息日の比較と、AI分析のトレ日・休息日の平均からだけ除きます。実TDEEや記録一覧、摂取kcalの推移にはそのまま入ります。もう一度『チートデイ』を押すと、印と推定が一緒に消えます。'],
    ['注意', '手入力の食品は微量栄養素の計算に含まれません。Myレシピは記録時点の数字で合算します。']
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
    ['数字の見方', 'データ量の表示は、判定のもとになった記録日数です。記録が少ない間は参考程度に見てください。実TDEEは昨日までの42日の記録から逆算した目安で、記録のない日は平均に入れません。信頼度が高になると、目標カロリーは実TDEEに目標（減量・増量・リコンプ）の調整を足し引きして自動で決まり、週1回まで更新されます。信頼度が下がった週は前回の目標を維持します。身体データで目標カロリーを手入力すると固定され、空欄に戻すと自動に戻ります。記録自体は変わりません。食事の分析でいう休息日は、休息日として記録した日だけです。チートデイとして記録した日は、トレ日・休息日の平均から除きます。記録のない日を休息日として推定することはありません。'],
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

