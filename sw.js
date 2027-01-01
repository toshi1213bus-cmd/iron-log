/* ============================================================
   PPL（iron-log）用サービスワーカー sw.js
   役割：アプリのファイル一式をスマホ内に保存し、
         オフラインでも開けるようにする。
   方針：「ネットがある時は最新を取りに行き、保存も更新する。
          ネットが無い時・遅い時（4秒）は、保存済みを使う」
         → ファイルを新しくしても、古い版に固定されない。
   ※ このファイルはリポジトリの一番上（index.html と同じ場所）に置くこと。

   【v3 の変更点】
   ① 保存の名前から「?v=45」のような版番号を外し、1ファイル＝1つだけ保存する。
      （以前は版ごとに別々に残り、オフライン時に古い版が選ばれる恐れがあった）
   ② ネットが4秒たっても返事をしない時は、保存済みを先に使う。
      （電波が弱い場所で起動が固まらない。取得は裏で続き、次回に反映される）
   ③ 最初の保存で、ファイルが1つ欠けていても全体が失敗しない。
   ============================================================ */

/* ★ アプリの版を表す唯一の場所。ファイルを更新したらここの数字だけを上げる（古い保存が全部消えて入れ替わる）。
   index.html 側の「?v=」は廃止した（この sw.js が「?」以降を外して保存するため、効果がなかった） */
const CACHE_NAME = 'ppl-cache-v599';
const FONT_CACHE_NAME = 'ppl-fonts-v1'; /* フォント専用の保存庫。版を上げても消さない（下の FONT_FILES 用） */
const BG_CACHE_NAME = 'ppl-bg-v1'; /* 背景画像専用の保存庫。版を上げても消さない（v468でbg.css埋め込みから分離）。
   背景画像を差し替える時はここの版を上げる（v1→v2）。新しい保存庫は空なので全件取得し直し、
   有効化時に古い ppl-bg- の保存庫が消える。ファイル名は theme.css の url と完全一致させること */
const BG_FILES = [
  './bg-roar.webp',
  './bg-bowl.webp',
  './bg-splatter.webp',
];
const FONT_FILES = [
  './noto-sans-jp-400.woff2',
  './noto-sans-jp-500.woff2',
  './noto-sans-jp-700.woff2',
];
const NET_TIMEOUT_MS = 4000;         /* ネットを待つ最大時間（ミリ秒） */

/* 最初に保存しておくアプリ本体のファイル */
const CORE_FILES = [
  './',
  './index.html',
  './app-core.js',
  './foods-data.js',
  './tailwind.css',
  './fonts.css',
  './barlow-condensed-300-latin.woff2',
  './barlow-condensed-300-latin-ext.woff2',
  './barlow-condensed-500-latin.woff2',
  './barlow-condensed-500-latin-ext.woff2',
  './barlow-condensed-600-latin.woff2',
  './barlow-condensed-600-latin-ext.woff2',
  './extras-common.js',
  './extras-analysis.js',
  './extras-top.js',
  './extras-meal.js',
  './extras-training.js',
  './extras-home.js',
  './extras-body.js',
  './extras-tail.js',
  './extras-household.js',
  './theme.css',
  './logo.webp',
  './gorilla-front.webp',
  './gorilla-back.webp',
  './manifest.webmanifest',
  './icon-192.png',
  './icon-512.png'
];

/* 保存の名前（キー）を決める。
   同じサイトのファイルだけ「?」以降を外す（extras.js?v=45 → extras.js）。
   他サイト（Tailwind・フォント）は、?以降が中身を決めるので外さない */
function keyOf(request) {
  const u = new URL(request.url);
  if (u.origin === self.location.origin) u.search = '';
  return u.href;
}

/* インストール時：本体ファイルを1つずつ保存する。
   ただし必須ファイルが1つでも欠けたら、この版は使わず前の版のままにする
   （不完全な保存で前の版を消してしまうと、オフラインで開けなくなるため） */
self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then((cache) => Promise.all(CORE_FILES.map((file) => {
        const req = new Request(file, { cache: 'reload' });
        return fetch(req)
          .then((res) => (res && res.status === 200) ? cache.put(keyOf(req), res).then(() => true) : false)
          .catch(() => false);
      })))
      .then((results) => {
        if (results.some((ok) => !ok)) {
          return caches.delete(CACHE_NAME).then(() => { throw new Error('core files incomplete'); });
        }
        return Promise.all([fontPrecache(), bgPrecache()]).then(() => self.skipWaiting());
      })
  );
});


/* フォント専用の保存：無いものだけ取りに行く。失敗しても本体の導入は止めない
   （フォントはオンライン時に通信ついでにも保存される） */
function fontPrecache() {
  return caches.open(FONT_CACHE_NAME).then((cache) => Promise.all(FONT_FILES.map((file) => {
    const req = new Request(file);
    return cache.match(keyOf(req)).then((hit) => {
      if (hit) return true;
      return fetch(new Request(file, { cache: 'reload' }))
        .then((res) => (res && res.status === 200) ? cache.put(keyOf(req), res).then(() => true) : false)
        .catch(() => false);
    });
  }))).catch(() => {});
}

/* 背景画像専用の保存：無いものだけ取りに行く。失敗しても本体の導入は止めない
   （背景はオンライン時に通信ついでにも保存される） */
function bgPrecache() {
  return caches.open(BG_CACHE_NAME).then((cache) => Promise.all(BG_FILES.map((file) => {
    const req = new Request(file);
    return cache.match(keyOf(req)).then((hit) => {
      if (hit) return true;
      return fetch(new Request(file, { cache: 'reload' }))
        .then((res) => (res && res.status === 200) ? cache.put(keyOf(req), res).then(() => true) : false)
        .catch(() => false);
    });
  }))).catch(() => {});
}

/* 有効化時：古い名前の保存庫を片付ける */
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(
        keys.filter((key) => (key.startsWith('ppl-cache-') && key !== CACHE_NAME) || (key.startsWith('ppl-fonts-') && key !== FONT_CACHE_NAME) || (key.startsWith('ppl-bg-') && key !== BG_CACHE_NAME)) /* 自分のキャッシュだけ消す（同オリジンの別アプリを巻き込まない） */
            .map((key) => caches.delete(key))
      ))
      .then(() => self.clients.claim())
  );
});

/* 通信時：まずネットから最新を取り、成功したら保存も更新。
   失敗（オフライン等）や4秒たっても返事がない時は、保存済みを返す。 */
self.addEventListener('fetch', (event) => {
  const request = event.request;

  /* GET 以外（送信など）や、http(s) 以外はそのままネットへ */
  if (request.method !== 'GET') return;
  if (request.url.indexOf('http') !== 0) return;

  const key = keyOf(request);

  event.respondWith((async () => {
    /* 背景画像3枚は版ごとに固定なので、保存済みがあれば即それを返す
       （ネット確認を待つと、背景が一瞬無地になってちらつくため） */
    if (BG_FILES.some((file) => key.endsWith(file.slice(1)))) {
      const cachedBg = await caches.match(key);
      if (cachedBg) return cachedBg;
      const bgRes = await fetch(request);
      if (bgRes && bgRes.status === 200) {
        const bcopy = bgRes.clone();
        caches.open(BG_CACHE_NAME).then((cache) => cache.put(key, bcopy)).catch(() => {});
      }
      return bgRes;
    }

    /* フォント（woff2）は版ごとに固定なので、保存済みがあれば即それを返す
       （ネット確認を待つと、開き直した時に大きい字が一瞬代わりの書体で出てちらつくため） */
    if (key.slice(-6) === '.woff2') {
      const cachedFont = await caches.match(key);
      if (cachedFont) return cachedFont;
      const fontRes = await fetch(request);
      if (fontRes && fontRes.status === 200) {
        const fcopy = fontRes.clone();
        caches.open(FONT_CACHE_NAME).then((cache) => cache.put(key, fcopy)).catch(() => {});
      }
      return fontRes;
    }

    /* ネットから取得。成功したら保存も更新（待たされても裏で続く） */
    /* 同じサイトのファイルは、ブラウザの一時保存（HTTPキャッシュ）を使わず必ず最新を確認する。
       他サイト（Tailwind・フォント）は従来どおり */
    const sameOrigin = new URL(request.url).origin === self.location.origin;
    const net = (sameOrigin ? fetch(request, { cache: 'no-cache' }) : fetch(request)).then((response) => {
      if (response && (response.status === 200 || response.type === 'opaque')) {
        const copy = response.clone();
        caches.open(CACHE_NAME).then((cache) => cache.put(key, copy)).catch(() => {});
      }
      return response;
    });
    net.catch(() => {}); /* 4秒で見切った後に失敗しても、エラーを出さない */

    let timer;
    const timeout = new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error('timeout')), NET_TIMEOUT_MS);
    });

    try {
      const response = await Promise.race([net, timeout]);
      clearTimeout(timer);
      return response;
    } catch (e) {
      clearTimeout(timer);
      /* オフライン・遅い時：保存済みを探す */
      const cached = await caches.match(key);
      if (cached) return cached;
      /* ページ遷移で何も無ければ、保存済みのトップ画面を返す */
      if (request.mode === 'navigate') {
        const top = await caches.match(keyOf(new Request('./index.html')));
        if (top) return top;
      }
      /* 保存も無い（初回など）：ネットの結果を最後まで待つ */
      return net;
    }
  })());
});
