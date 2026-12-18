// 공통 동작: 보조 링크, 현재 메뉴 표시, 스크롤 시 헤더 숨김, 배너 슬라이드, 6칸 사진 띠, 목록 번호·쪽수, 떠 있는 상담 카드.
// <head> 에서 defer 로 불러온다. #navLinks 안의 메뉴 구성은 서버(design-render.js)가 판별하므로 HTML 에서는 바꾸지 않는다.
(function () {
  var header = document.querySelector('.cha-header');
  if (!header) return;
  var nav = header.querySelector('.cha-nav');
  var links = document.getElementById('navLinks');
  var burger = header.querySelector('.cha-hamburger');
  if (!nav || !links) return;
  var calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  /* 본문 바로가기 */
  var main = document.querySelector('main, .page-hero, .page-content');
  if (main) {
    if (!main.id) main.id = 'cha-main';
    main.setAttribute('tabindex', '-1');
    var skip = document.createElement('a');
    skip.className = 'cha-skip';
    skip.href = '#' + main.id;
    skip.textContent = '본문 바로가기';
    document.body.insertBefore(skip, document.body.firstChild);
  }

  /* 보조 링크: 넓은 화면은 헤더 오른쪽 위, 좁은 화면은 펼친 메뉴의 첫 줄 (번역 버튼은 footer.js 가 이 안에 넣는다) */
  var util = document.createElement('div');
  util.className = 'cha-util';
  util.innerHTML =
    '<a href="https://www.instagram.com/cha.taekwondo/" target="_blank" rel="noopener noreferrer">Instagram</a>' +
    '<a href="https://www.youtube.com/@%EC%B0%A8%ED%83%9C%EA%B6%8C%EB%8F%84" target="_blank" rel="noopener noreferrer">YouTube</a>';
  var narrow = window.matchMedia('(max-width: 820px)');
  var placeUtil = function () {
    if (narrow.matches) links.insertBefore(util, links.firstChild); else nav.appendChild(util);
  };
  placeUtil();
  narrow.addEventListener('change', placeUtil);

  /* 현재 페이지 표시 */
  var here = location.pathname.split('/').pop() || 'index.html';
  if (/^post-/.test(here)) here = 'news.html';
  if (/^info-/.test(here)) here = 'info.html';
  links.querySelectorAll('a[href]').forEach(function (a) {
    if (a.getAttribute('href') !== here) return;
    a.classList.add('active');
    a.setAttribute('aria-current', 'page');
    var group = a.closest('.cha-nav-dropdown');
    if (group) group.classList.add('active');
  });

  /* 펼침 메뉴: 키보드와 화면 낭독기 */
  links.querySelectorAll('.cha-nav-dropdown').forEach(function (group) {
    var label = group.querySelector('span');
    if (!label) return;
    label.setAttribute('role', 'button');
    label.setAttribute('tabindex', '0');
    var sync = function () { label.setAttribute('aria-expanded', String(group.classList.contains('open'))); };
    label.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); label.click(); }
    });
    new MutationObserver(sync).observe(group, { attributes: true, attributeFilter: ['class'] });
    sync();
  });

  if (burger) {
    burger.setAttribute('aria-controls', 'navLinks');
    var syncBurger = function () { burger.setAttribute('aria-expanded', String(links.classList.contains('open'))); };
    new MutationObserver(syncBurger).observe(links, { attributes: true, attributeFilter: ['class'] });
    syncBurger();
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && links.classList.contains('open')) { links.classList.remove('open'); burger.focus(); }
    });
    document.addEventListener('click', function (e) {
      if (links.classList.contains('open') && !header.contains(e.target)) links.classList.remove('open');
    });
  }

  /* 아래로 스크롤하면 헤더를 숨기고, 위로 올리면 다시 표시 */
  var last = window.scrollY;
  window.addEventListener('scroll', function () {
    var y = window.scrollY;
    if (Math.abs(y - last) < 8) return;
    var keep = links.classList.contains('open') || header.contains(document.activeElement);
    header.classList.toggle('is-hidden', y > last && y > 100 && !keep);
    last = y;
  }, { passive: true });
  header.addEventListener('focusin', function () { header.classList.remove('is-hidden'); });

  /* 자동 전환: 마우스를 올리거나 키보드로 조작 중이거나 화면이 가려지면 멈춘다 */
  function autoplay(area, ms, next) {
    if (calm) return;
    var busy = false;
    ['mouseenter', 'focusin', 'touchstart'].forEach(function (t) { area.addEventListener(t, function () { busy = true; }, { passive: true }); });
    ['mouseleave', 'focusout', 'touchend', 'touchcancel'].forEach(function (t) { area.addEventListener(t, function () { busy = false; }, { passive: true }); });
    setInterval(function () { if (!busy && !document.hidden) next(); }, ms);
  }

  /* 메인 배너 슬라이드 */
  var slides = document.getElementById('chaSlides');
  var dots = document.querySelectorAll('#chaDots .cha-dot');
  if (slides && dots.length) {
    var at = 0;
    var show = function (i) {
      at = (i + dots.length) % dots.length;
      slides.style.transform = 'translateX(' + (-100 * at) + '%)';
      dots.forEach(function (d, n) {
        d.classList.toggle('is-on', n === at);
        if (n === at) d.setAttribute('aria-current', 'true'); else d.removeAttribute('aria-current');
      });
    };
    dots.forEach(function (d, n) { d.addEventListener('click', function () { show(n); }); });
    var banner = slides.parentElement;
    var x0 = null;
    banner.addEventListener('touchstart', function (e) { x0 = e.touches[0].clientX; }, { passive: true });
    banner.addEventListener('touchend', function (e) {
      if (x0 === null) return;
      var dx = e.changedTouches[0].clientX - x0;
      x0 = null;
      if (Math.abs(dx) > 40) show(at + (dx < 0 ? 1 : -1));
    }, { passive: true });
    autoplay(banner.parentElement, 7000, function () { show(at + 1); });
  }

  /* 최근 소식 6칸 사진 띠 */
  var box = document.getElementById('chaStrip');
  var strip = box && box.querySelector('.cha-strip');
  if (strip) {
    var move = function (dir) {
      var max = strip.scrollWidth - strip.clientWidth;
      var x = strip.scrollLeft + dir * strip.clientWidth;
      if (dir > 0 && strip.scrollLeft >= max - 4) x = 0;
      if (dir < 0 && strip.scrollLeft <= 4) x = max;
      strip.scrollTo({ left: Math.max(0, Math.min(x, max)), behavior: calm ? 'auto' : 'smooth' });
    };
    var prev = box.querySelector('.cha-arrow.prev');
    var next = box.querySelector('.cha-arrow.next');
    if (strip.children.length <= 6) { prev.hidden = true; next.hidden = true; }
    else autoplay(box, 5000, function () { move(1); });
    prev.addEventListener('click', function () { move(-1); });
    next.addEventListener('click', function () { move(1); });
  }

  /* 소식·정보 목록: 번호와 쪽수 (한 쪽에 15개) */
  var PER = 15;
  var rows = document.querySelectorAll('.news-grid .news-card');
  rows.forEach(function (r, i) { r.setAttribute('data-no', rows.length - i); });
  if (rows.length > PER) {
    var pager = document.createElement('nav');
    pager.className = 'cha-pages';
    pager.setAttribute('aria-label', '쪽 이동');
    var go = function (page, jump) {
      rows.forEach(function (r, i) { r.hidden = Math.floor(i / PER) !== page; });
      Array.prototype.forEach.call(pager.children, function (b, i) {
        if (i === page) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
      });
      if (jump) document.querySelector('.news-section').scrollIntoView({ behavior: calm ? 'auto' : 'smooth' });
    };
    for (var n = 0; n < Math.ceil(rows.length / PER); n++) {
      (function (page) {
        var b = document.createElement('button');
        b.type = 'button';
        b.textContent = page + 1;
        b.addEventListener('click', function () { go(page, true); });
        pager.appendChild(b);
      })(n);
    }
    rows[0].parentElement.after(pager);
    go(0);
  }

  /* 떠 있는 상담 카드: 페이지마다 다른 기존 상담 바로가기를 카드 안에 그대로 담는다 */
  var bar = document.querySelector('.cha-sticky-bar');
  if (!bar) {
    bar = document.createElement('div');
    bar.className = 'cha-sticky-bar';
    bar.innerHTML =
      '<a href="tel:01031809209" class="cha-sticky-btn call"><span class="cha-sticky-icon" aria-hidden="true">📞</span> 전화상담</a>' +
      '<a href="https://open.kakao.com/o/s4sunKK" target="_blank" rel="noopener noreferrer" class="cha-sticky-btn kakao"><span class="cha-sticky-icon" aria-hidden="true">💬</span> 카톡상담</a>' +
      '<a href="contact.html" class="cha-sticky-btn map"><span class="cha-sticky-icon" aria-hidden="true">📍</span> 오시는 길</a>';
    document.body.appendChild(bar);
  }
  bar.id = bar.id || 'chaCallList';
  var card = document.createElement('button');
  card.type = 'button';
  card.className = 'cha-call';
  card.setAttribute('aria-expanded', 'false');
  card.setAttribute('aria-controls', bar.id);
  card.innerHTML =
    '<span class="cha-call-icon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">' +
    '<path d="M4 5c0-.6.4-1 1-1h3.500l1.800 4.500-2.200 1.400a12 12 0 0 0 6 6l1.400-2.200L20 15.500V19c0 .6-.4 1-1 1C10.700 20 4 13.300 4 5z"/></svg></span>' +
    '무료 상담<br>문의하기';
  bar.before(card);
  var openCard = function (on) { bar.classList.toggle('open', on); card.setAttribute('aria-expanded', String(on)); };
  card.addEventListener('click', function () { openCard(!bar.classList.contains('open')); });
  document.addEventListener('click', function (e) { if (!card.contains(e.target) && !bar.contains(e.target)) openCard(false); });
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && bar.classList.contains('open')) { openCard(false); card.focus(); }
  });
  document.body.classList.add('cha-has-call');
})();
