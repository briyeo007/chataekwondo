// 리뉴얼 레이아웃 단위 테스트: 공통 파일, 관리자 디자인 설정과의 호환, 사진 복구 경로.
//   npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT } from './lib/extract.mjs';
import { applyDesign } from '../api/_lib/design-render.js';
import { indexNewsCards } from '../api/_lib/lists.js';

const file = f => readFileSync(join(ROOT, f), 'utf8');
const D = extra => ({ schema: 1, ...extra });
const pages = [...readdirSync(ROOT).filter(f => f.endsWith('.html') && f !== 'post-register-form.html'), 'api/_lib/post-template.html', 'api/_lib/info-template.html'];

test('모든 페이지가 공통 레이아웃 파일을 머리말에서 한 번씩 불러온다', () => {
  for (const f of pages) {
    const head = file(f).split(/<\/head>/i)[0];
    assert.equal(head.match(/<link[^>]+renewal\.css/g)?.length, 1, f);
    assert.equal(head.match(/<script[^>]+renewal\.js[^>]*defer|<script[^>]+defer[^>]+renewal\.js/g)?.length, 1, f);
  }
});

test('공통 CSS 는 !important 를 쓰지 않아 관리자 디자인 설정이 항상 우선한다', () => {
  assert.doesNotMatch(file('renewal.css').replace(/\/\*[\s\S]*?\*\//g, ''), /!important/);
});

test('전체 여백 설정은 공통 레이아웃에 배율로 전달된다', () => {
  const html = file('index.html');
  assert.match(applyDesign(html, 'index', D({ theme: { spacing: 'wide' } })), /:root\{--cha-space:[\d.]+!important\}/);
  assert.doesNotMatch(applyDesign(html, 'index', D({ theme: { colors: { accent: '#112233' } } })), /:root\{--cha-space:/);
});

test('섹션 배경색을 바꾸면 글자색이 읽히는 색으로 자동 전환된다', () => {
  const fg = color => applyDesign(file('index.html'), 'index', D({ sections: { index: { items: { news: { background: { color } } } } } }))
    .match(/\[data-cha-section="news"\]\{background:[^}]*--cha-fg:(#[0-9a-f]{6})/)?.[1];
  assert.equal(fg('#101828'), '#ffffff');
  assert.equal(fg('#ffffff'), '#14171c');
  assert.equal(fg('#ffc247'), '#14171c');
});

test('메인 소식 칸: 제목은 안전하게 넣고 글 주소를 유지한다', () => {
  const html = indexNewsCards([{ id: 'p', slug: 'kbs', title: '<b>제목', category: '', published_on: '2026-12-01', excerpt: '', cover_url: '/images/a.jpg', cover_alt: '', is_published: true, sort: 0 }]);
  assert.match(html, /class="cha-strip-item"/);
  assert.match(html, /href="post-kbs\.html"/);
  assert.match(html, /&lt;b&gt;제목/);
});

test('사진 복구: 올릴 위치 이름이 주소 변환 규칙(path)과 겹치지 않는다', () => {
  assert.match(file('scripts/cms-restore.mjs'), /upload\?file=/);
  assert.match(file('api/sync.js'), /get\('file'\)/);
});
