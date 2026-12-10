/* =====================================================================
   extras.js：画面（ホーム／カレンダー／日付シート／メニュー編集／テンキー／テーマ／タブ）と、描画の入口
   index.html のスクリプトの後ろに読み込む。index.html の関数は上書き（ラップ）しない

   ■ extras.js が index.html に公開するもの（index.html はこれ以外の中身を知らない）
     requestRender(scope)  … 画面更新の唯一の入口（下の paint）
     askConfirm / alert    … 確認ダイアログ・トースト
     todayType / menuAddExercise / tplExport / tplImport … 部位・メニュー（PARTS.menu もここで登録）
     Numpad                … テンキーの窓口（close / followNewRow / release）
   ■ PR演出：prSnap / prCheck / showPRModal（保存時の判定と、金色の「記録更新！！」モーダル＋ゴリ朱印の押印アニメ＋バイブ。初回記録は出さない）
   ■ ホームの種目行には開閉にかかわらず常に「詳細」ボタンがあり、種目別の詳細ページ（全画面）へ移動できる（openDetail）
     switchTab / enterFitness / openSetPage / setTheme / toggleHelp など … HTML の onclick から呼ばれるもの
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
/* ask のルール：msg はHTMLとしてそのまま出す。呼び出し側は、ユーザー由来の文字列を必ず escapeHtml してから渡すこと。
   <br> など意図的なHTMLは呼び出し側が書いたリテラルだけにする（生のユーザー入力をそのまま渡さない） */
function ask(msg, ok) {
  return new Promise(resolve => {
    const o = document.createElement('div');
    o.id = 'modal';
    o.innerHTML = '<div class="modal-box"><p>' + msg + '</p><div class="modal-actions">' +
      '<button type="button" data-v="0">キャンセル</button>' +
      '<button type="button" data-v="1" class="modal-danger">' + (ok || '削除') + '</button></div></div>';
    o.addEventListener('click', e => {
      const b = e.target.closest('button');
      if (b || e.target === o) { o.remove(); resolve(!!b && b.dataset.v === '1'); }
    });
    document.body.appendChild(o);
  });
}
window.askConfirm = ask;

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
      (t === cur ? ' aria-current="true"' : '') + '>' + t + '</button>').join('') +
    '</div><div class="modal-actions"><button type="button" data-v="">キャンセル</button></div></div>';
  o.addEventListener('click', e => {
    const b = e.target.closest('button');
    if (!b && e.target !== o) return;
    const v = b ? b.dataset.v : '';
    o.remove();
    if (v && v !== cur) updateDayPpl(d, v); /* 変えたときだけ保存して再描画 */
  });
  document.body.appendChild(o);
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
    o.remove();
    if (v) {
      const pr = HIIT_PRESETS.find(p => p.name === v);
      markHiitDay(d, v, pr ? { w: pr.work, r: pr.rest, n: pr.rounds } : null);
      renderSheet();
      requestRender('all');
    }
  });
  document.body.appendChild(o);
};

/* ===== テーマ切替（黒金／深海ブルー／森林グリーン）：localStorage に保存。グラフの色は変えない ===== */
const THEME_KEY = 'iron_theme';
const THEMES = ['gold', 'ocean', 'forest'];
const THEME_COLOR = { gold: '#0a0a0b', ocean: '#060d16', forest: '#0a110d' };
function getTheme() {
  try {
    const t = localStorage.getItem(THEME_KEY);
    return THEMES.indexOf(t) >= 0 ? t : 'gold';
  } catch (e) { return 'gold'; }
}
function applyTheme(t) {
  if (THEMES.indexOf(t) < 0) t = 'gold';
  document.documentElement.setAttribute('data-theme', t);
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', THEME_COLOR[t]);
  document.querySelectorAll('.th-btn').forEach(b => {
    const on = b.dataset.theme === t;
    b.classList.toggle('on', on);
    b.setAttribute('aria-pressed', on ? 'true' : 'false');
  });
}
/* ===== データ使用量（「設定」タブ：約◯KB／目安5MB）
   このアプリのキー（simple_ ＝記録・有酸素・部位・メニュー・復元前の控え など ／ iron_ ＝テーマ・最終バックアップ日）だけを数える。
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
window.setTheme = function (t) {
  if (THEMES.indexOf(t) < 0) return;
  const prev = document.documentElement.getAttribute('data-theme') || 'gold';
  let ok = true;
  try { localStorage.setItem(THEME_KEY, t); } catch (e) { ok = false; }
  if (!ok) { applyTheme(prev); window.alert('保存できませんでした'); return; } /* 保存できなければ見た目も元のまま */
  applyTheme(t);
  paintDataUsage(); /* テーマの保存でも使用量が変わる */
};

/* ===== ヘルプ（アコーディオン。初期は閉じる） ===== */
window.toggleHelp = function () {
  const body = document.getElementById('helpBody');
  const btn = document.getElementById('helpToggle');
  if (!body || !btn) return;
  const open = body.classList.toggle('hidden') === false;
  btn.setAttribute('aria-expanded', open ? 'true' : 'false');
  const chev = btn.querySelector('.help-chev');
  if (chev) chev.classList.toggle('is-open', open);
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
function cardioKcalPerMin(kind) {
  /* 有酸素1分あたりの消費kcal。種目の MET（低めの目安）×3.5×最新体重÷200。体重記録が無ければ固定値を種目比で換算（その他＝従来値と一致）。kind 省略時は 'other'（MET 5＝従来の統一値） */
  const met = (typeof window.cardioMetOf === 'function') ? window.cardioMetOf(kind) : 5;
  try {
    if (weightData && weightData.length) {
      const kg = Number(weightData[weightData.length - 1].kg);
      if (kg > 0) return met * 3.5 * kg / 200;
    }
  } catch (e) {}
  return KCAL_PER_MIN * met / 5;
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
function anCell(k, v, u, bd) {
  return '<div class="dt-cell"><div class="hm-lb">' + k + '</div><div class="dt-v">' + v + '<span class="dt-u">' + u + '</span></div>' + bd + '</div>';
}
function anSection(note, cur, prev, cc, cp) {
  let h = '<div class="bg-gray-800 border border-gray-700 rounded-2xl"><div class="hm-sub dt-pad an-note">' + note + '</div>' +
    '<div class="dt-grid">' + anCell('全部位 トレ回数', cur.days, '日', bdg(cur.days, prev.days, '日')) +
    anCell('全部位 総負荷量', nf(cur.vol), 'kg', bdg(cur.vol, prev.vol, 'kg')) + '</div>' +
    '<div class="an-hd"><span class="hm-lb">部位別</span><span class="hm-lb">回数</span><span class="hm-lb">総負荷量</span></div>';
  viewDef().days.forEach(t => {
    const a = cur.by[t], b = prev.by[t];
    h += '<div class="an-part"><span class="an-t">' + t + '</span>' +
      '<div class="an-c"><span class="dt-v">' + a.days + '<span class="dt-u">日</span></span>' + bdg(a.days, b.days, '日') + '</div>' +
      '<div class="an-c"><span class="dt-v">' + nf(a.vol) + '<span class="dt-u">kg</span></span>' + bdg(a.vol, b.vol, 'kg') + '</div></div>';
  });
  h += '<div class="an-hd"><span class="hm-lb">有酸素</span></div>' +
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
  let h = '<div class="bg-gray-800 border border-gray-700 rounded-2xl" style="margin-top:12px"><div class="dt-sec">' + (wkMode ? '今週のセット数' : '今月のセット数') + '</div><div class="hm-sub" style="padding:0 16px 6px">目安 ' + lo + '〜' + hi + 'セット（帯の範囲）</div><div class="dt-n">';
  aDays.forEach(t => {
    const n = c[t];
    /* ラベルはチップ化：少なめ=down（赤字赤枠）／目安内=up（金枠金字）／多め=same（薄灰の枠と字） */
    const st = n < lo ? '<span class="an-bd down">少なめ</span>' : (n <= hi ? '<span class="an-bd up">目安内</span>' : '<span class="an-bd same">多め</span>');
    h += '<div style="margin-bottom:10px"><div><span class="hm-lb">' + t + '</span></div>' +
      '<div style="display:flex;align-items:center;margin-top:2px"><span style="white-space:nowrap"><span class="dt-v">' + n + '</span><span class="dt-u">セット</span></span><span style="margin-left:8px">' + st + '</span></div>';
    const pct = Math.min(n, scale) / scale * 100;
    h += '<div style="position:relative;height:6px;border-radius:3px;background:var(--line);margin-top:4px">' +
      '<div style="position:absolute;left:40%;width:40%;top:0;bottom:0;border-radius:3px;background:var(--band)"></div>' +
      '<div style="position:absolute;left:0;top:0;bottom:0;width:' + pct + '%;border-radius:3px;background:linear-gradient(180deg,var(--gold-hi),var(--gold-lo))"></div></div>';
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
let musUnList = []; /* 未分類チップ→詳細ページ用：直近に描いた未分類の種目名 */
function fmtMuscleSets(v) { const r = Math.round(v * 10) / 10; return Number.isInteger(r) ? String(r) : String(r); }
/* 部位別ブロックのグループ分けは、見ている分割の定義（musGroups）から引く（PPL の表は従来の MUS_GROUPS と完全一致）。
   並びは定義側で持つ：三角筋後部はPULLの先頭、三頭はPUSHの最後。MUSCLES 本体の順序は他の画面で使うので変えない。
   定義で部位リストが null の見出し（UL の OTHER）は「残りの部位全部」をこの関数で展開する */
/* 部位別ブロックの部位行（1行目＝部位名だけ、2行目＝セット数・ラベル（チップ）・負荷量・比率（チップ）、3行目＝ゲージ。2行目の数字は17px（theme.css の .mus-grid .mv-row .dt-v）。月間もゲージ＋ラベルを付け、週間と見た目を統一。.mus-grid の中身だけ。未分類行は含まない） */
function muscleRowsHtml(agg, volAgg, prevVolAgg) {
  const wkMode = anPeriod !== 'month';
  /* 目安と物差し：週間は 10〜20／25満タン、月間は 40〜80／100満タン（目安帯はどちらも 40%〜80% の位置） */
  const lo = wkMode ? 10 : 40, hi = wkMode ? 20 : 80, scale = wkMode ? 25 : 100;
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
    h += '<div class="mus-grp"><span class="an-t">' + g[0] + '</span></div>';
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
    const dtBtn = wkMode ? '<button type="button" class="hm-dt mus-dt" data-an="musgraph" data-mid="' + m.id + '" aria-expanded="false">詳細<span class="hm-chev"></span></button>' : '';
    h += '<div style="margin-bottom:10px" data-musrow="' + m.id + '"><div style="display:flex;justify-content:space-between;align-items:center"><span class="hm-lb" style="white-space:nowrap">' + m.name + '</span>' + dtBtn + '</div>' +
      '<div class="mv-row" style="display:flex;align-items:center;flex-wrap:nowrap;margin-top:2px">' +
      '<span style="white-space:nowrap"><span class="dt-v">' + fmtMuscleSets(v) + '</span><span class="dt-u">セット</span></span>' +
      '<span style="margin-left:8px">' + st + '</span>' +
      '<span style="margin-left:10px;white-space:nowrap"><span class="dt-v">' + nf(vol) + '</span><span class="dt-u">kg</span></span>' + ratio + '</div>';
    const pct = Math.min(v, scale) / scale * 100;
    h += '<div style="position:relative;height:6px;border-radius:3px;background:var(--line);margin-top:4px">' +
      '<div style="position:absolute;left:40%;width:40%;top:0;bottom:0;border-radius:3px;background:var(--band)"></div>' +
      '<div style="position:absolute;left:0;top:0;bottom:0;width:' + pct + '%;border-radius:3px;background:linear-gradient(180deg,var(--gold-hi),var(--gold-lo))"></div></div>';
    if (wkMode) h += '<div class="mus-g" hidden></div>';
    h += '</div>';
    });
  });
  return h;
}
let musOpen = null; /* 部位別アコーディオンで開いている部位id（同時に1つだけ。ブロックを描き直すたび閉じる） */
/* 部位ごとの直近4週の総負荷量（古い順）。集計は muscleVolAgg／muscleAgg を週ごとに使うので、今週の点は部位別ブロックの今週の数字と必ず一致する。sets は自重のみ判定に使う */
function muscleWeekVolSeries(mid) {
  const r = anRanges(), out = [];
  const p = r.ws.split('-').map(Number), mon = new Date(p[0], p[1] - 1, p[2]); /* 今週の月曜 */
  for (let i = 3; i >= 0; i--) {
    const st = new Date(mon.getFullYear(), mon.getMonth(), mon.getDate() - i * 7);
    const ws = dstr(st), we = dstr(new Date(st.getFullYear(), st.getMonth(), st.getDate() + 6));
    const test = d => d >= ws && d <= we;
    out.push({ ws: ws, vol: Math.round(muscleVolAgg(test).tot[mid] || 0), sets: muscleAgg(test).tot[mid] || 0 });
  }
  return out;
}
/* 部位別4週グラフ（総負荷の線。点の上には値を出さず、点の下に日付／総負荷の2行を出す専用描画。共有の line() は詳細ページ等と共用なので触らない）。
   負荷のある週が2週未満なら線は引かず文言だけ。自重のみ（セット記録はあるが負荷が全部0）の部位は理由の文言に分ける */
function musGraphHtml(mid) {
  const s = muscleWeekVolSeries(mid), v = s.map(x => x.vol);
  if (v.filter(x => x > 0).length < 2) {
    if (v.every(x => x === 0) && s.some(x => x.sets > 0)) return '<div class="hm-sub">自重のみのため負荷量は0です</div>';
    return '<div class="hm-sub">2週以上の記録で推移グラフを表示</div>';
  }
  const w = 320, h = 168, px = 38, pt = 14, pb = 46;
  const mx = niceMax(Math.max(...v), 1000, Infinity);
  const X = i => px + i / (v.length - 1) * (w - 2 * px);
  const Y = val => h - pb - val / mx * (h - pt - pb);
  const f = x => x.toFixed(1);
  const cs = getComputedStyle(document.documentElement);
  const AG = (cs.getPropertyValue('--gold') || '').trim() || '#c9a96a';
  const AH = (cs.getPropertyValue('--gold-hi') || '').trim() || '#dcc28a';
  const P = v.map((val, i) => [X(i), Y(val)]), d = curvePath(P), id = 'g' + (++gid), L = P[P.length - 1];
  let grid = '';
  [0, mx / 2, mx].forEach(t => {
    const y = Y(t);
    grid += '<line x1="' + px + '" y1="' + f(y) + '" x2="' + (w - px) + '" y2="' + f(y) + '" stroke="#2a2a2c"/>' +
      '<text x="' + (px - 6) + '" y="' + f(y + 3.5) + '" text-anchor="end" font-size="10.5" fill="#ddd6c4" font-family="Barlow Condensed,sans-serif">' + nf(t) + '</text>';
  });
  let svg = '<div class="hm-leg"><span class="lg-g">総負荷量（kg）</span></div>' +
    '<svg width="100%" viewBox="0 0 ' + w + ' ' + h + '">' +
    '<defs><linearGradient id="' + id + '" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="' + AG + '" stop-opacity=".3"/><stop offset="1" stop-color="' + AG + '" stop-opacity="0"/></linearGradient></defs>' + grid +
    '<path d="' + d + ' L' + f(L[0]) + ',' + (h - pb) + ' L' + f(P[0][0]) + ',' + (h - pb) + ' Z" fill="url(#' + id + ')"/>' +
    '<path class="ln" pathLength="1" d="' + d + '" fill="none" stroke="' + AG + '" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>';
  P.forEach((q, i) => { if (i < P.length - 1) svg += '<circle cx="' + f(q[0]) + '" cy="' + f(q[1]) + '" r="2.5" fill="' + AG + '"/>'; });
  svg += '<circle cx="' + f(L[0]) + '" cy="' + f(L[1]) + '" r="9" fill="' + AG + '" opacity=".18"/>' +
    '<circle cx="' + f(L[0]) + '" cy="' + f(L[1]) + '" r="3.5" fill="' + AH + '"/>' +
    '<line x1="' + px + '" y1="' + (h - pb + 6) + '" x2="' + (w - px) + '" y2="' + (h - pb + 6) + '" stroke="#2a2a2c"/>';
  P.forEach((q, i) => {
    const lx = Math.min(Math.max(q[0], 30), w - 30); /* 端のラベルが切れないよう内側に寄せる */
    svg += '<text x="' + f(lx) + '" y="' + (h - pb + 22) + '" text-anchor="middle" font-size="11" fill="#ddd6c4" font-family="Barlow Condensed,sans-serif">' + fmtD(s[i].ws) + '</text>' +
      '<text x="' + f(lx) + '" y="' + (h - pb + 38) + '" text-anchor="middle" font-size="11" fill="' + (i === P.length - 1 ? '#ece8dd' : '#ddd6c4') + '" font-family="Barlow Condensed,sans-serif">' + nf(v[i]) + 'kg</text>';
  });
  return svg + '</svg>';
}
/* 部位別アコーディオンの開閉（その部位だけ差し替える。ブロック全体を描き直すとシェブロンの回転が再生されないため） */
function toggleMusGraph(b) {
  const wrap = b.closest('[data-musrow]'), root = document.getElementById('musBlock');
  if (!wrap || !root) return;
  const box = wrap.querySelector('.mus-g');
  if (!box) return;
  const wasOpen = musOpen === b.dataset.mid;
  root.querySelectorAll('[data-musrow]').forEach(w2 => {
    const bx = w2.querySelector('.mus-g');
    if (bx) { bx.hidden = true; bx.innerHTML = ''; }
    w2.classList.remove('mus-open');
    const bt = w2.querySelector('[data-an="musgraph"]');
    if (bt) bt.setAttribute('aria-expanded', 'false');
  });
  musOpen = null;
  if (wasOpen) return;
  box.innerHTML = musGraphHtml(b.dataset.mid);
  box.hidden = false;
  wrap.classList.add('mus-open');
  b.setAttribute('aria-expanded', 'true');
  musOpen = b.dataset.mid;
}
/* 未分類行の中身（数はセット数。チップは musUnList と対応させる） */
function muscleUnInnerHtml(agg) {
  return '<div style="display:flex;justify-content:space-between;align-items:baseline"><span class="hm-lb">未分類</span>' +
    '<span><span class="dt-v">' + agg.un + '</span><span class="dt-u">セット</span></span></div>' +
    '<div class="ren-chips" style="margin-top:6px">' + agg.names.map((n, i) => '<button type="button" class="ren-chip" data-an="musopen" data-i="' + i + '">' + escapeHtml(n) + '</button>').join('') + '</div>';
}
/* 部位別ブロック（切り替え式をやめ、セット数のゲージ＋負荷量と前期間比の数字を1ブロックに統合。バーだらけで見にくいという指摘への対応）。未設定の種目は末尾に「未分類」で出す */
function muscleBlockHtml() {
  musOpen = null; /* 描き直すたびアコーディオンは閉じた状態に戻る（別ページへ行く・期間切替もここを通る） */
  const wkMode = anPeriod !== 'month';
  const agg = muscleAggPeriod(anPeriod);
  musUnList = agg.names;
  const volAgg = muscleVolAggPeriod(anPeriod);
  const prevVolAgg = muscleVolAggPrev(anPeriod);
  let h = '<div class="bg-gray-800 border border-gray-700 rounded-2xl" style="margin-top:12px"><div class="dt-sec">' + (wkMode ? '今週の部位別セット数/負荷量' : '今月の部位別セット数/負荷量') + '</div><div class="hm-sub" style="padding:0 16px 6px">目安 ' + (wkMode ? '10〜20' : '40〜80') + 'セット（帯の範囲）</div><div class="mus-grid" style="padding:0 10px 10px">';
  h += muscleRowsHtml(agg, volAgg, prevVolAgg);
  if (agg.un > 0) {
    h += '<div style="grid-column:1/-1;margin-top:2px">' + muscleUnInnerHtml(agg) + '</div>';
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
  const trend = '<div id="anTrend" class="bg-gray-800 border border-gray-700 rounded-2xl" style="margin-top:12px">' + anTrendHtml() + '</div>';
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
  } else if (b.dataset.an === 'musgraph') {
    toggleMusGraph(b);
  } else if (b.dataset.an === 'musopen') {
    const n = musUnList[parseInt(b.dataset.i, 10)];
    if (n) openDetail(n); /* 未分類の種目：詳細ページの「効く部位」から設定できる */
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
  let prTotal = 0;
  const exList = Object.keys(byName).map(n => {
    const ds = Object.keys(byName[n]).sort();
    let best = null, pr = 0, rm = 0;
    ds.forEach(d => {
      const sets = byName[n][d];
      const v = metric(sets);
      rm = Math.max(rm, est1RM(sets));
      if (best === null) best = v;
      else if (v > best) { best = v; pr++; }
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
  return { days: dayList.length, vol: vol, prTotal: prTotal, mins: mins, xp: xp, lv: lv, title: title, curRun: curRun, maxRun: maxRun, ageDays: ageDays, top: top, ace: ace };
}
function shareGorillaCard() {
  try {
    const p = profileStats();
    const bgUri = cssImageUri(el => { el.style.background = 'var(--bgimg-cardio)'; });
    if (!bgUri) { alert('カードを作れませんでした'); return; }
    const bg = new Image();
    bg.onload = () => {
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
        c.font = '700 64px sans-serif'; c.fillText('ゴリラフィットネス', 540, 880);
        c.font = '400 44px sans-serif'; c.fillStyle = '#c9a96a';
        c.fillText('Lv.' + p.lv + ' ' + p.title, 540, 962);
        c.fillStyle = '#ece8dd'; c.font = '700 92px sans-serif';
        c.fillText('ゴリラ約' + gorillaHeads(p.vol) + '頭分', 540, 1095);
        c.font = '400 40px sans-serif'; c.fillStyle = '#b9b4a6';
        c.fillText('総負荷 ' + (Math.round(p.vol / 100) / 10) + 't ／ 通算 ' + p.days + '日 ／ PR ' + p.prTotal + '回', 540, 1180);
        c.font = '400 34px sans-serif';
        c.fillText(dstr(new Date()), 540, 1262);
        cv.toBlob(async b => {
          try {
            const f = new File([b], 'gorilla-card.png', { type: 'image/png' });
            if (navigator.canShare && navigator.canShare({ files: [f] })) { await navigator.share({ files: [f] }); return; }
            throw new Error('no-share');
          } catch (e) {
            if (e && e.name === 'AbortError') return;
            const a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = 'gorilla-card.png';
            document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
          }
        }, 'image/png');
      } catch (e) { alert('カードを作れませんでした'); }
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
/* その日のカード（日付シートの「共有」から。背景はトレーニング背景のゴリラ全面、完遂時はトップと同じゴリラ朱印。保存データは増やさない） */
function shareDayCard(d) {
  try {
    const items = workouts.filter(w => w.dateStr === d);
    if (!items.length) return;
    const p = profileStats();
    let vol = 0, setN = 0;
    items.forEach(w => w.setList.forEach(s => { vol += (s.weight || 0) * (s.reps || 0); setN++; }));
    const names = items.map(w => w.name.trim());
    ensureMenu();
    const type = pplOf(d), mk = menuKey(splitId, type), menu = (menuData[mk] && menuData[mk].on) || []; /* 記録面なので使う分割のメニューで判定する */
    const allDone = menu.length > 0 && menu.every(n => names.indexOf(n) >= 0);
    const bgUri = cssImageUri(el => { el.style.background = 'var(--bgimg-cardio)'; });
    if (!bgUri) { alert('カードを作れませんでした'); return; }
    const sealUri = allDone ? cssImageUri(el => { el.className = 'seal'; }) : '';
    const bg = new Image();
    bg.onload = () => {
      const draw = sealImg => {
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
          c.font = '700 64px sans-serif'; c.fillText('ゴリラフィットネス', 540, 980);
          c.font = '400 44px sans-serif'; c.fillStyle = '#c9a96a';
          c.fillText(fmtD(d) + ' ' + type, 540, 1065);
          let sub = '総負荷 ' + (Math.round(vol / 100) / 10) + 't ／ ' + names.length + '種目 ' + setN + 'セット';
          if (p.curRun > 0) sub += ' ／ ' + p.curRun + '週連続';
          c.fillStyle = '#b9b4a6';
          let ss = 40;
          c.font = '400 ' + ss + 'px sans-serif';
          while (ss > 28 && c.measureText(sub).width > 960) { ss -= 2; c.font = '400 ' + ss + 'px sans-serif'; }
          c.fillText(sub, 540, 1155);
          c.font = '400 34px sans-serif';
          c.fillText(d, 540, 1245);
          if (allDone && sealImg) {
            c.save(); c.translate(890, 215); c.rotate(-0.12);
            c.drawImage(sealImg, -85, -85, 170, 170);
            c.restore();
          }
          cv.toBlob(async b => {
            try {
              const f = new File([b], 'gorilla-card-day.png', { type: 'image/png' });
              if (navigator.canShare && navigator.canShare({ files: [f] })) { await navigator.share({ files: [f] }); return; }
              throw new Error('no-share');
            } catch (e) {
              if (e && e.name === 'AbortError') return;
              const a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = 'gorilla-card-day.png';
              document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
            }
          }, 'image/png');
        } catch (e) { alert('カードを作れませんでした'); }
      };
      if (sealUri) {
        const s = new Image();
        s.onload = () => draw(s);
        s.onerror = () => draw(null);
        s.src = sealUri;
      } else draw(null);
    };
    bg.onerror = () => alert('カードを作れませんでした');
    bg.src = bgUri;
  } catch (e) { alert('カードを作れませんでした'); }
}
window.shareDayCard = shareDayCard;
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
function achSeenGet() { try { const v = localStorage.getItem(ACH_SEEN_KEY); return v === null ? null : (parseInt(v, 10) || 0); } catch (e) { return null; } }
function achSeenSet(n) { try { localStorage.setItem(ACH_SEEN_KEY, String(n)); } catch (e) {} }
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
  let h = '<div class="dt-head"><div class="dt-ttl"><span class="hm-en">プロフィール</span><span class="ach-count">実績 ' + gotN + '/' + total + '</span></div>' +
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
function gorillaHeads(volKg) { return Math.round((volKg || 0) / 160); }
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
    const stat = ds => {
      if (!ds.length) return null;
      let k = 0, p = 0, f = 0, c = 0;
      ds.forEach(d => {
        k += mealDayKcal(d);
        mealEntriesOn(d).forEach(e => e.items.forEach(it => { p += it.p; f += it.f; c += it.c; }));
      });
      const n = ds.length;
      return { n: n, kcal: k / n, p: p / n, f: f / n, c: c / n };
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
    let s2 = 'PFCの平均はP' + mlFmt1(cur.p) + 'g・F' + mlFmt1(cur.f) + 'g・C' + mlFmt1(cur.c) + 'g。';
    const bc = bodyCalc();
    if (bc) {
      const rates = [];
      if (bc.pG > 0) rates.push('P' + Math.round(cur.p / bc.pG * 100) + '%');
      if (bc.fG > 0) rates.push('F' + Math.round(cur.f / bc.fG * 100) + '%');
      if (bc.cG > 0) rates.push('C' + Math.round(cur.c / bc.cG * 100) + '%');
      if (rates.length) s2 += '目標達成率は' + rates.join('・') + '。';
    }
    lines.push(s2);
    const trainDays = new Set(workouts.map(x => x.dateStr));
    const td = curD.filter(d => trainDays.has(d)), rd = curD.filter(d => !trainDays.has(d));
    if (td.length && rd.length) {
      const tk = td.reduce((a, d) => a + mealDayKcal(d), 0) / td.length;
      const rk = rd.reduce((a, d) => a + mealDayKcal(d), 0) / rd.length;
      const df = Math.round(tk - rk);
      lines.push('トレ日（' + td.length + '日）の平均は' + nf(Math.round(tk)) + 'kcal、休養日（' + rd.length + '日）は' + nf(Math.round(rk)) + 'kcalで、差は' + (df >= 0 ? '+' : '') + nf(df) + 'kcal。');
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
        bl.push('部位バランス：' + zeros.join('・') + 'は' + P + 'まだ実施なし。最多は' + mx.t + '（' + mx.d + '日）。');
        bl.push('次に' + zeros[0] + 'を入れると全体のバランスが整います。');
      } else if (mx.d === mn.d) bl.push('部位バランス：' + parts.map(x => x.t).join('・') + 'を均等に回せています。');
      else bl.push('部位バランス：' + mx.t + 'が最多（' + mx.d + '日）、' + mn.t + 'が最少（' + mn.d + '日）。');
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
  return '<div class="dt-head"><div class="dt-ttl"><div class="dt-name">AI分析</div><div class="hm-en">' + (wk ? '週間' : '月間') + ' ' + range + '</div></div>' +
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
  if (e.target.closest('[data-ach="body"]')) { openBodyPage(); return; }
  if (e.target.closest('[data-ach="gcard"]')) { shareGorillaCard(); return; }
  if (e.target.closest('[data-ach="close"]')) { leaveAch(); return; }
  if (e.target === achEl || e.target.classList.contains('dt-body') || e.target.closest('.dt-ttl')) leaveAch();
}
/* ===== トップページ（玄関）と共通ページ（設定／食事／種目の編集） =====
   起動はトップ（カレンダー＋筋トレ・食事・設定の入口）。筋トレ側は今まで通り下タブで動き、
   トップへは下タブの「トップ」で戻る。共通ページは他の全画面ページと同じ履歴レイヤー（戻るで閉じる） */
let setEl = null, mealEl = null, editEl = null, fitEntered = false;
function mealSumHtml(d) {
  const ents = mealEntriesOn(d);
  let tk = 0, tp = 0, tf = 0, tc = 0;
  ents.forEach(e => e.items.forEach(it => { tk += mealItemKcal(it); tp += it.p; tf += it.f; tc += it.c; })); /* PFCは入力された量（食べた分）をそのまま合計 */
  const bc = bodyCalc();
  const bar = (v, t) => '<div class="ml-bar"><i style="width:' + (t > 0 ? Math.min(100, v / t * 100) : 0) + '%"></i></div>';
  return '<div class="ml-sum"><div class="ml-top"><div class="ml-slb">合計</div><div class="ml-kcal"><b>' + mlFmt(tk) + '</b> kcal' +
    (bc ? ' <span>/ 目標 ' + mlFmt(bc.kcal) + ' kcal</span>' : '') + '</div><span class="ml-chev">›</span></div>' + (bc ? bar(tk, bc.kcal) : '') +
    (bc ? '<div class="ml-pfc1">' +
      '<div class="ml-pf1"><span>P</span>' + bar(tp, bc.pG) + '<b>' + mlFmt1(tp) + '/' + bc.pG + 'g</b></div>' +
      '<div class="ml-pf1"><span>F</span>' + bar(tf, bc.fG) + '<b>' + mlFmt1(tf) + '/' + bc.fG + 'g</b></div>' +
      '<div class="ml-pf1"><span>C</span>' + bar(tc, bc.cG) + '<b>' + mlFmt1(tc) + '/' + bc.cG + 'g</b></div></div>'
      : '<div class="ml-note">身体データ（プロフィール内）で体重を入れると、目標と比べて表示します</div>') + '</div>';
}
/* 完遂朱印（トップの「今日の部位」へ移動。部位の右に置き、1行目・2行目にまたがる大きさにする。出す条件は今までと同じ「今日のメニューを全完了したときだけ」） */
const TT_MEDAL_HTML = '<span class="hm-medal tt-medal"><span class="seal" role="img" aria-label="今日のメニュー全完了"></span><span class="hm-medal-lb">完遂</span></span>';
function renderTop() {
  const sub = document.getElementById('topToday');
  if (!sub) return;
  ensureMenu();
  /* 今日の部位は見る分割に追従させる（見る＝使うの間は従来どおり使う分割の今日）。ここは表示だけで、記録は使う分割のまま */
  const viewing = viewSplitId !== splitId;
  const type = viewing ? todayTypeForView(viewSplitId) : todayType(true), names = menuData[menuKey(viewSplitId, type)].on, today = dstr(new Date()); /* 表示している分割のメニューで数える（見る＝使うの間は viewSplitId＝splitId） */
  const doneN = names.filter(n => workouts.some(w => w.dateStr === today && w.name.trim() === n)).length;
  const TT_SUB = viewDef().sub; /* 部位の説明文も表示している分割の定義から引く（見る＝使うの時は splitDef と同じ。OTHER は両分割とも「その他」＝なんでもいいカテゴリ） */
  const pct = names.length ? Math.round(doneN / names.length * 100) : 0;
  const allDone = names.length > 0 && doneN === names.length;
  /* 今日の部位を矢印で切り替える入口。出すのは「見るモードでなく、今日トレーニング記録が無い」時だけ
     （有酸素・HIIT のみの日は出す。記録後の付け替えは従来通りカレンダーの日シートから）。
     セクション自体がボタン（enterFitness）なので、矢印は span にして伝播を止める（button の入れ子にしない）。
     出さない時も空きを残して部位名の位置を跳ねさせない */
  const showArrows = !viewing && !workouts.some(w => w.dateStr === today);
  const arrowHtml = (dir, cls, label, glyph) => showArrows
    ? '<span class="tt-arrow ' + cls + '" role="button" aria-label="' + label + '" onclick="event.stopPropagation();shiftTodayType(' + dir + ')">' + glyph + '</span>'
    : '<span class="tt-arrow ' + cls + ' tt-arrow-off" aria-hidden="true"></span>';
  /* 進捗「○/○ 種目完了」は部位の説明文（例：胸・肩・三頭）の右に出す（見出し行の右端に進捗と完遂朱印が並ぶとゴチャゴチャするため）。
     全部完了したら進捗は消えて、同じ場所に完遂朱印が出る。
     メニューが空の時の入力の案内は、部位名と説明文の長さで横に付いたり折り返したりしないよう、
     どの分割でも必ず部位＋説明の下の行（グリッドの3行目）に置く */
  sub.innerHTML = '<span class="tt-grid"><span class="tt-h">今日の部位</span>' +
    arrowHtml(-1, 'tt-arrow-prev', '前の部位へ', '‹') +
    '<span class="tt-main"><span class="tt-part">' + (viewDef().labels && viewDef().labels[type] || type) + '</span><span class="tt-sub">' + (TT_SUB[type] || '') + '</span>' +
    (names.length && !allDone ? '<span class="tt-prog">' + doneN + '/' + names.length + ' 種目完了</span>' : '') + '</span>' +
    (allDone ? TT_MEDAL_HTML : '') +
    arrowHtml(1, 'tt-arrow-next', '次の部位へ', '›') +
    (names.length ? '' : '<span class="tt-prog tt-prog-empty">種目を入力してください</span>') + '</span>' +
    (names.length ? '<span class="ml-bar tt-bar"><i style="width:' + pct + '%"></i></span>' : '');
  const tk = document.getElementById('topTicker');
  if (tk) {
    const items = [];
    const warns = []; /* サプリ残量の警告（残り14日分以下を先頭に流す。注文が届くまでの時間を見込む） */
    if (typeof stockStore !== 'undefined' && Array.isArray(stockStore)) {
      stockStore.forEach(it => {
        if (!it) return;
        const c = stockCalc(it);
        if (c.remain <= 0) warns.push('<span class="tk-warn">' + escapeHtml(String(it.name || '')) + ' なくなった</span>');
        else if (c.daysLeft <= 14) warns.push('<span class="tk-warn">' + escapeHtml(String(it.name || '')) + ' 残りあと' + c.daysLeft + '日分</span>');
      });
    }
    if (weightData.length) {
      const lw = weightData[weightData.length - 1], pw = weightData[weightData.length - 2];
      let t = '体重 ' + lw.kg + 'kg';
      if (pw) { const df = Math.round((lw.kg - pw.kg) * 10) / 10; t += '（前回 ' + (df > 0 ? '+' : df < 0 ? '−' : '±') + Math.abs(df).toFixed(1) + '）'; }
      items.push(t);
    }
    if (sleepData.length) items.push('睡眠 ' + sleepData[sleepData.length - 1].h + '時間');
    if (fatigueData.length) { const fl = ['なし', '少し', '強い'][fatigueData[fatigueData.length - 1].f]; if (fl) items.push('疲労感 ' + fl); }
    const parts = warns.concat(items);
    if (parts.length) {
      const html = parts.join('　・　') + '　・　';
      const plainLen = parts.map(x => x.replace(/<[^>]*>/g, '')).join('　・　').length + 3;
      const dur = Math.max(10, Math.round(plainLen * 0.44)); /* 流れる速さは今までより約2割速く */
      tk.innerHTML = '<span class="tk-track" style="animation-duration:' + dur + 's"><span>' + html + '</span><span>' + html + '</span></span>';
      tk.style.display = '';
    } else { tk.innerHTML = ''; tk.style.display = 'none'; }
  }
  const pb = document.getElementById('topProfBadge');
  if (pb) { const nn = achNewCount(achievements()); pb.textContent = nn > 0 ? '＋' + nn : ''; pb.style.display = nn > 0 ? '' : 'none'; }
  const tm = document.getElementById('topMeal');
  if (tm) tm.innerHTML = '<div class="mh-h">今日の栄養摂取</div>' + waterHtml() + mealSumHtml(dstr(new Date())); /* 水分量はトップへ移動 */
  const vs = document.getElementById('topViewSplit');
  if (vs) vs.innerHTML = viewSplitHtml(); /* 見る切り替え（表示だけ。記録・保存には効かない） */
}
function enterTop() {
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
}
window.mealTab = function (tab, d0) {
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
   （従来の「PUSH/PULL/LEGS 以外は OTHER へ」振り分けは廃止。PPL を見ている時・PPL のみの記録では従来と一致する） */
function recoveryHtml() {
  const vd = viewDef();
  const rows = vd.days.map(t => {
    let last = null;
    workouts.forEach(w => {
      if (pplOf(w.dateStr) === t && (!last || w.dateStr > last)) last = w.dateStr;
    });
    let pct = 100, remain = 0;
    if (last) {
      const elapsed = Math.max(0, (Date.now() - new Date(last + 'T21:00:00').getTime()) / 3600000); /* 実施日の21:00起点（目安） */
      pct = Math.min(100, Math.floor(elapsed / vd.recH[t] * 100));
      remain = Math.max(0, Math.ceil(vd.recH[t] - elapsed));
    }
    return '<div class="rc-row"><span class="rc-pt">' + t + '</span>' +
      '<span class="rc-bar"><i style="width:' + pct + '%"></i></span>' +
      '<span class="rc-st' + (pct < 70 ? ' rest' : '') + '">' + (pct >= 100 ? '回復済' : 'あと' + remain + '時間') + '（' + pct + '%）</span></div>';
  }).join('');
  return rows;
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
    '<button type="button" class="snap-btn" onclick="mhWPrev()">◀</button>' +
    '<span class="bd-date">' + fmtD(d) + (d === today ? '（今日）' : '') + '</span>' +
    '<button type="button" class="snap-btn" onclick="mhWNext()"' + (d >= today ? ' disabled' : '') + '>▶</button>' +
    '<span class="set-unit mh-unit"><input id="bdWeight" class="bd-input weight-input" type="text" readonly inputmode="none" value="' + (cur !== null ? cur : '') + '"><i>kg</i></span>' +
    '<button type="button" class="goal-btn" onclick="mhWSave()">記録</button>' +
    (cur !== null ? '<button type="button" class="goal-btn danger" onclick="mhWDel()">✕</button>' : '') + '</div>';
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
  return '<button type="button" class="gr-btn" onclick="mhWeekMove(-1)"' + (mhCanPrev() ? '' : ' disabled') + ' aria-label="前の週">◀</button>' +
    '<button type="button" class="gr-btn' + (mhWeekOff === 0 ? ' on' : '') + '" onclick="mhWeekToday()">今日</button>' +
    '<button type="button" class="gr-btn" onclick="mhWeekMove(1)"' + (mhWeekOff === 0 ? ' disabled' : '') + ' aria-label="次の週">▶</button>';
}
window.mhWeekMove = function (dir) { if (dir > 0 && mhWeekOff === 0) return; if (dir < 0 && !mhCanPrev()) return; mhWeekOff += dir; renderMealHome(); };
window.mhWeekToday = function () { if (mhWeekOff === 0) return; mhWeekOff = 0; renderMealHome(); };
function weightGraphHtml() {
  const b = bodyData;
  if (weightData.length < 2) return '<div class="mh-note">2日分たまると推移グラフが出ます。</div>';
  const days = mhDays(), N = days.length, d0 = days[0];
  const xs = weightData.filter(x => x.d >= d0 && x.d <= days[N - 1]); /* 週送りした時は未来側（今週分）も除く */
  if (xs.length < 2) return '<div class="mh-note">この期間は記録が' + xs.length + '日分です。2日分たまると推移グラフが出ます。</div>';
  const vs = xs.map(x => x.kg);
  const av = xs.map(x => { const a = weightAvg(shiftDate(x.d, -6), x.d); return a === null ? x.kg : Math.round(a * 10) / 10; });
  let mn = Math.min(...vs, ...av), mx = Math.max(...vs, ...av);
  if (b.targetKg > 0) { mn = Math.min(mn, b.targetKg); mx = Math.max(mx, b.targetKg); }
  const pos = xs.map(x => Math.round((new Date(x.d) - new Date(d0)) / 864e5) / (N - 1));
  return '<div class="bd-graph"><div class="bd-leg"><span class="lg-g">体重</span><span class="lg-r">週平均</span></div>' +
    line(vs, 340, 170, xs.map(x => x.d), av, null, { min: Math.floor(mn - 1), max: Math.ceil(mx + 1), fmtV: x => x, plotPx: 8, xs: pos }, null, b.targetKg > 0 ? b.targetKg : null) + '</div>';
}
window.mhWPrev = function () { const base = bodyState.date || dstr(new Date()); const nd = shiftDate(base, -1); if (nd <= dstr(new Date())) { bodyState.date = nd; renderHub(); } };
window.mhWNext = function () { const base = bodyState.date || dstr(new Date()); const nd = shiftDate(base, 1); if (nd <= dstr(new Date())) { bodyState.date = nd; renderHub(); } };
window.mhWSave = function () {
  const inp = document.getElementById('bdWeight');
  const v = inp ? parseFloat(inp.value) : NaN;
  if (!isFinite(v) || v < 30 || v > 300) { alert('体重は30〜300kgで入れてください。'); return; }
  const kg = Math.round(v * 10) / 10, d = bodyState.date || dstr(new Date());
  const ok = transact(['weight'], () => {
    const i = weightData.findIndex(x => x.d === d);
    if (i >= 0) weightData[i].kg = kg; else { weightData.push({ d: d, kg: kg }); weightData.sort((a, z) => a.d < z.d ? -1 : 1); }
  });
  if (ok) { renderHub(); alert('体重を保存しました。'); }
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
function renderMealHome() {
  const el = document.getElementById('mealSumTab');
  if (!el) return;
  const st = mhStats(mhDays()), pv = mhStats(mhPrevDays());
  const wStat = st.w === null ? '' : '<div class="mh-stat">平均 ' + fmtKg(st.w) + 'kg' + mhDiff(st.w, pv.w, v => Math.round(v * 10) / 10) + '</div>';
  const kStat = st.k === null ? '' : '<div class="mh-stat">平均 ' + nf(st.k) + 'kcal' + mhDiff(st.k, pv.k, v => Math.round(v)) + '</div>';
  const sStat = st.s === null ? '' : '<div class="mh-stat">睡眠 平均 ' + String(Math.round(st.s * 10) / 10) + '時間</div>';
  el.innerHTML = '<div class="mh-hrow"><div class="mh-h">体重推移</div><div class="mh-spans">' + mhPagerBtns() + '</div></div>' + wStat + weightGraphHtml() +
    '<div class="mh-sec"><div class="mh-hrow"><div class="mh-h">総摂取kcal</div><div class="mh-spans">' + mhPagerBtns() + '</div></div>' + kStat + intakeGraphHtml() + '</div>' +
    '<div class="mh-sec"><div class="mh-h">回復量</div>' + sStat + viewNoteHtml() + recoveryHtml() + '</div>';
}

/* ===== 入力ハブ（トップの下タブ「入力」から開く全画面：体重・睡眠・疲労感の入力＋食事/サプリのプリセット記録と履歴） ===== */
let hubEl = null;
function removeHubPage() { if (!hubEl) return; hubEl.hidden = true; hubEl = null; hubAcc = { meal: false, supp: false }; hubPAcc = { m: -1, s: -1 }; } /* レイヤー掃除・復元ガードからの呼び出し用に残す（hubEl は常時 null で無動作） */
let sleepDate = null;            /* 睡眠フォームの日付（開くたび今日） */
let hubAcc = { meal: false, supp: false }; /* 履歴アコーディオンの開閉（ページを離れたら閉じる） */
let hubPAcc = { m: -1, s: -1 }; /* セットの中身アコーディオン（見るだけ。ページを離れたら閉じる） */
function hubNameOf(pr) {
  if (pr.name) return escapeHtml(pr.name);
  if (!pr.items.length) return '（中身なし）';
  return escapeHtml(pr.items[0].name || '') + (pr.items.length > 1 ? ' 他' + (pr.items.length - 1) + '件' : '');
}
function sleepFormHtml() {
  const d = sleepDate || dstr(new Date());
  const cur = sleepOn(d), today = dstr(new Date());
  return '<div class="mh-wform">' +
    '<button type="button" class="snap-btn" onclick="hubSlPrev()">◀</button>' +
    '<span class="bd-date">' + fmtD(d) + (d === today ? '（今日）' : '') + '</span>' +
    '<button type="button" class="snap-btn" onclick="hubSlNext()"' + (d >= today ? ' disabled' : '') + '>▶</button>' +
    '<span class="set-unit mh-unit"><input id="hubSleepIn" class="bd-input weight-input" type="text" readonly inputmode="none" value="' + (cur !== null ? cur : '') + '"><i>時間</i></span>' +
    '<button type="button" class="goal-btn" onclick="hubSlSave()">記録</button>' +
    (cur !== null ? '<button type="button" class="goal-btn danger" onclick="hubSlDel()">✕</button>' : '') + '</div>';
}
const FAT_LB = ['なし', '少し', '強い'];
function fatigueHtml() {
  const d = sleepDate || dstr(new Date());
  const cur = fatigueOn(d);
  return '<div class="hub-fatlb">疲労感・筋肉痛</div><div class="hub-fat">' +
    FAT_LB.map((lb, v) => '<button type="button" class="' + (cur === v ? 'on' : '') + '" onclick="hubFatSet(' + v + ')">' + lb + '</button>').join('') + '</div>';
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
  if (mealMut(() => { if (!mealStore.days[t]) mealStore.days[t] = []; mealStore.days[t].push({ items: copy }); })) { window.alert('記録した'); renderHub(); }
};
window.hubSuppRegister = function (pi) {
  const pr = suppStore.presets[pi];
  if (!pr || !pr.items.length) { window.alert('サプリが入ってない'); return; }
  const copy = pr.items.map(it => ({ ...it }));
  const t = dstr(new Date());
  if (suppMut(() => { if (!suppStore.days[t]) suppStore.days[t] = []; suppStore.days[t].push({ items: copy }); })) { window.alert('記録した'); renderHub(); }
};
function hubMealHistoryHtml() {
  const t = dstr(new Date());
  const entries = mealEntriesOn(t);
  if (!entries.length) return '<div class="ml-empty">今日はまだ記録がない</div>';
  let K = 0, P = 0, F = 0, C = 0;
  entries.forEach(e => e.items.forEach(it => { K += it.kcal || 0; P += it.p || 0; F += it.f || 0; C += it.c || 0; }));
  const body = entries.map((e, i) => {
    let k = 0, p = 0, f = 0, c = 0;
    e.items.forEach(it => { k += it.kcal || 0; p += it.p || 0; f += it.f || 0; c += it.c || 0; });
    return '<div class="hub-ent"><span class="ml-no">' + (i + 1) + '</span>' +
      '<span class="hist-vol">総kcal: ' + mlFmt(k) + ' kcal</span>' +
      '<span class="hist-vol">総PFC: P' + Math.round(p) + ' F' + Math.round(f) + ' C' + Math.round(c) + '</span></div>';
  }).join('');
  return '<div class="hub-hist"><button type="button" class="hist-row hub-histhd" onclick="hubHistToggle(\'meal\')">' +
    '<span class="hist-date">' + formatDate(t) + '</span>' +
    '<span class="hist-vol">総kcal: ' + mlFmt(K) + ' kcal</span>' +
    '<span class="hist-vol">総PFC: P' + Math.round(P) + ' F' + Math.round(F) + ' C' + Math.round(C) + '</span>' +
    '<span class="ex-toggle-icon hub-chev' + (hubAcc.meal ? ' is-open' : '') + '" id="hubMealHistIc"></span></button>' +
    '<div class="hub-histbd' + (hubAcc.meal ? ' show' : '') + '" id="hubMealHistBd">' + body + '</div></div>';
}
function hubSuppHistoryHtml() {
  const t = dstr(new Date());
  const entries = suppEntriesOn(t);
  if (!entries.length) return '<div class="ml-empty">今日はまだ記録がない</div>';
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
window.hubHistToggle = function (kind) {
  hubAcc[kind] = !hubAcc[kind];
  const bd = document.getElementById(kind === 'meal' ? 'hubMealHistBd' : 'hubSuppHistBd');
  const ic = document.getElementById(kind === 'meal' ? 'hubMealHistIc' : 'hubSuppHistIc');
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
    '<div class="hub-sec"><div class="hub-h">サプリセット一覧</div>' + hubSuppPresetsHtml() + hubSuppHistoryHtml() + '</div>';
}
window.enterMealMode = function (tab, d0) {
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
const mlFmt = n => Math.round(n).toLocaleString('ja-JP');
const mlFmt1 = n => (Math.round(n * 10) / 10).toString();
function mealMut(fn) { const ok = transact(['meals'], fn); if (!ok) window.alert('保存できませんでした'); return ok; }
function mealPresetBody(pi) {
  const pr = mealStore.presets[pi];
  if (!pr) return '';
  const edit = mealAcc.p === pi && mealAcc.pm === 'edit';
  return mealItemRows(pr.items, null) +
    (edit ? '<div class="ml-note">上の入力フォームで追加・削除できるよ</div>' : '');
}
function mealItemRows(items, delFn) {
  if (!items.length) return '';
  return items.map((it, ii) => '<div class="ml-item"><span class="ml-fn">' + escapeHtml(it.name) + '</span><span class="ml-fa">' + escapeHtml(it.label) + '</span>' +
    '<div class="ml-fk">' + mlFmt(mealItemKcal(it)) + ' <small>kcal</small></div>' +
    (delFn ? '<button type="button" class="ml-del" onclick="' + delFn + '(' + ii + ')">✕</button>' : '') + '</div>').join('');
}
function renderMeal() {
  const body = document.getElementById('mealBody');
  if (!body || !mealDate) return;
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
  const fNew = (!fEntry && fEdit < 0 && mealNewPreset) ? mealNewPreset : null;
  const fItems = fEntry ? fEntry.items : fEdit >= 0 ? (mealEditWork ? mealEditWork.items : []) : fNew ? fNew.items : mealDraft.items;
  h += '<div class="hm-ord"><button type="button" class="' + ((fEdit >= 0 || fNew) ? '' : 'cur') + '" onclick="mealTabMode(\'item\')">個別記録</button>' +
    '<button type="button" class="' + ((fEdit >= 0 || fNew) ? 'cur' : '') + '" onclick="mealTabMode(\'preset\')">セット登録</button></div>';
  h += '<div class="ml-card ml-draft">' +
    (fEntry ? '<div class="ml-hd"><span class="ml-no gold">編集中' + (showDate ? '　' + dlabel : '') + '</span><button type="button" class="ex-edit" onclick="mealCancelEntryEdit()">キャンセル</button></div>'
      : showDate ? '<div class="ml-hd"><span class="ml-no gold">' + dlabel + '</span></div>' : '') +
    (fEdit >= 0 ? '<div class="ml-hd"><span class="ml-no gold">編集中</span>' +
    '<button type="button" class="ex-edit" onclick="mealCancelPresetEdit()">キャンセル</button></div>'
      : fNew ? '<div class="ml-hd"><span class="ml-no gold">新規セット</span></div>' : '') +
    '<div class="ml-bd show">' +
    '<div class="ml-frow"><input id="mealName" class="ml-namein" type="text" placeholder="食品名" autocomplete="off">' +
    '<span class="set-unit gin-unit"><input id="mealG" class="ml-gin" type="text" readonly inputmode="none"><i>g</i></span></div>' +
    '<div id="mealCand"></div>' +
    '<div class="ml-cap">食品名を打つと候補が出ます。手入力の時は、食べた量のPFCをそのまま入れてね。kcalはPFCから自動計算（P×4・F×9・C×4）。グラムを空にすると100gで計算します</div>' +
    '<div class="ml-frow3">' +
    '<div class="ml-pf"><span>P</span><span class="set-unit pf-unit"><input id="mealP" type="text" readonly inputmode="none"><i>g</i></span></div>' +
    '<div class="ml-pf"><span>F</span><span class="set-unit pf-unit"><input id="mealF" type="text" readonly inputmode="none"><i>g</i></span></div>' +
    '<div class="ml-pf"><span>C</span><span class="set-unit pf-unit"><input id="mealC" type="text" readonly inputmode="none"><i>g</i></span></div></div>' +
    mealItemRows(fItems, fEntry ? 'mealDelEntryEditItem' : fEdit >= 0 ? 'mealDelEditWorkItem' : fNew ? 'mealDelNewPresetItem' : 'mealDelDraftItem') +
    (fEntry ? '<div class="ml-acts"><button type="button" class="ml-addbtn" onclick="mealAddManual()">食品追加</button>' +
        '<button type="button" class="ml-go" onclick="mealEntryUpdate()">更新</button></div></div></div>'
      : '<div class="ml-acts"><button type="button" class="ml-addbtn" onclick="mealAddManual()">食品追加</button>' +
        '<button type="button" class="ml-go" onclick="mealFormDone()">' + ((fEdit >= 0 || fNew) ? '完了' : '記録') + '</button></div></div></div>');
  if (fEdit >= 0 || fNew) h += (mealStore.presets.length ? '<div class="hub-h ml-pset-h">セット一覧</div>' : '') + mealStore.presets.map((pr, pi) => { /* セット一覧はセット登録の時だけ出す（個別記録では二重になるため） */
    const open = mealAcc.p === pi;
    if (mealNameEdit === pi) return '<div class="ml-card ml-pcard"><div class="ml-hd"><span class="ml-no">' + (pi + 1) + '</span>' +
      '<input id="mealNameEditIn" class="ml-nameedit" type="text" maxlength="4" value="' + escapeHtml(pr.name || '') + '" onblur="mealNameSave(' + pi + ')" onkeydown="if(event.key===\'Enter\'){this.blur();}">' +
      '</div><div class="ml-bd"></div></div>';
    return '<div class="ml-card ml-pcard' + (open ? ' open' : '') + '"><div class="ml-hd">' +
      '<button type="button" class="ml-grow" onclick="mealTogglePreset(' + pi + ',\'view\')"><span class="ml-no">' + (pi + 1) + '</span>' + (pr.name ? '<span class="ml-pname ml-nametap" onclick="event.stopPropagation();mealNameEditStart(' + pi + ')">' + escapeHtml(pr.name) + '</span>' : '<span class="ml-nametap empty" onclick="event.stopPropagation();mealNameEditStart(' + pi + ')">名前をつける</span>') +
      '<span class="ml-mk"><b>' + mlFmt(mealItemsKcal(pr.items)) + '</b> kcal</span></button>' +
      '<button type="button" class="ex-edit" onclick="mealTogglePreset(' + pi + ',\'edit\')">編集</button>' +
      '<button type="button" class="ml-icobtn" onclick="mealDelPreset(' + pi + ')" aria-label="プリセットを削除">✕</button>' +
      '<button type="button" class="ml-chevbtn" onclick="mealTogglePreset(' + pi + ',\'view\')" aria-label="セットの中身を開く"><span class="ex-toggle-icon' + (open ? ' is-open' : '') + '"></span></button></div>' +
      '<div class="ml-bd">' + (open ? mealPresetBody(pi) : '') + '</div></div>';
  }).join('');
  if (!(fEdit >= 0 || fNew)) h += mealHistoryHtml(); /* セット登録の時は履歴を隠す（部品自体は残す） */
  body.innerHTML = h;
  mealCandReset();
  mealStore.presets.forEach((pr, pi) => { window['mealDelPresetItem_' + pi] = ii => { mealMut(() => { mealStore.presets[pi].items.splice(ii, 1); }); renderMeal(); }; });
}
let mealEditWork = null;      /* preset edit working copy */
let mealNameEdit = -1;        /* list name-editing preset index */
function mealResetMode() { mealNewPreset = null; mealEditPreset = -1; mealEditWork = null; mealNameEdit = -1; mealAcc = { e: -1, p: -1, pm: '' }; }
window.mealCancelPresetEdit = function () { mealEditPreset = -1; mealEditWork = null; mealNewPreset = { name: '', items: [] }; renderMeal(); }; /* キャンセルでもセット登録に残る（空の新規セットへ） */
window.mealDelEditWorkItem = function (ii) { if (mealEditWork) { mealEditWork.items.splice(ii, 1); renderMeal(); } };
function mealNameCommit(pi) { const i = document.getElementById('mealNameEditIn'); const v = i ? i.value.trim().slice(0, 4) : (mealStore.presets[pi] ? mealStore.presets[pi].name : ''); let ok = true; if (mealStore.presets[pi] && mealStore.presets[pi].name !== v) ok = mealMut(() => { mealStore.presets[pi].name = v; }); mealNameEdit = -1; return ok; }
window.mealNameEditStart = function (pi) { if (mealNameEdit === pi) return; if (mealNameEdit >= 0 && !mealNameCommit(mealNameEdit)) { renderMeal(); return; } mealNameEdit = pi; renderMeal(); setTimeout(() => { const i = document.getElementById('mealNameEditIn'); if (i) { i.focus(); try { i.select(); } catch (e) {} } }, 30); };
window.mealNameSave = function (pi) { if (mealNameEdit !== pi) return; mealNameCommit(pi); renderMeal(); };
let mealHistDays = 5; /* 履歴の表示日数（この画面を開いている間だけ保持） */
function mealHistoryHtml() {
  const dates = Object.keys(mealStore.days).filter(d => (mealStore.days[d] || []).length).sort().reverse();
  let h = '';
  if (!dates.length) return h + '<div class="ml-empty">まだ記録がない</div>';
  h += '<div class="hist-pager"><button type="button" class="hist-pbtn"' + (mealHistDays <= 5 ? ' disabled' : '') + ' onclick="mealHistStep(-5)">− 5日</button>' +
    '<button type="button" class="hist-pbtn"' + (mealHistDays >= dates.length ? ' disabled' : '') + ' onclick="mealHistStep(5)">＋ 5日</button></div>';
  h += '<div class="ml-note">記録の修正・削除は、トップのカレンダーで日付をタップ</div>';
  h += dates.slice(0, mealHistDays).map(d => {
    let K = 0, P = 0, F = 0, C = 0;
    mealStore.days[d].forEach(e => e.items.forEach(it => { K += it.kcal || 0; P += it.p || 0; F += it.f || 0; C += it.c || 0; }));
    return '<div class="hist-row">' +
      '<span class="hist-date">' + formatDate(d) + '</span>' +
      '<span class="hist-vol">総kcal: ' + mlFmt(K) + ' kcal</span>' +
      '<span class="hist-vol">総PFC: P' + Math.round(P) + ' F' + Math.round(F) + ' C' + Math.round(C) + '</span></div>';
  }).join('');
  return h;
}
window.mealHistStep = function (n) { mealHistDays = Math.max(5, mealHistDays + n); renderMeal(); };
window.mealTabMode = function (mode) {
  if (mode === 'preset') {
    if (mealEditEntry || mealEditPreset >= 0 || mealNewPreset) return;
    mealNewPreset = { name: '', items: [] };
    mealNameEdit = -1;
    mealAcc = { e: -1, p: -1, pm: '' };
    renderMeal();
  } else {
    mealResetMode(); /* 完了を押さずに離れたら作成中のセットは破棄（登録しない） */
    renderMeal();
  }
};
/* 枠編集（入口は日シートだけ）：作業コピーに対して追加・除外し、更新で丸ごと差し替える */
window.mealDelEntryEditItem = function (ii) { if (mealEditEntry) { mealEditEntry.items.splice(ii, 1); renderMeal(); } };
window.mealCancelEntryEdit = function () {
  const back = mealSheetEdit; /* 日シートから入った編集は、キャンセルでもトップ（カレンダー）へ戻る */
  mealEditEntry = null; mealSheetEdit = false;
  if (back) { enterTop(); return; }
  renderMeal();
};
window.mealEntryUpdate = function () {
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
  mealDate = nd; mealAcc = { e: -1, p: -1, pm: '' }; mealEditPreset = -1; mealEditEntry = null;
  renderMeal();
};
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
    else { mealEditPreset = pi; mealEditWork = { items: JSON.parse(JSON.stringify(mealStore.presets[pi].items)) }; mealEditEntry = null; mealNewPreset = null; mealNameEdit = -1; mealAcc = { e: -1, p: -1, pm: '' }; }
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
};
window.mealRegister = function (pi) {
  const pr = mealStore.presets[pi];
  if (!pr || !pr.items.length) { window.alert('食品が入ってない'); return; }
  const copy = pr.items.map(it => ({ ...it }));
  if (mealMut(() => {
    if (!mealStore.days[mealDate]) mealStore.days[mealDate] = [];
    mealStore.days[mealDate].push({ items: copy });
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
window.mealDelDraftItem = function (ii) { if (mealDraft) { mealDraft.items.splice(ii, 1); renderMeal(); } };
function mealReadFormItem() {
  const nameEl = document.getElementById('mealName');
  const name = nameEl ? nameEl.value.trim() : '';
  if (!name) return null;
  const gv = parseFloat((document.getElementById('mealG') || {}).value);
  const g = isFinite(gv) && gv > 0 ? Math.min(2000, gv) : 100;
  const num = id => { const v = parseFloat((document.getElementById(id) || {}).value); return isFinite(v) && v > 0 ? v : 0; };
  const pv = num('mealP'), fv = num('mealF'), cv = num('mealC');
  return { name: name.slice(0, 60), kcal: Math.round((pv * 4 + fv * 9 + cv * 4) * 10) / 10, p: pv, f: fv, c: cv, g: g, label: g + 'g' };
}
function mealPushFormItem(item) {
  if (mealEditEntry) { mealEditEntry.items.push(item); return true; }
  if (mealNewPreset) { mealNewPreset.items.push(item); return true; }
  if (mealEditPreset >= 0 && mealEditWork) { mealEditWork.items.push(item); return true; }
  mealDraft.items.push(item);
  return true;
}
window.mealAddManual = function () {
  const item = mealReadFormItem();
  if (!item) { window.alert('食品名を入れて'); return; }
  if (!mealPushFormItem(item)) return;
  renderMeal();
};
window.mealFormDone = function () {
  const nameEmpty = !(((document.getElementById('mealName') || {}).value || '').trim());
  const hasNums = ['mealG', 'mealP', 'mealF', 'mealC'].some(id => ((document.getElementById(id) || {}).value || '') !== '');
  if (nameEmpty && hasNums) { window.alert('食品名を入れて'); return; }
  const item = mealReadFormItem();
  if (item && !mealPushFormItem(item)) return;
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
};
window.mealDelNewPresetItem = function (ii) { if (mealNewPreset) { mealNewPreset.items.splice(ii, 1); renderMeal(); } };
window.mealCommitDraft = function () {
  if (!mealDraft || !mealDraft.items.length) { window.alert('食品が入ってない'); return; }
  const items = mealDraft.items;
  if (mealMut(() => {
    if (!mealStore.days[mealDate]) mealStore.days[mealDate] = [];
    mealStore.days[mealDate].push({ items: items });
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
function suppItemRows(items, delFn) {
  if (!items.length) return '';
  return items.map((it, ii) => '<div class="ml-item"><span class="ml-fn">' + escapeHtml(it.name) + '</span>' +
    (it.g > 0 ? '<span class="ml-fa">' + it.g + 'g</span>' : '') +
    (delFn ? '<button type="button" class="ml-del ml-push" onclick="' + delFn + '(' + ii + ')">✕</button>' : '') + '</div>').join('');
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
  h += '<div class="hm-ord"><button type="button" class="' + ((fEdit >= 0 || fNew) ? '' : 'cur') + '" onclick="suppTabMode(\'item\')">個別記録</button>' +
    '<button type="button" class="' + ((fEdit >= 0 || fNew) ? 'cur' : '') + '" onclick="suppTabMode(\'preset\')">セット登録</button></div>';
  h += '<div class="ml-card ml-draft">' +
    (fEntry ? '<div class="ml-hd"><span class="ml-no gold">編集中' + (showDate ? '　' + dlabel : '') + '</span><button type="button" class="ex-edit" onclick="suppCancelEntryEdit()">キャンセル</button></div>'
      : showDate ? '<div class="ml-hd"><span class="ml-no gold">' + dlabel + '</span></div>' : '') +
    (fEdit >= 0 ? '<div class="ml-hd"><span class="ml-no gold">編集中</span>' +
    '<button type="button" class="ex-edit" onclick="suppCancelPresetEdit()">キャンセル</button></div>'
      : fNew ? '<div class="ml-hd"><span class="ml-no gold">新規セット</span></div>' : '') +
    '<div class="ml-bd show">' +
    '<div class="ml-frow"><input id="suppName" class="ml-namein" type="text" placeholder="サプリ名" autocomplete="off">' +
    '<span class="set-unit gin-unit"><input id="suppG" class="ml-gin" type="text" readonly inputmode="none"><i>g</i></span></div>' +
    '<div class="ml-cap">グラムはメモ用です。空でも記録できます</div>' +
    suppItemRows(fItems, fEntry ? 'suppDelEntryEditItem' : fEdit >= 0 ? 'suppDelEditWorkItem' : fNew ? 'suppDelNewPresetItem' : 'suppDelDraftItem') +
    (fEntry ? '<div class="ml-acts"><button type="button" class="ml-addbtn" onclick="suppAddManual()">サプリ追加</button>' +
        '<button type="button" class="ml-go" onclick="suppEntryUpdate()">更新</button></div></div></div>'
      : '<div class="ml-acts"><button type="button" class="ml-addbtn" onclick="suppAddManual()">サプリ追加</button>' +
        '<button type="button" class="ml-go" onclick="suppFormDone()">' + ((fEdit >= 0 || fNew) ? '完了' : '記録') + '</button></div></div></div>');
  if (fEdit >= 0 || fNew) h += (suppStore.presets.length ? '<div class="hub-h ml-pset-h">セット一覧</div>' : '') + suppStore.presets.map((pr, pi) => { /* セット一覧はセット登録の時だけ出す */
    const open = suppAcc.p === pi;
    if (suppNameEdit === pi) return '<div class="ml-card ml-pcard"><div class="ml-hd"><span class="ml-no">' + (pi + 1) + '</span>' +
      '<input id="suppNameEditIn" class="ml-nameedit" type="text" maxlength="4" value="' + escapeHtml(pr.name || '') + '" onblur="suppNameSave(' + pi + ')" onkeydown="if(event.key===\'Enter\'){this.blur();}">' +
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
  if (!dates.length) return h + '<div class="ml-empty">まだ記録がない</div>';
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
    '<div class="ml-frow"><input id="stockName" class="ml-namein" type="text" placeholder="名前（10文字まで）" maxlength="10" autocomplete="off" value="' + (ed ? escapeHtml(ed.name) : '') + '"></div>' +
    '<div class="ml-frow"><span class="set-unit stock-unit"><input id="stockTotal" class="ml-namein" type="text" readonly inputmode="none" placeholder="総量" value="' + (ed ? ed.total : '') + '"><i>g/粒</i></span>' +
    '<span class="set-unit stock-unit"><input id="stockDaily" class="ml-namein" type="text" readonly inputmode="none" placeholder="使用" value="' + (ed ? ed.daily : '') + '"><i>g/粒</i></span></div>' +
    '<div class="ml-cap">登録した日から1日分ずつ自動で減る目安表示です（飲んだ記録とは連動しません）</div>' +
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
function suppReadFormItem() {
  const nameEl = document.getElementById('suppName');
  const name = nameEl ? nameEl.value.trim() : '';
  if (!name) return null;
  const gv = parseFloat((document.getElementById('suppG') || {}).value);
  const g = isFinite(gv) && gv > 0 ? Math.min(2000, gv) : 0; /* グラムはメモ専用：空・不正は 0（メモなし） */
  return { name: name.slice(0, 60), g: g };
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
  renderSupp();
};
window.suppFormDone = function () {
  const nameEmpty = !(((document.getElementById('suppName') || {}).value || '').trim());
  const hasNums = ((document.getElementById('suppG') || {}).value || '') !== '';
  if (nameEmpty && hasNums) { window.alert('サプリ名を入れて'); return; }
  const item = suppReadFormItem();
  if (item && !suppPushFormItem(item)) return;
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
  openLayer('edit', () => !editEl && !detailEl && !sheetEl && !editorOpen(), () => {
    editEl = document.getElementById('editPage');
    editEl.hidden = false;
    return () => safe(renderMenuSummary);
  });
};
function removeEditPage() { if (!editEl) return; editEl.hidden = true; editEl = null; }
window.leaveEditPage = function () { if (!editEl) return; removeEditPage(); leaveLayer(); };

/* ===== 画面更新の入口（描画はここだけ。データを変える側は requestRender を1操作につき1回呼ぶ）
   scope … 文字列 'w' | 'c' | 'menu' | 'all'、または { w, c, menu, view }
     w … トレ記録・部位が変わった ／ c … 有酸素が変わった ／ menu … メニュー（テンプレート）が変わった
     view … データは変えず、その画面の表示だけ更新する（'home' | 'settings' | 'calendar'）
   どの変更でどの画面を描くか（見えていないホーム／月間・設定は描かず、タブを開いたとき view 付きで描く）
     履歴リスト＋「グラフ推移」ボタン … w ／ 有酸素リスト … c ／ 分析（今週・今月・週間推移・月間推移） … w, c, view=settings
     カレンダー＋トップ … w, c, view=calendar（トップ表示中のみ） ／ メニュー表示 … menu, view=settings
     ホーム … w, menu, view=home ／ 開いている日付シート … w, c
   描く順は固定（リスト → 分析 → カレンダー → メニュー → ホーム → シート）。1つ失敗しても後続は描く ===== */
const isShown = id => { const e = document.getElementById(id); return !!e && !e.classList.contains('hidden'); };
const safe = fn => { try { fn(); } catch (e) { console.log(e); } };
const SCOPES = { w: { w: true }, c: { c: true }, menu: { menu: true }, all: { w: true, c: true, menu: true } };
function paint(s) {
  const data = !!(s.w || s.c);
  if (s.w) safe(() => { drawWorkoutList(); decorateHistory(); }); /* 描いたあとに「グラフ推移」ボタンとグラフ枠を足す */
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
/* シェブロンの向きを、開閉の実際の状態（.hidden の有無）に必ず合わせる（日付行・種目行とも ∨＝閉 / ∧＝開） */
function syncChev(root) {
  if (!root) return;
  const all = sel => [...(root.matches(sel) ? [root] : []), ...root.querySelectorAll(sel)]; /* root 自身も対象に含める */
  all('[data-day]').forEach(r => {
    const c = r.querySelector('.day-content'), ic = r.querySelector('.day-toggle-icon');
    if (c && ic) ic.classList.toggle('is-open', !c.classList.contains('hidden'));
  });
  all('[data-id]').forEach(r => {
    const c = r.querySelector('.ex-content'), ic = r.querySelector('.ex-toggle-icon');
    if (c && ic) ic.classList.toggle('is-open', !c.classList.contains('hidden'));
  });
}
/* 日付行：種目一覧を開いたらグラフは閉じる（排他） */
window.toggleDayAccordion = h => {
  const row = h.closest('[data-day]');
  keepPos(h, () => {
    toggle(h, '.day-toggle-icon');
    if (row && h.nextElementSibling && !h.nextElementSibling.classList.contains('hidden')) {
      hideGraph(row);
      const list = row.parentElement;
      if (list) list.querySelectorAll('[data-day]').forEach(r => {
        if (r === row) return;
        const c = r.querySelector('.day-content');
        if (c && !c.classList.contains('hidden')) {
          c.classList.add('hidden');
          r.querySelectorAll('.ex-content').forEach(x => x.classList.add('hidden'));
        }
        hideGraph(r);
        syncChev(r);
      });
    }
    if (row) syncChev(row);
  });
};
window.toggleExerciseAccordion = h => {
  const sb = h.closest('#daySheet .sheet-box');
  if (sb) {
    if (!sb.style.height) sb.style.height = sb.offsetHeight + 'px';
    toggle(h, '.ex-toggle-icon');
    syncChev(h.closest('[data-id]'));
    return;
  }
  keepPos(h, () => {
    toggle(h, '.ex-toggle-icon');
    const row = h.closest('[data-id]');
    const list = h.closest('#workoutList');
    if (list && row) {
      const c = row.querySelector('.ex-content');
      if (c && !c.classList.contains('hidden')) list.querySelectorAll('[data-id]').forEach(r => {
        if (r === row) return;
        const x = r.querySelector('.ex-content');
        if (x && !x.classList.contains('hidden')) { x.classList.add('hidden'); syncChev(r); }
      });
    }
    syncChev(row);
  });
};

/* ===== 履歴の「グラフ推移」（対象日の部位と同じ部位の記録日だけを集め、その日以前の直近5回分の総負荷 Σ weight × reps）
   ・部位（PUSH/PULL/LEGS/OTHER）をカレンダーの日付シートで変えると、開いているグラフもその新しい部位の直近5回分に追従する
   ・日付ヘッダーの総負荷量・部位（文字表示）の横にボタン。大きさはホームの展開グラフと同じ（320×138・日付あり）
   ・グラフを開く → その日の種目一覧（.day-content）を閉じる。種目一覧を開く → グラフを閉じる ===== */
const graphOpen = new Set();
function graphHtml(d) {
  const t = pplOf(d), per = {};
  workouts.forEach(w => {
    if (w.dateStr <= d && pplOf(w.dateStr) === t) per[w.dateStr] = (per[w.dateStr] || 0) + w.setList.reduce((a, x) => a + x.weight * x.reps, 0);
  });
  const ds = Object.keys(per).sort().slice(-5);
  if (ds.length < 2) return '<div class="hm-sub">' + t + ' が2回以上の記録でグラフが出ます。</div>';
  return '<div class="hm-leg"><span class="lg-g">' + t + ' 総負荷</span></div>' + line(ds.map(x => Math.round(per[x])), 320, 138, ds);
}
function hideGraph(row) {
  const g = row.querySelector('.day-graph'), b = row.querySelector('.gr-btn');
  graphOpen.delete(row.dataset.day);
  if (g) { g.classList.add('hidden'); g.innerHTML = ''; }
  if (b) { b.classList.remove('on'); b.setAttribute('aria-pressed', 'false'); }
  syncChev(row);
}
function showGraph(row) {
  const list = document.getElementById('workoutList');
  if (list) list.querySelectorAll('[data-day]').forEach(r => {
    if (r === row) return;
    if (graphOpen.has(r.dataset.day)) hideGraph(r);
    const c = r.querySelector('.day-content');
    if (c && !c.classList.contains('hidden')) { c.classList.add('hidden'); r.querySelectorAll('.ex-content').forEach(x => x.classList.add('hidden')); syncChev(r); }
  }); /* 履歴で開けるのは全体で1つだけ */
  const g = row.querySelector('.day-graph'), b = row.querySelector('.gr-btn'), c = row.querySelector('.day-content');
  if (!g) return;
  graphOpen.add(row.dataset.day);
  g.innerHTML = graphHtml(row.dataset.day);
  g.classList.remove('hidden');
  if (b) { b.classList.add('on'); b.setAttribute('aria-pressed', 'true'); }
  if (c) c.classList.add('hidden'); /* 種目一覧（セット内訳）は隠す */
  syncChev(row); /* 種目一覧を閉じたので日付行のシェブロンも ∨ に戻す */
}
window.toggleDayGraph = function (d) {
  const list = document.getElementById('workoutList');
  const row = list && list.querySelector('[data-day="' + d + '"]');
  if (!row) return;
  const g = row.querySelector('.day-graph');
  if (g && g.classList.contains('hidden')) showGraph(row); else hideGraph(row);
};
function decorateHistory() {
  const list = document.getElementById('workoutList');
  if (!list) return;
  const days = new Set();
  list.querySelectorAll('[data-day]').forEach(row => {
    const d = row.dataset.day;
    days.add(d);
    const sel = row.querySelector('.day-ppl');
    if (sel && !row.querySelector('.gr-btn')) {
      sel.insertAdjacentHTML('afterend', '<button type="button" class="gr-btn" aria-pressed="false" onclick="event.stopPropagation(); toggleDayGraph(\'' + d + '\')">グラフ推移</button>');
    }
    if (!row.querySelector('.day-graph')) {
      const c = row.querySelector('.day-content');
      if (c) c.insertAdjacentHTML('afterend', '<div class="day-graph hm-big2 hidden"></div>');
    }
    if (graphOpen.has(d)) showGraph(row);
  });
  [...graphOpen].forEach(d => { if (!days.has(d)) graphOpen.delete(d); }); /* 一覧に出ていない日は忘れる */
  syncChev(list); /* 再描画・グラフ復元のあとも、開閉とシェブロンの向きを揃える */
}
/* 別ページへ移動したら、履歴の種目一覧・セット内訳・グラフをすべて閉じる */
function closeHistory() {
  const list = document.getElementById('workoutList');
  if (!list) return;
  list.querySelectorAll('.day-content, .ex-content').forEach(e => e.classList.add('hidden'));
  list.querySelectorAll('.day-toggle-icon, .ex-toggle-icon').forEach(e => e.classList.remove('is-open'));
  list.querySelectorAll('[data-day]').forEach(hideGraph);
  graphOpen.clear();
  syncChev(list);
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
const PAD_SEL = '.weight-input, .reps-input, #cardioMinutes, #hiitWork, #hiitRest, #hiitRounds, #mealG, #mealP, #mealF, #mealC, #suppG, #stockTotal, #stockDaily';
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
const padKind = el => (el.id === 'stockTotal' || el.id === 'stockDaily') ? 'amt' : (el.id === 'mealG' || el.id === 'suppG') ? 'g' : (el.id === 'mealP' || el.id === 'mealF' || el.id === 'mealC') ? 'pfc' : el.id === 'cardioMinutes' ? 'min' : el.id === 'bdKcal' ? 'kcal' : (el.id === 'hiitWork' || el.id === 'hiitRest') ? 'sec' : el.id === 'hiitRounds' ? 'round' : el.classList.contains('weight-input') ? 'kg' : 'rep';
function padLimitOk(kind, str) {
  const n = parseFloat(str);
  if (!isFinite(n)) return false;
  return kind === 'kg' ? n <= LIMITS.weight : kind === 'rep' ? n <= LIMITS.reps : kind === 'kcal' ? n <= 6000 : kind === 'sec' ? n <= 3600 : kind === 'round' ? n <= 99 : kind === 'g' ? n <= 2000 : kind === 'pfc' ? n <= 999 : kind === 'amt' ? n <= 999999 : n <= CARDIO_MAX;
}
function syncPad() {
  const dot = padEl.querySelector('[data-k="dot"]');
  dot.disabled = !padInput || (padKind(padInput) !== 'kg' && padKind(padInput) !== 'pfc');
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
  padEl.classList.toggle('np-over', !!(el.closest && el.closest('#exDetail, #achPage, #menuEditor, #bodyPage, #mealPage, #mealSuppTab, #mealHomeTab, #hubPage'))); /* 全画面ページの中の入力欄では、テンキーをページより手前に出す */
  padMetrics();
  el.classList.add('np-active');
  padEl.classList.add('show');
  padEl.setAttribute('aria-hidden', 'false');
  document.body.classList.add('np-open');
  syncPad();
  setTimeout(() => {
    if (padInput === el && el.scrollIntoView) el.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }, 30);
}
function closePad() {
  if (padInput) padInput.classList.remove('np-active');
  padInput = null;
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
    if (kind !== 'kg' && kind !== 'pfc') return;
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

/* ===== 折れ線グラフ（メイン線＝総合はテーマ色に連動・赤の実線＝推定1RMは固定） ===== */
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
      '<circle cx="' + f(L2[0]) + '" cy="' + f(L2[1]) + '" r="3.2" fill="#e58984"/>';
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
    s += '<line x1="' + ppx + '" y1="' + (h - pb + 6) + '" x2="' + (w - ppx) + '" y2="' + (h - pb + 6) + '" stroke="#2a2a2c"/>';
    const step = Math.max(1, Math.ceil(n / Math.max(1, Math.floor((w - 2 * ppx) / 26)))); /* 点が多いときは数字・日付を間引く（最新は必ず出す） */
    P.forEach((q, i) => {
      const last = i === n - 1;
      if ((n - 1 - i) % step !== 0) return;
      const lx = Math.min(Math.max(q[0], 15), w - 15); /* 端のラベルが切れないよう内側に寄せる */
      s += '<text x="' + f(lx) + '" y="' + f(q[1] - 10) + '" text-anchor="middle" font-size="11" fill="' +
        (last ? '#ece8dd' : '#ddd6c4') + '" font-family="Barlow Condensed,sans-serif">' + fv(v[i]) + '</text>' +
        '<text x="' + f(lx) + '" y="' + (h - 5) + '" text-anchor="middle" font-size="11" fill="' + (tap && tap.sel === i ? AH : '#ddd6c4') + '" font-family="Barlow Condensed,sans-serif">' + fmtL(dates[i]) + '</text>';
      if (tap && tap.a) {
        const sp = (w - 2 * ppx) / (n - 1), hw = Math.min(48, sp);
        s += '<rect class="pt-hit" data-' + tap.a + '="pt" data-gi="' + i + '" x="' + f(q[0] - hw / 2) + '" y="' + (h - pb + 2) + '" width="' + f(hw) + '" height="' + (pb - 2) + '" fill="#fff" opacity="0"/>';
      }
      if (P2) {
        const y2 = Math.min(h - pb - 2, P2[i][1] + 15);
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
  return '<div class="hm-sub" style="padding:10px 16px 0">' + viewDef().name + ' を表示しています。記録は ' + splitDef().name + ' で行います。</div>';
}
/* 回し方の並びに出す部位ごとの表示名（定義の daysLine と同じ表記。組み立てた並びが daysLine と一致することを診断で検証する） */
const DAY_LINE_LABEL = { PUSH: 'PUSH', PULL: 'PULL', LEGS: 'LEGS', OTHER: 'Other', UPPER: 'Upper', LOWER: 'Lower', FULL: 'Full Body', CHEST: 'Chest', BACK: 'Back', LEG: 'Legs', SHOULDER: 'Shoulder & Arms' };
function daysLineOf(def) { return def.days.map(t => DAY_LINE_LABEL[t] || t).join(' → '); }
/* トップの「現在の分割」セクション：「今日の部位」と同じ体裁（見出し行＋大きい分割名＋薄灰色の回し方）。
   見出し行の右端の「分割選択」から、見る分割だけを切り替える（使う分割・保存には効かない） */
function viewSplitHtml() {
  const vd = viewDef();
  /* 目印：回し方の並びの中で今日の部位だけ金色＋太字。見るモードではその分割での「今日」に付ける。普段から常に出す */
  const curType = viewSplitId !== splitId ? todayTypeForView(viewSplitId) : todayType(true);
  const line = vd.days.map(t => '<span class="vs-day' + (t === curType ? ' cur' : '') + '">' + (DAY_LINE_LABEL[t] || t) + '</span>').join(' → ');
  let h = '<div class="vs-head"><div class="mh-h">現在の分割</div>' +
    '<button type="button" class="gr-btn" onclick="pickViewSplit()">分割選択</button></div>' +
    '<div class="vs-main"><span class="vs-name">' + vd.name + '</span><span class="vs-line">' + line + '</span></div>';
  if (viewSplitId !== splitId) {
    /* 今日の部位そのものが見る分割の今日で出る（renderTop）ので、ここは「表示中である旨＋記録先」だけに絞る（今日の二重表示にしない） */
    h += '<div class="vs-note">' + vd.name + ' を表示しています。記録は ' + splitDef().name + ' で行います。</div>';
  }
  return h;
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
    o.remove();
    if (v && v !== cur) setViewSplit(v); /* 変えたときだけ見る分割を切り替える（保存は一切しない） */
  });
  document.body.appendChild(o);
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
    o.remove();
    if (v && v !== cur) confirmUseSplit(v); /* 別の分割のときだけ確認へ。同じ分割・キャンセルは閉じるだけ */
  });
  document.body.appendChild(o);
};
/* 変更の確認ダイアログ（askConfirm の色ルール：変更する＝金グラデーション＋濃い文字、キャンセル＝黒＋金枠＋金文字） */
async function confirmUseSplit(id) {
  const from = splitDef(), to = SPLITS[id];
  const first = to.daysLine.split(' → ')[0]; /* 初日の表示名（UL なら Upper、PPL なら PUSH） */
  const msg = '分割法を変更しますか？<br><span style="display:inline-block;margin-top:10px;font-size:12px;line-height:1.8;letter-spacing:.05em;color:var(--muted)">' +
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
  persistParts(['menu']); /* 失敗しても動作は続ける（保存領域は元のまま） */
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
  ['インクライン', { upperChest: 1, chest: 0.6, triceps: 0.5, deltFront: 0.6 }],
  ['ワイドラット', { lats: 1, upperBack: 0.4, deltRear: 0.3, biceps: 0.3 }],
  ['パラレルラット', { lats: 1, biceps: 0.6, upperBack: 0.4, deltRear: 0.3 }],
  ['ラット', { lats: 1, biceps: 0.5, deltRear: 0.3 }],
  ['ハンギングツイスト', { abs: 1, forearm: 0.4 }],
  ['ハンギング', { abs: 0.9, forearm: 0.4 }],
  ['ルーマニアン', { hams: 1, glutes: 0.9, erector: 0.7, forearm: 0.4 }],
  ['ブルガリアン', { glutes: 1, quads: 0.9, hams: 0.4 }],
  ['ゾットマン', { biceps: 1, forearm: 0.9 }],
  ['ベントオーバー', { upperBack: 1, lats: 0.8, biceps: 0.5, deltRear: 0.5, erector: 0.4 }],
  ['ワンハンド', { lats: 1, upperBack: 0.6, biceps: 0.4, deltRear: 0.4 }],
  ['シーテッド', { upperBack: 0.9, lats: 0.7, biceps: 0.5, deltRear: 0.5 }],
  ['レッグカール', { hams: 1 }],
  ['レッグエクステンション', { quads: 1 }],
  ['レッグプレス', { quads: 1, glutes: 0.6, hams: 0.3 }],
  ['レッグレイズ', { abs: 1 }],
  ['ヒップスラスト', { glutes: 1, hams: 0.5 }],
  ['デッドリフト', { glutes: 1, erector: 1, hams: 0.9, upperBack: 0.6, forearm: 0.5, lats: 0.4 }],
  ['スクワット', { quads: 1, glutes: 0.8, hams: 0.4, erector: 0.4 }],
  ['ランジ', { glutes: 1, quads: 0.8, hams: 0.4 }],
  ['カーフ', { calves: 1 }],
  ['ナロー', { triceps: 1, chest: 0.6, deltFront: 0.4 }],
  ['ダンベルベンチ', { chest: 1, upperChest: 0.3, triceps: 0.4, deltFront: 0.3 }],
  ['ベンチ', { chest: 1, upperChest: 0.3, triceps: 0.5, deltFront: 0.4 }],
  ['ランドマイン', { deltFront: 1, upperChest: 0.8, triceps: 0.5, chest: 0.4 }],
  ['ディップス', { chest: 1, triceps: 0.7, deltFront: 0.3 }],
  ['フライ', { chest: 1, upperChest: 0.3, deltFront: 0.2 }],
  ['ショルダー', { deltFront: 1, deltSide: 0.7, triceps: 0.5 }],
  ['サイドレイズ', { deltSide: 1, deltFront: 0.2 }],
  ['リアレイズ', { deltRear: 1, upperBack: 0.3 }],
  ['リア', { deltRear: 1, upperBack: 0.3 }],
  ['フェイスプル', { deltRear: 1, upperBack: 0.6, deltSide: 0.4 }],
  ['シュラッグ', { upperBack: 1, forearm: 0.4 }],
  ['プレスダウン', { triceps: 1 }],
  ['スカルクラッシャー', { triceps: 1 }],
  ['ハンマーカール', { forearm: 1, biceps: 0.8 }],
  ['カール', { biceps: 1, forearm: 0.3 }],
  ['懸垂', { lats: 1, biceps: 0.6, upperBack: 0.4, deltRear: 0.4 }],
  ['チンニング', { lats: 1, biceps: 0.6, upperBack: 0.4, deltRear: 0.4 }],
  ['プルアップ', { lats: 1, biceps: 0.6, upperBack: 0.4, deltRear: 0.4 }],
  ['ロー', { upperBack: 0.9, lats: 0.8, biceps: 0.5, deltRear: 0.4 }],
  ['レイズ', { deltSide: 0.8, deltFront: 0.4 }],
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
window.tplSelect = function (t, i) {
  ensureMenu();
  if (!viewDef().days.includes(t) || !(i >= 0 && i < SLOT_N)) return; /* 一覧は見ている分割の行だけ出すので、選べるのもその範囲 */
  const k = menuKey(viewSplitId, t); /* 一覧は見ている分割の行なので、枠も見ている分割のものを切り替える */
  if (tplData[k].idx === i) return;
  transact(['menu'], () => { tplData[k].idx = i; });
  requestRender('menu');
};
function lastRec(name, today) {
  return workouts.filter(w => w.name.trim() === name && w.dateStr < today).sort((a, b) => (a.dateStr < b.dateStr ? -1 : 1)).pop() || null;
}

/* ===== ホーム：表示の状態（ホームの「入力」からのフォーム操作は homeFill のみ。フォームの状態は index.html） ===== */
let homeOpen = null, homeNames = [];
window.homeFill = function (i) {
  const name = homeNames[i];
  if (name === undefined) return;
  if (editingId !== null) resetForm(true); /* 編集は中断（日付指定は維持） */
  switchTab('workout');
  const rec = lastRec(name, dstr(new Date()));
  if (rec) applySuggestion(rec.id);
  else {
    resetForm(true);
    const nameEl = document.getElementById('exerciseName');
    if (nameEl) nameEl.value = name;
  }
  homeInput = true;
  homeInputName = name;
  hideSuggest();
  renderFormHeader();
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
window.homeWarmup = function () {
  const name = homeNames[0]; /* ホームで1番上の種目 */
  if (name === undefined) return;
  const max = maxWeightOf(name);
  if (!(max > 0)) return; /* 過去最大重量の記録がなければ何もしない */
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
  const chips = vDays.map(t => '<button type="button" class="' + (t === type ? 'cur' : '') + '" onclick="' + chipFn + '(\'' + t + '\')">' + t + '</button>').join('');
  const names = menuData[menuKey(viewSplitId, type)].on; /* ホームの並びは見る分割に従うので、メニューも見る分割のものを出す */
  homeNames = names;
  const todays = workouts.filter(w => w.dateStr === today);
  const doneN = names.filter(n => todays.some(t => t.name.trim() === n)).length;
  /* 完遂朱印はトップの「今日の部位」へ移動した（renderTop）。ホーム最上段には出さない */
  /* 分割変更ボタンは見るモード（使っていない分割を表示中）の時だけ左上に出す。普段は出さず、編集だけを右端に残す */
  let h = '<div class="hm-util">' + (viewing ? '<button type="button" class="hm-split-btn" onclick="pickUseSplit()">分割法：' + splitDef().name + ' を変更</button>' : '') + '<button type="button" class="hm-util-btn gold" onclick="openEditPage()">編集</button></div><div class="hm-card"><div class="hm-pad"><div class="hm-top"><div class="hm-big">' + (viewDef().labels && viewDef().labels[type] || type) +
    '</div></div><div class="hm-word"><span class="hm-word-lb">ゴリラの一言</span>' + escapeHtml(gorillaWord()) + '</div><div class="hm-ord">' + chips + '</div></div></div>';
  if (!names.length) {
    if (viewing) {
      /* 見るモードで空の時：記録できる旨は書かず、入力の案内だけにする（編集は見る分割の編集としてそのまま開ける） */
      el.innerHTML = h + '<div class="hm-card"><div class="hm-pad"><div class="hm-empty-ttl">' + type + ' のメニューはまだ空です</div><div class="hm-empty-txt">種目を入力してください。登録すると、ここに ' + type + ' のメニューが並びます。</div><button type="button" class="hm-empty-btn" onclick="openEditPage()">種目・メニューを編集</button><div class="hm-empty-note">編集はホーム右上の「編集」からもできます。</div></div></div>';
    } else {
      el.innerHTML = h + '<div class="hm-card"><div class="hm-pad"><div class="hm-empty-ttl">' + type + ' のメニューはまだ空です</div><div class="hm-empty-txt">まずは種目を登録しましょう。登録すると、ここに今日のメニューが並んで、そのまま記録できるようになります。</div><button type="button" class="hm-empty-btn" onclick="openEditPage()">種目・メニューを編集</button><div class="hm-empty-note">次からも、編集はホーム右上の「編集」からできます。</div></div></div>';
    }
    return;
  }
  h += '<div class="hm-card"><div class="hm-pad" style="padding-bottom:12px"><div class="hm-exh"><div class="hm-lb">今日のメニュー</div><div class="hm-lb hm-gold">' +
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
    const up = (!viewing && i === 0 && !t) ? '<button type="button" class="hm-in hm-up"' + (maxWeightOf(n) > 0 ? ' onclick="homeWarmup()"' : ' disabled aria-disabled="true"') + '>アップ</button>' : '';
    h += '<div class="hm-ex' + (open ? ' open' : '') + '" data-i="' + i + '"><div class="hm-exh"><div class="hm-row2"><span class="hm-chk' + (t ? ' f' : '') + '"></span><div class="hm-en' + (t ? ' dn' : '') + '">' +
      escapeHtml(n) + '</div>' + (pr ? prMedal(i) : '') + '</div><div class="hm-act">' + up + (!viewing && !t ? '<button type="button" class="hm-in" onclick="homeFill(' + i + ')">入力</button>' : '') +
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
let draft = null, editType = 'PUSH', pastCache = [], meSug = [];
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
  calcMeSug(keep);
  const tabs = viewDef().days.map(t => '<button type="button" data-act="type" data-t="' + t + '" class="' + (t === editType ? 'cur' : '') + '">' + t + '</button>').join(''); /* タブは見ている分割の日のみ */
  const rows = m.on.map((n, i) => '<div class="me-row"><div class="me-name">' + escapeHtml(n) + '</div><div class="me-ops">' +
    '<button type="button" data-act="up" data-i="' + i + '"' + (i === 0 ? ' disabled' : '') + '>▲</button>' +
    '<button type="button" data-act="down" data-i="' + i + '"' + (i === m.on.length - 1 ? ' disabled' : '') + '>▼</button>' +
    '<button type="button" data-act="hide" data-i="' + i + '" class="me-del">非表示</button></div></div>').join('') || '<div class="hm-sub me-pad">種目がありません。</div>';
  const offs = m.off.map((n, i) => '<div class="me-row"><div class="me-name dn">' + escapeHtml(n) + '</div><div class="me-ops"><button type="button" data-act="restore" data-i="' + i + '">戻す</button></div></div>').join('');
  const past = meSugHtml();
  o.innerHTML = '<div class="me-head"><div class="hm-lb">種目の編集</div><div class="me-tabs">' + tabs + '</div></div><div class="me-body">' +
    '<div class="me-sec">テンプレート名（全角5文字まで）</div><div class="me-add"><input type="text" id="meName" placeholder="テンプレート名" autocomplete="off" value="' +
    escapeHtml(m.name) + '"></div>' +
    '<div class="me-sec">メニュー（上から順に表示）</div>' + rows +
    '<div class="me-sec">種目を追加</div><div class="me-add"><input type="text" id="meInput" placeholder="種目名を入力" autocomplete="off" value="' + escapeHtml(keep) +
    '"><button type="button" data-act="add">追加</button></div>' +
    '<div class="me-chips" id="meSug"' + (past ? '' : ' style="display:none"') + '>' + past + '</div>' +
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
function closeEditor() {
  const o = document.getElementById('menuEditor');
  if (o) o.remove();
  draft = null;
}
const editorOpen = () => !!document.getElementById('menuEditor');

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
function layerFlagged() { const s = history.state; return !!(s && (s.sheet || s.me || s.ex || s.ach || s.ai || s.body || s.set || s.meal || s.edit || s.hub)); }
let topOpenPage = ''; /* 最後に開いたトップ側ページ（下バーの光はこれだけで決める） */
function syncTopNav() {
  const tn = document.getElementById('topNav');
  if (!tn) return;
  const kids = tn.children; /* 空き枠（span）を含む子要素で数える。button だけで数えると番号がずれて光とタップ判定が壊れる */
  if (!kids.length) return;
  tn.querySelectorAll('button').forEach(b => b.classList.remove('on'));
  const t = topOpenPage === 'ai' ? kids[0] : topOpenPage === 'hub' ? kids[1] : topOpenPage === 'ach' ? kids[3] : topOpenPage === 'set' ? kids[4] : kids[2];
  if (t && t.tagName === 'BUTTON') t.classList.add('on');
}
function enterLayer(flag) {
  try {
    if (layerFlagged()) history.replaceState({ [flag]: 1 }, ''); /* すでに重なり用の履歴があれば差し替え（増やさない） */
    else history.pushState({ [flag]: 1 }, '');
  } catch (e) {}
  if (flag === 'meal' || flag === 'ach' || flag === 'set' || flag === 'hub' || flag === 'ai') topOpenPage = flag;
  [mealEl, achEl, setEl, bodyEl, hubEl, aiEl].forEach(el => { if (el) el.style.zIndex = ''; });
  const topEl = flag === 'meal' ? mealEl : flag === 'ach' ? achEl : flag === 'set' ? setEl : flag === 'body' ? bodyEl : flag === 'hub' ? hubEl : flag === 'ai' ? aiEl : null;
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
  if (!s.sheet) removeSheet();
  if (!s.me) closeEditor();
  if (!s.ex) removeDetail();
  if (!s.ach) removeAch();
  if (!s.ai) removeAiPage();
  if (!s.body) removeBodyPage();
  if (!s.set) removeSetPage();
  if (!s.hub) removeHubPage();
  if (!s.meal) removeMealPage();
  if (!s.edit) removeEditPage();
  if (!layerFlagged()) { topOpenPage = ''; document.body.classList.remove('gate-switch'); syncTopNav(); } /* ページを閉じてトップに戻ったら、カレンダーの光にする */
  navDone();
});
function leaveEditor() {
  closeEditor();
  leaveLayer();
}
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
  if (act === 'cancel') { leaveEditor(); return; }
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
    leaveEditor();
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
  else if (act === 'add') { const inp = document.getElementById('meInput'); if (inp) { addName(inp.value); inp.value = ''; } }
  renderEditor();
}
window.openMenuEditor = function () {
  openLayer('me', () => !editorOpen() && !detailEl, () => { /* 二重表示しない */
    removeSheet(); /* 日付シートが開いていれば、先に閉じてから開く（履歴は差し替えるので増えない） */
    ensureMenu();
    draft = {};
    PPL_TYPES.forEach(t => { const s = activeSlot(menuKey(viewSplitId, t)); draft[t] = { name: s.name, on: s.on.slice(), off: s.off.slice() }; }); /* 下書きは全タイプ分（保持用）。「その他」は見ている分割の枠から取る。編集・保存の対象は見ている分割の日だけ */
    editType = viewDef().days[0]; /* 初期タブは見ている分割の初日 */
    const o = document.createElement('div');
    o.id = 'menuEditor';
    o.addEventListener('click', onEditorClick);
    o.addEventListener('input', onEditorInput);
    o.addEventListener('compositionend', onEditorInput);
    document.body.appendChild(o);
    return renderEditor;
  });
};
/* 「編集・分析/設定」タブ：各部位の4枠ボタン（オン＝ゴールド塗り、オフ＝金枠）。タップで即切り替え */
function renderMenuSummary() {
  const el = document.getElementById('menuSummary');
  if (!el) return;
  ensureMenu();
  el.innerHTML = viewDef().days.map(t => { const td = tplData[menuKey(viewSplitId, t)]; return '<div class="ms-row"><span class="ms-t">' + t + '</span><div class="ms-slots">' +
    td.slots.map((s, i) => '<button type="button" class="ms-slot' + (i === td.idx ? ' on' : '') + '" onclick="tplSelect(\'' + t + '\',' + i + ')">' + escapeHtml(s.name) +
      '</button>').join('') +
    '</div></div>'; }).join('');
}

/* ===== カレンダー（編集・分析/設定タブの一番上。記録の編集・削除はここから開く日付シートに一本化） ===== */
let cal = (() => { const n = new Date(); return { y: n.getFullYear(), m: n.getMonth() }; })();
window.calShift = function (d) {
  const n = new Date(), t = cal.y * 12 + cal.m + d;
  if (t > n.getFullYear() * 12 + n.getMonth()) return;
  cal = { y: Math.floor(t / 12), m: t % 12 };
  requestRender({ view: 'calendar' });
};
function renderCalendar() {
  const el = document.getElementById('calendarCard');
  if (!el) return;
  const tDays = new Set(workouts.map(w => w.dateStr)), cDays = new Set(cardios.map(c => c.dateStr)), hDays = new Set(hiitDays.map(x => x.d));
  const mDays = new Set(Object.keys(mealStore.days).filter(k => mealStore.days[k] && mealStore.days[k].length));
  const sDays = new Set(Object.keys(suppStore.days).filter(k => suppStore.days[k] && suppStore.days[k].length));
  const n = new Date(), today = dstr(n);
  const first = new Date(cal.y, cal.m, 1).getDay(), len = new Date(cal.y, cal.m + 1, 0).getDate();
  const atCur = cal.y * 12 + cal.m >= n.getFullYear() * 12 + n.getMonth();
  let g = '日月火水木金土'.split('').map(w => '<div class="cal-w">' + w + '</div>').join('') +
    '<div></div>'.repeat(first);
  for (let d = 1; d <= len; d++) {
    const s = cal.y + '-' + pad(cal.m + 1) + '-' + pad(d);
    g += '<div class="cal-d' + (s === today ? ' today' : '') + '" data-d="' + s + '" role="button"><span>' + d + '</span><span class="cal-m">' +
      (tDays.has(s) ? '<i class="cal-dot"></i>' : '') + (cDays.has(s) ? '<i class="cal-ring"></i>' : '') + (hDays.has(s) ? '<span class="cal-fire">🔥</span>' : '') + (mDays.has(s) ? '<span class="cal-rice">🍚</span>' : '') + (sDays.has(s) ? '<span class="cal-rice">💊</span>' : '') +
      '</span></div>';
  }
  g += '<div></div>'.repeat((7 - (first + len) % 7) % 7); /* 月末の余りマス（月初の空白と同じ。金の格子の下地が透けないように） */
  el.innerHTML = '<div class="cal-head"><button type="button" onclick="calShift(-1)">‹</button><div class="cal-title">' + cal.y + '年' + (cal.m + 1) +
    '月</div><button type="button" onclick="calShift(1)"' + (atCur ? ' disabled' : '') + '>›</button></div><div class="cal-grid">' + g +
    '</div><div class="cal-legend"><span><i class="cal-dot"></i>修行</span><span><i class="cal-ring"></i>有酸素</span><span>🔥 HIIT</span><span>🍚 食事</span><span>💊 サプリ</span></div>';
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
  let h = '<div class="sh-head' + (items.length ? ' has-share' : '') + '"><span class="text-sm font-bold text-orange-400">' + fmtD(d) + '</span>' +
    '<button type="button" class="ppl-btn" aria-haspopup="dialog" onclick="pickPpl(\'' + d + '\')">' + cur + '</button>' +
    (items.length ? '<button type="button" class="sh-share" data-sh="share">共有</button>' : '') +
    '<button type="button" class="sh-x" data-sh="close" aria-label="閉じる">✕</button></div><div class="sh-body">';
  h += '<div class="sh-sec">修行</div>';
  if (items.length) {
    h += '<div class="space-y-2">' + items.map(item => {
      const sets = item.setList.map((s, i) => '<div class="text-xs text-gray-300 font-semibold flex items-center gap-2"><span class="text-gray-500 w-4">' + (i + 1) +
        '.</span><span class="text-white">' + s.weight + ' kg</span> × <span class="text-white">' + s.reps + ' 回</span></div>').join('');
      return '<div class="bg-gray-900 border border-gray-700 rounded-xl p-3" data-id="' + item.id + '">' +
        '<div class="flex justify-between items-center cursor-pointer select-none" onclick="toggleExerciseAccordion(this)">' +
        '<div class="flex items-center gap-2"><span class="text-sm font-bold text-white">' + escapeHtml(item.name) + '</span><span class="text-xs text-gray-500">(' + item.setList.length + 'セット)</span></div>' +
        '<div class="flex items-center gap-2">' +
        '<button type="button" onclick="event.stopPropagation(); sheetEdit(\'' + item.id + '\')" class="ex-edit">編集</button>' +
        '<button type="button" onclick="event.stopPropagation(); deleteWorkout(\'' + item.id + '\')" class="del-x p-1">✕</button><span class="text-xs text-gray-400 ex-toggle-icon">▼</span></div></div>' +
        '<div class="ex-content hidden mt-2 pt-2 border-t border-gray-800 space-y-1">' + sets + '</div></div>';
    }).join('') + '</div>';
  } else {
    h += '<div class="hm-sub">記録なし</div>';
  }
  h += '<div class="sh-sec">有酸素</div>';
  if (cs.length) {
    h += '<div class="space-y-2">' + cs.map(c => '<div class="flex justify-between items-center bg-gray-900 border border-gray-700 rounded-xl p-3"><span class="text-xs text-white">' +
      cardioKindLabelOf(c) + ' ' + c.minutes + '分 / 約' + Math.round(c.minutes * cardioKcalPerMin(cardioKindIdOf(c))) + 'kcal</span><button type="button" onclick="deleteCardio(\'' + c.id + '\')" class="del-x p-1">✕</button></div>').join('') + '</div>';
  } else {
    h += '<div class="hm-sub">記録なし</div>';
  }
  h += '<div class="sh-sec">HIIT</div>';
  const hes = hiitEntriesOn(d);
  if (hes.length) {
    h += '<div class="space-y-2">' + hes.map(x => '<div class="flex justify-between items-center bg-gray-900 border border-gray-700 rounded-xl p-3"><span class="text-xs text-white">🔥 ' +
      escapeHtml(x.name || 'HIIT') + (typeof x.w === 'number' ? '（' + x.w + '秒/' + x.r + '秒×' + x.n + '）' : '') + '</span><button type="button" data-sh="hdel:' + escapeHtml(x.name) + '" class="del-x p-1">✕</button></div>').join('') + '</div>';
  } else {
    h += '<div class="hm-sub">記録なし</div>';
  }
  h += '<div class="sh-sec">食事</div>';
  const ments = mealEntriesOn(d);
  let mP = 0, mF = 0, mC = 0;
  ments.forEach(e => e.items.forEach(it => { mP += it.p; mF += it.f; mC += it.c; }));
  if (ments.length) {
    h += '<div class="space-y-2">' + ments.map((e, ei) => {
      let eP = 0, eF = 0, eC = 0;
      e.items.forEach(it => { eP += it.p; eF += it.f; eC += it.c; });
      return '<div class="bg-gray-900 border border-gray-700 rounded-xl p-3" data-mid="' + ei + '">' +
        '<div class="flex justify-between items-center cursor-pointer select-none" onclick="toggleMealAccordion(this)">' +
        '<div class="flex items-center gap-2"><span class="text-sm font-bold text-white">' + (ei + 1) + '</span><span class="text-xs text-white">' + mlFmt(mealItemsKcal(e.items)) + ' kcal</span><span class="text-xs text-gray-500">P' + mlFmt1(eP) + 'g/F' + mlFmt1(eF) + 'g/C' + mlFmt1(eC) + 'g</span></div>' +
        '<div class="flex items-center gap-2">' +
        '<button type="button" onclick="event.stopPropagation(); sheetMealEdit(' + ei + ')" class="ex-edit">編集</button>' +
        '<button type="button" onclick="event.stopPropagation(); sheetDelMealEntry(\'' + d + '\', ' + ei + ')" class="del-x p-1">✕</button><span class="text-xs text-gray-400 ex-toggle-icon">▼</span></div></div>' +
        '<div class="ex-content hidden mt-2 pt-2 border-t border-gray-800 space-y-1">' +
        e.items.map(it => '<div class="flex justify-between items-start gap-2"><span class="text-xs text-gray-300 flex-1 min-w-0">' + escapeHtml(it.name) + '（' + escapeHtml(it.label || '') + '） <span class="text-gray-500 whitespace-nowrap">P' + mlFmt1(it.p) + 'g/F' + mlFmt1(it.f) + 'g/C' + mlFmt1(it.c) + 'g</span></span><span class="text-xs text-gray-500 shrink-0">' + mlFmt(mealItemKcal(it)) + '</span></div>').join('') +
        '</div></div>';
    }).join('') + '</div>' +
      '<div class="hm-sub">合計 ' + mlFmt(mealDayKcal(d)) + ' kcal</div>' +
      '<div class="hm-sub">P' + mlFmt1(mP) + 'g/F' + mlFmt1(mF) + 'g/C' + mlFmt1(mC) + 'g</div>';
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
        '<button type="button" onclick="event.stopPropagation(); sheetDelSuppEntry(\'' + d + '\', ' + ei + ')" class="del-x p-1">✕</button><span class="text-xs text-gray-400 ex-toggle-icon">▼</span></div></div>' +
        '<div class="ex-content hidden mt-2 pt-2 border-t border-gray-800 space-y-1">' +
        e.items.map(it => '<div class="flex justify-between items-start gap-2"><span class="text-xs text-gray-300 flex-1 min-w-0">' + escapeHtml(it.name) + (it.g > 0 ? '（' + it.g + 'g）' : '') + '</span></div>').join('') +
        '</div></div>';
    }).join('') + '</div>';
  } else {
    h += '<div class="hm-sub">記録なし</div>';
  }
  h += '</div>';
  if (d <= today) {
    h += '<div class="sh-foot five"><button type="button" data-sh="addw">修行追加</button><button type="button" data-sh="addc">有酸素追加</button>' +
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
  if (pk) pk.remove();
  const hp = document.getElementById('hiitPicker'); /* HIIT選択モーダルも同様 */
  if (hp) hp.remove();
  if (sheetEl) sheetEl.remove();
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
    sheetEl.innerHTML = '<div class="sheet-box"></div>';
    sheetEl.addEventListener('click', e => {
      if (e.target === sheetEl) { closeSheet(); return; }
      const b = e.target.closest('[data-sh]');
      if (!b) return;
      const day = sheetDate, a = b.dataset.sh;
      if (a === 'close') closeSheet();
      else if (a === 'share') shareDayCard(day);
      else if (a === 'addw') { closeSheet(); enterFitness(); switchTab('workout'); if (editingId !== null) resetForm(); setFormDate(day); }
      else if (a === 'addc') { closeSheet(); enterFitness(); switchTab('cardio'); setCardioDate(day); }
      else if (a === 'addh') { pickHiit(day); }
      else if (a === 'addm') { closeSheet(); openMealPage(day); }
      else if (a === 'adds') { closeSheet(); openSuppPage(day); }
      else if (a.indexOf('hdel:') === 0) { sheetDelHiit(day, a.slice(5)); }
    });
    document.body.appendChild(sheetEl);
    return renderSheet;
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
/* 日シートの食事枠アコーディオン：同士は1つだけ開く（再描画せずクラス切替＝シェブロンがアニメーションする） */
window.toggleMealAccordion = h => {
  const sb = h.closest('#daySheet .sheet-box');
  if (sb && !sb.style.height) sb.style.height = sb.offsetHeight + 'px';
  const frame = h.closest('[data-mid]');
  if (sb) sb.querySelectorAll('[data-mid]').forEach(f => {
    if (f === frame) return;
    const c = f.querySelector('.ex-content');
    if (c && !c.classList.contains('hidden')) {
      c.classList.add('hidden');
      const ic = f.querySelector('.ex-toggle-icon');
      if (ic) ic.classList.remove('is-open');
    }
  });
  toggle(h, '.ex-toggle-icon');
};
window.toggleSuppAccordion = h => {
  const sb = h.closest('#daySheet .sheet-box');
  if (sb && !sb.style.height) sb.style.height = sb.offsetHeight + 'px';
  const frame = h.closest('[data-sid]');
  if (sb) sb.querySelectorAll('[data-sid]').forEach(f => {
    if (f === frame) return;
    const c = f.querySelector('.ex-content');
    if (c && !c.classList.contains('hidden')) {
      c.classList.add('hidden');
      const ic = f.querySelector('.ex-toggle-icon');
      if (ic) ic.classList.remove('is-open');
    }
  });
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
window.sheetEdit = function (id) {
  closeSheet();
  enterFitness(); /* トップのカレンダーが上に残らないよう、フィットネスへ入ってから編集する */
  switchTab('workout');
  editWorkout(id);
  window.__sheetEditTop = true; /* 更新したらトップページへ戻る */
};
document.addEventListener('click', e => {
  const c = e.target.closest('.cal-d[data-d]');
  if (c) openSheet(c.dataset.d);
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
  if (v === 0) return '<div class="dt-d same">±0</div>';
  return '<div class="dt-d ' + (v > 0 ? 'up' : 'down') + '">' + (v > 0 ? '+' : '−') + Math.abs(v) + unit + '</div>';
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
  return '<span class="gr-d">' + fmtD(x.d) + '</span><span>スコア <b>' + x.v + '</b></span>' +
    (x.rm ? '<span>推定1RM <b>' + x.rm + 'kg</b></span>' : '') +
    (b ? '<span>ベスト <b>' + fmtSet(b) + '</b></span>' : '') +
    '<span>総負荷 <b>' + Math.round(vol).toLocaleString() + 'kg</b></span>';
}
function detailCompareHtml(st) {
  const n = st.days.length;
  if (n < 2) return '<div class="hm-sub dt-pad">2回以上の記録で前回との比較が出ます。</div>';
  const a = st.map[st.days[n - 1]], b = st.map[st.days[n - 2]], ba = bestSet(a), bb = bestSet(b);
  const cell = (k, cur, d, u) => '<div class="dt-cell"><div class="hm-lb">' + k + '</div><div class="dt-v">' + cur + '<span class="dt-u">' + u + '</span></div>' + diffHtml(d, u) + '</div>';
  return '<div class="hm-sub dt-pad">' + fmtD(st.days[n - 2]) + ' → ' + fmtD(st.days[n - 1]) + '（ベストセット）</div><div class="dt-cmp">' +
    cell('重量', ba.weight, ba.weight - bb.weight, 'kg') + cell('回数', ba.reps, ba.reps - bb.reps, '回') +
    cell('推定1RM', est1RM(a), est1RM(a) - est1RM(b), 'kg') + '</div>';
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
    '<input id="renInput" class="ren-input" type="text" placeholder="新しい種目名">' +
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
      '<input id="goalInput" class="goal-input weight-input" type="text" readonly inputmode="none" placeholder="目標kg" value="' + (g ? fmtKg(g) : '') + '">' +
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
/* 効く部位の行（目標行の下に1行だけ。タップで編集に切り替わる） */
function muscleRowHtml() {
  if (detailState.muscleEdit) return muscleEditorHtml();
  const mp = muscleData[detailState.name.trim()];
  if (!mp || !Object.keys(mp).length) {
    return '<div class="dt-row goal-row mus-line" data-dt="muscle" role="button"><div class="hm-lb">効く部位</div><div><span class="goal-chip">未設定</span></div></div>';
  }
  const ents = Object.keys(mp).map(id => [id, mp[id]]).sort((a, b) => b[1] - a[1]);
  let s = ents.slice(0, 2).map(e => muscleName(e[0]) + ' ' + e[1].toFixed(1)).join('・');
  if (ents.length > 2) s += ' ほか';
  return '<div class="dt-row goal-row mus-line" data-dt="muscle" role="button"><div class="hm-lb">効く部位</div><div><span style="font-size:14px">' + s + '</span></div></div>';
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
  const best = x => x ? '<div class="dt-row pr-row"><div class="hm-lb">' + x.k + '</div><div><span class="dt-v">' + x.v + '</span><span class="dt-date">' + fmtD(x.d) + '</span></div></div>' : '';
  const cellv = (k, v, u) => '<div class="dt-cell"><div class="hm-lb">' + k + '</div><div class="dt-v">' + v + '<span class="dt-u">' + u + '</span></div></div>';
  h += (detailState.rename ? renameEditorHtml() : '') + '<div class="dt-sec">基本サマリー</div><div class="dt-grid">' +
    cellv('総実施回数', st.days.length, '回') + cellv('累計総負荷', Math.round(st.vol).toLocaleString(), 'kg') + '</div>' +
    '<div class="dt-sec">自己ベスト（PR）</div>' +
    best(st.pw && { k: '最大重量', v: st.pw.v + 'kg', d: st.pw.d }) +
    best(st.p1 && { k: '推定1RM', v: st.p1.v + 'kg', d: st.p1.d }) +
    best(st.ps && { k: '1日スコア', v: st.ps.v, d: st.ps.d }) +
    goalRowHtml(st) +
    muscleRowHtml() +
    '<div class="dt-sec dt-sec-row"><span>グラフ・推移</span><div class="dt-n">' +
    DETAIL_COUNTS.map(n => '<button type="button" class="gr-btn' + (n === detailState.n ? ' on' : '') + '" data-dt="n" data-n="' + n + '" aria-pressed="' + (n === detailState.n ? 'true' : 'false') + '">' + n + '件</button>').join('') +
    '</div></div><div class="dt-graph" id="dtGraph">' + detailGraphHtml(detailState.name, detailState.n) + '</div><div class="gr-info" id="dtInfo">' + detailInfoHtml(detailState.name, detailState.n) + '</div>' +
    '<div class="dt-sec">前回との比較</div>' + detailCompareHtml(st) +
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
function openDetail(name) {
  if (name === undefined) return;
  openLayer('ex', () => !detailEl && !sheetEl && !editorOpen(), () => {
    detailState = { name: name, n: DETAIL_COUNTS[0], g: null, muscleEdit: false, musDraft: null, musSuggest: false }; /* グラフ件数は 5 件から。g は選択中の点（null＝最新） */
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
  if (name !== 'workout') closeHistory(); /* 別ページへ移動したら履歴の種目一覧・セット内訳・グラフを閉じる */
  if (name !== 'cardio') closeHiit(); /* 有酸素以外へ移動したらHIITアコーディオンも閉じる（実行中でも表示だけ閉じる。中身は止めない） */
  if (name !== 'cardio' && typeof window.resetCardioKindSel === 'function') window.resetCardioKindSel(); /* 有酸素を離れたら種目選択は初期（ウォーク）に戻す */
  if (name !== 'home') homeOpen = null;
  if (name !== 'home') override = null; /* 別ページへ行ったら部位の閲覧切替を今日に戻す */ /* ホームの種目の展開（グラフ）も閉じる。次にホームへ戻ったときは閉じた状態で描く */
  const paging = resetPaging(); /* 履歴の表示件数は基準に戻す（トレーニング＝4件、有酸素＝5件） */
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
function paintSaveMark() { /* トップ右下の「○/○ 保存済」：最新の自動控えの日付 */
  const el = document.getElementById('saveMark');
  if (!el) return;
  const snaps = loadSnaps();
  let warn = '';
  try { const lim = Math.floor(730 * 0.8); if (Object.keys(mealStore.days).length >= lim || Object.keys(suppStore.days).length >= lim) warn = '<span style="color:#e5484d">（警告 保存上限8割）</span>'; } catch (e) {} /* 食事・サプリの記録日数が上限730日の8割で警告 */
  el.innerHTML = (snaps.length ? fmtD(snaps[snaps.length - 1].date) + ' 保存済' : '') + warn;
}
function paintPersist() {
  /* 永続化の状態表示（トップ右下の保存日の下＋設定のスナップショット欄）。されていなければ赤字・太字（.persist-warn）で目立たせる */
  const targets = [document.getElementById('persistMark'), document.getElementById('snapPersistInfo')];
  if (!targets.some(Boolean)) return;
  const apply = p => {
    /* トップ右下は短い文言で1行（括弧の説明は設定側だけに残す） */
    const shortTxt = p ? 'データ保持：永続化されています' : 'データ保持：永続化されていません';
    const fullTxt = p ? 'データ保持：永続化されています' : 'データ保持：永続化されていません（ブラウザの判断で消える場合があります）';
    targets.forEach(el => { if (!el) return; el.textContent = el.id === 'persistMark' ? shortTxt : fullTxt; el.classList.toggle('persist-warn', !p); });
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
   simple_body … 設定 { heightCm, age, sex, goal, life, targetKg, kcalManual }
   simple_weight … 体重ログ [{ d, kg }]（1日1件・日付順）
   計算は目安：基礎代謝（ミフリン式）×活動量（日常の動き＋直近4週の運動量）→ 維持カロリー → 目標タイプで調整 → PFC配分 ===== */
const BODY_GOALS = { cut: { label: '減量', adj: -400 }, bulk: { label: '増量', adj: 250 }, recomp: { label: 'リコンプ', adj: 0 } };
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
  const kcal = b.kcalManual > 0 ? b.kcalManual : maint + BODY_GOALS[goal].adj + (b.adjKcal || 0);
  const pG = Math.round(kg * 2), fG = Math.round(kcal * 0.25 / 9);
  const cG = Math.max(0, Math.round((kcal - pG * 4 - fG * 9) / 4));
  return { kg: kg, date: lw.d, avg: weeklyAvgWeight(), bmi: Math.round(kg / Math.pow(b.heightCm / 100, 2) * 10) / 10,
    bmr: Math.round(bmrOf(b, kg)), factor: act.f, maint: maint, goal: goal, kcal: kcal, manual: b.kcalManual > 0, adj: b.adjKcal || 0,
    pG: pG, fG: fG, cG: cG, trainWk: act.trainWk, cardioWk: act.cardioWk };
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
  const expected = BODY_GOALS[goal].adj * 7 / 7700; /* 想定の週変化(kg) */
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
        goal: bodyData.goal || 'recomp', life: bodyData.life || 'mid',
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
/* 摂取の推移（直近28日・記録のある日だけ棒を出す。0kcalと記録なしを混ぜない） */
function intakeGraphHtml() {
  const days = mhDays(), N = days.length;
  const vals = days.map(d => mealEntriesOn(d).length ? mealDayKcal(d) : null);
  const rec = vals.filter(v => v !== null);
  if (!rec.length) return '<div class="mh-note">' + (mhWeekOff === 0 ? '食事の記録がまだありません。' : 'この週の食事記録はありません。') + '</div>';
  const c = bodyCalc();
  const goal = c ? c.kcal : 0;
  const mx = Math.max.apply(null, rec.concat(goal > 0 ? [goal] : [])) * 1.1;
  const W = 340, H = 150, base = H - 16, top = 10, bw = W / N;
  const f1 = x => Math.round(x * 10) / 10;
  let g = '<svg viewBox="0 0 ' + W + ' ' + H + '" width="100%" role="img">';
  if (goal > 0) {
    const gy = f1(base - goal / mx * (base - top));
    g += '<line x1="0" x2="' + W + '" y1="' + gy + '" y2="' + gy + '" stroke="#d96b66" stroke-width="1" stroke-dasharray="4 3"/>' +
      '<text x="' + (W - 2) + '" y="' + (gy - 4) + '" text-anchor="end" font-size="10.5" fill="#e58984">目標 ' + nf(goal) + 'kcal</text>';
  }
  vals.forEach((v, i) => {
    if (v === null) return;
    const bh = Math.max(1, v / mx * (base - top));
    g += '<rect x="' + f1(i * bw + 1) + '" y="' + f1(base - bh) + '" width="' + f1(bw - 2) + '" height="' + f1(bh) + '" rx="1" style="fill:var(--gold)"/>';
  });
  g += '<line x1="0" x2="' + W + '" y1="' + base + '" y2="' + base + '" stroke="#2a2a2c" stroke-width="1"/>';
  g += '<text x="0" y="' + (H - 3) + '" font-size="10.5" fill="#ddd6c4">' + fmtD(days[0]) + '</text>' +
    '<text x="' + (W / 2) + '" y="' + (H - 3) + '" text-anchor="middle" font-size="10.5" fill="#ddd6c4">' + fmtD(days[Math.floor(N / 2)]) + '</text>' +
    '<text x="' + W + '" y="' + (H - 3) + '" text-anchor="end" font-size="10.5" fill="#ddd6c4">' + fmtD(days[N - 1]) + '</text></svg>';
  return '<div class="bd-graph">' + g + '</div><div class="hm-sub">' + (mhWeekOff === 0 ? '直近1週間' : fmtD(days[0]) + '〜' + fmtD(days[N - 1])) + '・記録 ' + rec.length + '日</div>';
}
function bodyPageHtml() {
  const b = bodyData, f = bodyState.form, c = bodyCalc(), lw = latestWeight();
  const row = (k, v) => '<div class="dt-row"><div class="hm-lb">' + k + '</div><div><span class="dt-v">' + v + '</span></div></div>';
  let h = '<div class="dt-head"><div class="dt-ttl"><div class="dt-name">身体データ</div><div class="hm-en">BODY DATA</div></div>' +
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
  const chips = (key, opts, val) => '<span class="bd-chips">' + opts.map(o =>
    '<button type="button" class="gr-btn' + (val === o[0] ? ' on' : '') + '" data-bd="' + key + '" data-v="' + o[0] + '">' + o[1] + '</button>').join('') + '</span>';
  const frow = (k, inner) => '<div class="dt-row"><div class="hm-lb">' + k + '</div><div>' + inner + '</div></div>';
  h += '<div class="dt-sec">設定</div>' +
    frow('身長', '<span class="set-unit"><input id="bdHeight" class="bd-input reps-input" type="text" readonly inputmode="none" value="' + f.height + '"><i>cm</i></span>') +
    frow('年齢', '<span class="set-unit"><input id="bdAge" class="bd-input reps-input" type="text" readonly inputmode="none" value="' + f.age + '"><i>歳</i></span>') +
    frow('性別', chips('sex', [['m', '男'], ['f', '女']], f.sex)) +
    frow('目標', chips('goal', [['cut', '減量'], ['bulk', '増量'], ['recomp', 'リコンプ']], f.goal)) +
    frow('日常の動き', chips('life', [['low', '座り中心'], ['mid', '普通'], ['high', 'よく動く']], f.life)) +
    frow('目標体重', '<span class="set-unit"><input id="bdTarget" class="bd-input weight-input" type="text" readonly inputmode="none" value="' + f.target + '"><i>kg</i></span>') +
    frow('目標カロリー', '<span class="set-unit"><input id="bdKcal" class="bd-input reps-input" type="text" readonly inputmode="none" placeholder="自動" value="' + f.kcal + '"><i>kcal</i></span>') +
    '<div class="bd-saverow"><button type="button" class="goal-btn" data-bd="save">設定を保存</button></div>' +
    '<div class="ai-note">目標カロリーを空にすると自動計算になります。手入力した間は自動補正（第2弾）も止まります。</div>';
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
  if (act === 'sex' || act === 'goal' || act === 'life') {
    bodyState.form[act] = btn.dataset.v;
    btn.parentElement.querySelectorAll('.gr-btn').forEach(x => x.classList.toggle('on', x === btn));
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
    const ok = transact(['weight'], () => {
      const i = weightData.findIndex(x => x.d === d);
      if (i >= 0) weightData[i].kg = kg; else { weightData.push({ d: d, kg: kg }); weightData.sort((a, z) => a.d < z.d ? -1 : 1); }
    });
    if (ok) { stashBodyForm(); paintBodyPage(); alert('体重を保存しました。'); }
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
    nb.life = BODY_LIFE[f.life] ? f.life : 'mid';
    if (target !== null) nb.targetKg = Math.round(target * 10) / 10;
    if (kcal !== null) nb.kcalManual = Math.round(kcal);
    if (nb.goal === bodyData.goal && bodyData.adjKcal) { nb.adjKcal = bodyData.adjKcal; if (bodyData.adjDate) nb.adjDate = bodyData.adjDate; } /* 目標が同じなら自動補正を引き継ぐ */
    const ok = transact(['body'], () => { bodyData = nb; });
    if (ok) { bodyState.form = { height: nb.heightCm || '', age: nb.age || '', sex: nb.sex || '', goal: nb.goal, life: nb.life, target: nb.targetKg || '', kcal: nb.kcalManual || '' }; paintBodyPage(); alert('設定を保存しました。'); }
    return;
  }
}

/* ===== テスト用窓口（test.html 専用。通常の画面からは使われない）
   自己診断ページがアプリ本体の計算・集計をそのまま借りてチェックするための入口。
   swap/restore はテスト用データへの差し替えと原状復帰（実データはテスト側で退避される） ===== */
/* ===== HIITタイマー（有酸素タブのアコーディオンの中で設定→実行まで完結する）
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
  const sv = JSON.parse(localStorage.getItem('iron_hiit_cfg') || 'null');
  if (sv && isFinite(sv.work) && isFinite(sv.rest) && isFinite(sv.rounds)) {
    hiitCfg = { name: typeof sv.name === 'string' ? sv.name : 'カスタム', work: sv.work | 0, rest: sv.rest | 0, rounds: sv.rounds | 0, moves: hiitCleanMoves(sv.moves) };
  }
} catch (e) {}
let hiitState = null; /* 実行中：{ cfg, phases, i, endAt, timer, paused, remainMs, totalSec, dateStr, wake } */

function hiitSaveCfg() { try { localStorage.setItem('iron_hiit_cfg', JSON.stringify(hiitCfg)); } catch (e) {} }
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
    '<input type="text" class="border hiit-mv-input" maxlength="16" placeholder="動きの名前" value="' + escapeHtml(v || '') + '">' +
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
    ? '合計 <b>' + (tot >= 60 ? '約' + Math.round(tot / 60) + '分' : tot + '秒') + '</b>（準備' + HIIT_PREP_SEC + '秒を含む）'
    : '合計 ―';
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
function closeHiit() {
  const body = document.getElementById('hiitBody');
  if (body && !body.classList.contains('hidden')) {
    body.classList.add('hidden');
    const ch = document.getElementById('hiitChev');
    if (ch) ch.classList.remove('is-open');
  }
  if (typeof window.resetCardioKindSel === 'function') window.resetCardioKindSel(); /* 別ページへ行ったら有酸素の種目選択は初期（ウォーク）に戻す */
  if (document.getElementById('hiitWork')) window.hiitPreset(0); /* アコーディオンを閉じたらHIIT選択は1番左（タバタ）に戻す（実行中のタイマーは止めない） */
}
window.toggleHiit = function () {
  const body = document.getElementById('hiitBody');
  if (!body) return;
  const nowHidden = body.classList.toggle('hidden');
  document.getElementById('hiitChev').classList.toggle('is-open', !nowHidden);
  if (typeof window.resetCardioKindSel === 'function') window.resetCardioKindSel(); /* HIITの開け閉めで有酸素の種目選択は初期（ウォーク）に戻す */
  if (nowHidden) window.hiitPreset(0); /* 閉じたらHIIT選択は1番左（タバタ）に戻す */
  else if (hiitState) hiitRenderRun();
  else window.hiitPreset(0); /* 開き直したらHIIT選択は1番左（タバタ）に戻す */
};
function hiitLockWake() {
  try {
    if (navigator.wakeLock && navigator.wakeLock.request) {
      navigator.wakeLock.request('screen').then(w => { if (hiitState) hiitState.wake = w; }).catch(() => {});
    }
  } catch (e) {}
}
function hiitRenderRun() {
  const st = hiitState;
  if (!st) return;
  const ph = st.phases[st.i];
  const remainMs = st.paused ? st.remainMs : Math.max(0, st.endAt - Date.now());
  const remainSec = Math.ceil(remainMs / 1000);
  const phaseEl = document.getElementById('hiitPhase');
  phaseEl.textContent = ph.k === 'prep' ? '準備' : ph.k === 'work' ? '運動' : '休憩';
  phaseEl.style.color = ph.k === 'work' ? 'var(--np-red)' : ph.k === 'rest' ? 'var(--gold)' : '';
  const mvEl = document.getElementById('hiitMove');
  if (mvEl) {
    const mv = st.moves || [];
    let mvTxt = '', mvColor = 'var(--text)';
    if (mv.length) {
      if (ph.k === 'prep') { mvTxt = '次は ' + mv[0]; }
      else if (ph.k === 'work') { mvTxt = mv[(ph.round - 1) % mv.length]; mvColor = 'var(--np-red)'; }
      else if (ph.k === 'rest') { mvTxt = '次は ' + mv[ph.round % mv.length]; mvColor = 'var(--gold)'; }
    }
    mvEl.textContent = mvTxt;
    mvEl.style.color = mvColor;
  }
  document.getElementById('hiitDisplay').textContent = fmtTimer(remainSec);
  document.getElementById('hiitRound').innerHTML = ph.k === 'prep'
    ? 'まもなく開始 ・ ' + escapeHtml(st.cfg.name)
    : 'ラウンド <b>' + ph.round + '</b> / ' + st.cfg.rounds + ' ・ ' + escapeHtml(st.cfg.name);
  let el = 0;
  for (let j = 0; j < st.i; j++) el += st.phases[j].sec;
  el += ph.sec - remainSec;
  document.getElementById('hiitBarFill').style.width = Math.min(100, Math.round(el / st.totalSec * 100)) + '%';
  const nx = st.phases[st.i + 1];
  const hasMv = !!(st.moves && st.moves.length);
  document.getElementById('hiitNext').textContent = !nx ? '次で終了'
    : (hasMv && ph.k !== 'work') ? (nx.k === 'work' ? '運動' : '休憩') + ' ' + nx.sec + '秒'
    : '次は ' + (nx.k === 'work' ? '運動' : '休憩') + ' ' + nx.sec + '秒';
}
function hiitBeginPhase(i) {
  const st = hiitState;
  if (!st) return;
  st.i = i;
  st.paused = false;
  st.endAt = Date.now() + st.phases[i].sec * 1000;
  document.getElementById('hiitPauseBtn').textContent = '一時停止';
  hiitRenderRun();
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
  document.getElementById('hiitSetup').classList.add('hidden');
  document.getElementById('hiitRun').classList.remove('hidden');
  hiitLockWake();
  hiitBeginPhase(0);
};
window.hiitPause = function () {
  const st = hiitState;
  if (!st) return;
  if (st.paused) {
    st.paused = false;
    st.endAt = Date.now() + st.remainMs;
    document.getElementById('hiitPauseBtn').textContent = '一時停止';
  } else {
    st.paused = true;
    st.remainMs = Math.max(0, st.endAt - Date.now());
    document.getElementById('hiitPauseBtn').textContent = '再開';
    hiitRenderRun();
  }
};
function hiitCleanup() {
  if (hiitState && hiitState.timer) clearInterval(hiitState.timer);
  if (hiitState && hiitState.wake) { try { hiitState.wake.release(); } catch (e) {} }
  hiitState = null;
}
function hiitShowSetup() {
  document.getElementById('hiitRun').classList.add('hidden');
  document.getElementById('hiitSetup').classList.remove('hidden');
  hiitSyncSetup();
}
window.hiitStop = function () {
  hiitCleanup();
  hiitShowSetup();
};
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

window.PPLTest = {
  version: 'extras v80',
  dstr: dstr, fmtD: fmtD, trendOf: trendOf, seriesAll: seriesAll, maxWeightOf: maxWeightOf,
  volByDay: volByDay, trainIn: trainIn, cardioIn: cardioIn, cardioKcalPerMin: cardioKcalPerMin,
  achievements: achievements, profileStats: profileStats, shareDayCard: shareDayCard,
  loadSnaps: loadSnaps, ensureDailySnapshot: ensureDailySnapshot,
  sanitizeGoals: (typeof sanitizeGoals === 'function') ? sanitizeGoals : null,
  sanitizeMuscle: (typeof sanitizeMuscle === 'function') ? sanitizeMuscle : null,
  muscleSuggest: muscleSuggest, muscleAgg: muscleAgg, muscleAggPeriod: muscleAggPeriod,
  muscleVolAgg: muscleVolAgg, muscleVolAggPeriod: muscleVolAggPeriod, muscleVolAggPrev: muscleVolAggPrev,
  muscleBlockHtml: muscleBlockHtml, renderAnalysis: renderAnalysis,
  muscleWeekVolSeries: muscleWeekVolSeries, musGraphHtml: musGraphHtml,
  anWeekSeries: anWeekSeries, anWeekGraphHtml: anWeekGraphHtml, anWeekInfoHtml: anWeekInfoHtml, anSeries: anSeries,
  getAnPeriod: function () { return anPeriod; },
  sanitizeWorkouts: (typeof sanitizeWorkouts === 'function') ? sanitizeWorkouts : null,
  sanitizeCardios: (typeof sanitizeCardios === 'function') ? sanitizeCardios : null,
  sanitizeHiitDays: (typeof sanitizeHiitDays === 'function') ? sanitizeHiitDays : null,
  sanitizeMeals: (typeof sanitizeMeals === 'function') ? sanitizeMeals : null,
  mealDayKcal: (typeof mealDayKcal === 'function') ? mealDayKcal : null,
  hiitSeconds: (typeof hiitSeconds === 'function') ? hiitSeconds : null,
  sanitizeDayPpl: (typeof sanitizeDayPpl === 'function') ? sanitizeDayPpl : null,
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
  anSummaryHtml: anSummaryHtml, partSetsHtml: partSetsHtml, recoveryHtml: recoveryHtml, renderTop: renderTop, renderHome: renderHome, renderMenuSummary: renderMenuSummary,
  applyRename: applyRename,
  bodyCalc: bodyCalc, weeklyAvgWeight: weeklyAvgWeight, bodyAdjustCalc: bodyAdjustCalc, aiReport: aiReport, aiBody: aiBody, aiConfidence: aiConfidence, gorillaWord: gorillaWord, plateauEx: plateauEx, gorillaHeads: gorillaHeads, trendWord: trendWord, snapData: snapData, buildBackupData: (typeof buildBackupData === 'function') ? buildBackupData : null, usageWarn: usageWarn, KCAL_PER_MIN: typeof KCAL_PER_MIN !== 'undefined' ? KCAL_PER_MIN : null,
  sanitizeBody: (typeof sanitizeBody === 'function') ? sanitizeBody : null,
  sanitizeWeightLog: (typeof sanitizeWeightLog === 'function') ? sanitizeWeightLog : null,
  data: function () { return { workouts: workouts, cardios: cardios, dayPplMap: dayPplMap, goalsData: goalsData, muscleData: muscleData, bodyData: bodyData, weightData: weightData }; },
  swap: function (fx) {
    const keep = { w: workouts, c: cardios, p: dayPplMap, g: goalsData, m: muscleData, b: bodyData, wt: weightData };
    workouts = fx.workouts || []; cardios = fx.cardios || []; dayPplMap = fx.dayPplMap || {}; goalsData = fx.goalsData || {};
    if (fx.muscleData !== undefined) muscleData = fx.muscleData;
    if (fx.bodyData !== undefined) bodyData = fx.bodyData;
    if (fx.weightData !== undefined) weightData = fx.weightData;
    return keep;
  },
  restore: function (keep) {
    workouts = keep.w; cardios = keep.c; dayPplMap = keep.p; goalsData = keep.g;
    if (keep.m !== undefined) muscleData = keep.m;
    if (keep.b !== undefined) bodyData = keep.b;
    if (keep.wt !== undefined) weightData = keep.wt;
  }
};

/* 起動：1手順ずつ実行し、要素が無いなどで1つ失敗しても後続の初期化を止めない
   （保存済みテーマを適用 → 履歴・有酸素・ホームを showTab で1回ずつ描く） */
function step(fn) { try { fn(); } catch (e) { console.log(e); } }
step(() => { if (layerFlagged()) history.replaceState(null, ''); }); /* 再読み込みで残った重なり用の履歴状態を消す */
step(() => applyTheme(getTheme()));
step(() => enterTop()); /* 起動はトップページ（カレンダー＋入口）。筋トレ側は入ったときに描く */
step(() => { ensureDailySnapshot(); requestPersist(); paintSnapshots(); }); /* その日のスナップショット作成と永続化の要求 */
step(() => fitTimer(true));
step(() => { if (storageWarn) window.alert('保存データの一部を読み込めませんでした。バックアップから復元してください。', 7000); });
})();

/* ================= 食品候補（food試作の検索を食事フォームへ、2026-12-07） =================
   ・食品名を打つと候補を出すだけの補助。選ばなければ手入力が従来通り使える（手入力は無改造）
   ・候補タップで食品名とPFC（グラム換算）が既存の欄に入る。グラム変更で再換算、PFCを手直しすると連動は切れる
   ・データは foods-data.js（window.PPLFoodData、成分表から整理した465件） */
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
function mcRenderCand(list){
  const el = document.getElementById('mealCand');
  if (!el) return;
  el.innerHTML = '';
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
    mcRenderCand(mcSearch(q).slice(0, 40));
  } else if (t.id === 'mealG'){
    if (mcLinked) mcFill();
  } else if (t.id === 'mealP' || t.id === 'mealF' || t.id === 'mealC'){
    if (mcLinked) mcLinked = false; /* PFCを手直ししたら連動を切る（手で入れた値を守る） */
  }
});
(function mcStyle(){
  const st = document.createElement('style');
  st.textContent =
    '#mealCand{margin:2px 0 4px;}' +
    '.mc-flat,.mc-phead{display:flex;align-items:center;gap:8px;width:100%;background:rgba(255,255,255,.03);border:1px solid #2a2a2c;border-radius:6px;color:#ece8dd;font-size:14px;text-align:left;padding:10px 12px;margin-bottom:6px;cursor:pointer;}' +
    '.mc-parent{border:1px solid #2a2a2c;border-radius:6px;margin-bottom:6px;overflow:hidden;background:rgba(255,255,255,.02);}' +
    '.mc-phead{border:none;margin:0;background:none;border-radius:0;}' +
    '.mc-nm{flex:1;min-width:0;}' +
    '.mc-chev{color:#c9a96a;font-weight:700;transition:transform .2s;}' +
    '.mc-parent.open .mc-chev{transform:rotate(90deg);}' +
    '.mc-n{font-size:11px;color:#b8b2a2;border:1px solid #2a2a2c;border-radius:99px;padding:1px 7px;flex:none;}' +
    '.mc-st{flex:none;font-size:11px;color:#c9a96a;border:1px solid rgba(201,169,106,.5);border-radius:99px;padding:1px 7px;}' +
    '.mc-pfc{margin-left:auto;font-size:11px;color:#b8b2a2;flex:none;}' +
    '.mc-child{display:flex;align-items:center;gap:8px;width:100%;background:none;border:none;border-top:1px solid #2a2a2c;color:#ece8dd;font-size:14px;text-align:left;padding:10px 12px 10px 20px;cursor:pointer;}' +
    '.mc-chip{flex:none;font-size:12px;font-weight:700;color:#c9a96a;width:64px;}' +
    '.mc-chip.wide{width:auto;}';
  document.head.appendChild(st);
})();
