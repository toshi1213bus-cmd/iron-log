
/* =====================================================================
   index.html のスクリプト：データ・保存・フォーム・履歴リスト・バックアップ
   （ホーム／カレンダー／日付シート／メニュー編集／テンキー／タブの画面は extras.js）

   ■ データの流れ（どこで変わり、どこで描かれるか）
     1. 操作（onclick など）→ 下の「操作（アクション）」の関数
        saveWorkout / saveCardio / deleteWorkout / deleteCardio / updateDayPpl / importFromJsonText
        （メニューの変更は extras.js の tplSelect・メニュー編集の保存。どちらも同じ transact を通る）
        PR更新の判定・演出（金色モーダル＋バイブ）は extras.js の prSnap / prCheck / showPRModal を saveWorkout から呼ぶ
     2. 記録・有酸素・部位・メニューの変更は必ず transact() を通す。
        メモリと保存領域をまとめて退避 → 変更 → 保存し、失敗・例外のときは両方を元へ戻して false を返す
     3. 画面の更新は requestRender(scope) だけ（実体は extras.js の paint）。1つの操作につき1回だけ呼ぶ
        scope … 'w'：トレ記録・部位 ／ 'c'：有酸素 ／ 'menu'：メニュー ／ 'all'：すべて
   ===================================================================== */
const ID_RE = /^[A-Za-z0-9._-]{1,40}$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
/* 日の種類の全語彙（分割ごとの日の種類はすべてここから使う。名前が PPL_TYPES なのは歴史的経緯で、PPL 専用ではない） */
const PPL_TYPES = ['PUSH', 'PULL', 'LEGS', 'PPL_OTHER', 'UPPER', 'LOWER', 'UL_OTHER', 'FULL', 'FB_OTHER', 'CHEST', 'BACK', 'LEG', 'SHOULDER', 'BRO_OTHER', 'A', 'B', 'OTHER'];
/* Other は表示名を全分割で Other にそろえ、記録側の名前だけ分割ごとに分ける（v460）。
   OTHER は分割が分からない過去分として残し、全分割共通で扱う。新しく記録・指定する Other は分割付きの名前になる */
const OTHER_TYPE_OF = { PPL: 'PPL_OTHER', UL: 'UL_OTHER', FB: 'FB_OTHER', BRO: 'BRO_OTHER' };
const SPLIT_OF_OTHER_TYPE = { PPL_OTHER: 'PPL', UL_OTHER: 'UL', FB_OTHER: 'FB', BRO_OTHER: 'BRO' };
const isOtherType = t => t === 'OTHER' || Object.prototype.hasOwnProperty.call(SPLIT_OF_OTHER_TYPE, t);
const otherTypeForSplit = id => OTHER_TYPE_OF[id] || 'PPL_OTHER';
const splitOfOtherType = t => SPLIT_OF_OTHER_TYPE[t] || null;
const typeForSplit = (t, id) => t === 'OTHER' ? otherTypeForSplit(id) : t;
/* その分割の日に数えるか。過去の共通 OTHER は、その分割の Other として数える */
const typeMatchesSplitDay = (actual, expected, id) => actual === expected || (actual === 'OTHER' && expected === otherTypeForSplit(id));
/* トレーニング分割法の定義（日の並び順・分析の対象にする日の列・表示名・並びの説明・部位説明文・回復目安・部位別ブロックの見出し）。
   分割の定義はここだけに置き、ローテーション・ホーム・分析はこの定義を読む。
   days は PPL_TYPES の語彙で書き、analysisDays は days の部分集合にする */
const SPLITS = {
  PPL: {
    name: 'PPL',
    gloss: '押す・引く・脚＋その他',
    days: ['PUSH', 'PULL', 'LEGS', 'PPL_OTHER'],
    analysisDays: ['PUSH', 'PULL', 'LEGS'],
    daysLine: 'PUSH → PULL → LEGS → Other',
    sub: { PUSH: '胸・肩・三頭', PULL: '背中・二頭', LEGS: '脚', PPL_OTHER: 'その他' },
    recH: { PUSH: 48, PULL: 60, LEGS: 72, PPL_OTHER: 36 },
    musGroups: [
      ['PUSH', ['chest', 'upperChest', 'deltFront', 'deltSide', 'triceps']],
      ['PULL', ['deltRear', 'lats', 'upperBack', 'erector', 'biceps', 'forearm']],
      ['LEGS', ['quads', 'hams', 'glutes', 'calves']],
      ['PPL_OTHER', ['abs']]
    ]
  },
  UL: {
    name: 'Upper / Lower',
    gloss: '上半身・下半身＋その他',
    days: ['UPPER', 'LOWER', 'UL_OTHER'],
    analysisDays: ['UPPER', 'LOWER'],
    daysLine: 'Upper → Lower → Other',
    sub: { UPPER: '胸・肩・背中・腕', LOWER: '脚・お尻', UL_OTHER: 'その他' },
    recH: { UPPER: 60, LOWER: 72, UL_OTHER: 36 },
    musGroups: [
      ['UPPER', ['chest', 'upperChest', 'deltFront', 'deltSide', 'triceps', 'deltRear', 'lats', 'upperBack', 'erector', 'biceps']],
      ['LOWER', ['quads', 'hams', 'glutes', 'calves']],
      ['UL_OTHER', null] /* null は「他の見出しに入らない残りの部位全部」。Other はなんでもいいカテゴリなので部位を固定しない（固定すると部位が部位別ブロックから消える） */
    ]
  },
  FB: {
    name: 'Full Body',
    gloss: '全身＋その他',
    days: ['FULL', 'FB_OTHER'],
    analysisDays: ['FULL'],
    daysLine: 'Full Body → Other',
    sub: { FULL: '全身', FB_OTHER: 'その他' },
    recH: { FULL: 72, FB_OTHER: 36 },
    labels: { FULL: 'FULL BODY' }, /* 大見出し（ホーム・トップの今日の部位）だけの表示名。無い分割・タイプはタイプ文字列そのまま */
    musGroups: [
      ['FULL', ['chest', 'upperChest', 'deltFront', 'deltSide', 'deltRear', 'triceps', 'lats', 'upperBack', 'erector', 'biceps', 'forearm', 'quads', 'hams', 'glutes', 'calves', 'abs']], /* 全16部位を MUSCLE_IDS の定義順に */
      ['FB_OTHER', null] /* null は「他の見出しに入らない残りの部位全部」。FB では FULL が全部位を含むため残りは0件になる（描画側で空の見出しは出さない） */
    ]
  },
  AB: {
    name: 'A/B Full Body',
    gloss: '全身A・Bを交互に。週3回向け',
    days: ['A', 'B'],
    analysisDays: ['A', 'B'],
    daysLine: 'A → B',
    sub: { A: '全身', B: '全身' },
    recH: { A: 72, B: 72 },
    musGroups: [
      ['A/B', ['chest', 'upperChest', 'deltFront', 'deltSide', 'deltRear', 'triceps', 'lats', 'upperBack', 'erector', 'biceps', 'forearm', 'quads', 'hams', 'glutes', 'calves', 'abs']] /* 部位別ブロックは見出し「A/B」1つに全16部位、数字はA+B合算（v568）。A/B別の見出しにすると16部位が重複し、効率の段も割れて嘘が出るため */
    ]
  },
  BRO: {
    name: 'Bro Split',
    gloss: '胸・背中・脚・肩腕＋その他',
    days: ['CHEST', 'BACK', 'LEG', 'SHOULDER', 'BRO_OTHER'],
    analysisDays: ['CHEST', 'BACK', 'LEG', 'SHOULDER'],
    daysLine: 'Chest → Back → Legs → Shoulder & Arms → Other',
    sub: { CHEST: '胸', BACK: '背中', LEG: '脚', SHOULDER: '肩・腕', BRO_OTHER: 'その他' },
    recH: { CHEST: 72, BACK: 72, LEG: 72, SHOULDER: 60, BRO_OTHER: 36 },
    labels: { LEG: 'LEGS' }, /* 脚メニューは PPL の LEGS と分けるため新タイプ LEG。大見出しだけ LEGS 表示（小ラベルは LEG） */
    musGroups: [
      ['CHEST', ['chest', 'upperChest']],
      ['BACK', ['lats', 'upperBack', 'erector']],
      ['LEG', ['quads', 'hams', 'glutes', 'calves']],
      ['SHOULDER', ['deltFront', 'deltSide', 'deltRear', 'triceps', 'biceps', 'forearm']],
      ['BRO_OTHER', null] /* null は「他の見出しに入らない残りの部位全部」。BRO では腹筋がここに入る */
    ]
  }
};
const SPLIT_IDS = Object.keys(SPLITS);
/* 入力上限（入力画面・復元・メニュー編集で共通） */
const LIMITS = { name: 60, weight: 1000, reps: 999 };
const KCAL_PER_MIN = 3.5; /* 有酸素1分あたりの消費カロリー係数（kcal/分）。集計・表示はすべてこれを使う */
/* 履歴の表示件数（＋ / −）
   トレーニング履歴：1回のタップで5件ずつ。初期・下限は5件（PAGE_STEP）
   有酸素履歴：従来どおり5件ずつ（CARDIO_PAGE_STEP） */
const PAGE_STEP = 5;
const CARDIO_PAGE_STEP = 5;
const LOCK_MS = 700;
/* バックアップJSONの版番号と運用ポリシー
   ・項目の追加は「任意項目（無いデータでも読み込める形）」で行い、版番号は上げない
   ・版番号を上げるのは、既存項目の意味や型を変える／必須項目を増やすなど、古い版では正しく読めなくなる変更の時だけ
   ・読み込み側は知らない項目を無視し、自分より新しい版のデータは受け付けない（現在の実装のまま） */
const BACKUP_VERSION = 5; /* v595：生活管理の時間（household.time）を含むため版上げ。旧版アプリでは復元を拒否して消失を防ぐ（v549で4） */
let storageWarn = false;

/* ===================== 共通ユーティリティ ===================== */
/* 要素の取得（無ければ null。呼び出し側で null を確認して安全にスキップする） */
const byId = id => document.getElementById(id);
const pad2 = n => String(n).padStart(2, '0');
const toDateStr = d => d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
const todayStr = () => toDateStr(new Date());
const buzz = ms => { try { navigator.vibrate && navigator.vibrate(ms); } catch (e) {} };
function formatDate(dateStr) {
  const parts = dateStr.split('-');
  return `${parseInt(parts[1])}/${parseInt(parts[2])}`;
}
function escapeHtml(str) {
  return String(str == null ? '' : str).replace(/[&<>'"]/g, t => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;' }[t] || t));
}
function blurActive() {
  const a = document.activeElement;
  if (a && a !== document.body && a.blur) a.blur();
}
/* テンキー（extras.js）の操作窓口。extras.js が読み込まれていなくても止まらない */
const padClose = () => { if (window.Numpad) window.Numpad.close(); };

/* ===================== 保存領域（IndexedDB／localStorage） ===================== */
/* 保存キーの名前ルール：既存キー（simple_* / iron_*）は互換のため変更しない。新規キーは simple_ で始め、
   集計対象（extras.js の USAGE_PREFIXES）に入っている接頭辞だけを使う。キャッシュ名は sw.js の ppl-cache-v数字 の形を維持する */
/* 保存・読み取りの窓口（v532でIndexedDBへ移行）：起動ローダー（index.html）がIndexedDBの全キーを
   メモリ（__gorillaStore.cache）へ読み込み、読み書きはキャッシュで同期に受ける。書き込みは
   IndexedDBへ非同期で流す。IndexedDBが使えない環境では従来のlocalStorage方式で動く。
   自己診断中だけメモリ上の仮想保存へ切り替える（診断が途中で止まっても実データに触れない。v441）。
   アプリ内の保存・読み取りは必ずこの窓口を通すこと（直接localStorageを触らない） */
let virtualStore = null; /* Map。null＝実保存 */
let virtualFail = false; /* 容量不足テスト用の失敗注入 */
const gorillaStore = () => window.__gorillaStore || { mode: 'local', cache: null };
function storeMode() { return gorillaStore().mode; }
let storeQueue = new Map(); /* key → 値（null＝削除）。同じキーは最新だけ流す */
let storeFlushing = null;
let storeWarned = false;
function storeFlush() {
  const gs = gorillaStore();
  if (gs.mode !== 'idb' || !storeQueue.size) return Promise.resolve(true);
  if (storeFlushing) return storeFlushing.then(() => storeFlush());
  const batch = Array.from(storeQueue.entries());
  storeQueue.clear();
  storeFlushing = Promise.all(batch.map(([k, v]) => {
    const op = () => v === null ? gs.del(k) : gs.put(k, v);
    return op().catch(() => op()); /* 1回だけ再試行 */
  })).then(() => { storeFlushing = null; return true; }, () => {
    storeFlushing = null;
    batch.forEach(([k, v]) => { if (!storeQueue.has(k)) storeQueue.set(k, v); }); /* 未保存分は保持して次回再試行 */
    if (!storeWarned) {
      storeWarned = true;
      try { alert('保存先への書き込みに失敗しました。記録は画面上に残っています。アプリを開き直す前にJSONバックアップを書き出してください。', 8000, 'err'); } catch (e) {}
    }
    return false;
  });
  return storeFlushing;
}
function storeQueuePut(key, value) {
  storeQueue.set(key, value);
  storeFlush();
}
try {
  window.addEventListener('pagehide', () => { storeFlush(); });
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') storeFlush(); });
} catch (e) {}
function storeGet(key) {
  if (virtualStore) return virtualStore.has(key) ? virtualStore.get(key) : null;
  const gs = gorillaStore();
  if (gs.mode === 'idb' && gs.cache) return gs.cache.has(key) ? gs.cache.get(key) : null;
  return localStorage.getItem(key);
}
function storeSet(key, value) {
  if (virtualStore) {
    if (virtualFail) throw new Error('quota');
    virtualStore.set(key, String(value));
    return;
  }
  const gs = gorillaStore();
  if (gs.mode === 'idb' && gs.cache) {
    gs.cache.set(key, String(value));
    storeQueuePut(key, String(value));
    return;
  }
  localStorage.setItem(key, value);
}
function storeRemove(key) {
  if (virtualStore) { virtualStore.delete(key); return; }
  const gs = gorillaStore();
  if (gs.mode === 'idb' && gs.cache) {
    gs.cache.delete(key);
    storeQueuePut(key, null);
    return;
  }
  localStorage.removeItem(key);
}
/* 全キーの控え（データ使用量・自己診断の退避コピー用）。仮想保存中はそちらを返す */
function storeEntries() {
  const out = {};
  if (virtualStore) { virtualStore.forEach((v, k) => { out[k] = v; }); return out; }
  const gs = gorillaStore();
  if (gs.mode === 'idb' && gs.cache) { gs.cache.forEach((v, k) => { out[k] = v; }); return out; }
  try {
    for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); out[k] = localStorage.getItem(k); }
  } catch (e) {}
  return out;
}
function beginVirtualStore() {
  virtualStore = new Map(Object.entries(storeEntries()));
}
function endVirtualStore() { virtualStore = null; virtualFail = false; }

/* 保存データの読み込み：壊れていても起動できる（壊れた中身は「キー名_broken」に退避） */
function loadJson(key, fallback) {
  let raw;
  try { raw = storeGet(key); } catch (e) { return fallback; } /* 保存領域が使えない環境（プライベートモード等）でも起動できる */
  if (raw === null) return fallback;
  try {
    const v = JSON.parse(raw);
    return v === null ? fallback : v;
  } catch (e) {
    storageWarn = true;
    try { storeSet(key + '_broken', raw); } catch (e2) {}
    return fallback;
  }
}
/* 書き込み。通知は出さず、成否だけ返す（通知は transact がまとめて1回出す） */
function writeJson(key, value) {
  try {
    storeSet(key, JSON.stringify(value));
    return true;
  } catch (e) {
    return false;
  }
}
/* 保存領域の生の値の退避／復元。読めなかったときは undefined（復元しない） */
function readRaw(key) {
  try { return storeGet(key); } catch (e) { return undefined; }
}
function restoreRaw(key, raw) {
  if (raw === undefined) return;
  try {
    if (raw === null) storeRemove(key);
    else storeSet(key, raw);
  } catch (e) {}
}

/* ===================== 保存形式のバージョン（土台） =====================
   記録の中身の形に番号を付ける仕組み。番号は専用キー simple_schema_version の整数1個で、
   既存キーの中身・形は変えない（追加のみ）。バックアップJSONの version（BACKUP_VERSION）とは別物。
   ・番号が無いデータ＝番号導入前の現行形式（版1相当）として読む。変換はせず番号だけ付ける
   ・将来、形を変えるときは SCHEMA_VERSION を上げ、SCHEMA_STEPS に「旧番号→新番号」の段を足す。
     段は keys（触る保存キー）と run（変換そのもの）の組。段は冪等に作ること
     （途中で止まって次回もう一度通っても、結果が同じになる形にする）
   ・変換は状態の読み込み前にここ1箇所で行い、各段が成功した後にだけ番号を進める。
     段の途中で失敗したら、触ったキーの生値を控えから戻し、番号は進めず次回再試行する
   ・自分より新しい番号（未来版）のときは、知らない項目を落として上書き破壊しないよう
     記録の保存を止める（読み取り専用。バックアップ書き出しは可） */
const SCHEMA_KEY = 'simple_schema_version';
const SCHEMA_VERSION = 6; /* v595：生活管理の時間（simple_household の time）を追加。旧版アプリが知らない項目を落として上書きしないよう番号を上げる（v549で5） */
const SCHEMA_STEPS = {
  1: { keys: [], run: () => {} }, /* 版1→2：変換なし（旧データはそのまま読める）。番号だけ進め、旧版アプリでは読み取り専用で守る */
  2: { keys: [], run: () => {} }, /* 版2→3：変換なし（辞書は空から始まる）。番号だけ進め、旧版アプリでは読み取り専用で守る */
  3: { keys: [], run: () => {} }, /* 版3→4：変換なし（移行そのものは起動ローダー）。番号だけ進める */
  4: { keys: [], run: () => {} }, /* 版4→5：変換なし（My辞書の mi は任意項目）。番号だけ進め、旧版アプリでは読み取り専用で守る */
  5: { keys: [], run: () => {} } /* 版5→6：変換なし（時間は空から始まる）。番号だけ進め、旧版アプリでは読み取り専用で守る */
};
let schemaFuture = false; /* 未来版の記録を読んでいる（保存停止中） */
let schemaWarnMsg = ''; /* 起動後に extras.js が表示する警告文（未来版／壊れた番号／変換失敗） */
function migrateStorage() {
  schemaFuture = false;
  schemaWarnMsg = '';
  const raw = readRaw(SCHEMA_KEY);
  if (raw === undefined) return; /* 保存領域が使えない環境では何もしない（従来どおり起動する） */
  let v = 1; /* 番号が無い＝版1相当 */
  let broken = false;
  if (raw !== null) {
    try {
      const parsed = JSON.parse(raw);
      if (typeof parsed === 'number' && Number.isInteger(parsed) && parsed >= 1) v = parsed;
      else broken = true;
    } catch (e) { broken = true; }
  }
  if (broken) {
    /* 壊れた番号は元の生値を退避してから版1として付け直す（警告が毎回出続けるのを防ぐ） */
    try { storeSet(SCHEMA_KEY + '_broken', raw); } catch (e) {}
    v = 1;
  }
  if (v > SCHEMA_VERSION) {
    schemaFuture = true;
    schemaWarnMsg = 'この記録は新しい版のアプリで保存されたため、記録を守るために保存を止めています。新しい版のアプリで開いてください。';
    return;
  }
  while (v < SCHEMA_VERSION) {
    const stepDef = SCHEMA_STEPS[v];
    if (!stepDef) { schemaWarnMsg = '保存形式の変換手順が見つかりませんでした。記録は変更していません。'; return; }
    const raws = stepDef.keys.map(k => [k, readRaw(k)]);
    try {
      stepDef.run();
      if (!writeJson(SCHEMA_KEY, v + 1)) throw new Error('schema version write failed');
    } catch (e) {
      raws.forEach(r => restoreRaw(r[0], r[1])); /* 触ったキーを変換前の生値へ戻す（番号は進めない） */
      schemaWarnMsg = '保存形式の変換に失敗しました。記録は元のままです。次回起動時に再試行します。';
      return;
    }
    v++;
  }
  if (raw === null || broken) {
    const wrote = writeJson(SCHEMA_KEY, SCHEMA_VERSION); /* 失敗しても起動は止めない（次回再試行） */
    if (broken) schemaWarnMsg = wrote
      ? '保存形式の番号が壊れていたため、付け直しました。記録はそのままです。'
      : '保存形式の番号が壊れていて、付け直せませんでした。記録はそのままです。';
  }
}
migrateStorage(); /* 状態の読み込み前に1回だけ */

/* ===================== 値の検証 ===================== */
/* IDは英数字のみ、日付は実在するYYYY-MM-DD、数値は上限内 */
function cleanId(v) {
  const s = String(v == null ? '' : v);
  return ID_RE.test(s) ? s : String(Date.now()) + String(Math.floor(Math.random() * 1e6));
}
/* IDの並び替え用：数値の差が NaN（英字混じりID）や 0 の時は、文字列の並びで比べて順序を安定させる */
function idNumDiff(a, b) {
  const d = Number(a && a.id) - Number(b && b.id);
  if (!Number.isNaN(d) && d !== 0) return d;
  const sa = String(a && a.id), sb = String(b && b.id);
  return sa < sb ? -1 : sa > sb ? 1 : 0;
}
function isRealDate(v) {
  const s = String(v == null ? '' : v);
  if (!DATE_RE.test(s)) return false;
  const p = s.split('-').map(Number);
  const d = new Date(p[0], p[1] - 1, p[2]);
  return d.getFullYear() === p[0] && d.getMonth() === p[1] - 1 && d.getDate() === p[2];
}
function isValidSet(w, r) {
  return isFinite(w) && w >= 0 && w <= LIMITS.weight &&
    Number.isInteger(r) && r >= 1 && r <= LIMITS.reps;
}
function cleanNum(v, int) {
  const n = Number(v);
  if (!isFinite(n) || n < 0) return 0;
  return int ? Math.round(n) : n;
}
function sanitizeDayPpl(raw, stat) {
  const out = {};
  if (Array.isArray(raw)) return out; /* 未保存時の初期値（loadJson の fallback）と同じ形は対象外 */
  if (!raw || typeof raw !== 'object') { if (stat && raw) stat.skipped++; return out; }
  Object.keys(raw).forEach(k => {
    if (isRealDate(k) && PPL_TYPES.includes(raw[k])) out[k] = raw[k];
    else if (stat) stat.skipped++;
  });
  return out;
}
/* 休息日マーク（simple_rest_days：{ 'YYYY-MM-DD': 1 }）の検証：実在日付で値が1のものだけ通す。
   部位ラベル（simple_day_ppl）とは別キーで持ち、ローテーション・回復・分析の語彙には混ぜない（v375） */
function sanitizeRestDays(raw, stat) {
  const out = {};
  if (Array.isArray(raw)) return out; /* 未保存時の初期値（loadJson の fallback）と同じ形は対象外 */
  if (!raw || typeof raw !== 'object') { if (stat && raw) stat.skipped++; return out; }
  Object.keys(raw).forEach(k => {
    if (isRealDate(k) && raw[k] === 1) out[k] = 1;
    else if (stat) stat.skipped++;
  });
  return out;
}
/* チートデイ（simple_cheat_days：{ 'YYYY-MM-DD': { m: 倍率, k: 推定kcal合計 } }）の検証（v380）。
   倍率は選択肢（0＝印だけ／1.5／2／3／4）だけを通し、推定kcalは0以上の整数に寄せる。印だけは推定を持たない */
function sanitizeCheatDays(raw, stat) {
  const out = {};
  if (Array.isArray(raw)) return out; /* 未保存時の初期値（loadJson の fallback）と同じ形は対象外 */
  if (!raw || typeof raw !== 'object') { if (stat && raw) stat.skipped++; return out; }
  Object.keys(raw).forEach(k => {
    const v = raw[k];
    const m = v && typeof v === 'object' ? Number(v.m) : NaN;
    const kk = v && typeof v === 'object' ? Math.round(Number(v.k)) : NaN;
    if (isRealDate(k) && [0, 1.5, 2, 3, 4].includes(m) && isFinite(kk) && kk >= 0 && kk <= 200000) out[k] = { m: m, k: m === 0 ? 0 : kk };
    else if (stat) stat.skipped++;
  });
  return out;
}
/* 現在の分割IDの検証：定義にある分割だけを通し、それ以外は 'PPL' に寄せる（読み取り時に寄せるだけで、保存値は書き戻さない） */
function sanitizeSplitId(raw) {
  return SPLIT_IDS.includes(raw) ? raw : 'PPL';
}
/* 分割が有効になった日（anchor）の検証：実在する日付だけを通し、それ以外は null（=区切りなし、全記録を見る） */
function sanitizeSplitAnchor(raw) {
  return isRealDate(raw) ? String(raw) : null;
}
/* 分割ごとの anchor（{ 分割ID: 日付|null }）の検証：定義にある分割だけを残し、値は anchor と同じ規則で寄せる（キーの並びは定義順で固定） */
function sanitizeSplitAnchors(raw) {
  const src = (raw && typeof raw === 'object' && !Array.isArray(raw)) ? raw : {};
  const out = {};
  SPLIT_IDS.forEach(id => { out[id] = sanitizeSplitAnchor(src[id]); });
  return out;
}
/* 分割ごとに Other を結論から外すか（{ 分割ID: true }、v591）。Other のある分割の true だけを残し、それ以外は捨てる（既定は空＝今まで通り入れる） */
function sanitizeSplitOtherExcl(raw) {
  const src = (raw && typeof raw === 'object' && !Array.isArray(raw)) ? raw : {};
  const out = {};
  Object.keys(OTHER_TYPE_OF).forEach(id => { if (src[id] === true) out[id] = true; });
  return out;
}
/* 分割ごとに Other の日を出さないか（{ 分割ID: true }、v592）。検証は結論から外す設定と同じ形 */
function sanitizeSplitOtherHide(raw) { return sanitizeSplitOtherExcl(raw); }
/* 目標（{ 種目名: 目標kg }）の検証：名前と数値の範囲が正しいものだけ通す */
function sanitizeGoals(raw, stat) {
  const out = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  Object.keys(raw).forEach(k => {
    const name = String(k).trim().slice(0, LIMITS.name);
    const v = typeof raw[k] === 'number' ? raw[k] : parseFloat(raw[k]);
    if (name && isFinite(v) && v > 0 && v <= LIMITS.weight) out[name] = Math.round(v * 10) / 10;
    else if (stat) stat.skipped++;
  });
  return out;
}

/* 自重種目の登録リスト（[種目名]）の検証：名前だけを通し、重複と空は捨てる（v535） */
function sanitizeBwExercises(raw, stat) {
  const out = [];
  if (!Array.isArray(raw)) { if (stat && raw !== null && raw !== undefined) stat.skipped++; return out; }
  raw.forEach(x => {
    const name = typeof x === 'string' ? x.trim().slice(0, LIMITS.name) : '';
    if (name && !out.includes(name)) out.push(name);
    else if (stat) stat.skipped++;
  });
  return out;
}

/* 部位別セット数：部位の内部ID（固定16種。表示名は extras.js の MUSCLES が持つ） */
const MUSCLE_IDS = ['chest', 'upperChest', 'deltFront', 'deltSide', 'deltRear', 'triceps', 'lats', 'upperBack', 'erector', 'biceps', 'forearm', 'quads', 'hams', 'glutes', 'calves', 'abs'];
/* 種目→効く部位の対応（{ 種目名: { 部位ID: 係数 } }）の検証：知らない部位ID・範囲外の係数は捨て、部位が1つも残らない種目は入れない（未設定として扱う） */
function sanitizeMuscle(raw, stat) {
  const out = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) { if (stat && raw) stat.skipped++; return out; }
  Object.keys(raw).forEach(k => {
    const name = String(k).trim().slice(0, LIMITS.name);
    const ent = raw[k];
    if (!name || !ent || typeof ent !== 'object' || Array.isArray(ent)) { if (stat) stat.skipped++; return; }
    const o = {};
    Object.keys(ent).forEach(id => {
      const v = typeof ent[id] === 'number' ? ent[id] : parseFloat(ent[id]);
      if (MUSCLE_IDS.includes(id) && isFinite(v) && v > 0 && v <= 1) o[id] = Math.round(v * 10) / 10;
      else if (stat) stat.skipped++;
    });
    if (Object.keys(o).length) out[name] = o;
  });
  return out;
}

/* 数値化の正：文字列・数値どちらでも受け、数値にできない値は null。身体設定の保存側（extras）と検証側で共用する */
function numVal(v) { const n = typeof v === 'number' ? v : parseFloat(v); return isFinite(n) ? n : null; }

/* 身体設定の検証：使える項目だけを残す（未入力の項目は省く） */
function sanitizeBody(raw) {
  const out = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  const num = numVal;
  const h = num(raw.heightCm); if (h !== null && h >= 100 && h <= 230) out.heightCm = Math.round(h);
  const a = num(raw.age); if (a !== null && a >= 10 && a <= 100) out.age = Math.round(a);
  if (raw.sex === 'm' || raw.sex === 'f') out.sex = raw.sex;
  if (raw.goal === 'cut' || raw.goal === 'bulk' || raw.goal === 'recomp') out.goal = raw.goal;
  if (raw.pace === 'slow' || raw.pace === 'std' || raw.pace === 'fast') out.pace = raw.pace; /* 目標ペース（v392。無い旧データは標準扱い） */
  if (raw.life === 'low' || raw.life === 'mid' || raw.life === 'high') out.life = raw.life;
  const t = num(raw.targetKg); if (t !== null && t >= 30 && t <= 300) out.targetKg = Math.round(t * 10) / 10;
  const k = num(raw.kcalManual); if (k !== null && k >= 800 && k <= 6000) out.kcalManual = Math.round(k);
  const adj = num(raw.adjKcal); if (adj !== null && adj !== 0 && adj >= -600 && adj <= 600) out.adjKcal = Math.round(adj);
  if (isRealDate(raw.adjDate)) out.adjDate = String(raw.adjDate);
  if (isRealDate(raw.tdeeFrom)) out.tdeeFrom = String(raw.tdeeFrom); /* 実TDEEの区切り直し起点（v384。無い旧データは区切りなし） */
  const ak = num(raw.autoKcal); if (ak !== null && ak >= 800 && ak <= 6000) out.autoKcal = Math.round(ak); /* 自動目標（v470。無い旧データは未開始） */
  if (isRealDate(raw.autoDate)) out.autoDate = String(raw.autoDate);
  const ap = num(raw.autoPrev); if (ap !== null && ap >= 800 && ap <= 6000) out.autoPrev = Math.round(ap);
  if (raw.autoGoal === 'cut' || raw.autoGoal === 'bulk' || raw.autoGoal === 'recomp') out.autoGoal = raw.autoGoal;
  if (raw.autoPace === 'slow' || raw.autoPace === 'std' || raw.autoPace === 'fast') out.autoPace = raw.autoPace;
  if (raw.autoFloored === true) out.autoFloored = true;
  if (raw.autoWeaken === 'fast' || raw.autoWeaken === 'recomp') out.autoWeaken = raw.autoWeaken; /* 弱める判定の確定印（v517。無い旧データは弱めなし） */
  if (raw.autoHold === true) out.autoHold = true; /* 停滞の守りの確定印（v517） */
  return out;
}
/* 体重ログの検証：日付と体重が正しいものだけ。同日は後のものを優先し、日付順に並べる */
function sanitizeWeightLog(raw, stat) {
  if (!Array.isArray(raw)) { if (stat && raw !== null && raw !== undefined) stat.skipped++; return []; }
  const map = new Map();
  raw.forEach(x => {
    if (!x || typeof x !== 'object' || !isRealDate(x.d)) { if (stat) stat.skipped++; return; }
    const kg = typeof x.kg === 'number' ? x.kg : parseFloat(x.kg);
    if (!isFinite(kg) || kg < 30 || kg > 300) { if (stat) stat.skipped++; return; }
    map.set(String(x.d), { d: String(x.d), kg: Math.round(kg * 10) / 10 });
  });
  return Array.from(map.values()).sort((a, b) => a.d < b.d ? -1 : a.d > b.d ? 1 : 0);
}
function sanitizeSleepLog(raw, stat) {
  if (!Array.isArray(raw)) { if (stat && raw !== null && raw !== undefined) stat.skipped++; return []; }
  const map = new Map();
  raw.forEach(x => {
    if (!x || typeof x !== 'object' || !isRealDate(x.d)) { if (stat) stat.skipped++; return; }
    const h = typeof x.h === 'number' ? x.h : parseFloat(x.h);
    if (!isFinite(h) || h <= 0 || h > 24) { if (stat) stat.skipped++; return; }
    map.set(String(x.d), { d: String(x.d), h: Math.round(h * 10) / 10 });
  });
  return Array.from(map.values()).sort((a, b) => a.d < b.d ? -1 : a.d > b.d ? 1 : 0);
}
function sanitizeFatigueLog(raw, stat) {
  if (!Array.isArray(raw)) { if (stat && raw !== null && raw !== undefined) stat.skipped++; return []; }
  const map = new Map();
  raw.forEach(x => {
    if (!x || typeof x !== 'object' || !isRealDate(x.d)) { if (stat) stat.skipped++; return; }
    const f = typeof x.f === 'number' ? x.f : parseInt(x.f, 10);
    if (!isFinite(f) || f < 0 || f > 2) { if (stat) stat.skipped++; return; }
    map.set(String(x.d), { d: String(x.d), f: Math.round(f) });
  });
  return Array.from(map.values()).sort((a, b) => a.d < b.d ? -1 : a.d > b.d ? 1 : 0);
}
/* 不正な記録は取り込まず、stat.skipped に件数を数える */
function sanitizeWorkouts(rawWorkouts, stat) {
  if (!Array.isArray(rawWorkouts)) { if (stat) stat.skipped++; return []; }
  const uniqueMap = new Map();
  rawWorkouts.forEach(item => {
    const bad = () => { if (stat) stat.skipped++; };
    if (!item || typeof item !== 'object') return bad();
    if (!isRealDate(item.dateStr)) return bad();
    const name = (String(item.name == null ? '' : item.name).trim() || '不明な種目').slice(0, LIMITS.name); /* 名前は他の検証と揃えて切り詰める（長くても記録ごと捨てない） */
    const rawSets = Array.isArray(item.setList) ? item.setList : [];
    const setList = [];
    for (const s of rawSets) {
      if (!s || typeof s !== 'object') { bad(); continue; }
      const w = Number(s.weight), r = Math.round(Number(s.reps));
      if (!isValidSet(w, r)) { bad(); continue; } /* 不正なセットだけ捨てる（記録全体は捨てない） */
      setList.push({ weight: w, reps: r });
    }
    if (setList.length === 0) { if (!rawSets.length) bad(); return; } /* セットが全部不正だった分は上の bad() で数え済み（二重に数えない） */
    const id = cleanId(item.id);
    if (uniqueMap.has(id) && stat) stat.dup = (stat.dup || 0) + 1; /* 同じIDの重複は後勝ちのまま。ただし黙らせず「重複」として別枠で数える */
    uniqueMap.set(id, { id: id, name: name, dateStr: String(item.dateStr), setList: setList });
  });
  return Array.from(uniqueMap.values());
}
/* 有酸素の種目（並び順＝チップの並び）。MET は低めの目安。旧記録（kind なし）は 'other'（MET 5＝従来の統一値）として扱い、計算結果を変えない */
const CARDIO_KINDS = [
  { id: 'walk', label: 'ウォーク', met: 3 },
  { id: 'run', label: 'ラン', met: 7 },
  { id: 'bike', label: 'バイク', met: 5 },
  { id: 'other', label: 'その他', met: 5 }
];
function cardioKindId(v) { return CARDIO_KINDS.some(k => k.id === v) ? v : 'other'; }
function cardioKindOf(rec) { return cardioKindId(rec && rec.kind); }
function cardioMetOf(kind) { const k = CARDIO_KINDS.find(k => k.id === cardioKindId(kind)); return k ? k.met : 5; }
function cardioLabelOf(kind) { const k = CARDIO_KINDS.find(k => k.id === cardioKindId(kind)); return k ? k.label : 'その他'; }
window.cardioMetOf = cardioMetOf; window.cardioLabelOf = cardioLabelOf; window.cardioKindOf = cardioKindOf;
function sanitizeCardios(rawCardios, stat) {
  if (!Array.isArray(rawCardios)) { if (stat) stat.skipped++; return []; }
  const uniqueMap = new Map();
  rawCardios.forEach(item => {
    if (!item || typeof item !== 'object' || !isRealDate(item.dateStr)) {
      if (stat) stat.skipped++;
      return;
    }
    const minutes = cleanNum(item.minutes, true);
    if (minutes < 1) { if (stat) stat.skipped++; return; } /* 不正な分数は0分の記録にせず、記録ごと捨てる */
    const id = cleanId(item.id);
    if (uniqueMap.has(id) && stat) stat.dup = (stat.dup || 0) + 1; /* トレーニング側と同じ：重複は後勝ち、件数は別枠 */
    uniqueMap.set(id, { id: id, minutes: minutes, dateStr: String(item.dateStr), kind: cardioKindId(item.kind) });
  });
  return Array.from(uniqueMap.values());
}
/* HIIT実施日（simple_hiit_days：{ d: 日付, name: プリセット名 } の配列）の検証。
   分数・kcalは保存しない。旧形式（日付文字列だけ）の要素は name 空で取り込む */
/* HIITの設定（運動w秒/休憩r秒/n周）の検証。そろっていなければ null（設定なしの記録として扱う） */
function hiitCfgOf(x) {
  if (!x || typeof x !== 'object') return null;
  const w = Math.floor(Number(x.w)), r = Math.floor(Number(x.r)), n = Math.floor(Number(x.n));
  if (!(w >= 1 && w <= 3600 && r >= 0 && r <= 3600 && n >= 1 && n <= 99)) return null;
  return { w: w, r: r, n: n };
}
/* セットの時間（秒）。準備10秒は含まない。設定がなければ null */
function hiitSeconds(e) {
  const c = hiitCfgOf(e);
  return c ? c.n * c.w + (c.n - 1) * c.r : null;
}
function sanitizeHiitDays(raw, stat) {
  if (!Array.isArray(raw)) { if (stat) stat.skipped++; return []; }
  const out = [];
  raw.forEach(x => {
    const d = typeof x === 'string' ? x : (x && typeof x === 'object' ? x.d : null);
    if (typeof d !== 'string' || !isRealDate(d)) { if (stat) stat.skipped++; return; }
    let name = '';
    if (x && typeof x === 'object' && typeof x.name === 'string') name = x.name.trim().slice(0, 20);
    const ent = { d: d, name: name };
    const cfg = hiitCfgOf(x);
    if (cfg) { ent.w = cfg.w; ent.r = cfg.r; ent.n = cfg.n; }
    out.push(ent); /* 同じ日に複数回やることもあるので、日付でまとめない（並びは日付順・同日は記録順） */
  });
  return out.sort((a, b) => a.d < b.d ? -1 : a.d > b.d ? 1 : 0);
}
/* 食事（simple_meals：{ presets: [{items:[...]}], recipes: [{name, items, finishedG, per100}], days: { 'YYYY-MM-DD': [{items:[...]}] } }）の検証。
   食品1件 = { name, kcal, p, f, c（食べた量分。未入力は null＝不明、0とは区別する v381）, g（グラム。不明は0）, label（表示用の量。不明は''） }。
   Myレシピから記録した1件は任意で mi（微量栄養素13種・食べた量分。旧記録は9種／10種）と miPartial（一部不明）を持つ。
   candHidden（任意・v393）は過去品目候補から外した組み合わせの控え [{k: 組み合わせキー, n: 外した時点の記録件数}]。
   記録自体は消さず、同じ組み合わせの記録件数が n を超えたら候補に戻る。旧データ（無し）はそのまま読める。
   プリセットは空でも残す（作りかけの置き場）。その日の登録は食品が1つ以上あるものだけ残す。
   旧データ（recipes・mi 無し）は空配列・無しとしてそのまま読める */
function sanitizeMi(raw) {
  if (!Array.isArray(raw) || (raw.length !== 9 && raw.length !== 10 && raw.length !== 13)) return null; /* 旧9種（食物繊維なし）・旧10種（A・B2・葉酸なし）も読む（v329・v477） */
  const out = [];
  for (const v of raw) {
    const n = Number(v);
    if (!isFinite(n) || n < 0 || n > 99999) return null;
    out.push(n);
  }
  return out;
}
function sanitizeMealItems(raw, stat) {
  if (!Array.isArray(raw)) return [];
  const out = [];
  raw.slice(0, 60).forEach(x => {
    if (!x || typeof x !== 'object') { if (stat) stat.skipped++; return; }
    const name = typeof x.name === 'string' ? x.name.trim().slice(0, 60) : '';
    const kcal = Number(x.kcal);
    if (!name || !isFinite(kcal) || kcal < 0 || kcal > 20000) { if (stat) stat.skipped++; return; } /* 入力上限（PFC各999→最大16983kcal）と揃える */
    /* PFC不明は null（v381）。数値だけ入力済みとして残し、不正値は嘘の0にせず null（不明）に寄せる */
    const nn = v => (typeof v === 'number' && isFinite(v)) ? Math.min(999, Math.max(0, v)) : null;
    /* グラム不明は g:0・label:''（v381）。不正なグラムでも品目（kcal記録）は落とさない */
    const gv = Math.round(Number(x.g));
    const g = (isFinite(gv) && gv >= 1 && gv <= 5000) ? gv : 0;
    const item = { name: name, kcal: kcal, p: nn(x.p), f: nn(x.f), c: nn(x.c), g: g,
      label: g > 0 ? (typeof x.label === 'string' && x.label ? x.label.slice(0, 24) : g + 'g') : '' };
    const mi = sanitizeMi(x.mi);
    if (mi) { item.mi = mi; if (x.miPartial === true) item.miPartial = true; }
    if (typeof x.mf === 'string' && ID_RE.test(x.mf)) item.mf = x.mf; /* My辞書の由来（v447）。形が合わない時は mf だけ外して品目は残す。辞書に無いIDでも残す（辞書復活で再接続） */
    out.push(item);
  });
  return out;
}
function sanitizeRecipes(raw, stat) {
  const out = [];
  if (!Array.isArray(raw)) return out;
  const seen = {};
  raw.slice(0, 50).forEach(m => {
    if (!m || typeof m !== 'object') { if (stat) stat.skipped++; return; }
    const name = typeof m.name === 'string' ? m.name.trim().slice(0, 20) : '';
    const items = sanitizeMealItems(m.items, stat);
    const per = (m.per100 && typeof m.per100 === 'object') ? m.per100 : null;
    const mi = per ? sanitizeMi(per.mi) : null;
    const num = v => { const n = Number(v); return isFinite(n) && n >= 0 && n <= 20000 ? n : null; };
    const kcal = per ? num(per.kcal) : null, pp = per ? num(per.p) : null, ff = per ? num(per.f) : null, cc = per ? num(per.c) : null;
    /* 材料にPFC・グラム未入力が混ざるレシピは、100gあたりの値が嘘になるため残さない（v381） */
    const itemsComplete = items.every(it => it.p !== null && it.f !== null && it.c !== null && it.g > 0);
    /* 名前なしも残す（v402：完了で一覧に入り、名前は後から付ける）。同名の重複判定は名前がある時だけ */
    if (!items.length || !itemsComplete || !mi || kcal === null || pp === null || ff === null || cc === null || pp > 999 || ff > 999 || cc > 999 || (name && seen[name])) { if (stat) stat.skipped++; return; }
    if (name) seen[name] = 1;
    const fg = Math.round(Number(m.finishedG));
    out.push({ name: name, items: items, finishedG: (m.finishedG !== null && m.finishedG !== undefined && isFinite(fg) && fg >= 1 && fg <= 10000) ? fg : null,
      per100: { kcal: kcal, p: pp, f: ff, c: cc, mi: mi, miPartial: per.miPartial === true } });
  });
  return out;
}
/* 食事・サプリの日付一覧（v532）：IndexedDBでは上限なし。localStorage方式の時だけ
   容量を守るため直近730日に切り捨てる */
function cappedDayKeys(days) {
  const keys = Object.keys(days).filter(isRealDate).sort();
  return storeMode() === 'idb' ? keys : keys.slice(-730);
}
function sanitizeMeals(raw, stat) {
  const out = { presets: [], recipes: [], days: {} };
  if (Array.isArray(raw)) return out; /* 未保存時の初期値（loadJson の fallback）と同じ形は対象外 */
  if (!raw || typeof raw !== 'object') { if (stat && raw) stat.skipped++; return out; }
  if (Array.isArray(raw.presets)) raw.presets.slice(0, 50).forEach(m => {
    if (m && typeof m === 'object') out.presets.push({ name: typeof m.name === 'string' ? m.name.slice(0, 4) : '', items: sanitizeMealItems(m.items, stat) });
    else if (stat) stat.skipped++;
  });
  out.recipes = sanitizeRecipes(raw.recipes, stat);
  if (raw.days && typeof raw.days === 'object' && !Array.isArray(raw.days)) {
    if (stat) Object.keys(raw.days).forEach(d => { if (!isRealDate(d)) stat.skipped++; });
    cappedDayKeys(raw.days).forEach(d => {
      const arr = Array.isArray(raw.days[d]) ? raw.days[d] : [];
      const day = [];
      arr.slice(0, 30).forEach(m => {
        if (!m || typeof m !== 'object') { if (stat) stat.skipped++; return; }
        const items = sanitizeMealItems(m.items, stat);
        if (items.length) { const ent = { items: items }; if (m.cheat === 1) ent.cheat = 1;
          if (['preset', 'manual', 'recipe', 'cheat'].includes(m.src)) { ent.src = m.src; if (typeof m.srcName === 'string' && m.srcName) ent.srcName = Array.from(m.srcName).slice(0, 20).join(''); /* 絵文字等を途中で切らない */ }
          day.push(ent); } /* チート推定の印（v380）と由来（v409）は記録単位で保持する。由来なしの過去分は無印のまま */
        else if (stat) stat.skipped++;
      });
      if (day.length) out.days[d] = day;
    });
  }
  if (Array.isArray(raw.candHidden)) {
    const seen = {};
    const hidden = [];
    raw.candHidden.slice(0, 500).forEach(x => {
      if (!x || typeof x !== 'object') return;
      const k = typeof x.k === 'string' ? x.k : '';
      const n = Math.round(Number(x.n));
      if (!k || k.length > 300 || !isFinite(n) || n < 1 || n > 100000) return;
      if (seen[k]) { if (n > seen[k].n) seen[k].n = n; return; }
      const ent = { k: k, n: n };
      seen[k] = ent;
      hidden.push(ent);
    });
    if (hidden.length) out.candHidden = hidden;
  }
  return out;
}
/* My辞書（simple_my_foods：[{ id, name, unit, g, kcal, p, f, c, uses, mi?, miPartial? }]、v447・v549）の検証。
   mi は微量栄養素13種で単位（1回分／100gあたり）と同じ基準。一部だけ入力した時は miPartial（一部不明）。
   unit は 'serving'（1回分）か 'per100'（100gあたり）。g は1回分のグラム（per100 は100固定、serving で不明は0）。
   辞書は成分が揃っている前提のため、kcal・PFCが欠けた件は丸ごと落とす。IDは作り直さない
   （作り直すと品目の mf とのつながりが嘘になる）。ID重複・同名重複は後の件を落とし、500件で打ち切る */
function sanitizeMyFoods(raw, stat) {
  const out = [];
  if (!Array.isArray(raw)) { if (stat && raw) stat.skipped++; return out; }
  const seenId = {}, seenName = {};
  for (const x of raw) {
    if (out.length >= 500) { if (stat) stat.skipped++; continue; }
    if (!x || typeof x !== 'object') { if (stat) stat.skipped++; continue; }
    const name = typeof x.name === 'string' ? x.name.trim().slice(0, 60) : '';
    const unit = (x.unit === 'serving' || x.unit === 'per100') ? x.unit : '';
    const num = (v, max) => (typeof v === 'number' && isFinite(v) && v >= 0 && v <= max) ? v : null;
    const kcal = num(x.kcal, 20000), p = num(x.p, 999), f = num(x.f, 999), c = num(x.c, 999);
    if (!name || !unit || kcal === null || p === null || f === null || c === null ||
        typeof x.id !== 'string' || !ID_RE.test(x.id) || seenId[x.id] || seenName[name]) {
      if (stat) stat.skipped++; continue;
    }
    seenId[x.id] = 1; seenName[name] = 1;
    const gv = Math.round(Number(x.g));
    const uv = Math.round(Number(x.uses));
    const ent = { id: x.id, name: name, unit: unit,
      g: unit === 'per100' ? 100 : (isFinite(gv) && gv >= 1 && gv <= 5000 ? gv : 0),
      kcal: kcal, p: p, f: f, c: c,
      uses: isFinite(uv) && uv >= 0 ? uv : 0 };
    const mi = sanitizeMi(x.mi); /* 壊れていれば栄養素だけ落として件は残す（v549）。13種のみ（旧9・10種は辞書には無い形） */
    if (mi && mi.length === 13) { ent.mi = mi; if (x.miPartial === true) ent.miPartial = true; }
    out.push(ent);
  }
  return out;
}
/* サプリ（simple_supps：{ presets: [{name, items:[{name, g}]}], days: { 'YYYY-MM-DD': [{items:[...]}] } }）の検証。
   食事と同じ形。グラムはメモ専用：未入力・不正値は 0（メモなし）として残し、品目自体は落とさない */
function sanitizeSuppItems(raw, stat) {
  if (!Array.isArray(raw)) return [];
  const out = [];
  raw.slice(0, 60).forEach(x => {
    if (!x || typeof x !== 'object') { if (stat) stat.skipped++; return; }
    const name = typeof x.name === 'string' ? x.name.trim().slice(0, 60) : '';
    if (!name) { if (stat) stat.skipped++; return; }
    const gv = Math.round(Number(x.g));
    const it = { name: name, g: isFinite(gv) && gv >= 1 && gv <= 5000 ? gv : 0 };
    const mi = sanitizeMi(x.mi); /* サプリの栄養素（13種・1回分の量、v330・v477。旧10種も保持）。壊れていれば栄養素だけ落として品目は残す */
    if (mi && (mi.length === 10 || mi.length === 13) && mi.some(v => v > 0)) it.mi = mi;
    out.push(it);
  });
  return out;
}
function sanitizeSupps(raw, stat) {
  const out = { presets: [], days: {} };
  if (Array.isArray(raw)) return out;
  if (!raw || typeof raw !== 'object') { if (stat && raw) stat.skipped++; return out; }
  if (Array.isArray(raw.presets)) raw.presets.slice(0, 50).forEach(m => {
    if (m && typeof m === 'object') out.presets.push({ name: typeof m.name === 'string' ? m.name.slice(0, 4) : '', items: sanitizeSuppItems(m.items, stat) });
    else if (stat) stat.skipped++;
  });
  if (raw.days && typeof raw.days === 'object' && !Array.isArray(raw.days)) {
    if (stat) Object.keys(raw.days).forEach(d => { if (!isRealDate(d)) stat.skipped++; });
    cappedDayKeys(raw.days).forEach(d => {
      const arr = Array.isArray(raw.days[d]) ? raw.days[d] : [];
      const day = [];
      arr.slice(0, 30).forEach(m => {
        if (!m || typeof m !== 'object') { if (stat) stat.skipped++; return; }
        const items = sanitizeSuppItems(m.items, stat);
        if (items.length) day.push({ items: items });
        else if (stat) stat.skipped++;
      });
      if (day.length) out.days[d] = day;
    });
  }
  return out;
}
function sanitizeStocks(raw, stat) {
  const out = [];
  if (!Array.isArray(raw)) { if (stat && raw) stat.skipped++; return out; }
  raw.slice(0, 5).forEach(m => {
    if (!m || typeof m !== 'object') { if (stat) stat.skipped++; return; }
    const name = typeof m.name === 'string' ? m.name.trim().slice(0, 10) : '';
    const total = Number(m.total), daily = Number(m.daily);
    if (!name || !(total > 0) || !(daily > 0)) { if (stat) stat.skipped++; return; }
    out.push({ name: name, total: Math.min(999999, total), daily: Math.min(999999, daily), start: isRealDate(m.start) ? m.start : todayStr() });
  });
  return out;
}
/* 検証で捨てた分があるときの退避：元の中身を「キー名_broken」に残して、起動時の警告を立てる */
function keepBroken(key, raw) {
  storageWarn = true;
  try { storeSet(key + '_broken', JSON.stringify(raw)); } catch (e) {}
}
/* 起動時の読み込み：除外があれば元の中身を「キー名_broken」に退避して警告 */
function loadChecked(key, sanitizer) {
  const raw = loadJson(key, []);
  const stat = { skipped: 0 };
  const out = sanitizer(raw, stat);
  if (stat.skipped > 0) keepBroken(key, raw);
  return out;
}

/* ===================== 状態 ===================== */
/* ■ 保存されるデータ（変更は transact() だけ） */
let workouts = loadChecked('simple_workouts', sanitizeWorkouts);
let cardios = loadChecked('simple_cardios', sanitizeCardios);
let hiitDays = loadChecked('simple_hiit_days', sanitizeHiitDays);
let mealStore = loadChecked('simple_meals', sanitizeMeals);
let suppStore = loadChecked('simple_supps', sanitizeSupps);
let stockStore = loadChecked('simple_stocks', sanitizeStocks);
let dayPplMap = loadChecked('simple_day_ppl', sanitizeDayPpl);
let restDays = loadChecked('simple_rest_days', sanitizeRestDays); /* 休息日マーク（実績のみ。未来日には付けない） */
let cheatDays = loadChecked('simple_cheat_days', sanitizeCheatDays); /* チートデイ（倍率と推定kcal。未来日には付けない。v380） */
let myFoodStore = loadChecked('simple_my_foods', sanitizeMyFoods); /* My辞書（v447）。候補表示は段階2（v448）から */
let splitId = sanitizeSplitId(loadJson('simple_split', 'PPL')); /* 現在の分割。未知の値は読み取り時に 'PPL' へ寄せる（書き戻しはしない） */
/* 分割ごとの anchor（その分割が有効になった日。null＝区切りなし）。実体はこのマップで、splitAnchor は現在の分割分を指す互換用の参照。
   新しい保存キー（simple_split_anchors）が無い場合は、旧キー（simple_split_anchor）の値を現在の分割の anchor として取り込む（移行） */
let splitAnchors = (() => {
  const raw = loadJson('simple_split_anchors', null);
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) return sanitizeSplitAnchors(raw);
  const m = sanitizeSplitAnchors(null);
  m[splitId] = sanitizeSplitAnchor(loadJson('simple_split_anchor', null));
  return m;
})();
let splitAnchor = splitAnchors[splitId];
let splitOtherExcl = sanitizeSplitOtherExcl(loadJson('simple_split_other_excl', null)); /* 分割ごとに Other を結論から外す設定（v591）。無い・不正な保存値は空＝今まで通り */
let splitOtherHide = sanitizeSplitOtherHide(loadJson('simple_split_other_hide', null)); /* 分割ごとに Other の日を出さない設定（v592）。無い・不正な保存値は空＝今まで通り出す */
const splitDef = () => SPLITS[splitId] || SPLITS.PPL; /* 現在の分割の定義（日の並び順・分析対象日） */
/* その分割で Other の日を出さない設定がオンか（Other の無い分割は常に false） */
const otherHideOn = id => !!(OTHER_TYPE_OF[id] && splitOtherHide[id]);
/* 先の表示に使う日の並び（v592）：「出さない」オンの分割では Other を除く。
   過去の記録・分析・メニューの保持は定義の days のままで、ここは提案・回復・編集タブ等の先の表示だけが読む */
const visibleDaysOf = id => {
  const def = SPLITS[id] || SPLITS.PPL;
  return otherHideOn(id) ? def.days.filter(t => t !== OTHER_TYPE_OF[id]) : def.days.slice();
};
let menuData = loadJson('simple_menu', null); /* 固定メニュー。選択中の枠から extras.js が同期する */
if (menuData !== null && (typeof menuData !== 'object' || Array.isArray(menuData))) { keepBroken('simple_menu', menuData); menuData = null; } /* 形が違う保存値は退避して未設定として扱う */
/* ■ 画面の状態（保存しない。変更は下の「フォーム」「履歴の件数」の関数だけ） */
let editingId = null;       /* 編集中の記録ID */
let formDate = null;        /* 「この日にトレを追加」で指定された記録日（null＝今日） */
let cardioDate = null;      /* 「この日に有酸素を追加」で指定された記録日（null＝今日） */
let homeInput = false;      /* ホームの「入力」／サジェストから来た「入力中」 */
let homeInputName = null;
let warmupMode = false;     /* 「アップ」入力中（保存ボタンは無効。記録としては保存しない）。切り替えは setWarmup だけが行う */
let visibleDaysCount = PAGE_STEP;
let visibleCardioDaysCount = CARDIO_PAGE_STEP;
/* ■ タイマー（再読み込みで0に戻る。localStorageには保存しない） */
let timerInterval = null;
let alarmInterval = null;
let targetEndTime = null;
let sharedAudioCtx = null;
let lastTimerSec = 0;
const TIMER_MAX_SEC = 99 * 60;

const pplOf = d => dayPplMap[d] || 'PUSH';
/* 日の分類（v375）：トレ日／休息日／不明の判定はここ1か所だけ。まとめ・AI分析・カレンダー・トップは全部これを使う。
   トレ日＝トレ記録かHIIT記録がある日（HIITのみもトレ日）。休息日＝休息マークがあり、トレ・HIIT記録がない日
   （有酸素のみは休息日でよい）。それ以外は不明で、比較には入れない（記録漏れを休息日にしない） */
function dayKind(d) {
  if (workouts.some(w => w.dateStr === d) || hiitDays.some(x => x.d === d)) return 'train';
  if (restDays[d]) return 'rest';
  return 'unknown';
}

/* ===================== 保存の窓口（transact） =====================
   parts … 変更しうるデータの名前。保存先のキーとメモリ上の変数を1組にしたもの
   menu（simple_menu_tpl と simple_menu のセット）は extras.js が登録する */
const PARTS = {
  workouts: { keys: ['simple_workouts'], get: () => workouts, set: v => { workouts = v; }, save: () => writeJson('simple_workouts', workouts) },
  cardios: { keys: ['simple_cardios'], get: () => cardios, set: v => { cardios = v; }, save: () => writeJson('simple_cardios', cardios) },
  hiit: { keys: ['simple_hiit_days'], get: () => hiitDays, set: v => { hiitDays = v; }, save: () => writeJson('simple_hiit_days', hiitDays) },
  meals: { keys: ['simple_meals'], get: () => mealStore, set: v => { mealStore = v; }, save: () => writeJson('simple_meals', mealStore) },
  supps: { keys: ['simple_supps'], get: () => suppStore, set: v => { suppStore = v; }, save: () => writeJson('simple_supps', suppStore) },
  stocks: { keys: ['simple_stocks'], get: () => stockStore, set: v => { stockStore = v; }, save: () => writeJson('simple_stocks', stockStore) },
  dayPpl: { keys: ['simple_day_ppl'], get: () => dayPplMap, set: v => { dayPplMap = v; }, save: () => writeJson('simple_day_ppl', dayPplMap) },
  rest: { keys: ['simple_rest_days'], get: () => restDays, set: v => { restDays = v; }, save: () => writeJson('simple_rest_days', restDays) },
  cheat: { keys: ['simple_cheat_days'], get: () => cheatDays, set: v => { cheatDays = v; }, save: () => writeJson('simple_cheat_days', cheatDays) },
  myFoods: { keys: ['simple_my_foods'], get: () => myFoodStore, set: v => { myFoodStore = v; }, save: () => writeJson('simple_my_foods', myFoodStore) },
  split: { keys: ['simple_split', 'simple_split_anchor', 'simple_split_anchors', 'simple_split_other_excl', 'simple_split_other_hide'], get: () => ({ id: splitId, anchor: splitAnchors[splitId], anchors: Object.assign({}, splitAnchors), otherExcl: Object.assign({}, splitOtherExcl), otherHide: Object.assign({}, splitOtherHide) }), set: v => { splitId = sanitizeSplitId(v && v.id); if (v && v.anchors && typeof v.anchors === 'object') splitAnchors = sanitizeSplitAnchors(v.anchors); else if (v && 'anchor' in v) splitAnchors[splitId] = sanitizeSplitAnchor(v.anchor); splitAnchor = splitAnchors[splitId]; if (v && v.otherExcl && typeof v.otherExcl === 'object') splitOtherExcl = sanitizeSplitOtherExcl(v.otherExcl); if (v && v.otherHide && typeof v.otherHide === 'object') splitOtherHide = sanitizeSplitOtherHide(v.otherHide); }, save: () => writeJson('simple_split', splitId) && writeJson('simple_split_anchor', splitAnchors[splitId]) && writeJson('simple_split_anchors', splitAnchors) && writeJson('simple_split_other_excl', splitOtherExcl) && writeJson('simple_split_other_hide', splitOtherHide) }
};
/* 保存領域だけの取引：parts をまとめて書き込み、1つでも失敗・例外なら全部の保存領域を元の中身に戻して false */
function persistParts(parts) {
  const raws = [];
  parts.forEach(p => PARTS[p].keys.forEach(k => raws.push([k, readRaw(k)])));
  let ok = false;
  try { ok = parts.every(p => PARTS[p].save()); } catch (e) { console.log(e); ok = false; }
  if (!ok) raws.forEach(r => restoreRaw(r[0], r[1]));
  return ok;
}
/* 状態を変える取引：mutate() で parts を変更 → 変わった parts だけ保存。
   mutate が false を返す・失敗・例外のときは、メモリも保存領域も変更前へ戻して通知を1回出し、false を返す
   opts.force … 変わっていなくても全部保存する（復元用） ／ opts.failMsg … 失敗時の通知 */
function transact(parts, mutate, opts) {
  opts = opts || {};
  if (schemaFuture) { alert('新しい版の記録のため、保存できません。記録は変更していません。', 4000, 'err'); return false; } /* 未来版：mutate 前に止める */
  const before = parts.map(p => JSON.stringify(PARTS[p].get()));
  let ok = false;
  try {
    ok = mutate() !== false;
    if (ok) {
      const dirty = opts.force ? parts : parts.filter((p, i) => JSON.stringify(PARTS[p].get()) !== before[i]);
      ok = persistParts(dirty);
    }
  } catch (e) {
    console.log(e);
    ok = false;
  }
  if (!ok) {
    parts.forEach((p, i) => PARTS[p].set(JSON.parse(before[i])));
    alert(opts.failMsg || '保存できませんでした');
  }
  return ok;
}

/* ===================== タイマー ===================== */
function getAudioContext() {
  if (!sharedAudioCtx) {
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    sharedAudioCtx = new AudioContextClass();
  }
  if (sharedAudioCtx.state === 'suspended') {
    sharedAudioCtx.resume();
  }
  return sharedAudioCtx;
}
function fmtTimer(sec) {
  return String(Math.floor(sec / 60)).padStart(2, '0') + ':' + String(sec % 60).padStart(2, '0');
}
function setTimerDisplay(sec) {
  const display = document.getElementById('timerDisplay');
  if (display) display.textContent = fmtTimer(sec);
}
/* カウントダウンとアラームを止める（表示はここでは変えない） */
function clearTimerRun() {
  if (timerInterval) {
    clearInterval(timerInterval);
    timerInterval = null;
  }
  if (alarmInterval) {
    clearInterval(alarmInterval);
    alarmInterval = null;
  }
  targetEndTime = null;
  syncTimerUi();
}
/* タイマーの見た目（目盛りリング・終了時の発光）を更新する窓口。extras.js が timerSync を登録する。
   状態が変わるときだけ呼ぶ（常時ポーリングはしない） */
function syncTimerUi() { try { if (window.timerSync) window.timerSync(); } catch (e) {} }
/* ＋/−：1分単位。動作中・アラーム中でも止めてセットし直し、STARTまで待機 */
function adjustTimer(deltaMin) {
  clearTimerRun();
  lastTimerSec = Math.max(0, Math.min(TIMER_MAX_SEC, lastTimerSec + deltaMin * 60));
  setTimerDisplay(lastTimerSec);
  syncTimerUi();
}
/* START：セット済みの時間からカウントダウン（0秒なら開始しない） */
function startTimer() {
  if (lastTimerSec <= 0) return;
  try { getAudioContext(); } catch (e) {} /* iOS対策：タップ直後の処理の中で音の仕組みを用意しておく（後から作ると無音になることがある） */
  clearTimerRun();
  targetEndTime = Date.now() + lastTimerSec * 1000;
  updateTimerDisplay();
  timerInterval = setInterval(updateTimerDisplay, 200);
  syncTimerUi();
}
function updateTimerDisplay() {
  if (!targetEndTime) return;
  const now = Date.now();
  const diff = targetEndTime - now;
  if (diff <= 0) {
    if (timerInterval) {
      clearInterval(timerInterval);
      timerInterval = null;
    }
    targetEndTime = null;
    setTimerDisplay(0);
    if (!alarmInterval) {
      playSingleBeep();
      alarmInterval = setInterval(playSingleBeep, 400);
    }
    syncTimerUi();
    return;
  }
  setTimerDisplay(Math.ceil(diff / 1000));
}
/* STOP：カウントダウン・アラームを止め、表示をセット済みの時間に戻して待機 */
function stopTimer() {
  clearTimerRun();
  setTimerDisplay(lastTimerSec);
}
function playSingleBeep() {
  try {
    const ctx = getAudioContext();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(880, ctx.currentTime);
    gain.gain.setValueAtTime(0.1, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + 0.15);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.15);
  } catch (e) {
    console.log(e);
  }
  buzz(150);
}

/* ===================== 入力フォーム =====================
   フォームの状態（editingId / formDate / homeInput / homeInputName / warmupMode）はここの関数だけが変える
   ・resetForm … 入力欄と状態を初期化（保存後はすべて、キャンセル／編集の終了では日付指定を残す）
   ・editWorkout … 編集の開始（日付指定は残す） ／ applySuggestion … 過去の記録から入力（「入力中」） */
/* セット行のひな形（最初の行・「＋ セット」・過去の記録からの入力で共通）。入力欄は readonly（専用テンキーで入力）。
   見た目の色・角丸・高さは theme.css が持つ（ここには色系クラスを置かない） */
const SET_INPUT_ATTR = 'type="text" readonly inputmode="none" autocapitalize="off" autocomplete="off" autocorrect="off"';
function setRowHtml(num, w, r, hideX) {
  return '<div class="set-row">' +
    '<span class="set-label text-xs font-bold text-gray-400">' + num + '.</span>' +
    '<span class="set-unit"><input ' + SET_INPUT_ATTR + ' aria-label="重量（kg）" value="' + w + '" class="weight-input w-full border px-3 text-center focus:outline-none"><i>kg</i></span>' +
    '<span class="text-gray-500 font-bold">×</span>' +
    '<span class="set-unit"><input ' + SET_INPUT_ATTR + ' aria-label="回数" value="' + r + '" class="reps-input w-full border px-3 text-center focus:outline-none"><i>回</i></span>' +
    '<button type="button" onclick="removeSetRow(this)"' + (hideX ? ' style="visibility: hidden;"' : '') + ' class="del-x p-2" aria-label="このセットを削除">✕</button>' +
    '</div>';
}
/* 「アップ」入力（ホームの「アップ」ボタン）：種目名の固定文字 */
const WARMUP_NAME = 'アップ';
const FIRST_ROW_HTML = setRowHtml(1, '', '', true);
(function () { const c = document.getElementById('setsContainer'); if (c) c.innerHTML = FIRST_ROW_HTML; })();
/* ===== 入力途中の下書き（v414）：記録本体とは別のキーへ1種目分だけ退避する
   判定は「呼び出した直後の状態（基準）」との比較。変われば下書きあり、元に戻れば下書きなし。
   下書きは集計・分析・PR・回復に入れず、バックアップ／スナップショットにも入れない */
const DRAFT_KEY = 'simple_workout_draft';
let draftBase = null;   /* 呼び出した直後のフォーム状態 */
let draftState = null;  /* 現在の下書き（無ければ null） */
let draftWritten = '';  /* 最後に保存領域へ書けた下書きの文字列（同じ内容を何度も書かない） */
let draftWarned = false; /* 下書きを書けなかった時の通知は1回だけ */
let draftSuspend = 0;   /* フォームをまとめて組み立てている間の判定停止 */
function draftSnapshot() {
  const nameEl = byId('exerciseName'), container = byId('setsContainer');
  const target = editingId !== null ? workouts.find(i => i.id === editingId) : null;
  return {
    name: nameEl ? nameEl.value : '',
    date: target ? target.dateStr : (formDate || null),
    editingId: editingId,
    homeInput: !!homeInput,
    homeInputName: homeInputName || null,
    sets: container ? Array.from(container.querySelectorAll('.set-row')).map(row => [
      (row.querySelector('.weight-input') || {}).value || '',
      (row.querySelector('.reps-input') || {}).value || ''
    ]) : [['', '']]
  };
}
const draftSame = (a, b) => JSON.stringify(a) === JSON.stringify(b);
function sanitizeDraftSnapshot(v) {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return null;
  if (typeof v.name !== 'string' || v.name.length > LIMITS.name) return null;
  if (!isRealDate(v.date)) return null;
  if (!(v.editingId === null || (typeof v.editingId === 'string' && v.editingId.length > 0 && v.editingId.length <= 40))) return null;
  if (typeof v.homeInput !== 'boolean') return null;
  if (!(v.homeInputName === null || (typeof v.homeInputName === 'string' && v.homeInputName.length <= LIMITS.name))) return null;
  if (!Array.isArray(v.sets) || v.sets.length < 1 || v.sets.length > 100) return null;
  const sets = [];
  for (const row of v.sets) {
    if (!Array.isArray(row) || row.length !== 2) return null;
    if (typeof row[0] !== 'string' || typeof row[1] !== 'string') return null;
    if (row[0].length > 20 || row[1].length > 20) return null;
    if (!/^[0-9.]*$/.test(row[0]) || !/^[0-9]*$/.test(row[1])) return null;
    sets.push([row[0], row[1]]);
  }
  return { name: v.name, date: v.date, editingId: v.editingId, homeInput: v.homeInput, homeInputName: v.homeInputName, sets: sets };
}
function sanitizeWorkoutDraft(v) {
  if (!v || typeof v !== 'object' || Array.isArray(v) || v.v !== 1) return null;
  const current = sanitizeDraftSnapshot(v.current), base = sanitizeDraftSnapshot(v.base);
  if (!current || !base || draftSame(current, base)) return null;
  if (current.editingId !== base.editingId || current.date !== base.date) return null;
  if (current.editingId !== null) {
    const target = workouts.find(i => i.id === current.editingId);
    if (!target || target.dateStr !== current.date) return null; /* 対象記録が消えた編集下書きは破棄 */
  }
  return { v: 1, current: current, base: base };
}
function clearWorkoutDraft() {
  draftState = null;
  draftWritten = '';
  draftWarned = false;
  try { storeRemove(DRAFT_KEY); } catch (e) {}
}
function writeWorkoutDraft() {
  if (!draftState) return;
  const ser = JSON.stringify(draftState);
  if (ser === draftWritten) return;
  if (writeJson(DRAFT_KEY, draftState)) { draftWritten = ser; draftWarned = false; }
  else if (!draftWarned) { draftWarned = true; alert('下書きを保存できませんでした。入力はそのまま続けられます', 4000, 'err'); }
}
function syncWorkoutDraft() {
  if (draftSuspend > 0 || warmupMode || schemaFuture) return;
  if (!draftBase) draftBase = draftSnapshot();
  const current = draftSnapshot();
  const base = JSON.parse(JSON.stringify(draftBase));
  if (!current.date) current.date = todayStr(); /* 日付指定なしの新規入力は、変えた日の記録として固定する */
  if (!base.date) base.date = current.date;
  const had = !!draftState;
  if (draftSame(current, base)) {
    if (had) { clearWorkoutDraft(); renderFormHeader(); }
    return;
  }
  draftState = { v: 1, current: current, base: base };
  writeWorkoutDraft(); /* 書き込みに失敗しても入力は止めない（次に変わった時にまた試す） */
  if (!had) renderFormHeader();
}
function setDraftBaseline() {
  clearWorkoutDraft();
  draftBase = draftSnapshot();
}
function draftInfo() {
  return draftState ? JSON.parse(JSON.stringify(draftState.current)) : null;
}
async function confirmDiscardDraft() {
  if (!draftState) return true;
  const d = draftState.current;
  const label = d.name.trim() || '種目名未入力';
  if (!(await askConfirm('「' + escapeHtml(label) + '」（' + formatDate(d.date) + '）の入力途中の下書きがあります。破棄して進みますか？', '破棄'))) return false;
  clearWorkoutDraft();
  return true;
}
function renameWorkoutDraft(oldName, newName) {
  const renameSnap = snap => {
    if (!snap) return;
    if (snap.name.trim() === oldName) snap.name = newName;
    if (snap.homeInputName && snap.homeInputName.trim() === oldName) snap.homeInputName = newName;
  };
  renameSnap(draftBase);
  if (draftState) {
    renameSnap(draftState.current);
    renameSnap(draftState.base);
    writeWorkoutDraft();
  }
  const nameEl = byId('exerciseName');
  if (nameEl && nameEl.value.trim() === oldName) nameEl.value = newName;
  if (homeInputName && homeInputName.trim() === oldName) homeInputName = newName;
  renderFormHeader();
}
function restoreWorkoutDraft() {
  draftBase = draftSnapshot();
  if (schemaFuture) return; /* 未来版では下書きに触らない */
  const raw = loadJson(DRAFT_KEY, null);
  if (raw === null) return;
  const draft = sanitizeWorkoutDraft(raw);
  if (!draft) { clearWorkoutDraft(); return; }
  const cur = draft.current;
  draftSuspend++;
  try {
    editingId = cur.editingId;
    formDate = cur.editingId !== null ? null : (cur.date === todayStr() ? null : cur.date);
    homeInput = cur.homeInput;
    homeInputName = cur.homeInputName;
    hideSuggest();
    endWarmup();
    const nameEl = byId('exerciseName'), container = byId('setsContainer'), saveBtn = byId('saveBtn');
    if (nameEl) nameEl.value = cur.name;
    if (container) container.innerHTML = cur.sets.map((row, i) => setRowHtml(i + 1, escapeHtml(row[0]), escapeHtml(row[1]), cur.sets.length === 1)).join('');
    if (saveBtn) saveBtn.textContent = cur.editingId !== null ? '更新' : '保存';
  } finally { draftSuspend--; }
  draftBase = draft.base;
  draftState = draft;
  draftWritten = JSON.stringify(draft);
  renderFormHeader();
}
document.addEventListener('input', e => {
  const t = e.target;
  if (!t) return;
  if (t.id === 'exerciseName' || (t.closest && t.closest('#setsContainer') && (t.classList.contains('weight-input') || t.classList.contains('reps-input')))) syncWorkoutDraft();
});

restoreWorkoutDraft(); /* 起動時はフォームへ戻しておくだけ。画面はトップのままで、テンキーも開かない */
/* フォーム上部（#formHeaderContainer）は状態から組み立てる
   ・編集中 → 「編集中（キャンセル）」（日付指定は裏で保持し、編集が終わると戻る）
   ・日付指定（formDate）がある → 「○/○ の記録を追加（キャンセル）」
   ・ホームの「入力」／サジェストから来た → 「入力中（キャンセル）」を日付指定の下に並べる
   キャンセルは見出しのすぐ右（左詰め）に置き、右端のタイマー STOP との誤タップを防ぐ */
function hdrRow(title, fn, label) {
  return '<div class="flex items-center gap-3 mb-2.5"><h2 class="text-sm font-semibold text-orange-400 uppercase tracking-wider">' + title +
    '</h2><button type="button" onclick="' + fn + '" class="text-xs text-gray-400 hover:text-white">' + label + '</button></div>';
}
function renderFormHeader() {
  const h = byId('formHeaderContainer');
  if (!h) return;
  let html = '';
  if (draftState) {
    const d = draftState.current;
    const title = (d.editingId !== null ? '編集中' : '入力中') + (d.date !== todayStr() ? '（' + formatDate(d.date) + '）' : '');
    html = hdrRow(title, 'cancelEdit()', 'キャンセル');
  } else if (editingId !== null) html = hdrRow('編集中', 'cancelEdit()', 'キャンセル');
  else {
    if (formDate && formDate !== todayStr()) html += hdrRow(formatDate(formDate) + ' の記録を追加', 'setFormDate(null)', 'キャンセル'); /* 日付は過去日の時だけ出す（全部共通のルール） */
    if (homeInput) html += hdrRow('入力中', 'cancelEdit()', 'キャンセル');
  }
  h.innerHTML = html;
}
/* 「この日にトレを追加」：記録日を指定（null で今日に戻す） */
function setFormDate(ds) {
  formDate = ds || null;
  if (ds && warmupMode) { /* 「この日にトレを追加」したら、アップ入力は終えて通常の空フォームへ */
    homeInput = false;
    homeInputName = null;
    resetFormFields();
  }
  renderFormHeader();
  if (!draftState) draftBase = draftSnapshot();
}
/* 「この日に有酸素を追加」 */
function setCardioDate(ds) {
  cardioDate = ds || null;
  const el = byId('cardioDateBanner');
  if (!el) return;
  el.innerHTML = (cardioDate && cardioDate !== todayStr()) ? `
    <div class="flex items-center gap-3 mb-2.5">
      <h2 class="text-sm font-semibold text-orange-400 uppercase tracking-wider">${formatDate(cardioDate)} の有酸素を追加</h2>
      <button type="button" onclick="setCardioDate(null)" class="text-xs text-gray-400 hover:text-white">キャンセル</button>
    </div>
  ` : '';
}
function hideSuggest() {
  const box = byId('suggestionBox');
  if (box) { box.classList.add('hidden'); box.innerHTML = ''; }
}
/* 「アップ」状態の切り替えはここだけ（フラグと保存ボタンの無効／有効を必ずセットで変える）。
   フォームの各操作は、アップを始める／終えるを宣言するだけにして、ここ以外で warmupMode と保存ボタンを直接触らない */
function setWarmup(on) {
  warmupMode = on;
  const b = byId('saveBtn');
  if (b) b.disabled = on;
}
/* 「アップ」入力を終える */
function endWarmup() { setWarmup(false); }
/* ホームの「アップ」：種目名に「アップ」・セット欄に 30%/60%/80% の行（sets は {weight, reps} の配列）を入れ、
   「入力中＋キャンセル」を出して、保存ボタンを無効にする（トレーニング記録として保存させない） */
function startWarmup(sets) {
  const nameEl = byId('exerciseName'), container = byId('setsContainer'), saveBtn = byId('saveBtn');
  if (!nameEl || !container || !saveBtn || !sets || !sets.length) return;
  editingId = null;
  resetFormFields(); /* 入力欄を初期化（日付指定は残す）。ここで保存ボタンも一度元に戻る */
  padClose();
  nameEl.value = WARMUP_NAME;
  container.innerHTML = '';
  sets.forEach(s => addSetRow(s.weight, s.reps));
  homeInput = true;
  homeInputName = WARMUP_NAME;
  setWarmup(true);
  clearWorkoutDraft(); /* アップへ進む前の破棄確認は呼び出し側。ここでは古い下書きを残さない */
  draftBase = draftSnapshot();
  renderFormHeader();
}
/* 入力欄だけを初期状態に戻す（状態・ヘッダーは触らない） */
function resetFormFields() {
  const nameEl = byId('exerciseName'), saveBtn = byId('saveBtn'), container = byId('setsContainer');
  if (nameEl) nameEl.value = '';
  hideSuggest();
  if (saveBtn) saveBtn.textContent = '保存';
  if (container) container.innerHTML = FIRST_ROW_HTML;
  endWarmup(); /* 通常のリセット（キャンセル・別種目への切り替え・保存後など）では保存ボタンを元に戻す */
}
function resetForm(keep) {
  const keepDate = (keep === true || editingId !== null) ? formDate : null;
  editingId = null;
  window.__sheetEditTop = false; /* カレンダー編集の「終わったらトップへ戻る」は、編集をやめたら消す */
  formDate = keepDate;
  homeInput = false;
  homeInputName = null;
  resetFormFields();
  padClose();
  clearWorkoutDraft();
  draftBase = draftSnapshot();
  renderFormHeader();
}
/* キャンセル：フォームをリセットし、フォーカス（とテンキー）も外してキーボードが勝手に立ち上がらないようにする */
function cancelEdit() {
  const backToTop = !!window.__sheetEditTop; /* カレンダーから入った編集は、キャンセルでもトップへ戻る */
  const crossedDraft = draftState && draftState.current.editingId === null && draftState.current.date !== todayStr();
  resetForm(!crossedDraft); /* 日付をまたいだ下書きをやめたら、今日の空フォームへ戻す */
  blurActive();
  if (backToTop && window.enterTop) { try { window.enterTop(); } catch (e) { console.log(e); } }
}
/* 編集の開始：日付指定（formDate）は消さない */
function editWorkout(id) {
  const target = workouts.find(i => i.id === id);
  if (!target) return;
  editingId = id;
  homeInput = false;
  homeInputName = null;
  hideSuggest();
  renderFormHeader();
  const saveBtn = byId('saveBtn'), nameEl = byId('exerciseName'), container = byId('setsContainer');
  endWarmup(); /* 編集を始めたら保存（更新）ボタンを有効に */
  if (saveBtn) saveBtn.textContent = '更新';
  if (nameEl) nameEl.value = target.name;
  if (container) {
    container.innerHTML = '';
    target.setList.forEach(set => addSetRow(set.weight, set.reps));
  }
  setDraftBaseline(); /* 呼び出しただけでは下書きにしない */
  renderFormHeader();
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

/* メニューで「非表示」にした種目は、入力候補に出さない（履歴のデータは残る） */
function isHiddenExercise(name) {
  if (!menuData) return false;
  const lists = Object.values(menuData);
  const off = lists.some(m => m && Array.isArray(m.off) && m.off.includes(name));
  const on = lists.some(m => m && Array.isArray(m.on) && m.on.includes(name));
  return off && !on;
}
/* 種目名の入力：別の名前に書き換えたら「入力中」の紐づき（前回のセット内容）を外し、入力に合う候補は常に最新化 */
function checkExerciseSuggestion() {
  const nameEl = byId('exerciseName');
  const box = byId('suggestionBox');
  if (!nameEl || !box) return;
  if (homeInput && nameEl.value.trim() !== homeInputName) {
    const v = nameEl.value;
    resetFormFields(); /* セット行・候補を初期状態に（種目名と日付指定は戻す） */
    nameEl.value = v;
    homeInput = false;
    homeInputName = null;
    renderFormHeader();
  }
  const query = nameEl.value.trim().toLowerCase();
  if (!query || editingId !== null) {
    box.classList.add('hidden');
    box.innerHTML = '';
    return;
  }
  const sortedWorkouts = [...workouts].sort((a, b) => idNumDiff(b, a));
  const matched = [];
  const seenNames = new Set();
  for (const workout of sortedWorkouts) {
    if (isHiddenExercise(workout.name)) continue;
    if (workout.name.toLowerCase().startsWith(query)) {
      if (!seenNames.has(workout.name)) {
        seenNames.add(workout.name);
        matched.push(workout);
      }
    }
  }
  if (matched.length === 0) {
    box.classList.add('hidden');
    box.innerHTML = '';
    return;
  }
  const displayItems = matched.slice(0, 5);
  let html = '';
  for (const item of displayItems) {
    html += `
      <button type="button" onclick="applySuggestion('${item.id}')" class="w-full px-4 py-3 text-left text-xs text-gray-200 hover:bg-gray-800 hover:text-orange-400 border-b border-gray-800 last:border-b-0 transition flex justify-between items-center">
        <span class="font-bold">${formatDate(item.dateStr)} ${escapeHtml(item.name)}</span>
      </button>
    `;
  }
  box.classList.remove('hidden');
  box.innerHTML = html;
}
/* 過去の記録から入力（編集中は対象外）。「入力中」＋「キャンセル」を出す */
async function applySuggestion(id) {
  const target = workouts.find(i => i.id === id);
  if (!target) return;
  if (draftState && !(await confirmDiscardDraft())) { hideSuggest(); return; }
  const nameEl = byId('exerciseName');
  const container = byId('setsContainer');
  if (nameEl) nameEl.value = target.name;
  hideSuggest();
  endWarmup(); /* 過去の記録から入力するときは保存ボタンを有効に */
  if (container) {
    container.innerHTML = '';
    target.setList.forEach(set => addSetRow(set.weight, set.reps));
  }
  if (editingId !== null) { setDraftBaseline(); renderFormHeader(); return; }
  homeInput = true;
  homeInputName = nameEl ? nameEl.value.trim() : null;
  setDraftBaseline(); /* 前回セットを呼び出しただけでは下書きにしない */
  renderFormHeader();
}
/* kg・回の欄は専用テンキー（extras.js）で入力するため readonly・OSキーボードなし */
function addSetRow(w = '', r = '') {
  const container = document.getElementById('setsContainer');
  if (!container) return;
  const rows = container.querySelectorAll('.set-row');
  const num = rows.length + 1;
  if (w === '' && rows.length > 0) {
    const lastInp = rows[rows.length - 1].querySelector('.weight-input');
    if (lastInp && lastInp.value) w = lastInp.value;
  }
  const div = document.createElement('div');
  div.innerHTML = setRowHtml(num, w, r, false);
  const row = div.firstElementChild;
  container.appendChild(row);
  updateNums();
  return row;
}
/* 「＋ セット」ボタン：行を足し、テンキーが開いていれば追加した行の kg へ移す（開いていなければ何もしない）
   ※履歴や候補からの自動追加は addSetRow を直接呼ぶのでテンキーは動かさない */
function addSetRowByButton() {
  const row = addSetRow();
  if (row) row.classList.add('row-in'); /* 追加した行だけ、ふわっと現れる（theme.css の rowIn） */
  if (window.Numpad) window.Numpad.followNewRow();
  syncWorkoutDraft();
}
function removeSetRow(btn) {
  const container = document.getElementById('setsContainer');
  if (!container) return;
  const rows = container.querySelectorAll('.set-row');
  if (rows.length <= 1) return;
  const row = btn && btn.closest ? btn.closest('.set-row') : null;
  if (!row) return;
  if (window.Numpad) window.Numpad.release(row); /* テンキーがこの行を指していれば閉じる */
  row.remove();
  updateNums();
  syncWorkoutDraft();
}
function updateNums() {
  const rows = document.querySelectorAll('.set-row');
  rows.forEach((row, idx) => {
    const label = row.querySelector('.set-label');
    const rm = row.querySelector('button');
    if (label) label.textContent = `${idx + 1}.`;
    if (rm) rm.style.visibility = rows.length === 1 ? 'hidden' : 'visible';
  });
}

/* ===================== 履歴の件数（表示件数の状態） ===================== */
const workoutDayTotal = () => new Set(workouts.map(i => i.dateStr)).size;
const cardioDayTotal = () => new Set(cardios.map(i => i.dateStr)).size;
/* 件数が総数を超えていたら、step 件単位で総数に収める */
const clampCount = (count, total, step) => count > total ? Math.max(step, Math.ceil(total / step) * step) : count;
function loadMoreDays() {
  if (visibleDaysCount >= workoutDayTotal()) return;
  visibleDaysCount += PAGE_STEP;
  requestRender('w');
}
function loadLessDays() {
  if (visibleDaysCount <= PAGE_STEP) return;
  visibleDaysCount = Math.max(PAGE_STEP, visibleDaysCount - PAGE_STEP);
  requestRender('w');
}
function loadMoreCardioDays() {
  if (visibleCardioDaysCount >= cardioDayTotal()) return;
  visibleCardioDaysCount += CARDIO_PAGE_STEP;
  requestRender('c');
}
function loadLessCardioDays() {
  if (visibleCardioDaysCount <= CARDIO_PAGE_STEP) return;
  visibleCardioDaysCount = Math.max(CARDIO_PAGE_STEP, visibleCardioDaysCount - CARDIO_PAGE_STEP);
  requestRender('c');
}
/* 画面を切り替えたら、履歴の表示件数は基準に戻す（トレーニング＝5件、有酸素＝5件）。戻したほうを true で返す */
function resetPaging() {
  const r = { w: visibleDaysCount !== PAGE_STEP, c: visibleCardioDaysCount !== CARDIO_PAGE_STEP };
  visibleDaysCount = PAGE_STEP;
  visibleCardioDaysCount = CARDIO_PAGE_STEP;
  return r;
}

/* ===================== 操作（アクション）：データを変える入口 =====================
   どれも「検証 → transact → 失敗なら画面を元の記録に揃えて false ／ 成功なら requestRender を1回」 */

/* 保存ボタン連打防止（保存に成功したら少しの間だけ押せない）と、成功の通知 */
function lockButton(btn) {
  if (!btn) return;
  btn.disabled = true;
  btn.classList.add('is-busy');
  setTimeout(() => { btn.disabled = (btn.id === 'saveBtn' && warmupMode); btn.classList.remove('is-busy'); }, LOCK_MS); /* アップ入力中は保存ボタンを無効のまま */
}
function savedFeedback(btn, msg) {
  buzz(25);
  alert(msg || '保存しました', msg ? 4000 : 0, 'ok');
  lockButton(btn);
}
/* 保存直後の表示（v552）：今回入力したセットだけから、一番重いセット（同重量は回数が多い方）を出す */
function savedWorkoutMsg(name, setList, editing, restCleared, dateStr) {
  const best = (setList || []).reduce((b, s) => (!b || s.weight > b.weight || (s.weight === b.weight && s.reps > b.reps)) ? s : b, null);
  if (!best) return editing ? '更新しました' : '保存しました';
  let setText;
  if (typeof fmtSet === 'function' && ((typeof isBwExercise === 'function' && isBwExercise(name)) || (typeof isDbExercise === 'function' && isDbExercise(name)))) setText = fmtSet(best, name, dateStr); /* 自重・ダンベル登録種目は共通表示（v559） */
  else setText = best.weight ? best.weight + 'kg×' + best.reps + '回' : best.reps + '回';
  const more = setList.length > 1 ? 'ほか' + (setList.length - 1) + 'セット' : '';
  return '✓ ' + name + ' ' + setText + more + 'を' + (editing ? '更新しました' : '保存しました') +
    (restCleared ? '（休息日の記録を外しました）' : '');
}

/* トレーニングの保存。成否を true / false で返す
   記録（simple_workouts）・部位（simple_day_ppl）・メニュー（simple_menu_tpl / simple_menu）を1つの取引で保存し、
   どれか1つでも失敗・例外なら全部を元へ戻す（フォームはそのまま残す）。成功のときだけ「保存しました」・連打ロック */
let saveWorkoutBusy = false; /* 確認ダイアログ待ちの間に二重に保存処理が走らないための番兵 */
async function saveWorkout() {
  if (saveWorkoutBusy) return false;
  saveWorkoutBusy = true;
  try { return await saveWorkoutInner(); } finally { saveWorkoutBusy = false; }
}
async function saveWorkoutInner() {
  const btn = byId('saveBtn');
  if (btn && btn.disabled) return false;
  if (warmupMode) return false; /* 「アップ」は記録として保存しない */
  const nameInput = byId('exerciseName');
  const container = byId('setsContainer');
  if (!nameInput || !container) return false;
  const name = nameInput.value.trim();
  if (!name) {
    alert('種目名を入力してください');
    return false;
  }
  if (name.length > LIMITS.name) {
    alert('種目名は' + LIMITS.name + '文字以内で入力してください');
    return false;
  }
  const rows = container.querySelectorAll('.set-row');
  const setList = [];
  let tooBig = false;
  let halfRow = 0; /* 片方だけ空の行（最初の行番号。0＝なし）。黙って捨てずに確認するため */
  rows.forEach((row, ri) => {
    const wEl = row.querySelector('.weight-input');
    const rEl = row.querySelector('.reps-input');
    if (!wEl || !rEl) return;
    if (!halfRow && (wEl.value.trim() === '') !== (rEl.value.trim() === '')) halfRow = ri + 1;
    const w = parseFloat(wEl.value);
    const r = parseInt(rEl.value);
    if (w > LIMITS.weight || r > LIMITS.reps) { tooBig = true; return; }
    if (isValidSet(w, r)) {
      setList.push({ weight: w, reps: r });
    }
  });
  if (tooBig) {
    alert('重量は' + LIMITS.weight + 'kg以下、回数は' + LIMITS.reps + '回以下で入力してください');
    return false;
  }
  if (halfRow) {
    if (!(await askConfirm(halfRow + '行目は重量か回数が空です。その行を除いて保存しますか？', '保存'))) return false;
  }
  if (setList.length === 0) {
    alert('有効な重量と回数を入力してください');
    return false;
  }
  if (editingId && !workouts.some(i => i.id === editingId)) {
    resetForm(); /* 対象記録が消えた編集下書きは破棄して、通常の空フォームへ戻す */
    alert('編集する記録が見つかりません', 0, 'err');
    return false;
  }
  /* 編集で名前が同日の別記録と重なる場合は、黙って2件にせず統合するか確認する（新規保存の統合と同じ並び） */
  let mergeInto = null;
  if (editingId) {
    const editTarget = workouts.find(i => i.id === editingId);
    if (editTarget) mergeInto = workouts.find(i => i.id !== editingId && i.dateStr === editTarget.dateStr && i.name === name) || null;
    if (mergeInto) {
      if (!(await askConfirm('同じ日に「' + escapeHtml(name) + '」の記録があります。編集したセットをそちらに統合しますか？<br>（元の記録は消えます）', '統合'))) return false;
    }
  }

  const today = todayStr();
  const day = (editingId === null && formDate) || today; /* 部位・メニューを決める日（「この日にトレを追加」の日付） */
  const type = day === today ? todayType() : pplOf(day);  /* 保存前に決める（保存すると今日の部位が変わるため） */
  /* PR判定用：保存前の「他の日の最高値」と「その日の保存前の値」を控える（保存後に比べる） */
  const prDate = editingId ? (workouts.find(i => i.id === editingId) || {}).dateStr || day : (formDate || today);
  let prBefore = null;
  try { if (typeof prSnap === 'function') prBefore = prSnap(name, prDate); } catch (e) { console.log(e); }
  if (typeof ensureDailySnapshot === 'function') ensureDailySnapshot(); /* スナップショットは保存「前」の状態で作る（その日1回だけ） */
  const backToTop = !!window.__sheetEditTop; /* カレンダーの日付シートから編集に入ったときだけ、保存後にトップへ戻る */
  window.__sheetEditTop = false;
  const wasEditing = !!editingId; /* resetForm で消える前に控える（v552） */
  const restCleared = !!restDays[prDate]; /* 休息日にトレを保存したらマークは自動で外れる（同じ取引の中。通知は保存通知に1行で添える） */
  const ok = transact(['workouts', 'dayPpl', 'menu', 'rest'], () => {
    if (restCleared) delete restDays[prDate];
    if (editingId) {
      const target = workouts.find(i => i.id === editingId);
      const dest = mergeInto ? workouts.find(i => i.id === mergeInto.id) : null;
      if (dest && dest.dateStr === target.dateStr && dest.name === name) {
        dest.setList = dest.setList.concat(setList); /* 既存のセットの後ろに足す（新規保存の統合と同じ） */
        workouts.splice(workouts.findIndex(i => i.id === editingId), 1); /* 編集元の記録は消す */
      } else {
        target.name = name;
        target.setList = setList;
      }
    } else {
      const dateStr = formDate || today;
      const existing = workouts.find(i => i.dateStr === dateStr && i.name === name);
      if (existing) {
        existing.setList = existing.setList.concat(setList);
      } else {
        workouts.push({ id: Date.now().toString(), name, dateStr, setList });
      }
    }
    /* その日の部位が未登録なら、保存前に決めた部位を登録する */
    if (dayPplMap[day] === undefined && workouts.some(w => w.dateStr === day)) dayPplMap[day] = type;
    /* メニューにまだ無い種目は、その日の部位の選択中の枠へ追加する */
    if (workouts.some(w => w.dateStr === day && w.name.trim() === name)) menuAddExercise(dayPplMap[day] || type, name);
  });
  if (!ok) {
    requestRender('w'); /* 通知は transact が出した。画面を元の記録に揃える */
    return false;
  }
  try {
    resetForm();
    requestRender({ w: true, menu: true });
    /* 保存後はフォーカスを当てない（キーボード・テンキーとも勝手に開かない） */
    nameInput.blur();
    blurActive();
  } catch (e) { console.log(e); }
  savedFeedback(btn, savedWorkoutMsg(name, setList, wasEditing, restCleared, prDate));
  /* 2回目以降で過去最高を超えたときだけ、金色の「記録更新！！」モーダルとバイブ（初回記録は出さない） */
  try { if (prBefore && prCheck(prBefore)) showPRModal(prTitle(prBefore)); } catch (e) { console.log(e); }
  if (backToTop && window.enterTop) { try { window.enterTop(); } catch (e) { console.log(e); } }
  return true;
}

/* 有酸素の保存。成否を true / false で返す（失敗・例外は元に戻す） */
/* HIITを実施した日の判定と記録（残すのは日付とプリセット名だけ。分数・kcalは保存しない） */
const hiitDoneOn = d => hiitDays.some(x => x.d === d);
const hiitEntriesOn = d => hiitDays.filter(x => x.d === d);
const mealItemKcal = it => Math.round(it.kcal); /* 入力されたPFC量（食べた量分）で計算する。gはメモ扱いで計算に使わない */
const mealItemsKcal = items => (items || []).reduce((a, it) => a + mealItemKcal(it), 0);
const mealEntriesOn = d => (mealStore && mealStore.days && mealStore.days[d]) || [];
const suppEntriesOn = d => (suppStore && suppStore.days && suppStore.days[d]) || [];
const mealDayKcal = d => mealEntriesOn(d).reduce((a, e) => a + mealItemsKcal(e.items), 0);
function markHiitDay(dateStr, name, cfg) {
  if (!isRealDate(dateStr)) return false;
  const nm = typeof name === 'string' ? name.trim().slice(0, 20) : '';
  const c = hiitCfgOf(cfg);
  if (typeof ensureDailySnapshot === 'function') ensureDailySnapshot(); /* スナップショットは保存「前」の状態で作る（その日1回だけ） */
  const restCleared = !!restDays[dateStr]; /* HIITのある日は休息日にできないので、休息日にHIITを記録したらマークも外す（トレ保存と同じ扱い） */
  const ok = transact(['hiit', 'rest'], () => {
    if (restCleared) delete restDays[dateStr];
    const ent = { d: dateStr, name: nm };
    if (c) { ent.w = c.w; ent.r = c.r; ent.n = c.n; }
    hiitDays = hiitDays.concat(ent).sort((a, b) => a.d < b.d ? -1 : a.d > b.d ? 1 : 0);
  });
  if (ok && restCleared) alert('休息日の記録を外しました', 4000, 'ok');
  return ok;
}
/* 日付シートのHIIT欄から、その日の実施マークを1件だけ取り消す（同じ種類が複数あれば最初の1件） */
function removeHiitDay(dateStr, name) {
  const idx = hiitDays.findIndex(x => x.d === dateStr && x.name === name);
  if (idx < 0) return true;
  return transact(['hiit'], () => { hiitDays = hiitDays.filter((_, i) => i !== idx); });
}
/* 有酸素の種目選択（ページを離れたら初期＝ウォークに戻す。保存では戻さない） */
let cardioKindSel = 'walk';
function paintCardioKindChips() {
  document.querySelectorAll('#cardioKindRow .hiit-chip').forEach(ch => ch.classList.toggle('on', ch.dataset.ck === cardioKindSel));
}
window.setCardioKind = function (k) { cardioKindSel = cardioKindId(k); paintCardioKindChips(); };
window.resetCardioKindSel = function () { cardioKindSel = 'walk'; paintCardioKindChips(); };
function saveCardio() {
  const btn = byId('saveCardioBtn');
  if (btn && btn.disabled) return false;
  const minInput = byId('cardioMinutes');
  if (!minInput) return false;
  const minutes = parseInt(minInput.value);
  if (isNaN(minutes) || minutes <= 0) {
    alert('有効な時間を入力してください');
    return false;
  }
  const dateStr = cardioDate || todayStr();
  if (typeof ensureDailySnapshot === 'function') ensureDailySnapshot(); /* スナップショットは保存「前」の状態で作る（その日1回だけ） */
  const ok = transact(['cardios'], () => {
    const existingCardio = cardios.find(i => i.dateStr === dateStr && cardioKindOf(i) === cardioKindSel);
    if (existingCardio) {
      existingCardio.minutes += minutes;
    } else {
      cardios.push({ id: Date.now().toString(), minutes: minutes, dateStr: dateStr, kind: cardioKindSel });
    }
  });
  if (!ok) {
    requestRender('c');
    return false;
  }
  try {
    minInput.value = '';
    setCardioDate(null);
    requestRender('c');
    padClose();
    blurActive();
  } catch (e) { console.log(e); }
  savedFeedback(btn);
  /* 有酸素の保存ご褒美：PRと同じハンコ演出を毎回出す */
  try { if (typeof showCardioModal === 'function') showCardioModal(minutes); } catch (e) { console.log(e); }
  return true;
}

/* 記録の削除。その日の記録が0件になったら、部位の情報もいっしょに消す（どちらかが保存できなければ両方元のまま） */
async function deleteWorkout(id) {
  const idx = workouts.findIndex(i => i.id === id);
  const gone = idx >= 0 ? workouts[idx] : null;
  if (!(await askConfirm(gone ? escapeHtml(gone.name) + 'の記録を削除しますか？' : 'この記録を削除しますか？'))) return;
  const hadPpl = !!(gone && (gone.dateStr in dayPplMap));
  const oldPpl = hadPpl ? dayPplMap[gone.dateStr] : undefined;
  const ok = transact(['workouts', 'dayPpl'], () => {
    workouts = workouts.filter(i => i.id !== id);
    if (gone && !workouts.some(i => i.dateStr === gone.dateStr)) delete dayPplMap[gone.dateStr];
  });
  if (ok && (editingId === id || (draftState && draftState.current.editingId === id))) resetForm(); /* 削除できたときだけ、編集中の入力と下書きを消す */
  requestRender('w');
  if (ok && gone && window.showUndoToast) { /* 削除直後だけ「元に戻す」を出す */
    showUndoToast('記録を削除しました', () => {
      transact(['workouts', 'dayPpl', 'rest'], () => {
        if (!workouts.some(i => i.id === gone.id)) workouts.splice(Math.min(idx, workouts.length), 0, gone);
        if (hadPpl && !(gone.dateStr in dayPplMap)) dayPplMap[gone.dateStr] = oldPpl;
        if (workouts.some(i => i.dateStr === gone.dateStr)) delete restDays[gone.dateStr]; /* 戻した日が休息日マーク済みなら外す（両立させない） */
      });
      requestRender('all');
    });
  }
}
async function deleteCardio(id) {
  if (!(await askConfirm('この有酸素記録を削除しますか？'))) return;
  const idx = cardios.findIndex(i => i.id === id);
  const gone = idx >= 0 ? cardios[idx] : null;
  const ok = transact(['cardios'], () => { cardios = cardios.filter(i => i.id !== id); });
  requestRender('c');
  if (ok && gone && window.showUndoToast) { /* 削除直後だけ「元に戻す」を出す */
    showUndoToast('有酸素記録を削除しました', () => {
      transact(['cardios'], () => {
        if (!cardios.some(i => i.id === gone.id)) cardios.splice(Math.min(idx, cardios.length), 0, gone);
      });
      requestRender('all');
    });
  }
}
/* 履歴・日付シートの部位変更。失敗しても画面は保存結果（元の値）に揃える */
function updateDayPpl(dateStr, v) {
  const val = (v && typeof v === 'object') ? v.value : v; /* 部位の内部名。要素が渡されても value を使う */
  if (!PPL_TYPES.includes(val)) return;
  transact(['dayPpl'], () => { dayPplMap[dateStr] = val; });
  requestRender('w');
}

/* 休息日マークの付け外し（トップの「休息日」ボタンと日シートのトグルの共通入口）。
   実績専用なので未来日には付けない。トレ・HIIT記録がある日には付けられない（有酸素のみは可）。
   すでに付いているマークは、記録と重なっていても外せる（付け外しの出口を塞がない）。
   部位ラベル（simple_day_ppl）には触れないので、付け外しで今日の部位は進まない */
function toggleRestDay(dateStr) {
  if (!isRealDate(dateStr) || dateStr > todayStr()) return false;
  const marked = !!restDays[dateStr];
  if (!marked && dayKind(dateStr) === 'train') return false;
  const ok = transact(['rest'], () => {
    if (marked) delete restDays[dateStr];
    else restDays[dateStr] = 1;
  });
  if (ok) requestRender('w'); /* トップ・カレンダー・開いている日シートを揃える */
  return ok;
}

/* ===================== 履歴リスト（描画だけ。呼ぶのは extras.js の paint） ===================== */
/* ===== 履歴の件数ボタン（− N件 / ＋ N件。＋ボタンを2分割した幅で横並び）
   N はトレーニング履歴＝PAGE_STEP（5件）、有酸素履歴＝CARDIO_PAGE_STEP（5件） ===== */
function renderPager(container, visible, total, step, onLess, onMore) {
  if (!container) return;
  container.innerHTML = '';
  if (total <= step && visible <= step) return;
  const wrap = document.createElement('div');
  wrap.className = 'grid grid-cols-2 border-b border-gray-700';
  const mk = (label, fn, disabled, extra) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = label;
    b.className = 'pager-btn w-full py-3 bg-gray-800 hover:bg-gray-700 text-gray-200 text-sm font-bold transition active:scale-[0.98]' + extra;
    b.disabled = disabled;
    b.onclick = fn;
    return b;
  };
  wrap.appendChild(mk('− ' + step + '件', onLess, visible <= step, ' border-r border-gray-700'));
  wrap.appendChild(mk('＋ ' + step + '件', onMore, visible >= total, ''));
  container.appendChild(wrap);
}

/* 修行履歴の行表示：日付・分割名・部位名のみ。分割名は部位タイプから判定し、
   過去の共通 OTHER だけはどの分割か記録に残っていないので選択中の分割名を出す */
const HIST_PART_LABEL = { PUSH: 'Push', PULL: 'Pull', LEGS: 'Legs', UPPER: 'Upper', LOWER: 'Lower', FULL: 'Full', CHEST: 'Chest', BACK: 'Back', LEG: 'Leg', SHOULDER: 'Shoulder & Arms', A: 'A', B: 'B', OTHER: 'Other', PPL_OTHER: 'Other', UL_OTHER: 'Other', FB_OTHER: 'Other', BRO_OTHER: 'Other' };
const HIST_SPLIT_OF = { PUSH: 'PPL', PULL: 'PPL', LEGS: 'PPL', PPL_OTHER: 'PPL', UPPER: 'Upper / Lower', LOWER: 'Upper / Lower', UL_OTHER: 'Upper / Lower', FULL: 'Full Body', FB_OTHER: 'Full Body', CHEST: 'Bro Split', BACK: 'Bro Split', LEG: 'Bro Split', SHOULDER: 'Bro Split', BRO_OTHER: 'Bro Split', A: 'A/B Full Body', B: 'A/B Full Body' };
const histSplitLabel = t => HIST_SPLIT_OF[t] || splitDef().name;
function drawWorkoutList() {
  const wrapper = document.getElementById('workoutListWrapper');
  const list = document.getElementById('workoutList');
  const moreContainer = document.getElementById('workoutMoreContainer');
  const empty = document.getElementById('emptyMessage');
  if (!list || !wrapper) return;
  list.innerHTML = '';
  if (moreContainer) moreContainer.innerHTML = '';
  if (workouts.length === 0) {
    wrapper.classList.add('hidden');
    if (empty) empty.classList.remove('hidden');
    return;
  }
  wrapper.classList.remove('hidden');
  if (empty) empty.classList.add('hidden');

  const grouped = {};
  workouts.forEach(item => {
    if (!grouped[item.dateStr]) grouped[item.dateStr] = [];
    grouped[item.dateStr].push(item);
  });
  const sortedDates = Object.keys(grouped).sort((a, b) => new Date(b) - new Date(a));
  visibleDaysCount = clampCount(visibleDaysCount, sortedDates.length, PAGE_STEP);
  const displayDates = sortedDates.slice(0, visibleDaysCount);

  displayDates.forEach(dateStr => {
    const t = pplOf(dateStr);
    const row = document.createElement('div');
    row.className = 'p-4';
    row.dataset.day = dateStr;
    row.innerHTML = '<div class="flex items-center gap-2.5 flex-wrap select-none">' +
      '<span class="hist-date">' + formatDate(dateStr) + '</span>' +
      '<span class="hist-split">' + histSplitLabel(t) + '</span>' +
      '<span class="hist-part">' + (HIST_PART_LABEL[t] || t) + '</span></div>';
    list.appendChild(row);
  });
  renderPager(moreContainer, visibleDaysCount, sortedDates.length, PAGE_STEP, loadLessDays, loadMoreDays);
  /* 履歴は閲覧専用（編集・削除・部位変更は、カレンダーの日付シートから）。分析・ホーム・カレンダーは extras.js の paint が続けて更新する */
}

/* 有酸素リスト。今月・今週の有酸素の集計は「編集・分析」（extras.js の renderAnalysis）が描く */
function drawCardioList() {
  const wrapper = document.getElementById('cardioListWrapper');
  const list = document.getElementById('cardioList');
  const moreContainer = document.getElementById('cardioMoreContainer');
  const empty = document.getElementById('emptyCardioMessage');
  if (!list || !wrapper) return;
  list.innerHTML = '';
  if (moreContainer) moreContainer.innerHTML = '';

  if (cardios.length === 0 && hiitDays.length === 0) {
    wrapper.classList.add('hidden');
    if (empty) empty.classList.remove('hidden');
    return;
  }
  wrapper.classList.remove('hidden');
  if (empty) empty.classList.add('hidden');

  const dateSet = new Set(cardios.map(i => i.dateStr));
  hiitDays.forEach(x => dateSet.add(x.d));
  const sortedDates = [...dateSet].sort((a, b) => new Date(b) - new Date(a));
  visibleCardioDaysCount = clampCount(visibleCardioDaysCount, sortedDates.length, CARDIO_PAGE_STEP);
  const displayDates = sortedDates.slice(0, visibleCardioDaysCount);

  displayDates.forEach(dateStr => {
    const dayCardios = cardios.filter(i => i.dateStr === dateStr).sort((a, b) => idNumDiff(a, b));
    const div = document.createElement('div');
    div.className = 'p-3.5';
    if (dayCardios.length) {
      const lines = dayCardios.map((c, i) => {
        const kpm = (typeof window.cardioKcalPerMin === 'function') ? window.cardioKcalPerMin(cardioKindOf(c)) : KCAL_PER_MIN;
        /* HIIT実施日の🔥は日付の横ではなく、最後の有酸素行の後ろ（時間・kcalの後）に付ける */
        const fire = (i === dayCardios.length - 1 && hiitDoneOn(dateStr)) ? ' 🔥' : '';
        const dateCell = (i === 0) ? `<span class="text-sm font-bold text-orange-400">${formatDate(dateStr)}</span>` : '<span></span>';
        return `${dateCell}<div class="text-xs text-white">${cardioLabelOf(c.kind)} ${c.minutes}分 / 約${Math.round(c.minutes * kpm)}kcal${fire}</div>`;
      }).join('');
      div.innerHTML = `<div class="ch-grid">${lines}</div>`;
    } else {
      div.innerHTML = `
      <div class="flex items-center gap-2.5">
        <span class="text-sm font-bold text-orange-400">${formatDate(dateStr)}</span>
        <span class="text-xs text-white">🔥 HIIT</span>
      </div>
    `;
    }
    list.appendChild(div);
  });
  renderPager(moreContainer, visibleCardioDaysCount, sortedDates.length, CARDIO_PAGE_STEP, loadLessCardioDays, loadMoreCardioDays);
}

/* ===================== バックアップ ===================== */
/* ファイルの保存。共有シート（保存先を選べる）が使えるときはそれを優先し、
   使えないときは通常のダウンロード。成功なら true、取りやめ・失敗なら false を返す。
   ※ iPhone などで「保存されず画面に表示されるだけ」になるのを避けるため。
   ※ 共有シートを使いたくない場合は、下の BACKUP_USE_SHARE を false にする */
const BACKUP_USE_SHARE = true;
async function saveBackupFile(fileName, json) {
  try {
    if (BACKUP_USE_SHARE && typeof File === 'function' && navigator.canShare && navigator.share) {
      const file = new File([json], fileName, { type: 'application/json' });
      if (navigator.canShare({ files: [file] })) {
        try {
          await navigator.share({ files: [file], title: fileName });
          return true;
        } catch (e) {
          if (e && e.name === 'AbortError') return false; /* 本人が閉じた＝保存していない */
          /* それ以外の失敗は、下の通常ダウンロードへ進む */
        }
      }
    }
    const url = URL.createObjectURL(new Blob([json], { type: 'application/json' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
    return true;
  } catch (e) {
    console.log(e);
    return false;
  }
}
function buildBackupData() {
  /* バックアップとスナップショットで共用する、データ一式の組み立て（項目の追加・変更はここだけ直す） */
  return {
    version: BACKUP_VERSION,
    workouts: workouts,
    cardios: cardios,
    hiitDays: hiitDays,
    meals: mealStore,
    supps: suppStore,
    stocks: stockStore,
    dayPplMap: dayPplMap,
    restDays: restDays, /* 休息日マーク（任意項目の追加なので版は上げない。無い旧バックアップでは今のマークを残す） */
    cheatDays: cheatDays, /* チートデイ（任意項目の追加なので版は上げない。無い旧バックアップでは今の印を残す。v380） */
    myFoods: myFoodStore, /* My辞書（v447。無い旧バックアップでは今の辞書を残す） */
    split: splitId, /* 現在の分割（任意項目の追加なので版は上げない） */
    splitAnchor: splitAnchor, /* 現在の分割が有効になった日（null＝区切りなし） */
    splitAnchors: Object.assign({}, splitAnchors), /* 分割ごとの anchor（任意項目の追加なので版は上げない） */
    splitOtherExcl: Object.assign({}, splitOtherExcl), /* 分割ごとに Other を結論から外す設定（v591。任意項目の追加なので版は上げない） */
    splitOtherHide: Object.assign({}, splitOtherHide), /* 分割ごとに Other の日を出さない設定（v592。任意項目の追加なので版は上げない） */
    menu: menuData,
    menuTpl: window.tplExport ? window.tplExport() : null,
    goals: PARTS.goals ? PARTS.goals.get() : {}, /* 目標データは extras.js の中にあるので、登録窓口（PARTS）経由で受け取る */
    muscle: PARTS.muscle ? PARTS.muscle.get() : {}, /* 部位対応も extras.js の中にあるので、同じく PARTS 経由（任意項目の追加なので版は上げない） */
    bwExercises: PARTS.bw ? PARTS.bw.get() : [], /* 自重種目の登録リスト（v535。任意項目の追加なので版は上げない。無い旧バックアップでは今の登録を残す） */
    dbExercises: PARTS.db ? PARTS.db.get() : [], /* ダンベル種目の登録リスト（v559。任意項目の追加なので版は上げない。無い旧バックアップでは今の登録を残す） */
    body: PARTS.body ? PARTS.body.get() : null,
    weight: PARTS.weight ? PARTS.weight.get() : null,
    sleep: PARTS.sleep ? PARTS.sleep.get() : null,
    fatigue: PARTS.fatigue ? PARTS.fatigue.get() : null,
    household: PARTS.household ? PARTS.household.get() : null /* 家計簿側（v569。分けた形で含める。無い旧バックアップでは今の家計簿を残す） */
  };
}
async function exportData() {
  const exportObj = buildBackupData();
  const fileName = `ppl_workout_backup_${todayStr()}.json`;
  /* 注意：共有シートは「ボタンを押した直後」にしか開けないため、saveBackupFile の前に await を置かない */
  const saved = await saveBackupFile(fileName, JSON.stringify(exportObj));
  if (!saved) return; /* 取りやめ・失敗のときは「最終バックアップ日」を更新しない */
  try { storeSet('iron_last_backup', new Date().toISOString()); } catch (e) {}
  paintLastBackup();
  if (window.paintDataUsage) window.paintDataUsage(); /* 最終バックアップ日の保存でも使用量が変わる */
}

/* 最終バックアップ日の表示（14日以上あいていたら警告色で知らせる） */
function paintLastBackup() {
  const el = document.getElementById('lastBackupInfo');
  if (!el) return;
  let iso = null;
  try { iso = storeGet('iron_last_backup'); } catch (e) {}
  if (!iso) {
    el.textContent = '最終バックアップ：まだありません。記録を守るため、JSON出力をおすすめします。';
    el.style.color = '#f87171';
    return;
  }
  const d = new Date(iso);
  if (isNaN(d.getTime())) {
    el.textContent = '最終バックアップ：記録が読み取れませんでした。';
    el.style.color = '#f87171';
    return;
  }
  const dayStart = t => { const x = new Date(t); x.setHours(0, 0, 0, 0); return x.getTime(); };
  const days = Math.round((dayStart(Date.now()) - dayStart(d.getTime())) / 86400000);
  const label = d.getFullYear() + '/' + (d.getMonth() + 1) + '/' + d.getDate();
  if (days >= 14) {
    el.textContent = '⚠ 最終バックアップ：' + label + '（' + days + '日前）。14日以上たっています。そろそろJSON出力をおすすめします。';
    el.style.color = '#f87171';
  } else {
    el.textContent = '最終バックアップ：' + label + '（' + (days <= 0 ? '今日' : days + '日前') + '）';
    el.style.color = '';
  }
}

async function importFromJsonText() {
  const importEl = byId('importText');
  if (!importEl) return;
  if (schemaFuture) { alert('新しい版の記録のため、復元できません。記録は変更していません。', 4000, 'err'); return; } /* 未来版の記録を旧バックアップで潰さない */
  const text = importEl.value.trim();
  if (!text) {
    alert('JSONテキストが入力されていません。');
    return;
  }
  /* 1) 先に全部検証する（ここまでは何も変更しない） */
  let imported;
  try {
    imported = JSON.parse(text);
  } catch (err) {
    alert('JSONの形式が正しくありません。入力内容を確認してください。');
    return;
  }
  let rawWorkouts, rawCardios = [], rawPpl = {}, rawMenu = null, rawTpl = null, rawGoals, rawMuscle, rawBw, rawDb, rawBody, rawWeight, rawSleep, rawFatigue, rawHiit, rawMeals, rawSupps, rawStocks, rawSplit, rawSplitAnchor, rawSplitAnchors, rawSplitOtherExcl, rawSplitOtherHide, rawRest, rawCheat, rawMyFoods, rawHousehold;
  const oStat = { skipped: 0, dup: 0 }; /* トレーニング・有酸素以外（目標・部位対応・体重など）の除外件数の集計先。確認ダイアログに合計して出す */ /* rawGoals が undefined の間は「バックアップに目標なし＝今の目標を残す」 */
  let oldVersionLabel = null; /* 古い版のバックアップのときだけ入る（警告に使う） */
  if (Array.isArray(imported)) {
    rawWorkouts = imported;
    oldVersionLabel = '版番号なし'; /* 記録だけの配列は古い形式 */
  } else if (imported && typeof imported === 'object' && Array.isArray(imported.workouts)) {
    /* 版番号の確認：現行(1)は通常どおり、版番号なし・現行より古い版は警告つきで復元、未来の版・不正な値は弾く */
    if ('version' in imported) {
      const v = imported.version;
      if (typeof v !== 'number' || !Number.isInteger(v) || v < 0) {
        alert('バックアップの版番号が不正です。記録は変更していません。', 4000, 'err');
        return;
      }
      if (v > BACKUP_VERSION) {
        alert('このバックアップは新しい版（版' + v + '）のため復元できません。記録は変更していません。', 4000, 'err');
        return;
      }
      if (v < BACKUP_VERSION) oldVersionLabel = '版' + v;
    } else {
      oldVersionLabel = '版番号なし';
    }
    rawWorkouts = imported.workouts;
    rawCardios = Array.isArray(imported.cardios) ? imported.cardios : [];
    rawPpl = imported.dayPplMap || {};
    rawMenu = (imported.menu && typeof imported.menu === 'object') ? imported.menu : null;
    rawGoals = (imported.goals && typeof imported.goals === 'object' && !Array.isArray(imported.goals)) ? sanitizeGoals(imported.goals, oStat) : undefined;
    rawMuscle = (imported.muscle && typeof imported.muscle === 'object' && !Array.isArray(imported.muscle)) ? sanitizeMuscle(imported.muscle, oStat) : undefined; /* 部位対応も目標と同じ扱い：無いバックアップでは今の対応を残す */
    rawBw = Array.isArray(imported.bwExercises) ? sanitizeBwExercises(imported.bwExercises, oStat) : undefined; /* 自重種目の登録も同じ扱い：無い旧バックアップでは今の登録を残す（v535） */
    rawDb = Array.isArray(imported.dbExercises) ? sanitizeBwExercises(imported.dbExercises, oStat) : undefined; /* ダンベル種目の登録も同じ扱い：無い旧バックアップでは今の登録を残す（v559） */
    rawBody = (imported.body && typeof imported.body === 'object' && !Array.isArray(imported.body)) ? sanitizeBody(imported.body) : undefined;
    rawWeight = Array.isArray(imported.weight) ? sanitizeWeightLog(imported.weight, oStat) : undefined;
    rawSleep = Array.isArray(imported.sleep) ? sanitizeSleepLog(imported.sleep, oStat) : undefined;
    rawFatigue = Array.isArray(imported.fatigue) ? sanitizeFatigueLog(imported.fatigue, oStat) : undefined;
    rawHiit = Array.isArray(imported.hiitDays) ? sanitizeHiitDays(imported.hiitDays, oStat) : undefined;
    rawMeals = (imported.meals && typeof imported.meals === 'object' && !Array.isArray(imported.meals)) ? sanitizeMeals(imported.meals, oStat) : undefined;
    rawSupps = (imported.supps && typeof imported.supps === 'object' && !Array.isArray(imported.supps)) ? sanitizeSupps(imported.supps, oStat) : undefined;
    rawStocks = Array.isArray(imported.stocks) ? sanitizeStocks(imported.stocks, oStat) : undefined;
    rawTpl = (imported.menuTpl && typeof imported.menuTpl === 'object' && !Array.isArray(imported.menuTpl)) ? imported.menuTpl : null;
    rawSplit = (typeof imported.split === 'string') ? sanitizeSplitId(imported.split) : undefined; /* 分割入りのバックアップだけ、分割も入れ替える（無いバックアップでは今の分割を残す） */
    rawSplitAnchor = (imported.splitAnchor === null || isRealDate(imported.splitAnchor)) ? sanitizeSplitAnchor(imported.splitAnchor) : undefined;
    rawSplitAnchors = (imported.splitAnchors && typeof imported.splitAnchors === 'object' && !Array.isArray(imported.splitAnchors)) ? sanitizeSplitAnchors(imported.splitAnchors) : undefined;
    rawSplitOtherExcl = (imported.splitOtherExcl && typeof imported.splitOtherExcl === 'object' && !Array.isArray(imported.splitOtherExcl)) ? sanitizeSplitOtherExcl(imported.splitOtherExcl) : undefined; /* v591：入っているバックアップだけ入れ替え、無い旧バックアップでは今の設定を残す */
    rawSplitOtherHide = (imported.splitOtherHide && typeof imported.splitOtherHide === 'object' && !Array.isArray(imported.splitOtherHide)) ? sanitizeSplitOtherHide(imported.splitOtherHide) : undefined; /* v592：同上 */
    rawRest = (imported.restDays && typeof imported.restDays === 'object' && !Array.isArray(imported.restDays)) ? sanitizeRestDays(imported.restDays, oStat) : undefined; /* 休息日入りのバックアップだけ入れ替える（無い旧バックアップでは今のマークを残す） */
    rawCheat = (imported.cheatDays && typeof imported.cheatDays === 'object' && !Array.isArray(imported.cheatDays)) ? sanitizeCheatDays(imported.cheatDays, oStat) : undefined; /* チートデイ入りのバックアップだけ入れ替える（無い旧バックアップでは今の印を残す。v380） */
    rawMyFoods = Array.isArray(imported.myFoods) ? sanitizeMyFoods(imported.myFoods, oStat) : undefined;
    rawHousehold = (imported.household && typeof imported.household === 'object' && !Array.isArray(imported.household) && PARTS.household) ? PARTS.household.sanitize(imported.household, oStat) : undefined; /* 家計簿入りだけ入れ替える（v569） */ /* 辞書入りのバックアップだけ入れ替える（無い旧バックアップでは今の辞書を uses 含め残す。v447） */ /* 分割ごとの anchor があればそれを正とし、無ければ旧 splitAnchor を復元先の分割分として取り込む */
    /* v595：時間が入っていない旧バックアップでは、今の時間を残す（household ごと入れ替えても消さない） */
    if (rawHousehold !== undefined && !('time' in imported.household)) {
      rawHousehold.time = PARTS.household.get().time;
      rawHousehold.timeAbsent = true;
    }
  } else {
    alert('バックアップの形式が違います。記録は変更していません。');
    return;
  }
  const wStat = { skipped: 0 }, cStat = { skipped: 0 };
  const newWorkouts = sanitizeWorkouts(rawWorkouts, wStat);
  const newCardios = sanitizeCardios(rawCardios, cStat);
  const skipped = wStat.skipped + cStat.skipped + oStat.skipped;
  const dupTotal = (wStat.dup || 0) + (cStat.dup || 0);
  if (rawWorkouts.length > 0 && newWorkouts.length === 0) {
    alert('読み込める記録がありませんでした。記録は変更していません。');
    return;
  }
  /* 2) 件数を見せて確認（除外があればその件数も） */
  /* 期間（v557）：検証後に残った日付のある記録の最古〜最新を全記録通算で1行。在庫の開始日・設定・除外分は入れない */
  const periodDates = [];
  newWorkouts.forEach(w => periodDates.push(w.dateStr));
  newCardios.forEach(c => periodDates.push(c.dateStr));
  if (rawHiit !== undefined) rawHiit.forEach(x => periodDates.push(x.d));
  if (rawMeals !== undefined) Object.keys(rawMeals.days).forEach(d => periodDates.push(d));
  if (rawSupps !== undefined) Object.keys(rawSupps.days).forEach(d => periodDates.push(d));
  [rawWeight, rawSleep, rawFatigue].forEach(list => { if (list !== undefined) list.forEach(x => periodDates.push(x.d)); });
  if (rawRest !== undefined) Object.keys(rawRest).forEach(d => periodDates.push(d));
  if (rawCheat !== undefined) Object.keys(rawCheat).forEach(d => periodDates.push(d));
  const validDates = periodDates.filter(d => isRealDate(d)).sort();
  const fmtYmd = d => { const a = d.split('-'); return a[0] + '/' + parseInt(a[1]) + '/' + parseInt(a[2]); };
  const periodLine = validDates.length ? `<br>期間：${fmtYmd(validDates[0])}〜${fmtYmd(validDates[validDates.length - 1])}` : '<br>期間：日付のある記録はありません';
  const msg = `トレーニング ${newWorkouts.length}件・有酸素 ${newCardios.length}件` + (rawGoals !== undefined ? `・目標 ${Object.keys(rawGoals).length}件` : '') + (rawMuscle !== undefined ? `・部位対応 ${Object.keys(rawMuscle).length}件` : '') + (rawBw !== undefined ? `・自重種目 ${rawBw.length}件` : '') + (rawDb !== undefined ? `・ダンベル種目 ${rawDb.length}件` : '') + (rawWeight !== undefined ? `・体重 ${rawWeight.length}件` : '') + (rawSleep !== undefined ? `・睡眠 ${rawSleep.length}件` : '') + (rawFatigue !== undefined ? `・疲労感 ${rawFatigue.length}件` : '') + (rawHiit !== undefined ? `・HIIT ${rawHiit.length}件` : '') + (rawMeals !== undefined ? `・食事 ${Object.keys(rawMeals.days).length}日分` : '') + (rawSupps !== undefined ? `・サプリ ${Object.keys(rawSupps.days).length}日分` : '') + (rawStocks !== undefined ? `・サプリ在庫 ${rawStocks.length}件` : '') + (rawRest !== undefined ? `・休息日 ${Object.keys(rawRest).length}日分` : '') + (rawCheat !== undefined ? `・チートデイ ${Object.keys(rawCheat).length}日分` : '') + (rawMyFoods !== undefined ? `・My辞書 ${rawMyFoods.length}件` : '') + (rawHousehold !== undefined ? `・家計簿 ${rawHousehold.entries.length}件` : '') + (rawHousehold !== undefined && !rawHousehold.timeAbsent ? `・時間 ${rawHousehold.time.entries.length}件` : '') + (rawBody !== undefined ? '・身体設定' : '') + (rawSplit !== undefined || rawSplitAnchor !== undefined || rawSplitAnchors !== undefined || rawSplitOtherExcl !== undefined || rawSplitOtherHide !== undefined ? '・分割設定' : '') + `で上書きします。` + periodLine +
    (skipped > 0 ? `<br>不正なデータ ${skipped}件は除外されます。` : '') +
    (dupTotal > 0 ? `<br>同じIDの重複 ${dupTotal}件は、後のデータが優先されます。` : '') +
    (oldVersionLabel ? `<br>⚠ 古い版（${oldVersionLabel}）のバックアップです。内容を確認してください。` : '') + 'よろしいですか？';
  if (!(await askConfirm(msg, '復元'))) return;
  /* 3) 上書き前の状態を simple_pre_restore に控えてから、記録・有酸素・部位・メニューを1つの取引で入れ替える。
        失敗したらメモリ・保存領域とも全部元に戻す */
  const prevBackup = { workouts, cardios, hiitDays: hiitDays, meals: mealStore, supps: suppStore, stocks: stockStore, dayPplMap, restDays: restDays, cheatDays: cheatDays, myFoods: myFoodStore, split: splitId, splitAnchor: splitAnchor, splitAnchors: Object.assign({}, splitAnchors), splitOtherExcl: Object.assign({}, splitOtherExcl), splitOtherHide: Object.assign({}, splitOtherHide), menu: menuData, goals: PARTS.goals ? PARTS.goals.get() : {}, muscle: PARTS.muscle ? PARTS.muscle.get() : {}, bwExercises: PARTS.bw ? PARTS.bw.get() : [], dbExercises: PARTS.db ? PARTS.db.get() : [], body: PARTS.body ? PARTS.body.get() : null, weight: PARTS.weight ? PARTS.weight.get() : null, sleep: PARTS.sleep ? PARTS.sleep.get() : null, fatigue: PARTS.fatigue ? PARTS.fatigue.get() : null, household: PARTS.household ? PARTS.household.get() : null };
  const restoreParts = ['workouts', 'cardios', 'dayPpl', 'menu'];
  if (rawGoals !== undefined && PARTS.goals) restoreParts.push('goals'); /* 目標入りのバックアップだけ、目標も入れ替える */
  if (rawMuscle !== undefined && PARTS.muscle) restoreParts.push('muscle'); /* 部位対応入りのバックアップだけ、部位対応も入れ替える */
  if (rawBw !== undefined && PARTS.bw) restoreParts.push('bw'); /* 自重種目入りのバックアップだけ、登録も入れ替える（v535） */
  if (rawDb !== undefined && PARTS.db) restoreParts.push('db'); /* ダンベル種目入りのバックアップだけ、登録も入れ替える（v559） */
  if (rawBody !== undefined && PARTS.body) restoreParts.push('body');
  if (rawWeight !== undefined && PARTS.weight) restoreParts.push('weight');
  if (rawSleep !== undefined && PARTS.sleep) restoreParts.push('sleep');
  if (rawFatigue !== undefined && PARTS.fatigue) restoreParts.push('fatigue');
  if (rawSplit !== undefined || rawSplitAnchor !== undefined || rawSplitAnchors !== undefined || rawSplitOtherExcl !== undefined || rawSplitOtherHide !== undefined) restoreParts.push('split'); /* 分割入りのバックアップだけ、分割も入れ替える */
  if (rawHiit !== undefined) restoreParts.push('hiit');
  if (rawMeals !== undefined) restoreParts.push('meals');
  if (rawSupps !== undefined) restoreParts.push('supps');
  if (rawStocks !== undefined) restoreParts.push('stocks');
  if (rawRest !== undefined) restoreParts.push('rest');
  if (rawCheat !== undefined) restoreParts.push('cheat');
  if (rawMyFoods !== undefined) restoreParts.push('myFoods');
  if (rawHousehold !== undefined && PARTS.household) restoreParts.push('household');
  const ok = transact(restoreParts, () => {
    if (!writeJson('simple_pre_restore', prevBackup)) return false;
    workouts = newWorkouts;
    cardios = newCardios;
    if (rawGoals !== undefined && PARTS.goals) PARTS.goals.set(rawGoals); /* 目標データは extras.js の中にあるので、登録窓口（PARTS）経由で差し替える */
    if (rawMuscle !== undefined && PARTS.muscle) PARTS.muscle.set(rawMuscle);
    if (rawBw !== undefined && PARTS.bw) PARTS.bw.set(rawBw);
    if (rawDb !== undefined && PARTS.db) PARTS.db.set(rawDb);
    if (rawBody !== undefined && PARTS.body) PARTS.body.set(rawBody);
    if (rawWeight !== undefined && PARTS.weight) PARTS.weight.set(rawWeight);
    if (rawSleep !== undefined && PARTS.sleep) PARTS.sleep.set(rawSleep);
    if (rawFatigue !== undefined && PARTS.fatigue) PARTS.fatigue.set(rawFatigue);
    if (rawHiit !== undefined) hiitDays = rawHiit;
    if (rawMeals !== undefined) mealStore = rawMeals;
    if (rawSupps !== undefined) suppStore = rawSupps;
    if (rawStocks !== undefined) stockStore = rawStocks;
    if (rawRest !== undefined) restDays = rawRest;
    if (rawCheat !== undefined) cheatDays = rawCheat;
    if (rawMyFoods !== undefined) myFoodStore = rawMyFoods;
    if (rawHousehold !== undefined && PARTS.household) PARTS.household.set(rawHousehold);
    if (rawSplit !== undefined) splitId = rawSplit;
    if (rawSplitAnchors !== undefined) splitAnchors = rawSplitAnchors; /* 分割ごとの anchor があればマップごと入れ替える */
    else if (rawSplitAnchor !== undefined) splitAnchors[splitId] = rawSplitAnchor; /* 旧形式は復元先の分割の anchor として取り込む */
    splitAnchor = splitAnchors[splitId];
    if (rawSplitOtherExcl !== undefined) splitOtherExcl = rawSplitOtherExcl; /* v591 */
    if (rawSplitOtherHide !== undefined) splitOtherHide = rawSplitOtherHide; /* v592 */
    dayPplMap = sanitizeDayPpl(rawPpl);
    /* テンプレート：新形式はそのまま、旧形式は各部位の1枠目へ取り込む（メモリ上に作るだけ。保存は transact） */
    tplImport(rawTpl, rawMenu);
  }, { force: true, failMsg: '復元に失敗しました。元のデータに戻しました。' });
  if (!ok) {
    requestRender('all');
    return;
  }
  writeJson(SCHEMA_KEY, SCHEMA_VERSION); /* 復元成功時だけ番号を現行に合わせる（失敗・巻き戻し時は変えない） */
  try {
    resetForm();
    requestRender('all');
  } catch (e) { console.log(e); }
  alert('データを正常に復元しました！' + (skipped > 0 ? '（除外 ' + skipped + '件）' : ''), skipped > 0 ? 5000 : undefined);
  importEl.value = '';
}
/* ファイルから復元：選んだファイルの中身を貼り付け欄に入れて、そのまま既存の復元処理（検証・確認・控え）を使う */
function importFromFile(input) {
  const file = input && input.files && input.files[0];
  if (input) input.value = ''; /* 同じファイルを続けて選んでも反応するように戻す */
  if (!file) return;
  const reader = new FileReader();
  reader.onload = () => {
    const el = byId('importText');
    if (!el) return;
    el.value = String(reader.result || '');
    importFromJsonText();
  };
  reader.onerror = () => alert('ファイルを読み込めませんでした。', 4000, 'err');
  reader.readAsText(file);
}
paintLastBackup();
/* 起動時の描画・タブ切り替えは extras.js（showTab → requestRender）が1回だけ行う */
