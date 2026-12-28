/* extras-analysis.js：編集・分析、プロフィール、実績、ローカル分析
   旧extras.jsをv445で8分割したもの。読み込み順（index.htmlの並び）を変えないこと。
   全ファイルで同じ全体スコープを共有するので、新しい宣言名は既存とぶつからないかgrepで確認すること。 */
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
/* 日付ごとの総負荷（Other の日も含む） */
function volByDay() {
  const m = {};
  workouts.forEach(w => { m[w.dateStr] = (m[w.dateStr] || 0) + w.setList.reduce((a, s) => a + effWeight(s, w.name, w.dateStr) * (s.reps || 0), 0); });
  return m;
}
/* 見る分割の「時代」：日タイプ単位のまとめ（trainIn 系と部位別セット数）は、その分割が有効になった日（anchor）以降の記録だけを数える。
   過去の共通 OTHER も、別の分割の時代の記録はその分割のまとめに出さない。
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
    const mapped = all ? pplOf(d) : typeForSplit(pplOf(d), viewSplitId);
    const t = r.by[mapped] ? mapped : 'OTHER';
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
window.cardioKcalPerMin = cardioKcalPerMin; /* v445分割で宣言側へ移動（旧extras.js 360行目） */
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
/* 指定した月数（当月を含む）の月別：トレ実施日数・有酸素の合計分・総負荷量（全記録の1日あたり合計 実効重量 × reps を月ごとに合算） */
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
/* 部位ごとのセット数（目安との比較つき。週間は目安10〜20／物差し25、月間は目安40〜80／物差し100：月間もゲージ＋ラベルを付けて統一。行を 部位名／セット数＋ラベル／ゲージ の3段に組み替え、ラベルはまとめの差分チップ（.an-bd）と同物に。負荷量は週間・月間とも出さない）。Otherは目安の対象外なので出さない */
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
   セット負荷は実効重量（v537：★登録済み種目はその日の体重込み。体重記録が始まる前の日は加重分だけ）。
   対応の無い種目はどの部位にも入れない（未分類の知らせは muscleAgg 側が担う）。内部値は丸めず、表示時に nf() で丸める */
function muscleVolAgg(test) {
  const tot = {};
  MUSCLES.forEach(m => { tot[m.id] = 0; });
  workouts.forEach(w => {
    if (!test(w.dateStr)) return;
    const mp = muscleData[w.name.trim()];
    if (!mp) return;
    (w.setList || []).forEach(s => {
      const v = effWeight(s, w.name, w.dateStr) * (s.reps || 0);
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
   その28日以上前で一番新しい記録の推定1RM（★種目は体重込み。推定1RMが出ない日は除外。軸の定義は aiMoves と同じ）を比べ、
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
   定義で部位リストが null の見出し（UL の Other）は「残りの部位全部」をこの関数で展開する */
/* 部位別ブロックの部位行（1行目＝部位名だけ、月間だけ2行目＝週平均＋4週前比＋傾向チップ（v398、v399で今月行の上へ）、次の行＝今週／今月＋セット数・ラベル（チップ）・負荷量・比率（チップ）、最後＝ゲージ。2行目の数字は17px（theme.css の .mus-grid .mv-row .dt-v）。月間もゲージ＋ラベルを付け、週間と見た目を統一。.mus-grid の中身だけ。未分類行は含まない） */
function muscleRowsHtml(agg, volAgg, prevVolAgg) {
  const wkMode = anPeriod !== 'month';
  /* 目安と物差し：週間は 10〜20／25満タン、月間は 40〜80／100満タン（目安帯はどちらも 40%〜80% の位置） */
  const lo = wkMode ? 10 : 40, hi = wkMode ? 20 : 80, scale = wkMode ? 25 : 100;
  /* 月間の週平均行用：直近28日（今日含む）の有効セット数。週間では計算しない */
  const agg28 = wkMode ? null : muscleAgg(d => d >= shiftDate(dstr(new Date()), -27) && d <= dstr(new Date()));
  let h = '';
  viewDef().musGroups.forEach(g => {
    /* 部位リストが null の見出し（Other）は「他の見出しに入らない残りの部位全部」（MUSCLES の順）。固定リストにすると、定義から漏れた部位がブロックから消えてしまうため */
    let mids = g[1];
    if (!mids) {
      const used = new Set();
      viewDef().musGroups.forEach(x => { if (x[1]) x[1].forEach(id => used.add(id)); });
      mids = MUSCLES.map(m => m.id).filter(id => !used.has(id));
    }
    if (!mids.length) return; /* 展開後に部位が0件の見出しはブロックごと出さない（FB の Other は FULL が全部位を含むため残りが無い） */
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
   負荷0の日も含める。負荷量は muscleVolAgg と同じ配分係数で按分する。sets は負荷0判定に使う */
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
    sets.forEach(s => { e.vol += effWeight(s, w.name, w.dateStr) * (s.reps || 0) * coef; });
  });
  return Object.keys(per).sort().map(d => ({ d: d, vol: Math.round(per[d].vol), sets: per[d].sets }));
}
/* 分割グループ（PUSH等）の今月の実施日ごとの総負荷量（古い順）。その日タイプの記録日の全種目の Σ 実効重量 × reps */
function partSessionVolSeries(t) {
  const ym = anRanges().ym, per = {};
  workouts.forEach(w => {
    if (w.dateStr.slice(0, 7) !== ym) return;
    if (!typeMatchesSplitDay(pplOf(w.dateStr), t, viewSplitId)) return;
    per[w.dateStr] = (per[w.dateStr] || 0) + (w.setList || []).reduce((a, s) => a + effWeight(s, w.name, w.dateStr) * (s.reps || 0), 0);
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
  if (s.length && v.every(x => x === 0) && s.some(x => x.sets > 0)) return '<div class="hm-sub">この部位の負荷量は0です</div>'; /* ★で体重未記録／未登録0kgのどちらでも嘘にならない言い方（v537） */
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
    if (bx && !bx.hidden && bx !== box) accAnim(bx, false, null, () => { bx.hidden = true; bx.innerHTML = ''; });
    else if (bx && bx !== box) { bx.hidden = true; bx.innerHTML = ''; }
    w2.classList.remove('mus-open');
    const bt = w2.querySelector('button[data-an="musgraph"]');
    if (bt) bt.setAttribute('aria-expanded', 'false');
  });
  musOpen = null;
  if (wasOpen) { accAnim(box, false, null, () => { box.hidden = true; box.innerHTML = ''; }); return; }
  box.innerHTML = b.dataset.kind === 'grp' ? grpGraphHtml(b.dataset.mid) : musGraphHtml(b.dataset.mid);
  accAnim(box, true, () => { box.hidden = false; }, null);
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
  ws.forEach(w => w.setList.forEach(s => { vol += effWeight(s, w.name, w.dateStr) * (s.reps || 0); }));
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
      const v = metric(sets, n, d);
      rm = Math.max(rm, est1RM(sets, n, d));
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
  ws.forEach(w => w.setList.forEach(s => { vol += effWeight(s, w.name, w.dateStr) * (s.reps || 0); }));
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
    items.forEach(w => w.setList.forEach(s => { vol += effWeight(s, w.name, w.dateStr) * (s.reps || 0); setN++; }));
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
  ws.forEach(w => { vol += w.setList.reduce((s, x) => s + effWeight(x, w.name, w.dateStr) * (x.reps || 0), 0); volPairs.push([w.dateStr, vol]); });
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
      const v = metric(byName[n][d], n, d);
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
/* 種目の動き（v526）：傾向判定だけを最大5件。目標達成・デビュー・空きの行は出さない。
   判定軸はホームと統一：推定1RM（★種目は体重込み。推定1RMが出ない日は除外）。成長率は前回比 */
function aiMoves() {
  const B = { plat: [], hot: [], up: [], down: [], flat: [] };
  const names = [...new Set(workouts.map(w => w.name.trim()).filter(Boolean))];
  names.forEach(name => {
    const s = seriesAll(name);
    if (!s.length) return;
    const useRm = s.some(x => x.rm > 0);
    const vs = useRm ? s.filter(x => x.rm > 0) : s;
    const tr = trendOf(vs.map(x => useRm ? x.rm : x.v));
    if (!tr) return;
    const lastV = vs[vs.length - 1];
    const repsSum = workouts.filter(w => w.name.trim() === name && w.dateStr === lastV.d).reduce((a, w) => a + (w.setList || []).reduce((b, x) => b + (x.reps || 0), 0), 0);
    const valTxt = useRm ? '推定1RM ' + fmtKg(lastV.rm) + 'kg' : '総回数 ' + repsSum + '回';
    let growth = '';
    if (vs.length > 1) {
      const lv = useRm ? lastV.rm : lastV.v;
      const bv = useRm ? vs[vs.length - 2].rm : vs[vs.length - 2].v;
      if (bv > 0 && lv > 0) { const pct = (lv - bv) / bv * 100; growth = '（前回比 ' + (pct >= 0 ? '+' : '−') + Math.abs(pct).toFixed(1) + '%）'; }
    }
    if (tr.cls === 'plat') B.plat.push(escapeHtml(name) + '：プラトー。' + valTxt + 'が直近3回横ばい');
    else if (tr.cls === 'hot') B.hot.push(escapeHtml(name) + '：上昇傾向。' + valTxt + growth);
    else if (tr.cls === 'up') B.up.push(escapeHtml(name) + '：上昇傾向。' + valTxt + growth);
    else if (tr.cls === 'down') B.down.push(escapeHtml(name) + '：下降傾向。' + valTxt + growth);
    else if (tr.cls === 'flat') B.flat.push(escapeHtml(name) + '：横ばい。' + valTxt + '（変化なし）');
  });
  const lines = [...B.plat, ...B.hot, ...B.up, ...B.down, ...B.flat].slice(0, 5);
  return lines.length ? lines : ['傾向を判定できる種目がまだありません。'];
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
        /* 判定は入力重量＋回数のまま（体重の上下だけで検知が消えない）。表示重量だけ実効重量（v537） */
        const ss = byName[n][a[2]]; const mwIn = Math.max(...ss.map(x => x.weight || 0));
        const rp = Math.max(...ss.filter(x => (x.weight || 0) === mwIn).map(x => x.reps || 0));
        return { name: n, mw: effWeight({ weight: mwIn }, n, a[2]), rp };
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
/* 直近4週の結論（v513リコンプ検知→v514で常時表示に拡張）：直近4週を前半2週・後半2週に分け、
   体重平均の変化と総負荷量（1週あたり平均）の変化を比べる。記録条件を満たせば兆候の有無によらず出す。
   結論は体重（増+0.5kg超／横ばい±0.5kg／減-0.5kg未満）×負荷（増+3%超／変化なし±3%以内／減-3%未満）の9パターン。
   リコンプ兆候は従来判定（体重横ばいか緩やかな減り-1.5〜-0.5kgで総負荷+3%以上。ちょうど+3%でも兆候を出す）。
   目標の一言は方向だけ（ペース判定なし）。目標未設定・不正値は出さず、リコンプ設定で兆候ありの時は重なるので付けない。
   後半のトレ日数が前半より2日以上少ない時、前半・後半それぞれ体重記録3件未満またはトレ日数2日未満の時、
   前半の総負荷が0の時は出さない。推定1RMは使わない。断定しない文言にする。
   v518：28日は今日を除いて昨日までで判定する（今日はまだ終わっていない日なので材料に入れない）。
   昨日までの窓で条件を外れたら終了日を遡り、直近7日以内で最後に出せた結論を出しっぱなしにする */
function recompCalc(endDate) {
  const today = endDate || shiftDate(dstr(new Date()), -1);
  const d0 = shiftDate(today, -27), d1 = shiftDate(today, -14), d2 = shiftDate(today, -13);
  const inF = d => d >= d0 && d <= d1, inB = d => d >= d2 && d <= today;
  const wF = (weightData || []).filter(x => inF(x.d) && x.kg > 0), wB = (weightData || []).filter(x => inB(x.d) && x.kg > 0);
  const vol = volByDay();
  const daysF = new Set(), daysB = new Set();
  let volF = 0, volB = 0;
  workouts.forEach(w => {
    if (inF(w.dateStr)) daysF.add(w.dateStr);
    else if (inB(w.dateStr)) daysB.add(w.dateStr);
  });
  /* volByDay は日合計なので、総負荷は日単位で足す */
  Object.keys(vol).forEach(d => { if (inF(d)) volF += vol[d]; else if (inB(d)) volB += vol[d]; });
  const avg = a => a.reduce((s, x) => s + x.kg, 0) / a.length;
  const r = { end: today, wN1: wF.length, wN2: wB.length, days1: daysF.size, days2: daysB.size,
    w1: wF.length ? avg(wF) : null, w2: wB.length ? avg(wB) : null,
    vol1: volF / 2, vol2: volB / 2, ok: false, hit: false, kind: null, dw: null, pct: null };
  if (r.wN1 < 3 || r.wN2 < 3 || r.days1 < 2 || r.days2 < 2) return r;
  if (r.days2 <= r.days1 - 2) return r;
  if (!(r.vol1 > 0)) return r;
  r.ok = true;
  r.dw = r.w2 - r.w1;
  r.pct = (r.vol2 - r.vol1) / r.vol1 * 100;
  const eps = 1e-9;
  if (r.pct >= 3 - eps) {
    if (r.dw >= -0.5 - eps && r.dw <= 0.5 + eps) { r.hit = true; r.kind = 'flat'; }
    else if (r.dw >= -1.5 - eps && r.dw < -0.5 - eps) { r.hit = true; r.kind = 'down'; }
  }
  return r;
}
/* 結論の材料（v518）：昨日までの窓を優先し、外れたら終了日を1日ずつ遡って
   直近7日以内（昨日〜7日前）で最後に出せたものを返す。どれも出せなければ昨日の窓（理由表示用） */
function recompCalcLatest() {
  const today = dstr(new Date());
  let first = null;
  for (let i = 1; i <= 7; i++) {
    const r = recompCalc(shiftDate(today, -i));
    if (!first) first = r;
    if (r.ok) return r;
  }
  return first;
}
/* 結論が出せない理由（v518）：外れた条件を数字でまとめて1文にする */
function recompReasonLine(r) {
  const parts = [];
  if (r.wN1 < 3 || r.wN2 < 3) parts.push('体重記録は前半' + r.wN1 + '件・後半' + r.wN2 + '件（各3件以上必要）');
  if (r.days1 < 2 || r.days2 < 2) parts.push('トレ日数は前半' + r.days1 + '日・後半' + r.days2 + '日（各2日以上必要）');
  else if (r.days2 <= r.days1 - 2) parts.push('後半のトレ日数は' + r.days2 + '日で、前半の' + r.days1 + '日より2日以上少ないこと');
  if (!(r.vol1 > 0)) parts.push('前半の総負荷は0であること');
  if (!parts.length) return '材料が足りないため、結論は出せません。';
  return parts.join('、') + 'ため、結論は出せません。';
}
/* 停滞の切り分け（v515）：総負荷が横ばい・低下（+3%以下）の時だけ、結論段落と根拠段落の間に
   疲労・kcal（食べ不足／行き過ぎ）・刺激不足の3候補を点数順（各0〜4点、同点は疲労＞kcal＞刺激不足）に並べる。
   判定は絶対基準＋前半2週との比較の両方。点数そのものは文に出さず、基準はヘルプに書く。
   材料不足の候補は順位に入れず理由を明記し、判定できる候補が1つだけなら順位を付けない。
   大筋群は胸・背中・脚・肩腕の固定4つ（16部位は裏の集計だけ、刺激不足の根拠に使う）。因果は断定しない。
   v519：点数計算（plateauCands）を切り分け表示と「今週の舵取り」の両方から使う形に分けた。
   舵取りは負荷が伸びている時も同じ点数で判定し、切り分け末尾の「試すなら」は舵取り段落に吸収した。
   摂取平均はチートデイを除く（intakeAvgRecent と同じ数え方） */
const PLATEAU_GROUPS = [
  ['胸', ['chest', 'upperChest']],
  ['背中', ['lats', 'upperBack', 'erector']],
  ['脚', ['quads', 'hams', 'glutes', 'calves']],
  ['肩腕', ['deltFront', 'deltSide', 'deltRear', 'triceps', 'biceps', 'forearm']]
];
function plateauCands(r) {
  try {
    if (!r || !r.ok) return null;
    const today = r.end || shiftDate(dstr(new Date()), -1); /* 結論と同じ窓（v518：今日を除く・出しっぱなし時はその時点） */
    const d0 = shiftDate(today, -27), d1 = shiftDate(today, -14), d2 = shiftDate(today, -13), d7 = shiftDate(today, -6);
    const inF = d => d >= d0 && d <= d1, inB = d => d >= d2 && d <= today;
    const eps = 1e-9;
    const clamp4 = v => Math.max(0, Math.min(4, v));
    const cands = [];
    /* --- 疲労：睡眠平均の絶対基準＋前半比較＋疲労感「強い」の割合 --- */
    const slF = (typeof sleepData !== 'undefined' && Array.isArray(sleepData) ? sleepData : []).filter(x => x && inF(x.d) && x.h > 0);
    const slB = (typeof sleepData !== 'undefined' && Array.isArray(sleepData) ? sleepData : []).filter(x => x && inB(x.d) && x.h > 0);
    const slRecent = slB.filter(x => x.d >= d7).length;
    if (slB.length >= 5 && slRecent >= 2) {
      const avgB = slB.reduce((s, x) => s + x.h, 0) / slB.length;
      const avgF = slF.length >= 5 ? slF.reduce((s, x) => s + x.h, 0) / slF.length : null;
      let score = avgB >= 7 - eps ? 0 : avgB >= 6.5 - eps ? 1 : avgB >= 6 - eps ? 2 : 3;
      const worsened = avgF !== null && avgB <= avgF - 0.5 + eps;
      if (worsened) score += 1;
      else if (avgF !== null && avgB >= avgF + 0.5 - eps) score -= 1;
      const ftB = (typeof fatigueData !== 'undefined' && Array.isArray(fatigueData) ? fatigueData : []).filter(x => x && inB(x.d) && (x.f === 0 || x.f === 1 || x.f === 2));
      const strongN = ftB.filter(x => x.f === 2).length;
      const strongRatio = ftB.length >= 5 ? strongN / ftB.length : null;
      if (strongRatio !== null && strongRatio >= 0.3 - eps) score += 1;
      if (strongRatio !== null && strongRatio >= 0.5 - eps) score += 1;
      if (!worsened && (strongRatio === null || strongRatio < 0.3 - eps)) score = Math.min(score, 2);
      const h1 = v => (Math.round(v * 10) / 10).toFixed(1);
      let reason = '後半の睡眠平均' + h1(avgB) + '時間';
      if (avgF !== null) reason += '（前半' + h1(avgF) + '時間）';
      if (ftB.length >= 5) reason += '、疲労感「強い」は後半の記録' + ftB.length + '件中' + strongN + '件';
      else reason += '、疲労感の記録は少ないため睡眠だけで見ています';
      cands.push({ key: 'fatigue', name: '疲労', order: 0, score: clamp4(score), reason: reason,
        avgB: avgB, strongN: strongN, ftN: ftB.length,
        lightMain: avgB >= 6.5 - eps && strongRatio !== null && strongRatio >= 0.3 - eps });
    } else {
      cands.push({ key: 'fatigue', name: '疲労', order: 0, score: null, lacking: '疲労は睡眠記録が少ないため判定できません。' });
    }
    /* --- kcal：今日を除く摂取平均と目標kcalの差＋前半比較（部分記録日とチートデイは除外。v519） --- */
    const mealDays = (typeof mealStore !== 'undefined' && mealStore && mealStore.days) || {};
    const dayKcal = d => {
      if (typeof cheatDays !== 'undefined' && cheatDays && cheatDays[d]) return null; /* チートデイは普段の食べ方ではないので平均から外す */
      const ents = mealDays[d];
      if (!ents || !ents.length) return null;
      let kcal = 0;
      ents.forEach(e => (e.items || []).forEach(it => { kcal += Math.round(it.kcal || 0); }));
      return kcal;
    };
    const recF = [], recB = [];
    for (let i = 0; i < 14; i++) { const k = dayKcal(shiftDate(d0, i)); if (k !== null) recF.push(k); }
    for (let i = 1; i < 14; i++) { const k = dayKcal(shiftDate(d2, i)); if (k !== null) recB.push(k); } /* 後半13日。摂取平均（intakeAvgRecent）と同じ数え方にそろえる */
    const allRec = recF.concat(recB).slice().sort((a, b) => a - b);
    const median = allRec.length ? (allRec.length % 2 ? allRec[(allRec.length - 1) / 2]
      : (allRec[allRec.length / 2 - 1] + allRec[allRec.length / 2]) / 2) : 0;
    const valid = a => a.filter(k => k >= 800 && k >= median / 2);
    const vF = valid(recF), vB = valid(recB);
    const bc = (typeof bodyCalc === 'function') ? bodyCalc() : null;
    const target = bc && bc.kcal > 0 ? bc.kcal : null;
    if (vB.length >= 7 && target !== null) {
      const avgB = vB.reduce((s, k) => s + k, 0) / vB.length;
      const diffB = avgB - target;
      const diffF = vF.length >= 7 ? vF.reduce((s, k) => s + k, 0) / vF.length - target : null;
      /* 行き過ぎ（v519）：不足と対称の基準。ただし体重の動きが「もっと食べる必要がある」状態では点にしない。
         減量は体重横ばい・増、リコンプは体重増、増量は体重増かつ負荷横ばい・低下の時だけ。目標未設定は判定しない */
      const goal = (typeof bodyData !== 'undefined' && bodyData) ? bodyData.goal : null;
      const overOk = (goal === 'cut' && r.dw >= -0.5 - eps) || (goal === 'recomp' && r.dw > 0.5 + eps) ||
        (goal === 'bulk' && r.dw > 0.5 + eps && r.pct <= 3 + eps);
      let score = 0, dir = null;
      if (diffB < -100 - eps) {
        dir = 'under';
        score = diffB >= -250 - eps ? 1 : diffB >= -400 - eps ? 2 : 3;
        if (diffF !== null) {
          if (diffB <= diffF - 100 + eps) score += 1;
          else if (diffB >= diffF + 100 - eps) score -= 1;
        }
      } else if (diffB > 100 + eps && overOk) {
        dir = 'over';
        score = diffB <= 250 + eps ? 1 : diffB <= 400 + eps ? 2 : 3;
        if (diffF !== null) {
          if (diffB >= diffF + 100 - eps) score += 1;
          else if (diffB <= diffF - 100 + eps) score -= 1;
        }
      }
      const dR = Math.round(diffB);
      const reason = '摂取平均は目標' + (dR > 0 ? '＋' + nf(dR) : dR < 0 ? '−' + nf(-dR) : '±0') + 'kcal（平均' +
        nf(Math.round(avgB)) + 'kcal・目標' + nf(Math.round(target)) + 'kcal）';
      cands.push({ key: 'food', name: dir === 'over' ? 'kcalの行き過ぎ' : '食べ不足', order: 1,
        score: clamp4(score), reason: reason, dir: dir, diffB: diffB });
    } else {
      cands.push({ key: 'food', name: '食べ不足', order: 1, score: null,
        lacking: target === null && vB.length >= 7 ? '食べ不足は目標kcalが出せないため判定できません。'
          : '食べ不足は食事記録が少ないため判定できません。' });
    }
    /* --- 刺激不足：週あたり総セット数の変化＋減った大筋群（部位対応率70%以上だけ） --- */
    let setsF = 0, setsB = 0, mappedB = 0;
    workouts.forEach(w => {
      const n = (w.setList || []).length;
      if (inF(w.dateStr)) setsF += n;
      else if (inB(w.dateStr)) { setsB += n; if (muscleData[w.name.trim()]) mappedB += n; }
    });
    if (setsF > 0) {
      const wkF = setsF / 2, wkB = setsB / 2;
      const chg = (wkB - wkF) / wkF * 100;
      let score = chg <= -15 + eps ? 3 : chg <= -5 + eps ? 2 : chg <= 5 + eps ? 1 : 0;
      let dropped = [];
      if (setsB > 0 && mappedB / setsB >= 0.7 - eps) {
        const aggF = muscleAgg(inF).tot, aggB = muscleAgg(inB).tot;
        PLATEAU_GROUPS.forEach(g => {
          const gF = g[1].reduce((s, id) => s + (aggF[id] || 0), 0) / 2;
          const gB = g[1].reduce((s, id) => s + (aggB[id] || 0), 0) / 2;
          /* 量の守り（v519）：大筋群内のどれか1部位でも後半が週20セット以上（部位別目安10〜20の上限超え）なら
             「セットを増やす」とは言わない対象として印を付ける */
          const overCap = g[1].some(id => (aggB[id] || 0) / 2 >= 20 - eps);
          if (gF >= 5 - eps && gB <= gF * 0.8 + eps) dropped.push({ name: g[0], chg: (gB - gF) / gF * 100, overCap: overCap });
        });
        dropped.sort((a, b) => a.chg - b.chg);
        dropped = dropped.slice(0, 2);
        if (dropped.length) score += 1;
      }
      const perSetUp = setsB > 0 && r.vol1 > 0 && (r.vol2 / setsB) >= (r.vol1 / setsF) * 1.1 - eps;
      if (setsB < setsF && perSetUp) score -= 1;
      const chgR = Math.round(chg);
      let reason = '週あたりセット数は前半' + (Math.round(wkF * 10) / 10) + 'セット→後半' + (Math.round(wkB * 10) / 10) +
        'セット（' + (chgR > 0 ? '＋' + chgR : chgR < 0 ? '−' + (-chgR) : '±0') + '％）';
      if (dropped.length) reason += '、減った大筋群は' + dropped.map(g => g.name).join('・') + 'です';
      if (setsB < setsF && perSetUp) reason += '、1セットあたりの負荷は上がっています';
      cands.push({ key: 'stimulus', name: '刺激不足', order: 2, score: clamp4(score), reason: reason,
        dropped: dropped, wkF: wkF, wkB: wkB });
    } else {
      cands.push({ key: 'stimulus', name: '刺激不足', order: 2, score: null, wkB: setsB / 2,
        lacking: '刺激不足はトレーニング記録が少ないため判定できません。' });
    }
    return cands;
  } catch (e) { return null; }
}
/* 切り分け段落（v515、v519で試すならを舵取りへ吸収、v526で順位のみに）：
   総負荷が横ばい・低下の時だけ順位を出す。根拠の数字は根拠4つに出す */
function plateauBreakdown(r, cands) {
  if (!r || !r.ok || r.pct > 3 + 1e-9 || !cands) return '';
  const avail = cands.filter(c => c.score !== null).sort((a, b) => b.score - a.score || a.order - b.order);
  const lacking = cands.filter(c => c.score === null).sort((a, b) => a.order - b.order).map(c => c.lacking).join('');
  if (!avail.length) return '停滞の切り分けは、材料不足のため順位は付けられません。' + lacking;
  if (avail.length === 1) {
    return '停滞の切り分けは、材料不足のため順位は付けられません。判定できるのは' + avail[0].name +
      'だけです。' + lacking;
  }
  const ranked = avail.map((c, i) => (i + 1) + '位 ' + c.name).join('、');
  return '停滞の切り分けは、' + ranked + 'です。' + lacking;
}
/* 今週の舵取り（v519、ロードマップ1位＋4位「増やすか休むか」吸収）：切り分けと同じ3候補の点数から
   今週の優先を1段落で言う。3点以上は強く、2点は維持の添えに弱く、1点以下は維持。
   結論パターンが悪い形（体重増・負荷減／体重減・負荷減／体重横ばい・負荷減）の時は維持と言わず
   パターンで優先を決める。理由の数字は根拠4つに出るため、舵取り文には添えない（v526）。
   負荷量の守り：目安上限超えの大筋群は増やさせない、週あたり総セット数が20未満の時は負荷量を落とさせず
   次回を軽めに止める、刺激優先でも疲労2点以上なら負荷量を増やさせない */
function steeringLine(r, cands, hasBd) {
  try {
    if (!r || !r.ok || !cands) return '';
    const eps = 1e-9;
    const wDir = r.dw > 0.5 + eps ? 'up' : (r.dw < -0.5 - eps ? 'down' : 'flat');
    const pDir = r.pct > 3 + eps ? 'up' : (r.pct < -3 - eps ? 'down' : 'flat');
    const avail = cands.filter(c => c.score !== null).sort((a, b) => b.score - a.score || a.order - b.order);
    const lackingN = cands.filter(c => c.score === null).length;
    const top = avail.length ? avail[0] : null;
    const stim = cands.find(c => c.key === 'stimulus');
    const wkB = stim && typeof stim.wkB === 'number' ? stim.wkB : 0;
    const fatigue = cands.find(c => c.key === 'fatigue');
    const fatigueScore = fatigue && fatigue.score !== null ? fatigue.score : 0;
    const strongText = c => {
      const lead = '今週の舵取りは、' + (pDir === 'up' ? '負荷は伸びていますが、' : '');
      if (c.key === 'fatigue') {
        if (c.lightMain) return lead + (wkB >= 20 - eps ? '負荷量を少し落とすことです' : '次回を軽めにすることです') + '。';
        return lead + 'まず睡眠を戻すことです' + '。' +
          (wkB >= 20 - eps ? '負荷量は少し落として大丈夫です。' : '次回を軽めにすると大丈夫です。');
      }
      if (c.key === 'food') return lead + (c.dir === 'over' ? 'kcalを目標に戻すことです' : '目標まで食べることです') +
        '。負荷量は維持で大丈夫です。';
      const usable = (c.dropped || []).filter(g => !g.overCap);
      if (usable.length && fatigueScore < 2) return lead + usable.map(g => g.name).join('か') +
        'のセットを少し増やすことです' + '。kcalは維持で大丈夫です。';
      return lead + '重さか回数のどちらかを少し上げることです' + '。kcalは維持で大丈夫です。';
    };
    if (top && top.score >= 3) return strongText(top);
    /* 悪い結論パターンでは維持と言わない（候補が弱い時。強い候補がある時はそちらが優先） */
    if (pDir === 'down' && wDir === 'up') return '今週の舵取りは、kcalを目標に戻すことです。負荷量は維持で大丈夫です。';
    if (pDir === 'down' && wDir === 'down') return '今週の舵取りは、目標まで食べることです。負荷量は維持で大丈夫です。';
    if (pDir === 'down' && wDir === 'flat') return '今週の舵取りは、負荷を戻すことです。負荷量は維持で大丈夫です。';
    if (top && top.score === 2) {
      const worry = top.key === 'fatigue' ? (top.lightMain ? '疲労感' : '睡眠')
        : top.key === 'food' ? top.name : '刺激不足';
      return '今週の舵取りは、このまま維持で大丈夫です。気になる所は' + worry + 'です' + '。';
    }
    if (lackingN > 0) return '今週の舵取りは、判定できる範囲では、このまま維持です。';
    return '今週の舵取りは、このまま維持です。';
  } catch (e) { return ''; }
}
/* PFCの配分（v531）：舵取りが「目標まで食べる」「kcalを目標に戻す」の時だけ、結論に
   不足（超過）しているPFC全部と不足（超過）グラム、半分まで寄せた1日の合計グラムを出す。集計は根拠のPFC達成率と同じ（完全日だけ・チートデイ除外・
   後半5日以上）。根拠は事実（平均グラムと目標グラム）、結論は配分、と分ける */
function pfcAllocLine(r, steer) {
  try {
    const dir = steer.includes('目標まで食べることです') ? 'under'
      : steer.includes('kcalを目標に戻すことです') ? 'over' : null;
    if (!dir || !r || !r.ok) return '';
    const bc = (typeof bodyCalc === 'function') ? bodyCalc() : null;
    if (!bc || !(bc.pG > 0) || !(bc.fG > 0) || !(bc.cG > 0)) return '';
    const w = aiWindowOf(r);
    let n = 0, p = 0, f = 0, c = 0;
    for (let i = 0; i < 14; i++) {
      const d = shiftDate(w.d2, i);
      if (typeof cheatDays !== 'undefined' && cheatDays && cheatDays[d]) continue;
      if (!mealEntriesOn(d).length) continue;
      const s = mealDayPfc(d);
      if (s.complete) { n++; p += s.p; f += s.f; c += s.c; }
    }
    if (n < 5) return '';
    const nuts = [
      { name: 'タンパク質', avg: p / n, goal: bc.pG },
      { name: '脂質', avg: f / n, goal: bc.fG },
      { name: '炭水化物', avg: c / n, goal: bc.cG }
    ].map(x => Object.assign(x, { gap: dir === 'under' ? x.goal - x.avg : x.avg - x.goal,
      stage: Math.round((x.avg + x.goal) / 2) }))
      .filter(x => Math.round(x.gap) >= 1);
    if (!nuts.length) return '';
    const gapTxt = nuts.map(x => x.name + 'は約' + Math.round(x.gap) + 'g').join('、');
    const stageTxt = nuts.map(x => x.name + 'を合計' + x.stage + 'gまで').join('、');
    return gapTxt + (dir === 'under' ? '足りていません。まずは1日の' : '超えています。まずは1日の') +
      stageTxt + (dir === 'under' ? '増やしましょう。' : '減らしましょう。');
  } catch (e) { return ''; }
}
function recompLines(r0, cands0) {
  const r = r0 || recompCalcLatest();
  if (!r.ok) return [recompReasonLine(r)]; /* 7日遡っても出せない時は理由を出す（v518） */
  const eps = 1e-9;
  const wDir = r.dw > 0.5 + eps ? 'up' : (r.dw < -0.5 - eps ? 'down' : 'flat');
  const pDir = r.pct > 3 + eps ? 'up' : (r.pct < -3 - eps ? 'down' : 'flat');
  const dwR = Math.round(r.dw * 10) / 10, pctR = Math.round(r.pct);
  const dwTxt = dwR === 0 ? '±0.0kg' : (dwR > 0 ? '＋' : '−') + Math.abs(dwR).toFixed(1) + 'kg';
  const pctTxt = pctR === 0 ? '±0％' : (pctR > 0 ? '＋' : '−') + Math.abs(pctR) + '％';
  let concl;
  if (wDir === 'up' && pDir === 'up') concl = '増量が進んでいる兆候があります。';
  else if (wDir === 'up' && pDir === 'flat') concl = '体重は増えていますが、負荷は横ばいです。';
  else if (wDir === 'up') concl = '体重が増えて負荷が下がっています。脂肪が増えている可能性があります。';
  else if (wDir === 'flat' && (pDir === 'up' || r.hit)) concl = 'リコンプの兆候があります。';
  else if (wDir === 'flat' && pDir === 'flat') concl = '体重も負荷も横ばいです。';
  else if (wDir === 'flat') concl = '体重は横ばいで、負荷が下がっています。';
  else if (pDir === 'up') concl = '減量しながら負荷が上がっています。';
  else if (pDir === 'flat') concl = '減量が進んでいて、負荷は維持できています。';
  else concl = '体重と負荷が下がっています。筋肉も落ちている可能性があります。';
  /* 緩やかな減りで兆候ありの時は併記（ちょうど+3%で負荷「変化なし」の時も従来通り兆候を出す） */
  if (r.hit && wDir === 'down') concl += 'リコンプの兆候もあります。';
  /* 目標の一言（方向だけ）。身体データの目標設定 cut/bulk/recomp を読み、未設定・不正値は出さない */
  const goal = (typeof bodyData !== 'undefined' && bodyData) ? bodyData.goal : null;
  const goalLabel = { cut: '減量', bulk: '増量', recomp: 'リコンプ' }[goal];
  let goalLine = '';
  if (goalLabel && !(goal === 'recomp' && r.hit)) {
    if (goal === 'recomp') {
      goalLine = wDir === 'flat' ? 'リコンプの目標に沿った動きです。'
        : 'リコンプの目標に対して、体重は' + (wDir === 'up' ? '増えています。' : '減っています。');
    } else if ((goal === 'cut' && wDir === 'down') || (goal === 'bulk' && wDir === 'up')) {
      goalLine = goalLabel + 'の目標に沿った動きです。';
    } else if (wDir === 'flat') {
      goalLine = goalLabel + 'の目標に対して、体重は横ばいです。';
    } else {
      goalLine = goalLabel + 'の目標とは逆に、体重が' + (wDir === 'up' ? '増えています。' : '減っています。');
    }
  }
  /* 調整の1文（v517）：理由は結論にだけ。計算は実TDEEの根拠側で出す */
  const adjLine = (typeof targetAdjustLine === 'function') ? targetAdjustLine(r) : '';
  const head = '体重は' + dwTxt + '、総負荷は' + pctTxt + '。' + concl + goalLine + adjLine;
  const stale = r.end !== shiftDate(dstr(new Date()), -1); /* 出しっぱなしの時は時点の一言を残す（v518、v526で根拠段落から移した） */
  const cands = cands0 !== undefined ? cands0 : plateauCands(r);
  const bd = plateauBreakdown(r, cands);
  const steer = steeringLine(r, cands, !!bd);
  const lines = [head];
  if (bd) lines.push('', bd);
  if (steer) lines.push('', steer + pfcAllocLine(r, steer));
  if (stale) lines.push('', fmtD(r.end) + '時点の比較です。');
  return lines;
}
/* ===== 根拠4つ（v526）：結論と同じ窓（前半2週→後半2週）で、判定の材料を詳しく出す。
   判定一言は切り分け・舵取りと同じ plateauCands の点数と対応させる。結論が出せない時
   （点数が無い時）は判定一言を出さず、数字と不足理由だけ出す。数え方は切り分けと同一 ===== */
function aiPctTxt(chg) { const v = Math.round(chg); return v > 0 ? '＋' + v + '％' : v < 0 ? '−' + (-v) + '％' : '±0％'; }
function aiNum1(v) { return (Math.round(v * 10) / 10).toString(); }
function aiWindowOf(r) {
  const end = r.end || shiftDate(dstr(new Date()), -1);
  const d0 = shiftDate(end, -27), d1 = shiftDate(end, -14), d2 = shiftDate(end, -13);
  return { end: end, d0: d0, d1: d1, d2: d2,
    inF: d => d >= d0 && d <= d1, inB: d => d >= d2 && d <= end };
}
function aiCandOf(cands, key) { return cands ? (cands.find(c => c.key === key) || null) : null; }
function aiBasisTraining(r, cands) {
  try {
    const w = aiWindowOf(r);
    let setsF = 0, setsB = 0, mappedB = 0;
    workouts.forEach(x => {
      const n = (x.setList || []).length;
      if (w.inF(x.dateStr)) setsF += n;
      else if (w.inB(x.dateStr)) { setsB += n; if (muscleData[x.name.trim()]) mappedB += n; }
    });
    const wkF = setsF / 2, wkB = setsB / 2;
    const stim = aiCandOf(cands, 'stimulus');
    let judge = '';
    if (stim && stim.score !== null) {
      judge = stim.score <= 1 ? '刺激は足りています。' : stim.score === 2 ? '刺激はやや落ちています。' : '刺激が落ちています。';
    }
    const volPct = r.vol1 > 0 ? '（' + aiPctTxt((r.vol2 - r.vol1) / r.vol1 * 100) + '）' : '';
    const setPct = setsF > 0 ? '（' + aiPctTxt((wkB - wkF) / wkF * 100) + '）' : '';
    const line1 = judge + '総負荷は週平均' + nf(Math.round(r.vol1)) + 'kg→' + nf(Math.round(r.vol2)) + 'kg' + volPct +
      '、トレ日数は前半' + r.days1 + '日→後半' + r.days2 + '日、セット数は週平均' + aiNum1(wkF) + '→' + aiNum1(wkB) + setPct + 'です。';
    let line2;
    if (setsB === 0) {
      line2 = '大筋群の増減は、後半のトレーニング記録がないため出していません。';
    } else if (mappedB / setsB < 0.7 - 1e-9) {
      line2 = '効く部位が未設定の種目が多いため、大筋群の増減は出していません。';
    } else {
      const aggF = muscleAgg(w.inF).tot, aggB = muscleAgg(w.inB).tot;
      const parts = PLATEAU_GROUPS.map(g => {
        const gF = g[1].reduce((a, id) => a + (aggF[id] || 0), 0) / 2;
        const gB = g[1].reduce((a, id) => a + (aggB[id] || 0), 0) / 2;
        return g[0] + (gF > 0 ? aiPctTxt((gB - gF) / gF * 100) : '—');
      });
      line2 = '大筋群のセット数は、' + parts.join('・') + 'です。';
    }
    return [line1, line2];
  } catch (e) { return ['トレーニングの根拠は出せませんでした。']; }
}
function aiBasisBody(r, cands) {
  try {
    const w = aiWindowOf(r);
    const food = aiCandOf(cands, 'food');
    let judge = '';
    if (food && food.score !== null) {
      if (food.score <= 1) judge = '摂取は目標に沿っています。';
      else if (food.dir === 'over') judge = food.score === 2 ? '摂取がやや行き過ぎています。' : 'kcalの行き過ぎが一番大きい所です。';
      else judge = food.score === 2 ? '摂取がやや足りていません。' : '食べ不足が一番大きい所です。';
    }
    /* 体重平均：結論の材料と同一数字 */
    let weightTxt;
    if (r.w1 !== null && r.w2 !== null) {
      const dwR = Math.round((r.w2 - r.w1) * 10) / 10;
      const dwTxt = dwR === 0 ? '±0.0kg' : (dwR > 0 ? '＋' : '−') + Math.abs(dwR).toFixed(1) + 'kg';
      weightTxt = '体重平均は' + aiNum1(r.w1) + 'kg→' + aiNum1(r.w2) + 'kg（' + dwTxt + '、記録は前半' + r.wN1 + '件・後半' + r.wN2 + '件）。';
    } else if (r.w1 !== null || r.w2 !== null) {
      weightTxt = '体重平均は' + (r.w1 !== null ? '前半' + aiNum1(r.w1) + 'kg' : '後半' + aiNum1(r.w2) + 'kg') +
        'です（記録は前半' + r.wN1 + '件・後半' + r.wN2 + '件で、もう一方は記録が少ないため比較は出していません）。';
    } else {
      weightTxt = '体重記録が少ないため、体重平均は出していません（記録は前半' + r.wN1 + '件・後半' + r.wN2 + '件）。';
    }
    /* 摂取平均：切り分けと同一の数え方（チートデイ・部分記録日除外、後半は13日） */
    const mealDays = (typeof mealStore !== 'undefined' && mealStore && mealStore.days) || {};
    const dayKcal = d => {
      if (typeof cheatDays !== 'undefined' && cheatDays && cheatDays[d]) return null;
      const ents = mealDays[d];
      if (!ents || !ents.length) return null;
      let kcal = 0;
      ents.forEach(e => (e.items || []).forEach(it => { kcal += Math.round(it.kcal || 0); }));
      return kcal;
    };
    const recF = [], recB = [];
    for (let i = 0; i < 14; i++) { const k = dayKcal(shiftDate(w.d0, i)); if (k !== null) recF.push(k); }
    for (let i = 1; i < 14; i++) { const k = dayKcal(shiftDate(w.d2, i)); if (k !== null) recB.push(k); }
    const allRec = recF.concat(recB).slice().sort((a, b) => a - b);
    const median = allRec.length ? (allRec.length % 2 ? allRec[(allRec.length - 1) / 2]
      : (allRec[allRec.length / 2 - 1] + allRec[allRec.length / 2]) / 2) : 0;
    const valid = a => a.filter(k => k >= 800 && k >= median / 2);
    const vF = valid(recF), vB = valid(recB);
    const avgOf = a => a.reduce((x, k) => x + k, 0) / a.length;
    const bc = (typeof bodyCalc === 'function') ? bodyCalc() : null;
    const target = bc && bc.kcal > 0 ? bc.kcal : null;
    let intakeTxt, avgB = null;
    if (vB.length >= 7) {
      avgB = avgOf(vB);
      const front = vF.length >= 7 ? nf(Math.round(avgOf(vF))) + 'kcal→' : '';
      intakeTxt = '摂取平均は' + front + nf(Math.round(avgB)) + 'kcal';
      if (target !== null) {
        const diff = Math.round(avgB - target);
        intakeTxt += 'で、目標' + nf(Math.round(target)) + 'kcalを' +
          (diff === 0 ? 'ちょうど満たしています' : nf(Math.abs(diff)) + 'kcal' + (diff < 0 ? '下回っています' : '上回っています'));
      } else {
        intakeTxt += 'です（目標kcalが出せないため、目標との差は出していません）';
      }
      intakeTxt += '（後半の記録' + vB.length + '日）。';
    } else {
      intakeTxt = '食事記録が少ないため、摂取平均は出していません（後半の記録' + vB.length + '日）。';
    }
    /* PFC達成率：完全日だけ、チートデイ除外、完全日5日以上の側だけ出す */
    const pfcStat = dates => {
      let n = 0, p = 0, f = 0, c = 0;
      dates.forEach(d => {
        if (typeof cheatDays !== 'undefined' && cheatDays && cheatDays[d]) return;
        if (!mealEntriesOn(d).length) return;
        const s = mealDayPfc(d);
        if (s.complete) { n++; p += s.p; f += s.f; c += s.c; }
      });
      return { n: n, p: n ? p / n : 0, f: n ? f / n : 0, c: n ? c / n : 0 };
    };
    const datesF = [], datesB = [];
    for (let i = 0; i < 14; i++) datesF.push(shiftDate(w.d0, i));
    for (let i = 0; i < 14; i++) datesB.push(shiftDate(w.d2, i));
    const pfF = pfcStat(datesF), pfB = pfcStat(datesB);
    let pfcTxt;
    if (bc && bc.pG > 0 && bc.fG > 0 && bc.cG > 0 && (pfF.n >= 5 || pfB.n >= 5)) {
      const rate = (st, key, goal) => st.n >= 5 ? Math.round(st[key] / goal * 100) + '％' : '—';
      pfcTxt = 'PFCの達成率は、P' + rate(pfF, 'p', bc.pG) + '→' + rate(pfB, 'p', bc.pG) +
        '・F' + rate(pfF, 'f', bc.fG) + '→' + rate(pfB, 'f', bc.fG) +
        '・C' + rate(pfF, 'c', bc.cG) + '→' + rate(pfB, 'c', bc.cG) +
        (pfB.n >= 5 ? '（後半平均はP約' + Math.round(pfB.p) + 'g・F約' + Math.round(pfB.f) + 'g・C約' + Math.round(pfB.c) +
          'g、目標はP' + bc.pG + 'g・F' + bc.fG + 'g・C' + bc.cG + 'g。' : '（') +
        'PFCが全部そろった日は前半' + pfF.n + '日・後半' + pfB.n + '日）。';
    } else if (!bc) {
      pfcTxt = '目標PFCが出せないため、PFCの達成率は出していません。';
    } else {
      pfcTxt = 'PFCが全部そろった日が少ないため、PFCの達成率は出していません（前半' + pfF.n + '日・後半' + pfB.n + '日、各5日以上必要）。';
    }
    /* 実TDEEと摂取平均との差 */
    let tdeeTxt = '';
    try {
      const rt = (typeof realTdeeCalc === 'function') ? realTdeeCalc() : null;
      if (rt && rt.ok) {
        tdeeTxt = '実TDEEは約' + nf(rt.tdee) + 'kcal' +
          (avgB !== null ? 'で、摂取平均との差は' + nf(Math.abs(Math.round(rt.tdee - avgB))) + 'kcalです。' : 'です。');
      } else if (rt) {
        tdeeTxt = '実TDEEはまだ出せません（' + (rt.outOfRange ? '記録の確認が必要です' : (rt.missing || []).join('・')) + '）。';
      }
    } catch (e) { tdeeTxt = ''; }
    return [judge + weightTxt + intakeTxt, pfcTxt + tdeeTxt];
  } catch (e) { return ['身体・食事の根拠は出せませんでした。']; }
}
function aiBasisRecovery(r, cands) {
  try {
    const w = aiWindowOf(r);
    const sl = (typeof sleepData !== 'undefined' && Array.isArray(sleepData) ? sleepData : []).filter(x => x && x.h > 0);
    const slF = sl.filter(x => w.inF(x.d)), slB = sl.filter(x => w.inB(x.d));
    const avgOf = a => a.reduce((x, y) => x + y.h, 0) / a.length;
    const avgF = slF.length ? avgOf(slF) : null;
    const avgB = slB.length ? avgOf(slB) : null;
    const fatigue = aiCandOf(cands, 'fatigue');
    let judge = '';
    if (fatigue && fatigue.score !== null) {
      if (slF.length >= 5 && avgF !== null && avgB !== null && avgB >= avgF + 0.5 - 1e-9) judge = '回復は持ち直しています。';
      else judge = fatigue.score <= 1 ? '回復は問題ありません。' : fatigue.score === 2 ? '回復はやや落ちています。' : '回復が落ちています。';
    }
    const under6 = a => a.filter(x => x.h < 6).length;
    let sleepTxt;
    if (avgF !== null && avgB !== null) {
      sleepTxt = judge + '睡眠平均は' + aiNum1(avgF) + '時間→' + aiNum1(avgB) + '時間、6時間未満の日は前半' +
        under6(slF) + '日→後半' + under6(slB) + '日です（記録は前半' + slF.length + '件・後半' + slB.length + '件）。';
    } else if (avgB !== null) {
      sleepTxt = judge + '後半の睡眠平均は' + aiNum1(avgB) + '時間、6時間未満の日は後半' + under6(slB) +
        '日です（記録は前半' + slF.length + '件・後半' + slB.length + '件で、前半は記録が少ないため比較は出していません）。';
    } else if (avgF !== null) {
      sleepTxt = '前半の睡眠平均は' + aiNum1(avgF) + '時間です（記録は前半' + slF.length + '件・後半' + slB.length +
        '件で、後半は睡眠記録が少ないため比較は出していません）。';
    } else {
      sleepTxt = '睡眠記録がありません。';
    }
    const ft = (typeof fatigueData !== 'undefined' && Array.isArray(fatigueData) ? fatigueData : [])
      .filter(x => x && (x.f === 0 || x.f === 1 || x.f === 2));
    const ftF = ft.filter(x => w.inF(x.d)), ftB = ft.filter(x => w.inB(x.d));
    const strong = a => a.filter(x => x.f === 2).length;
    let ftTxt;
    if (ftF.length || ftB.length) {
      ftTxt = '疲労感「強い」は、前半の記録' + ftF.length + '件中' + strong(ftF) + '件→後半' + ftB.length + '件中' + strong(ftB) + '件です。';
    } else {
      ftTxt = '疲労感の記録がありません。';
    }
    return [sleepTxt, ftTxt];
  } catch (e) { return ['回復の根拠は出せませんでした。']; }
}
function aiReport(r0) {
  const r = r0 || recompCalcLatest();
  const cands = plateauCands(r);
  const noRecord = !workouts.length && !cardios.length && !hiitDays.length;
  const concl = noRecord
    ? ['まだ記録がありません。トレーニングか有酸素を記録すると、ここに分析が出ます。']
    : recompLines(r, cands);
  return [
    { t: '結論（直近4週）', lines: concl },
    { t: '根拠　トレーニング', lines: aiBasisTraining(r, cands) },
    { t: '根拠　種目の動き', lines: aiMoves() },
    { t: '根拠　身体・食事', lines: aiBasisBody(r, cands) },
    { t: '根拠　回復', lines: aiBasisRecovery(r, cands) }
  ];
}
/* ===== 相談文（v529） ===== */
/* 記録から相談文を端末内で組み立て、利用者がAIへ貼る。
   本体は画面の結論＋根拠4つの文をそのまま流用する（数字をずらさない）。
   名前・日付ごとの生記録・食品名は入れない。新しい保存はしない（自分で書く文も保存しない）。
   タップで即コピーにはせず、選択→全文プレビュー→コピー／共有の2段構えにする ===== */
const CONSULT_OPTS = [
  { id: 'next', name: '今週の一手', line: '変えることを1つだけ決める',
    q: '来週から変えるなら、何を1つだけ変えるのがいいですか。',
    focus: '重点は、来週変える1つを決めることです。' },
  { id: 'plateau', name: '停滞の原因', line: '疲労・食事・刺激のどれが怪しいか見る',
    q: '停滞の原因として、疲労・食事・刺激のどれが一番怪しいですか。',
    focus: '重点は、停滞の原因の見分けです。' },
  { id: 'food', name: '食事と体重', line: 'kcalの目標が合っているか見る',
    q: '今のkcal目標は、体重の動きと合っていますか。',
    focus: '重点は、kcal目標と体重の動きの合っているかです。' },
  { id: 'recovery', name: '回復と頻度', line: '休み方と回し方が合っているか見る',
    q: '休み方と回し方は、今の回復に合っていますか。',
    focus: '重点は、休み方と回し方が回復に合っているかです。' },
  { id: 'balance', name: '部位バランス', line: '弱い部位や偏りを見る',
    q: '部位の偏りや、弱い部位はありますか。',
    focus: '重点は、部位の偏りと弱い部位です。' },
  { id: 'custom', name: '自分で書く', line: '相談したいことを入力する',
    q: '', focus: '重点は、相談したいことに直接答えることです。' }
];
let consultFocusDepth = 0; /* 開いたダイアログの段数。閉じる時にフォーカスの戻し先を段数分戻す */
let consultBusy = false; /* コピー／共有の連打防止 */
function consultPlain(s) {
  /* 画面の文はHTML前提（種目名はescapeHtml済み）。相談文ではタグを外し、実体参照を戻す */
  return String(s).replace(/<[^>]*>/g, '')
    .replace(/&quot;/g, '"').replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
}
function consultRecIdOf(r) {
  try { return plateauBreakdown(r, plateauCands(r)) ? 'plateau' : 'next'; }
  catch (e) { return 'next'; }
}
function consultMissingText(r) {
  const w = aiWindowOf(r);
  const mealDays = (typeof mealStore !== 'undefined' && mealStore && mealStore.days) || {};
  let mealN = 0;
  for (let i = 0; i < 28; i++) {
    const ents = mealDays[shiftDate(w.d0, i)];
    if (ents && ents.length) mealN++;
  }
  const dayCount = (arr, ok) => new Set((Array.isArray(arr) ? arr : [])
    .filter(x => x && (w.inF(x.d) || w.inB(x.d))).filter(ok).map(x => x.d)).size;
  const sleepN = dayCount(typeof sleepData !== 'undefined' ? sleepData : [], x => x.h > 0);
  const fatigueN = dayCount(typeof fatigueData !== 'undefined' ? fatigueData : [],
    x => x.f === 0 || x.f === 1 || x.f === 2);
  return '食事の記録は28日中' + mealN + '日、睡眠は' + sleepN + '日、疲労感は' + fatigueN + '日です。' +
    '欠けた日は推測で埋めないでください。疲労感は回復の計算には入っていないため、記録として見てください。';
}
function consultTextBuild(optId, customQ) {
  const opt = CONSULT_OPTS.find(o => o.id === optId) || CONSULT_OPTS[0];
  const q = opt.id === 'custom' ? String(customQ || '').trim().slice(0, 200) : opt.q;
  const r = recompCalcLatest();
  const range = fmtD(shiftDate(r.end, -27)) + '〜' + fmtD(r.end);
  const goal = (typeof bodyData !== 'undefined' && bodyData) ? bodyData.goal : null;
  const goalLabel = { cut: '減量', bulk: '増量', recomp: 'リコンプ' }[goal] || '未設定';
  const body = aiReport(r).map(s =>
    '【' + (s.t === '結論（直近4週）' ? 'アプリの見立て（仮説です）' : s.t) + '】\n' +
    s.lines.map(consultPlain).join('\n').replace(/\n{3,}/g, '\n\n').trim()
  ).join('\n\n');
  return [
    '筋トレと食事の記録について相談です。記録アプリが直近4週分を要約したものです。',
    '【相談したいこと】\n' + q,
    '【目標と回し方】\n目標は' + goalLabel + '、分割は' + splitDef().name + 'です。期間は直近4週（' + range + '）で、前半2週→後半2週の比較です。' +
    '実TDEEは、昨日までの最大42日の摂取と体重の変化から逆算した目安です。記録が薄い時は維持カロリー推定に少し寄せています。',
    body,
    '【記録が欠けている所】\n' + consultMissingText(r),
    '【答え方の指示】\n' +
      '・事実と仮説を分けてください\n' +
      '・根拠にした数字を引用してください\n' +
      '・アプリの見立てを鵜呑みにせず、数字と合っているか確かめてください\n' +
      '・変えることは1つだけに絞り、やり方と、2週間後に何を見て続けるか決める基準もください\n' +
      '・記録が足りない所は断定せず、何が分かれば判断できるか言ってください\n' +
      '・医療の判断はしないでください\n' +
      '・' + opt.focus
  ].join('\n\n');
}
window.consultTextBuild = consultTextBuild; /* 診断用 */
window.consultRecommendedId = () => consultRecIdOf(recompCalcLatest()); /* 診断用 */
function consultOverlay(id, label) {
  const o = document.createElement('div');
  o.id = id;
  o.setAttribute('role', 'dialog');
  o.setAttribute('aria-modal', 'true');
  o.setAttribute('aria-label', label);
  return o;
}
function consultOpen(o, sel) {
  document.body.appendChild(o);
  consultFocusDepth++;
  focusModal(o, sel);
}
function consultClose(o) {
  o.remove();
  while (consultFocusDepth > 0) { consultFocusDepth--; restoreModalFocus(); }
}
window.pickConsultText = function () {
  if (document.getElementById('consultPicker') || document.getElementById('consultInput') ||
      document.getElementById('consultPreview')) return; /* 二重表示しない（連打対策） */
  const recId = consultRecIdOf(recompCalcLatest());
  const o = consultOverlay('consultPicker', '相談したいことを選択');
  o.innerHTML = '<div class="modal-box"><p>相談したいことを選択</p><div class="pk-list">' +
    CONSULT_OPTS.map(opt => '<button type="button" class="pk-opt" data-v="' + opt.id + '">' +
      '<span class="pk-name">' + opt.name + '</span>' +
      '<span class="pk-line">' + (opt.id === recId ? '<span class="consult-rec">おすすめ・</span>' : '') +
      opt.line + '</span></button>').join('') +
    '</div><div class="modal-actions"><button type="button" data-v="">キャンセル</button></div></div>';
  o.addEventListener('click', e => {
    const b = e.target.closest('button');
    if (!b && e.target !== o) return;
    const v = b ? b.dataset.v : '';
    if (!v) { consultClose(o); return; }
    o.remove(); /* 次の段へ進む。フォーカスの戻しは最後の段を閉じる時にまとめて行う */
    if (v === 'custom') consultInputDialog();
    else consultPreviewDialog(consultTextBuild(v));
  });
  o.addEventListener('keydown', e => {
    if (e.key === 'Escape') { e.preventDefault(); consultClose(o); }
  });
  consultOpen(o, '.pk-opt[data-v="' + recId + '"]');
};
function consultInputDialog() {
  const o = consultOverlay('consultInput', '相談したいことを入力');
  o.innerHTML = '<div class="modal-box"><p>相談したいことを入力</p>' +
    '<textarea class="consult-input" maxlength="200" rows="4" placeholder="例：ベンチプレスが3週止まっています。何を変えるのがいいですか。"></textarea>' +
    '<div class="consult-count">0/200</div>' +
    '<div class="modal-actions"><button type="button" data-v="">キャンセル</button>' +
    '<button type="button" data-v="next" class="modal-danger" disabled>次へ</button></div></div>';
  const ta = o.querySelector('.consult-input');
  const next = o.querySelector('[data-v="next"]');
  const count = o.querySelector('.consult-count');
  ta.addEventListener('input', () => {
    count.textContent = ta.value.length + '/200';
    next.disabled = !ta.value.trim(); /* 空なら進めない */
  });
  o.addEventListener('click', e => {
    const b = e.target.closest('button');
    if (!b) return; /* 背景タップでは閉じない（入力途中の文を誤タップで失わないため） */
    if (b.dataset.v === 'next') {
      if (!ta.value.trim()) return;
      const q = ta.value.trim().slice(0, 200);
      o.remove();
      consultPreviewDialog(consultTextBuild('custom', q));
    } else {
      consultClose(o);
    }
  });
  o.addEventListener('keydown', e => {
    /* 入力途中の文がある時はEscapeでも閉じない（失わないため）。空の時だけ閉じる */
    if (e.key === 'Escape' && !ta.value.trim()) { e.preventDefault(); consultClose(o); }
  });
  consultOpen(o, '.consult-input');
}
async function consultCopy(text) {
  if (consultBusy) return;
  consultBusy = true;
  let ok = false;
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(text);
      ok = true;
    }
  } catch (e) { ok = false; }
  if (!ok) { /* クリップボードAPIが使えない・拒否された時の控え */
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      ta.setSelectionRange(0, text.length);
      ok = document.execCommand('copy');
      ta.remove();
    } catch (e) { ok = false; }
  }
  consultBusy = false;
  alert(ok ? '相談文をコピーしました' : 'コピーできませんでした。もう一度お試しください', 2200, ok ? 'ok' : 'err');
}
function consultShare(text) {
  if (consultBusy || typeof navigator.share !== 'function') return;
  consultBusy = true;
  let p;
  try {
    p = navigator.share({ text: text }); /* 共有シートは押した直後に開く（待つ処理を挟まない） */
  } catch (e) {
    consultBusy = false;
    alert('共有できませんでした。コピーしてお試しください', 2200, 'err');
    return;
  }
  Promise.resolve(p).catch(e => {
    if (!e || e.name !== 'AbortError') alert('共有できませんでした。コピーしてお試しください', 2200, 'err');
  }).then(() => { consultBusy = false; });
}
function consultPreviewDialog(text) {
  const o = consultOverlay('consultPreview', '相談文の確認');
  let canShare = typeof navigator.share === 'function';
  if (canShare && typeof navigator.canShare === 'function') {
    try { canShare = navigator.canShare({ text: 'x' }); } catch (e) { canShare = false; }
  }
  o.innerHTML = '<div class="modal-box consult-box"><p>相談文の確認</p>' +
    '<pre class="consult-pre">' + escapeHtml(text) + '</pre>' +
    '<div class="modal-actions"><button type="button" data-v="">閉じる</button>' +
    (canShare ? '<button type="button" data-v="share">共有</button>' : '') +
    '<button type="button" data-v="copy" class="modal-danger">コピー</button></div></div>';
  o.addEventListener('click', e => {
    const b = e.target.closest('button');
    if (!b && e.target !== o) return;
    const v = b ? b.dataset.v : '';
    if (v === 'copy') consultCopy(text);
    else if (v === 'share') consultShare(text);
    else consultClose(o);
  });
  o.addEventListener('keydown', e => {
    if (e.key === 'Escape') { e.preventDefault(); consultClose(o); }
  });
  consultOpen(o, '[data-v="copy"]');
}
window.consultPreviewDialog = consultPreviewDialog; /* 診断用 */
function aiPageHtml() {
  const r = recompCalcLatest();
  const range = fmtD(shiftDate(r.end, -27)) + '〜' + fmtD(r.end);
  return '<div class="dt-head"><div class="dt-ttl"><span class="pg-h">AI</span><span class="pg-sub">（直近4週 ' + range + '）</span>' + helpBtn('ai') + '</div>' +
    '<button type="button" class="dt-x" data-ai="close" aria-label="閉じる">✕</button></div>' +
    '<div class="dt-body">' + viewNoteHtml() +
    aiReport(r).map(s => '<div class="dt-sec">' + s.t + '</div><div class="ai-card">' + s.lines.map(t => t === '' ? '<div style="height:14px"></div>' : '<div class="ai-line"><span class="ai-dot">◆</span><span>' + t + '</span></div>').join('') + '</div>').join('') +
    ((workouts.length || cardios.length || hiitDays.length)
      ? '<button type="button" class="ai-consult-btn" data-ai="consult">相談文を作る</button>' : '') +
    '<div class="ai-note">この分析は端末内の記録だけから自動生成しています。相談文は、コピーや共有を押した時だけ、選んだ先へ渡ります。</div></div>';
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
  if (b && b.dataset.ai === 'consult') { pickConsultText(); return; }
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
