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
/* 部位ごとのセット数（v567：判定なし・数字だけ。PUSH等の合計は筋肉1つあたりの効率の段と単位が合わないため、目安行・ラベル・ゲージを外し、バランスを見る場所にした。判定は下の部位別ブロックに一本化。負荷量は週間・月間とも出さない）。Otherは出さない */
function partSetsHtml() {
  const r = anRanges(), wkMode = anPeriod !== 'month';
  const test = wkMode ? (d => d >= r.ws && d <= r.we) : (d => d.slice(0, 7) === r.ym);
  const aDays = viewDef().analysisDays; /* 集計する日の列は見ている分割の定義から引く（PPL では PUSH/PULL/LEGS） */
  const c = {};
  aDays.forEach(t => { c[t] = 0; });
  workouts.forEach(w => { if (!test(w.dateStr) || !inViewEra(w.dateStr)) return; const p = pplOf(w.dateStr); if (Object.prototype.hasOwnProperty.call(c, p)) c[p] += (w.setList || []).length; }); /* 見る分割の時代の中だけ数える（trainIn と同じ） */
  let h = '<div class="bg-gray-800 border border-gray-700 rounded-2xl" style="margin-top:8px;padding-bottom:8px"><div class="dt-sec">' + (wkMode ? '今週のセット数' : '今月のセット数') + '</div><div class="dt-n' + (aDays.length > 3 ? ' dt-n-wrap' : '') + '">';
  aDays.forEach(t => {
    const n = c[t];
    h += '<div><div><span class="hm-lb">' + dayLabelBr(t) + '</span></div>' +
      '<div style="display:flex;align-items:center;margin-top:2px"><span style="white-space:nowrap"><span class="dt-v">' + n + '</span><span class="dt-u">セット</span></span></div></div>';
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
  /* 効率の段と物差し（v567、Pelland et al. 2025）：週間は帯4〜18／25満タン、月間は4倍の帯16〜72／100満タン（帯はどちらも 16%〜72% の位置、境目の線・数字は入れない）。段は 少なめ<lo1／効率高 lo1〜lo2／効率中 lo2超〜hi／効率低 hi超 */
  const lo1 = wkMode ? 4 : 16, lo2 = wkMode ? 10 : 40, hi = wkMode ? 18 : 72, scale = wkMode ? 25 : 100;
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
    /* ラベルはまとめの差分チップ（.an-bd）と同物のチップ：少なめ=down（赤）／効率高=up（金）／効率中=same（白）／効率低=既定（薄灰） */
    const st = v < lo1 ? '<span class="an-bd down">少なめ</span>' : (v <= lo2 ? '<span class="an-bd up">効率高</span>' : (v <= hi ? '<span class="an-bd same">効率中</span>' : '<span class="an-bd">効率低</span>'));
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
      '<div style="position:absolute;left:16%;width:56%;top:0;bottom:0;border-radius:3px;background:var(--band)"></div>' +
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
    if (t === 'A/B' ? (pplOf(w.dateStr) !== 'A' && pplOf(w.dateStr) !== 'B') : !typeMatchesSplitDay(pplOf(w.dateStr), t, viewSplitId)) return; /* ABの部位別見出し「A/B」のグラフはA+B合算（v568） */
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
  let h = '<div class="bg-gray-800 border border-gray-700 rounded-2xl" style="margin-top:8px"><div class="dt-sec">' + (wkMode ? '今週の部位別セット数/負荷量' : '今月の部位別セット数/負荷量') + '</div><div class="hm-sub" style="padding:0 16px 6px">帯は' + (wkMode ? '週4〜18' : '月16〜72') + 'セット（効率の目安）</div><div class="mus-grid" style="padding:0 10px 8px">';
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
/* 共有カード／起動画面の金毛筆ロゴは logo.webp（v553。埋め込みを分離） */
function loadShareImage(src) {
  return new Promise((resolve, reject) => {
    if (!src) { reject(new Error('image-src-empty')); return; }
    const im = new Image();
    im.onload = () => (im.width > 0 && im.height > 0) ? resolve(im) : reject(new Error('image-size-empty'));
    im.onerror = () => reject(new Error('image-load-failed'));
    im.src = src;
  });
}
function loadShareCardImages() { /* 背景・朱印・金文字ロゴが全部読めた時だけカードを作る（v551。欠けた代替カードは出さない） */
  const sealUri = cssImageUri(el => { el.className = 'seal'; });
  return Promise.all([
    loadShareImage('bg-roar.webp'),
    loadShareImage(sealUri),
    loadShareImage('logo.webp')
  ]).then(images => ({ bg: images[0], seal: images[1], logo: images[2] }));
}
function drawShareLogo(c, logo, cy) {
  const lw = 900, lh = lw * logo.height / logo.width;
  c.drawImage(logo, (1080 - lw) / 2, cy - lh / 2, lw, lh);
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
  const d = shareCardData(kind);
  if (!d.enabled) return;
  loadShareCardImages().then(images => {
    try {
      const bg = images.bg, sealImg = images.seal, logo = images.logo;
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
      drawShareLogo(c, logo, 825);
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
      c.save(); c.translate(890, 215); c.rotate(-0.12);
      c.drawImage(sealImg, -85, -85, 170, 170);
      c.restore();
      cv.toBlob(async b => {
        if (!b) { alert('カードを作れませんでした'); return; }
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
  }).catch(() => alert('カードを作れませんでした'));
}
/* CSSに埋め込まれた朱印の data URI を取り出す。カード生成用（背景は bg-roar.webp を直接読む。v551） */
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
  let h = '<div class="dt-head"><div class="dt-ttl"><span class="pg-h">PROFILE</span><span class="pg-sub">（実績 ' + gotN + '/' + total + '）</span>' + helpBtn('profile') + '</div></div><div class="dt-body">' + profileCardHtml();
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
/* 直近4週程度の結論（v513リコンプ検知→v514で常時表示に拡張→v590で窓を回転の切れ目に変更）：
   固定28日（前半14日・後半14日）で切ると回転式分割で部位ごとの実施回数が前後でずれ、
   総負荷が実際より大きく下がって見えるため、窓は回転の切れ目に寄せた約4週にする。
   全部位（Other含む。A/B Full BodyはA/Bのみ）が1回ずつそろった所を1回転とし（順番の入れ替えは許す）、
   部位を飛ばした・重複した試行は未完成として数えない。終わりは昨日までに完了した最後の回転の最後の日で、
   今日と途中の回転は入れない。回転総数は先に決めず、期間が28日に一番近くなる偶数回転を選び、
   前半・後半は同じ回転数に分ける。分割が有効になった日（anchor）以降の記録だけを使う。
   体重平均の変化と総負荷合計の変化を比べる。結論は体重（増+0.5kg超／横ばい±0.5kg／減-0.5kg未満）×
   負荷（増+3%超／変化なし±3%以内／減-3%未満）の9パターン。
   リコンプ兆候は従来判定（体重横ばいか緩やかな減り-1.5〜-0.5kgで総負荷+3%以上。ちょうど+3%でも兆候を出す）。
   目標の一言は方向だけ（ペース判定なし）。目標未設定・不正値は出さず、リコンプ設定で兆候ありの時は重なるので付けない。
   完了回転2回未満、期間18日未満・42日超、最後の完了回転が昨日から7日より古い、
   前半・後半それぞれ体重記録3件未満またはトレ日数2日未満、前半の総負荷が0の時は出さず理由を出す。
   推定1RMは使わない。断定しない文言にする。記録自体は変わっていない（窓と式だけの変更） */
function aiDayDiff(a, b) { return Math.round((new Date(b) - new Date(a)) / 864e5); } /* b-a の日数 */
/* 回転の走査と窓の決定（v590）。refEnd＝昨日。窓が決まらなければ win は null で、
   完了回転数と現在の試行で不足している部位を返す（理由表示用） */
function aiRotationWindow(refEnd) {
  const def = splitDef();
  /* v591：この分割で Other を結論から外す設定がオンなら、必須部位から Other を外す。
     v592：Other の日を出さない設定がオンの間も同じ計算になる（「結論から外す」の元の状態は書き換えない） */
  const otherType = OTHER_TYPE_OF[splitId] || null;
  const otherExcl = !!(otherType && (splitOtherExcl[splitId] || splitOtherHide[splitId]));
  const parts = otherExcl ? def.days.filter(t => t !== otherType) : def.days;
  const anchor = splitAnchor;
  const trainDays = [...new Set(workouts.map(w => w.dateStr))]
    .filter(d => d <= refEnd && (!anchor || d >= anchor)).sort();
  const rotations = [];
  let cur = [], curSet = new Set();
  trainDays.forEach(d => {
    const raw = dayPplMap[d];
    const t = raw ? typeForSplit(raw, splitId) : null;
    if (!t || !parts.includes(t)) return; /* 別分割・ラベルなしのトレ日は回転に入れず、試行も壊さない */
    if (curSet.has(t)) { cur = []; curSet = new Set(); } /* 重複したら試行は未完成。重複した日から数え直す */
    cur.push(d); curSet.add(t);
    if (curSet.size === parts.length) { rotations.push(cur); cur = []; curSet = new Set(); }
  });
  const missing = parts.filter(t => !curSet.has(t));
  if (rotations.length < 2) return { win: null, rotN: rotations.length, missing: missing };
  /* 偶数回転の候補から、期間が28日に一番近いものを選ぶ。同距離なら長い方 */
  let best = null;
  for (let k = 2; k <= rotations.length; k += 2) {
    const chosen = rotations.slice(rotations.length - k);
    const start = chosen[0][0], end = chosen[chosen.length - 1][parts.length - 1];
    const total = aiDayDiff(start, end) + 1;
    const dist = Math.abs(total - 28);
    if (!best || dist < best.dist || (dist === best.dist && total > best.total)) {
      best = { k: k, chosen: chosen, start: start, end: end, total: total, dist: dist };
    }
  }
  const half = best.k / 2;
  const front = best.chosen.slice(0, half), back = best.chosen.slice(half);
  const d2 = back[0][0], d1 = shiftDate(d2, -1);
  const trainF = new Set(front.flat()), trainB = new Set(back.flat());
  /* v591：期間内の Other の日は前半・後半に分けて数え、既存の「回転へ含まれないトレ日」と二重に数えない */
  const isOtherDay = d => { const raw = dayPplMap[d]; return otherExcl && raw && typeForSplit(raw, splitId) === otherType; };
  const otherF = trainDays.filter(d => d >= best.start && d <= d1 && isOtherDay(d)).length;
  const otherB = trainDays.filter(d => d >= d2 && d <= best.end && isOtherDay(d)).length;
  const excluded = trainDays.filter(d => d >= best.start && d <= best.end && !trainF.has(d) && !trainB.has(d) && !isOtherDay(d));
  const win = { start: best.start, d0: best.start, d1: d1, d2: d2, end: best.end,
    totalDays: best.total, daysF: aiDayDiff(best.start, d1) + 1, daysB: aiDayDiff(d2, best.end) + 1,
    rotN: best.k, rotHalf: half, trainF: trainF, trainB: trainB, excludedN: excluded.length, otherExcl: otherExcl, otherF: otherF, otherB: otherB,
    inF: d => d >= best.start && d <= d1, inB: d => d >= d2 && d <= best.end };
  return { win: win, rotN: rotations.length, missing: missing };
}
function recompCalc(endDate) {
  const refEnd = endDate || shiftDate(dstr(new Date()), -1); /* 今日は除いて昨日までが材料 */
  const rw = aiRotationWindow(refEnd);
  const win = rw.win;
  const r = { end: win ? win.end : refEnd, refEnd: refEnd, win: win, rotN: rw.rotN, missing: rw.missing,
    wN1: 0, wN2: 0, days1: 0, days2: 0, w1: null, w2: null, vol1: 0, vol2: 0,
    ok: false, hit: false, kind: null, dw: null, pct: null };
  if (!win) return r;
  const wF = (weightData || []).filter(x => win.inF(x.d) && x.kg > 0);
  const wB = (weightData || []).filter(x => win.inB(x.d) && x.kg > 0);
  const vol = volByDay();
  /* 総負荷は選んだ回転に含まれる日だけの合計（週平均には直さない。v590） */
  win.trainF.forEach(d => { r.vol1 += vol[d] || 0; });
  win.trainB.forEach(d => { r.vol2 += vol[d] || 0; });
  const avg = a => a.reduce((s, x) => s + x.kg, 0) / a.length;
  r.wN1 = wF.length; r.wN2 = wB.length;
  r.days1 = win.trainF.size; r.days2 = win.trainB.size;
  r.w1 = wF.length ? avg(wF) : null;
  r.w2 = wB.length ? avg(wB) : null;
  if (win.totalDays < 18 || win.totalDays > 42) return r;
  if (aiDayDiff(win.end, refEnd) > 7) return r; /* 最後の完了回転が昨日から7日より古い */
  if (r.wN1 < 3 || r.wN2 < 3 || r.days1 < 2 || r.days2 < 2) return r;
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
/* 結論の材料（v590）：昨日までの回転窓で判定する。出しっぱなしは廃止した */
function recompCalcLatest() { return recompCalc(); }
/* 結論が出せない理由（v590）：外れた条件を数字でまとめて1文にする */
function recompReasonLine(r) {
  if (!r.win) {
    return '完了した回転は' + r.rotN + '回で、現在の回転では' +
      r.missing.map(t => dayLabel(t)).join('・') + 'が不足しているため、結論は出せません。';
  }
  const parts = [];
  if (r.win.totalDays < 18 || r.win.totalDays > 42) {
    parts.push('比較期間は' + r.win.totalDays + '日であること（18日以上42日以下必要）');
  }
  if (aiDayDiff(r.win.end, r.refEnd) > 7) {
    parts.push('最後の完了回転は' + fmtD(r.win.end) + 'で、昨日から7日より古いこと');
  }
  if (r.wN1 < 3 || r.wN2 < 3) parts.push('体重記録は前半' + r.wN1 + '件・後半' + r.wN2 + '件（各3件以上必要）');
  if (r.days1 < 2 || r.days2 < 2) parts.push('トレ日数は前半' + r.days1 + '日・後半' + r.days2 + '日（各2日以上必要）');
  if (!(r.vol1 > 0)) parts.push('前半の総負荷は0であること');
  if (!parts.length) return '材料が足りないため、結論は出せません。';
  return parts.join('、') + 'ため、結論は出せません。';
}
/* 停滞の切り分け（v515）：総負荷が横ばい・低下（+3%以下）の時だけ、結論段落と根拠段落の間に
   疲労・kcal（食べ不足／行き過ぎ）・刺激不足の3候補を点数順（各0〜4点、同点は疲労＞kcal＞刺激不足）に並べる。
   判定は絶対基準＋前半との比較の両方。点数そのものは文に出さず、基準はヘルプに書く。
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
    if (!r || !r.ok || !r.win) return null;
    const win = r.win; /* 結論と同じ回転窓（v590） */
    const d0 = win.d0, d1 = win.d1, d2 = win.d2, today = win.end, d7 = shiftDate(today, -6);
    const inF = win.inF, inB = win.inB;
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
    for (let i = 0; i < win.daysF; i++) { const k = dayKcal(shiftDate(d0, i)); if (k !== null) recF.push(k); }
    for (let i = 0; i < win.daysB; i++) { const k = dayKcal(shiftDate(d2, i)); if (k !== null) recB.push(k); } /* 前半・後半とも期間内の全日（v590） */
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
      if (win.trainF.has(w.dateStr)) setsF += n;
      else if (win.trainB.has(w.dateStr)) { setsB += n; if (muscleData[w.name.trim()]) mappedB += n; }
    });
    if (setsF > 0) {
      const wkF = setsF * 7 / win.daysF, wkB = setsB * 7 / win.daysB; /* 週あたりは期間の日数で割る（頻度の落ちも見る。v590） */
      const chg = (wkB - wkF) / wkF * 100;
      let score = chg <= -15 + eps ? 3 : chg <= -5 + eps ? 2 : chg <= 5 + eps ? 1 : 0;
      let dropped = [];
      if (setsB > 0 && mappedB / setsB >= 0.7 - eps) {
        const aggF = muscleAgg(d => win.trainF.has(d)).tot, aggB = muscleAgg(d => win.trainB.has(d)).tot;
        PLATEAU_GROUPS.forEach(g => {
          const gF = g[1].reduce((s, id) => s + (aggF[id] || 0), 0) * 7 / win.daysF;
          const gB = g[1].reduce((s, id) => s + (aggB[id] || 0), 0) * 7 / win.daysB;
          /* 量の守り（v519、v567で新帯に合わせ週18セット超へ）：大筋群内のどれか1部位でも後半が週18セット超（効率低の範囲）なら
             「セットを増やす」とは言わない対象として印を付ける。18ちょうどは効率中なので対象外 */
          const overCap = g[1].some(id => (aggB[id] || 0) * 7 / win.daysB > 18 + eps);
          if (gF >= 5 - eps && gB <= gF * 0.8 + eps) dropped.push({ name: g[0], chg: (gB - gF) / gF * 100, overCap: overCap });
        });
        dropped.sort((a, b) => a.chg - b.chg);
        dropped = dropped.slice(0, 2);
        if (dropped.length) score += 1;
      }
      const perSetUp = setsB > 0 && r.vol1 > 0 && (r.vol2 / setsB) >= (r.vol1 / setsF) * 1.1 - eps;
      if (wkB < wkF && perSetUp) score -= 1; /* セット数の減少は週あたりで見る（v590） */
      const chgR = Math.round(chg);
      let reason = '週あたりセット数は前半' + (Math.round(wkF * 10) / 10) + 'セット→後半' + (Math.round(wkB * 10) / 10) +
        'セット（' + (chgR > 0 ? '＋' + chgR : chgR < 0 ? '−' + (-chgR) : '±0') + '％）';
      if (dropped.length) reason += '、減った大筋群は' + dropped.map(g => g.name).join('・') + 'です';
      if (wkB < wkF && perSetUp) reason += '、1セットあたりの負荷は上がっています';
      cands.push({ key: 'stimulus', name: '刺激不足', order: 2, score: clamp4(score), reason: reason,
        dropped: dropped, wkF: wkF, wkB: wkB });
    } else {
      cands.push({ key: 'stimulus', name: '刺激不足', order: 2, score: null, wkB: setsB * 7 / win.daysB,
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
   次回を軽めに止める、刺激優先でも疲労2点以上ならセットを増やさせない。
   v589：総負荷が3％を超えて落ちていて1位が2点の時は、結論パターンで上書きせず1位を舵取りにする
   （切り分け1位と舵取りがずれて読めなかったため）。舵取り文から「負荷量」を外し、
   量は「トレーニングは今の量」、強度は「重さか回数」と対象を分けて言う */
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
        if (c.lightMain) return lead + (wkB >= 20 - eps ? 'トレーニング量を少し落とすことです' : '次回を軽めにすることです') + '。';
        return lead + 'まず睡眠を戻すことです' + '。' +
          (wkB >= 20 - eps ? 'トレーニング量は少し落として大丈夫です。' : '次回を軽めにすると大丈夫です。');
      }
      if (c.key === 'food') return lead + (c.dir === 'over' ? 'kcalを目標に戻すことです' : '目標まで食べることです') +
        '。トレーニングは今の量で大丈夫です。';
      const usable = (c.dropped || []).filter(g => !g.overCap);
      if (usable.length && fatigueScore < 2) return lead + usable.map(g => g.name).join('か') +
        'のセットを少し増やすことです' + '。kcalは維持で大丈夫です。';
      return lead + '重さか回数のどちらかを少し上げることです' + '。kcalは維持で大丈夫です。';
    };
    if (top && top.score >= 3) return strongText(top);
    /* v589：総負荷が落ちていて1位が2点の時は1位を舵取りにする（切り分けとそろえる） */
    if (pDir === 'down' && top && top.score === 2) return strongText(top);
    /* 悪い結論パターンでは維持と言わない（候補が全部1点以下の時） */
    if (pDir === 'down' && wDir === 'up') return '今週の舵取りは、kcalを目標に戻すことです。トレーニングは今の量で大丈夫です。';
    if (pDir === 'down' && wDir === 'down') return '今週の舵取りは、目標まで食べることです。トレーニングは今の量で大丈夫です。';
    if (pDir === 'down' && wDir === 'flat') return '今週の舵取りは、セット数を増やすより、重さか回数を前の水準に戻すことです。';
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
    if (!w) return '';
    let n = 0, p = 0, f = 0, c = 0;
    for (let i = 0; i < w.daysB; i++) {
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
  if (!r.ok) return [recompReasonLine(r)]; /* 出せない時は理由を出す（v590） */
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
  const cands = cands0 !== undefined ? cands0 : plateauCands(r);
  const bd = plateauBreakdown(r, cands);
  const steer = steeringLine(r, cands, !!bd);
  const lines = [head];
  if (bd) lines.push('', bd);
  if (steer) lines.push('', steer + pfcAllocLine(r, steer));
  return lines;
}
/* ===== 根拠4つ（v526、v590で回転窓に追随）：結論と同じ窓で、判定の材料を詳しく出す。
   判定一言は切り分け・舵取りと同じ plateauCands の点数と対応させる。結論が出せない時
   （点数が無い時）は判定一言を出さず、数字と不足理由だけ出す。窓が決まらない時
   （完了回転2回未満）は窓を使う3つも数字を出さず理由だけにする。数え方は切り分けと同一 ===== */
function aiPctTxt(chg) { const v = Math.round(chg); return v > 0 ? '＋' + v + '％' : v < 0 ? '−' + (-v) + '％' : '±0％'; }
function aiNum1(v) { return (Math.round(v * 10) / 10).toString(); }
function aiWindowOf(r) { return (r && r.win) || null; }
/* 窓が決まらない時の根拠の理由（v590） */
function aiNoWinLine(r, what) {
  return '完了した回転が' + r.rotN + '回のため、' + what + 'の根拠は出していません（不足している部位は' +
    r.missing.map(t => dayLabel(t)).join('・') + 'です）。';
}
function aiCandOf(cands, key) { return cands ? (cands.find(c => c.key === key) || null) : null; }
function aiBasisTraining(r, cands) {
  try {
    const w = aiWindowOf(r);
    if (!w) return [aiNoWinLine(r, 'トレーニング')];
    let setsF = 0, setsB = 0, mappedB = 0;
    workouts.forEach(x => {
      const n = (x.setList || []).length;
      if (w.trainF.has(x.dateStr)) setsF += n;
      else if (w.trainB.has(x.dateStr)) { setsB += n; if (muscleData[x.name.trim()]) mappedB += n; }
    });
    const wkF = setsF * 7 / w.daysF, wkB = setsB * 7 / w.daysB;
    const stim = aiCandOf(cands, 'stimulus');
    let judge = '';
    if (stim && stim.score !== null) {
      judge = stim.score <= 1 ? '刺激は足りています。' : stim.score === 2 ? '刺激はやや落ちています。' : '刺激が落ちています。';
    }
    const volPct = r.vol1 > 0 ? '（' + aiPctTxt((r.vol2 - r.vol1) / r.vol1 * 100) + '）' : '';
    const setPct = setsF > 0 ? '（' + aiPctTxt((setsB - setsF) / setsF * 100) + '）' : '';
    const line1 = '前半は' + fmtD(w.d0) + '〜' + fmtD(w.d1) + '、後半は' + fmtD(w.d2) + '〜' + fmtD(w.end) + 'です。' +
      judge + '総負荷は前半合計' + nf(Math.round(r.vol1)) + 'kg→後半合計' + nf(Math.round(r.vol2)) + 'kg' + volPct +
      '、トレ日数は前半' + r.days1 + '日→後半' + r.days2 + '日、セット数は合計' + setsF + '→' + setsB + setPct +
      '（週あたり' + aiNum1(wkF) + '→' + aiNum1(wkB) + '）です。' +
      (w.excludedN > 0 ? '期間内に回転へ含まれないトレ日が' + w.excludedN + '日あり、合計に入れていません。' : '') +
      (w.otherExcl && (w.otherF + w.otherB) > 0 ? 'Otherの日は前半' + w.otherF + '日・後半' + w.otherB + '日あり、結論の合計に入れていません。' : '');
    let line2;
    if (setsB === 0) {
      line2 = '大筋群の増減は、後半のトレーニング記録がないため出していません。';
    } else if (mappedB / setsB < 0.7 - 1e-9) {
      line2 = '効く部位が未設定の種目が多いため、大筋群の増減は出していません。';
    } else {
      const aggF = muscleAgg(d => w.trainF.has(d)).tot, aggB = muscleAgg(d => w.trainB.has(d)).tot;
      const parts = PLATEAU_GROUPS.map(g => {
        const gF = g[1].reduce((a, id) => a + (aggF[id] || 0), 0) * 7 / w.daysF;
        const gB = g[1].reduce((a, id) => a + (aggB[id] || 0), 0) * 7 / w.daysB;
        return g[0] + (gF > 0 ? aiPctTxt((gB - gF) / gF * 100) : '—');
      });
      line2 = '大筋群のセット数（週あたり）は、' + parts.join('・') + 'です。';
    }
    return [line1, line2];
  } catch (e) { return ['トレーニングの根拠は出せませんでした。']; }
}
function aiBasisBody(r, cands) {
  try {
    const w = aiWindowOf(r);
    if (!w) return [aiNoWinLine(r, '身体・食事')];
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
    /* 摂取平均：切り分けと同一の数え方（チートデイ・部分記録日除外、前半・後半とも期間内の全日） */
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
    for (let i = 0; i < w.daysF; i++) { const k = dayKcal(shiftDate(w.d0, i)); if (k !== null) recF.push(k); }
    for (let i = 0; i < w.daysB; i++) { const k = dayKcal(shiftDate(w.d2, i)); if (k !== null) recB.push(k); }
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
    for (let i = 0; i < w.daysF; i++) datesF.push(shiftDate(w.d0, i));
    for (let i = 0; i < w.daysB; i++) datesB.push(shiftDate(w.d2, i));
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
    if (!w) return [aiNoWinLine(r, '回復')];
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
    { t: '結論（直近4週程度）', lines: concl },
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
  if (!w) {
    return '期間が決まっていないため、記録の欠けは数えていません。' +
      '欠けた日は推測で埋めないでください。疲労感は回復の計算には入っていないため、記録として見てください。';
  }
  const mealDays = (typeof mealStore !== 'undefined' && mealStore && mealStore.days) || {};
  let mealN = 0;
  for (let i = 0; i < w.totalDays; i++) {
    const ents = mealDays[shiftDate(w.d0, i)];
    if (ents && ents.length) mealN++;
  }
  const dayCount = (arr, ok) => new Set((Array.isArray(arr) ? arr : [])
    .filter(x => x && (w.inF(x.d) || w.inB(x.d))).filter(ok).map(x => x.d)).size;
  const sleepN = dayCount(typeof sleepData !== 'undefined' ? sleepData : [], x => x.h > 0);
  const fatigueN = dayCount(typeof fatigueData !== 'undefined' ? fatigueData : [],
    x => x.f === 0 || x.f === 1 || x.f === 2);
  return '食事の記録は' + w.totalDays + '日中' + mealN + '日、睡眠は' + sleepN + '日、疲労感は' + fatigueN + '日です。' +
    '欠けた日は推測で埋めないでください。疲労感は回復の計算には入っていないため、記録として見てください。';
}
function consultTextBuild(optId, customQ) {
  const opt = CONSULT_OPTS.find(o => o.id === optId) || CONSULT_OPTS[0];
  const q = opt.id === 'custom' ? String(customQ || '').trim().slice(0, 200) : opt.q;
  const r = recompCalcLatest();
  const range = r.win ? fmtD(r.win.start) + '〜' + fmtD(r.win.end) : null;
  const goal = (typeof bodyData !== 'undefined' && bodyData) ? bodyData.goal : null;
  const goalLabel = { cut: '減量', bulk: '増量', recomp: 'リコンプ' }[goal] || '未設定';
  const body = aiReport(r).map(s =>
    '【' + (s.t === '結論（直近4週程度）' ? 'アプリの見立て（仮説です）' : s.t) + '】\n' +
    s.lines.map(consultPlain).join('\n').replace(/\n{3,}/g, '\n\n').trim()
  ).join('\n\n');
  return [
    '筋トレと食事の記録について相談です。記録アプリが直近4週程度を要約したものです。',
    '【相談したいこと】\n' + q,
    '【目標と回し方】\n目標は' + goalLabel + '、分割は' + splitDef().name + 'です。' +
    ((OTHER_TYPE_OF[splitId] && splitOtherHide[splitId]) ? 'この分割ではOtherの日を出さず、結論からも外しています。'
      : (OTHER_TYPE_OF[splitId] && splitOtherExcl[splitId]) ? 'この分割ではOtherを結論から外しています。' : '') +
    (range ? '期間は直近4週程度（' + range + '）で、回転の切れ目で分けた前半→後半の比較です。'
      : '期間はまだ決まっていません（回転がそろっていないため）。') +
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
/* Other を結論から外すボタン（v591）：結論見出しの上にボタン1行＋補助説明1行、どちらも左寄せ。
   Other の無い分割（A/B）と記録なしの時は出さない。変わるのは今使っている分割の設定だけ */
function aiOtherExclHtml() {
  if (!OTHER_TYPE_OF[splitId]) return '';
  if (!workouts.length && !cardios.length && !hiitDays.length) return '';
  /* v592：「出さない」オンの間はボタンなしで、理由の補助説明1行だけ残す */
  if (splitOtherHide[splitId]) return '<div class="ai-other"><div class="ai-other-note">Otherの日を出さない設定がオンのため、結論からも外しています。</div></div>';
  const on = !!splitOtherExcl[splitId];
  return '<div class="ai-other"><button type="button" class="ai-other-btn" data-ai="other-excl">' +
    (on ? 'Otherを結論に戻す' : 'Otherを結論から外す') + '</button>' +
    '<div class="ai-other-note">' +
    (on ? '今の分割ではOtherを結論から外しています。Otherの記録は残ります。'
        : 'Otherをしない場合は、結論の計算からだけ外せます。') + '</div></div>';
}
function toggleOtherExcl() {
  const ok = transact(['split'], () => {
    if (splitOtherExcl[splitId]) delete splitOtherExcl[splitId];
    else splitOtherExcl[splitId] = true;
  }, { failMsg: '保存できませんでした。設定は変更していません。' });
  if (!ok || !aiEl) return; /* 失敗時は transact が巻き戻して通知済み。画面は変えない */
  const body = aiEl.querySelector('.dt-body');
  const st = body ? body.scrollTop : 0;
  aiEl.innerHTML = aiPageHtml();
  const body2 = aiEl.querySelector('.dt-body');
  if (body2) body2.scrollTop = st;
}
function aiPageHtml() {
  const r = recompCalcLatest();
  const range = r.win ? ' ' + fmtD(r.win.start) + '〜' + fmtD(r.win.end) : '';
  return '<div class="dt-head"><div class="dt-ttl"><span class="pg-h">AI</span><span class="pg-sub">（直近4週程度' + range + '）</span>' + helpBtn('ai') + '</div></div>' +
    '<div class="dt-body">' + viewNoteHtml() + aiOtherExclHtml() +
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
  if (b && b.dataset.ai === 'consult') { pickConsultText(); return; } /* v539：戻るのは下バー真ん中か戻る操作だけ */
  if (b && b.dataset.ai === 'other-excl') { toggleOtherExcl(); return; } /* v591 */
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
  if (e.target.closest('[data-ach="gcard"]')) { pickShareCard(); return; } /* v539：戻るのは下バー真ん中か戻る操作だけ */
}
