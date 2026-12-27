/* extras-body.js：下タブ、スナップショット、身体ページ、実TDEE、グラフ詳細、自動補正
   旧extras.jsをv445で8分割したもの。読み込み順（index.htmlの並び）を変えないこと。
   全ファイルで同じ全体スコープを共有するので、新しい宣言名は既存とぶつからないかgrepで確認すること。 */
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
function paintSaveLine() { /* 下バー右端に保存済み・データ永続化を2行で（v319）。永続化できていない時は1行目の保存済みを残し、2行目だけ赤警告（v457） */
  const el = document.getElementById('navSave');
  if (!el) return;
  if (persistState === false) {
    el.innerHTML = '<span class="ns-ok">' + (saveState.saved ? '✓ 保存済み' : '保存なし') + '</span><span class="ns-warn">⚠ 永続化なし</span>';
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
   simple_body … 設定 { heightCm, age, sex, goal, pace, life, targetKg, kcalManual, adjKcal, adjDate, tdeeFrom, autoKcal, autoDate, autoPrev, autoGoal, autoPace, autoFloored, autoWeaken, autoHold }
   simple_weight … 体重ログ [{ d, kg }]（1日1件・日付順）
   計算は目安：基礎代謝（ミフリン式）×活動量（日常の動き＋直近4週の運動量）→ 維持カロリー → 目標タイプで調整 → PFC配分 ===== */
/* 目標ペース（v392）：方向は目標、幅はペースが決める。標準は従来値（減量-400／増量+250／リコンプ±0）で、未設定・不正値は標準扱い＝今まで通り */
const BODY_PACES = { slow: { label: 'ゆっくり' }, std: { label: '標準' }, fast: { label: '速め' } };
const BODY_GOALS = { cut: { label: '減量', adj: { slow: -250, std: -400, fast: -550 } }, bulk: { label: '増量', adj: { slow: 150, std: 250, fast: 350 } }, recomp: { label: 'リコンプ', adj: { slow: 0, std: 0, fast: 0 } } };
function paceOf(b) { return (b && BODY_PACES[b.pace]) ? b.pace : 'std'; }
function goalAdj(goal, pace) { return BODY_GOALS[BODY_GOALS[goal] ? goal : 'recomp'].adj[BODY_PACES[pace] ? pace : 'std']; }

/* ===== kcal調整の材料と有効な調整幅（v517）：調整幅の計算はここに一本化する。
   弱める判定（リコンプ兆候／行き過ぎ）と停滞の守りは週1回更新時に確定して
   bodyData.autoWeaken（'fast'|'recomp'）／autoHold（true）に印だけ保存し、次回更新まで固定する。
   週の途中の新しい材料は結論の予告文だけに使い、行き先・根拠は確定状態で出す。
   設定変更時はその場で判定し直す。自動補正と仮定計算には入れない ===== */
function adjMaterial(goal, pace, r) {
  const base = goalAdj(goal, pace);
  const eps = 1e-9;
  const expected = base * 14 / 7700; /* 前半・後半の中心は14日離れている */
  let fast = false;
  if (r && r.ok && base !== 0 && r.pct <= 3 + eps) {
    if (goal === 'cut') fast = r.dw <= expected - 0.5 + eps;
    else if (goal === 'bulk') fast = r.dw >= expected + 0.5 - eps;
  }
  const weaken = base === 0 ? null : (fast ? 'fast' : (r && r.hit ? 'recomp' : null)); /* 理由は行き過ぎ優先、両方でも100kcalだけ */
  const stall = !!(r && r.ok && ((goal === 'cut' && r.dw >= -0.5 - eps) ||
    (goal === 'bulk' && r.dw <= 0.5 + eps) || (goal === 'recomp' && Math.abs(r.dw) > 0.5 + eps)));
  return { base: base, expected: expected, fast: fast, weaken: weaken, stall: stall };
}
function freshMaterial(goal, pace) {
  let r = null;
  /* 結論と同じ窓：今日を除いて昨日までの材料で判定する（v518。出しっぱなしの古い結論は材料に使わない） */
  try { r = (typeof recompCalc === 'function') ? recompCalc() : null; } catch (e) { r = null; }
  return adjMaterial(goal, pace, r);
}
/* 有効な調整幅（唯一の計算場所）：弱める時は維持寄りに100kcalだけ、±0を超えない */
function effectiveAdj(goal, pace, weakenReason) {
  const base = goalAdj(goal, pace);
  if (!weakenReason || base === 0) return base;
  return base - Math.sign(base) * Math.min(100, Math.abs(base));
}
/* 確定済みの印は、確定した時の目標・ペースと今の設定が同じ時だけ有効 */
function appliedMarks(bc) {
  if (!bc || !bc.auto || bc.autoGoal !== bc.goal || (bc.autoPace || 'std') !== bc.pace) return { weaken: null, hold: false };
  return { weaken: bc.autoWeaken || null, hold: bc.autoHold === true };
}
/* 直近14日の摂取平均（今日を除く）。数え方は停滞の切り分けと同じ：
   前半14日＋後半13日（今日除く）の中央値で付け忘れ疑い（800kcal未満・中央値の半分未満）を外し、
   後半の有効日が7日以上の時だけ平均を出す。チートデイは平均から外す（v519、切り分け・舵取りと統一） */
function intakeAvgRecent() {
  try {
    const today = dstr(new Date());
    const d0 = shiftDate(today, -27), d2 = shiftDate(today, -13);
    const mealDays = (typeof mealStore !== 'undefined' && mealStore && mealStore.days) || {};
    const dayKcal = d => {
      if (typeof cheatDays !== 'undefined' && cheatDays && cheatDays[d]) return null; /* チートデイは平均から外す（v519） */
      const ents = mealDays[d];
      if (!ents || !ents.length) return null;
      let kcal = 0;
      ents.forEach(e => (e.items || []).forEach(it => { kcal += Math.round(it.kcal || 0); }));
      return kcal;
    };
    const recF = [], recB = [];
    for (let i = 0; i < 14; i++) { const k = dayKcal(shiftDate(d0, i)); if (k !== null) recF.push(k); }
    for (let i = 0; i < 13; i++) { const k = dayKcal(shiftDate(d2, i)); if (k !== null) recB.push(k); }
    const allRec = recF.concat(recB).slice().sort((a, b) => a - b);
    const median = allRec.length ? (allRec.length % 2 ? allRec[(allRec.length - 1) / 2]
      : (allRec[allRec.length / 2 - 1] + allRec[allRec.length / 2]) / 2) : 0;
    const vB = recB.filter(k => k >= 800 && k >= median / 2);
    if (vB.length < 7) return null;
    return vB.reduce((a, k) => a + k, 0) / vB.length;
  } catch (e) { return null; }
}
/* 停滞の守りの材料（v517）：停滞・逆行で、摂取平均が目標から150kcal以上離れていて、
   かつ今の目標が実TDEEより目標方向にある時だけ、深くする方向へ寄せない */
function holdMaterial(goal, bc, rt, mat) {
  if (!bc || !rt || !rt.ok || !mat || !mat.stall) return false;
  if (goal !== 'cut' && goal !== 'bulk') return false;
  const avg = intakeAvgRecent();
  if (avg === null) return false;
  const eps = 1e-9;
  if (goal === 'cut') return avg >= bc.kcal + 150 - eps && bc.kcal < rt.tdee;
  return avg <= bc.kcal - 150 + eps && bc.kcal > rt.tdee;
}
/* 行き先計算に使う印：自動目標開始後は確定状態、開始前は次の更新で確定する材料 */
function proposalMarks(bc, rt, mat) {
  if (bc && bc.auto) return appliedMarks(bc);
  const m = mat || freshMaterial(bc.goal, bc.pace);
  return { weaken: m.weaken, hold: holdMaterial(bc.goal, bc, rt, m) };
}
/* 結論（直近4週）に足す調整の1文（v517）。材料がある時だけ。新しい文に日付は入れない */
function targetAdjustLine(r) {
  try {
    const goal = (typeof bodyData !== 'undefined' && bodyData) ? bodyData.goal : null;
    if (!BODY_GOALS[goal]) return '';
    const bc = bodyCalc();
    if (!bc) return '';
    const mat = adjMaterial(goal, bc.pace, r);
    const applied = appliedMarks(bc);
    if (bc.manual) {
      if (mat.weaken) return '手入力で固定中のため目標は動かしませんが、調整を100kcal弱める材料があります。';
      if (mat.stall) return '手入力で固定中のため、停滞でも目標は動かしません。';
      return '';
    }
    if (applied.weaken) return '今の目標は、調整を100kcal弱めた幅で決まっています。';
    if (mat.weaken) {
      const rt = realTdeeCalc();
      if (rt.ok && rt.autoEligible) return '次回の更新で調整を100kcal弱める材料があります。';
      return '調整を100kcal弱める材料がありますが、自動更新の記録条件を満たしていないため目標は維持します。';
    }
    if (applied.hold) return '摂取平均が目標から離れているため、目標を深くする方向へは寄せていません。';
    if (!mat.stall) return '';
    const rt = realTdeeCalc();
    if (!rt.ok || !rt.autoEligible) return '自動更新の記録条件を満たしていないため、目標は維持します。';
    if (holdMaterial(goal, bc, rt, mat)) return '摂取平均が目標から離れているため、次回の更新では目標を深くする方向へは寄せません。';
    const p = tdeeProposal(rt, bc, proposalMarks(bc, rt, mat));
    if (!p) return '';
    if (p.floored && p.proposal <= bc.kcal) return '基礎代謝の下限に当たっているため、目標はこれ以上下げません。';
    const move = Math.max(-100, Math.min(100, p.proposal - bc.kcal));
    if (Math.abs(move) < 10) return '行き先は今の目標とほぼ同じため、次回の更新でも大きくは動きません。';
    return '次回の更新で目標を' + nf(Math.abs(Math.round(move))) + 'kcal' + (move < 0 ? '下げます。' : '上げます。');
  } catch (e) { return ''; }
}
window.targetAdjustLine = targetAdjustLine; /* 診断用：結論の調整文を直接確かめるため */
window.adjMaterial = adjMaterial; /* 診断用：境界（0.5kg・+3%）を直接確かめるため */
window.intakeAvgRecent = intakeAvgRecent; /* 診断用：摂取平均の数え方を直接確かめるため */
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
  /* 目標の優先順位（v470）：手入力 ＞ 自動目標 ＞ 仮定の計算（自動補正込み） */
  const kcal = b.kcalManual > 0 ? b.kcalManual
    : b.autoKcal > 0 ? b.autoKcal
    : maint + goalAdj(goal, pace) + (b.adjKcal || 0);
  const pG = Math.round(kg * 2), fG = Math.round(kcal * 0.25 / 9);
  const cG = Math.max(0, Math.round((kcal - pG * 4 - fG * 9) / 4));
  return { kg: kg, date: lw.d, avg: weeklyAvgWeight(), bmi: Math.round(kg / Math.pow(b.heightCm / 100, 2) * 10) / 10,
    bmr: Math.round(bmrOf(b, kg)), factor: act.f, maint: maint, goal: goal, pace: pace, kcal: kcal, manual: b.kcalManual > 0,
    auto: !(b.kcalManual > 0) && b.autoKcal > 0, autoDate: b.autoDate || null, autoPrev: b.autoPrev || null,
    autoFloored: b.autoFloored === true, autoGoal: b.autoGoal || null, autoPace: b.autoPace || null,
    autoWeaken: (b.autoWeaken === 'fast' || b.autoWeaken === 'recomp') ? b.autoWeaken : null, autoHold: b.autoHold === true, adj: b.adjKcal || 0,
    pG: pG, fG: fG, cG: cG, trainWk: act.trainWk, cardioWk: act.cardioWk, targetKg: b.targetKg || 0 };
}

/* ===== 実TDEE逆算（v304、v367で全件方式へ、v384で途切れ表示と区切り直し、v505で計算見直し）：
   昨日までの最大42日の記録から、実際の消費カロリーを逆算する。
   計算期間は体重記録の最初〜最後の日で区切り、食事平均も同じ期間にそろえる。
   v505：食事平均と体重の傾き（Huber回帰）は直近の記録を重視する（半減期14日）。
   記録が薄い時だけ維持カロリー推定へ少し寄せ（上限は不足分の半分）、
   7日前の実TDEEと4分の1混ぜて跳ねを抑える。前回値は保存せず記録から再計算する。
   記録のない日は平均に入れず、その日数と7日以上の途切れ区間を根拠に出す。
   区切り直し（tdeeFrom）がある時は、その日より前の記録を計算に入れない。記録自体は消さない。
   今日は食事が途中のため含めない ===== */
/* 1時点分の計算（直近重視＋維持カロリー推定へ寄せるまで）。前回値との混ぜは realTdeeCalc 側 */
function realTdeeBaseCalc(endDs, mealDays, weights, fromDs, maint) {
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
  let mealN = 0, mealSum = 0, mealWKcal = 0, mealWSum = 0, lowN = 0, noMealN = 0;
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
    else {
      mealN++; mealSum += dm.kcal;
      /* 直近重視（v505）：期間の終わりから14日古くなるごとに重み半分。重みは日付で決める */
      const rw = Math.pow(0.5, (dayNo(end) - dayNo(dm.d)) / 14);
      mealWKcal += rw * dm.kcal; mealWSum += rw; dm.rw = rw;
    }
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
    const recW = ws.map(x => Math.pow(0.5, (dayNo(end) - dayNo(x.d)) / 14)); /* 直近重視（v505） */
    const med = a => { const s = a.slice().sort((p, q) => p - q), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
    let w = recW.slice(), inter = ys[0], sigma = 0, sxx = 0;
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
      w = resid.map((r, i) => recW[i] * (Math.abs(r) <= c ? 1 : c / Math.abs(r))); /* 重み＝直近重視×外れ値（v505） */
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
  const intake = mealWSum > 0 ? mealWKcal / mealWSum : mealSum / mealN;
  const rawExact = intake - slope * 7700;
  const rawTdee = Math.round(rawExact / 10) * 10;
  if (!(rawTdee >= 800 && rawTdee <= 6000)) { base.outOfRange = true; return base; }
  const mealCover = mealN / periodDays;
  const autoEligible = mealCover >= 0.6 && ws.length >= 14 && periodDays >= 14 && stale !== null && stale < 7;
  /* 記録が薄い時だけ維持カロリー推定へ寄せる（v505）。
     厚さ＝食事カバー（未重み）×体重件数/28（上限1）。寄せる割合＝不足分の半分が上限。
     維持カロリー推定が出せない（maint が無い）時は寄せない */
  const weightCover = Math.min(1, ws.length / 28);
  const thickness = mealCover * weightCover;
  const priorRate = (maint > 0) ? 0.5 * (1 - thickness) : 0;
  const priorDelta = (maint > 0) ? (maint - rawTdee) * priorRate : 0;
  const afterPrior = rawTdee + priorDelta;
  return Object.assign(base, { ok: true, tdee: Math.round(afterPrior / 10) * 10,
    mealCover: mealCover, weightCover: weightCover, thickness: thickness,
    autoEligible: autoEligible, intake: Math.round(intake), intakeExact: intake,
    slopeWeek: slope * 7, rawTdee: rawTdee, rawExact: rawExact,
    bodyKcal: -slope * 7700, maint: (maint > 0 ? maint : null),
    priorRate: priorRate, priorDelta: priorDelta, afterPrior: afterPrior,
    prevTdee: null, prevDelta: 0 });
}
/* 実TDEE本体（v505）：7日前の実TDEEと4分の1混ぜる。
   前回値は保存せず、同じ混ぜ方で最大12週前まで古い週から順に1回ずつ再計算する。
   7日前が出せない時・区切り直し起点より前へは混ぜない（各週も同じ起点日で切る）。
   maint 引数：undefined＝身体データの維持カロリー推定を使う／null＝寄せない（診断用） */
function realTdeeCalc(endDs, mealDays, weights, fromDs, maint) {
  const endLimit = endDs || shiftDate(dstr(new Date()), -1);
  let from = (fromDs !== undefined) ? fromDs
    : (endDs === undefined && mealDays === undefined && weights === undefined &&
       typeof bodyData !== 'undefined' && bodyData) ? bodyData.tdeeFrom : null;
  if (!from || !/^\d{4}-\d{2}-\d{2}$/.test(from)) from = null;
  let mnt = maint;
  if (mnt === undefined) {
    let bc = null;
    try { bc = (typeof bodyCalc === 'function') ? bodyCalc() : null; } catch (e) { bc = null; }
    mnt = (bc && bc.maint > 0) ? bc.maint : null;
  }
  let prevFinal = null, cur = null, prevUsed = null;
  for (let k = 12; k >= 0; k--) {
    const b = realTdeeBaseCalc(shiftDate(endLimit, -7 * k), mealDays, weights, from, mnt);
    if (!b.ok) { prevFinal = null; if (k === 0) cur = b; continue; }
    const finalExact = (prevFinal === null) ? b.afterPrior : 0.75 * b.afterPrior + 0.25 * prevFinal;
    if (k === 0) { cur = b; prevUsed = prevFinal; cur.finalExact = finalExact; }
    prevFinal = finalExact;
  }
  if (!cur || !cur.ok) return cur;
  const tdee = Math.round(cur.finalExact / 10) * 10;
  if (!(tdee >= 800 && tdee <= 6000)) { cur.ok = false; cur.outOfRange = true; return cur; }
  cur.tdee = tdee;
  cur.prevTdee = (prevUsed === null) ? null : Math.round(prevUsed / 10) * 10;
  cur.prevDelta = (prevUsed === null) ? 0 : cur.finalExact - cur.afterPrior;
  return cur;
}

/* ===== 自動目標の計算・ペース予測・停滞の説明（v369、v470で自動化）：
   目標kcal＝実TDEE＋目標調整（身体データの設定の減量/増量/リコンプ）。
   信頼度「高」の時だけ週1回、applyAutoTarget が目標へ反映する。ボタン・段階設定は廃止 ===== */
function tdeeProposal(rt, bc, marks) {
  if (!rt || !rt.ok || !rt.autoEligible || !bc) return null; /* 自動更新の条件を満たす時だけ計算する（v503） */
  const goal = BODY_GOALS[bc.goal] ? bc.goal : 'recomp';
  const paceKey = paceOf(bc);
  const mk = marks || appliedMarks(bc);
  const baseAdj = goalAdj(goal, paceKey);
  const adj = effectiveAdj(goal, paceKey, mk.weaken);
  let proposal = rt.tdee + adj, floored = false;
  if (goal === 'cut' && proposal < bc.bmr) { proposal = Math.ceil(bc.bmr / 10) * 10; floored = true; /* 切り上げて基礎代謝を下回らない */ } /* 基礎代謝を下回らない */
  const rawProposal = proposal;
  let held = false;
  if (mk.hold && ((goal === 'cut' && proposal < bc.kcal) || (goal === 'bulk' && proposal > bc.kcal))) {
    proposal = bc.kcal; held = true; /* 守り（v517）：深くする方向へは寄せない。浅くする方向は止めない */
  }
  const diff = proposal - bc.kcal;
  const same = Math.abs(diff) < 50;
  const pace = adj * 7 / 7700, paceHalf = 0;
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
  return { goal: goal, pace: paceKey, adj: adj, baseAdj: baseAdj, weaken: mk.weaken || null, hold: held, rawProposal: rawProposal, proposal: proposal, floored: floored, diff: diff, same: same,
    paceLo: pace - paceHalf, paceHi: pace + paceHalf, weeks: weeks, nowWeeks: nowWeeks, plateau: plateau };
}
/* 自動目標の反映（v470、v502で中は上限つき）：
   信頼度「高」は週1回そのまま自動更新、「中」は週1回最大100kcalまで寄せる、「低」は維持。
   目標・ペースを変えた時は調整幅の差分だけすぐ反映し、実TDEEの見直しは元の更新日に行う。
   高の時だけ、目標・ペース変更で週の途中でもそのまま出し直す。 */
let autoTargetBusy = false;
function autoSettingMismatch() {
  return bodyData.autoKcal > 0 &&
    (bodyData.autoGoal !== (BODY_GOALS[bodyData.goal] ? bodyData.goal : 'recomp') ||
     (bodyData.autoPace || 'std') !== paceOf(bodyData));
}
function autoTargetDue() {
  if (bodyData.kcalManual > 0) return false;
  if (!(bodyData.autoKcal > 0)) return true; /* 未開始 */
  if (autoSettingMismatch()) return true;
  const today = dstr(new Date());
  return !bodyData.autoDate || bodyData.autoDate <= shiftDate(today, -7);
}
function applyGoalPaceDiff() {
  const bc = bodyCalc();
  if (!bc || bc.manual || !bc.auto || !autoSettingMismatch()) return null;
  /* 設定変更時はその場で判定し直し、弱めた幅同士の差分で出す（v517）。守りは差分を止めない */
  const oldAdj = effectiveAdj(bc.autoGoal || bc.goal, bc.autoPace || 'std', bc.autoWeaken || null);
  const mat = freshMaterial(bc.goal, bc.pace);
  const newAdj = effectiveAdj(bc.goal, bc.pace, mat.weaken);
  let next = bc.kcal + (newAdj - oldAdj), floored = false;
  if (bc.goal === 'cut' && next < bc.bmr) { next = Math.ceil(bc.bmr / 10) * 10; floored = true; }
  const ok = transact(['body'], () => {
    const nb = Object.assign({}, bodyData, { autoKcal: next, autoPrev: bc.kcal,
      autoGoal: bc.goal, autoPace: bc.pace, autoFloored: floored });
    if (mat.weaken) nb.autoWeaken = mat.weaken; else delete nb.autoWeaken;
    delete nb.autoHold; /* 守りは次の週1回更新で判定し直す */
    bodyData = nb;
  });
  return ok ? { from: bc.kcal, to: next, floored: floored, weaken: mat.weaken } : null;
}
function applyAutoTarget() {
  try {
    if (autoTargetBusy || !autoTargetDue()) return false;
    const bc = bodyCalc();
    if (!bc || bc.manual) return false;
    const rt = realTdeeCalc();
    if (autoSettingMismatch()) {
      autoTargetBusy = true;
      const shifted = applyGoalPaceDiff();
      autoTargetBusy = false;
      return !!shifted;
    }
    if (!rt.ok || !rt.autoEligible) return false; /* 記録条件を満たさない週は弱めも守りも確定せず維持（v517） */
    const mat = freshMaterial(bc.goal, bc.pace);
    const marks = { weaken: mat.weaken, hold: holdMaterial(bc.goal, bc, rt, mat) };
    const p = tdeeProposal(rt, bc, marks);
    if (!p) return false;
    const next = bc.kcal + Math.max(-100, Math.min(100, p.proposal - bc.kcal));
    autoTargetBusy = true;
    const today = dstr(new Date());
    const ok = transact(['body'], () => {
      const nb = Object.assign({}, bodyData, { autoKcal: next, autoDate: today,
        autoPrev: bc.kcal, autoGoal: p.goal, autoPace: p.pace,
        autoFloored: p.floored && next === p.proposal,
        adjKcal: 0, adjDate: today }); /* 自動補正の累積は0に戻して二重補正を防ぐ */
      if (marks.weaken) nb.autoWeaken = marks.weaken; else delete nb.autoWeaken;
      if (marks.hold) nb.autoHold = true; else delete nb.autoHold;
      bodyData = nb;
    });
    autoTargetBusy = false;
    return ok;
  } catch (e) { autoTargetBusy = false; return false; }
}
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
  const lines = ['目標は今日食べる量の目安、実TDEEは維持カロリーの実測目安です。普段は目標までの残りを見てください。',
    '運動消費（有酸素を含む）は、目標カロリーにも実TDEEにも足していません。実TDEEは、食べた量と体重の変化から出しています。'];
  let p = null;
  const cover = r.periodDays ? r.mealN / r.periodDays : 0;
  const coverTxt = String(Math.round(cover * 1000) / 10).replace(/\.0$/, '') + '%';
  const condLines = () => {
    lines.push('自動更新の条件：');
    lines.push('・食事カバー ' + coverTxt + '（60%以上）');
    lines.push('・体重 ' + r.weightN + '件（14件以上）');
    lines.push('・期間 ' + r.periodDays + '日（14日以上）');
    lines.push('・最新の体重 ' + (r.weightN ? fmtD(r.end) : 'なし') + '（7日未満）');
    lines.push('・手入力 ' + (bc && bc.manual ? 'あり' : '空欄'));
  };
  const autoLine = () => {
    if (!bc) return;
    if (bc.manual) lines.push('手入力で固定中なので自動更新はしません。身体データの目標カロリーを空欄にすると、条件を満たした時に自動更新が始まります。');
    else if (r.ok && r.autoEligible) lines.push('目標は週1回見直します。1回で変えるのは最大100kcalまでです。' +
      (bc.auto && bc.autoDate ? '次回は' + fmtD(shiftDate(bc.autoDate, 7)) + '以降です。' : ''));
    else if (bc.auto) lines.push('自動更新の条件を満たしていないので、今の目標' + nf(bc.kcal) + 'kcalを維持します。');
    else lines.push('自動更新はまだ始まっていません。条件を満たすと始まります。');
    condLines();
  };
  if (r.ok) {
    /* 根拠は1逆算／2記録が薄い分を寄せる／3前回と混ぜるの3段落＋実TDEE計算（v505決定の見本）。
       2・3は修正が無い時も段落を出し、理由を短く書く（v507。番号が飛ぶと欠けたように見えるため）。
       詳しい説明は影響が10kcal以上の時だけ。表示額は10kcal単位に丸め、合計が検算できる形を守る */
    const wk = Math.round(r.slopeWeek * 10) / 10;
    const r10 = v => Math.round(v / 10) * 10;
    const sgn = v => (v >= 0 ? '+' : '−') + nf(Math.abs(v));
    const dfmt = v => (v >= 0 ? nf(v) : '−' + nf(Math.abs(v)));
    const amt = v => v === 0 ? '約0kcal' : '約' + sgn(v) + 'kcal';
    const intakeD = r10(r.intakeExact), rawD = r.rawTdee;
    const bodyD = rawD - intakeD; /* 正＝体重が減った分、負＝体重へ回った分 */
    const fullPrior = !!(r.maint && Math.abs(r.priorDelta) >= 10);
    const priorD = r10(r.priorDelta); /* 維持カロリー推定が出せない時は priorDelta が0 */
    const fullPrev = !!(r.prevTdee !== null && Math.abs(r.prevDelta) >= 10);
    /* 前回と混ぜた時は合計が検算できるよう残りで出す。混ぜていない時は0で、
       逆算（10kcal単位）＋2の表示額が実TDEEと一致する */
    const prevD = r.prevTdee !== null ? r.tdee - rawD - priorD : 0;
    lines.push(fmtD(r.start) + '〜' + fmtD(r.end) + 'の' + r.periodDays + '日間から出しています。食事' + r.mealN + '日、体重' + r.weightN + '件です。');
    lines.push({ h: '1 記録からの逆算' });
    lines.push('食事平均 約' + nf(intakeD) + 'kcal/日');
    lines.push(bodyD >= 0 ? '＋ 体重が減った分 約' + nf(bodyD) + 'kcal/日'
      : '− 体重へ回った分 約' + nf(Math.abs(bodyD)) + 'kcal/日');
    lines.push('＝ 記録からの逆算 約' + nf(rawD) + 'kcal/日');
    lines.push('食事平均と体重の流れは、直近の記録を重視します。最近の記録を重く見るのは、生活の変化に早く追いつくためです。');
    if (Math.abs(wk) >= 0.1) {
      lines.push('体重は最初と最後だけでなく、' + r.weightN + '件全体の流れで見ると週に約' +
        fmtKg(Math.abs(wk)) + 'kg' + (wk < 0 ? '減る' : '増える') + 'ペースです。');
      lines.push('体重が' + (wk < 0 ? '減った' : '増えた') + '分は、週' + fmtKg(Math.abs(wk)) +
        'kg × 7,700kcal ÷ 7日 ≒ ' + nf(Math.round(Math.abs(wk) * 7700 / 7)) + 'kcal/日です（' +
        nf(Math.abs(bodyD)) + 'kcalは、小数点以下まで使って計算しています）。');
    } else {
      lines.push('体重は最初と最後だけでなく、' + r.weightN +
        '件全体の流れで見ると、週0.1kg未満の変化です。');
      lines.push('体重1kgの変化を7,700kcalの目安として、1日分に換算しています。');
    }
    lines.push({ h: '2 記録が薄い分を寄せる' });
    if (fullPrior) {
      const pct = v => '約' + Math.round(v * 100) + '%';
      lines.push('逆算' + nf(rawD) + 'と維持カロリー推定' + nf(r.maint) + 'の差' +
        dfmt(r.maint - rawD) + ' × ' + pct(r.priorRate) + '（不足記録％の半分）＝ ' + sgn(priorD) + 'kcal');
      lines.push('食事記録は期間中（' + r.periodDays + '日）毎日で満点、体重記録は28件で満点です。');
      lines.push('現在の食事記録' + r.mealN + '/' + r.periodDays + '日（' + pct(r.mealCover) +
        '）、体重記録' + r.weightN + '件（' + pct(r.weightCover) + '）、記録合計は' + pct(r.thickness) +
        'です。不足記録は' + pct(1 - r.thickness) + 'で、その半分が' + pct(r.priorRate) + 'です。');
      lines.push('維持カロリー推定は、身体データページに入力してある身長・年齢・性別・体重から基礎代謝を出し、日常の動きの設定と直近4週の運動量を掛けた目安です。');
      lines.push('記録が薄い時でも、実TDEEが推定そのものにならないよう、寄せるのは足りない分の半分までにしています。記録がそろうほど寄せる割合は小さくなり、逆算そのままに近づきます。');
    } else if (!r.maint) {
      lines.push('維持カロリー推定が出せないため、今回は寄せていません（0kcal）。身体データページで身長・年齢・性別がそろうと、記録が薄い時に推定へ不足分の半分まで寄せます。');
    } else if (r.thickness >= 1) {
      lines.push('今回は食事' + r.mealN + '/' + r.periodDays + '日・体重' + r.weightN +
        '件で記録がそろっているため、寄せる分は0kcalです。記録が薄い時は、維持カロリー推定へ不足分の半分まで寄せます。');
    } else {
      lines.push('今回は寄せる分が' + amt(priorD) + 'です（食事' + r.mealN + '/' + r.periodDays +
        '日、体重' + r.weightN + '件）。記録が薄い時は、維持カロリー推定へ不足分の半分まで寄せます。');
    }
    lines.push({ h: '3 前回と混ぜる' });
    if (fullPrev) {
      const diffPrev = r.prevTdee - (rawD + priorD);
      lines.push('数値が大幅に変わらないように、7日前の実TDEE ' + nf(r.prevTdee) +
        'kcalとの差' + dfmt(diffPrev) + 'の、4分の1だけ混ぜます（' + sgn(prevD) + 'kcal）。');
      lines.push('混ぜる割合を4分の1に固定しているのは、跳ねを抑えつつ生活の変化に追いつけるようにするためです。半分混ぜると追いつくのが遅くなり、混ぜないと数字が跳ねます。差' +
        dfmt(diffPrev) + ' × 4分の1 ≒ ' + sgn(prevD) + 'kcalです。');
    } else if (r.prevTdee === null) {
      lines.push('今回は7日前の実TDEEが出せないため、混ぜる分は0kcalです。出せる時は、数値が大幅に変わらないよう差の4分の1を混ぜます。');
    } else {
      lines.push('7日前の実TDEE ' + nf(r.prevTdee) + 'kcalとの差が小さいため、混ぜる分は' + amt(prevD) +
        'です。数値が大幅に変わらないよう、差の4分の1を混ぜています。');
    }
    lines.push({ h: '実TDEE計算' });
    lines.push('1の逆算 約' + nf(rawD) + 'kcal/日' +
      (fullPrior || priorD !== 0 ? ' ＋2の' + sgn(priorD) + 'kcal' : '') +
      (fullPrev || prevD !== 0 ? ' ＋3の' + sgn(prevD) + 'kcal' : '') +
      ' ＝ 実TDEE 約' + nf(r.tdee) + 'kcal/日');
    lines.push({ sp: 1 }); /* 式と目標の説明の間に空白を空ける（v507） */
    autoLine();
    p = (bc && r.ok && r.autoEligible) ? tdeeProposal(r, bc, proposalMarks(bc, r)) : tdeeProposal(r, bc);
    const fmtPace = v => (v > 0 ? '+' : v < 0 ? '−' : '±') + fmtKg(Math.abs(Math.round(v * 10) / 10));
    if (bc) {
      const applied = appliedMarks(bc);
      const baseAdj = goalAdj(bc.goal, bc.pace);
      const adjOf = effectiveAdj(bc.goal, bc.pace, applied.weaken);
      const adjName = BODY_GOALS[bc.goal].label + '・' + BODY_PACES[bc.pace].label;
      const adjCalc = applied.weaken
        ? adjName + 'の' + nf(Math.abs(baseAdj)) + 'kcalを100kcal弱めて' + nf(Math.abs(adjOf)) + 'kcal'
        : adjName + 'の' + nf(Math.abs(adjOf)) + 'kcal';
      let adjShown = false;
      if (bc.manual) {
        lines.push('目標は' + nf(bc.kcal) + 'kcalです（手入力で固定中です）。');
      } else if (bc.auto) {
        const prevTxt = bc.autoPrev ? '前回' + (bc.kcal - bc.autoPrev >= 0 ? '+' : '−') + nf(Math.abs(bc.kcal - bc.autoPrev)) + 'kcal、' : '';
        const nextTxt = bc.autoDate ? '次回は' + fmtD(shiftDate(bc.autoDate, 7)) + '以降です。' : '';
        if (bc.autoFloored) {
          lines.push('目標は' + nf(bc.kcal) + 'kcalです（' + (bc.autoDate ? fmtD(bc.autoDate) + '更新、' : '') + prevTxt +
            '基礎代謝を下回らないよう、ここで止めています。' + nextTxt + '）');
        } else if (bc.autoPrev && Math.abs(bc.kcal - bc.autoPrev) <= 100) {
          lines.push('目標は' + nf(bc.kcal) + 'kcalです（' + (bc.autoDate ? fmtD(bc.autoDate) + '更新、' : '') +
            '前回' + nf(bc.autoPrev) + 'kcalから' + nf(Math.abs(bc.kcal - bc.autoPrev)) + 'kcal' +
            (bc.kcal >= bc.autoPrev ? '上げました' : '下げました') + '。' + nextTxt + '）');
        } else {
          const atUpdate = bc.kcal - adjOf;
          const how = adjOf === 0 ? '実TDEEそのままです'
            : '実TDEE約' + nf(atUpdate) + 'kcalから' + adjCalc + 'を' + (adjOf < 0 ? '引いた' : '足した') + 'ものです';
          adjShown = true;
          lines.push('目標は' + nf(bc.kcal) + 'kcalです（' + (bc.autoDate ? fmtD(bc.autoDate) + 'の更新時の' : '') + how + '。' + prevTxt + nextTxt + '）');
        }
        if (applied.weaken && !adjShown) lines.push('調整幅は' + adjCalc + 'です。');
        if (p && p.hold) {
          lines.push('今の実TDEEなら約' + nf(p.rawProposal) + 'kcalですが、摂取平均が目標から離れているため、行き先は今の目標' + nf(bc.kcal) + 'kcalで止めています。');
        } else if (applied.hold && !p) {
          lines.push('摂取平均が目標から離れているため、深くする方向へは寄せていません。');
        }
        if (p && Math.abs(p.proposal - bc.kcal) >= 10) {
          lines.push('今の実TDEEなら、目標は約' + nf(p.proposal) + 'kcalです。');
          lines.push('今の目標' + nf(bc.kcal) + 'kcalとは' + nf(Math.abs(p.proposal - bc.kcal)) + 'kcal差があります。');
          const capped = bc.kcal + Math.max(-100, Math.min(100, p.proposal - bc.kcal));
          lines.push('次回の' + fmtD(shiftDate(bc.autoDate || dstr(new Date()), 7)) +
            '以降に' + nf(Math.abs(capped - bc.kcal)) + 'kcalだけ寄せて、約' + nf(capped) + 'kcalにします。');
        }
      } else {
        lines.push('目標は' + nf(bc.kcal) + 'kcalです（仮定の計算です。仮定の維持は' + nf(bc.maint) + 'kcalで、実TDEEとの差は' +
          (r.tdee - bc.maint >= 0 ? '+' : '−') + nf(Math.abs(r.tdee - bc.maint)) + 'kcalです。条件を満たすと、実TDEE' +
          (baseAdj === 0 ? 'そのまま' : (baseAdj > 0 ? '＋' : '−') + adjName + nf(Math.abs(baseAdj)) + 'kcal') + 'で自動で決まります）。');
      }
      /* 見込みは今の目標と今の実TDEEの差から出す（更新前の目標で計算しない。v501） */
      const paceC = (bc.kcal - r.tdee) * 7 / 7700, paceH = 0;
      lines.push('目標通りに食べると週' + fmtPace(paceC) + 'kgペースの見込みです。');
      const diffKg = bc.targetKg > 0 ? bc.targetKg - bc.kg : 0;
      if (Math.abs(diffKg) >= 0.1 && paceC !== 0 && (diffKg > 0) === (paceC > 0)) {
        const magHi = Math.abs(paceC) + paceH, magLo = Math.abs(paceC) - paceH;
        const lo = Math.max(1, Math.round(Math.abs(diffKg) / magHi));
        const hi = magLo > 0 ? Math.max(1, Math.round(Math.abs(diffKg) / magLo)) : null;
        lines.push('目標' + fmtKg(bc.targetKg) + 'kgまで約' + lo + (hi && hi !== lo ? '〜' + hi : '') + '週間の見込みです。');
      }
    }
    if (p && p.nowWeeks) lines.push('今のペース（週' + fmtPace(r.slopeWeek) + 'kg）のままなら、目標' +
      fmtKg(bc.targetKg) + 'kgまで約' + p.nowWeeks.lo +
      (p.nowWeeks.hi && p.nowWeeks.hi !== p.nowWeeks.lo ? '〜' + p.nowWeeks.hi : '') + '週間の見込みです。');
    if (p && p.plateau) lines.push('体重が横ばいぎみです。水分で数日〜1週間ほど横ばいに見えることがあります。' +
      '食事の付け忘れや活動量の変化でも止まって見えます。体重が減ると消費も少しずつ下がります。');
  } else {
    lines.push(r.outOfRange
      ? '記録の確認が必要です（数字が通常の範囲を外れています）。'
      : 'まだ出せません。' + r.missing.join('・') + 'が必要です。');
    if (r.mealN || r.weightN) lines.push(fmtD(r.start) + '〜' + fmtD(r.end) + '、食事' + r.mealN + '日・体重' + r.weightN + '件です。');
    autoLine();
  }
  /* 途切れの扱いを見せる（v384）。記録が何も無い時は途切れ扱いにしない */
  const hasRecord = !!(r.mealN || r.weightN || r.lowN);
  if (hasRecord && r.noMealN) lines.push('記録のない' + r.noMealN + '日は平均に入れていません');
  if (r.lowN) lines.push('部分記録の疑いで' + r.lowN + '日除きました');
  if (hasRecord && r.gap) lines.push(fmtD(r.gap.start) + '〜' + fmtD(r.gap.end) + 'の' + r.gap.len + '日間、記録が途切れています');
  if (r.from) lines.push(fmtD(r.from) + 'から区切り直し済みです（それ前の記録は入れていません）');
  else if (hasRecord && r.gap) lines.push('途切れの前を入れずに区切り直すこともできます');
  if (r.ok) lines.push('水分でもぶれます。食事の付け忘れがあると低く出ます。活動量が変わると実TDEEはずれます。');
  lines.push({ h: '奨励水分量の根拠' }); /* 見出しで塊を分ける（v475） */
  lines.push('奨励水分量は体重×40mlが基本です。トレーニングや有酸素・HIITの日は運動の分を、カフェイン（コーヒーを含む）を記録した日は200ml、クレアチンを記録した日は500mlを足します。');
  /* 区切り直し・取り消しは説明文の下の文字ボタン（v384）。下の閉じるとは分けて誤タップを防ぐ */
  let resetBtns = '';
  /* 区切り直し済みの時は取り消しだけ。新しい途切れが起点より後にある時だけ再度の区切り直しも出す */
  if ((hasRecord || r.from) && (!r.from || (r.gap && r.resetCand > r.from))) {
    resetBtns += '<button type="button" class="rt-reset" onclick="resetRealTdee()">' +
      fmtD(r.resetCand) + 'から区切り直す</button>';
  }
  if (r.from) {
    resetBtns += '<button type="button" class="rt-reset" onclick="undoRealTdeeReset()">区切り直しを取り消す</button>';
  }
  if (resetBtns) { lines.push({ h: '区切り直し' }); lines.push('仕事や活動量、食事のフェーズが大きく変わったら、区切り直しがおすすめです（それ前の記録は計算に入れなくなります）'); }
  const o = document.createElement('div');
  o.id = 'modal';
  o.setAttribute('role', 'dialog');
  o.setAttribute('aria-modal', 'true');
  o.setAttribute('aria-label', '実TDEEの根拠');
  o.innerHTML = '<div class="modal-box rt-basis-box"><div class="rt-basis-h">実TDEEの根拠</div>' +
    lines.map(l => l && l.h ? '<div class="rt-basis-sec">' + l.h + '</div>'
      : l && l.sp ? '<div class="rt-basis-gap"></div>'
      : '<div class="rt-basis-line">' + l + '</div>').join('') + resetBtns +
    '<div class="modal-actions"><button type="button" class="modal-danger">閉じる</button></div></div>';
  o.addEventListener('click', e => {
    if (e.target.closest('.rt-reset')) return; /* 区切り直し・取り消しは各ボタンの処理に任せる */
    if (e.target === o || e.target.closest('button')) { o.remove(); restoreModalFocus(); }
  });
  document.body.appendChild(o);
  focusModal(o, '.modal-actions button:last-child', { preventScroll: true }); /* 安全側＝閉じる。開いた時は一番上から */
  const rbox = o.querySelector('.rt-basis-box'); if (rbox) rbox.scrollTop = 0;
};

/* ===== グラフ詳細ページ（v427、ロードマップ8位）：トップの体重・摂取kcal推移枠タップで開く全画面。
   グラフ中心で説明は最小限。操作（区切り直し）は根拠ダイアログに残す。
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
      '</span>' : '';
  let h = '<div class="dt-head"><div class="dt-ttl gd-head"><span class="gd-ttl">体重・摂取kcal推移</span>' + sub + '</div>' +
    '<button type="button" class="dt-x" data-graph="close" aria-label="閉じる">✕</button></div><div class="dt-body gd-body">';
  if (!r.points.length && !hasMeal) {
    return h + '<div class="ai-card"><div class="ai-line"><span>体重・食事の記録がまだありません。記録が入ると、ここに傾きと摂取kcalが出ます。</span></div></div></div>';
  }

  /* 体重の傾き：実測点＋Huber回帰の直線（表示は進捗の次） */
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

  /* 目標体重までの進捗：身体データページと同じ開始体重→目標体重（最上段・結論） */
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

  /* 摂取kcalの日別棒：計算期間と同じ並び。除外日は薄く */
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
    /* 平均だけ1行残す（v508）：実TDEEと同じ平均（直近重視・部分記録除外）。出せない時は出さない */
    let avgLine = '';
    if (r.ok) {
      if (bc && bc.kcal > 0) {
        const d = r.intake - bc.kcal;
        avgLine = '<div class="gd-note">平均 ' + nf(r.intake) + 'kcal（' +
          (d === 0 ? '目標と同じ' : '目標 ' + nf(bc.kcal) + 'kcalより' + nf(Math.abs(d)) + 'kcal' + (d < 0 ? '少ない' : '多い')) + '）</div>';
      } else avgLine = '<div class="gd-note">平均 ' + nf(r.intake) + 'kcal</div>';
    }
    secBars = '<div class="gd-h">摂取kcal（日別）</div><svg viewBox="0 0 ' + W + ' ' + H + '" width="100%" role="img" aria-label="摂取kcalの日別棒グラフ">' +
      '<defs><linearGradient id="gdBarGrad" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffffff" stop-opacity=".9"/><stop offset="1" stop-color="#9aa0a6" stop-opacity=".35"/></linearGradient></defs>' +
      (goalK > 0 ? '<line x1="0" x2="' + W + '" y1="' + f1(B - goalK / mxK * (B - T)) + '" y2="' + f1(B - goalK / mxK * (B - T)) +
        '" stroke="#d96b66" stroke-width="1" stroke-dasharray="4 3"/><text x="' + (W - 2) + '" y="' + f1(B - goalK / mxK * (B - T) - 4) +
        '" text-anchor="end" font-size="11" fill="#e89a95" font-family="Barlow Condensed,sans-serif">目標 ' + nf(goalK) + 'kcal</text>' : '') +
      bars + '<line x1="0" x2="' + W + '" y1="' + B + '" y2="' + B + '" stroke="#2a2a2c"/>' +
      '<text x="0" y="' + (H - 6) + '" font-size="11" fill="#ece8dd" font-family="Barlow Condensed,sans-serif">' + fmtD(r.start) + '</text>' +
      '<text x="' + W + '" y="' + (H - 6) + '" text-anchor="end" font-size="11" fill="#ece8dd" font-family="Barlow Condensed,sans-serif">' + fmtD(r.end) + '</text></svg>' +
      avgLine +
      (r.lowN ? '<div class="gd-note">薄い棒は部分記録の疑いで平均から除いた日です。</div>' : '');
  }

  /* 並び順（v509）：進捗（結論）→傾き→日別棒（平均1行付き）。記録の内訳は根拠ダイアログと見出し横に残して廃止。
     進捗が出ない時（目標未設定など）は傾きが最上段になる */
  return h + secProg + secTrend + secBars + '</div>';
}
/* ===== 自動補正（第2弾）：体重の週平均の動きが目標の想定とずれたら、目標カロリーを少しずつ寄せる。
   「目標通りに食べている」前提の目安補正。1回 ±150kcal まで・週1回まで・累積 ±600kcal まで。
   目標カロリーを手入力している間は止まる ===== */
function bodyAdjustCalc() {
  const b = bodyData;
  if (b.kcalManual > 0 || b.autoKcal > 0) return null; /* 手入力中・自動目標開始後は止まる（v470） */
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
    if (applyAutoTarget()) return; /* 自動目標が更新された週は補正しない */
    if (bodyData.kcalManual > 0 || bodyData.autoKcal > 0) return;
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
    lines.push('体重データ：記録' + wn + '件');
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
      if (c.manual) lines.push('目標カロリーは手入力で固定中です。空欄にすると、条件を満たした時に自動で更新されます。');
      else if (c.auto) lines.push('目標カロリーは実TDEEから自動で決まっています（' + (c.autoDate ? fmtD(c.autoDate) + '更新、' : '') + '週1回まで、最大100kcalまで寄せます）。');
      else if (c.adj) lines.push('体重の動きに合わせて、目標カロリーを' + (c.adj > 0 ? '+' : '') + c.adj + 'kcal補正中です。');
    }
    const rt = realTdeeCalc();
    if (rt.ok) {
      const p = tdeeProposal(rt, c);
      lines.push('実TDEEは約' + nf(rt.tdee) + 'kcalです（' + fmtD(rt.start) + '〜' + fmtD(rt.end) + 'の記録から逆算' + (rt.from ? '、' + fmtD(rt.from) + 'から区切り直し済み' : '') + '）。' +
        (c && c.manual ? '目標は手入力で固定中です。'
          : c && c.auto ? (!rt.autoEligible ? '自動更新の条件を満たしていないため、前回の目標を維持しています。'
              : '週1回最大100kcalまで目標を寄せます。')
          : !rt.autoEligible ? '自動更新の条件を満たすと、目標は実TDEEから自動で決まります。'
          : '目標は実TDEEから自動で決まります。'));
    } else {
      lines.push('実TDEEはまだ出せません（' + (rt.outOfRange ? '記録の確認が必要です' : rt.missing.join('・')) + '）。');
    }
  } catch (e) { return []; }
  return lines;
}
let bodyEl = null; /* 身体データページ（全画面） */
let bodyState = { date: null, form: null };
function shiftDate(ds, n) { const p = ds.split('-').map(Number); return dstr(new Date(p[0], p[1] - 1, p[2] + n)); }
window.openBodyPage = openBodyPage; /* v445分割で宣言側へ移動（旧extras.js 2208行目） */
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
    '<div class="ai-note">目標カロリーを空にすると自動になります。記録の条件を満たすと週1回まで目標を見直し、最大100kcalまで寄せます。手入力した間は固定され、自動更新も止まります。リコンプでは目標ペースによらず±0です。</div>';
  /* 推奨 */
  h += '<div class="dt-sec">推奨</div>';
  if (c) {
    h += row('基礎代謝', nf(c.bmr) + 'kcal') +
      row('維持カロリー推定', nf(c.maint) + 'kcal') +
      '<div class="ai-card"><div class="ai-line"><span>活動量は「' + (BODY_LIFE[b.life] || BODY_LIFE.mid).label + '」＋運動分（直近4週：トレ週' + (Math.round(c.trainWk * 10) / 10) + '回・有酸素週' + c.cardioWk + '分）で計算しています。</span></div></div>' +
      row('目標カロリー', nf(c.kcal) + 'kcal' + (c.manual ? '（手入力で固定中）' : c.auto ? '（自動' + (c.autoDate ? '・' + fmtD(c.autoDate) + '更新' : '') + '）' : '')) +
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
    /* 自動目標は設定保存で消さない（v470）。目標・ペースを変えたら次回表示時に出し直す */
    if (bodyData.autoKcal > 0) { nb.autoKcal = bodyData.autoKcal; if (bodyData.autoDate) nb.autoDate = bodyData.autoDate;
      if (bodyData.autoPrev) nb.autoPrev = bodyData.autoPrev; if (bodyData.autoGoal) nb.autoGoal = bodyData.autoGoal;
      if (bodyData.autoPace) nb.autoPace = bodyData.autoPace; if (bodyData.autoFloored) nb.autoFloored = true;
      if (bodyData.autoWeaken) nb.autoWeaken = bodyData.autoWeaken; if (bodyData.autoHold) nb.autoHold = true; }
    const settingChanged = nb.goal !== (BODY_GOALS[bodyData.goal] ? bodyData.goal : 'recomp') || nb.pace !== paceOf(bodyData);
    const ok = transact(['body'], () => { bodyData = nb; });
    if (ok) {
      bodyState.form = { height: nb.heightCm || '', age: nb.age || '', sex: nb.sex || '', goal: nb.goal, pace: nb.pace, life: nb.life, target: nb.targetKg || '', kcal: nb.kcalManual || '' };
      let msg = '設定を保存しました。';
      if (settingChanged && bodyData.autoKcal > 0 && !(bodyData.kcalManual > 0)) {
        const shifted = applyGoalPaceDiff();
        if (shifted) msg += '目標は' + nf(shifted.from) + 'kcalから' + nf(shifted.to) + 'kcalへ変えました。' +
          '実TDEEの見直しは元の更新日に行います。';
      } else if (settingChanged && bodyData.kcalManual > 0) {
        msg += '手入力の目標を優先します。';
      }
      leaveBodyPage(); alert(msg);
    } /* v458：保存できたら閉じてトップへ戻る（✕と同じ戻り方） */
    return;
  }
}

/* ===== テスト用窓口（test.html 専用。通常の画面からは使われない）
   自己診断ページがアプリ本体の計算・集計をそのまま借りてチェックするための入口。
   swap/restore はテスト用データへの差し替えと原状復帰（実データはテスト側で退避される） ===== */
