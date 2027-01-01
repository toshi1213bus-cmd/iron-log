/* extras-top.js：トップ、食事モード入口、回復量詳細、微量栄養素
   旧extras.jsをv445で8分割したもの。読み込み順（index.htmlの並び）を変えないこと。
   全ファイルで同じ全体スコープを共有するので、新しい宣言名は既存とぶつからないかgrepで確認すること。 */
/* ===== トップページ（玄関）と共通ページ（データ／ヘルプ／食事／種目の編集） =====
   起動はトップ（カレンダー＋筋トレ・食事・データ・ヘルプの入口）。筋トレ側は今まで通り下タブで動き、
   トップへは下タブの「トップ」で戻る。共通ページは他の全画面ページと同じ履歴レイヤー（戻るで閉じる） */
let setEl = null, helpEl = null, mealEl = null, editEl = null, fitEntered = false;
/* トップの栄養枠の中身（v425で対比表示に）：合計と実TDEEを同じ32pxで横並びにし、
   結論行は目標までの残り（超過時は「○kcal多い」、赤くしない）。水分行は呼び出し側。
   実TDEEが出せない時・信頼度が低い時は従来の文言と扱いのまま。
   右下は自動目標の更新日と前回差（v470。手入力中は固定中、信頼度低下で更新できない週は維持中） */
function topNutritionHtml(d) {
  const tk = mealDayKcal(d);
  const s = mealDayPfc(d); /* PFCは入力済み分だけ合計し、未入力は赤注記で示す（v381） */
  const bc = bodyCalc();
  const r = realTdeeCalc();
  const bar = (v, t) => '<div class="ml-bar"><i style="width:' + (t > 0 ? Math.min(100, v / t * 100) : 0) + '%"></i></div>';
  const pf1 = (lb, has, v, t) => '<div class="ml-pf1"><span>' + lb + '</span>' + bar(v, t) + '<b>' + (has ? mlFmt1(v) : '—') + '/' + t + 'g</b></div>';
  const diff = bc ? bc.kcal - tk : 0;
  const concl = !bc ? '' : diff > 0 ? '目標' + mlFmt(bc.kcal) + 'kcalまであと' + mlFmt(diff) + 'kcal'
    : diff < 0 ? '目標' + mlFmt(bc.kcal) + 'kcalより' + mlFmt(-diff) + 'kcal多い'
    : '目標' + mlFmt(bc.kcal) + 'kcalちょうど';
  const propHtml = !bc ? ''
    : bc.manual ? '<span class="rt-prop">手入力で固定中</span>'
    : bc.auto && autoTargetDue() && r.ok && !r.autoEligible ? '<span class="rt-prop">目標は維持中</span>'
    : bc.auto && bc.autoDate ? '<span class="rt-prop">' + fmtD(bc.autoDate) + '更新' +
      (bc.autoPrev ? ' ' + (bc.kcal - bc.autoPrev >= 0 ? '+' : '−') + Math.abs(bc.kcal - bc.autoPrev) : '') + '</span>' /* 幅実測：前回は根拠側だけ（v470） */
    : '';
  const rightNum = r.ok
    ? '<div class="rt-num"><span class="rt-approx">約</span> <b>' + nf(r.tdee) + '</b> <span>kcal</span></div>'
    : '<div class="rt-num rt-none">まだ出せません</div>';
  const sub = r.ok
    ? '<div class="rt-sub rt-subrow tc-sub"><span>食事' + r.mealN + '日／体重' + r.weightN + '件</span>' + propHtml + '</div>'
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
    note = '<div class="rt-note">あなたの記録から出すため、記録がそろうと、ここに内訳が出ます。</div>';
  }
  /* 根拠は出せない時も常に出す（v384）：区切り直し・取り消しの導線を根拠の中に置くため */
  return '<div class="tc-grid"><div class="tc-lb">合計</div>' +
    '<div class="tc-lb"><span>実TDEE<span class="tc-gloss">維持カロリー</span></span></div>' +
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
  if (ev && ev.target && ev.target.closest && ev.target.closest('.tt-arrow')) return; /* 矢印は部位切替専用（遅延・遷移・発光なし） */
  if (ev && ev.target && ev.target.closest && ev.target.closest('.rt-basis')) return; /* 見出し横の根拠ボタンは枠タップと干渉させない（v512。キーボード操作含む） */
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
/* トップの枠見出し（v499）：legend を枠の上辺いっぱいに広げ、見出しは左、操作は右へ置く。
   legend が切る上辺は、見出しと操作の間の金線（.top-legend-line）でつなぎ直す。
   背景色の patch で枠線を隠さない。legend は fieldset の最初の子でないと効かない */
function topLegendHtml(title, actsHtml, titleCls, titleExtraHtml) {
  return '<legend class="top-legend"><span class="top-legend-in"><span class="top-legend-line top-legend-edge" aria-hidden="true"></span>' +
    '<span class="top-legend-title"><span class="' + (titleCls || 'mh-h') + '">' + title + '</span>' + (titleExtraHtml || '') + '</span>' +
    '<span class="top-legend-line top-legend-mid" aria-hidden="true"></span>' +
    '<span class="top-legend-acts">' + (actsHtml || '') + '</span>' +
    '<span class="top-legend-line top-legend-edge" aria-hidden="true"></span></span></legend>';
}
/* 回し方（v499）：カレンダーの斜線凡例の下へ移した。今日の部位だけ金、反応なし。
   v525：種目の進捗・未設定表示は今日の部位枠から回し方の後ろへ移した（枠の下余白を消すため）。
   全部完了の日は進捗を出さず、完遂朱印が今日の部位枠に出る。休息日も出さない */
function topRotationHtml() {
  const type = viewSplitId !== splitId ? todayTypeForView(viewSplitId) : todayType(true);
  const today = dstr(new Date());
  let prog = '';
  if (dayKind(today) !== 'rest') {
    ensureMenu();
    const names = menuData[menuKey(viewSplitId, type)].on;
    const doneN = names.filter(n => workouts.some(w => w.dateStr === today && w.name.trim() === n)).length;
    if (!names.length) prog = '種目未設定';
    else if (doneN < names.length) prog = doneN + '/' + names.length + ' 種目完了';
  }
  return '<div class="cal-rot" aria-hidden="true">' + visibleDaysOf(viewSplitId).map(t => '<span class="cal-rot-day' + (t === type ? ' cur' : '') + '">' + (DAY_LINE_LABEL[t] || t) + '</span>').join('<span class="cal-rot-arrow"> → </span>') + /* v592：「出さない」オンでは「→ Other」なし */
    (prog ? '<span class="cal-rot-prog">' + prog + '</span>' : '') + '</div>';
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
/* トップの回復量セクション（v319、v418で枠＋legend見出し）：円グラフは recoveryHtml。
   見出し横は薄灰補助をやめて「根拠 ›」（v512。実TDEEと置き場所をそろえる）。右の「開く ›」は残す */
function topRecoveryHtml() {
  return topLegendHtml('回復量（目安）', '<span class="top-act">開く ›</span>', null,
    '<button type="button" class="rt-basis" aria-label="回復量の根拠" onclick="event.stopPropagation();showRecoveryBasis()">根拠 ›</button>') + viewNoteHtml() + recoveryHtml() + todayMoveHtml();
}
/* 今日の一手（v521）：回復量の円の下に1文。今日の部位の回復％で強度を言い（90%以上通常・70〜89%控えめ・
   70%未満軽め、円の色分けと同じ基準）、疲労感が強い日は一段下げて理由を添える。「休む」とは言わない。
   入れ替え提案は今日の部位が70%未満の時だけ、次の部位（Other含む）が回復90%以上の時に出す。
   疲労で軽めになった日（70〜89%）は提案しない（疲労は全身の話で、部位を替えても解けないため）。
   Full Bodyは提案なしで強度だけ。A/B Full Bodyは種目が違うので反対側を入替候補にする（v568）。黙る時：見る分割中・今日記録済み・休息日・今日の部位がOther・未実施。
   回復％は時刻で進むので、文は日中に変わってよい（基準はトップのヘルプ「数字の見方」） */
function todayMoveHtml() {
  if (viewSplitId !== splitId) return '';
  const today = dstr(new Date());
  if (workouts.some(w => w.dateStr === today)) return '';
  if (dayKind(today) === 'rest') return '';
  const def = splitDef(), type = todayType(true);
  if (isOtherType(type)) return '';
  const calc = recoveryCalc();
  const cur = calc.find(r => r.type === type);
  if (!cur || cur.pct === null) return '';
  const label = t => (def.labels && def.labels[t]) || dayLabel(t);
  const strong = typeof fatigueOn === 'function' && fatigueOn(today) === 2;
  let level = cur.pct >= 90 ? 0 : cur.pct >= 70 ? 1 : 2; /* 0通常・1控えめ・2軽め */
  const lowered = strong && level < 2;
  if (lowered) level++;
  const words = ['通常', '控えめ', '軽め']; /* v524：システム的な項目並び（強度／入替候補／理由） */
  let s = label(type) + ' 回復' + cur.pct + '％／強度：' + words[level] + (lowered ? '／理由：疲労感（強）' : '');
  const vDays = visibleDaysOf(splitId); /* v592：入替候補に Other を出さない。2日回転・1日回転では候補なし */
  if (cur.pct < 70 && (vDays.length > 2 || splitId === 'AB')) { /* ABは2日でも反対側が入替候補（FBは従来どおり提案なし） */
    const nx = vDays[(vDays.indexOf(type) + 1) % vDays.length];
    const nr = calc.find(r => r.type === nx);
    if (nr && nr.pct !== null && nr.pct >= 90) s += '／入替候補：' + label(nx);
  }
  return '<div class="today-move">' + s + '</div>';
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
   本文は HELP_PAGES.start が正本で、ヘルプ目次の一番上にも同じものが並ぶ */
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
/* ===== スポットライト案内（v471）：トップ全部を暗転＋金枠で順に照らす。
   入口はヘルプ「はじめに」の案内ボタンだけ。データは書き換えず、既読フラグも作らない。
   カードが無い時（記録あり・ホーム画面起動）は1ステップ目を飛ばして6ステップ ===== */
const SPOT_STEPS = [
  { id: 'topStart', text: 'まずはここです。ホーム画面への追加と、ヘルプの場所が書いてあります。記録が入るとこのカードは消えます。' },
  { id: 'calendarCard', text: 'カレンダーです。日付を押すと、その日の記録を見たり直したりできます。金の斜線は記録の種類です。' },
  { id: 'topRecovery', text: '回復量です。部位ごとに、次に鍛えられる目安が出ます。押すと詳しく見られます。' },
  { id: 'topSplitToday', text: '分割法と今日の部位です。左を押すと表示する分割を切り替え、右を押すとトレーニングの記録が始まります。' },
  { id: 'topMeal', text: '今日の栄養摂取です。押すと食事の記録ができます。実TDEEや目標との比べ方もここに出ます。' },
  { id: 'topGraph', text: '体重・摂取kcalの推移です。記録が増えると、ここに流れが出ます。' },
  { id: 'topNav', text: '下のバーです。左から分析、プロフィール、カレンダー、データ、ヘルプです。' }
];
let spotState = null;
function spotReduced() { return !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches); }
function spotPlace(animate) {
  const s = spotState; if (!s) return;
  const target = document.getElementById(s.steps[s.i].id);
  if (!target) return;
  const r = target.getBoundingClientRect(), pad = 4, vh = window.innerHeight, vw = window.innerWidth;
  const ring = s.ring;
  ring.classList.toggle('spot-noanim', !animate || spotReduced());
  /* 画面端に寄った対象（記録ありのカレンダー等）でも枠が全部見えるよう、画面内側4pxで止める（v472） */
  const L = Math.max(pad, r.left - pad), T = Math.max(pad, r.top - pad);
  const R = Math.min(vw - pad, r.right + pad), B = Math.min(vh - pad, r.bottom + pad);
  ring.style.left = L + 'px';
  ring.style.top = T + 'px';
  ring.style.width = (R - L) + 'px';
  ring.style.height = (B - T) + 'px';
  const br = parseFloat(getComputedStyle(target).borderTopLeftRadius) || 0;
  ring.style.borderRadius = (br + pad) + 'px';
  /* 説明カードは対象を隠さない側へ。下のバー（固定）に重ならないよう下限も見る */
  const cap = s.cap, capH = cap.offsetHeight;
  const belowTop = r.bottom + pad + 12, aboveTop = r.top - pad - 12 - capH;
  const fitsBelow = belowTop + capH <= vh - 84; /* 下のバーの上まで */
  const fitsAbove = aboveTop >= 12;
  let top;
  if (fitsBelow && (r.top + r.height / 2 < vh / 2 || !fitsAbove)) top = belowTop;
  else if (fitsAbove) top = aboveTop;
  else top = Math.max(12, Math.min(belowTop, vh - capH - 84));
  cap.style.top = top + 'px';
}
function spotShowStep(first) {
  const s = spotState; if (!s) return;
  const step = s.steps[s.i];
  s.count.textContent = (s.i + 1) + ' / ' + s.steps.length;
  s.text.textContent = step.text;
  s.next.textContent = s.i === s.steps.length - 1 ? '終わる' : '次へ';
  const target = document.getElementById(step.id);
  if (!target) { spotClose(false); return; }
  const r = target.getBoundingClientRect(), vh = window.innerHeight;
  const needScroll = step.id !== 'topNav' && (r.top < 12 || r.bottom > vh - 12);
  if (needScroll) {
    s.busy = true;
    window.scrollTo({ top: window.scrollY + r.top - 16, behavior: spotReduced() ? 'auto' : 'smooth' });
    clearTimeout(s.timer);
    s.timer = setTimeout(() => { if (spotState === s) { s.busy = false; spotPlace(!first); } }, spotReduced() ? 0 : 340);
  } else {
    spotPlace(!first);
  }
}
function spotClose(fromPop) {
  const s = spotState; if (!s) return;
  spotState = null;
  clearTimeout(s.timer);
  window.removeEventListener('resize', s.onResize);
  window.removeEventListener('scroll', s.onScroll);
  if (window.visualViewport) window.visualViewport.removeEventListener('resize', s.onResize);
  document.removeEventListener('keydown', s.onKey, true);
  window.removeEventListener('popstate', s.onPop);
  s.el.remove();
  window.scrollTo({ top: 0, behavior: spotReduced() ? 'auto' : 'smooth' });
  if (s.prevFocus && document.contains(s.prevFocus) && typeof s.prevFocus.focus === 'function') s.prevFocus.focus();
  if (!fromPop && s.hist) { try { history.back(); } catch (e) {} }
}
window.startSpotlight = function () {
  if (spotState) return;
  /* データなど別ページから来たら、開いているページを閉じてトップへ戻ってから始める */
  const tp = document.getElementById('topPage');
  const layer = document.querySelector('#mealPage, #setPage, #helpPage, #achPage, #aiPage, #bodyPage, #graphPage, #recPage, #myFoodPage');
  if (layer || !tp || tp.classList.contains('hidden')) { goCalendar(); enterTop(); }
  const cardOn = !!document.querySelector('#topStart .top-start');
  const steps = SPOT_STEPS.filter((st, idx) => idx > 0 || cardOn);
  const el = document.createElement('div');
  el.id = 'spotGuide';
  el.setAttribute('role', 'dialog');
  el.setAttribute('aria-modal', 'true');
  el.setAttribute('aria-label', 'トップの案内');
  el.innerHTML = '<div class="spot-ring"></div>' +
    '<div class="spot-cap"><div class="spot-count"></div>' +
    '<p class="spot-text" aria-live="polite"></p>' +
    '<div class="spot-btns"><button type="button" class="spot-skip">スキップ</button>' +
    '<button type="button" class="spot-next">次へ</button></div></div>';
  document.body.appendChild(el);
  const s = {
    steps: steps, i: 0, el: el,
    ring: el.querySelector('.spot-ring'), cap: el.querySelector('.spot-cap'),
    count: el.querySelector('.spot-count'), text: el.querySelector('.spot-text'),
    next: el.querySelector('.spot-next'), skip: el.querySelector('.spot-skip'),
    prevFocus: document.activeElement, hist: false, busy: false, timer: null
  };
  spotState = s;
  s.onResize = () => { if (!s.busy) spotPlace(false); };
  s.onScroll = () => { if (!s.busy) spotPlace(false); };
  s.onPop = () => { if (spotState === s && !(history.state && history.state.spot)) spotClose(true); };
  s.onKey = e => {
    if (spotState !== s) return;
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); spotClose(false); }
    else if (e.key === 'Tab') {
      e.preventDefault();
      const order = [s.skip, s.next];
      const cur = order.indexOf(document.activeElement);
      order[(cur + (e.shiftKey ? order.length - 1 : 1)) % order.length].focus();
    }
  };
  window.addEventListener('resize', s.onResize);
  window.addEventListener('scroll', s.onScroll, { passive: true });
  if (window.visualViewport) window.visualViewport.addEventListener('resize', s.onResize);
  document.addEventListener('keydown', s.onKey, true);
  window.addEventListener('popstate', s.onPop);
  s.skip.addEventListener('click', () => spotClose(false));
  s.next.addEventListener('click', () => {
    if (s.i >= s.steps.length - 1) spotClose(false);
    else { s.i++; spotShowStep(false); }
  });
  /* 履歴：ヘルプ側のエントリを差し替えてから案内用を1つ積む（戻るで案内だけ閉じる） */
  try {
    history.replaceState({}, '');
    history.pushState({ spot: 1 }, '');
    s.hist = true;
  } catch (e) { s.hist = false; }
  spotShowStep(true);
  s.next.focus();
};
window.spotlightState = function () {
  return spotState ? { open: true, i: spotState.i, total: spotState.steps.length, id: spotState.steps[spotState.i].id } : null;
};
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
  applyAutoTarget(); /* 自動目標の週1回更新（v470。条件を満たす時だけ保存する） */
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
  /* 休息日（v499）：トップのボタンは外し、記録はカレンダーの日シートで行う。
     休息日の間は大きい表示を「休息日」にし、小さい表示で止まっている部位（次は○○）を見せる */
  const restToday = dayKind(today) === 'rest';
  /* 矢印は常設（v305）。効かない時は薄表示で、押してもカード側の入口として働く */
  const arrowHtml = (dir, cls, label, glyph) => arrowsOn
    ? '<span class="tt-arrow ' + cls + '" role="button" aria-label="' + label + '" onpointerdown="event.stopPropagation();document.getElementById(\'topToday\').classList.add(\'no-glow\')" onpointerup="document.getElementById(\'topToday\').classList.remove(\'no-glow\')" onpointercancel="document.getElementById(\'topToday\').classList.remove(\'no-glow\')" onpointerleave="document.getElementById(\'topToday\').classList.remove(\'no-glow\')" onclick="event.stopPropagation();shiftTodayType(' + dir + ')">' + glyph + '</span>'
    : '<span class="tt-arrow ' + cls + ' tt-arrow-off" aria-hidden="true">' + glyph + '</span>';
  /* 進捗「○/○ 種目完了」と空メニューの「種目未設定」はカレンダー下の回し方の後ろに出す（v525）。
     全部完了したら進捗は消えて、完遂朱印が部位名に重なる */
  frame.innerHTML = '<fieldset id="topViewSplit" role="button" tabindex="0" aria-label="表示する分割を切り替える" onclick="topCardGo(\'split\',event)" onkeydown="topCardGo(\'split\',event)">' +
    topLegendHtml('分割法', '<span class="top-act">切替 ⇄</span>') + viewSplitHtml() + '</fieldset>' +
    '<fieldset id="topToday" role="button" tabindex="0" aria-label="トレーニングページを開く" onclick="topCardGo(\'today\',event)" onkeydown="topCardGo(\'today\',event)">' +
    topLegendHtml('今日の部位', '<span class="top-act tt-act">開く ›</span>') + '<span class="tt-grid">' +
    arrowHtml(-1, 'tt-arrow-prev', '前の部位へ', '‹') +
    '<span class="tt-main"><span class="tt-part">' + (restToday ? '休息日' : (viewDef().labels && viewDef().labels[type] || dayLabelBr(type))) + '</span><span class="tt-sub">' + (restToday ? '次は' + (viewDef().labels && viewDef().labels[type] || dayLabel(type)) : (TT_SUB[type] || '')) + '</span>' +
    '</span>' +
    (allDone && !restToday ? TT_MEDAL_HTML : '') +
    arrowHtml(1, 'tt-arrow-next', '次の部位へ', '›') +
    '</span></fieldset>';
  const sw = document.getElementById('topStockWarn');
  if (sw) sw.innerHTML = stockWarnHtml(); /* サプリ残量の警告は回復量の枠の外・上（v418） */
  const tr = document.getElementById('topRecovery');
  if (tr) tr.innerHTML = topRecoveryHtml();
  const tg = document.getElementById('topGraph');
  if (tg) tg.innerHTML = topGraphHtml();
  const pb = document.getElementById('topProfBadge');
  if (pb) { const nn = achNewCount(achievements()); pb.textContent = nn > 0 ? '＋' + nn : ''; pb.style.display = nn > 0 ? '' : 'none'; }
  const tm = document.getElementById('topMeal');
  if (tm) tm.innerHTML = topLegendHtml('今日の栄養摂取', '<span class="top-act">開く ›</span>', null,
    '<button type="button" class="rt-basis" aria-label="実TDEEの根拠" onclick="event.stopPropagation();showRealTdeeBasis()">根拠 ›</button>') + waterHtml() + topNutritionHtml(dstr(new Date())); /* 水分量はトップへ移動。合計と実TDEEは対比表示（v425）。根拠は見出し横へ（v512） */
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
  removeBodyPage(); removeMealPage(); removeAch(); removeSetPage(); removeHelpPage(); removeHubPage(); removeAiPage(); removeRecPage(); removeGraphPage();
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
    const bMeal = mealEl, bAch = achEl, bSet = setEl, bHelp = helpEl, bHub = hubEl, bAi = aiEl, bRec = recEl, bGraph = graphEl;
    const before = bMeal ? 'meal' : bAch ? 'ach' : bSet ? 'set' : bHelp ? 'hlp' : bHub ? 'hub' : bAi ? 'ai' : bRec ? 'rec' : bGraph ? 'graph' : '';
    try { fn(); } catch (e) { console.log(e); }
    const whichNow = () => {
      const tp = document.getElementById('topPage');
      if (tp && tp.classList.contains('hidden')) return ''; /* 鍛錬（フィットネス側）へ出た */
      if (mealEl && mealEl !== bMeal) return 'meal';
      if (achEl && achEl !== bAch) return 'ach';
      if (setEl && setEl !== bSet) return 'set';
      if (helpEl && helpEl !== bHelp) return 'hlp';
      if (hubEl && hubEl !== bHub) return 'hub';
      if (aiEl && aiEl !== bAi) return 'ai';
      if (recEl && recEl !== bRec) return 'rec';
      if (graphEl && graphEl !== bGraph) return 'graph';
      return before;
    };
    const dropBefore = () => {
      if (before === 'meal') removeMealPage(); else if (before === 'ach') removeAch(); else if (before === 'hub') removeHubPage(); else if (before === 'ai') removeAiPage(); else if (before === 'rec') removeRecPage(); else if (before === 'graph') removeGraphPage(); else if (before === 'hlp') removeHelpPage(); else removeSetPage();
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
/* window.openBodyPage の公開は extras-body.js（宣言側。v445分割で移動） */
window.openSetPage = function () {
  openLayer('set', () => !setEl && !detailEl && !sheetEl && !editorOpen(), () => {
    setEl = document.getElementById('setPage');
    setEl.hidden = false;
    const sc = setEl.querySelector('.dt-body'); if (sc) sc.scrollTop = 0; /* データは開くたび先頭から（v385：隠して残す作りなので前回の位置が残る） */
    return () => { safe(paintDataUsage); safe(paintSnapshots); };
  });
};
function removeSetPage() { if (!setEl) return; setEl.hidden = true; setEl = null; }
window.leaveSetPage = function () { if (!setEl) return; removeSetPage(); leaveLayer(); };
/* ヘルプページ（v593）：全ページヘルプの目次だけ。履歴の印はヘルプ表示中の印（help）と衝突しない hlp */
window.openHelpPage = function () {
  openLayer('hlp', () => !helpEl && !detailEl && !sheetEl && !editorOpen(), () => {
    helpEl = document.getElementById('helpPage');
    helpEl.hidden = false;
    const sc = helpEl.querySelector('.dt-body'); if (sc) sc.scrollTop = 0; /* ヘルプは開くたび先頭から（データと同じ） */
    return () => { safe(paintHelpIndex); };
  });
};
function removeHelpPage() { if (!helpEl) return; helpEl.hidden = true; helpEl = null; }
window.leaveHelpPage = function () { if (!helpEl) return; removeHelpPage(); leaveLayer(); };
window.openMealPage = function (d0) { enterMealMode('record', d0); };
window.openSuppPage = function (d0) { enterMealMode('supp', d0); };
/* ===== 食事モード（トップのカロリー枠から入る。ホーム／食事／サプリの3タブ＋専用下バー） ===== */
let mealMode = false;
let mealCurTab = 'home';
function hideMealEl() {
  if (mealEl) { mealEl.hidden = true; mealEl = null; }
  mealAcc = { e: -1, p: -1, pm: '' };
  mealEditPreset = -1;
  mealRecipeOpen = -1; mealEditRecipe = -1; mealRecipeWork = null; mealListOpen = '';
}
window.mealTab = function (tab, d0) {
  if (tab !== 'home') { hubSuppHistOpen = ''; hubMealHistOpen = ''; hubMealEntOpen = -1; hubPAcc = { m: -1, s: -1 }; hubRecipeOpen = -1; hubRecipeGram = ''; } /* ホームを離れたら一覧アコーディオンは閉じる（v328） */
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
const recLabel = t => isOtherType(t) ? 'Other' : (REC_LABEL[t] || t);
/* 回復計算の共通化（v443）：トップの円と回復量詳細は同じ結果を読む（画面で数字が食い違わないため）。
   前回実施日の21:00起点、％＝min(100, floor(経過÷目安×100))、あと＝max(0, ceil(目安−経過))。
   目安は睡眠で伸縮する（v512）：実施日から今日までの睡眠平均（記録なし日は除外）を固定7時間と比べ、
   段階制の係数を目安時間に掛ける。期間内に睡眠記録が無ければ係数×1（時間のみ）。
   記録が無い日は last/pct/remain/elapsed が null（「未実施」） */
function recSleepCoef(avg) {
  if (avg === null) return 1;
  if (avg >= 8) return 0.9;
  if (avg >= 7) return 0.95;
  if (avg >= 6) return 1;
  if (avg >= 5) return 1.1;
  return 1.2;
}
function recSleepAvg(last) {
  const today = dstr(new Date());
  const ents = (typeof sleepData !== 'undefined' && Array.isArray(sleepData) ? sleepData : [])
    .filter(x => x && x.d >= last && x.d <= today && typeof x.h === 'number' && x.h > 0);
  if (!ents.length) return { avg: null, n: 0 };
  return { avg: ents.reduce((a, x) => a + x.h, 0) / ents.length, n: ents.length };
}
const recFmtH = v => String(Math.round(v * 10) / 10); /* 52.8／57／48 の形（末尾の .0 は出さない） */
function recoveryCalc() {
  const vd = viewDef();
  return visibleDaysOf(viewSplitId).map(t => { /* v592：「出さない」オンでは Other の円・行・根拠を出さない */
    let last = null;
    workouts.forEach(w => {
      if (typeMatchesSplitDay(pplOf(w.dateStr), t, viewSplitId) && (!last || w.dateStr > last)) last = w.dateStr;
    });
    const recH = vd.recH[t];
    if (!last) return { type: t, last: null, pct: null, remain: null, elapsed: null, recH: recH, target: recH, coef: 1, sleepAvg: null, sleepN: 0, eta: null };
    const sl = recSleepAvg(last);
    const coef = recSleepCoef(sl.avg);
    const target = recH * coef;
    const start = new Date(last + 'T21:00:00').getTime();
    const elapsed = Math.max(0, (Date.now() - start) / 3600000); /* 実施日の21:00起点（目安） */
    return { type: t, last: last, pct: Math.min(100, Math.floor(elapsed / target * 100)),
      remain: Math.max(0, Math.ceil(target - elapsed)), elapsed: elapsed, recH: recH, target: target,
      coef: coef, sleepAvg: sl.avg, sleepN: sl.n,
      eta: new Date(start + target * 3600000) };
  });
}
/* 回復量の根拠（v512）：見出し横の「根拠 ›」から、実TDEEの根拠と同じダイアログで部位ごとに出す */
function recBasisLine(r) {
  const nm = recLabel(r.type);
  if (!r.last) return nm + '：記録がまだありません。<br>目安' + r.recH + '時間です。';
  if (r.sleepAvg === null) return nm + '：睡眠記録がないため、時間のみで計算しています。<br>目安' + r.recH + '時間です。';
  const avg = recFmtH(r.sleepAvg);
  if (r.coef === 1) return nm + '：実施日から睡眠平均' + avg + '時間。<br>目安' + r.recH + '時間のまま計算しています。';
  return nm + '：実施日から睡眠平均' + avg + '時間。<br>' + (r.coef > 1 ? '平均6時間未満のため' : '7時間以上のため') +
    '目安' + r.recH + '時間を' + r.coef + '倍、' + recFmtH(r.target) + '時間として計算しています。';
}
window.showRecoveryBasis = function () {
  if (document.getElementById('modal')) return;
  const lines = recoveryCalc().map(recBasisLine);
  const o = document.createElement('div');
  o.id = 'modal';
  o.setAttribute('role', 'dialog');
  o.setAttribute('aria-modal', 'true');
  o.setAttribute('aria-label', '回復量の根拠');
  o.innerHTML = '<div class="modal-box rt-basis-box"><div class="rt-basis-h">回復量の根拠</div>' +
    lines.map(l => '<div class="rt-basis-line">' + l + '</div>').join('') +
    '<div class="modal-actions"><button type="button" class="modal-danger">閉じる</button></div></div>';
  o.addEventListener('click', e => {
    if (e.target === o || e.target.closest('button')) { o.remove(); restoreModalFocus(); }
  });
  document.body.appendChild(o);
  focusModal(o, '.modal-actions button:last-child', { preventScroll: true });
  const rbox = o.querySelector('.rt-basis-box'); if (rbox) rbox.scrollTop = 0;
};
function recoveryHtml() {
  const vd = viewDef();
  const LB = { FULL: 'FULL', UPPER: 'Upper', LOWER: 'Lower', CHEST: 'Chest', BACK: 'Back', LEG: 'Legs', PPL_OTHER: 'Other', UL_OTHER: 'Other', FB_OTHER: 'Other', BRO_OTHER: 'Other' };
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
  return '<div class="rc-circs' + (visibleDaysOf(viewSplitId).length <= 3 ? ' rc-center' : '') + '">' + cells + '</div>';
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
/* その日に属する筋肉ID。musGroups の null（Other）は「他の日に属さない残り全部」（FBでは0件） */
function recMusclesOf(type) {
  const vd = viewDef();
  /* ABは見出し「A/B」1つに全部位なので、A/Bどちらの日もその1グループが属する部位（v568） */
  const g = vd.musGroups.find(x => x[0] === type) || (vd.musGroups.length === 1 ? vd.musGroups[0] : null);
  if (!g) return [];
  if (g[1]) return g[1];
  const used = new Set();
  vd.musGroups.forEach(x => { if (x[1]) x[1].forEach(id => used.add(id)); });
  return MUSCLE_IDS.filter(id => !used.has(id));
}
function recTypeOfMuscle(mid) {
  const vd = viewDef();
  /* ABは全部位がA/B両方に属するので、選択中の側の回復で全身を光らせる（v568） */
  if (viewSplitId === 'AB') return recSel === 'B' ? 'B' : 'A';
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
  let base;
  if (slow) base = '一番遅れてるのは <b>' + recLabel(slow.type) + '</b>、あと' + slow.remain + '時間';
  else if (calc.every(r => r.pct === null)) base = '記録がまだありません';
  else if (calc.some(r => r.pct === null)) base = '記録のある部位は、回復済';
  else base = '全部位、回復済';
  /* 疲労感の「軽め」はv521でトップの今日の一手へ移した。ここは一番遅れてる部位の状態だけに絞る */
  return base;
}
function recFaceHas(type, view) {
  const ms = recMusclesOf(type);
  return REC_ZONES[view].some(z => z[1].some(id => ms.includes(id)));
}
/* 選択した日の部位が現在の面に無く反対面にある時だけ面を切り替える（両面とも無い FB の Other は現状維持） */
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
    names = workouts.filter(w => w.dateStr === r.last && typeMatchesSplitDay(pplOf(w.dateStr), r.type, viewSplitId)).map(w => w.name.trim());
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
  return Object.keys(best).map(id => ({ id: id, coef: best[id], target: Math.ceil(r.target * best[id]) })) /* 睡眠係数込みの目安（r.target）に部位係数を掛ける（v512） */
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
    line2 = '前回 ' + formatDate(r.last) + '（' + recDaysAgo(r.last) + '）・経過' + Math.floor(r.elapsed) + '／目安' + recFmtH(r.target) + '時間';
  } else {
    pctTxt = r.pct + '%'; stTxt = 'あと' + r.remain + '時間'; stCls = r.pct < 70 ? 'red' : '';
    line2 = '前回 ' + formatDate(r.last) + '（' + recDaysAgo(r.last) + '）・経過' + Math.floor(r.elapsed) + '／目安' + recFmtH(r.target) + '時間・予定 ' +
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
  /* 開いた時の選択は今日の部位（v581）。別の分割を見ている時（todayTなし）は一番遅れてる部位、それも無ければ先頭 */
  recSel = (todayT && calc.some(r => r.type === todayT)) ? todayT : (slow ? slow.type : calc[0].type);
  recView = 'front';
  recOpen = null;
  recEnsureFace(recSel);
  const rows = calc.map(r => recRowHtml(r, todayT)).join('');
  return '<div class="dt-head"><div class="dt-ttl gd-head"><span class="gd-ttl">回復量</span>' +
    '<span class="gd-sub">' + viewDef().name + '</span>' + helpBtn('rec') + '</div></div>' +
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
    if (subs && subs.hidden === open) accAnim(subs, open, () => { subs.hidden = false; }, () => { subs.hidden = true; });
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

function waterCalc() {
  const today = dstr(new Date());
  const lw = weightData.length ? weightData[weightData.length - 1].kg : 0;
  const base = lw > 0 ? Math.round(lw * 40) : 2400;
  const adds = [];
  if (workouts.some(w => w.dateStr === today)) {
    const p = pplOf(today);
    adds.push(['トレ', (p === 'LEGS' || p === 'PULL' || p === 'UPPER' || p === 'LOWER' || p === 'FULL' || p === 'BACK' || p === 'LEG' || p === 'A' || p === 'B') ? 600 : 400]); /* 大きい筋肉の日は +600ml。それ以外（PUSH/CHEST/SHOULDER/OTHER）は +400ml。A/Bは全身なので+600（v568） */
  }
  const cardioMl = cardios.filter(c => c.dateStr === today).reduce((a, c) => a + (Number(c.minutes) || 0), 0) * 15;
  if (cardioMl > 0) adds.push(['有酸素', cardioMl]);
  const hiitMl = hiitDays.filter(x => x.d === today).reduce((a, x) => a + ((typeof x.n === 'number' && x.n > 0) ? x.n * 50 : 400), 0);
  if (hiitMl > 0) adds.push(['HIIT', hiitMl]);
  const names = [];
  mealEntriesOn(today).forEach(e => e.items.forEach(it => names.push(it.name)));
  suppEntriesOn(today).forEach(e => e.items.forEach(it => names.push(it.name)));
  if (names.some(n => n.includes('クレアチン'))) adds.push(['クレアチン', 500]);
  if (names.some(n => (n.includes('カフェイン') || n.includes('プレワークアウト') || n.includes('コーヒー')) && !n.includes('レス') && !n.includes('デカフェ'))) adds.push(['カフェイン', 200]); /* コーヒーもカフェイン分（v474。デカフェ・カフェインレスは除く） */
  const addTotal = adds.reduce((a, x) => a + x[1], 0);
  const head = lw > 0 ? '体重×40' : '基本';
  const note = !adds.length ? (lw > 0 ? '体重×40ml' : '基本' + mlFmt(base) + 'ml')
    : adds.length === 1 ? head + '＋' + adds[0][0] + mlFmt(adds[0][1]) + 'ml'
    : head + '＋上乗せ' + mlFmt(addTotal) + 'ml';
  const basis = '基本' + mlFmt(base) + 'ml（' + (lw > 0 ? '体重×40ml' : '体重未記録') + '）' +
    adds.map(x => '＋' + x[0] + mlFmt(x[1]) + 'ml').join('');
  return { ml: base + addTotal, base: base, adds: adds, note: note, basis: basis };
}
function waterBasisText() { return '今日の内訳：' + waterCalc().basis + '。'; }
function waterHtml() {
  const w = waterCalc();
  /* 根拠は「今日の栄養摂取」見出し横へ移動（v512。実TDEEと水分量の両方の説明への入口） */
  return '<div class="mh-water"><span>奨励水分量（目安）</span><b>' + mlFmt(w.ml) + ' ml</b>' +
    '<span class="mh-water-note">' + w.note + '</span></div>';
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
  { lb: '食物繊維', unit: 'g', m: 25, f: 25, dec: 1 }, /* 目標は厳しめに男女とも25g（v329、ひでぴ決定） */
  { lb: 'ビタミンA', unit: 'μgRAE', m: 900, f: 700, dec: 0 }, /* 以下3種はv477追加（食事摂取基準2025・30〜49歳） */
  { lb: 'ビタミンB2', unit: 'mg', m: 1.7, f: 1.2, dec: 2 },
  { lb: '葉酸', unit: 'μg', m: 240, f: 240, dec: 0 }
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
  const eatenUnits = {}; /* 食べた食品の単位（調理違いも不足提案から外す。v478） */
  let unknown = 0, partial = 0, suppPartial = 0;
  days.forEach(day => mealEntriesOn(day).forEach(e => e.items.forEach(it => {
    if (Array.isArray(it.mi) && (it.mi.length === 9 || it.mi.length === 10 || it.mi.length === 13)) { /* 保存値のある品目：その時点の数字をそのまま合算 */
      const k = byName[it.name];
      if (k) { eaten[it.name] = 1; eatenUnits[unitOf[it.name] || it.name] = 1; }
      it.mi.forEach((v, i) => { sums[i] += Number(v) || 0; });
      /* 旧9種・10種は、辞書名と一致してグラムがあれば足りない栄養素だけ辞書値で補う（v478。記録は書き換えない） */
      let filled = false;
      if (it.mi.length < 13 && k && it.g > 0) {
        for (let i = it.mi.length; i < MICRO_DEFS.length; i++) sums[i] += (Number(k.mi[i]) || 0) * it.g / 100;
        filled = true;
      }
      if (it.miPartial || (it.mi.length < 13 && !filled)) partial++; /* 補えない旧記録・手入力材料を含む品目は一部不明 */
      return;
    }
    const k = byName[it.name];
    /* PFC・グラム未入力の品目は、辞書名と一致しても量が分からないので「含みません」側へ（v381） */
    if (!k || !mealItemPfcComplete(it) || !(it.g > 0)) { unknown++; return; }
    eaten[it.name] = 1;
    eatenUnits[unitOf[it.name] || it.name] = 1;
    k.mi.forEach((v, i) => { sums[i] += v * it.g / 100; });
  })));
  days.forEach(day => suppEntriesOn(day).forEach(e => e.items.forEach(it => { /* サプリの栄養素（v330）：登録した1回分の量をそのまま合算 */
    if (Array.isArray(it.mi) && (it.mi.length === 10 || it.mi.length === 13)) {
      it.mi.forEach((v, i) => { sums[i] += Number(v) || 0; });
      if (it.mi.length === 10) suppPartial++; /* 旧10種サプリはA・B2・葉酸が不明（v477） */
    }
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
      all.filter(k => !eaten[k.fn] && !eatenUnits[unitOf[k.fn] || k.fn] && k.mi[x.i] > 0)
        .sort((a, b) => b.mi[x.i] - a.mi[x.i])
        .forEach(k => {
          const unit = unitOf[k.fn] || k.fn;
          if (top.length < 3 && !seen[unit]) { seen[unit] = 1; top.push(k); }
        });
      /* 不足分を100%まで補う量（5g単位で切り上げ）と、その量のkcal・PFC（v473）。
         7日平均の時は sums が1日平均なので、量も1日あたりの不足分になる */
      const deficit = MICRO_DEFS[x.i][sex] - sums[x.i];
      const foodLine = k => {
        const g = Math.max(5, Math.ceil(deficit / k.mi[x.i] * 100 / 5) * 5);
        const num = v => Math.round(v * g / 100);
        return '<div class="mi-rec-food"><span>' + escapeHtml(k.fn) + '</span>' +
          '<span>約' + g + 'g・' + num(k.kcal) + 'kcal P' + num(k.p) + ' F' + num(k.f) + ' C' + num(k.c) + '</span></div>';
      };
      return '<div class="mi-rec-item"><div>' + MICRO_DEFS[x.i].lb + '（' + x.pct + '%）</div>' +
        top.map(foodLine).join('') + '</div>';
    }).join('') + '</div>';
  }
  const noteParts = [];
  if (unknown) noteParts.push('手入力の' + unknown + '件は含みません');
  if (partial) noteParts.push('一部不明の記録' + partial + '件は、入れた分だけ含みます');
  if (suppPartial) noteParts.push('サプリの' + suppPartial + '件は、入れた分だけ含みます');
  const note = noteParts.length ? '<div class="mi-note">' + noteParts.join('／') + '（微量栄養素が付いた記録とサプリだけ反映）</div>' : '';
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

