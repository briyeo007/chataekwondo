// DB 데이터로 목록 HTML(소식 카드, 메인 최근 소식, 갤러리)을 생성한다.
// 마크업은 기존 HTML과 동일하게 맞춰 두었다. 디자인을 바꿀 때는 이 파일도 함께 수정한다.
import { escapeHtml as h, escapeAttr as a } from './html.js';
import { safeUrl } from './sanitize.js';

export function postUrl(p) {
  return `post-${p.slug}.html`;
}

function ymd(dateStr) {
  const [y, m, d] = String(dateStr || '').split('-').map(Number);
  return { y, m, d };
}
export const dotDate = s => { const { y, m, d } = ymd(s); return `${y}. ${String(m).padStart(2, '0')}. ${String(d).padStart(2, '0')}`; };
export const koDate = s => { const { y, m, d } = ymd(s); return `${y}년 ${m}월 ${d}일`; };

const cardImage = p => safeUrl(p.card_image_url || p.cover_url);
const cardAlt = p => (p.card_image_url ? p.card_image_alt : p.cover_alt) || p.title;
const cardTitle = p => p.list_title || p.title;
const cardBadge = p => p.list_category || p.category;

/** news.html 카드 목록 */
export function newsCards(posts) {
  const cards = posts.map((p, i) => `
    <a href="${a(postUrl(p))}" class="news-card${i === 0 ? ' featured' : ''}">
      <div class="news-card-img">
        <img src="${a(cardImage(p))}" alt="${a(cardAlt(p))}" loading="lazy">
      </div>
      <div class="news-card-body">
        <div class="news-card-meta">
          <span class="news-card-date">${h(dotDate(p.published_on))}</span>
          <span class="news-card-badge">${h(cardBadge(p))}</span>
        </div>
        <h2 class="news-card-title">${h(cardTitle(p))}</h2>
        <p class="news-card-excerpt">${h(p.excerpt)}</p>
        <span class="news-card-link">자세히 보기</span>
      </div>
    </a>
`).join('');
  return `\n${cards}\n  `;
}

/** index.html "최근 도장 소식" 카드 (최신 6개) */
export function indexNewsCards(posts) {
  const cards = posts.slice(0, 6).map(p => `
      <a href="${a(postUrl(p))}" style="background:#fff;border-radius:12px;overflow:hidden;text-decoration:none;display:block;box-shadow:0 2px 12px rgba(0,0,0,.07);">
        <img loading="lazy" src="${a(cardImage(p))}" alt="${a(cardAlt(p))}" style="width:100%;aspect-ratio:16/9;object-fit:cover;">
        <div style="padding:18px;"><span style="font-size:11px;font-weight:700;color:#fcaf3b;letter-spacing:1px;">도장소식</span><h3 style="font-size:15px;font-weight:700;color:#14171c;margin:8px 0 6px;line-height:1.5;">${h(cardTitle(p))}</h3><span style="font-size:12px;color:#aaa;">${h(koDate(p.published_on))}</span></div>
      </a>`).join('');
  return `${cards}\n    `;
}

/** gallery.html 탭별 사진 */
export function galleryItems(items, pane) {
  const out = items.map(it => {
    const src = safeUrl(it.src);
    return `
        <a href="${a(src)}" class="glightbox photo-item${it.big ? ' big' : ''}" data-gallery="${a(pane)}" data-title="${a(it.title)}">
          <img loading="lazy" src="${a(src)}" alt="${a(it.alt ?? it.caption)}">
          <div class="zoom-icon">🔍</div>
          <div class="photo-caption">${h(it.caption)}</div>
        </a>`;
  }).join('');
  return `${out}\n      `;
}

export const GALLERY_PANES = ['all', 'france', 'broadcast', 'exam', 'daily'];

/* ── 태권도 정보 (info.html) ─────────────────────────────────────────
   카드 모양은 도장 소식과 같고(.news-card), 사진이 없으면 🥋 그림을 보여 준다. 글이 없으면 안내 문구. */
export const infoUrl = p => `info-${p.slug}.html`;

export function infoCards(list) {
  if (!list.length) {
    return `
    <div class="info-empty">
      <p class="info-empty-icon" aria-hidden="true">🥋</p>
      <p>아직 등록된 태권도 정보가 없습니다.</p>
      <p class="info-empty-sub">태권도 관련 소식과 안내가 곧 올라올 예정입니다.</p>
    </div>
  `;
  }
  const cards = list.map(p => {
    const img = safeUrl(p.cover_url);
    return `
    <a href="${a(infoUrl(p))}" class="news-card">
      <div class="news-card-img${img ? '' : ' no-img'}">${img
        ? `<img src="${a(img)}" alt="${a(p.cover_alt || p.title)}" loading="lazy">`
        : '<span aria-hidden="true">🥋</span>'}</div>
      <div class="news-card-body">
        <div class="news-card-meta">
          <span class="news-card-date">${h(dotDate(p.published_on))}</span>
          ${p.category ? `<span class="news-card-badge">${h(p.category)}</span>` : ''}
        </div>
        <h2 class="news-card-title">${h(p.title)}</h2>
        ${p.excerpt ? `<p class="news-card-excerpt">${h(p.excerpt)}</p>` : ''}
        <span class="news-card-link">자세히 보기</span>
      </div>
    </a>
`;
  }).join('');
  return `\n${cards}\n  `;
}

/* ── 메인 페이지 › 태권도 관련 기관 배너 (index.html) ─────────────────────
   공개된 기관이 없으면 빈 문자열 → 영역 자체가 보이지 않는다. 스타일은 index.html 의 .cha-orgs-* */
const hostOf = u => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return ''; } };
const isWeb = u => /^https?:\/\//i.test(String(u || ''));

export const visibleOrgs = list => (list || []).filter(o => o.is_published !== false && isWeb(o.link_url))
  .sort((x, y) => (x.sort ?? 0) - (y.sort ?? 0) || String(x.created_at).localeCompare(String(y.created_at)));

export function orgsSection(list) {
  const shown = visibleOrgs(list);
  if (!shown.length) return '';
  const cards = shown.map(o => {
    const img = o.image_url ? safeUrl(o.image_url) : '';
    return `
      <a class="cha-orgs-card${img ? ' has-img' : ''}" href="${a(o.link_url)}" target="_blank" rel="noopener noreferrer" aria-label="${a(`${o.name} 홈페이지 (새 창)`)}">
        ${img ? `<img src="${a(img)}" alt="${a(o.image_alt || o.name)}" loading="lazy">\n        ` : ''}<span class="cha-orgs-name">${h(o.name)}</span>
        <span class="cha-orgs-host">${h(hostOf(o.link_url))} ↗</span>
      </a>`;
  }).join('');
  return `
<section class="cha-orgs" aria-labelledby="cha-orgs-title">
  <h2 id="cha-orgs-title">태권도 관련 기관</h2>
  <div class="cha-orgs-grid">${cards}
  </div>
</section>
`;
}

/* ── 지도자 소개 › 사범 프로필 (instructor.html) ─────────────────────────
   공개된 프로필이 없으면 빈 문자열 → 섹션 자체가 보이지 않는다. 스타일은 instructor.html 의 .staff-* */
const lines = s => String(s || '').split(/\r?\n/).map(l => l.trim()).filter(Boolean);
const nl2br = s => h(String(s || '').trim()).replace(/\r?\n/g, '<br>');

export const visibleInstructors = list => (list || []).filter(i => i.is_published)
  .sort((x, y) => (x.sort ?? 0) - (y.sort ?? 0) || String(x.created_at).localeCompare(String(y.created_at)));

export function instructorsSection(list) {
  const shown = visibleInstructors(list);
  if (!shown.length) return '';
  const cards = shown.map(i => {
    const photo = i.photo_url ? safeUrl(i.photo_url) : '';
    const career = lines(i.career);
    const licenses = lines(i.licenses);
    return `
      <article class="staff-card">
        <div class="staff-photo${photo ? '' : ' empty'}">${photo
          ? `<img src="${a(photo)}" alt="${a(i.photo_alt || `${i.name} ${i.role || '사범'}`)}" loading="lazy">`
          : `<span aria-hidden="true">🥋</span>`}</div>
        <div class="staff-body">
          ${i.role ? `<p class="staff-role">${h(i.role)}</p>` : ''}
          <h3 class="staff-name">${h(i.name)}</h3>
          ${i.intro ? `<p class="staff-intro">${nl2br(i.intro)}</p>` : ''}
          ${career.length ? `<p class="staff-label">경력</p><ul class="staff-list">${career.map(c => `<li>${h(c)}</li>`).join('')}</ul>` : ''}
          ${licenses.length ? `<p class="staff-label">자격증</p><div class="staff-chips">${licenses.map(c => `<span>${h(c)}</span>`).join('')}</div>` : ''}
        </div>
      </article>`;
  }).join('');
  return `
<section class="staff-section">
  <div class="container">
    <h2 class="section-title">사범진 소개</h2>
    <p class="section-sub">차 태권도에서 함께 지도하는 사범님들을 소개합니다.</p>
    <div class="staff-grid">${cards}
    </div>
  </div>
</section>
`;
}
