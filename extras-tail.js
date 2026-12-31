/* extras-tail.js：HIIT、CSV出力、食品候補、自己診断窓口
   旧extras.jsをv445で8分割したもの。読み込み順（index.htmlの並び）を変えないこと。
   全ファイルで同じ全体スコープを共有するので、新しい宣言名は既存とぶつからないかgrepで確認すること。 */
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
      (w.setList || []).forEach((s, i) => rows.push([w.dateStr, dayPplMap[w.dateStr] ? dayLabel(dayPplMap[w.dateStr]) : '', w.name, i + 1, csvNum(s.weight), csvNum(s.reps)]));
    });
    return rows;
  }
  if (kind === 'meal') {
    const rows = [['日付', '区分', '食品名', '量g', 'kcal', 'Pg', 'Fg', 'Cg']];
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
    const rows = [['日付', '体重kg', '睡眠時間h', '疲労感']];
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
  version: 'extras v124',
  csvRows: csvRows, csvTextOf: csvTextOf, csvFileName: csvFileName, /* 診断用：CSV出力（v408） */
  dstr: dstr, fmtD: fmtD, trendOf: trendOf, seriesAll: seriesAll, maxWeightOf: maxWeightOf,
  volByDay: volByDay, trainIn: trainIn, cardioIn: cardioIn, cardioKcalPerMin: cardioKcalPerMin,
  achievements: achievements, profileStats: profileStats, shareCardData: shareCardData, pickShareCard: pickShareCard, loadShareCardImages: loadShareCardImages, paintPersistWarn: paintPersistWarn, savedWorkoutMsg: savedWorkoutMsg, waterCalc: waterCalc, waterBasisText: waterBasisText, waterHtml: waterHtml, topRecoveryHtml: topRecoveryHtml, setPersistState: function (v) { persistState = v; paintPersistWarn(); }, /* 診断用：共有カード（v386・v551）／保存警告（v551） */
  loadSnaps: loadSnaps, ensureDailySnapshot: ensureDailySnapshot,
  beginVirtual: beginVirtualStore, endVirtual: endVirtualStore, /* 診断用：仮想保存の開始／終了（v441） */
  setVirtualFail: function (b) { virtualFail = !!b; },
  store: { get: storeGet, set: storeSet, remove: storeRemove },
  storeEntries: storeEntries, storeFlush: storeFlush, storeMode: storeMode, /* 診断用：保存の控え・書き込み完了・保存方式（v532） */
  migrateStorage: migrateStorage, schemaState: function () { return { version: SCHEMA_VERSION, future: schemaFuture, warn: schemaWarnMsg }; },
  sanitizeGoals: (typeof sanitizeGoals === 'function') ? sanitizeGoals : null,
  sanitizeMuscle: (typeof sanitizeMuscle === 'function') ? sanitizeMuscle : null,
  sanitizeBwExercises: (typeof sanitizeBwExercises === 'function') ? sanitizeBwExercises : null, fmtSet: fmtSet, isBwExercise: isBwExercise, isDbExercise: isDbExercise, exTagHtml: exTagHtml, propRowsHtml: propRowsHtml, detailDaysHtml: detailDaysHtml, effWeight: effWeight, metric: metric, est1RM: est1RM, prStats: prStats, prJudgeTypes: prJudgeTypes, detailStats: detailStats, detailCompareHtml: detailCompareHtml, detailGraphHtml: detailGraphHtml, goalRowHtml: goalRowHtml, /* 診断用：自重種目の表示・計算（v535・v537） */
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
  sanitizeSupps: (typeof sanitizeSupps === 'function') ? sanitizeSupps : null,
  recipePer100: recipePer100, recipePortionItem: recipePortionItem, recipeParseFinished: recipeParseFinished, recipeItemsComplete: recipeItemsComplete, mealRecipesHtml: mealRecipesHtml, hubRecipesHtml: hubRecipesHtml, /* 診断用：Myレシピ一覧で名前と完成重量を保存（v402） */ microHtml: microHtml, setMicroMode: function (m) { miMode = (m === 'avg') ? 'avg' : 'today'; },
  mealPfcSum: mealPfcSum, mealDayPfc: mealDayPfc, pfcNoteText: pfcNoteText, topNutritionHtml: topNutritionHtml, mealItemRows: mealItemRows,
  mealHistoryHtml: mealHistoryHtml, hubMealHistoryHtml: hubMealHistoryHtml, mealReadFormItem: mealReadFormItem, /* 診断用：PFC未入力（v381） */
  mealItemEditState: function () { return mealItemEdit ? { mode: mealItemEdit.mode, idx: mealItemEdit.idx } : null; }, /* 診断用：品目編集（v382） */
  mealDayKcal: (typeof mealDayKcal === 'function') ? mealDayKcal : null,
  hiitSeconds: (typeof hiitSeconds === 'function') ? hiitSeconds : null,
  hiitNextInfo: hiitNextInfo, hiitMoveFontSize: hiitMoveFontSize, hiitSecFontRatio: hiitSecFontRatio, /* 診断用：HIIT全画面の次表示と動き名サイズ（v362） */
  sanitizeDayPpl: (typeof sanitizeDayPpl === 'function') ? sanitizeDayPpl : null,
  sanitizeRestDays: (typeof sanitizeRestDays === 'function') ? sanitizeRestDays : null,
  sanitizeCheatDays: (typeof sanitizeCheatDays === 'function') ? sanitizeCheatDays : null,
  sanitizeMyFoods: (typeof sanitizeMyFoods === 'function') ? sanitizeMyFoods : null,
  myFoodsData: function () { return myFoodStore; }, /* 診断用：My辞書（v447） */
  backupVersion: (typeof BACKUP_VERSION !== 'undefined') ? BACKUP_VERSION : null,
  cheatApply: cheatApply, cheatRemove: cheatRemove, cheatEdited: cheatEdited, cheatEstimateItems: cheatEstimateItems,
  dayKind: (typeof dayKind === 'function') ? dayKind : null,
  toggleRestDay: (typeof toggleRestDay === 'function') ? toggleRestDay : null,
  restCompareCalc: restCompareCalc, restCompareHtml: restCompareHtml, recordListCalc: recordListCalc, recordListHtml: recordListHtml, exerciseKcalOn: exerciseKcalOn, calPartOf: calPartOf, sheetHtml: sheetHtml,
  sanitizeSplitId: (typeof sanitizeSplitId === 'function') ? sanitizeSplitId : null,
  sanitizeSplitAnchor: (typeof sanitizeSplitAnchor === 'function') ? sanitizeSplitAnchor : null,
  sanitizeSplitAnchors: (typeof sanitizeSplitAnchors === 'function') ? sanitizeSplitAnchors : null,
  sanitizeSplitOtherExcl: (typeof sanitizeSplitOtherExcl === 'function') ? sanitizeSplitOtherExcl : null,
  sanitizeSplitOtherHide: (typeof sanitizeSplitOtherHide === 'function') ? sanitizeSplitOtherHide : null,
  aiOtherExclHtml: (typeof aiOtherExclHtml === 'function') ? aiOtherExclHtml : null,
  otherHideHtml: (typeof otherHideHtml === 'function') ? otherHideHtml : null,
  visibleDaysOf: (typeof visibleDaysOf === 'function') ? visibleDaysOf : null,
  splitDaysLine: (typeof splitDaysLine === 'function') ? splitDaysLine : null,
  splitGloss: (typeof splitGloss === 'function') ? splitGloss : null,
  setOtherExcl: function (m) { splitOtherExcl = sanitizeSplitOtherExcl(m); }, /* 診断用：メモリだけ差し替える（保存はしない） */
  setOtherHide: function (m) { splitOtherHide = sanitizeSplitOtherHide(m); }, /* 診断用：メモリだけ差し替える（保存はしない） */
  splits: (typeof SPLITS !== 'undefined') ? SPLITS : null,
  splitDef: (typeof splitDef === 'function') ? splitDef : null,
  splitState: function () { return { id: splitId, anchor: splitAnchor, anchors: Object.assign({}, splitAnchors), otherExcl: Object.assign({}, splitOtherExcl), otherHide: Object.assign({}, splitOtherHide) }; },
  setSplit: function (id, anchor) { splitId = sanitizeSplitId(id); splitAnchors[splitId] = sanitizeSplitAnchor(anchor); splitAnchor = splitAnchors[splitId]; }, /* 診断用：メモリだけ差し替える（保存はしない） */
  applyUseSplit: applyUseSplit, /* 診断用：使う分割の変更の保存そのもの（再読み込みはしない） */
  todayType: todayType, todayTypeForView: todayTypeForView, rotationNextType: rotationNextType, todayMoveHtml: todayMoveHtml, normMenu: normMenu, normTpl: normTpl,
  shiftTodayType: window.shiftTodayType, daysLineOf: daysLineOf, /* 診断用：矢印の切り替えと並びの組み立て */
  menuKey: menuKey, MENU_KEYS: MENU_KEYS, waterHtml: waterHtml, lastRec: lastRec, /* 診断用：メニューキー一般化と水分・同側前回の確認 */
  viewDef: viewDef, getViewSplit: function () { return viewSplitId; },
  setViewSplit: function (id) { viewSplitId = SPLITS[id] ? id : 'PPL'; viewTypeSel = null; }, /* 診断用：メモリだけ差し替える（保存はしない） */
  anSummaryHtml: anSummaryHtml, partSetsHtml: partSetsHtml, recoveryHtml: recoveryHtml, recoveryCalc: recoveryCalc, recPageHtml: recPageHtml, recConclusionHtml: recConclusionHtml, recSlowest: recSlowest, recMusclesOf: recMusclesOf, recTypeOfMuscle: recTypeOfMuscle, recSubMuscles: recSubMuscles, renderTop: renderTop, renderCalendar: renderCalendar, renderHome: renderHome, renderMenuSummary: renderMenuSummary,
  applyRename: applyRename, draftInfo: draftInfo, syncWorkoutDraft: syncWorkoutDraft, sanitizeWorkoutDraft: sanitizeWorkoutDraft, clearWorkoutDraft: clearWorkoutDraft, setDraftBaseline: setDraftBaseline, restoreWorkoutDraft: restoreWorkoutDraft, /* 診断用：下書き復元・今日の続き（v414） */
  bodyCalc: bodyCalc, realTdeeCalc: realTdeeCalc, graphPageHtml: graphPageHtml, weightRecordTitle: weightRecordTitle, recCandidates: recCandidates, tdeeProposal: tdeeProposal, applyAutoTarget: applyAutoTarget, autoTargetDue: autoTargetDue, weeklyAvgWeight: weeklyAvgWeight, bodyAdjustCalc: bodyAdjustCalc, aiReport: aiReport, aiMoves: aiMoves, recompCalcLatest: recompCalcLatest, gorillaWord: gorillaWord, plateauEx: plateauEx, gorillaHeads: gorillaHeads, trendWord: trendWord, snapData: snapData, buildBackupData: (typeof buildBackupData === 'function') ? buildBackupData : null, dataUsageBytes: dataUsageBytes, KCAL_PER_MIN: typeof KCAL_PER_MIN !== 'undefined' ? KCAL_PER_MIN : null,
  sanitizeBody: (typeof sanitizeBody === 'function') ? sanitizeBody : null,
  sanitizeWeightLog: (typeof sanitizeWeightLog === 'function') ? sanitizeWeightLog : null,
  data: function () { return { workouts: workouts, cardios: cardios, dayPplMap: dayPplMap, restDays: restDays, cheatDays: cheatDays, hiitDays: hiitDays, goalsData: goalsData, muscleData: muscleData, bwData: bwData, dbData: dbData, bodyData: bodyData, weightData: weightData, sleepData: sleepData, myFoodStore: myFoodStore }; },
  swap: function (fx) {
    const keep = { w: workouts, c: cardios, p: dayPplMap, g: goalsData, m: muscleData, bw: bwData, db: dbData, b: bodyData, wt: weightData, sl: sleepData, ft: fatigueData, h: hiitDays, ms: mealStore, ss: suppStore, rd: restDays, cd: cheatDays, tpl: tplData, menu: menuData, mf: myFoodStore };
    workouts = fx.workouts || []; cardios = fx.cardios || []; dayPplMap = fx.dayPplMap || {}; goalsData = fx.goalsData || {}; restDays = fx.restDays || {};
    if (fx.muscleData !== undefined) muscleData = fx.muscleData;
    if (fx.bwData !== undefined) bwData = fx.bwData;
    if (fx.dbData !== undefined) dbData = fx.dbData;
    if (fx.bodyData !== undefined) bodyData = fx.bodyData;
    if (fx.weightData !== undefined) weightData = fx.weightData;
    if (fx.sleepData !== undefined) sleepData = fx.sleepData;
    if (fx.fatigueData !== undefined) fatigueData = fx.fatigueData;
    if (fx.hiitDays !== undefined) hiitDays = fx.hiitDays;
    if (fx.mealStore !== undefined) mealStore = fx.mealStore;
    if (fx.suppStore !== undefined) suppStore = fx.suppStore;
    if (fx.cheatDays !== undefined) cheatDays = fx.cheatDays;
    if (fx.myFoodStore !== undefined) myFoodStore = fx.myFoodStore;
    if (fx.tplData !== undefined) { tplData = fx.tplData; syncMenuFromTpl(); } /* 診断用：メニューを差し替えて未分類一覧を実データから切り離す（v395） */
    return keep;
  },
  restore: function (keep) {
    workouts = keep.w; cardios = keep.c; dayPplMap = keep.p; goalsData = keep.g;
    if (keep.m !== undefined) muscleData = keep.m;
    if (keep.bw !== undefined) bwData = keep.bw;
    if (keep.db !== undefined) dbData = keep.db;
    if (keep.b !== undefined) bodyData = keep.b;
    if (keep.wt !== undefined) weightData = keep.wt;
    if (keep.sl !== undefined) sleepData = keep.sl;
    if (keep.ft !== undefined) fatigueData = keep.ft;
    if (keep.h !== undefined) hiitDays = keep.h;
    if (keep.ms !== undefined) mealStore = keep.ms;
    if (keep.ss !== undefined) suppStore = keep.ss;
    if (keep.rd !== undefined) restDays = keep.rd;
    if (keep.cd !== undefined) cheatDays = keep.cd;
    if (keep.mf !== undefined) myFoodStore = keep.mf;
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

/* ================= 食品候補（food試作の検索を食事フォームへ、2026-12-07） =================
   ・食品名を打つと候補を出すだけの補助。選ばなければ手入力が従来通り使える（手入力は無改造）
   ・候補タップで食品名とPFC（グラム換算）が既存の欄に入る。グラム変更で再換算。公式辞書はPFCだけ手直しできて微量栄養素のつながりが残り（v465）、名前を変えると外れる
   ・データは foods-data.js（window.PPLFoodData、成分表から整理した524件）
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
    kids: g.ks.map(k => ({ name: k.tn, dispName: k.fn, state: k.st || null, label: k.lb || null, wide: !!k.w, ord: k.ord, kcal: k.kcal, p: k.p, f: k.f, c: k.c, mi: Array.isArray(k.mi) ? k.mi.slice() : null, custom: !!k.cu }))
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
let mcSel = null;    /* 選択中の公式辞書食品 {fn, kcal, p, f, c, mi, gram, edited}（kcal・PFC・miは100gあたり。PFCを手直ししたら直した値を100gあたりに直して持ち、kcalもPFCから計算し直す。名前を変えたら外れる。v465） */
let mcLinked = false;
function mealCandReset(){
  mcSel = null; mcLinked = false; mfSel = null; histSel = null; /* My辞書・履歴の連動も消す（v448・v549） */
  const el = document.getElementById('mealCand');
  if (el) el.innerHTML = '';
}
function mcPfcText(k){ return 'P' + k.p + ' F' + k.f + ' C' + k.c; }
/* 過去品目の組み合わせキー（同名でも値が違えば別候補。除外の照合にも使う） */
function mcHistKey(it){ return JSON.stringify([it.name, it.g || 0, it.kcal, it.p, it.f, it.c]); }
/* 過去の食事記録から候補を引く（新しい順・最大10件・組み合わせごとに最新1件）。
   チート推定品目は候補にしない。除外済みは記録件数が外した時点を超えたら戻す */
function mcHistSearch(q, limit){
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
        else byKey.set(key, { key: key, name: it.name, g: it.g || 0, kcal: it.kcal, p: it.p, f: it.f, c: it.c, date: d, count: 1,
          mi: Array.isArray(it.mi) ? it.mi.slice() : null, miPartial: it.miPartial === true, mf: it.mf || null }); /* 最新品目の微量栄養素と由来を運ぶ（v549） */
      }
    }
  }
  const perName = {};
  return Array.from(byKey.values())
    .filter(h => !(h.key in hidden) || h.count > hidden[h.key])
    .filter(h => { const n = mcNorm(h.name); perName[n] = (perName[n] || 0) + 1; return perName[n] <= 3; }) /* 同名は新しい順に3件まで（v394） */
    .slice(0, limit || 10);
}
function mcHistSelect(h){
  mealItemScaleCandidateOff(); /* 候補を選んだら品目編集の基準は捨てる（v479） */
  mcSel = null; mcLinked = false; mfSel = null; /* 辞書のグラム連動とは別扱い（記録時の値をそのまま入れる） */
  histSel = { name: h.name, mi: Array.isArray(h.mi) ? h.mi.slice() : null,
              miPartial: h.miPartial === true, mf: h.mf || null }; /* 微量栄養素と由来を記録まで運ぶ（v549） */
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
/* My辞書候補（v448 段階2）：よく使う順に最大10件。名前の照合は履歴候補と同じ正規化・トークン */
function mcMyFoodSearch(q){
  const raw = (q || '').trim();
  if (!raw || typeof myFoodStore === 'undefined' || !Array.isArray(myFoodStore)) return [];
  const tokens = mcTokens(raw);
  if (!tokens.length) return [];
  return myFoodStore.map((e, i) => ({ e: e, i: i }))
    .filter(x => { const norm = mcNorm(x.e.name); return tokens.every(t => norm.includes(t)); })
    .sort((a, b) => (b.e.uses - a.e.uses) || (a.i - b.i))
    .slice(0, 10).map(x => x.e);
}
function mcMyFoodFill(){
  if (!mfSel) return;
  const set = (id, v) => { const e = document.getElementById(id); if (e) e.value = v; };
  if (mfSel.unit === 'per100'){
    const gEl = document.getElementById('mealG');
    const gv = gEl ? parseFloat(gEl.value) : NaN;
    const gram = isFinite(gv) && gv > 0 ? gv : 100;
    const r1 = v => (Math.round(v * gram / 10) / 10).toString();
    set('mealP', r1(mfSel.p)); set('mealF', r1(mfSel.f)); set('mealC', r1(mfSel.c));
    const kEl = document.getElementById('mealKcal');
    if (kEl) { kEl.value = String(Math.round(mfSel.kcal * gram / 100)); kEl.dataset.manual = ''; }
  } else {
    /* 1回分は成分固定。グラムを変えても動かさない */
    set('mealP', String(mfSel.p)); set('mealF', String(mfSel.f)); set('mealC', String(mfSel.c));
    const kEl = document.getElementById('mealKcal');
    if (kEl) { kEl.value = String(mfSel.kcal); kEl.dataset.manual = ''; }
  }
}
function mcMyFoodSelect(e){
  mealItemScaleCandidateOff(); /* 候補を選んだら品目編集の基準は捨てる（v479） */
  const nameEl = document.getElementById('mealName');
  const gEl = document.getElementById('mealG');
  mcSel = null; mcLinked = false; /* 公式辞書の連動とは排他 */
  histSel = null;
  mfSel = { id: e.id, name: e.name, unit: e.unit, g: e.g, kcal: e.kcal, p: e.p, f: e.f, c: e.c,
            mi: Array.isArray(e.mi) ? e.mi.slice() : null, miPartial: e.miPartial === true }; /* 登録した微量栄養素も持つ（v549） */
  if (nameEl) nameEl.value = e.name;
  if (gEl){
    if (e.unit === 'per100') { if (!gEl.value) gEl.value = '100'; }
    else gEl.value = e.g > 0 ? String(e.g) : '';
  }
  mcMyFoodFill();
  const el = document.getElementById('mealCand');
  if (el) el.innerHTML = '';
}
function mcRenderForQuery(q){
  const el = document.getElementById('mealCand');
  if (!el) return;
  if (!q){ el.innerHTML = ''; return; }
  const my = mcMyFoodSearch(q);
  const myNames = new Set(my.map(e => mcNorm(e.name)));
  /* 表示されるMy辞書と同名の履歴候補は出さない（表示されない同名は履歴を残す） */
  const hist = mcHistSearch(q, 10 + my.length).filter(h => !myNames.has(mcNorm(h.name))).slice(0, 10); /* 抑制で減った分は次の履歴で埋める */
  mcRenderCand(my, hist, mcSearch(q).slice(0, 40));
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
function mcRenderCand(myFoods, hist, list){
  const el = document.getElementById('mealCand');
  if (!el) return;
  el.innerHTML = '';
  for (const e of (myFoods || [])){
    const row = document.createElement('div');
    row.className = 'mc-hist';
    const pick = document.createElement('button');
    pick.type = 'button'; pick.className = 'mc-hpick mc-mypick';
    const l1 = document.createElement('div'); l1.className = 'mc-hl1';
    const tag = document.createElement('span'); tag.className = 'mc-htag'; tag.textContent = 'My辞書'; l1.appendChild(tag);
    if (Array.isArray(e.mi)){ const mt = document.createElement('span'); mt.className = 'mc-htag'; mt.textContent = '微量'; l1.appendChild(mt); }
    const nm = document.createElement('span'); nm.className = 'mc-hnm'; nm.textContent = e.name; l1.appendChild(nm);
    pick.appendChild(l1);
    const l2 = document.createElement('div'); l2.className = 'mc-hl2';
    l2.textContent = (e.unit === 'per100' ? '100gあたり' : '1回分' + (e.g > 0 ? ' ' + e.g + 'g' : '')) +
      '　' + e.kcal + 'kcal　P' + e.p + '　F' + e.f + '　C' + e.c;
    pick.appendChild(l2);
    pick.onclick = () => mcMyFoodSelect(e);
    row.appendChild(pick);
    el.appendChild(row);
  }
  for (const h of (hist || [])){
    const row = document.createElement('div');
    row.className = 'mc-hist';
    const pick = document.createElement('button');
    pick.type = 'button'; pick.className = 'mc-hpick';
    const l1 = document.createElement('div'); l1.className = 'mc-hl1';
    const tag = document.createElement('span'); tag.className = 'mc-htag'; tag.textContent = '履歴'; l1.appendChild(tag);
    if (Array.isArray(h.mi)){ const mt = document.createElement('span'); mt.className = 'mc-htag'; mt.textContent = '微量'; l1.appendChild(mt); }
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
  mcSel.gram = gram; /* 表示中のPFCが何グラム分か（手直しの換算基準） */
  const r1 = v => v === null ? '' : (Math.round(v * gram / 10) / 10).toString();
  const set = (id, v) => { const e = document.getElementById(id); if (e) e.value = v; };
  set('mealP', r1(mcSel.p)); set('mealF', r1(mcSel.f)); set('mealC', r1(mcSel.c));
  /* kcal欄にもグラム換算値を自動値として入れる（手入力の印は消す。v381。PFC手直し後はPFC計算値） */
  const kEl = document.getElementById('mealKcal');
  if (kEl) { kEl.value = mcSel.kcal === null ? '' : String(Math.round(mcSel.kcal * gram / 100)); kEl.dataset.manual = ''; }
}
/* PFC手直し（v465）：つながりは残し、直した値を今のグラム分として100gあたりに直して持つ。
   kcalはPFCから計算し直す。PFCに空欄・不正値があればその分は不明（null）にしてkcalも空にする */
function mcPfcEdit(){
  if (!mcSel) return;
  const gEl = document.getElementById('mealG');
  const gv = gEl ? parseFloat(gEl.value) : NaN;
  const gram = isFinite(gv) && gv > 0 ? gv : (mcSel.gram > 0 ? mcSel.gram : 100);
  const per100 = id => {
    const e = document.getElementById(id);
    const v = e && e.value !== '' ? parseFloat(e.value) : NaN;
    return isFinite(v) && v >= 0 ? v * 100 / gram : null;
  };
  mcSel.p = per100('mealP'); mcSel.f = per100('mealF'); mcSel.c = per100('mealC');
  mcSel.edited = true; mcSel.gram = gram;
  mcSel.kcal = (mcSel.p !== null && mcSel.f !== null && mcSel.c !== null)
    ? mcSel.p * 4 + mcSel.f * 9 + mcSel.c * 4 : null;
  const kEl = document.getElementById('mealKcal');
  if (kEl) { kEl.value = mcSel.kcal === null ? '' : String(Math.round(mcSel.kcal * gram / 100)); kEl.dataset.manual = ''; }
}
/* 記録する品目に付ける微量栄養素（v465）：公式辞書を選んだまま名前が同じで、グラムとPFCがそろっている時だけ。
   辞書の100gあたりの値を食べるグラムに換算する。extras-meal.js の mealReadFormItem から呼ぶ */
window.mcMiForItem = function (name, gram, pfcAll) {
  if (!mcSel || name !== mcSel.fn || !pfcAll || !(gram > 0)) return null;
  if (!Array.isArray(mcSel.mi) || mcSel.mi.length !== 13) return null; /* 辞書は13種（v477） */
  return mcSel.mi.map(v => Math.round(v * gram / 100 * 10000) / 10000);
};
function mcSelect(k){
  mealItemScaleCandidateOff(); /* 候補を選んだら品目編集の基準は捨てる（v479） */
  const nameEl = document.getElementById('mealName');
  const gEl = document.getElementById('mealG');
  mcSel = { fn: k.dispName, kcal: k.kcal, p: k.p, f: k.f, c: k.c, mi: Array.isArray(k.mi) ? k.mi.slice() : null, gram: 100, edited: false };
  mcLinked = true; mfSel = null; histSel = null; /* My辞書・履歴の連動とは排他 */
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
    if (mfSel && t.value !== mfSel.name) mfSel = null; /* 名前を手直ししたら辞書とのつながりを外す（v448） */
    if (histSel && t.value !== histSel.name) histSel = null; /* 履歴の微量栄養素も同じ（v549） */
    const q = t.value.trim();
    if (!q){ const el = document.getElementById('mealCand'); if (el) el.innerHTML = ''; return; }
    mcRenderForQuery(q);
  } else if (t.id === 'mealG'){
    if (mcLinked && t.value !== '') mcFill(); /* グラムを空にしても連動は切らない（v403）。空の間はkcal・PFCをそのまま置き、入れ直したら計算し直す。空のまま追加・記録すれば表示中の値が品目の値になる */
    if (mfSel && mfSel.unit === 'per100' && t.value !== '') mcMyFoodFill(); /* 100gあたりだけ比例。1回分は成分固定、グラム空でも連動は残す */
    mealItemScaleFill(); /* 品目編集中は元の量を基準にkcal・PFCを比例（v479） */
  } else if (t.id === 'mealKcal'){
    t.dataset.manual = '1'; /* 手入力kcalの印（上書き確認はこの時だけ出す） */
    mcSel = null; mcLinked = false; /* kcalを手直ししたら公式辞書の連動もつながりも切る（v465。PFCだけ直せる） */
    mfSel = null; histSel = null; /* kcalを手直ししたら辞書・履歴とのつながりも外す（v448・v549） */
    mealItemScaleRebase(); /* 品目編集中は直した値を新しい基準にする（v479） */
  } else if (t.id === 'mealP' || t.id === 'mealF' || t.id === 'mealC'){
    if (mcSel) mcPfcEdit(); /* 公式辞書はPFCだけ直せてつながりが残る（v465。グラム比例も続く） */
    mfSel = null; histSel = null; /* My辞書・履歴はPFCを手直ししたらつながりが外れる（v448・v549） */
    mealItemScaleRebase(); /* 品目編集中は直した値を新しい基準にする（v479。kcalは上書きしない） */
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
    '.mc-mypick{padding-right:12px;}' +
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
window.PPLTest.mcMyFoodSearch = mcMyFoodSearch; /* 診断用：My辞書候補（v448） */
window.PPLTest.mcMyFoodSelect = mcMyFoodSelect;
window.PPLTest.mcRenderCand = mcRenderCand;
window.PPLTest.mfSelState = function () { return mfSel; };
window.PPLTest.histSelState = function () { return histSel; }; /* 診断用：履歴候補の微量栄養素連動（v549） */
window.PPLTest.mfReflectTargets = mfReflectTargets; /* 診断用：反映の内訳（v449） */
window.PPLTest.mfUpdateWithReflect = mfUpdateWithReflect;
window.PPLTest.mfHubState = (typeof mfHubState === 'function') ? mfHubState : null;
window.PPLTest.hubMealEntItemsHtml = (typeof hubMealEntItemsHtml === 'function') ? hubMealEntItemsHtml : null;
window.PPLTest.mealState = function () { return { draft: mealDraft.items, listOpen: mealListOpen, editPreset: mealEditPreset, editRecipe: mealEditRecipe }; }; /* 診断用：食事1ページ化（v453） */
window.PPLTest.suppState = function () { return { draft: suppDraft.items, listOpen: suppListOpen, editPreset: suppEditPreset }; }; /* 診断用：サプリ1ページ化（v456） */
window.PPLTest.suppDraftClear = function () { suppDraft = { items: [] }; suppListOpen = ''; suppNameEdit = -1; suppAcc = { e: -1, p: -1, pm: '' }; suppEditPreset = -1; suppEditWork = null; suppEditEntry = null; suppFormMi = []; renderSupp(); };
window.PPLTest.mealDraftClear = function () { mealDraft = { items: [] }; mealListOpen = ''; mealNameEdit = -1; mealRecipeNameEdit = -1; mealRecipeOpen = -1; mealAcc = { e: -1, p: -1, pm: '' }; mealEditPreset = -1; mealEditWork = null; mealEditRecipe = -1; mealRecipeWork = null; mealEditEntry = null; mealItemEdit = null; renderMeal(); };
