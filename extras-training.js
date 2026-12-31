/* extras-training.js：描画入口、タイマー、テンキー、グラフ、ホーム、メニュー、部位対応、身体・睡眠の保存登録
   旧extras.jsをv445で8分割したもの。読み込み順（index.htmlの並び）を変えないこと。
   全ファイルで同じ全体スコープを共有するので、新しい宣言名は既存とぶつからないかgrepで確認すること。 */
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
function fadeFilm() {} /* 金膜は開閉と同時に切り替わる（v494） */
function toggle(h, sel) {
  const body = h && h.nextElementSibling;
  if (!body) return;
  const open = body.classList.contains('hidden');
  if (!open) fadeFilm(h);
  accAnim(body, open, () => body.classList.remove('hidden'), () => body.classList.add('hidden'));
  const ic = h.querySelector(sel);
  if (ic) ic.classList.toggle('is-open', open);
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
      fadeFilm(f.querySelector(':scope > div:first-child'));
      accAnim(c, false, null, () => c.classList.add('hidden'));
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
const PAD_SEL = '.weight-input, .reps-input, #cardioMinutes, #hiitWork, #hiitRest, #hiitRounds, #mealG, #mealKcal, #mealP, #mealF, #mealC, #mfG, #mfKcal, #mfP, #mfF, #mfC, #suppG, #stockTotal, #stockDaily, .mr-gin, .mr-fin, .smi-in';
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
const padKind = el => (el.id === 'stockTotal' || el.id === 'stockDaily') ? 'amt' : el.classList.contains('mr-fin') ? 'fg' : (el.id === 'mealG' || el.id === 'mfG' || el.id === 'suppG' || el.classList.contains('mr-gin')) ? 'g' : (el.id === 'mealKcal' || el.id === 'mfKcal') ? 'mealkcal' : (el.id === 'mealP' || el.id === 'mealF' || el.id === 'mealC' || el.id === 'mfP' || el.id === 'mfF' || el.id === 'mfC') ? 'pfc' : el.classList.contains('smi-in') ? 'smi' : el.id === 'cardioMinutes' ? 'min' : el.id === 'bdKcal' ? 'kcal' : (el.id === 'hiitWork' || el.id === 'hiitRest') ? 'sec' : el.id === 'hiitRounds' ? 'round' : el.classList.contains('weight-input') ? 'kg' : 'rep';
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
  /* Myレシピのグラム欄・完成重量欄は、テンキーをボタンの下に差し込む（v325。画面下固定だとボタンが隠れてスクロールもできない） */
  const host = (el.classList.contains('mr-gin') || el.classList.contains('mr-fin')) ? el.closest('.ml-rcard, .hub-rcard') : null;
  const slot = host ? host.querySelector('.mr-padslot') : null;
  if (slot) { slot.appendChild(padEl); padEl.classList.add('np-inline'); }
  else { document.body.appendChild(padEl); padEl.classList.remove('np-inline'); }
  padEl.classList.toggle('np-over', !!(el.closest && el.closest('#exDetail, #achPage, #menuEditor, #bodyPage, #mealPage, #myFoodPage, #mealSuppTab, #mealHomeTab, #hubPage'))); /* 全画面ページの中の入力欄では、テンキーをページより手前に出す */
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
      const nx = document.getElementById(padInput.id === 'mfKcal' ? 'mfP' : 'mealP');
      if (nx) { openPad(nx); return; }
    }
    if (kind === 'pfc') {
      const nx = padInput.id === 'mealP' ? document.getElementById('mealF') : padInput.id === 'mealF' ? document.getElementById('mealC')
        : padInput.id === 'mfP' ? document.getElementById('mfF') : padInput.id === 'mfF' ? document.getElementById('mfC') : null;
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
  const hasRm = big && Array.isArray(rm) && rm.length === n && rm.some(x => x > 0); /* rm の null（推定1RMが出ない日）は線・数字・目盛りから外す（v537） */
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
    const valid = rm.map((y, i) => y > 0 ? i : -1).filter(i => i >= 0);
    const mn2 = Math.min(...valid.map(i => rm[i])), mx2 = Math.max(...valid.map(i => rm[i])), r2 = (mx2 - mn2) || 1;
    P2 = rm.map((y, i) => y > 0 ? [ppx + (xsOk ? ax.xs[i] : i / (n - 1)) * (w - 2 * ppx), h - pb - (y - mn2) / r2 * (h - pt - pb)] : null);
    let d2 = '';
    valid.forEach((i, k) => { d2 += (k && valid[k - 1] === i - 1 ? ' L' : ' M') + f(P2[i][0]) + ',' + f(P2[i][1]); });
    const L2 = P2[valid[valid.length - 1]];
    s += '<path class="ln-rm" pathLength="1" d="' + d2.trim() + '" fill="none" stroke="#d96b66" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>' +
      '<circle cx="' + f(L2[0]) + '" cy="' + f(L2[1]) + '" r="8" fill="#d96b66" opacity=".18"/>' +
      '<circle cx="' + f(L2[0]) + '" cy="' + f(L2[1]) + '" r="3.2" fill="#c0605a"/>';
  }
  s += '<circle cx="' + f(L[0]) + '" cy="' + f(L[1]) + '" r="' + (big ? 9 : 7) + '" fill="' + AG + '" opacity=".18"/>' +
    '<circle cx="' + f(L[0]) + '" cy="' + f(L[1]) + '" r="' + (big ? 3.5 : 2.5) + '" fill="' + AH + '"/>';
  if (big && goal > 0 && hasRm) { /* 目標ライン（推定1RMの目盛りに合わせた破線＋左端にラベル。範囲外は端に寄せる） */
    const rmv = rm.filter(x => x > 0), mn = Math.min(...rmv), mx = Math.max(...rmv), r = (mx - mn) || 1;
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
      let ly = q[1] - 10, y2 = (P2 && P2[i]) ? Math.min(h - pb - 2, P2[i][1] + 15) : 0;
      if (P2 && P2[i] && Math.abs(ly - y2) < 13) { /* 2本の線が近いときは数字同士が重ならないよう上下へ逃がす */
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
      if (P2 && P2[i]) {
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

/* ===== 実効重量（v537：自重種目の第二段階。★登録済み種目は入力重量＋その日以前で一番新しい体重。
   体重記録がその日以前に無ければ加重分だけ。未登録種目は入力重量のまま。日付が渡らない呼び出しでは
   体重分を足さない（最新体重を過去のセットへ誤って足さない）。0.1kg単位に丸める。
   入力・保存形式は今のまま（自重0／加重は足した分）。体重参照は日付順の二分探索。
   v559：ダンベル種目（★登録済み）は入力が片側（1個）分として2倍換算する。併用時は入力×2＋体重で、
   体重は2倍しない。ダンベルの2倍は日付に依らない） ===== */
function effWeight(set, name, ds) {
  let w = Math.round((Number(set && set.weight) || 0) * 10) / 10;
  if (isDbExercise(name)) w = Math.round(w * 2 * 10) / 10;
  if (!ds || !isBwExercise(name)) return w;
  const bw = weightOnOrBefore(ds);
  return bw === null ? w : Math.round((w + bw) * 10) / 10;
}
/* ===== 推移の計算式（全種目を Σ(実効重量+回数×0.1) で統一。真の総負荷 Σ(実効重量×回数) とは別物） ===== */
function metric(sets, name, ds) {
  return Number(sets.reduce((a, s) => a + effWeight(s, name, ds) + s.reps * 0.1, 0).toFixed(1));
}

/* ===== 推定1RM（その日の全セット中の最大値：実効重量 × (1 + 回数 / 30)） ===== */
function est1RM(sets, name, ds) {
  let max = 0;
  sets.forEach(s => {
    const ew = effWeight(s, name, ds);
    if (ew > 0 && s.reps > 0) {
      const v = ew * (1 + s.reps / 30);
      if (v > max) max = v;
    }
  });
  return Number(max.toFixed(1));
}
function seriesAll(name) {
  const map = {};
  workouts.filter(w => w.name.trim() === name).forEach(w => { (map[w.dateStr] = map[w.dateStr] || []).push(...w.setList); });
  return Object.keys(map).sort().map(d => ({ d, v: metric(map[d], name, d), rm: est1RM(map[d], name, d) }));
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
/* ===== PRの種類判定：最大重量／推定1RM／同重量回数／総負荷量（最大重量・推定1RM・総負荷量は実効重量。
   回数PRのキーは入力重量（加重分）で、純自重（入力0）は★登録済み種目だけキーを持つ（v537）） ===== */
function prStats(sets, name, ds) {
  const st = { maxW: 0, rm: est1RM(sets, name, ds), vol: metric(sets, name, ds), repsAt: {}, maxRep: 0 };
  const bwOn = isBwExercise(name);
  sets.forEach(x => {
    const ew = effWeight(x, name, ds);
    if (ew > st.maxW) st.maxW = ew;
    if (x.reps > st.maxRep) st.maxRep = x.reps;
    if ((x.weight > 0 || bwOn) && x.reps > 0) { const k = String(x.weight || 0); if (!st.repsAt[k] || x.reps > st.repsAt[k]) st.repsAt[k] = x.reps; }
  });
  return st;
}
function prPastBest(map, self, name) {
  const best = { maxW: 0, rm: 0, vol: 0, maxRep: 0, repsAt: {} };
  let has = false;
  Object.keys(map).forEach(d => {
    if (d === self) return;
    has = true;
    const st = prStats(map[d], name, d);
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
  const ws = Object.keys(now.repsAt);
  if (ws.length) {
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
  const past = prPastBest(map, dateStr, name);
  return { name: name, dateStr: dateStr, hasPrev: past.has, best: past.best, before: map[dateStr] ? prStats(map[dateStr], name, dateStr) : PR_ZERO };
};
function prJudge(snap) {
  if (!snap || !snap.hasPrev) return null;
  const sets = dayMetrics(snap.name)[snap.dateStr];
  if (!sets) return null;
  return prJudgeTypes(prStats(sets, snap.name, snap.dateStr), snap.best, snap.before);
}
window.prCheck = function (snap) { return prJudge(snap) !== null; }; /* 診断ページ互換のため真偽値を返す */
window.prTitle = function (snap) { const t = prJudge(snap); return t ? PR_TITLES[t] : null; };
/* その日がPR日か（種類不問）：ゴリラのひと言とホームのPRメダルの点灯条件（新しい判定に統一） */
function isPR4(name, today) {
  const map = dayMetrics(name);
  if (!map[today]) return false;
  const past = prPastBest(map, today, name);
  if (!past.has) return false;
  return prJudgeTypes(prStats(map[today], name, today), past.best, PR_ZERO) !== null;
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
/* セットの表示（v535の表示を維持。計算は v537 で effWeight に統一）
   登録済み種目だけ、0kgは「自重 × 10回」、加重はその日の体重（無ければそれ以前で一番新しい）を足して
   「75kg × 8回（自重65＋加重10）」。その日以前に体重記録がなければ「加重 +10kg × 8回」。
   未登録種目は従来表示のまま。
   v559：ダンベル種目は合計＋括弧併記「40kg × 8回（片側20kg）」。自重との併用は
   「85kg × 8回（自重65＋片側10kg×2）」、体重記録が無ければ「20kg × 8回（片側10kg×2）」。
   自重のみで0kgの種目にダンベル登録があっても「自重 × 回数」のまま（2倍する入力が無い） */
const bwFmtNum = x => String(Math.round(x * 10) / 10);
function isBwExercise(name) { return !!name && bwData.includes(String(name).trim()); }
function isDbExercise(name) { return !!name && dbData.includes(String(name).trim()); }
/* 種目名の後の補助文字（v559）：自重／ダンベル。両方登録は「自重・ダンベル」。名前前の★は廃止 */
function exTagHtml(name) {
  const tags = [];
  if (isBwExercise(name)) tags.push('自重');
  if (isDbExercise(name)) tags.push('ダンベル');
  return tags.length ? '<span class="ex-tag">' + tags.join('・') + '</span>' : '';
}
function weightOnOrBefore(ds) {
  /* weightData は日付順（sanitize・保存時に整列）。二分探索でその日以前の最後の記録を引く。
     ds が無い時は最新（表示の旧呼び出し用。effWeight は ds 必須でここへ来ない） */
  let lo = 0, hi = weightData.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (!ds || weightData[mid].d <= ds) lo = mid + 1; else hi = mid;
  }
  for (let i = lo - 1; i >= 0; i--) { if (weightData[i].kg > 0) return weightData[i].kg; }
  return null;
}
function fmtSet(s, name, ds) {
  const bwOn = isBwExercise(name), dbOn = isDbExercise(name);
  if (!bwOn && !dbOn) return s.weight ? s.weight + 'kg × ' + s.reps + '回' : s.reps + '回';
  if (bwOn && !s.weight) return '自重 × ' + s.reps + '回';
  if (!s.weight) return s.reps + '回';
  if (dbOn && !bwOn) return bwFmtNum(s.weight * 2) + 'kg × ' + s.reps + '回（片側' + bwFmtNum(s.weight) + 'kg）';
  const bw = weightOnOrBefore(ds);
  if (dbOn) { /* 併用：入力×2＋体重。体重記録が無ければ入力×2だけを合計として出す */
    if (bw === null) return bwFmtNum(s.weight * 2) + 'kg × ' + s.reps + '回（片側' + bwFmtNum(s.weight) + 'kg×2）';
    return bwFmtNum(bw + s.weight * 2) + 'kg × ' + s.reps + '回（自重' + bwFmtNum(bw) + '＋片側' + bwFmtNum(s.weight) + 'kg×2）';
  }
  if (bw === null) return '加重 +' + bwFmtNum(s.weight) + 'kg × ' + s.reps + '回';
  return bwFmtNum(bw + s.weight) + 'kg × ' + s.reps + '回（自重' + bwFmtNum(bw) + '＋加重' + bwFmtNum(s.weight) + '）';
}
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
const DAY_LINE_LABEL = { PUSH: 'PUSH', PULL: 'PULL', LEGS: 'LEGS', OTHER: 'Other', PPL_OTHER: 'Other', UL_OTHER: 'Other', FB_OTHER: 'Other', BRO_OTHER: 'Other', UPPER: 'Upper', LOWER: 'Lower', FULL: 'Full Body', CHEST: 'Chest', BACK: 'Back', LEG: 'Legs', SHOULDER: 'Shoulder & Arms' };
function daysLineOf(def) { return def.days.map(t => DAY_LINE_LABEL[t] || t).join(' → '); }
/* 分割選択に出す回し方・説明（v592）：その分割で Other を出さない設定がオンなら、Other の分を出さない */
function splitDaysLine(id) { return visibleDaysOf(id).map(t => DAY_LINE_LABEL[t] || t).join(' → '); }
function splitGloss(id) { const g = (SPLITS[id] || SPLITS.PPL).gloss; return otherHideOn(id) ? g.replace('＋その他', '') : g; }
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
      (id === cur ? ' aria-current="true"' : '') + '><span class="pk-name">' + SPLITS[id].name + '</span><span class="pk-line">' + splitGloss(id) + '</span><span class="pk-line">' + splitDaysLine(id) + '</span></button>').join('') +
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
  renderCalendar(); /* カレンダー下の回し方も表示中の分割へ揃える（v499） */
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
      (id === cur ? ' aria-current="true"' : '') + '><span class="pk-name">' + SPLITS[id].name + '</span><span class="pk-line">' + splitGloss(id) + '</span><span class="pk-line">' + splitDaysLine(id) + '</span></button>').join('') +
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
   （前の分割の部位など）や今日の記録の部位が初日より優先されてしまうため。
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
/* 回転の次の部位（v521「今日の一手」の入れ替え）：記録した部位の並び seq（古い順）から次を導出する。
   基本は最後に記録した部位の次。直近2回が「1つ飛ばして記録した」並びなら、飛ばした部位が次に戻ってくる
   （例 PULL→Other の次は LEGS）。直近2回が「入れ替えの組を消化した」並びなら、済んだ部位を飛ばす
   （例 Other→LEGS の次は PUSH）。新しい保存キーは作らず、記録の削除・修正・休息日・分割変更にも
   導出がそのまま追随する。Full Body（2部位）は判定が成り立たないので対象外で、常に最後の次 */
function rotationNextType(def, seq, id) {
  /* v592：分割IDが渡されたら「出さない」設定を反映した並びで回す（過去の Other 記録は seq 側で除かれている） */
  const days = id ? visibleDaysOf(id) : def.days, n = days.length;
  if (!seq.length) return days[0];
  const i = days.indexOf(seq[seq.length - 1]);
  if (i < 0) return days[0];
  const next = days[(i + 1) % n];
  if (n <= 2 || seq.length < 2) return next;
  const s = seq[seq.length - 2];
  /* 入れ替えの組を消化した直後（例 Other→LEGS→PUSH）：そのまま次の部位へ進む。
     これを見ないと「LEGS→PUSHでOtherを飛ばした」と誤判定してOtherが戻ってきてしまう。
     3部位のUpper/Lowerは組の判定（下）で成り立つので対象外 */
  if (n >= 4 && seq.length >= 3) {
    const t = seq[seq.length - 3], ti = days.indexOf(t);
    if (ti >= 0 && s === days[(ti - 1 + n) % n] && seq[seq.length - 1] === days[(ti + 1) % n]) return next;
  }
  if (s === days[(i - 2 + n) % n]) return days[(i - 1 + n) % n];
  if (s === next) return days[(i + 2) % n];
  return next;
}
/* 導出に使う記録部位の並び：anchor 以降で、その分割の並びに含まれる記録日だけ（今日より前） */
function rotationSeq(id, def, anchor, today) {
  const days = visibleDaysOf(id); /* v592：「出さない」オンでは過去の Other の日を導出の並びから除く（記録は書き換えない） */
  return dayList()
    .filter(d => d < today && (!anchor || d >= anchor) && days.includes(typeForSplit(pplOf(d), id)))
    .map(d => typeForSplit(pplOf(d), id));
}
function todayType(noOverride) {
  const today = dstr(new Date());
  if (!noOverride && override && override.day === today) return override.type; /* ホームの閲覧切替（homeType）はトップの「今日の部位」には効かせない */
  const days = dayList();
  if (days.includes(today)) return typeForSplit(pplOf(today), splitId);
  const def = splitDef();
  /* 今日の部位を先に決めた場合（トップの矢印・日シートの先行指定）：今日のラベルが先行登録されていて、
     使う分割の並びに含まれていればそれを今日の部位とする。並びに無いラベル（別分割の時代のもの等）は無視する。
     記録しなければ翌日以降の導出には効かない（導出は記録した日だけを見るため） */
  if (visibleDaysOf(splitId).includes(typeForSplit(dayPplMap[today], splitId))) return typeForSplit(dayPplMap[today], splitId); /* v592：Other 先行登録は「出さない」オンの間は無視する（ラベルは消さない） */
  /* anchor（分割が有効になった日）があるときは、それ以降の記録日だけから導出する。anchor 以降に記録が無ければ分割の初日。
     anchor が無い（従来の利用者）は従来どおり全記録日から導出する。入れ替えの導出は rotationNextType（v521） */
  return rotationNextType(def, rotationSeq(splitId, def, splitAnchor, today), splitId);
}
window.todayType = todayType; /* index.html の saveWorkout が、保存前に今日の部位を決めるのに使う */
/* 見る切り替え用：指定した分割での「今日のタイプ」導出。使う側の todayType は変えず、こちらは
   その分割の anchor 以降・その分割の定義に含まれるラベルの記録日だけから導出する。
   今日の記録ラベルがその分割の定義に無い場合は「その分割では今日はまだ実施なし」として導出を続ける */
function todayTypeForView(id) {
  const def = SPLITS[id] || SPLITS.PPL;
  const today = dstr(new Date());
  const days = dayList();
  if (days.includes(today) && def.days.includes(typeForSplit(pplOf(today), id))) return typeForSplit(pplOf(today), id);
  const anchor = splitAnchors[id] || null;
  return rotationNextType(def, rotationSeq(id, def, anchor, today), id);
}
/* トップの矢印で今日の部位を切り替える（dir は -1＝前の部位／+1＝次の部位。回し方の並びの中で一周する）。
   選んだ部位は今日のラベルとして先行登録するだけ（新しい保存キーは作らない）。記録すればそのまま確定し、
   記録しなければ翌日以降には効かない。見るモードと、今日すでに記録がある時は切り替えない */
window.shiftTodayType = function (dir) {
  if (viewSplitId !== splitId) return;
  const today = dstr(new Date());
  if (workouts.some(w => w.dateStr === today)) return;
  const days = visibleDaysOf(splitId); /* v592：矢印の付け替えも Other を飛ばす */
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
/* メニューの保存キーは従来のまま変えない（v460で記録側の Other 名を分けても、メニューを移さない）。
   PPL 用は 'OTHER'、それ以外の分割は 'OTHER_' + 分割ID（OTHER_UL／OTHER_FB／OTHER_BRO）という別キーで持ち、共有しない */
const MENU_KEYS = ['PUSH', 'PULL', 'LEGS', 'OTHER', 'UPPER', 'LOWER', 'FULL', 'CHEST', 'BACK', 'LEG', 'SHOULDER', 'A', 'B'].concat(SPLIT_IDS.filter(id => id !== 'PPL' && id !== 'AB').map(id => 'OTHER_' + id)); /* A/B Full BodyにOtherの日は無いのでOTHER_ABは作らない（v568） */
function menuKey(split, t) {
  const os = splitOfOtherType(t);
  if (os) return os === 'PPL' ? 'OTHER' : 'OTHER_' + os;
  return t === 'OTHER' && split !== 'PPL' && split !== 'AB' ? 'OTHER_' + split : t; /* AB表示中の保持用OTHERは共通キーへ寄せる（OTHER_ABは無い） */
}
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
  MENU_KEYS.forEach(k => {
    const d = days.filter(x => menuKey(splitOfOtherType(pplOf(x)) || 'PPL', pplOf(x)) === k).pop();
    if (d) workouts.filter(w => w.dateStr === d).forEach(w => { const n = w.name.trim(); if (!m[k].on.includes(n)) m[k].on.push(n); });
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
/* ===== 自重種目の登録リスト（simple_bw_exercises：[種目名]）。保存の窓口（transact）へ登録（v535）
   v537：総負荷量・推定1RM・PR・部位別負荷量まで effWeight で体重分を計算に入れる（過去も全部計算し直す） ===== */
const rawBwList = loadJson('simple_bw_exercises', []);
let bwData = [];
if (!Array.isArray(rawBwList)) { if (rawBwList) keepBroken('simple_bw_exercises', rawBwList); }
else if (typeof sanitizeBwExercises === 'function') { const bst = { skipped: 0 }; bwData = sanitizeBwExercises(rawBwList, bst); if (bst.skipped > 0) keepBroken('simple_bw_exercises', rawBwList); } /* 起動時も復元時と同じ検証をかける */
PARTS.bw = {
  keys: ['simple_bw_exercises'],
  get: () => bwData,
  set: v => { bwData = Array.isArray(v) ? v : []; },
  save: () => writeJson('simple_bw_exercises', bwData)
};
/* ===== ダンベル種目の登録リスト（simple_db_exercises：[種目名]、v559。自重種目と同型。
   入力が片側（1個）分の種目を登録し、計算は2倍換算・表示は合計＋括弧併記。保存の窓口へ登録） ===== */
const rawDbList = loadJson('simple_db_exercises', []);
let dbData = [];
if (!Array.isArray(rawDbList)) { if (rawDbList) keepBroken('simple_db_exercises', rawDbList); }
else if (typeof sanitizeBwExercises === 'function') { const dst = { skipped: 0 }; dbData = sanitizeBwExercises(rawDbList, dst); if (dst.skipped > 0) keepBroken('simple_db_exercises', rawDbList); } /* 起動時も復元時と同じ検証をかける */
PARTS.db = {
  keys: ['simple_db_exercises'],
  get: () => dbData,
  set: v => { dbData = Array.isArray(v) ? v : []; },
  save: () => writeJson('simple_db_exercises', dbData)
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
/* キーワード表（係数は手で選べる 0.3/0.5/1.0 に寄せた目安。v476。specific なものから順に照合し、最初に当たったものを候補にする。「エクステンション」単独は腕・脚で逆になるため候補を出さない＝承認ポイントC） */
const MUSCLE_RULES = [
  /* 具体的な名前を先に：インクラインカール／インクラインサイドレイズが上部胸に誤爆しないよう、
     カール・サイドレイズ系はインクラインより前に置く（v395）。グルートキックバックはキックバックより前 */
  ['グルートキックバック', { glutes: 1, hams: 0.3 }],
  ['サイドレイズ', { deltSide: 1, deltFront: 0.3 }],
  ['レッグカール', { hams: 1 }],
  ['ハンマーカール', { forearm: 1, biceps: 1 }],
  ['ゾットマン', { biceps: 1, forearm: 1 }],
  ['ワイドラット', { lats: 1, upperBack: 0.3, deltRear: 0.3, biceps: 0.3 }],
  ['パラレルラット', { lats: 1, biceps: 0.5, upperBack: 0.3, deltRear: 0.3 }],
  ['ラット', { lats: 1, biceps: 0.5, deltRear: 0.3 }],
  ['プルオーバ', { lats: 1, chest: 0.3, triceps: 0.3 }] /* 正規化で末尾の「ー」が落ちるためキーワードも末尾なし */,
  ['ハンギングツイスト', { abs: 1, forearm: 0.3 }],
  ['ハンギング', { abs: 1, forearm: 0.3 }],
  ['ルーマニアン', { hams: 1, glutes: 1, erector: 0.5, forearm: 0.3 }],
  ['ブルガリアン', { glutes: 1, quads: 1, hams: 0.3 }],
  ['ベントオーバー', { upperBack: 1, lats: 1, biceps: 0.5, deltRear: 0.5, erector: 0.3 }],
  ['ワンハンド', { lats: 1, upperBack: 0.5, biceps: 0.3, deltRear: 0.3 }],
  ['シーテッド', { upperBack: 1, lats: 0.5, biceps: 0.5, deltRear: 0.5 }],
  ['カール', { biceps: 1, forearm: 0.3 }],
  ['インクラインフライ', { upperChest: 1, chest: 0.5, triceps: 0.5, deltFront: 0.5 }] /* 従来のインクライン判定と同じ候補を保つ */,
  ['インクライン', { upperChest: 1, chest: 0.5, triceps: 0.5, deltFront: 0.5 }],
  ['レッグエクステンション', { quads: 1 }],
  ['レッグプレス', { quads: 1, glutes: 0.5, hams: 0.3 }],
  ['レッグレイズ', { abs: 1 }],
  ['ヒップスラスト', { glutes: 1, hams: 0.5 }],
  ['アブダクション', { glutes: 1 }], /* アダクションは対応部位が16部位にないので候補を出さない（部分一致もしない） */
  ['バックエクステンション', { erector: 1, glutes: 0.5, hams: 0.5 }],
  ['デッドリフト', { glutes: 1, erector: 1, hams: 1, upperBack: 0.5, forearm: 0.5, lats: 0.3 }],
  ['スクワット', { quads: 1, glutes: 1, hams: 0.3, erector: 0.3 }],
  ['ランジ', { glutes: 1, quads: 1, hams: 0.3 }],
  ['カーフ', { calves: 1 }],
  ['ナロー', { triceps: 1, chest: 0.5, deltFront: 0.3 }],
  ['デクライン', { chest: 1, triceps: 0.5, deltFront: 0.3 }],
  ['ダンベルベンチ', { chest: 1, upperChest: 0.3, triceps: 0.3, deltFront: 0.3 }],
  ['ベンチ', { chest: 1, upperChest: 0.3, triceps: 0.5, deltFront: 0.3 }],
  ['ランドマイン', { deltFront: 1, upperChest: 1, triceps: 0.5, chest: 0.3 }],
  ['ディップス', { chest: 1, triceps: 0.5, deltFront: 0.3 }],
  ['チェストプレス', { chest: 1, triceps: 0.3, deltFront: 0.3 }],
  ['ペックデック', { chest: 1, deltFront: 0.3 }],
  ['クロスオーバ', { chest: 1, deltFront: 0.3 }],
  ['腕立て伏せ', { chest: 1, triceps: 0.5, deltFront: 0.3, upperChest: 0.3 }],
  ['プッシュアップ', { chest: 1, triceps: 0.5, deltFront: 0.3, upperChest: 0.3 }],
  ['フライ', { chest: 1, upperChest: 0.3, deltFront: 0.3 }],
  ['ショルダー', { deltFront: 1, deltSide: 0.5, triceps: 0.5 }],
  ['リアレイズ', { deltRear: 1, upperBack: 0.3 }],
  ['リア', { deltRear: 1, upperBack: 0.3 }],
  ['フェイスプル', { deltRear: 1, upperBack: 0.5, deltSide: 0.3 }],
  ['シュラッグ', { upperBack: 1, forearm: 0.3 }],
  ['プレスダウン', { triceps: 1 }],
  ['トライセプスエクステンション', { triceps: 1 }],
  ['フレンチプレス', { triceps: 1 }],
  ['キックバック', { triceps: 1 }],
  ['スカルクラッシャー', { triceps: 1 }],
  ['懸垂', { lats: 1, biceps: 0.5, upperBack: 0.3, deltRear: 0.3 }],
  ['チンニング', { lats: 1, biceps: 0.5, upperBack: 0.3, deltRear: 0.3 }],
  ['プルアップ', { lats: 1, biceps: 0.5, upperBack: 0.3, deltRear: 0.3 }],
  ['アップライトロ', { deltSide: 1, upperBack: 0.5, biceps: 0.3 }] /* 同上：末尾の「ー」なし */,
  ['ロー', { upperBack: 1, lats: 1, biceps: 0.5, deltRear: 0.3 }],
  ['レイズ', { deltSide: 1, deltFront: 0.3 }],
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
function lastRec(name, today, type) {
  /* A/B Full Bodyでは同側（AならAの日）の前回だけを出す（v568）。同じ種目がA/B両メニューにある時、昨日の反対側に引っ張られないため。他分割は従来どおり種目の直近 */
  return workouts.filter(w => w.name.trim() === name && w.dateStr < today && ((type !== 'A' && type !== 'B') || pplOf(w.dateStr) === type)).sort((a, b) => (a.dateStr < b.dateStr ? -1 : 1)).pop() || null;
}

