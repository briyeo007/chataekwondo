// 디자인 미리보기 iframe 안에서만 실행된다 (방문자 페이지에는 포함되지 않음).
// 링크를 눌러도 미리보기 밖으로 나가지 않게 하고, 다시 그릴 때 스크롤 위치를 유지한다.
(function () {
  function send(message) { window.parent.postMessage(message, '*'); }

  var timer;
  window.addEventListener('scroll', function () {
    clearTimeout(timer);
    timer = setTimeout(function () { send({ type: 'cms-preview-y', y: window.scrollY }); }, 100);
  }, { passive: true });

  window.addEventListener('message', function (e) {
    if (e.source !== window.parent || !e.data || e.data.type !== 'cms-preview-scroll') return;
    window.scrollTo({ top: e.data.y, behavior: 'instant' });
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
    if (!a) return;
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
