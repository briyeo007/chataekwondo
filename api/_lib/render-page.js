// 페이지 렌더링 본체. 방문자 페이지(api/render.js)와 관리자 미리보기(api/admin.js)가 같은 코드를 쓴다.
// 원본 HTML 파일을 템플릿으로 읽고, DB 콘텐츠를 지정된 영역에만 끼워 넣는다.
// 저장소 → content/ 파일(동기화 사본) → 원본 HTML 순으로 대체한다 → 사이트 무중단.
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { getPage, getPost, getInfo, configured } from './data.js';
import { applySlots } from './slots.js';
import { renderPost } from './post.js';
import { sanitize } from './sanitize.js';
import { newsCards, indexNewsCards, galleryItems, GALLERY_PANES, instructorsSection, infoCards, orgsSection } from './lists.js';
import { applyDesign } from './design-render.js';
import { applySite } from './site.js';

const ROOT = process.cwd();
// 콘텐츠 영역이 없는 페이지도 디자인 적용을 위해 이곳을 거친다 (vercel.json routes 와 일치해야 함)
export const PAGES = new Set(['index', 'news', 'gallery', 'greeting', 'instructor', 'philosophy',
  'facility', 'directions', 'contact', 'register', 'register-adult', 'register-kids', 'register-blue', 'register-red', 'register-thanks', 'info']);
const INFO_TEMPLATE = 'api/_lib/info-template.html';
const POST_SLUG = /^[a-z0-9][a-z0-9-]{0,80}$/;
const CACHE_OK = 'public, max-age=0, s-maxage=30, stale-while-revalidate=300';
const CACHE_FALLBACK = 'public, max-age=0, s-maxage=10';

const fileCache = new Map();
async function readTemplate(rel) {
  if (!fileCache.has(rel)) fileCache.set(rel, readFile(join(ROOT, rel), 'utf8'));
  try {
    return await fileCache.get(rel);
  } catch (e) {
    fileCache.delete(rel);
    if (e.code === 'ENOENT') return null;
    throw e;
  }
}

const result = (status, html, cache, mode) => ({ status, html, cache, mode });

const NOT_FOUND = `<!DOCTYPE html><html lang="ko-KR"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>페이지를 찾을 수 없습니다 – 차 태권도</title><link rel="icon" href="/logo-01.png"><meta name="robots" content="noindex"></head><body style="font-family:'Noto Sans KR',sans-serif;text-align:center;padding:96px 24px;color:#333;"><img src="/logo-01.png" alt="차 태권도" style="height:56px;margin-bottom:24px;"><h1 style="font-size:22px;margin-bottom:12px;">페이지를 찾을 수 없습니다</h1><p style="color:#777;margin-bottom:28px;">삭제되었거나 주소가 바뀐 페이지입니다.</p><a href="/news.html" style="display:inline-block;padding:12px 28px;background:#14171c;color:#fff;border-radius:30px;text-decoration:none;font-weight:700;">도장 소식 보기</a></body></html>`;

function buildLists(page, data) {
  const lists = {};
  if (page === 'news') lists.news = newsCards(data.posts || []);
  if (page === 'index') lists['index-news'] = indexNewsCards(data.posts || []);
  if (page === 'instructor') lists.instructors = instructorsSection(data.instructors || []);
  if (page === 'info') lists.info = infoCards(data.info || []);
  // 기관 배너를 아직 저장소에 넣지 않았으면(null) 페이지에 적힌 기본 배너를 그대로 둔다
  if (page === 'index' && Array.isArray(data.orgs)) lists['index-orgs'] = orgsSection(data.orgs);
  if (page === 'gallery') {
    for (const pane of GALLERY_PANES) {
      lists[`gallery:${pane}`] = galleryItems((data.gallery || []).filter(g => g.pane === pane), pane);
    }
  }
  return lists;
}

const pick = (override, published) => (override === undefined ? published : override);

async function renderPage(page, override) {
  const tpl = await readTemplate(`${page}.html`);
  if (!configured()) return result(200, tpl, CACHE_OK, 'static');
  let data;
  try {
    data = await getPage(page);
  } catch (e) {
    console.error('[cms] getPage failed', page, e.message);
  }
  if (!data) return result(200, tpl, CACHE_FALLBACK, 'fallback');
  const blocks = new Map((data.blocks || []).map(b => [b.key, b]));
  const out = applySlots(tpl, blocks, buildLists(page, data), sanitize);
  return result(200, applySite(applyDesign(out, page, pick(override, data.design)), data.site), CACHE_OK, data.source || 'db');
}

async function renderPostPage(slug, override) {
  const file = await readTemplate(`post-${slug}.html`);
  if (!configured()) {
    return file ? result(200, file, CACHE_OK, 'static') : result(404, NOT_FOUND, CACHE_FALLBACK, 'static');
  }
  let found;
  try {
    found = await getPost(slug);
  } catch (e) {
    console.error('[cms] getPost failed', slug, e.message);
  }
  if (!found) {
    return file ? result(200, file, CACHE_FALLBACK, 'fallback') : result(404, NOT_FOUND, CACHE_FALLBACK, 'fallback');
  }
  const mode = found.source || 'db';
  if (found.status === 'hidden') return result(404, NOT_FOUND, CACHE_OK, mode);
  if (found.status === 'none') {
    // DB에 없는 글: 파일이 있으면 그대로(예: post-register-form.html)
    return file ? result(200, file, CACHE_OK, 'static') : result(404, NOT_FOUND, CACHE_OK, mode);
  }
  const tpl = file || (await readTemplate('api/_lib/post-template.html'));
  return result(200, applySite(applyDesign(renderPost(tpl, found.post, sanitize), 'post', pick(override, found.design)), found.site), CACHE_OK, mode);
}

/** 태권도 정보 글: 파일 없이 info-template.html 로만 그린다. 저장소가 없거나 읽지 못하면 없는 페이지로 응답 */
async function renderInfoPage(slug, override) {
  if (!configured()) return result(404, NOT_FOUND, CACHE_FALLBACK, 'static');
  let found;
  try {
    found = await getInfo(slug);
  } catch (e) {
    console.error('[cms] getInfo failed', slug, e.message);
  }
  if (!found) return result(404, NOT_FOUND, CACHE_FALLBACK, 'fallback');
  const mode = found.source || 'db';
  if (found.status !== 'ok') return result(404, NOT_FOUND, CACHE_OK, mode);
  const tpl = await readTemplate(INFO_TEMPLATE);
  const html = renderPost(tpl, { ...found.post, after_html: '' }, sanitize);
  return result(200, applySite(applyDesign(html, 'post', pick(override, found.design)), found.site), CACHE_OK, mode);
}

/**
 * @param {{ page?: string|null, post?: string|null, info?: string|null }} target
 * @param {{ design?: object }} [opts] design 을 주면 게시된 디자인 대신 사용 (미리보기 전용)
 * @returns {Promise<{status:number, html:string, cache:string, mode:string}>}
 */
export async function renderRoute({ page, post, info }, { design } = {}) {
  try {
    if (page && PAGES.has(page)) return await renderPage(page, design);
    if (post && POST_SLUG.test(post)) return await renderPostPage(post, design);
    if (info && POST_SLUG.test(info)) return await renderInfoPage(info, design);
    return result(404, NOT_FOUND, CACHE_FALLBACK, 'none');
  } catch (e) {
    // 예기치 못한 오류: 가능하면 원본 파일로 응답
    console.error('[cms] render error', e);
    const fallback = page && PAGES.has(page) ? await readTemplate(`${page}.html`).catch(() => null)
      : post ? await readTemplate(`post-${post}.html`).catch(() => null) : null;
    if (fallback) return result(200, fallback, CACHE_FALLBACK, 'error-fallback');
    return result(500, NOT_FOUND, 'no-store', 'error');
  }
}

/** 미리보기 전용 추가 태그: 페이지 주소가 달라도 상대 경로가 맞도록 base, 링크·스크롤 연결용 스크립트 */
export const PREVIEW_BASE = '<base href="/">';
export const PREVIEW_SCRIPT = '<script src="/admin/js/preview-frame.js"></script>';

export function toPreviewHtml(html) {
  const head = html.match(/<head(?:\s[^>]*)?>/i);
  const at = head ? head.index + head[0].length : 0;
  const out = html.slice(0, at) + PREVIEW_BASE + html.slice(at);
  const end = out.toLowerCase().lastIndexOf('</body>');
  return end < 0 ? out + PREVIEW_SCRIPT : out.slice(0, end) + PREVIEW_SCRIPT + out.slice(end);
}
