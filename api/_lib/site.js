// 모든 페이지에 공통으로 쓰이는 문구 (관리자 › 페이지 문구·사진 › 모든 페이지 공통).
// 푸터는 footer.js 가 화면에서 그리므로, 서버가 <script src="footer.js"> 태그에 값을 data- 속성으로 넣어 준다.
// 값이 없거나 저장소에 연결하지 못하면 footer.js 의 기본 문구가 그대로 보인다.
import { escapeAttr } from './html.js';

export const SITE_PAGE = 'site';

/** npm run cms:seed 가 서버에 없을 때만 추가하는 공통 항목 (HTML 에 data-cms 를 붙일 수 없는 곳) */
export const SITE_BLOCKS = Object.freeze([
  { key: 'site.footer.director', page: SITE_PAGE, label: '맨 아래(푸터) 대표자 표기', type: 'text', value: '대표사범 차동술', meta: {}, sort: 0 },
]);

const FOOTER_TAG = /<script src="footer\.js"><\/script>/g;

/** @param {string} html 완성된 페이지  @param {Array<{key,value}>} blocks 공통 항목 */
export function applySite(html, blocks) {
  const director = (blocks || []).find(b => b.key === 'site.footer.director')?.value;
  if (typeof director !== 'string' || !director.trim()) return html;
  const value = director.replace(/\s+/g, ' ').trim().slice(0, 100);
  if (value === SITE_BLOCKS[0].value) return html; // footer.js 기본값과 같으면 원본 그대로
  return html.replace(FOOTER_TAG, `<script src="footer.js" data-director="${escapeAttr(value)}"></script>`);
}
