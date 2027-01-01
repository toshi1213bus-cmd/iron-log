/* extras-home.js：ホーム状態、種目編集、カレンダー、日付シート、種目詳細
   旧extras.jsをv445で8分割したもの。読み込み順（index.htmlの並び）を変えないこと。
   全ファイルで同じ全体スコープを共有するので、新しい宣言名は既存とぶつからないかgrepで確認すること。 */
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
  const rec = lastRec(name, dstr(new Date()), todayType()); /* A/Bでは同側の前回（lastRec側で絞る） */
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
  const vDays = visibleDaysOf(viewSplitId); /* v592：「出さない」オンではチップから Other が消える（今日 Other 記録済みの表示はそのまま） */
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
    /* 空の部位の案内（v461）：すぐ記録するか先にメニューを作るかを同じ金ボタンで並べる。表示中だけの分割でも同じ形にする */
    const dumbbell = '<svg class="hm-empty-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6.8 6.8v10.4M3.8 9.2v5.6M17.2 6.8v10.4M20.2 9.2v5.6M6.8 12h10.4"/></svg>';
    el.innerHTML = h + '<div class="hm-card"><div class="hm-pad"><div class="hm-empty-ttl">' + dayLabel(type) + ' のメニューはまだ空です</div><div class="hm-empty-txt">すぐ1セット記録するか、先にメニューを作るか選べます。</div>' +
      '<button type="button" class="hm-empty-btn" onclick="switchTab(\'workout\')">最初の1セットを記録</button>' +
      '<div class="hm-empty-desc">記録ページで種目名・重量・回数を保存します。記録した種目はメニューにも登録されます。<br>次回からは下タブの' + dumbbell + 'をタップすると記録ページへ行けます。</div>' +
      '<button type="button" class="hm-empty-btn" onclick="openEditPage()">種目・メニューを編集</button>' +
      '<div class="hm-empty-desc">登録すると、ここに' + dayLabel(type) + 'のメニューが並びます。<br>次回からはホーム右上の『編集』からもできます。</div></div></div>';
    return;
  }
  h += '<div class="hm-card"><div class="hm-pad" style="padding-bottom:8px"><div class="hm-exh"><div class="hm-lb">今日のメニュー</div><div class="hm-lb hm-gold">' +
    doneN + ' / ' + names.length + ' 完了</div></div><div class="hm-prog"><div style="width:' +
    Math.round(doneN / names.length * 100) + '%"></div></div></div>';
  names.forEach((n, i) => {
    const t = todays.find(x => x.name.trim() === n);
    const rec = t || lastRec(n, today, type); /* A/Bでは同側の前回 */
    const b = rec ? bestSet(rec.setList) : null;
    const s = series(n);
    const sAll = seriesAll(n);
    const useRm = sAll.some(x => x.rm > 0); /* 調子言葉の主軸は推定1RM（★種目は体重込み。推定1RMが出ない日は判定から除外 v537） */
    const open = homeOpen === n;
    const pr = !!t && isPR4(n, today);
    const tr = trendOf((useRm ? s.filter(x => x.rm > 0) : s).map(x => useRm ? x.rm : x.v));
    const volMark = sAll.length >= 2 ? '<span class="hm-tr">総負荷量' + (sAll[sAll.length - 1].v > sAll[sAll.length - 2].v ? '↗' : sAll[sAll.length - 1].v < sAll[sAll.length - 2].v ? '↘' : '→') + '</span>' : ''; /* 総負荷量の併記（直近2日の比較） */
    /* 「アップ」は1番上の種目の「入力」ボタンの左。過去最大重量の記録がなければ押せない状態。
       見るモードでは記録の入口（アップ・入力）は出さない */
    const hasDraft = !!draft && draft.date === today && draft.name.trim() === n;
    const up = (!viewing && i === 0 && !t && !hasDraft) ? '<button type="button" class="hm-in hm-up"' + (maxWeightOf(n) > 0 ? ' onclick="homeWarmup()"' : ' disabled aria-disabled="true"') + '>アップ</button>' : '';
    const actBtn = viewing ? '' : ((t || hasDraft)
      ? '<button type="button" class="hm-in" onclick="homeContinue(' + i + ')">続き</button>'
      : '<button type="button" class="hm-in" onclick="homeFill(' + i + ')">入力</button>');
    h += '<div class="hm-ex' + (open ? ' open' : '') + '" data-i="' + i + '"><div class="hm-exh"><div class="hm-row2"><span class="hm-chk' + (t ? ' f' : '') + '"></span><div class="hm-en' + (t ? ' dn' : '') + '">' +
      escapeHtml(n) + exTagHtml(n) + '</div>' + (pr ? prMedal(i) : '') + '</div><div class="hm-act">' + up + actBtn +
      '<button type="button" class="hm-dt">詳細</button>' +
      '<span class="hm-chev"></span></div></div><div class="hm-mini"><div class="hm-st">' +
      (b ? (t ? '今日 ' : '前回 ') + fmtSet(b, n, rec.dateStr) : '') +
      (tr ? (tr.cls === 'plat' && open
        ? '<span class="hm-trw"><span class="hm-tr plat">' + trendWord(tr) + '</span><span class="hm-tip">レスト+1分or重量-10%</span></span>'
        : '<span class="hm-tr ' + tr.cls + '">' + trendWord(tr) + '</span>') : '<span class="hm-tr none">' + trendWord(null) + '</span>') + volMark + '</div>' +
      '</div>' +
      (open && s.length ? '<div class="hm-past">' + detailDaysHtml(detailStats(n), 3, n) + '</div>' : '') +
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
    if (body) { const open = body.classList.contains('hidden'); accAnim(body, open, () => body.classList.remove('hidden'), () => body.classList.add('hidden')); if (ic) ic.classList.toggle('is-open', open); }
    return;
  }
  if (e.target.closest('.hm-in')) return;
  const rowEl = e.target.closest('.hm-ex');
  const y = rowEl ? rowEl.getBoundingClientRect().top : 0;
  const prev = homeOpen;
  const oldPast = prev && prev !== n ? document.querySelector('#tabContentHome .hm-ex[data-i="' + homeNames.indexOf(prev) + '"] .hm-past') : null;
  const oldClone = oldPast ? oldPast.cloneNode(true) : null, oldH = oldPast ? oldPast.offsetHeight : 0;
  const closingPast = prev === n ? document.querySelector('#tabContentHome .hm-ex[data-i="' + rowEl.dataset.i + '"] .hm-past') : null;
  const closeClone = closingPast ? closingPast.cloneNode(true) : null, closeH = closingPast ? closingPast.offsetHeight : 0;
  homeOpen = prev === n ? null : n;
  requestRender({ view: 'home' });
  const newPast = homeOpen ? document.querySelector('#tabContentHome .hm-ex[data-i="' + rowEl.dataset.i + '"] .hm-past') : null;
  if (newPast) accAnim(newPast, true, null, null);
  if (oldClone) { const hd = document.querySelector('#tabContentHome .hm-ex[data-i="' + homeNames.indexOf(prev) + '"] .hm-mini'); if (hd) accCloneClose(oldClone, hd, oldH); } /* 複製は前回の行の下（v487） */
  if (closeClone) { const hd = document.querySelector('#tabContentHome .hm-ex[data-i="' + rowEl.dataset.i + '"] .hm-mini'); if (hd) accCloneClose(closeClone, hd, closeH); }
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
  /* ABは見出し「A/B」1つに全部位なので、A/Bどちらの編集でも全部位の種目が引き継ぎ候補（v568） */
  const grp = def.musGroups.find(g => g[0] === type) || (def.musGroups.length === 1 ? def.musGroups[0] : null);
  let ids = grp ? grp[1] : null;
  if (!ids) { /* Other の null は残りの部位全部 */
    const used = new Set();
    def.musGroups.forEach(g => { if (g[1]) g[1].forEach(id => used.add(id)); });
    ids = MUSCLE_IDS.filter(id => !used.has(id));
  }
  return names.filter(n => {
    const mp = muscleData[n];
    if (!mp || !Object.keys(mp).length) return isOtherType(type);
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
  const tabs = visibleDaysOf(viewSplitId).map(t => '<button type="button" data-act="type" data-t="' + t + '" class="' + (t === editType ? 'cur' : '') + '">' + dayLabelBr(t) + '</button>').join(''); /* タブは見ている分割の日のみ（v592：「出さない」オンでは Other タブなし。登録種目は隠れるだけ） */
  const rows = m.on.map((n, i) => '<div class="me-row"><div class="me-name">' + escapeHtml(n) + '</div><div class="me-ops">' +
    '<button type="button" data-act="up" data-i="' + i + '"' + (i === 0 ? ' disabled' : '') + '>▲</button>' +
    '<button type="button" data-act="down" data-i="' + i + '"' + (i === m.on.length - 1 ? ' disabled' : '') + '>▼</button>' +
    '<button type="button" data-act="hide" data-i="' + i + '" class="me-del">非表示</button></div></div>').join('') || '<div class="hm-sub me-pad">種目がありません。</div>';
  const offs = m.off.map((n, i) => '<div class="me-row"><div class="me-name dn">' + escapeHtml(n) + '</div><div class="me-ops"><button type="button" data-act="restore" data-i="' + i + '">戻す</button></div></div>').join('');
  const past = meSugHtml();
  o.innerHTML = '<div class="me-head"><div class="me-tabs"' + (otherHideOn(viewSplitId) ? ' style="grid-template-columns:repeat(' + visibleDaysOf(viewSplitId).length + ',1fr)"' : '') + '>' + tabs + '</div></div><div class="me-body">' +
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
  return visibleDaysOf(viewSplitId).some(t => {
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
function layerFlagged() { const s = history.state; return !!(s && (s.sheet || s.me || s.ex || s.ach || s.ai || s.body || s.set || s.hlp || s.meal || s.edit || s.hub || s.hiit || s.graph || s.rec || s.mf)); }
let topOpenPage = ''; /* 最後に開いたトップ側ページ（下バーの光はこれだけで決める） */
function syncTopNav() {
  const tn = document.getElementById('topNav');
  if (!tn) return;
  const kids = tn.children; /* 空き枠（span）を含む子要素で数える。button だけで数えると番号がずれて光とタップ判定が壊れる */
  if (!kids.length) return;
  tn.querySelectorAll('button').forEach(b => b.classList.remove('on'));
  const t = topOpenPage === 'ai' ? kids[0] : topOpenPage === 'ach' ? kids[1] : topOpenPage === 'set' ? kids[3] : topOpenPage === 'hlp' ? kids[4] : (topOpenPage === 'rec' || topOpenPage === 'graph') ? null : kids[2]; /* 分析0・プロフ1・丸2・データ3・ヘルプ4。回復・推移は真ん中を光らせない（v539：光ると戻るタップが無効になる） */
  if (t && t.tagName === 'BUTTON') t.classList.add('on');
}
function enterLayer(flag) {
  try {
    if (layerFlagged()) history.replaceState({ [flag]: 1 }, ''); /* すでに重なり用の履歴があれば差し替え（増やさない） */
    else history.pushState({ [flag]: 1 }, '');
  } catch (e) {}
  if (flag === 'meal' || flag === 'ach' || flag === 'set' || flag === 'hlp' || flag === 'hub' || flag === 'ai' || flag === 'rec' || flag === 'graph') topOpenPage = flag;
  [mealEl, achEl, setEl, helpEl, bodyEl, hubEl, aiEl, graphEl, recEl, myFoodEl].forEach(el => { if (el) el.style.zIndex = ''; });
  const topEl = flag === 'meal' ? mealEl : flag === 'ach' ? achEl : flag === 'set' ? setEl : flag === 'hlp' ? helpEl : flag === 'body' ? bodyEl : flag === 'hub' ? hubEl : flag === 'ai' ? aiEl : flag === 'graph' ? graphEl : flag === 'rec' ? recEl : flag === 'mf' ? myFoodEl : null;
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
  if (!s.hlp) removeHelpPage();
  if (!s.hub) removeHubPage();
  if (!s.graph) removeGraphPage();
  if (!s.rec) removeRecPage();
  if (!s.meal) removeMealPage();
  if (!s.edit) removeEditPage();
  if (!s.mf) removeMyFoodPage();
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
      visibleDaysOf(viewSplitId).forEach(t => { /* 保存するのは見ている分割の表示中の日だけ。隠れた Other の枠にも他の日の枠にも触らない（v592） */
        const k = menuKey(viewSplitId, t), s = activeSlot(k), d = draft[t]; /* 「その他」は見ている分割の保存キーへ書く */
        s.name = fitName(String(d.name || '').trim()) || ('枠' + (tplData[k].idx + 1));
        const l = normMenu({ [k]: d })[k];
        s.on = l.on;
        s.off = l.off;
      });
    });
    if (!ok) return;
    /* v458：保存できたら編集画面を閉じてトレーニングホームへ戻る（✕と同じ戻り方。部位選択は今日へ） */
    removeEditPage();
    leaveLayer();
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
/* Other の日を出さない設定（v592）：編集ページ最上部、枠一覧と部位タブの上。
   対象は見ている分割（編集ページがその分割のメニューを編集するため）。文言に分割名を入れる。
   メニューの下書き＋保存には混ぜず、押した瞬間に保存する。Other の無い分割（A/B）では出さない */
function otherHideHtml() {
  if (!OTHER_TYPE_OF[viewSplitId]) return '';
  const on = otherHideOn(viewSplitId), nm = viewDef().name;
  return '<div class="ai-other oh-bar"><button type="button" class="ai-other-btn" aria-pressed="' + on + '" onclick="toggleOtherHide()">' +
    (on ? nm + 'でOtherの日を出す' : nm + 'ではOtherの日を出さない') + '</button>' +
    '<div class="ai-other-note">' +
    (on ? '今はOtherの日を出していません。結論からも外れています。今日すでにOtherで記録した日は、今日の表示だけそのまま出ます。'
        : 'Otherの記録と登録した種目は消えません。オフに戻すとそのまま戻ります。') + '</div></div>';
}
function renderOtherHide() {
  const el = document.getElementById('otherHideBar');
  if (el) el.innerHTML = otherHideHtml();
}
window.toggleOtherHide = function () {
  if (!OTHER_TYPE_OF[viewSplitId]) return;
  const ok = transact(['split'], () => {
    if (splitOtherHide[viewSplitId]) delete splitOtherHide[viewSplitId];
    else splitOtherHide[viewSplitId] = true;
  }, { failMsg: '保存できませんでした。設定は変更していません。' });
  if (!ok) return; /* 失敗時は transact が巻き戻して通知済み。画面は変えない */
  if (otherHideOn(viewSplitId) && isOtherType(editType)) editType = visibleDaysOf(viewSplitId)[0]; /* Other タブを開いたままオンにしたら先頭へ */
  renderOtherHide();
  renderEditor(); /* 下書きと入力中の文字は renderEditor が保持する */
  requestRender('all'); /* 枠一覧・ホーム・トップ・カレンダーを新しい設定で描き直す */
};
/* 「編集・分析/設定」タブ：各部位の4枠ボタン（オン＝ゴールド塗り、オフ＝金枠）。タップで即切り替え */
function renderMenuSummary() {
  const el = document.getElementById('menuSummary');
  if (!el) return;
  ensureMenu();
  el.innerHTML = visibleDaysOf(viewSplitId).map(t => { const td = tplData[menuKey(viewSplitId, t)]; return '<div class="ms-row"><span class="ms-t' + (t === 'SHOULDER' ? ' ms-t-long' : '') + '">' + dayLabelBr(t) + '</span><div class="ms-slots">' +
    td.slots.map((s, i) => '<button type="button" class="ms-slot' + (i === td.idx ? ' on' : '') + '" onclick="tplSelect(\'' + t + '\',' + i + ')">' + escapeHtml(s.name) +
      '</button>').join('') +
    '</div></div>'; }).join('');
  /* 枠の説明（v461）：見ている分割に空の部位がある間だけ出す。全部位に種目が入ったら消える */
  const note = document.getElementById('menuSummaryNote');
  if (note) {
    const anyEmpty = visibleDaysOf(viewSplitId).some(t => { const td = tplData[menuKey(viewSplitId, t)]; return !td.slots[td.idx].on.length; });
    note.textContent = anyEmpty ? '枠1〜4は今後も使うメニューです。今日だけの設定ではありません。' : '';
    note.style.display = anyEmpty ? '' : 'none';
  }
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
  const oldGrid = document.querySelector('.cal-grid');
  const oldH = oldGrid ? oldGrid.offsetHeight : 0;
  calOpen = !calOpen;
  if (calOpen) { const d = new Date((calWeek || calSundayOf(dstr(new Date()))) + 'T00:00:00'); d.setDate(d.getDate() + 3); cal = { y: d.getFullYear(), m: d.getMonth() }; }
  requestRender({ view: 'calendar' });
  /* 即切り替え（v494） */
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
   今日が休息日なら部位は進めないので、未来日の表示は1日分ずらす（明日＝今日の部位、明後日＝次の部位。v375）。
   入れ替え（v521）でも予定が実際と合うよう、記録の並びに今日以降の予定部位を仮に足して
   rotationNextType の導出を繰り返す（単純に並びを数えると入れ替えの翌日・翌々日が食い違う） */
function calPartOf(ds, today) {
  const vd = viewDef();
  const cur = viewSplitId !== splitId ? todayTypeForView(viewSplitId) : todayType(true);
  const off = Math.round((new Date(ds + 'T00:00:00') - new Date(today + 'T00:00:00')) / 86400000) - (dayKind(today) === 'rest' ? 1 : 0);
  /* A/B Full Bodyの未来予定は1日おき（v568）：A・休・B・休。間の日は部位名を出さない。
     予定日に休息日の印が重なったら、その予定は次の日へずらして1日おきの間隔を保つ（間の日の休息日ではずらさない）。
     実記録が入れば今日の部位から組み直される */
  if (viewSplitId === 'AB' && ds > today) {
    if (dayKind(ds) === 'rest') return '';
    let slot = dayKind(today) === 'rest' ? shiftDate(today, 1) : today, steps = 0;
    while (slot < ds) { slot = shiftDate(slot, 2); while (dayKind(slot) === 'rest') slot = shiftDate(slot, 1); steps++; }
    if (slot !== ds) return '';
    const anchor = viewSplitId !== splitId ? (splitAnchors[viewSplitId] || null) : splitAnchor;
    const seq = rotationSeq(viewSplitId, vd, anchor, today);
    seq.push(cur);
    let t = cur;
    for (let k = 0; k < steps; k++) { t = rotationNextType(vd, seq, viewSplitId); seq.push(t); }
    return t;
  }
  let t = cur;
  if (off > 0) {
    const anchor = viewSplitId !== splitId ? (splitAnchors[viewSplitId] || null) : splitAnchor;
    const seq = rotationSeq(viewSplitId, vd, anchor, today);
    seq.push(cur); /* 今日の部位（記録済み・先行登録・導出のいずれも）を今日の記録として仮に置く */
    for (let k = 0; k < off; k++) { t = rotationNextType(vd, seq, viewSplitId); seq.push(t); }
  }
  return t === 'SHOULDER' ? 'Shoulder' : t === 'FULL' ? 'FULL' : isOtherType(t) ? 'Other' : t; /* Otherの内部名（PPL_OTHER等）を出さない */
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
    '</div><div class="cal-legend"><span class="cal-legend-diag" aria-hidden="true"></span><span>左から 筋トレ・有酸素・HIIT・食事・サプリ</span></div>' + topRotationHtml(); /* 凡例は斜線の図＋順番（v436）。回し方はその下（v499） */
}

/* ===== 日付タップ：ボトムシート
   上＝日付＋部位、中＝トレ種目アコーディオン、下＝有酸素、最下部＝追加ボタン（未来日なし）
   閉じる：背景タップ／✕／ブラウザの戻る ===== */
let sheetEl = null, sheetDate = null;
function sheetHtml(d) {
  const today = dstr(new Date());
  const items = workouts.filter(w => w.dateStr === d);
  const cs = cardios.filter(c => c.dateStr === d);
  const cur = pplOf(d);
  /* 見出しは二段（v542）：一段目＝日付＋ヘルプ＋✕、二段目＝部位＋チートデイ（未来日は部位だけ） */
  let h = '<div class="sh-head"><span class="text-sm font-bold text-orange-400">' + fmtD(d) + '</span>' + helpBtn('day') +
    '<button type="button" class="sh-x" data-sh="close" aria-label="閉じる">✕</button></div>' +
    '<div class="sh-sub"><button type="button" class="ppl-btn" aria-haspopup="dialog" onclick="pickPpl(\'' + d + '\')">' + dayLabel(cur) + '</button>' +
    (d <= today ? '<button type="button" class="cheat-btn' + (cheatDays[d] ? ' on' : '') + '" data-sh="cheat" aria-haspopup="dialog" aria-pressed="' + !!cheatDays[d] + '">チートデイ</button>' : '') + /* 部位ボタンの隣。未来日には出さない（v380） */
    '</div><div class="sh-body">';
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
        ((isBwExercise(item.name) || isDbExercise(item.name))
          ? '.</span><span class="text-white">' + fmtSet(s, item.name, d) + '</span></div>' /* 自重・ダンベル登録種目は共通表示（v535・v559）。未登録は従来のまま */
          : '.</span><span class="text-white">' + s.weight + ' kg</span> × <span class="text-white">' + s.reps + ' 回</span></div>')).join('');
      return '<div class="bg-gray-900 border border-gray-700 rounded-xl p-3" data-id="' + item.id + '">' +
        '<div class="flex justify-between items-center cursor-pointer select-none" onclick="toggleExerciseAccordion(this)">' +
        '<div class="flex items-center gap-2"><span class="text-sm font-bold text-white">' + escapeHtml(item.name) + exTagHtml(item.name) + '</span><span class="text-xs text-white">(' + item.setList.length + 'セット)</span></div>' +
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
      const ew = effWeight(s, name, d);
      st.vol += ew * (s.reps || 0);
      if (ew > 0 && (!st.pw || ew > st.pw.v)) st.pw = { v: ew, d };
    });
    const rm = est1RM(sets, name, d), mt = metric(sets, name, d);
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
  const gv = goalsData[name] ? ((isDbExercise(name) && !isBwExercise(name)) ? goalsData[name] * 2 : goalsData[name]) : null; /* ダンベル種目の目標は保存値が片側分なので、線は合計位置（v559） */
  return line(s.map(x => x.v), 320, 132, s.map(x => x.d), s.map(x => x.rm > 0 ? x.rm : null), null, null, { a: 'dt', sel: sel }, gv); /* 推定1RMが出ない日は線に含めない（v537）。グラフ高さ 138→132 */
}
/* 詳細グラフ下の固定欄：選択中の日（初期は最新日）の詳細 */
/* ダンベル種目の合計数字に片側換算を添える（v561。自重併用は体重が混ざるので付けない） */
function dbHalfText(name, v) { return (isDbExercise(name) && !isBwExercise(name)) ? '（片側' + fmtKg(v / 2) + 'kg）' : ''; }
function detailInfoHtml(name, n) {
  const s = seriesAll(name).slice(-n);
  if (s.length < 2) return '';
  const sel = detailState && detailState.g != null && detailState.g < s.length ? detailState.g : s.length - 1;
  const x = s[sel], sets = detailStats(name).map[x.d] || [];
  const b = sets.length ? bestSet(sets) : null, vol = sets.reduce((a, t) => a + effWeight(t, name, x.d) * (t.reps || 0), 0);
  /* 1項目1行（v565）：スコア／推定1RM／ベスト／総負荷。ラベル列をそろえて数字の左端を統一 */
  const kv = (k, v) => '<span class="dt-kv"><span class="dt-k">' + k + '</span><span>' + v + '</span></span>';
  const rows = [kv('スコア', x.v)];
  if (x.rm) rows.push(kv('推定1RM', x.rm + 'kg' + dbHalfText(name, x.rm)));
  if (b) rows.push(kv('ベスト', fmtSet(b, name, x.d)));
  rows.push(kv('総負荷', Math.round(vol).toLocaleString() + 'kg'));
  return '<span class="gr-d">' + fmtD(x.d) + '</span><span class="gr-txt">' + rows.join('') + '</span>';
}
function detailCompareHtml(st, name) {
  const n = st.days.length;
  const head = '<div class="dt-sec cmp-sec">前回との比較';
  if (n < 2) return head + '</div><div class="hm-sub dt-pad">2回以上の記録で前回との比較が出ます。</div>';
  const da = st.days[n - 1], db = st.days[n - 2];
  const a = st.map[da], b = st.map[db], ba = bestSet(a), bb = bestSet(b);
  const wa = effWeight(ba, name, da), wb = effWeight(bb, name, db); /* 重量・差分は実効重量（v537） */
  const seg = (k, cur, d, u, half) => '<div class="dt-kv cmp-kv"><span class="dt-k">' + k + '</span><span>' + cur + u + (half || '') + '</span>' + diffHtml(d, u) + '</div>';
  const rm = est1RM(a, name, da), halfW = dbHalfText(name, wa);
  /* 1項目1行（v565）：重量／回数／推定1RM。ラベル列はグラフ下と共通、増減は右端にそろえる。
     ダンベル種目の片側併記（v562）と増減が合計のままなのは従来通り */
  /* 日付は見出し横の補助文字、仕切り線なしで詰める（v563） */
  return head + '<span class="cmp-aux">' + fmtD(db) + ' → ' + fmtD(da) + '（ベストセット）</span></div>' +
    '<div class="dt-line cmp-line">' + seg('重量', wa, wa - wb, 'kg', halfW) +
    seg('回数', ba.reps, ba.reps - bb.reps, '回') +
    seg('推定1RM', rm, rm - est1RM(b, name, db), 'kg', dbHalfText(name, rm)) + '</div>';
}
/* 種目名の横：最終実施日と今日との日数差（当日＝今日／未実施＝未実施） */
function lastDoneHtml(st) {
  if (!st.days.length) return '<span class="hm-sub">未実施</span>';
  const d = st.days[st.days.length - 1], p = d.split('-').map(Number), n = new Date();
  const diff = Math.round((new Date(n.getFullYear(), n.getMonth(), n.getDate()) - new Date(p[0], p[1] - 1, p[2])) / 864e5);
  return '<span class="hm-sub">最終実施: ' + fmtD(d) + '（' + (diff <= 0 ? '今日' : diff + '日前') + '）</span>';
}
/* 過去記録（ホームの開いた行に表示。新しい日から visible 件。タップでセット内訳） */
function detailDaysHtml(st, visible, name) {
  return st.days.slice().reverse().slice(0, visible).map(d => {
    const sets = st.map[d], b = bestSet(sets), vol = sets.reduce((a, s) => a + effWeight(s, name, d) * (s.reps || 0), 0), rm = est1RM(sets, name, d);
    return '<div class="dt-day" data-d="' + d + '"><div class="dt-dh" data-dt="day"><span class="dt-dd">' + fmtD(d) + '</span><span class="dt-sum">' +
      '<span><i>ベスト</i>' + fmtSet(b, name, d) + '</span><span><i>1RM</i>' + rm + 'kg' + dbHalfText(name, rm) + '</span><span><i>総負荷</i>' + Math.round(vol).toLocaleString() + 'kg</span></span>' +
      '<span class="ex-toggle-icon"></span></div><div class="dt-sets hidden">' +
      sets.map((s, i) => '<div class="dt-set"><span class="dt-sn">' + (i + 1) + '.</span><span>' + fmtSet(s, name, d) + '</span></div>').join('') + '</div></div>';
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
     名前変更が一部のメニューにだけ残らないよう、Other の全分割へ効かせる */
  [...new Set(TYPES.map(t => menuKey(splitId, t)).concat(SPLIT_IDS.filter(id => id !== 'PPL' && id !== 'AB').map(id => 'OTHER_' + id)))].forEach(t => { /* OTHER_ABは無い（v568） */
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
  if (bwData.includes(oldName)) { /* 自重種目の登録も新しい名前へ追随（統合時は重複させない。v535） */
    bwData = bwData.filter(n => n !== oldName);
    if (!bwData.includes(newName)) bwData.push(newName);
  }
  if (dbData.includes(oldName)) { /* ダンベル種目の登録も新しい名前へ追随（統合時は重複させない。v559） */
    dbData = dbData.filter(n => n !== oldName);
    if (!dbData.includes(newName)) dbData.push(newName);
  }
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
  const ok = transact(['workouts', 'goals', 'menu', 'muscle', 'bw', 'db'], () => {
    if (!writeJson('simple_pre_restore', { workouts: workouts, cardios: cardios, dayPplMap: dayPplMap, menu: menuData, goals: goalsData, muscle: muscleData, bwExercises: bwData, dbExercises: dbData })) return false;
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
  const bestW = st.pw ? st.pw.v : 0; /* 実効重量ベストと比較（v537。★種目は体重込み） */
  const bwOn = isBwExercise(detailState.name), dbOn = isDbExercise(detailState.name) && !bwOn; /* 併用時は体重込み目標を優先（v559） */
  const lb = bwOn ? '目標（体重込み）' : '目標';
  if (detailState.goalEdit) {
    return '<div class="dt-row"><div class="hm-lb">' + lb + '</div><div class="goal-edit">' +
      '<input id="goalInput" aria-label="' + lb + '重量（kg）" class="goal-input weight-input" type="text" readonly inputmode="none" placeholder="' + (bwOn ? '体重込みkg' : dbOn ? '片側kg' : '目標kg') + '" value="' + (g ? fmtKg(g) : '') + '">' +
      '<button type="button" class="goal-btn" data-dt="goal-save">保存</button>' +
      '<button type="button" class="goal-btn" data-dt="goal-cancel">取消</button>' +
      (g ? '<button type="button" class="goal-btn danger" data-dt="goal-del">削除</button>' : '') +
      '</div></div>';
  }
  if (!g) {
    return '<div class="dt-row goal-row" data-dt="goal" role="button"><div class="hm-lb">' + lb + '</div><div><span class="goal-chip">未設定</span></div></div>';
  }
  const gTotal = dbOn ? g * 2 : g; /* ダンベル種目の目標保存値は片側分。表示・判定は合計基準（v559） */
  const pct = Math.floor(bestW / gTotal * 100);
  const sub = bestW >= gTotal ? '<span class="dt-date goal-done">達成！</span>' : '<span class="dt-date goal-sub">あと' + fmtKg(gTotal - bestW) + 'kg・' + pct + '%</span>';
  return '<div class="dt-row goal-row" data-dt="goal" role="button"><div class="hm-lb">' + lb + '</div><div><span class="dt-v">' + fmtKg(gTotal) + 'kg' + (dbOn ? '（片側' + fmtKg(g) + 'kg）' : '') + '</span>' + sub + '</div></div>' +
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
/* 効く部位の編集（16部位×なし/0.3/0.5/1.0。保存済みの細かい値（0.8等）はボタンを押すまで現在値として保持する＝承認ポイントA。候補はv476で0.3/0.5/1.0に寄せた） */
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
/* 種目の性質の行（v559）：自重種目・ダンベル種目。目標・効く部位行と同型で、タップ即トグル */
function propRowsHtml() {
  const nm = detailState.name;
  const row = (kind, lb, on) => '<div class="dt-row goal-row mus-line" data-dt="' + kind + '" role="button" aria-pressed="' + on + '" aria-label="' + escapeHtml(nm) + 'を' + lb + 'として' + (on ? '解除' : '登録') + '"><div class="hm-lb">' + lb + '</div><div><span class="mus-set-val">' + (on ? '<span class="prop-star">★</span> 登録済み' : '☆ 未登録') + '</span></div></div>';
  return row('bw', '自重種目', isBwExercise(nm)) + row('db', 'ダンベル種目', isDbExercise(nm));
}
function renderDetail() {
  if (!detailEl || !detailState) return;
  const st = detailStats(detailState.name);
  const bwOn = isBwExercise(detailState.name);
  /* 体重未記録の案内（v537）：★登録済みで体重記録が1件もない時だけ。編集中は出さない */
  const showBwGuide = bwOn && !weightData.length && !detailState.rename && !detailState.muscleEdit && !detailState.goalEdit;
  const bwGuide = showBwGuide
    ? '<button type="button" class="dt-bw-guide" data-dt="bw-guide" aria-label="体重を記録する（食事HOMEの体重入力へ）"><span class="dt-bw-guide-note">体重未記録のため加重分だけです</span><span class="dt-bw-guide-act">体重を記録する <span class="dt-bw-guide-chev" aria-hidden="true">›</span></span></button>'
    : '';
  let h = '<div class="dt-head"><div class="dt-ttl"><span class="dt-name-row"><span class="hm-en">' + escapeHtml(detailState.name) + '</span>' +
    '<button type="button" class="dt-ren" data-dt="rename">名前変更</button></span>' + lastDoneHtml(st) + '</div>' +
    '<button type="button" class="dt-x" data-dt="close" aria-label="閉じる">✕</button></div><div class="dt-body">';
  if (!st.days.length) {
    detailEl.innerHTML = h + (detailState.rename ? renameEditorHtml() : '') + muscleRowHtml() + propRowsHtml() + bwGuide + '<div class="hm-sub dt-pad">この種目の記録がまだありません。</div></div>';
    return;
  }
  const best = x => x ? '<div class="dt-row pr-row"><div class="hm-lb">' + x.k + '</div><div><span class="dt-v">' + x.v + '</span><span class="dt-date">（' + fmtD(x.d) + '）</span></div></div>' : '';
  h += (detailState.rename ? renameEditorHtml() : '') + '<div class="dt-sec">基本サマリー</div>' +
    '<div class="dt-line">総実施回数: ' + st.days.length + '回<br>累計総負荷: ' + Math.round(st.vol).toLocaleString() + 'kg</div>' +
    '<div class="dt-sec">自己ベスト（PR）</div>' +
    best(st.pw && { k: '最大重量', v: st.pw.v + 'kg' + dbHalfText(detailState.name, st.pw.v), d: st.pw.d }) +
    best(st.p1 && { k: '推定1RM', v: st.p1.v + 'kg' + dbHalfText(detailState.name, st.p1.v), d: st.p1.d }) +
    best(st.ps && { k: '1日スコア', v: st.ps.v, d: st.ps.d }) +
    goalRowHtml(st) +
    muscleRowHtml() +
    propRowsHtml() + bwGuide +
    '<div class="dt-sec dt-sec-row"><span>グラフ・推移</span><div class="dt-n">' +
    DETAIL_COUNTS.map(n => '<button type="button" class="gr-btn' + (n === detailState.n ? ' on' : '') + '" data-dt="n" data-n="' + n + '" aria-pressed="' + (n === detailState.n ? 'true' : 'false') + '">' + n + '件</button>').join('') +
    '</div></div><div class="dt-graph" id="dtGraph">' + detailGraphHtml(detailState.name, detailState.n) + '</div><div class="gr-info" id="dtInfo">' + detailInfoHtml(detailState.name, detailState.n) + '</div>' +
    detailCompareHtml(st, detailState.name) +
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
  /* 余白（ページ本体・見出しのタイトル部分）をタップしたら閉じる。見出し内のボタン（名前変更）と日付行のタップはそのまま */
  if ((e.target === detailEl || e.target.classList.contains('dt-body') || e.target.closest('.dt-ttl')) && !e.target.closest('[data-dt]')) { leaveDetail(); return; }
  const b = e.target.closest('[data-dt]');
  if (!b || !detailState) return;
  const a = b.dataset.dt;
  if (a === 'bw' || a === 'db') { /* 種目の性質の行：タップ即トグル（v559） */
    const nm = detailState.name.trim();
    const ok = transact([a], () => {
      if (a === 'bw') { if (bwData.includes(nm)) bwData = bwData.filter(n => n !== nm); else bwData.push(nm); }
      else { if (dbData.includes(nm)) dbData = dbData.filter(n => n !== nm); else dbData.push(nm); }
    });
    if (ok) { renderDetail(); requestRender('all'); }
  }
  else if (a === 'bw-guide') {
    /* 詳細を正規の手順で閉じてから食事HOME入力ハブの体重入力へ（日付は今日に戻す v537） */
    leaveDetail();
    bodyState.date = dstr(new Date());
    enterMealMode('home');
    const inp = document.getElementById('bdWeight');
    if (inp) { inp.scrollIntoView({ block: 'center' }); inp.focus({ preventScroll: true }); }
  }
  else if (a === 'close') leaveDetail();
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
    if (transact(['goals'], () => { goalsData[nm] = Math.round(v * 10) / 10; })) { detailState.goalEdit = false; renderDetail(); alert('保存した'); } /* v458：無言だった保存に手応えを足す */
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
    if (transact(['muscle'], () => { if (Object.keys(clean).length) muscleData[nm] = clean; else delete muscleData[nm]; })) { detailState.muscleEdit = false; detailState.musDraft = null; renderDetail(); alert('保存した'); } /* v458：無言だった保存に手応えを足す */
  } else if (a === 'mus-cancel') {
    detailState.muscleEdit = false;
    detailState.musDraft = null; /* 取消は下書きを破棄（保存しない） */
    renderDetail();
  } else if (a === 'day') {
    const body = b.nextElementSibling, ic = b.querySelector('.ex-toggle-icon');
    if (!body) return;
    const open = body.classList.contains('hidden');
    accAnim(body, open, () => body.classList.remove('hidden'), () => body.classList.add('hidden'));
    if (ic) ic.classList.toggle('is-open', open);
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

