(function () {
  /* ── CSS ──────────────────────────────────────────────────────────────── */
  var css = `
    .cha-footer-unified { background: #282828; color: rgba(255,255,255,.68); font-family: 'Noto Sans KR', 'Apple SD Gothic Neo', sans-serif; }
    .cha-footer-unified a { color: inherit; text-decoration: none; }
    .cha-footer-logo { display: block; filter: brightness(0) invert(1); }
    .cha-footer-info a:hover { text-decoration: underline; text-underline-offset: 3px; }
  `;

  /* ── HTML ─────────────────────────────────────────────────────────────── */
  /* 수정이 필요한 항목:
     - Instagram URL (현재 #)
     - YouTube URL   (완료)
     - 사업자등록번호  (현재 000-00-00000)
     - 개인정보 처리방침 링크 (현재 #)
  */
  /* 대표자 표기: 서버가 관리자 값(모든 페이지 공통 › 푸터 대표자 표기)을 이 스크립트 태그의 data-director 로 넣어 준다 */
  var me = document.currentScript;
  var director = ((me && me.getAttribute('data-director')) || '대표사범 차동술')
    .replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; });

  var html = `
    <footer class="cha-footer-unified">
      <div class="cha-footer-top">

        <img src="/logo-01.png" alt="차 태권도" class="cha-footer-logo">

        <div class="cha-footer-info">
          <p><strong>차 태권도 블루관</strong> 서울시 서초구 사임당로 158, 래미안리더스원 상가 4층 <a href="tel:01031809209">010-3180-9209</a> | <span class="cha-footer-director">${director}</span> | <a href="https://map.naver.com/v5/search/차+태권도+서초구+서울" target="_blank" rel="noopener noreferrer">네이버 지도</a></p>
          <p><strong>차 태권도 레드관</strong> 서울시 서초구 남부순환로339길 33, 송하빌딩 2층 <a href="tel:01049529397">010-4952-9397</a> | © 2026 차 태권도. All rights reserved.</p>
        </div>

      </div>
    </footer>
  `;

  /* ── Inject ───────────────────────────────────────────────────────────── */
  var style = document.createElement('style');
  style.textContent = css;
  document.head.appendChild(style);

  var el = document.getElementById('cha-footer-placeholder');
  if (el) el.outerHTML = html;
})();

/* ═══════════════════════════════════════════════════════════════
   TRANSLATE — globe button + Google Translate (all pages)
   ═══════════════════════════════════════════════════════════════ */
(function () {
  var css = `
    .cha-translate-btn {
      display: flex; align-items: center; gap: 5px;
      background: none; border: 1.5px solid #ccc; border-radius: 20px;
      padding: 5px 12px; font-size: 13px; font-weight: 600;
      cursor: pointer; color: #333; font-family: 'Outfit', sans-serif;
      transition: border-color .2s, color .2s, background .2s;
      white-space: nowrap; flex-shrink: 0;
    }
    .cha-translate-btn:hover { border-color: #fcaf3b; color: #fcaf3b; }
    .cha-translate-btn.en-active {
      border-color: #fcaf3b; color: #fcaf3b;
      background: rgba(252,175,59,.10);
    }
    .cha-translate-btn svg { width: 15px; height: 15px; flex-shrink: 0; }
    /* Desktop: hide mobile button / Mobile: hide desktop button */
    @media (max-width: 820px) {
      .cha-translate-btn.tr-mobile  { display: flex; margin-left: auto; margin-right: 70px; }
    }
    @media (min-width: 821px) {
      .cha-translate-btn.tr-mobile  { display: none !important; }
    }
    .goog-te-banner-frame,
    .goog-te-banner-frame.skiptranslate { display: none !important; }
    .goog-te-gadget { display: none !important; }
    #google_translate_element { display: none !important; }
    .skiptranslate { display: none !important; }
    body { top: 0 !important; }
  `;
  var s = document.createElement('style');
  s.textContent = css;
  document.head.appendChild(s);

  var div = document.createElement('div');
  div.id = 'google_translate_element';
  document.body.appendChild(div);

  var isEnglish = false;
  var gtLoaded = false;

  // GT 스크립트는 사용자가 EN을 클릭할 때만 로드 (페이지 로드 시 절대 자동 로드 안 함)
  function loadGT(callback) {
    if (gtLoaded) { if (callback) callback(); return; }
    window.googleTranslateElementInit = function () {
      new google.translate.TranslateElement({
        pageLanguage: 'ko', includedLanguages: 'en', autoDisplay: false
      }, 'google_translate_element');
      gtLoaded = true;
      if (callback) setTimeout(callback, 300);
    };
    var s = document.createElement('script');
    s.src = '//translate.google.com/translate_a/element.js?cb=googleTranslateElementInit';
    s.async = true;
    document.body.appendChild(s);
  }

  function applyEN(tries) {
    tries = tries || 0;
    if (tries > 40) return;
    var select = document.querySelector('.goog-te-combo');
    if (!select) { setTimeout(function () { applyEN(tries + 1); }, 150); return; }
    select.value = 'en';
    var ev = document.createEvent('HTMLEvents');
    ev.initEvent('change', true, true);
    select.dispatchEvent(ev);
  }

  function restoreKO() {
    var exp = new Date(0).toUTCString();
    [location.hostname, '.' + location.hostname, ''].forEach(function (d) {
      var c = 'googtrans=; expires=' + exp + '; path=/';
      if (d) c += '; domain=' + d;
      document.cookie = c;
    });
    window.location.replace(window.location.pathname + window.location.search);
  }

  var svgGlobe =
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' +
      '<circle cx="12" cy="12" r="10"/>' +
      '<line x1="2" y1="12" x2="22" y2="12"/>' +
      '<path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"/>' +
    '</svg>';

  function buildBtn(extraClass) {
    var btn = document.createElement('button');
    btn.className = 'cha-translate-btn ' + extraClass;
    btn.setAttribute('aria-label', '언어 전환');
    btn.innerHTML = svgGlobe + '<span>KO</span>';
    btn.addEventListener('click', function () {
      isEnglish = !isEnglish;
      document.querySelectorAll('.cha-translate-btn').forEach(function (b) {
        b.querySelector('span').textContent = isEnglish ? 'EN' : 'KO';
        b.classList.toggle('en-active', isEnglish);
      });
      if (isEnglish) {
        loadGT(applyEN); // EN 클릭 시에만 GT 로드 후 번역
      } else {
        restoreKO();     // KO 클릭 시 쿠키 삭제 후 리로드
      }
    });
    return btn;
  }

  function injectBtn() {
    var nav = document.querySelector('.cha-nav');
    var navLinks = document.getElementById('navLinks');
    if (!nav || document.querySelector('.cha-translate-btn')) return;

    // Desktop: 헤더 오른쪽 위 보조 링크 옆 (renewal.js 가 만든 영역, 없으면 메뉴 끝)
    var desktop = document.querySelector('.cha-util') || navLinks;
    if (desktop) desktop.appendChild(buildBtn('tr-desktop'));

    // 좁은 화면에서는 보조 링크가 펼친 메뉴의 첫 줄로 옮겨지므로 버튼을 하나만 둔다
    if (document.querySelector('.cha-util')) return;

    // Mobile: before hamburger button
    var hamburger = nav.querySelector('.cha-hamburger');
    if (hamburger) { nav.insertBefore(buildBtn('tr-mobile'), hamburger); }
    else { nav.appendChild(buildBtn('tr-mobile')); }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', injectBtn);
  } else {
    injectBtn();
  }
})();
