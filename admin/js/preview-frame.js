// 디자인 미리보기 iframe 안에서만 실행된다 (방문자 페이지에는 포함되지 않음).
// 링크를 눌러도 미리보기 밖으로 나가지 않게 하고, 다시 그릴 때 스크롤 위치를 유지한다.
(function () {
  function send(message) { window.parent.postMessage(message, '*'); }

  var timer;
  window.addEventListener('scroll', function () {
    clearTimeout(timer);
    timer = setTimeout(function () { send({ type: 'cms-preview-y', y: window.scrollY }); }, 100);
  }, { passive: true });

  // 메인 페이지 섹션 찾기 (서버의 design-render.js 와 같은 기준)
  function inSection(selector) {
    var el = document.querySelector(selector);
    return el ? el.closest('section') : null;
  }
  function sections() {
    var map = {
      hero: document.querySelector('.video-container'),
      join: inSection('[data-cms="index.join.title"]'),
      features: inSection('[data-cms="index.feature1.title"]'),
      stats: document.querySelector('section.cha-stats'),
      cta: inSection('[data-cms="index.cta.title"]'),
      news: inSection('[data-cms-list="index-news"]'),
      program1: inSection('[data-cms="index.program1.title"]'),
      program2: inSection('[data-cms="index.program2.title"]'),
      program3: inSection('[data-cms="index.program3.title"]'),
      map: document.querySelector('section.cha-map-section'),
    };
    document.querySelectorAll('[data-cha-section]').forEach(function (el) { map[el.getAttribute('data-cha-section')] = el; });
    return map;
  }
  function sectionIdOf(node) {
    var map = sections();
    for (var el = node; el && el.nodeType === 1; el = el.parentElement) {
      for (var id in map) if (map[id] === el) return id;
    }
    return null;
  }

  window.addEventListener('message', function (e) {
    if (e.source !== window.parent || !e.data) return;
    if (e.data.type === 'cms-preview-scroll') window.scrollTo({ top: e.data.y, behavior: 'instant' });
    if (e.data.type === 'cms-preview-focus') {
      var el = sections()[e.data.id];
      if (!el || !el.getClientRects().length) return;
      el.scrollIntoView({ block: 'center', behavior: 'instant' });
      el.style.outline = '4px solid #2563eb';
      el.style.outlineOffset = '-4px';
      setTimeout(function () { el.style.outline = ''; el.style.outlineOffset = ''; }, 1500);
    }
  });

  // 격리된 미리보기에서는 유튜브 영상이 재생되지 않아 검게 보이므로 영상 대표 사진으로 대신 표시
  document.querySelectorAll('iframe[src*="youtube"]').forEach(function (f) {
    var m = f.src.match(/\/embed\/([\w-]{6,20})/);
    if (!m || !f.parentElement) return;
    f.parentElement.style.background = 'url("https://i.ytimg.com/vi/' + m[1] + '/hqdefault.jpg") center/cover no-repeat #000';
    f.src = 'about:blank';
    f.style.visibility = 'hidden';
  });

  document.addEventListener('click', function (e) {
    var a = e.target.closest && e.target.closest('a[href]');
    if (!a) {
      var picked = sectionIdOf(e.target); // 빈 곳을 누르면 왼쪽 목록에서 그 섹션을 선택
      if (picked) send({ type: 'cms-preview-select', id: picked });
      return;
    }
    var href = a.getAttribute('href');
    if (/\.(jpe?g|png|webp)(\?|$)/i.test(href)) return; // 갤러리 사진 확대는 페이지 기능 그대로
    e.preventDefault();
    if (href.charAt(0) === '#') return;
    var url = new URL(a.href);
    if (url.origin === window.location.origin && /^\/([a-z0-9-]+\.html)?$/.test(url.pathname)) {
      send({ type: 'cms-preview-go', path: url.pathname });
    }
  }, true);
})();
