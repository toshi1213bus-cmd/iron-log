/* ============================================================
   家計簿側（壮大な計画・v569）
   閉じ込め条件：家計簿の画面・計算・データは全部このファイルに置く。
   トレーニング側との接点は次の3つだけ。
     1. 真ん中の○（.nav-c）の長押しで出す選択（このファイルが付ける）
     2. バックアップの household 項目（app-core.js が PARTS.household 経由で受け取る）
     3. トップのヘルプ1行（extras-common.js）
   外す時はこのファイルと上記接点を消すだけで、トレーニング側は無傷。
   データは simple_household に別保存する（既存キーには触らない）。
   残高の持ち方：base（基準額）＋全件の入−出＝現在の残高。
   残高を設定すると「選んだ月の月末残高がその額になるよう」base を逆算するので、
   過去月を後から入れても月末残高と現在の残高が一貫する。
   v588：生活費だけ、記録に所属する行（grp＝行の始まりの月）を持たせる。
   最新の行の中のフォームから入れると月をまたいでも同じ行に入り、
   下の記録から入れると選んだ月の行に入る。所属が無い古い記録は日付の月を所属とする。
   v595：時間のチェックイン／アウトを追加。項目は使う人が作り、同時にインは1つだけ。
   開始時刻を保存して経過は開き直した時に計算する。データは simple_household の
   time の中だけに持ち、フィットネス側とはつながない。
   ============================================================ */
(function () {
  'use strict';
  var KEY = 'simple_household';
  function hhPad(n) { return String(n).padStart(2, '0'); }
  function hhToday() { var n = new Date(); return n.getFullYear() + '-' + hhPad(n.getMonth() + 1) + '-' + hhPad(n.getDate()); }
  function hhYen(v) { return Math.round(v).toLocaleString('ja-JP') + '円'; }
  function hhEsc(s) { return (typeof escapeHtml === 'function') ? escapeHtml(String(s == null ? '' : s)) : String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }
  function hhIsDate(s) {
    if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
    var p = s.split('-').map(Number), d = new Date(p[0], p[1] - 1, p[2]);
    return d.getFullYear() === p[0] && d.getMonth() === p[1] - 1 && d.getDate() === p[2];
  }
  function hhSanitizeEntries(list, stat, prefix, withGrp) {
    var out = [], seen = {};
    if (!Array.isArray(list)) return out;
    list.forEach(function (e) {
      if (!e || typeof e !== 'object' || !hhIsDate(e.d) || typeof e.name !== 'string' || !e.name.trim() ||
          (e.dir !== 'in' && e.dir !== 'out') || typeof e.amt !== 'number' || !isFinite(e.amt) || e.amt <= 0) {
        if (stat) stat.skipped++;
        return;
      }
      var id = (typeof e.id === 'string' && e.id) ? e.id : (prefix + out.length + '_' + e.d);
      if (seen[id]) { if (stat) stat.dup = (stat.dup || 0) + 1; }
      seen[id] = true;
      var rec = { id: id, d: e.d, name: e.name.trim().slice(0, 60), sub: (typeof e.sub === 'string' ? e.sub.trim().slice(0, 60) : ''), dir: e.dir, amt: Math.round(e.amt) };
      /* v588：生活費だけ所属する行を持つ。不正・未設定は日付の月を所属とする（古い記録は今の行のまま） */
      if (withGrp) rec.grp = (typeof e.grp === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(e.grp)) ? e.grp : e.d.slice(0, 7);
      out.push(rec);
    });
    out.sort(function (a, b) { return a.d < b.d ? -1 : a.d > b.d ? 1 : 0; });
    return out;
  }
  /* v595：時間。開始・終了は YYYY-MM-DDTHH:MM（分まで）。終了が無い記録がイン中 */
  function hhIsDateTime(s) {
    if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}T([01]\d|2[0-3]):[0-5]\d$/.test(s)) return false;
    return hhIsDate(s.slice(0, 10));
  }
  function hhDtMin(s) { return Math.floor(new Date(s.slice(0, 10) + 'T' + s.slice(11, 16) + ':00').getTime() / 60000); }
  function hhSanitizeTime(raw, stat) {
    var out = { items: [], entries: [] };
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
    var seenItem = {};
    if (Array.isArray(raw.items)) raw.items.forEach(function (it) {
      if (!it || typeof it !== 'object' || typeof it.id !== 'string' || !it.id ||
          typeof it.name !== 'string' || !it.name.trim()) {
        if (stat) stat.skipped++;
        return;
      }
      if (seenItem[it.id]) { if (stat) stat.dup = (stat.dup || 0) + 1; return; }
      seenItem[it.id] = true;
      out.items.push({ id: it.id, name: it.name.trim().slice(0, 60), top: it.top !== false, hidden: it.hidden === true });
    });
    var seenEntry = {};
    if (Array.isArray(raw.entries)) raw.entries.forEach(function (e) {
      if (!e || typeof e !== 'object' || typeof e.id !== 'string' || !e.id ||
          !seenItem[e.item] || !hhIsDateTime(e.start) ||
          !(e.end === null || e.end === undefined || (hhIsDateTime(e.end) && hhDtMin(e.end) > hhDtMin(e.start)))) {
        if (stat) stat.skipped++;
        return;
      }
      if (seenEntry[e.id]) { if (stat) stat.dup = (stat.dup || 0) + 1; return; }
      seenEntry[e.id] = true;
      out.entries.push({ id: e.id, item: e.item, start: e.start, end: e.end ? e.end : null });
    });
    out.entries.sort(function (a, b) { return a.start < b.start ? -1 : a.start > b.start ? 1 : 0; });
    /* イン中が複数ある壊れたデータは、開始が一番新しいものだけをイン中にし、他はその開始で閉じる */
    var opens = out.entries.filter(function (e) { return !e.end; });
    if (opens.length > 1) {
      var keep = opens[opens.length - 1];
      out.entries = out.entries.filter(function (e) {
        if (e.end || e === keep) return true;
        if (hhDtMin(keep.start) > hhDtMin(e.start)) { e.end = keep.start; return true; }
        if (stat) stat.skipped++;
        return false;
      });
    }
    return out;
  }
  function hhSanitize(raw, stat) {
    /* v584：life は生活費側（base＋entries）。通帳側の既存項目はそのまま、追加項目のみ */
    var out = { base: null, passbook: null, entries: [], checks: {}, life: { base: null, entries: [] }, time: { items: [], entries: [] } };
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
    if (typeof raw.base === 'number' && isFinite(raw.base)) out.base = Math.round(raw.base);
    if (typeof raw.passbook === 'number' && isFinite(raw.passbook)) out.passbook = Math.round(raw.passbook);
    out.entries = hhSanitizeEntries(raw.entries, stat, 'hh');
    if (raw.life && typeof raw.life === 'object' && !Array.isArray(raw.life)) {
      if (typeof raw.life.base === 'number' && isFinite(raw.life.base)) out.life.base = Math.round(raw.life.base);
      out.life.entries = hhSanitizeEntries(raw.life.entries, stat, 'hl', true);
    }
    if (raw.checks && typeof raw.checks === 'object' && !Array.isArray(raw.checks)) {
      Object.keys(raw.checks).forEach(function (mk) {
        if (/^\d{4}-\d{2}$/.test(mk) && typeof raw.checks[mk] === 'number' && isFinite(raw.checks[mk])) {
          out.checks[mk] = Math.round(raw.checks[mk]);
        }
      });
    }
    out.time = hhSanitizeTime(raw.time, stat);
    return out;
  }
  var raw0 = (typeof loadJson === 'function') ? loadJson(KEY, null) : null;
  var st0 = { skipped: 0 };
  var hhData = hhSanitize(raw0, st0);
  if (st0.skipped > 0 && typeof keepBroken === 'function') keepBroken(KEY, raw0);
  if (typeof PARTS !== 'undefined') {
    PARTS.household = {
      keys: [KEY],
      get: function () { return hhData; },
      set: function (v) { hhData = hhSanitize(v); },
      save: function () { return writeJson(KEY, hhData); },
      sanitize: hhSanitize
    };
  }
  function hhSave(mutate) {
    if (typeof transact === 'function') return transact(['household'], mutate);
    mutate();
    return writeJson(KEY, hhData);
  }
  function hhSigned(e) { return e.dir === 'in' ? e.amt : -e.amt; }
  function hhSum(list) { return list.reduce(function (a, e) { return a + hhSigned(e); }, 0); }
  function hhSideData(side) { return side === 'life' ? hhData.life : hhData; }
  function hhBalanceIn(data) { return !data || data.base === null ? null : data.base + hhSum(data.entries); }
  function hhBalance() { return hhBalanceIn(hhData); }
  function hhLifeBalance() { return hhBalanceIn(hhData.life); }
  function hhMonthKey(d) { return d.slice(0, 7); }
  function hhTotalsIn(data, mk) {
    var inn = 0, out = 0;
    data.entries.forEach(function (e) { if (hhMonthKey(e.d) === mk) { if (e.dir === 'in') inn += e.amt; else out += e.amt; } });
    return { inn: inn, out: out };
  }
  function hhMonthTotals(mk) { return hhTotalsIn(hhData, mk); }
  function hhMonthEndIn(data, mk) {
    if (!data || data.base === null) return null;
    return data.base + hhSum(data.entries.filter(function (e) { return hhMonthKey(e.d) <= mk; }));
  }
  function hhMonthEndBalance(mk) { return hhMonthEndIn(hhData, mk); }
  /* v588：生活費の行のまとまり。行は所属（grp）で決まり、日付の月とは別に持つ */
  function hhGrpOf(e) { return (e && typeof e.grp === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(e.grp)) ? e.grp : hhMonthKey(e.d); }
  function hhLifeGroupsIn(data) {
    var set = {};
    data.entries.forEach(function (e) { set[hhGrpOf(e)] = true; });
    return Object.keys(set).sort().reverse();
  }
  function hhLatestGrpIn(data) { var g = hhLifeGroupsIn(data); return g.length ? g[0] : null; }
  function hhGroupTotalsIn(data, grp) {
    var inn = 0, out = 0;
    data.entries.forEach(function (e) { if (hhGrpOf(e) === grp) { if (e.dir === 'in') inn += e.amt; else out += e.amt; } });
    return { inn: inn, out: out };
  }
  /* 行の残り＝その行までの記録を全部入れた後の額。最新の行では現在の残高と一致する */
  function hhGroupEndIn(data, grp) {
    if (!data || data.base === null) return null;
    return data.base + hhSum(data.entries.filter(function (e) { return hhGrpOf(e) <= grp; }));
  }
  function hhHasPrevGroupIn(data, grp) {
    return data.entries.some(function (e) { return hhGrpOf(e) < grp; });
  }
  /* 前の行の残金＝前の行までの記録を全部入れた後の残り */
  function hhPrevResidualIn(data, grp) {
    if (!data || data.base === null) return null;
    return data.base + hhSum(data.entries.filter(function (e) { return hhGrpOf(e) < grp; }));
  }
  /* 期間表示：行の始まりの月から、その行の記録の最後の日付の月まで */
  function hhPeriodIn(data, grp) {
    var end = grp;
    data.entries.forEach(function (e) { if (hhGrpOf(e) === grp && hhMonthKey(e.d) > end) end = hhMonthKey(e.d); });
    var sm = Number(grp.slice(5, 7)), em = Number(end.slice(5, 7));
    var label = end === grp ? sm + '月' : sm + '月〜' + em + '月';
    return { start: grp, end: end, label: label, row: grp.slice(0, 4) + '年' + label };
  }
  function hhDispName(e) { return e.sub ? e.name + '（' + e.sub + '）' : e.name; }
  function hhDiffHtml() {
    var bal = hhBalance();
    if (bal === null || hhData.passbook === null) return '';
    var diff = hhData.passbook - bal;
    if (diff === 0) return '<div class="hh-note">通帳残高との差はありません</div>';
    return '<div class="hh-note hh-diff">通帳残高と ' + hhYen(Math.abs(diff)) + ' ずれてる</div>';
  }
  /* v585：トップ通帳枠の差異行。差なし＝薄灰（v586）、差あり＝赤字＋差額は白文字。
     通帳残高が未入力（または残高未設定）の時は文言を出さず、生活費枠の「残高」行と
     高さ・数字位置をそろえる空行だけ置く */
  function hhDiffTopHtml() {
    var bal = hhBalance();
    if (bal === null || hhData.passbook === null) return '<div class="hh-diffline" aria-hidden="true">&nbsp;</div>';
    var diff = hhData.passbook - bal;
    if (diff === 0) return '<div class="hh-diffline">残高差異なし</div>';
    return '<div class="hh-diffline"><span class="hh-diff">残高差異あり</span> <span class="hh-diff-amt">' + hhYen(Math.abs(diff)) + '</span></div>';
  }

  /* v583：月の印。検算＝(a)通帳残高と現在の残高の差が0なら今月以前の全月、
     (b)検算が合った月として残した月vm（mk以後）の月末残高が今も保存値と一致する月。
     後から記録を直して合わなくなれば印は自動で消える（印なし表示は作らない）。未来月には付かない。
     賞与＝名前に「ボーナス」を含む入る分がある月（表示時判定のみ、保存しない） */
  function hhCheckedIn(data, mk, curMk) {
    if (!data || mk > curMk || data.base === null) return false;
    var balNow = data.base + hhSum(data.entries);
    if (data.passbook !== null && Math.round(balNow) === data.passbook) return true;
    if (!data.checks) return false;
    return Object.keys(data.checks).some(function (vm) {
      if (vm < mk || vm > curMk) return false;
      var bal = data.base + hhSum(data.entries.filter(function (e) { return hhMonthKey(e.d) <= vm; }));
      return Math.round(bal) === data.checks[vm];
    });
  }
  function hhIsChecked(mk) { return hhCheckedIn(hhData, mk, hhToday().slice(0, 7)); }
  function hhBonusIn(list, mk) {
    return list.some(function (e) { return hhMonthKey(e.d) === mk && e.dir === 'in' && e.name.indexOf('ボーナス') >= 0; });
  }
  function hhHasBonus(mk) { return hhBonusIn(hhData.entries, mk); }
  function hhStampsHtml(mk) {
    var html = '';
    if (hhIsChecked(mk)) html += '<span class="hh-stamp"><span class="seal" role="img" aria-label="検算"></span><span class="hh-stamp-lb hh-stamp-red">検算</span></span>';
    if (hhHasBonus(mk)) html += '<span class="hh-stamp hh-stamp-gold"><span class="seal" role="img" aria-label="ボーナス"></span><span class="hh-stamp-lb">賞与</span></span>';
    return html ? '<span class="hh-mstamps">' + html + '</span>' : '';
  }

  /* ===== 見た目（既存基準：見出し藤紫14px・白14px・補助11px。v600：数字はトレーニングトップと同じ白、金は枠・ボタン） ===== */
  var css = [
    /* 家計簿側は全画面：家計簿の器と共通の重なり（モーダル・トースト・テンキー）以外、body直下は全部隠す（v570。食事タブ mealHomeTab/mealSuppTab/mealSumTab の隠し漏れで前のページが上に残った） */
    'body.hh-on>*:not(#hhPage):not(#hhNav):not(#hhMenu):not(#modal):not(#toast):not(#numpad){display:none !important}',
    'body.hh-on::before{background:#381313 !important}',
    '#hhPage{display:none;padding:2px 8px 0}' /* v572：上限幅26.5remを外し、トレーニングトップと同じ左右8pxまで広げる（実機幅433pxでカレンダー・枠・矢印が左右4.5px内側に入っていた）。年月見出し上端はv571通り4px（.hh-cal margin-top 2pxと合わせて4px） */,
    'body.hh-on #hhPage{display:block}',
    '.hh-h{color:var(--fuji);font-size:14px;font-weight:500;letter-spacing:.14em;margin:16px 6px 6px}' /* 残高設定・入力画面の見出し（家計簿ページの見出しはv572で廃止） */,
    '.hh-frames{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin:10px 0 0}' /* v585：トップの通帳・生活費枠を横に並べる */,
    '.hh-frame{position:relative;min-width:0;margin:0;border:1px solid var(--gold);border-radius:10px;background:linear-gradient(180deg,#151412,#0c0c0d);box-shadow:0 7px 16px rgba(0,0,0,.65),inset 0 1px 0 rgba(255,240,200,.10);padding:2px 10px 8px;cursor:pointer;-webkit-tap-highlight-color:transparent;transition:transform .12s var(--ease-b),border-color .12s var(--ease-b)}' /* v571：既存枠（fieldset＋legend）に合わせpaddingも既存系へ。見出しはlegendが上辺を切り金線が文字の後ろを通る。背景色patchは廃止 */,
    '.hh-frame:active,.hh-frame.hh-pressed{transform:scale(.982);border-color:#fff;box-shadow:0 0 0 2px rgba(255,255,255,.95),0 0 30px 10px rgba(255,255,255,.85),0 0 78px 30px rgba(var(--gold-rgb),.55),inset 0 0 26px rgba(255,240,200,.45);z-index:2}' /* v578：家計簿トップ枠もトレーニングトップ枠と同じ白い光漏れ（theme.css .top-pressed と同値） */,
    '.hh-frame.hh-pressed{transition:transform .12s var(--ease-b),border-color .12s var(--ease-b)}',
    '.hh-head{padding:2px 6px 14px}' /* v578：家計簿ページは枠なし。文字左端14px（#hhPage左右8px＋6px）でトレーニングページの文字と揃える */,
    '.hh-head-row{display:flex;justify-content:space-between;align-items:flex-start}',
    '.hh-balin{background:none;border:0;border-bottom:1px solid var(--gold);color:var(--text);font:inherit;font-size:12px;cursor:pointer;padding:2px 1px}',
    '.hh-head .hh-bal-lab{margin-top:18px}',
    '.hh-chev{color:var(--gold);font-size:14px}' /* v571：シェブロンはlegendの右側（既存枠の開く›と同じ位置） */,
    '.hh-bal-lab{font-size:11px;letter-spacing:.08em;color:var(--muted)}',
    '.hh-bal{font-size:32px;font-weight:700;line-height:1.2;color:var(--text)}' /* v600：残高はトレーニングの合計・実TDEEと同じ白32px */ ,
    '.hh-bal small{font-size:14px;font-weight:500}',
    '.hh-bal-unset{font-size:14px;color:var(--text);line-height:1.6}',
    '.hh-sub{display:flex;gap:16px;flex-wrap:wrap;font-size:14px;margin-top:4px}',
    '.hh-sub b{color:var(--text);font-weight:500;white-space:nowrap}' /* v600：入金・出金の数字も白 */ ,
    /* v586：トップ枠内は今月入金／今月出金の2行。下余白は枠のpadding-bottom 8pxまで詰める */
    '.hh-sub-top{flex-direction:column;gap:0;line-height:1.6}',
    '.hh-diffline{font-size:11px;letter-spacing:.08em;color:var(--muted);line-height:1.6;white-space:nowrap}',
    '.hh-diff-amt{color:var(--text)}',
    '.hh-frames .hh-bal-lab{line-height:1.6}',
    '.hh-note{font-size:11px;color:var(--muted);line-height:1.6;margin-top:6px}',
    '.hh-diff{color:#f87171}',
    '.hh-cal{margin-top:2px}',
    '.hh-months{margin-top:14px}',
    /* v582：月の行は2段（1段目＝月名＋印、2段目＝残高・入／出14px）。高さは印の有無によらず全月そろえる */
    '.hh-mrow{width:100%;background:none;border:0;border-top:1px solid var(--line);color:var(--text);font:inherit;text-align:left;padding:6px 32px 6px 2px;cursor:pointer;display:flex;flex-direction:column;justify-content:center;gap:2px;min-height:88px;position:relative}',
    '.hh-mrow.open{background:rgba(var(--gold-rgb),.20);box-shadow:inset 2px 0 0 var(--gold)}',
    '.hh-mtop{display:flex;align-items:flex-start;gap:14px;min-height:56px}',
    '.hh-mname{font-size:14px;white-space:nowrap;padding-top:14px}',
    '.hh-mstamps{display:flex;gap:8px}',
    '.hh-stamp{display:flex;flex-direction:column;align-items:center;gap:1px;width:44px;flex:none}',
    '.hh-stamp .seal{width:44px;height:44px;filter:drop-shadow(0 1px 2px rgba(0,0,0,.65))}',
    /* 賞与は同じゴリラ朱印を金色に寄せる（画像は複製しない） */
    '.hh-stamp-gold .seal{filter:sepia(.9) saturate(1.6) hue-rotate(8deg) brightness(1.25) drop-shadow(0 1px 2px rgba(0,0,0,.65))}',
    '.hh-stamp-lb{font-size:11px;font-weight:600;letter-spacing:.2em;text-indent:.2em;line-height:1;color:var(--gold)}',
    '.hh-stamp-red{color:#e05252}',
    '.hh-mnums{font-size:14px;line-height:1.2;white-space:nowrap;color:var(--text)}',
    /* v574：月の行のシェブロンはトレーニングと同じ金8px。閉=下向き45deg、開=上向き-135deg、右端は画面右から16px。
       行はタップのたび描き直すので、回転は描き直し時に0.2秒のアニメーションで見せる */
    '.hh-mchev{position:absolute;right:10px;top:50%;width:8px;height:8px;border-right:1.5px solid var(--gold);border-bottom:1.5px solid var(--gold);transform:translateY(calc(-50% - 3px)) rotate(45deg)}',
    '.hh-mrow.open .hh-mchev{transform:translateY(calc(-50% + 3px)) rotate(-135deg)}',
    '.hh-mchev.anim-open{animation:hhChevOpen .2s var(--ease-b)}',
    '.hh-mchev.anim-close{animation:hhChevClose .2s var(--ease-b)}',
    '@keyframes hhChevOpen{from{transform:translateY(calc(-50% - 3px)) rotate(45deg)}to{transform:translateY(calc(-50% + 3px)) rotate(-135deg)}}',
    '@keyframes hhChevClose{from{transform:translateY(calc(-50% + 3px)) rotate(-135deg)}to{transform:translateY(calc(-50% - 3px)) rotate(45deg)}}',
    '.hh-mbody{padding:2px 2px 10px 14px}',
    '.hh-sec{color:var(--fuji);font-size:14px;font-weight:500;letter-spacing:.14em;margin:10px 0 2px}',
    /* v588：前の行の残金は白14px（v600で額も白）。最新の行の中のフォームは既存フォームの部品をそのまま使う */
    '.hh-prev{font-size:14px;line-height:1.6;margin-top:8px;color:var(--text)}',
    '.hh-prev b{color:var(--text);font-weight:500;white-space:nowrap}' /* v600：前の行の残金も白 */ ,
    '.hh-inline{margin-top:2px}',
    '.hh-inline .hh-btns{margin-top:10px}',
    '.hh-erow{display:flex;align-items:center;gap:8px;font-size:14px;padding:8px 0;border-top:1px solid var(--line)}',
    '.hh-erow .hh-day{width:40px;flex:none;color:var(--muted);font-size:11px;letter-spacing:.08em}',
    '.hh-erow .hh-nm{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
    '.hh-erow .hh-amt{white-space:nowrap}',
    '.hh-edit{background:none;border:0;border-bottom:1px solid var(--gold);color:var(--text);font:inherit;font-size:12px;cursor:pointer;padding:2px 1px;flex:none}',
    '.hh-del{background:none;border:0;color:#f87171;font-size:14px;cursor:pointer;padding:2px 4px;flex:none}',
    '.hh-add{width:100%;margin-top:14px;background:#000;border:1px solid var(--gold);border-radius:3px;color:var(--gold);font:inherit;font-size:14px;letter-spacing:.08em;padding:12px;cursor:pointer}',
    '.hh-form{margin-top:12px}',
    '.hh-frow{display:flex;gap:8px;align-items:center;margin-top:10px}',
    '.hh-frow label{width:76px;flex:none;color:var(--muted);font-size:11px;letter-spacing:.08em}',
    '.hh-frow input,.hh-frow select{flex:1;min-width:0;background:rgba(var(--bg-rgb),.8);border:1px solid var(--field-line);border-radius:3px;color:var(--text);font:inherit;font-size:14px;padding:10px}',
    /* v573：月・日の選択は端末標準の小さい矢印を消し、トレーニングと同じ金8pxシェブロンを右端に重ねる。
       開く時は上向き（-135deg）、閉じる時は下向き（45deg）へ0.2秒で回る（一段目シェブロンと同じ型） */
    '.hh-selwrap{position:relative;flex:1;min-width:0;display:flex}',
    '.hh-selwrap select{appearance:none;-webkit-appearance:none;padding-right:32px}',
    '.hh-selchev{position:absolute;right:10px;top:50%;width:8px;height:8px;border-right:1.5px solid var(--gold);border-bottom:1.5px solid var(--gold);transform:translateY(calc(-50% - 3px)) rotate(45deg);transition:transform .2s var(--ease-b);pointer-events:none}',
    '.hh-selwrap.open .hh-selchev{transform:translateY(calc(-50% + 3px)) rotate(-135deg)}',
    '.hh-seg{display:flex;gap:8px;flex:1}',
    '.hh-seg button{flex:1;background:rgba(var(--bg-rgb),.8);border:1px solid var(--line);border-radius:3px;color:var(--muted);font:inherit;font-size:14px;padding:10px;cursor:pointer}',
    '.hh-seg button.on{color:var(--gold);border-color:var(--gold)}',
    '.hh-btns{display:flex;gap:10px;margin-top:16px;margin-left:84px}' /* v594：記録・終了の行の左端を入力欄の左端にそろえる（ラベル76px＋隙間8px）。生活費フォーム・入力画面・残高設定の3か所共通。ページ下の記録（.hh-add）は入口なので全幅のまま */,
    '.hh-btns button{flex:1;font:inherit;font-size:14px;letter-spacing:.2em;padding:12px;border-radius:3px;cursor:pointer}',
    '.hh-rec{background:#000;border:1px solid var(--gold);color:var(--gold);font-weight:700}' /* v579：記録は金枠・黒背景・金字 */,
    '.hh-end{background:linear-gradient(180deg,var(--gold-hi),var(--gold-lo));border:0;color:var(--on-gold);font-weight:700}' /* v579：終了は金背景・黒字 */,
    '.hh-stacked{margin-top:14px}',
    /* v595：時間枠。枠全体は開かず「開く ›」だけ。イン／アウトの押し間違いを防ぐため枠の押し感も付けない */
    '.hh-timeframe{width:100%;margin-top:10px}',
    '.hh-trow{display:flex;align-items:center;gap:8px;min-height:48px;padding:6px 0;border-top:1px solid var(--line)}',
    '.hh-timeframe .hh-trow{border-top:0;padding:4px 0}' /* v597：トップ枠内は仕切り線なし。v600：行の上下を6pxから4pxへ詰め、枠内の余白を通帳・生活費枠に近づける（ボタンの間8px） */,
    '.hh-timeframe .hh-tname{font-size:11px;letter-spacing:.08em;line-height:1.6;color:var(--muted)}' /* v600：トップ枠だけ項目名は補助ラベル（通帳の「残高差異なし」と同じ型）で、時間14px白が主役。時間ページの記録行は14px白のまま */ ,
    '.hh-tmain{flex:1;min-width:0}',
    '.hh-tname{font-size:14px;line-height:1.2;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
    '.hh-tsub{font-size:14px;letter-spacing:.02em;color:var(--text);line-height:1.6;white-space:nowrap}' /* v600：時間は11px金数字をやめ、2行目全部14px白 */ ,
    '.hh-tsub b{color:var(--text);font-weight:500}',
    '.hh-inout{flex:none;min-width:76px;font:inherit;font-size:14px;letter-spacing:.2em;text-indent:.2em;padding:10px 8px;border-radius:3px;cursor:pointer;background:#000;border:1px solid var(--gold);color:var(--gold)}',
    '.hh-inout.out{background:linear-gradient(180deg,var(--gold-hi),var(--gold-lo));border:1px solid var(--gold);color:var(--on-gold);font-weight:700}' /* v600：枠線の分だけ低かったアウトをインと同じ高さ43pxにそろえる */ ,
    '.hh-thead{display:flex;justify-content:space-between;align-items:center;margin:16px 6px 2px}',
    '.hh-thead .hh-h{margin:0}',
    '.hh-thead>span .hh-balin{margin-left:12px}' /* v598：HOMEとヘルプの間隔に合わせる */,
    '.hh-tsec{display:flex;justify-content:space-between;align-items:center;margin:16px 0 2px}',
    '.hh-tsec .hh-sec{margin:0}',
    '.hh-tday{width:100%;background:none;border:0;border-top:1px solid var(--line);color:var(--text);font:inherit;text-align:left;padding:8px 24px 8px 2px;cursor:pointer;min-height:48px;position:relative}',
    '.hh-tday.open{background:rgba(var(--gold-rgb),.20);box-shadow:inset 2px 0 0 var(--gold)}',
    '.hh-tday .hh-tdname{font-size:14px;line-height:1.2}',
    '.hh-tday .hh-tdsub{font-size:14px;letter-spacing:.02em;color:var(--text);line-height:1.6}' /* v600：過去日の合計も14px白 */ ,
    '.hh-tday .hh-tdsub b{color:var(--text);font-weight:500}',
    /* v599：項目は1段。ボタンはトレーニング編集の枠ボタン（.me-ops：高さ36px・▲▼幅40px・間隔6px）をそのまま使い、黒地だけ家計簿側で足す。名前は食事セット一覧と同じ金下線タップ */
    '.hh-titem{display:flex;align-items:center;gap:8px;min-height:52px;padding:8px 0;border-top:1px solid var(--line)}',
    '.hh-titem-name{flex:1;min-width:0;background:none;border:0;color:var(--text);font:inherit;font-size:14px;text-align:left;cursor:pointer;padding:2px 0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
    '.hh-titem-nametext{border-bottom:1px solid var(--gold-line);padding-bottom:1px}',
    '.hh-titem-name .hh-hidden-lab{font-size:11px;color:var(--muted);letter-spacing:.08em}',
    '.hh-tops button{background:#000}',
    '.hh-pick{flex:1;min-width:0;display:flex;justify-content:space-between;align-items:center;background:rgba(var(--bg-rgb),.8);border:1px solid var(--field-line);border-radius:3px;color:var(--text);font:inherit;font-size:14px;padding:10px;cursor:pointer;text-align:left}',
    '.hh-pick .hh-pick-chev{width:8px;height:8px;flex:none;border-right:1.5px solid var(--gold);border-bottom:1.5px solid var(--gold);transform:translateY(-3px) rotate(45deg);margin-right:2px}',
    '.hh-terr{font-size:11px;color:#f87171;line-height:1.6;margin:10px 0 0 84px}',
    '.hh-tdur{font-size:14px;line-height:1.6;margin:10px 0 0 84px;color:var(--text)}',
    '.hh-tdur b{color:var(--text);font-weight:500}' /* v600：入力中の合計時間も白 */ ,
    '.hh-dlg-list{max-height:46dvh;overflow-y:auto}',
    '.hh-dlg-nav{display:flex;justify-content:space-between;align-items:center;margin-bottom:8px}',
    '.hh-dlg-nav button{background:none;border:0;color:var(--gold);font:inherit;font-size:14px;cursor:pointer;padding:6px 12px}',
    '.hh-dlg-nav button:disabled{color:var(--muted);cursor:default}',
    '.hh-dlg-title{font-size:14px;color:var(--text);letter-spacing:.08em}',
    '.hh-dlg-grid{display:grid;grid-template-columns:repeat(7,1fr);gap:2px;margin-bottom:12px}',
    '.hh-dlg-grid .hh-dlg-w{text-align:center;font-size:11px;color:var(--muted);letter-spacing:.08em;padding:4px 0}',
    '.hh-dlg-grid button{background:none;border:0;color:var(--text);font:inherit;font-size:14px;padding:9px 0;border-radius:3px;cursor:pointer}',
    '.hh-dlg-grid button.cur{background:rgba(var(--gold-rgb),.20);box-shadow:inset 0 0 0 1px var(--gold);color:var(--gold);font-weight:700}',
    '.hh-dlg-grid button:disabled{color:var(--muted);cursor:default}',
    '.hh-dlg-cols{display:flex;gap:10px;margin-bottom:12px}',
    '.hh-dlg-col{flex:1;max-height:240px;overflow-y:auto;border-top:1px solid var(--line)}',
    '.hh-dlg-col button{display:block;width:100%;background:none;border:0;border-bottom:1px solid var(--line);color:var(--text);font:inherit;font-size:14px;padding:11px 0;cursor:pointer;text-align:center}',
    '.hh-dlg-col button.cur{color:var(--gold);font-weight:700;background:rgba(var(--gold-rgb),.20)}',
    '.hh-dlg-input{width:100%;box-sizing:border-box;background:rgba(var(--bg-rgb),.8);border:1px solid var(--field-line);border-radius:3px;color:var(--text);font:inherit;font-size:14px;padding:10px;margin-bottom:12px}',
    '.hh-help-line{font-size:14px;line-height:1.6;color:var(--text)}',
    '#hhNav{display:none;position:fixed;bottom:calc(10px + env(safe-area-inset-bottom,0px));left:50%;transform:translateX(-50%);width:calc(100% - 24px);max-width:26.5rem;height:58px;background:rgba(58,50,92,.95);border:1px solid rgba(165,154,202,.55);border-radius:24px;box-shadow:0 10px 28px rgba(0,0,0,.5);z-index:122}',
    'body.hh-on #hhNav{display:block}',
    '#hhNav .nav-c{position:absolute;left:50%;top:-20px;transform:translateX(-50%);width:56px;height:56px;padding:0;border:none;border-radius:50%;background:linear-gradient(180deg,var(--gold-hi),var(--gold-lo));color:var(--on-gold);box-shadow:0 6px 16px rgba(0,0,0,.5),0 0 0 2px var(--gold),0 0 18px rgba(var(--gold-rgb),.55);display:flex;align-items:center;justify-content:center;cursor:pointer;-webkit-touch-callout:none;-webkit-user-select:none;user-select:none;touch-action:none}',
    '#hhNav .nav-c svg{width:26px;height:26px}',
    '.nav-c{-webkit-touch-callout:none}',
    '#hhMenu{position:fixed;left:50%;bottom:calc(84px + env(safe-area-inset-bottom,0px));transform:translateX(-50%) translateY(8px);width:230px;background:#141414;border:1px solid var(--gold-line);border-radius:3px;padding:6px;box-shadow:0 10px 24px rgba(0,0,0,.55);z-index:400;opacity:0;pointer-events:none;transition:opacity .18s var(--ease-b),transform .18s var(--ease-b)}',
    '#hhMenu.show{opacity:1;pointer-events:auto;transform:translateX(-50%) translateY(0)}',
    '#hhMenu button{width:100%;background:none;border:0;color:var(--text);font:inherit;font-size:14px;text-align:left;padding:13px 12px;border-radius:3px;cursor:pointer;display:flex;justify-content:space-between;align-items:center}',
    '#hhMenu button.on{background:rgba(var(--gold-rgb),.20);box-shadow:inset 2px 0 0 var(--gold)}',
    '#hhMenu .hh-dot{color:var(--gold);font-size:11px}'
  ].join('\n');
  var styleEl = document.createElement('style');
  styleEl.id = 'hhStyle';
  styleEl.textContent = css;
  document.head.appendChild(styleEl);

  var page = document.createElement('div');
  page.id = 'hhPage';
  document.body.appendChild(page);
  var nav = document.createElement('nav');
  nav.id = 'hhNav';
  nav.innerHTML = '<button type="button" class="nav-c" aria-label="生活管理トップへ"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="5.5" width="16" height="15" rx="2"/><path d="M4 10.2h16"/><path d="M8.5 3.5v4M15.5 3.5v4"/></svg></button>';
  document.body.appendChild(nav);
  var menu = document.createElement('div');
  menu.id = 'hhMenu';
  menu.setAttribute('role', 'menu');
  menu.innerHTML = '<button type="button" data-hh-go="train">トレーニングトップ <span class="hh-dot"></span></button>' +
    '<button type="button" data-hh-go="life">生活管理トップ <span class="hh-dot"></span></button>';
  document.body.appendChild(menu);

  var hhView = 'top'; /* top / page / form / balance */
  var hhSide = 'bank'; /* v584：bank=通帳 / life=生活費。page・form・balance はこの側で描く */
  var hhFrameBusy = false; /* v578：トップ枠の光を見せている間の再タップ防止 */
  var hhOpenMonth = null;
  var hhMonthAnim = null; /* v574：直前に開閉した月のシェブロン回転 [{mk,open}]。描いたら消す */
  var hhCalOpen = false;
  var hhCalWeek = null;
  var hhCal = null;
  var hhEditId = null;
  var hhStacked = [];
  var hhTimeOpenDay = null; /* v595：時間ページで開いている過去の日（排他） */
  var hhTimeForm = null; /* v595：時間の編集画面の状態 */
  var hhTimeLastItem = null; /* v595：編集画面で前回選んだ項目 */
  var hhTimeBusy = false; /* v595：イン／アウトの連打で状態が往復しないよう短く止める */
  var hhTimeNameEditId = null; /* v599：名前タップで編集中の項目id */

  /* ===== v595：時間のチェックイン／アウト ===== */
  function hhNowDt() {
    var n = new Date();
    return n.getFullYear() + '-' + hhPad(n.getMonth() + 1) + '-' + hhPad(n.getDate()) + 'T' + hhPad(n.getHours()) + ':' + hhPad(n.getMinutes());
  }
  function hhTimeItem(id) { return hhData.time.items.find(function (it) { return it.id === id; }) || null; }
  function hhOpenEntry() { return hhData.time.entries.find(function (e) { return !e.end; }) || null; }
  function hhDurLabel(min) {
    min = Math.max(0, Math.round(min));
    if (min < 60) return min + '分';
    var h = Math.floor(min / 60), m = min % 60;
    return h + '時間' + (m ? m + '分' : '');
  }
  function hhClock(dt) { return Number(dt.slice(11, 13)) + ':' + dt.slice(14, 16); }
  function hhDtLabel(dt) {
    var today = hhToday();
    return (dt.slice(0, 10) === today ? '' : Number(dt.slice(5, 7)) + '/' + Number(dt.slice(8, 10)) + ' ') + hhClock(dt);
  }
  function hhEntryMin(e) {
    var endMin = e.end ? hhDtMin(e.end) : hhDtMin(hhNowDt());
    return Math.max(0, endMin - hhDtMin(e.start));
  }
  /* 今日の合計＝開始日が今日の記録だけ。イン中の経過を含む */
  function hhTodayTotal(itemId) {
    var today = hhToday(), sum = 0;
    hhData.time.entries.forEach(function (e) {
      if (e.item === itemId && e.start.slice(0, 10) === today) sum += hhEntryMin(e);
    });
    return sum;
  }
  function hhDayTotals(ds) {
    var map = {};
    hhData.time.entries.forEach(function (e) {
      if (e.start.slice(0, 10) === ds) map[e.item] = (map[e.item] || 0) + hhEntryMin(e);
    });
    return map;
  }
  function hhTimeFrameHtml() {
    var open = hhOpenEntry();
    var rows = hhData.time.items.filter(function (it) {
      return !it.hidden && (it.top || (open && open.item === it.id));
    }).map(function (it) {
      var isOpen = open && open.item === it.id;
      var sub = isOpen
        ? hhClock(open.start) + '〜　経過 <b>' + hhDurLabel(hhEntryMin(open)) + '</b>'
        : '今日 <b>' + hhDurLabel(hhTodayTotal(it.id)) + '</b>';
      return '<div class="hh-trow' + (isOpen ? ' open' : '') + '"><div class="hh-tmain">' +
        '<div class="hh-tname">' + hhEsc(it.name) + '</div><div class="hh-tsub">' + sub + '</div></div>' +
        (isOpen
          ? '<button type="button" class="hh-inout out" data-hh-tout="' + hhEsc(open.id) + '">アウト</button>'
          : '<button type="button" class="hh-inout" data-hh-tin="' + hhEsc(it.id) + '">イン</button>') +
        '</div>';
    }).join('');
    if (!rows) {
      rows = '<div class="hh-note">' + (hhData.time.items.length
        ? 'トップに出す項目がありません。「開く ›」から選べます'
        : '項目がありません。「開く ›」から項目追加できます') + '</div>';
    }
    return '<fieldset class="hh-frame hh-timeframe" data-hh-frame="time" role="button" tabindex="0" aria-label="時間ページを開く">' +
      hhLegendHtml(true, '時間') + rows + '</fieldset>';
  }
  function hhTimeEntryRow(e) {
    var it = hhTimeItem(e.item);
    var sub = e.end
      ? hhDtLabel(e.start) + '〜' + hhDtLabel(e.end) + '　<b>' + hhDurLabel(hhEntryMin(e)) + '</b>'
      : hhDtLabel(e.start) + '〜　経過 <b>' + hhDurLabel(hhEntryMin(e)) + '</b>';
    return '<div class="hh-trow' + (e.end ? '' : ' open') + '"><div class="hh-tmain">' +
      '<div class="hh-tname">' + hhEsc(it ? it.name : '') + '</div><div class="hh-tsub">' + sub + '</div></div>' +
      '<button type="button" class="hh-edit" data-hh-tedit="' + hhEsc(e.id) + '">編集</button>' +
      '<button type="button" class="hh-del" data-hh-tdel="' + hhEsc(e.id) + '" aria-label="削除">☓</button></div>';
  }
  function hhTimePageHtml() {
    var today = hhToday(), open = hhOpenEntry();
    var todayList = hhData.time.entries.filter(function (e) {
      return e.start.slice(0, 10) === today || (open && e.id === open.id);
    });
    var pastDays = [];
    hhData.time.entries.forEach(function (e) {
      var ds = e.start.slice(0, 10);
      if (ds < today && pastDays.indexOf(ds) < 0) pastDays.push(ds);
    });
    pastDays.sort().reverse();
    var pastHtml = pastDays.map(function (ds) {
      var totals = hhDayTotals(ds);
      var sub = hhData.time.items.filter(function (it) { return totals[it.id]; }).map(function (it) {
        return hhEsc(it.name) + ' <b>' + hhDurLabel(totals[it.id]) + '</b>';
      }).join('　');
      var isOpen = hhTimeOpenDay === ds;
      var d = new Date(ds + 'T00:00:00');
      var name = Number(ds.slice(5, 7)) + '月' + Number(ds.slice(8, 10)) + '日（' + '日月火水木金土'[d.getDay()] + '）';
      var body = '';
      if (isOpen) {
        body = '<div class="hh-mbody"><div class="hh-tsec"><span class="hh-sec">' + name + '</span>' +
          '<button type="button" class="hh-edit" data-hh-tedit-day="' + ds + '">編集</button></div>' +
          hhData.time.entries.filter(function (e) { return e.start.slice(0, 10) === ds; }).map(hhTimeEntryRow).join('') + '</div>';
      }
      return '<button type="button" class="hh-tday' + (isOpen ? ' open' : '') + '" data-hh-tday="' + ds + '" aria-expanded="' + isOpen + '">' +
        '<div class="hh-tdname">' + name + '</div><div class="hh-tdsub">' + sub + '</div>' +
        '<span class="hh-mchev" aria-hidden="true"></span></button>' + body;
    }).join('');
    var itemsHtml = hhData.time.items.map(function (it, idx) {
      /* v599：名前編集中は入力枠だけ（ボタン群と並ぶと幅が足りない）。入力枠は食事セット一覧の .ml-nameedit */
      if (hhTimeNameEditId === it.id) {
        return '<div class="hh-titem"><input id="hhTimeNameEditIn" class="ml-nameedit" type="text" maxlength="60" autocomplete="off" aria-label="項目名" value="' +
          hhEsc(it.name) + '"></div>';
      }
      return '<div class="hh-titem">' +
        '<button type="button" class="hh-titem-name" data-hh-trename="' + hhEsc(it.id) + '" aria-label="' + hhEsc(it.name) + 'の名前を変更">' +
        '<span class="hh-titem-nametext">' + hhEsc(it.name) + '</span>' +
        (it.hidden ? ' <span class="hh-hidden-lab">隠し中</span>' : '') + '</button>' +
        '<div class="me-ops hh-tops">' +
        '<button type="button"' + (it.hidden ? '' : ' class="me-del"') + ' data-hh-thide="' + hhEsc(it.id) + '">' + (it.hidden ? '戻す' : '隠す') + '</button>' +
        '<button type="button" data-hh-tmove="' + hhEsc(it.id) + '" data-hh-dir2="-1" aria-label="上へ"' + (idx === 0 ? ' disabled' : '') + '>▲</button>' +
        '<button type="button" data-hh-tmove="' + hhEsc(it.id) + '" data-hh-dir2="1" aria-label="下へ"' + (idx === hhData.time.items.length - 1 ? ' disabled' : '') + '>▼</button>' +
        '<button type="button"' + (it.top ? '' : ' class="me-del"') + ' data-hh-ttop="' + hhEsc(it.id) + '">' + (it.top ? 'トップ表示中' : 'トップ非表示') + '</button>' +
        '</div></div>';
    }).join('');
    return '<div class="hh-thead"><span><span class="hh-h">時間</span>' +
      '<button type="button" class="hh-balin" data-hh-thelp="1">ヘルプ</button></span>' +
      '<button type="button" class="hh-balin" data-hh-tadd-item="1">項目追加</button></div>' +
      '<div class="hh-head"><div class="hh-tsec"><span class="hh-sec">今日</span>' +
      '<button type="button" class="hh-edit" data-hh-tedit-day="' + today + '">編集</button></div>' +
      (todayList.length ? todayList.map(hhTimeEntryRow).join('') : '<div class="hh-note">まだ記録がありません</div>') +
      '<div class="hh-tsec"><span class="hh-sec">過去の記録</span></div>' +
      (pastHtml || '<div class="hh-note">まだ記録がありません</div>') +
      '<div class="hh-tsec"><span class="hh-sec">項目</span></div>' +
      (itemsHtml || '<div class="hh-note">項目がありません。右上の項目追加から作れます</div>') +
      '</div>';
  }

  function hhTimeValidate(f, timeData) {
    var now = hhNowDt();
    var items = timeData ? timeData.items : hhData.time.items;
    var entries = timeData ? timeData.entries : hhData.time.entries;
    if (!items.some(function (it) { return it.id === f.item; })) return '項目を選んでください';
    if (f.start > now) return '開始が未来の時刻です';
    var sMin = hhDtMin(f.start);
    var eMin = f.open ? Infinity : hhDtMin(f.end);
    if (!f.open) {
      if (eMin <= sMin) return '終了が開始より前です';
      if (f.end > now) return '終了が未来の時刻です';
    }
    var hit = null;
    entries.forEach(function (e) {
      if (hit || e.id === f.id) return;
      var es = hhDtMin(e.start), ee = e.end ? hhDtMin(e.end) : Infinity;
      /* イン中にする時は、今イン中の相手を開始時刻で自動アウトできる分だけ重なりにしない */
      if (f.open && !e.end && sMin > es) return;
      if (sMin < ee && es < eMin) hit = e;
    });
    if (hit) {
      var it = items.find(function (x) { return x.id === hit.item; }) || null;
      return '「' + (it ? it.name : '') + '」' + hhDtLabel(hit.start) + '〜' +
        (hit.end ? hhDtLabel(hit.end) : 'イン中') + 'と重なっています';
    }
    return '';
  }
  function hhTimeFormHtml() {
    var f = hhTimeForm, it = hhTimeItem(f.item);
    var err = hhTimeValidate(f);
    var dur = f.open
      ? '経過 <b>' + hhDurLabel(Math.max(0, hhDtMin(hhNowDt()) - hhDtMin(f.start))) + '</b>'
      : '長さ <b>' + hhDurLabel(Math.max(0, hhDtMin(f.end) - hhDtMin(f.start))) + '</b>';
    var pickBtn = function (kind, label) {
      return '<button type="button" class="hh-pick" data-hh-tpick="' + kind + '"><span>' + label +
        '</span><span class="hh-pick-chev" aria-hidden="true"></span></button>';
    };
    var dateLabel = function (dt) {
      return Number(dt.slice(0, 4)) + '年' + Number(dt.slice(5, 7)) + '月' + Number(dt.slice(8, 10)) + '日';
    };
    return '<div class="hh-h">編集</div><div class="hh-form">' +
      '<div class="hh-frow"><label>項目</label>' + pickBtn('item', hhEsc(it ? it.name : '選んでください')) + '</div>' +
      '<div class="hh-frow"><label>開始</label>' + pickBtn('sdate', dateLabel(f.start)) + pickBtn('stime', hhClock(f.start)) + '</div>' +
      '<div class="hh-frow"><label>終了</label><div class="hh-seg">' +
      '<button type="button" data-hh-tmode="time" class="' + (f.open ? '' : 'on') + '">時刻を入れる</button>' +
      '<button type="button" data-hh-tmode="open" class="' + (f.open ? 'on' : '') + '">イン中にする</button></div></div>' +
      (f.open ? '' : '<div class="hh-frow"><label></label>' + pickBtn('edate', dateLabel(f.end)) + pickBtn('etime', hhClock(f.end)) + '</div>') +
      (err ? '<div class="hh-terr">' + hhEsc(err) + '</div>' : '<div class="hh-tdur">' + dur + '</div>') +
      '<div class="hh-btns"><button type="button" class="hh-rec" data-hh-tsave="1">保存</button>' +
      '<button type="button" class="hh-end" data-hh-tend="1">終了</button></div></div>';
  }
  function hhOpenTimeForm(entry, day) {
    if (entry) {
      hhTimeForm = { id: entry.id, item: entry.item, start: entry.start, end: entry.end || hhNowDt(), open: !entry.end };
    } else {
      var first = hhData.time.items.filter(function (it) { return !it.hidden; })[0];
      var item = (hhTimeLastItem && hhTimeItem(hhTimeLastItem) && !hhTimeItem(hhTimeLastItem).hidden)
        ? hhTimeLastItem : (first ? first.id : null);
      if (day === hhToday()) {
        var nowMin = hhDtMin(hhNowDt());
        var endMin = nowMin - (nowMin % 5);
        var fmt = function (m) {
          var d = new Date(m * 60000);
          return d.getFullYear() + '-' + hhPad(d.getMonth() + 1) + '-' + hhPad(d.getDate()) + 'T' + hhPad(d.getHours()) + ':' + hhPad(d.getMinutes());
        };
        hhTimeForm = { id: null, item: item, start: fmt(endMin - 60), end: fmt(endMin), open: false };
      } else {
        hhTimeForm = { id: null, item: item, start: day + 'T09:00', end: day + 'T10:00', open: false };
      }
    }
    hhView = 'timeform';
    hhRender();
  }
  /* 選択ダイアログは分割選択と同じ形（modal-box／pk-list）。id は modal にして
     生活管理側の全画面表示でも隠れないようにし、Escape でも閉じられるようにする */
  function hhModal(html) {
    var old = document.getElementById('modal');
    if (old) old.remove();
    var o = document.createElement('div');
    o.id = 'modal';
    o.setAttribute('role', 'dialog');
    o.setAttribute('aria-modal', 'true');
    o.innerHTML = html;
    o._close = function () { o.remove(); if (typeof restoreModalFocus === 'function') restoreModalFocus(); };
    o.addEventListener('click', function (ev) { if (ev.target === o) o._close(); });
    document.body.appendChild(o);
    if (typeof focusModal === 'function') focusModal(o, '.pk-opt.cur, button');
    return o;
  }
  function hhPickItem() {
    var f = hhTimeForm;
    var list = hhData.time.items.filter(function (it) { return !it.hidden || it.id === f.item; });
    var o = hhModal('<div class="modal-box"><p>項目を選択</p><div class="pk-list hh-dlg-list">' +
      list.map(function (it) {
        return '<button type="button" class="pk-opt' + (it.id === f.item ? ' cur' : '') + '" data-v="' + hhEsc(it.id) + '"' +
          (it.id === f.item ? ' aria-current="true"' : '') + '>' + hhEsc(it.name) + '</button>';
      }).join('') +
      '</div><div class="modal-actions"><button type="button" data-v="">キャンセル</button></div></div>');
    o.addEventListener('click', function (ev) {
      var b = ev.target.closest('button');
      if (!b) return;
      if (b.dataset.v) { f.item = b.dataset.v; hhTimeLastItem = b.dataset.v; }
      o._close();
      hhRender(true);
    });
    var cur = o.querySelector('.pk-opt.cur');
    if (cur) cur.scrollIntoView({ block: 'center' });
  }
  function hhPickDate(kind) {
    var f = hhTimeForm;
    var cur = kind === 'sdate' ? f.start : f.end;
    var y = Number(cur.slice(0, 4)), m = Number(cur.slice(5, 7)) - 1;
    var today = hhToday();
    var render = function () {
      var first = new Date(y, m, 1).getDay(), len = new Date(y, m + 1, 0).getDate();
      var atCur = y * 12 + m >= Number(today.slice(0, 4)) * 12 + Number(today.slice(5, 7)) - 1;
      var cells = '日月火水木金土'.split('').map(function (w) { return '<div class="hh-dlg-w">' + w + '</div>'; }).join('');
      cells += '<div></div>'.repeat(first);
      for (var d = 1; d <= len; d++) {
        var ds = y + '-' + hhPad(m + 1) + '-' + hhPad(d);
        cells += '<button type="button" data-d="' + ds + '"' + (ds === cur.slice(0, 10) ? ' class="cur"' : '') +
          (ds > today ? ' disabled' : '') + '>' + d + '</button>';
      }
      return '<div class="modal-box"><p>日付を選択</p>' +
        '<div class="hh-dlg-nav"><button type="button" data-nav="-1" aria-label="前の月">‹</button>' +
        '<span class="hh-dlg-title">' + y + '年' + (m + 1) + '月</span>' +
        '<button type="button" data-nav="1" aria-label="次の月"' + (atCur ? ' disabled' : '') + '>›</button></div>' +
        '<div class="hh-dlg-grid">' + cells + '</div>' +
        '<div class="modal-actions"><button type="button" data-v="">キャンセル</button></div></div>';
    };
    var o = hhModal(render());
    o.addEventListener('click', function (ev) {
      var b = ev.target.closest('button');
      if (!b || b.disabled) return;
      if (b.dataset.nav) {
        var tot = y * 12 + m + Number(b.dataset.nav);
        y = Math.floor(tot / 12); m = tot % 12;
        o.innerHTML = render();
        return;
      }
      if (b.dataset.d) {
        if (kind === 'sdate') f.start = b.dataset.d + f.start.slice(10);
        else f.end = b.dataset.d + f.end.slice(10);
      }
      o._close();
      hhRender(true);
    });
  }
  function hhPickTime(kind) {
    var f = hhTimeForm;
    var cur = kind === 'stime' ? f.start : f.end;
    var hour = Number(cur.slice(11, 13)), min = Number(cur.slice(14, 16));
    var mins = [];
    for (var i = 0; i < 60; i += 5) mins.push(i);
    if (mins.indexOf(min) < 0) { mins.push(min); mins.sort(function (a, b) { return a - b; }); }
    var col = function (vals, sel, attr) {
      return '<div class="hh-dlg-col">' + vals.map(function (v) {
        return '<button type="button" ' + attr + '="' + v + '"' + (v === sel ? ' class="cur"' : '') + '>' + hhPad(v) + '</button>';
      }).join('') + '</div>';
    };
    var hours = [];
    for (var h = 0; h < 24; h++) hours.push(h);
    var o = hhModal('<div class="modal-box"><p>時刻を選択</p><div class="hh-dlg-cols">' +
      col(hours, hour, 'data-h') + col(mins, min, 'data-m') + '</div>' +
      '<div class="modal-actions"><button type="button" data-v="">キャンセル</button>' +
      '<button type="button" data-v="ok" class="modal-danger">決定</button></div></div>');
    o.addEventListener('click', function (ev) {
      var b = ev.target.closest('button');
      if (!b) return;
      if (b.dataset.h !== undefined) {
        hour = Number(b.dataset.h);
        o.querySelectorAll('[data-h]').forEach(function (x) { x.classList.toggle('cur', Number(x.dataset.h) === hour); });
        return;
      }
      if (b.dataset.m !== undefined) {
        min = Number(b.dataset.m);
        o.querySelectorAll('[data-m]').forEach(function (x) { x.classList.toggle('cur', Number(x.dataset.m) === min); });
        return;
      }
      if (b.dataset.v === 'ok') {
        var t = 'T' + hhPad(hour) + ':' + hhPad(min);
        if (kind === 'stime') f.start = f.start.slice(0, 10) + t;
        else f.end = f.end.slice(0, 10) + t;
      }
      o._close();
      hhRender(true);
    });
    o.querySelectorAll('.hh-dlg-col .cur').forEach(function (el) { el.scrollIntoView({ block: 'center' }); });
  }
  /* v599：名前変更は名前タップでその場入力（食事セット一覧と同じく、離れるかEnterで保存）。
     空・同名は今までのダイアログと同じ判定で止めて元の名前に戻す */
  function hhTimeNameCommit() {
    if (!hhTimeNameEditId) return;
    var id = hhTimeNameEditId, item = hhTimeItem(id);
    var input = document.getElementById('hhTimeNameEditIn');
    var name = input ? input.value.trim() : (item ? item.name : '');
    hhTimeNameEditId = null;
    if (!item || item.name === name) { hhRender(true); return; }
    if (!name) { alert('名前を入れてください'); hhRender(true); return; }
    var dup = hhData.time.items.some(function (it) {
      return !it.hidden && it.name === name && it.id !== id;
    });
    if (dup) { alert('同じ名前の項目があります'); hhRender(true); return; }
    hhSave(function () {
      var t = hhTimeItem(id);
      if (t) t.name = name;
    });
    hhRender(true);
  }
  function hhItemNameDialog() {
    var o = hhModal('<div class="modal-box"><p>項目追加</p>' +
      '<input class="hh-dlg-input" id="hhItemName" maxlength="60" placeholder="仕事・トレーニングなど" value="">' +
      '<div class="modal-actions"><button type="button" data-v="">キャンセル</button>' +
      '<button type="button" data-v="ok" class="modal-danger">追加</button></div></div>');
    var input = o.querySelector('#hhItemName');
    setTimeout(function () { input.focus(); }, 50);
    o.addEventListener('click', function (ev) {
      var b = ev.target.closest('button');
      if (!b) return;
      if (b.dataset.v === 'ok') {
        var name = input.value.trim();
        if (!name) { alert('名前を入れてください'); return; }
        var dup = hhData.time.items.some(function (it) {
          return !it.hidden && it.name === name;
        });
        if (dup) { alert('同じ名前の項目があります'); return; }
        var ok = hhSave(function () {
          hhData.time.items.push({
            id: 'ti' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7),
            name: name, top: true, hidden: false
          });
        });
        if (!ok) return;
      }
      o._close();
      hhRender(true);
    });
  }
  function hhTimeHelp() {
    var lines = [
      '項目は自分で作れます。',
      'インを押すと開始時刻が残り、アウトで閉じます。',
      '同時にインできるのは1つだけです。',
      '別の項目をインすると、前の項目はその時刻で自動アウトになります。',
      'イン忘れは、今日や過去の日の「編集」から開始と終了を入れて足せます。',
      'まだ続いている時は「イン中にする」を選びます。',
      'アウト忘れは、記録の編集で終了時刻を入れて閉じます。',
      '今日の合計は、今日始めた記録の合計です。',
      '日をまたいだ記録は、始めた日の合計に入ります。',
      'トップに出す項目は、項目ごとに選べます。',
      'イン中の項目は、出さない設定でもトップに出ます。',
      '項目を隠しても、過去の記録は残ります。'
    ];
    var o = hhModal('<div class="modal-box help-box"><div class="help-title">時間のヘルプ</div>' +
      lines.map(function (s) { return '<div class="hh-help-line">' + s + '</div>'; }).join('') +
      '<div class="modal-actions"><button type="button" data-v="">閉じる</button></div></div>');
    o.addEventListener('click', function (ev) {
      if (ev.target.closest('button')) o._close();
    });
  }
  function hhSundayOf(ds) {
    var d = new Date(ds + 'T00:00:00');
    d.setDate(d.getDate() - d.getDay());
    return d.getFullYear() + '-' + hhPad(d.getMonth() + 1) + '-' + hhPad(d.getDate());
  }
  function hhShift(ds, n) {
    var d = new Date(ds + 'T00:00:00');
    d.setDate(d.getDate() + n);
    return d.getFullYear() + '-' + hhPad(d.getMonth() + 1) + '-' + hhPad(d.getDate());
  }
  function hhCalHtml() {
    var today = hhToday(), n = new Date();
    if (!hhCalWeek) hhCalWeek = hhSundayOf(today);
    if (!hhCal) hhCal = { y: n.getFullYear(), m: n.getMonth() };
    var g = '日月火水木金土'.split('').map(function (w) { return '<div class="cal-w">' + w + '</div>'; }).join('');
    var title, atCur;
    var cell = function (s) {
      return '<div class="cal-d' + (s === today ? ' today' : '') + '"><span class="cal-date">' + Number(s.slice(8, 10)) + '</span><span class="cal-m"></span></div>';
    };
    if (!hhCalOpen) {
      for (var i = 0; i < 7; i++) g += cell(hhShift(hhCalWeek, i));
      var mid = new Date(hhShift(hhCalWeek, 3) + 'T00:00:00');
      title = mid.getFullYear() + '年' + (mid.getMonth() + 1) + '月';
      atCur = hhCalWeek >= hhSundayOf(today);
    } else {
      var first = new Date(hhCal.y, hhCal.m, 1).getDay(), len = new Date(hhCal.y, hhCal.m + 1, 0).getDate();
      atCur = hhCal.y * 12 + hhCal.m >= n.getFullYear() * 12 + n.getMonth();
      g += '<div></div>'.repeat(first);
      for (var d = 1; d <= len; d++) g += cell(hhCal.y + '-' + hhPad(hhCal.m + 1) + '-' + hhPad(d));
      g += '<div></div>'.repeat((7 - (first + len) % 7) % 7);
      title = hhCal.y + '年' + (hhCal.m + 1) + '月';
    }
    return '<div class="cal-head"><button type="button" data-hh-cal="-1" aria-label="' + (hhCalOpen ? '前の月' : '前の週') + '">‹</button>' +
      '<button type="button" class="cal-title" data-hh-cal="toggle" aria-expanded="' + hhCalOpen + '">' + title + '<span class="cal-chev">' + (hhCalOpen ? '▲' : '▼') + '</span></button>' +
      '<button type="button" data-hh-cal="1"' + (atCur ? ' disabled' : '') + ' aria-label="' + (hhCalOpen ? '次の月' : '次の週') + '">›</button></div>' +
      '<div class="cal-grid">' + g + '</div>';
  }
  function hhLegendHtml(goPage, title) {
    /* 既存枠と同じ legend 機構（extras-top.js の topLegendHtml）。無い環境でも同じ形になるよう同等の文字列を返す。
       トップの枠は回復量枠と同じ白文字・金下線の「開く ›」（.top-act）。ページ側の枠は残高設定へ行くのでシェブロンのまま（v572） */
    var acts = goPage ? '<span class="top-act">開く ›</span>' : '<span class="hh-chev">›</span>';
    if (typeof topLegendHtml === 'function') return topLegendHtml(title, acts);
    return '<legend class="top-legend"><span class="top-legend-in"><span class="top-legend-line top-legend-edge" aria-hidden="true"></span>' +
      '<span class="top-legend-title"><span class="mh-h">' + title + '</span></span>' +
      '<span class="top-legend-line top-legend-mid" aria-hidden="true"></span>' +
      '<span class="top-legend-acts">' + acts + '</span>' +
      '<span class="top-legend-line top-legend-edge" aria-hidden="true"></span></span></legend>';
  }
  function hhBalHtml(unsetText, side, topFrame) {
    var data = hhSideData(side), bal = hhBalanceIn(data), mk = hhToday().slice(0, 7), t = hhTotalsIn(data, mk);
    var balHtml = bal === null
      ? '<div class="hh-bal-unset">' + unsetText + '</div>'
      : '<div class="hh-bal">' + Math.round(bal).toLocaleString('ja-JP') + '<small>円</small></div>';
    if (side === 'life') {
      /* v588：生活費は最新の行の合計と期間付き残高。記録が無い時は残高だけ */
      var grp = hhLatestGrpIn(data);
      var lt = grp ? hhGroupTotalsIn(data, grp) : { inn: 0, out: 0 };
      var lab = grp ? hhPeriodIn(data, grp).label + '残高' : '残高';
      if (topFrame) {
        return '<div class="hh-bal-lab">' + lab + '</div>' + balHtml +
          '<div class="hh-sub hh-sub-top"><span>入金　<b>' + hhYen(lt.inn) + '</b></span><span>出金　<b>' + hhYen(lt.out) + '</b></span></div>';
      }
      return '<div class="hh-bal-lab">' + lab + '</div>' + balHtml +
        '<div class="hh-sub"><span>入った分 <b>' + hhYen(lt.inn) + '</b></span><span>出た分 <b>' + hhYen(lt.out) + '</b></span></div>';
    }
    if (topFrame) {
      /* v585：トップ枠内だけ。通帳は残高見出しなしで差異行。
         v586：今月入金／今月出金の2行 */
      return hhDiffTopHtml() + balHtml +
        '<div class="hh-sub hh-sub-top"><span>今月入金　<b>' + hhYen(t.inn) + '</b></span><span>今月出金　<b>' + hhYen(t.out) + '</b></span></div>';
    }
    return '<div class="hh-bal-lab">残高</div>' + balHtml +
      '<div class="hh-sub"><span>今月　入った分 <b>' + hhYen(t.inn) + '</b></span><span>出た分 <b>' + hhYen(t.out) + '</b></span></div>' +
      hhDiffHtml();
  }
  function hhFrameHtml(side) {
    var title = side === 'life' ? '生活費' : '通帳';
    return '<fieldset class="hh-frame" data-hh-frame="page" data-hh-side="' + side + '" role="button" tabindex="0" aria-label="' + title + 'ページを開く">' +
      hhLegendHtml(true, title) + hhBalHtml('未設定（枠をタップして残高を設定）', side, true) + '</fieldset>';
  }
  /* v578：家計簿ページは枠を外し、見出し「家計簿」はHOMEと同じ場所、右端は編集と同じ場所に白文字・金下線の「残高入力」 */
  function hhHeadHtml(side) {
    var life = side === 'life';
    return '<div class="hh-head"><div class="hh-head-row"><span class="mh-h">' + (life ? '生活費' : '通帳') + '</span>' +
      '<button type="button" class="hh-balin" data-hh-frame="balance">' + '残高入力' + '</button></div>' +
      hhBalHtml('未設定（残高入力をタップして残高を設定）', side) + '</div>';
  }
  function hhMonths(side) {
    if (side === 'life') {
      /* v588：生活費の行は所属で決まる。月が変わっただけでは空の新しい行を作らない。
         記録が1件も無い時だけ今の月の行を出す */
      var groups = hhLifeGroupsIn(hhData.life);
      return groups.length ? groups : [hhToday().slice(0, 7)];
    }
    var set = {};
    set[hhToday().slice(0, 7)] = true;
    hhSideData(side).entries.forEach(function (e) { set[hhMonthKey(e.d)] = true; });
    return Object.keys(set).sort().reverse();
  }
  var hhInlineState = { dir: 'out', name: '', amt: '' };
  function hhInlineFormHtml() {
    var f = hhInlineState;
    return '<div class="hh-inline">' +
      '<div class="hh-frow"><label>出入り</label><div class="hh-seg">' +
      '<button type="button" data-hh-idir="out" class="' + (f.dir === 'out' ? 'on' : '') + '">出る</button>' +
      '<button type="button" data-hh-idir="in" class="' + (f.dir === 'in' ? 'on' : '') + '">入る</button></div></div>' +
      '<div class="hh-frow"><label for="hhIName">名前</label><input id="hhIName" maxlength="60" placeholder="食費・日用品・現金引き出しなど" value="' + hhEsc(f.name) + '"></div>' +
      '<div class="hh-frow"><label for="hhIAmt">金額</label><input id="hhIAmt" inputmode="numeric" placeholder="円" value="' + hhEsc(f.amt) + '"></div>' +
      '<div class="hh-btns"><button type="button" class="hh-rec" data-hh-irecord="1">記録</button></div></div>';
  }
  function hhMonthBody(mk, side) {
    var data = hhSideData(side);
    var list = data.entries.filter(function (e) { return side === 'life' ? hhGrpOf(e) === mk : hhMonthKey(e.d) === mk; })
      .slice().sort(function (a, b) { return a.d > b.d ? -1 : a.d < b.d ? 1 : 0; });
    /* v575：「その日の出入り」は無くし、入った分／出た分に1件ずつ（日付・＋−・編集・☓）を出す。同じ名前も合計しない。
       v588：生活費で、行の月と違う月の記録だけ日付に月を付ける */
    var dayLabel = function (e) {
      return (side === 'life' && hhMonthKey(e.d) !== mk)
        ? Number(e.d.slice(5, 7)) + '月' + Number(e.d.slice(8, 10)) + '日'
        : Number(e.d.slice(8, 10)) + '日';
    };
    var rows = function (dir) {
      return list.filter(function (e) { return e.dir === dir; }).map(function (e) {
        return '<div class="hh-erow"><span class="hh-day">' + dayLabel(e) + '</span>' +
          '<span class="hh-nm">' + hhEsc(hhDispName(e)) + '</span>' +
          '<span class="hh-amt">' + (e.dir === 'in' ? '＋' : '−') + hhYen(e.amt) + '</span>' +
          '<button type="button" class="hh-edit" data-hh-edit="' + hhEsc(e.id) + '">編集</button>' +
          '<button type="button" class="hh-del" data-hh-del="' + hhEsc(e.id) + '" aria-label="削除">☓</button></div>';
      }).join('');
    };
    var innHtml = rows('in'), outHtml = rows('out');
    var head = '';
    if (side === 'life') {
      /* v588：前の行の残金は自動表示（記録はしない）。フォームは最新の行だけ */
      if (hhHasPrevGroupIn(data, mk)) {
        var prev = hhPrevResidualIn(data, mk);
        head += '<div class="hh-prev">前の行の残金　<b>' + (prev === null ? '未設定' : hhYen(prev)) + '</b></div>';
      }
      if (list.length && mk === hhLatestGrpIn(data)) head += hhInlineFormHtml();
    }
    return '<div class="hh-mbody">' + head +
      (innHtml ? '<div class="hh-sec">入った分</div>' + innHtml : '') +
      (outHtml ? '<div class="hh-sec">出た分</div>' + outHtml : '') +
      (list.length ? '' : '<div class="hh-note">まだ記録がありません</div>') + '</div>';
  }
  function hhRender(keepScroll) {
    var scrollY = keepScroll ? window.scrollY : 0;
    if (hhView === 'top') {
      page.innerHTML = '<div class="hh-cal">' + hhCalHtml() + '</div>' + hhTimeFrameHtml() +
        '<div class="hh-frames">' + hhFrameHtml('bank') + hhFrameHtml('life') + '</div>';
    } else if (hhView === 'time') {
      page.innerHTML = hhTimePageHtml();
    } else if (hhView === 'timeform') {
      page.innerHTML = hhTimeFormHtml();
    } else if (hhView === 'page') {
      var anims = hhMonthAnim; hhMonthAnim = null;
      var side = hhSide, data = hhSideData(side);
      var months = hhMonths(side).map(function (mk) {
        /* v588：生活費の行は所属で集計し、行名は期間表示。通帳は今まで通り暦月 */
        var life = side === 'life';
        var t = life ? hhGroupTotalsIn(data, mk) : hhTotalsIn(data, mk);
        var bal = life ? hhGroupEndIn(data, mk) : hhMonthEndIn(data, mk);
        var open = hhOpenMonth === mk;
        var y = mk.slice(0, 4), m = Number(mk.slice(5, 7));
        var rowName = life ? hhPeriodIn(data, mk).row : y + '年' + m + '月';
        var anim = anims ? anims.find(function (a) { return a.mk === mk; }) : null;
        return '<button type="button" class="hh-mrow' + (open ? ' open' : '') + '" data-hh-month="' + mk + '" aria-expanded="' + open + '">' +
          '<span class="hh-mtop"><span class="hh-mname">' + rowName + '</span>' + (life ? '' : hhStampsHtml(mk)) + '</span>' +
          '<span class="hh-mnums">' + (life ? '残り ' : '残高 ') + (bal === null ? '未設定' : hhYen(bal)) + '　入 ' + hhYen(t.inn) + '／出 ' + hhYen(t.out) + '</span>' +
          '<span class="hh-mchev' + (anim ? (anim.open ? ' anim-open' : ' anim-close') : '') + '" aria-hidden="true"></span></button>' +
          (open ? hhMonthBody(mk, side) : '');
      }).join('');
      /* v572：ページ見出し「家計簿」は枠の見出しと重なるので出さない。枠が一番上に来る */
      page.innerHTML = hhHeadHtml(side) +
        '<div class="hh-months">' + months + '</div>' +
        '<button type="button" class="hh-add" data-hh-add="1">記録</button>';
    } else if (hhView === 'form') {
      hhRenderForm();
      return;
    } else if (hhView === 'balance') {
      /* v576：いつの残高かを月で選べる。選んだ月の月末残高として記録し、以後は入−出で自動計算 */
      var curMk = hhMonthKey(hhToday());
      var lifeBal = hhSide === 'life';
      var bal2 = hhMonthEndIn(hhSideData(hhSide), curMk);
      page.innerHTML = '<div class="hh-h">' + '残高の設定' + '</div>' +
        '<div class="hh-note">' + (lifeBal
          ? '選んだ月の月末残高を入れると、以後は入った分−出た分で自動計算します。前の行の残金はそのまま繰り越されます。空にして記録すると消えます。'
          : '選んだ月の月末残高を入れると、以後は入った分−出た分で自動計算します。<br>通帳の実際の残高も入れると、差が出て検算できます。空にして記録すると消えます。') + '</div>' +
        '<div class="hh-form">' +
        '<div class="hh-frow"><label for="hhBalMonth">' + 'いつの残高' + '</label><span class="hh-selwrap"><select id="hhBalMonth">' + hhMonthOptions(curMk, hhSide) + '</select><span class="hh-selchev" aria-hidden="true"></span></span></div>' +
        '<div class="hh-frow"><label for="hhBalIn">' + '月末残高' + '</label><input id="hhBalIn" inputmode="numeric" placeholder="円" value="' + (bal2 === null ? '' : Math.round(bal2)) + '"></div>' +
        (lifeBal ? '' : '<div class="hh-frow"><label for="hhPassIn">通帳残高</label><input id="hhPassIn" inputmode="numeric" placeholder="円（検算用）" value="' + (hhData.passbook === null ? '' : hhData.passbook) + '"></div>') +
        '<div class="hh-btns"><button type="button" class="hh-rec" data-hh-balsave="1">記録</button>' +
        '<button type="button" class="hh-end" data-hh-balend="1">終了</button></div></div>';
      var balMonthEl = document.getElementById('hhBalMonth');
      var balWrap = balMonthEl.parentNode;
      balMonthEl.addEventListener('pointerdown', function () { balWrap.classList.add('open'); });
      balMonthEl.addEventListener('focus', function () { balWrap.classList.add('open'); });
      balMonthEl.addEventListener('blur', function () { balWrap.classList.remove('open'); });
      balMonthEl.addEventListener('change', function () {
        balWrap.classList.remove('open');
        var b = hhMonthEndIn(hhSideData(hhSide), balMonthEl.value);
        document.getElementById('hhBalIn').value = b === null ? '' : Math.round(b);
      });
    }
    window.scrollTo(0, scrollY);
  }
  function hhMonthOptions(sel, side) {
    var n = new Date(), cur = n.getFullYear() * 12 + n.getMonth(), html = '';
    var oldest = cur - 35;
    hhSideData(side || hhSide).entries.forEach(function (e) {
      var v = Number(e.d.slice(0, 4)) * 12 + Number(e.d.slice(5, 7)) - 1;
      if (v < oldest) oldest = v;
    });
    for (var v = cur; v >= oldest; v--) {
      var y = Math.floor(v / 12), m = v % 12 + 1, mk = y + '-' + hhPad(m);
      html += '<option value="' + mk + '"' + (mk === sel ? ' selected' : '') + '>' + y + '年' + m + '月</option>';
    }
    return html;
  }
  function hhDayOptions(mk, sel) {
    var y = Number(mk.slice(0, 4)), m = Number(mk.slice(5, 7));
    var len = new Date(y, m, 0).getDate();
    if (mk === hhToday().slice(0, 7)) len = Math.min(len, Number(hhToday().slice(8, 10)));
    var html = '';
    for (var d = 1; d <= len; d++) html += '<option value="' + d + '"' + (d === sel ? ' selected' : '') + '>' + d + '日</option>';
    return html;
  }
  var hhFormState = null;
  function hhRenderForm() {
    var f = hhFormState;
    var stacked = hhStacked.map(function (e) {
      return '<div class="hh-erow"><span class="hh-day">' + Number(e.d.slice(8, 10)) + '日</span><span class="hh-nm">' + hhEsc(hhDispName(e)) + '</span><span class="hh-amt">' + (e.dir === 'in' ? '＋' : '−') + hhYen(e.amt) + '</span></div>';
    }).join('');
    page.innerHTML = '<div class="hh-h">' + (hhEditId ? '記録を直す' : '記録') + '</div>' +
      '<div class="hh-form">' +
      '<div class="hh-frow"><label for="hhMonth">入れる月</label><span class="hh-selwrap"><select id="hhMonth">' + hhMonthOptions(f.mk) + '</select><span class="hh-selchev" aria-hidden="true"></span></span></div>' +
      '<div class="hh-frow"><label for="hhDay">日</label><span class="hh-selwrap"><select id="hhDay">' + hhDayOptions(f.mk, f.day) + '</select><span class="hh-selchev" aria-hidden="true"></span></span></div>' +
      '<div class="hh-frow"><label>出入り</label><div class="hh-seg">' +
      '<button type="button" data-hh-dir="out" class="' + (f.dir === 'out' ? 'on' : '') + '">出る</button>' +
      '<button type="button" data-hh-dir="in" class="' + (f.dir === 'in' ? 'on' : '') + '">入る</button></div></div>' +
      '<div class="hh-frow"><label for="hhName">名前</label><input id="hhName" maxlength="60" placeholder="' + (hhSide === 'life' ? '食費・日用品・現金引き出しなど' : '給料・電気・現金引き出しなど') + '" value="' + hhEsc(f.name) + '"></div>' +
      (hhSide === 'life' ? '' : '<div class="hh-frow"><label for="hhSub">現金の名前</label><input id="hhSub" maxlength="60" placeholder="現金引き出しの時だけ必須" value="' + hhEsc(f.sub) + '"></div>') +
      '<div class="hh-frow"><label for="hhAmt">金額</label><input id="hhAmt" inputmode="numeric" placeholder="円" value="' + hhEsc(f.amt) + '"></div>' +
      '<div class="hh-btns"><button type="button" class="hh-rec" data-hh-record="1">記録</button>' +
      '<button type="button" class="hh-end" data-hh-end="1">終了</button></div></div>' +
      (stacked ? '<div class="hh-stacked"><div class="hh-sec">入れた分</div>' + stacked + '</div>' : '');
    /* シェブロンの回転（v573）：選択欄に触れたら上向き、選び終わる・離れたら下向きへ戻す */
    page.querySelectorAll('.hh-selwrap select').forEach(function (sel) {
      var wrap = sel.parentNode;
      sel.addEventListener('pointerdown', function () { wrap.classList.add('open'); });
      sel.addEventListener('focus', function () { wrap.classList.add('open'); });
      sel.addEventListener('blur', function () { wrap.classList.remove('open'); });
      sel.addEventListener('change', function () { wrap.classList.remove('open'); });
    });
    var monthEl = document.getElementById('hhMonth');
    monthEl.addEventListener('change', function () {
      hhFormState.mk = monthEl.value;
      var len = new Date(Number(hhFormState.mk.slice(0, 4)), Number(hhFormState.mk.slice(5, 7)), 0).getDate();
      if (hhFormState.day > len) hhFormState.day = len;
      hhSyncForm();
      hhRenderForm();
    });
  }
  function hhSyncForm() {
    if (!hhFormState) return;
    var g = function (id) { var el = document.getElementById(id); return el ? el.value : ''; };
    hhFormState.mk = g('hhMonth') || hhFormState.mk;
    hhFormState.day = Number(g('hhDay')) || hhFormState.day;
    hhFormState.name = g('hhName');
    hhFormState.sub = g('hhSub');
    hhFormState.amt = g('hhAmt');
  }
  function hhOpenForm(entry) {
    var today = hhToday();
    hhEditId = entry ? entry.id : null;
    hhStacked = [];
    hhFormState = entry
      ? { mk: entry.d.slice(0, 7), day: Number(entry.d.slice(8, 10)), dir: entry.dir, name: entry.name, sub: entry.sub || '', amt: String(entry.amt) }
      : { mk: today.slice(0, 7), day: Number(today.slice(8, 10)), dir: 'out', name: '', sub: '', amt: '' };
    hhView = 'form';
    hhRender();
  }
  function hhRecord() {
    hhSyncForm();
    var f = hhFormState;
    var name = (f.name || '').trim(), sub = (f.sub || '').trim();
    var amt = Number(String(f.amt).replace(/[^0-9]/g, ''));
    if (!name) { alert('名前を入れてください'); return; }
    if (hhSide !== 'life' && name.indexOf('現金引き出し') >= 0 && !sub) { alert('現金引き出しには名前が必要です'); return; }
    if (!amt || amt <= 0) { alert('金額を入れてください'); return; }
    var d = f.mk + '-' + hhPad(f.day);
    if (!hhIsDate(d) || d > hhToday()) { alert('日付を確認してください'); return; }
    var saved = null;
    var data = hhSideData(hhSide);
    var ok = hhSave(function () {
      if (hhEditId) {
        var e = data.entries.find(function (x) { return x.id === hhEditId; });
        if (!e) return false;
        /* v588：生活費は編集で日付を直しても所属する行は自動で移らない */
        if (hhSide === 'life') e.grp = hhGrpOf(e);
        e.d = d; e.name = name; e.sub = hhSide === 'life' ? '' : sub; e.dir = f.dir; e.amt = Math.round(amt);
        saved = e;
      } else {
        saved = { id: (hhSide === 'life' ? 'hl' : 'hh') + Date.now().toString(36) + Math.random().toString(36).slice(2, 7), d: d, name: name, sub: hhSide === 'life' ? '' : sub, dir: f.dir, amt: Math.round(amt) };
        /* v588：下の記録から入れた生活費は、選んだ月の行に入る */
        if (hhSide === 'life') saved.grp = f.mk;
        data.entries.push(saved);
      }
      data.entries.sort(function (a, b) { return a.d < b.d ? -1 : a.d > b.d ? 1 : 0; });
    });
    if (!ok) return;
    if (hhEditId) {
      hhEditId = null;
      hhOpenMonth = hhSide === 'life' && saved ? hhGrpOf(saved) : f.mk;
      hhView = 'page';
      hhRender();
      return;
    }
    hhStacked.unshift(saved);
    f.name = ''; f.sub = ''; f.amt = ''; /* 月・日・出入りはそのまま、名前・現金の名前・金額を空にして続けて入れる（v573） */
    hhRenderForm();
    var nameEl = document.getElementById('hhName');
    if (nameEl) nameEl.focus();
  }

  /* v588：最新の行の中のフォームから記録する。日付は今日、所属は最新の行のまま */
  function hhInlineRecord() {
    var nameEl = document.getElementById('hhIName'), amtEl = document.getElementById('hhIAmt');
    var name = nameEl ? nameEl.value.trim() : '';
    var amt = Number(String(amtEl ? amtEl.value : '').replace(/[^0-9]/g, ''));
    if (!name) { alert('名前を入れてください'); return; }
    if (!amt || amt <= 0) { alert('金額を入れてください'); return; }
    var grp = hhLatestGrpIn(hhData.life);
    if (!grp) return;
    var ok = hhSave(function () {
      hhData.life.entries.push({
        id: 'hl' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7),
        d: hhToday(), name: name, sub: '', dir: hhInlineState.dir, amt: Math.round(amt), grp: grp
      });
      hhData.life.entries.sort(function (a, b) { return a.d < b.d ? -1 : a.d > b.d ? 1 : 0; });
    });
    if (!ok) return;
    hhInlineState.name = ''; hhInlineState.amt = '';
    hhOpenMonth = grp;
    hhRender(true);
    var next = document.getElementById('hhIName');
    if (next) next.focus();
  }

  function hhEnter() {
    document.body.classList.add('hh-on');
    hhView = 'top';
    hhCalOpen = false;
    hhCalWeek = hhSundayOf(hhToday());
    var n = new Date();
    hhCal = { y: n.getFullYear(), m: n.getMonth() };
    hhRender();
  }
  function hhExitToTrain() {
    document.body.classList.remove('hh-on');
    /* 行く前のページ（重なりの層）に戻さず、必ずトレーニングトップへ（v570）。
       enterTop だけでは層が残り、真ん中の○が光ったまま短タップが無効になった */
    if (typeof removeSheet === 'function') removeSheet();
    if (typeof closeEditor === 'function') closeEditor();
    if (typeof removeDetail === 'function') removeDetail();
    if (typeof removeMyFoodPage === 'function') removeMyFoodPage();
    if (typeof window.goCalendar === 'function') window.goCalendar();
    if (typeof enterTop === 'function') enterTop();
  }
  window.hhEnter = hhEnter;
  window.hhState = function () { return { on: document.body.classList.contains('hh-on'), view: hhView, side: hhSide, entries: hhData.entries.length, balance: hhBalance(), lifeEntries: hhData.life.entries.length, lifeBalance: hhLifeBalance(), timeItems: hhData.time.items.length, timeEntries: hhData.time.entries.length, timeOpen: !!hhOpenEntry() }; };
  window.hhCalc = { sanitize: hhSanitize, balance: hhBalance, monthEnd: hhMonthEndBalance, totals: hhMonthTotals, checked: hhIsChecked, checkedIn: hhCheckedIn, bonusIn: hhBonusIn, balanceIn: hhBalanceIn, monthEndIn: hhMonthEndIn, totalsIn: hhTotalsIn, grpOf: hhGrpOf, lifeGroupsIn: hhLifeGroupsIn, latestGrpIn: hhLatestGrpIn, groupTotalsIn: hhGroupTotalsIn, groupEndIn: hhGroupEndIn, hasPrevGroupIn: hhHasPrevGroupIn, prevResidualIn: hhPrevResidualIn, periodIn: hhPeriodIn, sanitizeTime: hhSanitizeTime, timeValidate: hhTimeValidate, todayTotal: hhTodayTotal, dayTotals: hhDayTotals, durLabel: hhDurLabel };
  /* 経過表示は生活管理側を開いている間だけ更新する。裏で数え続けない */
  setInterval(function () {
    if (!document.body.classList.contains('hh-on')) return;
    if (hhView !== 'top' && hhView !== 'time') return;
    if (document.getElementById('modal')) return;
    if (hhTimeNameEditId) return; /* v599：名前入力中は描き直して入力を消さない */
    if (hhOpenEntry()) hhRender(true);
  }, 20000);

  /* v599：名前入力は離れたら保存、Enterは離れるのと同じ */
  page.addEventListener('focusout', function (ev) {
    if (ev.target && ev.target.id === 'hhTimeNameEditIn') hhTimeNameCommit();
  });
  page.addEventListener('keydown', function (ev) {
    if (ev.target && ev.target.id === 'hhTimeNameEditIn' && ev.key === 'Enter') {
      ev.preventDefault();
      ev.target.blur();
    }
  });

  page.addEventListener('click', function (ev) {
    var t = ev.target.closest('[data-hh-frame],[data-hh-month],[data-hh-add],[data-hh-edit],[data-hh-del],[data-hh-dir],[data-hh-record],[data-hh-end],[data-hh-balsave],[data-hh-balend],[data-hh-cal],[data-hh-idir],[data-hh-irecord],[data-hh-time-open],[data-hh-tin],[data-hh-tout],[data-hh-tday],[data-hh-tedit],[data-hh-tedit-day],[data-hh-tdel],[data-hh-tadd-item],[data-hh-trename],[data-hh-thide],[data-hh-ttop],[data-hh-tmove],[data-hh-thelp],[data-hh-tpick],[data-hh-tmode],[data-hh-tsave],[data-hh-tend]');
    if (!t) return;
    if (t.dataset.hhCal) {
      var v = t.dataset.hhCal, today = hhToday(), n = new Date();
      if (v === 'toggle') {
        hhCalOpen = !hhCalOpen;
        if (hhCalOpen) { var mid = new Date(hhShift(hhCalWeek, 3) + 'T00:00:00'); hhCal = { y: mid.getFullYear(), m: mid.getMonth() }; }
      } else if (!hhCalOpen) {
        var next = hhShift(hhCalWeek, 7 * Number(v));
        if (next > hhSundayOf(today)) return;
        hhCalWeek = next;
      } else {
        var tot = hhCal.y * 12 + hhCal.m + Number(v);
        if (tot > n.getFullYear() * 12 + n.getMonth()) return;
        hhCal = { y: Math.floor(tot / 12), m: tot % 12 };
      }
      hhRender();
      return;
    }
    if (t.dataset.hhTimeOpen) { hhTimeOpenDay = null; hhView = 'time'; hhRender(); return; }
    if (t.dataset.hhTin) {
      if (hhTimeBusy) return;
      hhTimeBusy = true;
      setTimeout(function () { hhTimeBusy = false; }, 350);
      var tinId = t.dataset.hhTin, tinNow = hhNowDt();
      if (hhSave(function () {
        var open = hhOpenEntry();
        if (open && open.item !== tinId) {
          if (hhDtMin(tinNow) > hhDtMin(open.start)) open.end = tinNow;
          else hhData.time.entries = hhData.time.entries.filter(function (e) { return e.id !== open.id; });
        }
        if (!hhOpenEntry()) {
          hhData.time.entries.push({
            id: 'te' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7),
            item: tinId, start: tinNow, end: null
          });
        }
      })) hhRender(true);
      return;
    }
    if (t.dataset.hhTout) {
      if (hhTimeBusy) return;
      hhTimeBusy = true;
      setTimeout(function () { hhTimeBusy = false; }, 350);
      var toutId = t.dataset.hhTout, toutNow = hhNowDt();
      if (hhSave(function () {
        var e = hhData.time.entries.find(function (x) { return x.id === toutId; });
        if (!e || e.end) return;
        if (hhDtMin(toutNow) > hhDtMin(e.start)) e.end = toutNow;
        else hhData.time.entries = hhData.time.entries.filter(function (x) { return x.id !== toutId; });
      })) hhRender(true);
      return;
    }
    if (t.dataset.hhTday) {
      hhTimeOpenDay = hhTimeOpenDay === t.dataset.hhTday ? null : t.dataset.hhTday;
      hhRender(true);
      return;
    }
    if (t.dataset.hhTedit) {
      var te = hhData.time.entries.find(function (x) { return x.id === t.dataset.hhTedit; });
      if (te) hhOpenTimeForm(te);
      return;
    }
    if (t.dataset.hhTeditDay) {
      if (!hhData.time.items.some(function (it) { return !it.hidden; })) { alert('先に項目追加してください'); return; }
      hhOpenTimeForm(null, t.dataset.hhTeditDay);
      return;
    }
    if (t.dataset.hhTdel) {
      var tdelId = t.dataset.hhTdel;
      var tdelEntry = hhData.time.entries.find(function (x) { return x.id === tdelId; });
      var doTDel = function () {
        if (hhSave(function () {
          hhData.time.entries = hhData.time.entries.filter(function (x) { return x.id !== tdelId; });
        })) hhRender(true);
      };
      if (typeof askConfirm === 'function' && tdelEntry) {
        var tdelItem = hhTimeItem(tdelEntry.item);
        askConfirm('「' + hhEsc(tdelItem ? tdelItem.name : '') + '」' + hhEsc(hhDtLabel(tdelEntry.start)) +
          'の記録を消します。よろしいですか？', '消す').then(function (yes) { if (yes) doTDel(); });
      } else doTDel();
      return;
    }
    if (t.dataset.hhTaddItem) { hhItemNameDialog(); return; }
    if (t.dataset.hhTrename) {
      hhTimeNameEditId = t.dataset.hhTrename;
      hhRender(true);
      setTimeout(function () {
        var i = document.getElementById('hhTimeNameEditIn');
        if (i) { i.focus(); try { i.select(); } catch (e) {} }
      }, 30);
      return;
    }
    if (t.dataset.hhThide) {
      var thideId = t.dataset.hhThide;
      if (hhSave(function () { var it = hhTimeItem(thideId); if (it) it.hidden = !it.hidden; })) hhRender(true);
      return;
    }
    if (t.dataset.hhTtop) {
      var ttopId = t.dataset.hhTtop;
      if (hhSave(function () { var it = hhTimeItem(ttopId); if (it) it.top = !it.top; })) hhRender(true);
      return;
    }
    if (t.dataset.hhTmove) {
      var tmoveId = t.dataset.hhTmove, tmoveDir = Number(t.dataset.hhDir2);
      if (hhSave(function () {
        var idx = hhData.time.items.findIndex(function (it) { return it.id === tmoveId; });
        var to = idx + tmoveDir;
        if (idx < 0 || to < 0 || to >= hhData.time.items.length) return;
        var tmp = hhData.time.items[idx];
        hhData.time.items[idx] = hhData.time.items[to];
        hhData.time.items[to] = tmp;
      })) hhRender(true);
      return;
    }
    if (t.dataset.hhThelp) { hhTimeHelp(); return; }
    if (t.dataset.hhTpick) {
      var pick = t.dataset.hhTpick;
      if (pick === 'item') hhPickItem();
      else if (pick === 'sdate' || pick === 'edate') hhPickDate(pick);
      else hhPickTime(pick);
      return;
    }
    if (t.dataset.hhTmode) {
      hhTimeForm.open = t.dataset.hhTmode === 'open';
      hhRender(true);
      return;
    }
    if (t.dataset.hhTsave) {
      var f = hhTimeForm, err = hhTimeValidate(f);
      if (err) { alert(err); return; }
      if (hhSave(function () {
        if (f.open) {
          var open2 = hhOpenEntry();
          if (open2 && open2.id !== f.id) open2.end = f.start;
        }
        if (f.id) {
          var e2 = hhData.time.entries.find(function (x) { return x.id === f.id; });
          if (!e2) return false;
          e2.item = f.item; e2.start = f.start; e2.end = f.open ? null : f.end;
        } else {
          hhData.time.entries.push({
            id: 'te' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7),
            item: f.item, start: f.start, end: f.open ? null : f.end
          });
        }
        hhData.time.entries.sort(function (a, b) { return a.start < b.start ? -1 : a.start > b.start ? 1 : 0; });
      })) {
        hhTimeLastItem = f.item;
        hhView = 'time';
        hhRender();
      }
      return;
    }
    if (t.dataset.hhTend) { hhView = 'time'; hhRender(); return; }
    if (t.dataset.hhFrame === 'time') {
      if (hhFrameBusy) return;
      hhFrameBusy = true;
      t.classList.add('hh-pressed');
      setTimeout(function () { t.classList.remove('hh-pressed'); hhFrameBusy = false; hhTimeOpenDay = null; hhView = 'time'; hhRender(); }, 230);
      return;
    }
    if (t.dataset.hhFrame === 'page') {
      /* v578：トレーニングトップ枠と同じく光を見せてから進む（230ms）。遅延中の再タップは無視 */
      if (hhFrameBusy) return;
      hhFrameBusy = true;
      hhSide = t.dataset.hhSide === 'life' ? 'life' : 'bank';
      hhOpenMonth = null;
      t.classList.add('hh-pressed');
      setTimeout(function () { t.classList.remove('hh-pressed'); hhFrameBusy = false; hhView = 'page'; hhRender(); }, 230);
      return;
    }
    if (t.dataset.hhFrame === 'balance') { hhView = 'balance'; hhRender(); return; }
    if (t.dataset.hhMonth) {
      var prevMonth = hhOpenMonth;
      hhOpenMonth = hhOpenMonth === t.dataset.hhMonth ? null : t.dataset.hhMonth;
      hhMonthAnim = [];
      if (prevMonth && prevMonth !== t.dataset.hhMonth) hhMonthAnim.push({ mk: prevMonth, open: false });
      hhMonthAnim.push({ mk: t.dataset.hhMonth, open: hhOpenMonth === t.dataset.hhMonth });
      hhRender();
      return;
    }
    if (t.dataset.hhAdd) { hhOpenForm(null); return; }
    if (t.dataset.hhEdit) {
      var e = hhSideData(hhSide).entries.find(function (x) { return x.id === t.dataset.hhEdit; });
      if (e) hhOpenForm(e);
      return;
    }
    if (t.dataset.hhDel) {
      var delId = t.dataset.hhDel;
      var delData = hhSideData(hhSide);
      var delEntry = delData.entries.find(function (x) { return x.id === delId; });
      var doDel = function () {
        if (hhSave(function () { delData.entries = delData.entries.filter(function (x) { return x.id !== delId; }); })) hhRender();
      };
      if (typeof askConfirm === 'function' && delEntry) {
        askConfirm('「' + hhEsc(hhDispName(delEntry)) + '」' + hhYen(delEntry.amt) + 'を消します。よろしいですか？', '消す').then(function (yes) { if (yes) doDel(); });
      } else doDel();
      return;
    }
    if (t.dataset.hhIdir) {
      /* v588：行の中のフォームの出入り切替は描き直さず、入力中の名前・金額を消さない */
      hhInlineState.dir = t.dataset.hhIdir;
      page.querySelectorAll('[data-hh-idir]').forEach(function (b) { b.classList.toggle('on', b.dataset.hhIdir === hhInlineState.dir); });
      return;
    }
    if (t.dataset.hhIrecord) { hhInlineRecord(); return; }
    if (t.dataset.hhDir) { hhSyncForm(); hhFormState.dir = t.dataset.hhDir; hhRenderForm(); return; }
    if (t.dataset.hhRecord) { hhRecord(); return; }
    if (t.dataset.hhEnd) { hhEditId = null; hhView = 'page'; hhRender(); return; }
    if (t.dataset.hhBalsave) {
      var balIn = document.getElementById('hhBalIn').value.replace(/[^0-9-]/g, '');
      var passEl = document.getElementById('hhPassIn');
      var passIn = passEl ? passEl.value.replace(/[^0-9-]/g, '') : '';
      var balMk = document.getElementById('hhBalMonth').value;
      var balData = hhSideData(hhSide);
      var ok2 = hhSave(function () {
        /* v576：選んだ月の月末残高になるよう base を逆算する（その月までの入−出を差し引く）。
           v577：空で記録したら残高の設定を消して未設定に戻す。v584：生活費側も同じ持ち方（繰り越しは月末の残りがそのまま次月の原資になる） */
        if (balIn === '') balData.base = null;
        else if (isFinite(Number(balIn))) {
          balData.base = Math.round(Number(balIn)) - hhSum(balData.entries.filter(function (e) { return hhMonthKey(e.d) <= balMk; }));
        }
        if (hhSide === 'life') return;
        hhData.passbook = (passIn !== '' && isFinite(Number(passIn))) ? Math.round(Number(passIn)) : null;
        /* v582：通帳残高と現在の残高が合ったら、今月を検算として残す（その時点の月末残高を保存）。
           合わなかったら今月の検算記録は消す。通帳残高を空にしただけでは過去の検算は消さない */
        if (hhData.passbook !== null) {
          var curMk2 = hhToday().slice(0, 7), balNow = hhBalance();
          if (balNow !== null && Math.round(balNow) === hhData.passbook) hhData.checks[curMk2] = Math.round(hhMonthEndBalance(curMk2));
          else delete hhData.checks[curMk2];
        }
      });
      if (ok2) { hhView = 'page'; hhRender(); }
      return;
    }
    if (t.dataset.hhBalend) { hhView = 'page'; hhRender(); return; }
  });

  /* ===== 入口：真ん中の○の長押しで選択（どの画面でも） ===== */
  var hhMenuOpen = false;
  function hhShowMenu() {
    var onLife = document.body.classList.contains('hh-on');
    menu.querySelectorAll('button').forEach(function (b) {
      var mine = (b.dataset.hhGo === 'life') === onLife;
      b.classList.toggle('on', mine);
      b.querySelector('.hh-dot').textContent = mine ? '●' : '';
    });
    menu.classList.add('show');
    hhMenuOpen = true;
  }
  function hhHideMenu() { menu.classList.remove('show'); hhMenuOpen = false; }
  menu.addEventListener('click', function (ev) {
    var b = ev.target.closest('[data-hh-go]');
    if (!b) return;
    hhHideMenu();
    try { navigator.vibrate && navigator.vibrate(10); } catch (e) {}
    if (b.dataset.hhGo === 'life') hhEnter();
    else hhExitToTrain();
  });
  document.addEventListener('pointerdown', function (ev) {
    if (hhMenuOpen && !menu.contains(ev.target)) hhHideMenu();
  }, true);

  var lpTimer = null, lpFired = false, lpStart = null;
  document.addEventListener('pointerdown', function (ev) {
    var c = ev.target.closest ? ev.target.closest('.nav-c') : null;
    if (!c) return;
    lpFired = false;
    lpStart = { x: ev.clientX, y: ev.clientY };
    clearTimeout(lpTimer);
    lpTimer = setTimeout(function () {
      lpFired = true;
      try { navigator.vibrate && navigator.vibrate(15); } catch (e) {}
      if (hhMenuOpen) hhHideMenu(); else hhShowMenu();
    }, 450);
  }, true);
  document.addEventListener('pointermove', function (ev) {
    if (lpStart && (Math.abs(ev.clientX - lpStart.x) > 10 || Math.abs(ev.clientY - lpStart.y) > 10)) {
      clearTimeout(lpTimer);
      lpStart = null;
    }
  }, true);
  ['pointerup', 'pointercancel'].forEach(function (type) {
    document.addEventListener(type, function () { clearTimeout(lpTimer); lpStart = null; }, true);
  });
  document.addEventListener('contextmenu', function (ev) {
    if (ev.target.closest && ev.target.closest('.nav-c')) ev.preventDefault();
  }, true);
  document.addEventListener('click', function (ev) {
    var c = ev.target.closest ? ev.target.closest('.nav-c') : null;
    if (!c) return;
    if (lpFired) { /* 長押しの後の短タップ扱いを止める */
      lpFired = false;
      ev.preventDefault();
      ev.stopPropagation();
      return;
    }
    if (c.closest('#hhNav')) { /* 家計簿側の短タップは家計簿トップ */
      ev.preventDefault();
      ev.stopPropagation();
      hhHideMenu();
      hhView = 'top';
      hhCalOpen = false;
      hhCalWeek = hhSundayOf(hhToday());
      hhRender();
    }
  }, true);
})();
