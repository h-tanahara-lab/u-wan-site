/* 漫画ビューア（右綴じ）
 * めくりは StPageFlip（MIT）を使う。StPageFlip は左綴じ（右へ進む）前提なので、
 * 本の部分だけを左右反転（scaleX(-1)）して表示し、ページ画像はもう一度反転して正しい向きに戻す。
 * ポインタ座標も反転して渡すので、ライブラリの「次へ」がそのまま右綴じの「次へ」になる：
 * 今のページの左端が持ち上がって右へ返る・左側をタップで進む・右へスワイプで進む。
 */
(function () {
  'use strict';

  var TOTAL = 22; // 表紙(1) + 本文 p02〜p21(20) + 裏表紙(22)
  var RATIO = 1748 / 2481; // A5 仕上がり
  // index 0 = 表紙 … index 21 = 裏表紙
  var FILES = [];
  for (var n = 1; n <= TOTAL; n++) FILES.push('p' + (n < 10 ? '0' + n : n));
  var LAST = TOTAL - 1;
  var EAGER = { p01: 1, p02: 1, p03: 1 };

  var $ = function (id) { return document.getElementById(id); };
  var app = $('app'), stage = $('stage'), shift = $('bookShift'), host = $('bookHost');
  var hint = $('hint');
  var btnNext = $('btnNext'), btnPrev = $('btnPrev'), btnFirst = $('btnFirst'), btnZoom = $('btnZoom');
  var cur = $('cur');
  $('total').textContent = TOTAL;

  var pf = null;
  var mode = null; // 'landscape' | 'portrait'
  var pageW = 0, pageH = 0;
  var index = 0;
  var touched = false;
  var loadedAll = false;

  function logicalNo(i) { return i + 1; } // index → 紙面の通し番号（表紙=1）

  // ---- 計測（GA4・Clarity）2026-12-13 ----
  // 送信・dry-run は共通ローダー /new-staff-ai/uwan-analytics.js が持つ。ここは固定値を渡すだけ。
  // ローダーより先に呼んだ分は window.uwanQ に積み、ローダーが読み込み時に流す。
  function track(name, params) {
    if (window.uwanTrack) window.uwanTrack(name, params);
    else (window.uwanQ = window.uwanQ || []).push([name, params]);
  }
  var viewMode = function () { return mode === 'landscape' ? 'spread' : 'single'; };
  // 画面に見えている最大の紙面番号（update() のページ番号と同じ数え方。見開きは左ページ＝大きい方）
  function visibleMaxNo(i) {
    if (mode === 'landscape' && i !== 0 && i !== LAST) { var a = i % 2 === 1 ? i : i - 1; return logicalNo(a + 1); }
    return logicalNo(i);
  }
  var tk = { started: false, maxNo: 1, endSent: false };
  function trackStart() {
    if (tk.started) return;
    tk.started = true;
    track('manga_start', { view_mode: viewMode() });
  }
  function trackProgress(i, atEnd) {
    var no = visibleMaxNo(i);
    if (no > tk.maxNo) {
      tk.maxNo = no;
      track('manga_page', { page_number: no, page_total: TOTAL, view_mode: viewMode() });
    }
    if (atEnd && !tk.endSent) {
      tk.endSent = true;
      track('manga_end_reached', { view_mode: viewMode() });
    }
  }

  function pageEl(file, i) {
    var d = document.createElement('div');
    d.className = 'page';
    if (i === 0 || i === LAST) d.setAttribute('data-density', 'hard');
    var img = document.createElement('img');
    img.alt = i === 0 ? '表紙' : i === LAST ? '裏表紙' : logicalNo(i) + 'ページ';
    img.decoding = 'async';
    img.draggable = false;
    var src = 'pages/' + file + '.webp';
    if (EAGER[file] || loadedAll) img.src = src; else img.setAttribute('data-src', src);
    if (file === 'p01') img.setAttribute('fetchpriority', 'high');
    d.appendChild(img);
    return d;
  }

  function measure() {
    var r = stage.getBoundingClientRect();
    var land = window.innerWidth >= 900 && window.innerWidth > window.innerHeight * 1.05;
    var padX = land ? 64 : 14, padY = land ? 18 : 10;
    var availW = r.width - padX * 2, availH = r.height - padY * 2;
    var h = land ? Math.min(availH, (availW / 2) / RATIO) : Math.min(availH, availW / RATIO);
    h = Math.floor(h);
    return { land: land, w: Math.floor(h * RATIO), h: h };
  }

  function build() {
    var m = measure();
    var keep = pf ? pf.getCurrentPageIndex() : index;
    if (pf) { try { pf.destroy(); } catch (e) {} }
    host.innerHTML = '';
    var book = document.createElement('div');
    book.id = 'book';
    host.appendChild(book);

    pageW = m.w; pageH = m.h;
    mode = m.land ? 'landscape' : 'portrait';
    var bw = m.land ? m.w * 2 : m.w;
    book.style.width = bw + 'px';
    book.style.height = m.h + 'px';
    host.style.width = bw + 'px';
    host.style.height = m.h + 'px';
    app.classList.toggle('is-portrait', !m.land);

    var pages = FILES.map(pageEl);
    pages.forEach(function (p) { book.appendChild(p); });

    pf = new St.PageFlip(book, {
      width: m.w,
      height: m.h,
      size: 'fixed',
      autoSize: false,
      showCover: true,
      usePortrait: !m.land,
      drawShadow: true,
      maxShadowOpacity: 0.55,
      flippingTime: 900,
      startPage: keep,
      mobileScrollSupport: false,
      swipeDistance: 24,
      startZIndex: 2
    });
    pf.on('flip', function (e) { index = e.data; if (touched && index !== 0) trackStart(); update(); });
    pf.on('changeState', function (e) { onState(e.data); });
    pf.on('init', function () { index = pf.getCurrentPageIndex(); update(); host.classList.add('is-ready'); });
    pf.loadFromHTML(pages);
    // 本を左右反転して見せているので、ライブラリに渡す座標も反転する
    var ui = pf.getUI();
    ui.getMousePos = function (x, y) {
      var r = this.distElement.getBoundingClientRect();
      return { x: r.right - x, y: y - r.top };
    };
    index = pf.getCurrentPageIndex();
    update();
    if (loadedAll) fillSrc();
  }

  // 表紙・裏表紙だけのときは、本を画面の真ん中に寄せる
  function applyShift(i, state) {
    var x = 0;
    var closed = false;
    if (mode === 'landscape') {
      if (i === 0) { x = pageW / 2; closed = true; }          // 表紙は左半分に出るので右へ寄せる
      else if (i === LAST) { x = -pageW / 2; closed = true; } // 裏表紙は右半分に出るので左へ寄せる
      if (state && state !== 'read' && closed) x = 0; // めくり始めたら見開きの位置へ
    } else {
      closed = i === LAST || i === 0;
    }
    shift.style.transform = 'translateX(' + x + 'px)';
    app.classList.toggle('is-closed', closed && (!state || state === 'read'));
    app.classList.toggle('is-spread', mode === 'landscape' && !closed);
    app.classList.toggle('at-front', i === 0);
    app.classList.toggle('at-back', i === LAST);
  }

  function updateStacks(i) {
    var max = Math.max(4, Math.round(pageW * 0.016));
    var fracLeft = (LAST - i) / LAST; // 左側に残っている紙（これから読む分）
    var fracRight = i / LAST;         // 右側に返した紙（読んだ分）
    shift.querySelector('.stack--l').style.setProperty('--w', Math.round(2 + max * fracLeft) + 'px');
    shift.querySelector('.stack--r').style.setProperty('--w', Math.round(2 + max * fracRight) + 'px');
  }

  var lastState = 'read';
  function onState(s) {
    lastState = s;
    app.classList.toggle('is-still', s === 'read');
    if (peeking) return; // 手がかりの自動めくり中は位置を動かさない
    if (s !== 'read') hideHint();
    applyShift(pf.getCurrentPageIndex(), s);
  }

  function update() {
    var i = index;
    applyShift(i, lastState);
    updateStacks(i);
    // ページ番号
    var text;
    if (mode === 'landscape' && i !== 0 && i !== LAST) {
      // 見開き：右ページ（若い番号）–左ページ。showCover 時の見開きは index [奇数, 偶数]
      var a = i % 2 === 1 ? i : i - 1;
      text = logicalNo(a) + '–' + logicalNo(a + 1);
    } else {
      text = String(logicalNo(i));
    }
    cur.textContent = text;
    btnFirst.disabled = i === 0;
    btnNext.disabled = i === LAST;
    btnPrev.disabled = i === 0;
    // 最終ページ（QRのあるページ・index 20）が見えている間と裏表紙では、下のリンクを目立たせる（大きさ・位置は変えない）
    var atEnd = mode === 'landscape' ? i >= LAST - 2 : i >= LAST - 1;
    app.classList.toggle('at-end', atEnd);
    if (touched) trackProgress(i, atEnd); // 開いた直後（読者が触る前）の表示は数えない
    app.classList.toggle('is-still', lastState === 'read');
  }

  // ---- 操作 ----
  function next() { if (pf && index < LAST) { userStarts(); pf.flipNext('bottom'); } }
  function prev() { if (pf && index > 0) { userStarts(); pf.flipPrev('bottom'); } }
  function first() { if (pf && index !== 0) { userStarts(); pf.flip(0, 'bottom'); } }

  btnNext.addEventListener('click', next);
  btnPrev.addEventListener('click', prev);
  btnFirst.addEventListener('click', first);
  document.addEventListener('keydown', function (e) {
    if (!$('zoom').hidden) { if (e.key === 'Escape') closeZoom(); return; }
    if (e.key === 'ArrowLeft' || e.key === 'PageDown') { e.preventDefault(); next(); }
    else if (e.key === 'ArrowRight' || e.key === 'PageUp') { e.preventDefault(); prev(); }
    else if (e.key === 'Home') { e.preventDefault(); first(); }
  });
  function userStarts() { if (!touched) { touched = true; cancelPeek(); } hideHint(); }
  host.addEventListener('pointerdown', userStarts, true);
  host.addEventListener('touchstart', userStarts, { capture: true, passive: true });
  host.addEventListener('mousedown', userStarts, true);

  // スマホの短いタップ：ライブラリは指の短いタップではめくらないので、ここで受ける
  // 漫画アプリと同じく、ページの左半分＝次へ、右半分＝前へ
  var tap = null;
  host.addEventListener('touchstart', function (e) {
    if (e.touches.length !== 1) { tap = null; return; }
    var t = e.touches[0];
    tap = { x: t.clientX, y: t.clientY, time: Date.now() };
  }, { capture: true, passive: true });
  host.addEventListener('touchend', function (e) {
    if (!tap || e.changedTouches.length !== 1) { tap = null; return; }
    var t = e.changedTouches[0];
    var moved = Math.hypot(t.clientX - tap.x, t.clientY - tap.y);
    var dt = Date.now() - tap.time;
    var r = host.getBoundingClientRect();
    tap = null;
    if (moved > 10 || dt > 230 || lastState !== 'read') return;
    if (t.clientX < r.left + r.width / 2) next(); else prev();
  }, { capture: true, passive: true });

  // ---- 開いた直後の手がかり：表紙の左下の角が少しめくれ、左向きの山形が流れる ----
  function hideHint() { hint.classList.remove('is-on'); }
  // 指で表紙の左下をつまんで少し引き、離す（ライブラリが元に戻す）動きを自動で1〜2回見せる
  var peeking = false, peekTimer = null, peekNext = null, peekPos = null;
  function peek(times) {
    if (!pf || touched || times <= 0 || index !== 0 || lastState !== 'read') return;
    var rect = pf.getBoundsRect(); // ライブラリの座標（反転前）。表紙は右ページの位置
    // 画面上では表紙の左下角。つまんで右へ少し引き、離すと戻る
    var x0 = rect.left + rect.pageWidth * 2 - 3;
    var y0 = rect.top + pageH - 4;
    var dist = rect.pageWidth * (mode === 'landscape' ? 0.26 : 0.32);
    var frames = 24, hold = 12, f = 0;
    peeking = true;
    pf.startUserTouch({ x: x0, y: y0 });
    peekTimer = setInterval(function () {
      f++;
      var e = f <= frames ? Math.sin((f / frames) * Math.PI / 2) : 1;
      peekPos = { x: x0 - dist * e, y: y0 - dist * 0.3 * e };
      try { pf.userMove(peekPos, true); } catch (err) {}
      if (f >= frames + hold) {
        endPeek();
        peekNext = setTimeout(function () { peek(times - 1); }, 1800);
      }
    }, 24);
  }
  function endPeek() {
    clearInterval(peekTimer); peekTimer = null;
    if (peekPos) { try { pf.userStop(peekPos, false); } catch (err) {} }
    peekPos = null;
    setTimeout(function () { peeking = false; }, 900);
  }
  // 読者が触ったら、手がかりの動きをすぐに止めて、本を読者に返す
  function cancelPeek() {
    clearTimeout(peekNext);
    if (peekTimer || peekPos) {
      endPeek();
      try { pf.getRender().finishAnimation(); } catch (err) {}
    }
    peeking = false;
  }

  // ---- 先読み：表紙と最初の見開きのあと、読む順に読み込む ----
  function fillSrc() {
    var order = FILES.slice(); // 表紙→裏表紙の順
    var i = 0;
    function nextOne() {
      if (i >= order.length) { loadedAll = true; return; }
      var f = order[i++];
      var src = 'pages/' + f + '.webp';
      var im = new Image();
      im.onload = im.onerror = function () {
        document.querySelectorAll('img[data-src="' + src + '"]').forEach(function (el) {
          el.src = src; el.removeAttribute('data-src');
        });
        nextOne();
      };
      im.src = src;
    }
    nextOne();
  }

  // ---- 拡大表示（ピンチ・ドラッグ・ダブルタップ・ホイール） ----
  var zoom = $('zoom'), zView = $('zoomView'), zInner = $('zoomInner');
  var z = { s: 1, x: 0, y: 0, fit: 1, w: 0, h: 0 };
  var pointers = new Map(), pinch = null, drag = null, lastTap = 0;

  function currentFiles() {
    var i = index;
    if (mode === 'landscape' && i !== 0 && i !== LAST) {
      var left = i % 2 === 1 ? i : i - 1;
      return [FILES[left], FILES[left + 1]]; // 右ページ, 左ページ（row-reverse で右に先頭）
    }
    return [FILES[i]];
  }
  function openZoom() {
    trackStart();
    track('manga_zoom', { page_number: visibleMaxNo(index), view_mode: viewMode() });
    var files = currentFiles();
    zInner.innerHTML = '';
    var w = 1748, h = 2481;
    files.forEach(function (f) {
      var img = new Image();
      img.alt = '';
      img.width = w; img.height = h;
      img.src = 'pages/' + f + '.webp';
      var hi = new Image();
      hi.onload = function () { img.src = hi.src; };
      hi.src = 'pages/' + f + '@zoom.webp';
      zInner.appendChild(img);
    });
    z.w = w * files.length; z.h = h;
    zoom.hidden = false;
    var vw = zView.clientWidth, vh = zView.clientHeight;
    z.fit = Math.min(vw / z.w, vh / z.h);
    // スマホは横幅いっぱいから始める（台詞が読める大きさ）
    var start = files.length === 1 ? Math.max(z.fit, Math.min(vw / z.w, 1)) : z.fit;
    setZoom(start, vw / 2, 0, true);
    if (start > z.fit) { z.y = 0; }
    clampZ(); applyZ();
    $('btnZoomClose').focus();
  }
  function closeZoom() { zoom.hidden = true; zInner.innerHTML = ''; btnZoom.focus(); }
  function applyZ() { zInner.style.transform = 'translate(' + z.x + 'px,' + z.y + 'px) scale(' + z.s + ')'; }
  function clampZ() {
    var vw = zView.clientWidth, vh = zView.clientHeight;
    var sw = z.w * z.s, sh = z.h * z.s;
    z.x = sw <= vw ? (vw - sw) / 2 : Math.min(0, Math.max(vw - sw, z.x));
    z.y = sh <= vh ? (vh - sh) / 2 : Math.min(0, Math.max(vh - sh, z.y));
  }
  function setZoom(s, cx, cy, absolute) {
    s = Math.max(z.fit, Math.min(s, z.fit * 6, 2.2));
    if (absolute) { z.s = s; z.x = cx - (z.w * s) / 2; z.y = cy; return; }
    var k = s / z.s;
    z.x = cx - (cx - z.x) * k;
    z.y = cy - (cy - z.y) * k;
    z.s = s;
  }
  zView.addEventListener('pointerdown', function (e) {
    zView.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.size === 2) {
      var p = Array.from(pointers.values());
      pinch = { d: Math.hypot(p[0].x - p[1].x, p[0].y - p[1].y), s: z.s };
      drag = null;
    } else if (pointers.size === 1) {
      drag = { x: e.clientX, y: e.clientY, zx: z.x, zy: z.y };
      zView.classList.add('is-dragging');
      var now = Date.now();
      if (now - lastTap < 300) {
        var target = z.s > z.fit * 1.4 ? z.fit : Math.min(z.fit * 2.6, 2.2);
        setZoom(target, e.clientX, e.clientY); clampZ(); applyZ();
        lastTap = 0;
      } else lastTap = now;
    }
  });
  zView.addEventListener('pointermove', function (e) {
    if (!pointers.has(e.pointerId)) return;
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pinch && pointers.size >= 2) {
      var p = Array.from(pointers.values());
      var d = Math.hypot(p[0].x - p[1].x, p[0].y - p[1].y);
      setZoom(pinch.s * d / pinch.d, (p[0].x + p[1].x) / 2, (p[0].y + p[1].y) / 2);
      clampZ(); applyZ();
    } else if (drag) {
      z.x = drag.zx + (e.clientX - drag.x);
      z.y = drag.zy + (e.clientY - drag.y);
      clampZ(); applyZ();
    }
  });
  function endPointer(e) {
    pointers.delete(e.pointerId);
    if (pointers.size < 2) pinch = null;
    if (pointers.size === 0) { drag = null; zView.classList.remove('is-dragging'); }
  }
  zView.addEventListener('pointerup', endPointer);
  zView.addEventListener('pointercancel', endPointer);
  zView.addEventListener('wheel', function (e) {
    e.preventDefault();
    if (e.ctrlKey) { // トラックパッドのピンチ（Ctrl+ホイール）は拡大縮小、それ以外は移動
      setZoom(z.s * Math.exp(-e.deltaY * 0.01), e.clientX, e.clientY);
    } else {
      z.x -= e.deltaX; z.y -= e.deltaY;
    }
    clampZ(); applyZ();
  }, { passive: false });
  btnZoom.addEventListener('click', openZoom);
  // 下部リンク（個別相談・紹介動画）。種類は固定値だけ送る
  document.querySelectorAll('.link-btn').forEach(function (a) {
    var href = a.getAttribute('href') || '';
    var type = href.indexOf('uw.u-wan.jp/event/') >= 0 ? 'consult' : href.indexOf('vimeo.com/') >= 0 ? 'video' : null;
    if (!type) return;
    a.addEventListener('click', function () {
      track('manga_link_click', { link_type: type, page_number: visibleMaxNo(index), view_mode: viewMode() });
    });
  });
  $('btnZoomClose').addEventListener('click', closeZoom);

  // ---- 起動 ----
  var resizeTimer = null;
  window.addEventListener('resize', function () {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(function () {
      var m = measure();
      if (m.w !== pageW || (m.land ? 'landscape' : 'portrait') !== mode) build();
    }, 180);
  });

  function start() {
    build();
    hint.classList.add('is-on');
    setTimeout(function () { peek(2); }, 900);
    var go = function () { setTimeout(fillSrc, 150); };
    if (document.readyState === 'complete') go(); else window.addEventListener('load', go);
  }
  if (document.fonts && document.fonts.ready) {
    // フォント待ちで本の表示を遅らせない
    start();
  } else start();

  // 検収用（Playwright から状態を読む）
  window.__viewer = {
    get index() { return index; },
    get mode() { return mode; },
    get state() { return lastState; },
    next: next, prev: prev, first: first, openZoom: openZoom, closeZoom: closeZoom
  };
})();
