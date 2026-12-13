/* U-WAN 計測ローダー（漫画小冊子LP・サンクス・めくりページ共通）2026-12-13
 * 設計書：50. Service_Studio/24. AI小冊子_しまうま出版/03_Web配布_漫画版ファネル/04_アクセス解析/計測設計書_漫画版LP_v1.md
 * 配信先：https://u-wan.jp/new-staff-ai/uwan-analytics.js（LPのビルドが static/ からそのまま書き出す）
 *
 * - 計測IDはこのファイル冒頭の2つだけ。他の場所に書かない。
 * - 送信は本番ホスト（u-wan.jp）のときだけ。それ以外（localhost・プレビュー）はタグを読まず、コンソールに出すだけ（dry-run）。
 * - 送るのは許可リストで決めた固定値だけ。?r= の生の値・URLの任意のクエリ・入力値・メールアドレスは送らない。
 * - 使い方：<script defer src=".../uwan-analytics.js" data-page="lp|thanks|manga"></script>
 *   ページ側は window.uwanTrack(name, params) を呼ぶ。読み込み前の呼び出しは window.uwanQ に積めば、読み込み時に流す。
 */
(function () {
  'use strict';

  var GA4_ID = 'G-WSHD53HVHG';
  var CLARITY_ID = 'zs9ip6d4l4';

  var PROD_HOSTS = ['u-wan.jp'];
  var ROUTES = ['meta', 'meishi', 'note'];
  var PAGE_TYPES = ['lp', 'thanks', 'manga'];
  var ROUTE_KEY = 'uwan_entry_route';
  var SIGNUP_SENT_KEY = 'uwan_signup_complete_sent';
  var CLARITY_EVENTS = { cta_click: 1, signup_complete: 1, manga_end_reached: 1 };
  var UTM_KEYS = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term'];

  if (window.uwanTrack && window.uwanTrack.__uwan) return; // 二重読み込み防止

  var script = document.currentScript;
  var pageAttr = script && script.getAttribute('data-page');
  var pageType = PAGE_TYPES.indexOf(pageAttr) >= 0 ? pageAttr : 'unknown';
  var live = location.protocol === 'https:' && PROD_HOSTS.indexOf(location.hostname) >= 0;
  var params = new URLSearchParams(location.search);
  var debug = params.get('ga_debug') === '1'; // 固定値のみ

  function store(kind) {
    try { return window[kind]; } catch (e) { return null; }
  }
  var ss = store('sessionStorage');

  // 入口の印：LPでは ?r= を許可リストで判定して保存。サンクス・めくりは保存値（無ければ none）
  var urlRoute = params.get('r');
  urlRoute = ROUTES.indexOf(urlRoute) >= 0 ? urlRoute : null;
  var entryRoute = 'none';
  if (pageType === 'lp') {
    entryRoute = urlRoute || 'none';
    try { ss && ss.setItem(ROUTE_KEY, entryRoute); } catch (e) {}
  } else {
    var saved = null;
    try { saved = ss && ss.getItem(ROUTE_KEY); } catch (e) {}
    entryRoute = ROUTES.indexOf(saved) >= 0 ? saved : 'none';
  }

  var common = { page_type: pageType, entry_route: entryRoute };

  // GA4へ渡すページURL：クエリは許可した値だけ残す（r は3値のみ、utm_* は英数と ._- のみ）。ハッシュは落とす
  function cleanLocation() {
    var keep = [];
    if (urlRoute) keep.push('r=' + urlRoute);
    UTM_KEYS.forEach(function (k) {
      var v = params.get(k);
      if (v && /^[A-Za-z0-9._-]{1,100}$/.test(v)) keep.push(k + '=' + v);
    });
    return location.origin + location.pathname + (keep.length ? '?' + keep.join('&') : '');
  }

  // パラメータは文字列（100文字まで）と数値だけ通す
  function clean(obj) {
    var out = {};
    if (!obj) return out;
    Object.keys(obj).forEach(function (k) {
      var v = obj[k];
      if (typeof v === 'number' && isFinite(v)) out[k] = v;
      else if (typeof v === 'string') out[k] = v.slice(0, 100);
    });
    return out;
  }
  function merge(a, b) {
    var o = {}, k;
    for (k in a) o[k] = a[k];
    for (k in b) o[k] = b[k];
    return o;
  }

  function log() {
    var args = ['[analytics dry-run]'].concat([].slice.call(arguments));
    try { console.log.apply(console, args); } catch (e) {}
  }

  // ---- 読み込み（本番ホストのときだけ） ----
  var gtag = function () {};
  if (live) {
    window.dataLayer = window.dataLayer || [];
    gtag = function () { window.dataLayer.push(arguments); };
    window.gtag = gtag;
    var g = document.createElement('script');
    g.async = true;
    g.src = 'https://www.googletagmanager.com/gtag/js?id=' + GA4_ID;
    document.head.appendChild(g);
    gtag('js', new Date());
    gtag('set', common);
    if (pageType === 'lp' && urlRoute) gtag('set', 'user_properties', { user_entry_route: urlRoute });
    var config = merge(common, { page_location: cleanLocation() });
    if (debug) config.debug_mode = true;
    gtag('config', GA4_ID, config);

    (function (c, l, a, r, i, t, y) {
      c[a] = c[a] || function () { (c[a].q = c[a].q || []).push(arguments); };
      t = l.createElement(r); t.async = 1; t.src = 'https://www.clarity.ms/tag/' + i;
      y = l.getElementsByTagName(r)[0]; y.parentNode.insertBefore(t, y);
    })(window, document, 'clarity', 'script', CLARITY_ID);
    window.clarity('set', 'page_type', pageType);
    window.clarity('set', 'entry_route', entryRoute);
    if (debug) window.clarity('set', 'qa', '1');
  } else {
    log('page_view', merge(common, { page_location: cleanLocation() }),
      pageType === 'lp' && urlRoute ? { user_properties: { user_entry_route: urlRoute } } : '');
  }

  function track(name, p) {
    if (typeof name !== 'string' || !/^[a-z][a-z0-9_]{0,39}$/.test(name)) return;
    var data = merge(common, clean(p));
    if (debug) data.debug_mode = true;
    if (!live) {
      log(name, data, CLARITY_EVENTS[name] ? '(+clarity event)' : '');
      return;
    }
    gtag('event', name, data);
    if (CLARITY_EVENTS[name] && window.clarity) window.clarity('event', name);
  }
  track.__uwan = true;
  window.uwanTrack = track;

  // サンクス：登録完了は同じタブで1回だけ（再読み込みで二重に数えない）
  if (pageType === 'thanks') {
    var sent = null;
    try { sent = ss && ss.getItem(SIGNUP_SENT_KEY); } catch (e) {}
    if (!sent) {
      try { ss && ss.setItem(SIGNUP_SENT_KEY, '1'); } catch (e) {}
      track('signup_complete', {});
    } else if (!live) {
      log('signup_complete skipped (already sent in this tab)');
    }
  }

  // 読み込み前に積まれた呼び出しを流す
  var q = window.uwanQ;
  window.uwanQ = { push: function (a) { if (a) track(a[0], a[1]); } };
  if (q && q.length) q.forEach(function (a) { track(a[0], a[1]); });
})();
