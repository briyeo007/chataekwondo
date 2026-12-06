// 렌더링 단위 테스트: 콘텐츠를 수정했을 때 페이지에 올바르게 반영되는지, 위험한 입력이 차단되는지 확인.
//   npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT, extractAll } from './lib/extract.mjs';

const base = extractAll();
const dataFile = join(ROOT, '.cms', 'test-data.json');
mkdirSync(join(ROOT, '.cms'), { recursive: true });
process.env.CMS_LOCAL_DATA = dataFile;
delete process.env.SUPABASE_URL;

const { default: handler } = await import('../api/render.js');
const { resetLocalCache } = await import('../api/_lib/data.js');

// 데이터를 바꿔 가며 렌더링
async function renderWith(mutate, query) {
  const data = structuredClone(base);
  mutate(data);
  writeFileSync(dataFile, JSON.stringify(data));
  resetLocalCache();
  let body = '';
  const res = { statusCode: 200, headers: {}, setHeader(k, v) { this.headers[k] = v; }, end(b) { body = b; } };
  await handler({ url: `/api/render?${query}` }, res);
  return { status: res.statusCode, body, mode: res.headers['X-CMS'] };
}
const block = (d, key) => d.blocks.find(b => b.key === key);

test('텍스트 수정: 줄바꿈과 특수문자', async () => {
  const r = await renderWith(d => { block(d, 'index.hero.title').value = '새 제목 <b>&\n두 번째 줄'; }, 'page=index');
  assert.match(r.body, /data-cms="index.hero.title"[^>]*>새 제목 &lt;b&gt;&amp;<br>두 번째 줄<\/h1>/);
});

test('숫자 수정: 카운터 data-target 도 함께 변경', async () => {
  const r = await renderWith(d => { block(d, 'index.stat1.num').value = '25'; }, 'page=index');
  assert.match(r.body, /<span class="num" data-target="25"[^>]*>25<\/span>/);
});

test('방송 출연: 숫자가 아닌 글자("다수")는 카운터 없이 그대로, "회" 없음', async () => {
  const r = await renderWith(d => { block(d, 'index.stat4.num').value = '다수'; }, 'page=index');
  assert.match(r.body, /<span class="num" data-cms="index.stat4.num"[^>]*>다수<\/span><\/div>/);
  assert.doesNotMatch(r.body, /data-target="2"/);
  assert.doesNotMatch(r.body, /<span class="num-suffix">회<\/span>/);
  // 카운터 스크립트는 data-target 이 아니라 화면 글자를 기준으로, 숫자일 때만 동작
  assert.match(r.body, /const text = el\.textContent\.trim\(\);\s*if \(!\/\^\\d\{1,6\}\$\/\.test\(text\)\) return;/);
  assert.doesNotMatch(r.body, /\+el\.dataset\.target/);
  // 저장된 종류가 예전 값(number)이어도 HTML 기준(글자)으로 표시
  const r2 = await renderWith(d => { const b = block(d, 'index.stat4.num'); b.type = 'number'; b.value = '여러 번'; }, 'page=index');
  assert.match(r2.body, /data-cms="index.stat4.num"[^>]*>여러 번<\/span>/);
});

test('이미지 수정: src 와 alt', async () => {
  const r = await renderWith(d => { const b = block(d, 'greeting.photo'); b.value = 'https://x.public.blob.vercel-storage.com/pages/a.jpg'; b.meta = { alt: '새 사진 "설명"' }; }, 'page=greeting');
  assert.match(r.body, /<img data-cms="greeting.photo"[^>]*src="https:\/\/x\.public\.blob\.vercel-storage\.com\/pages\/a\.jpg" alt="새 사진 &quot;설명&quot;">/);
});

test('줄 목록: 항목 추가·삭제, 첫 항목 모양 유지', async () => {
  const r = await renderWith(d => { block(d, 'instructor.chips').value = '공인 9단\n새 자격'; }, 'page=instructor');
  assert.match(r.body, /<span class="chip accent">공인 9단<\/span>\s*<span class="chip">새 자격<\/span>\s*<\/div>/);
  const r2 = await renderWith(d => { block(d, 'instructor.awards').value = '🏆 | 새 표창\n🥇 | 두 번째'; }, 'page=instructor');
  assert.match(r2.body, /<div class="award-icon">🏆<\/div>\s*<div class="award-text">새 표창<\/div>/);
  assert.equal((r2.body.match(/class="award-item"/g) || []).length, 2);
});

test('HTML 영역: 스크립트·이벤트·javascript 링크 제거 (XSS 방지)', async () => {
  const evil = '<p onclick="alert(1)">안녕</p><script>alert(2)</script><img src=x onerror="alert(3)"><a href="javascript:alert(4)">x</a><iframe src="https://evil.com"></iframe><iframe src="https://www.youtube.com/embed/abc"></iframe>';
  const r = await renderWith(d => { block(d, 'greeting.message').value = evil; }, 'page=greeting');
  const region = r.body.split('<!--cms:greeting.message')[1].split('<!--/cms:greeting.message-->')[0];
  assert.doesNotMatch(region, /onclick|onerror|<script|javascript:|evil\.com/);
  assert.match(region, /<p>안녕<\/p>/);
  assert.match(region, /youtube\.com\/embed\/abc/);
});

test('텍스트 필드에 HTML 넣어도 글자로 표시', async () => {
  const r = await renderWith(d => { block(d, 'news.hero.desc').value = '<script>alert(1)</script>'; }, 'page=news');
  assert.match(r.body, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
  assert.doesNotMatch(r.body, /<script>alert\(1\)/);
});

test('새 글: 공통 템플릿으로 렌더, 목록·메인에 표시', async () => {
  const post = { slug: '20261105-ab12', title: '새 소식 <제목>', category: '공지', published_on: '2026-11-05', excerpt: '요약', cover_url: '/images/water-1.jpg', cover_alt: '사진', body_html: '<p>본문</p>', after_html: '', is_published: true, sort: 0 };
  const r = await renderWith(d => d.posts.push(post), 'post=20261105-ab12');
  assert.equal(r.status, 200);
  assert.match(r.body, /<title>새 소식 &lt;제목&gt; – 차 태권도<\/title>/);
  assert.match(r.body, /<h1 class="article-title">새 소식 &lt;제목&gt;<\/h1>/);
  assert.match(r.body, /2026년 11월 5일 · 차 태권도/);
  assert.match(r.body, /<div class="article-body">\s*<p>본문<\/p>/);
  assert.doesNotMatch(r.body, /미나미/); // 템플릿 원본 내용이 남지 않아야 함
  const list = await renderWith(d => d.posts.push(post), 'page=news');
  assert.match(list.body, /<a href="post-20261105-ab12\.html" class="news-card featured">/);
  const idx = await renderWith(d => d.posts.push(post), 'page=index');
  assert.match(idx.body, /href="post-20261105-ab12\.html"/);
});

test('삭제·비공개 글은 404, 목록에서 제외', async () => {
  const r = await renderWith(d => { d.posts.find(p => p.slug === 'kbs').deleted_at = '2026-11-05T00:00:00Z'; }, 'post=kbs');
  assert.equal(r.status, 404);
  const list = await renderWith(d => { d.posts.find(p => p.slug === 'kbs').is_published = false; }, 'page=news');
  assert.doesNotMatch(list.body, /post-kbs\.html/);
});

test('사진 묶음이 없던 기존 글에 사진 추가 → 보충 CSS/JS 삽입', async () => {
  const r = await renderWith(d => {
    const p = d.posts.find(x => x.slug === 'white-belt-47');
    p.after_html += '<div class="gallery-section"><h2>📷 현장 스케치</h2><div class="gallery-grid" id="galleryGrid"><img src="/images/a.jpg" alt=""></div></div>';
  }, 'post=white-belt-47');
  assert.match(r.body, /<link rel="stylesheet" href="\/cms\/post-extras\.css">\n<\/head>/);
  assert.match(r.body, /<script src="\/cms\/post-extras\.js"><\/script>\n<\/body>/);
});

test('사진 묶음이 원래 있는 글은 보충 파일을 넣지 않음', async () => {
  const r = await renderWith(() => {}, 'post=minami');
  assert.doesNotMatch(r.body, /post-extras/);
});

test('갤러리: 새 사진 추가, 삭제 사진 제외', async () => {
  const r = await renderWith(d => {
    d.gallery.push({ pane: 'daily', src: 'https://x.public.blob.vercel-storage.com/a.jpg', title: '새 사진', caption: '🏫 새 사진', alt: '', big: false, sort: -1 });
    d.gallery.find(g => g.pane === 'france').deleted_at = '2026-11-05';
  }, 'page=gallery');
  assert.match(r.body, /data-gallery="daily" data-title="새 사진">\s*<img loading="lazy" src="https:\/\/x\.public\.blob\.vercel-storage\.com\/a\.jpg"/);
  const france = r.body.split('data-cms-list="gallery:france"')[1].split('<!-- BROADCAST -->')[0];
  assert.equal((france.match(/photo-item/g) || []).length, base.gallery.filter(g => g.pane === 'france').length - 1);
});

test('잘못된 이미지 주소(javascript:)는 무시', async () => {
  const r = await renderWith(d => { d.gallery[0].src = 'javascript:alert(1)'; }, 'page=gallery');
  assert.doesNotMatch(r.body, /javascript:alert/);
});

test('푸터 대표자 표기: 기본값이면 원본 그대로, 바꾸면 모든 페이지·글에 반영 (특수문자 안전)', async () => {
  const same = await renderWith(() => {}, 'page=philosophy');
  assert.match(same.body, /<script src="footer\.js"><\/script>/);
  for (const q of ['page=philosophy', 'page=register-adult', 'post=minami']) {
    const r = await renderWith(d => { block(d, 'site.footer.director').value = '대표사범 "차동술" <b>'; }, q);
    assert.match(r.body, /<script src="footer\.js" data-director="대표사범 &quot;차동술&quot; &lt;b&gt;"><\/script>/, q);
  }
  const empty = await renderWith(d => { block(d, 'site.footer.director').value = '  '; }, 'page=index');
  assert.match(empty.body, /<script src="footer\.js"><\/script>/);
});

test('사범 프로필: 공개된 것만 순서대로, 없으면 칸 자체가 없음, 입력은 글자로만', async () => {
  const none = await renderWith(() => {}, 'page=instructor');
  assert.doesNotMatch(none.body, /<section class="staff-section">/);
  assert.match(none.body, /<div data-cms-list="instructors"><\/div>/);
  const hidden = await renderWith(d => { d.instructors = [{ id: 'a', name: '비공개', is_published: false, sort: 0 }]; }, 'page=instructor');
  assert.doesNotMatch(hidden.body, /<section class="staff-section">|비공개/);
  const r = await renderWith(d => {
    d.instructors = [
      { id: 'b', name: '둘째 <b>', role: '레드관 사범', intro: '첫 줄\n둘째 줄', career: '경력1\n\n경력2', licenses: '4단', photo_url: 'javascript:alert(1)', is_published: true, sort: 2 },
      { id: 'a', name: '첫째', role: '', photo_url: '/images/a.jpg', photo_alt: '', career: '', licenses: '', intro: '', is_published: true, sort: 1 },
      { id: 'c', name: '숨김', is_published: false, sort: 0 },
    ];
  }, 'page=instructor');
  const sec = r.body.split('data-cms-list="instructors">')[1].split('<!-- CTA -->')[0];
  assert.ok(sec.indexOf('첫째') < sec.indexOf('둘째'));
  assert.doesNotMatch(sec, /숨김|javascript:|<b>/);
  assert.match(sec, /둘째 &lt;b&gt;/);
  assert.match(sec, /<p class="staff-intro">첫 줄<br>둘째 줄<\/p>/);
  assert.equal((sec.match(/<li>/g) || []).length, 2);
  assert.match(sec, /<img src="\/images\/a\.jpg" alt="첫째 사범"/);
  assert.equal((sec.match(/staff-photo empty/g) || []).length, 1);
  // 대표사범 프로필은 그대로 유지
  assert.match(r.body, /data-cms="instructor.name"/);
  assert.match(r.body, /<cite data-cms="instructor.quote.by"[^>]*>— 차동술 대표사범<\/cite>/);
});

test('태권도 정보: 글이 없으면 안내 문구, 공개 글만 최신순, 비공개·없는 글은 404, 입력은 안전하게', async () => {
  const none = await renderWith(() => {}, 'page=info');
  assert.equal(none.status, 200);
  assert.match(none.body, /아직 등록된 태권도 정보가 없습니다/);
  assert.match(none.body, /<a href="info\.html" class="active">태권도 정보<\/a>/);
  const data = d => {
    d.info = [
      { id: 'i1', slug: '20261201-aaaa', title: '오래된 <b>안내', category: '심사 안내', published_on: '2026-11-01', excerpt: '요약', cover_url: '', cover_alt: '', body_html: '<p>본문</p><script>alert(1)</script>', is_published: true, sort: 0 },
      { id: 'i2', slug: '20261202-bbbb', title: '최신 소식', category: '태권도 정보', published_on: '2026-12-02', excerpt: '', cover_url: '/images/a.jpg', cover_alt: '대표', body_html: '<p>최신 본문</p>', is_published: true, sort: 0 },
      { id: 'i3', slug: '20261203-cccc', title: '숨긴 글', category: '', published_on: '2026-12-03', excerpt: '', cover_url: 'javascript:alert(1)', body_html: '', is_published: false, sort: 0 },
    ];
  };
  const list = await renderWith(data, 'page=info');
  const grid = list.body.split('data-cms-list="info">')[1].split('</section>')[0];
  assert.ok(grid.indexOf('최신 소식') < grid.indexOf('오래된'), '최신순');
  assert.doesNotMatch(grid, /숨긴 글|javascript:|<b>|아직 등록된/);
  assert.match(grid, /href="info-20261201-aaaa\.html"/);
  assert.match(grid, /오래된 &lt;b&gt;안내/);
  assert.match(grid, /news-card-img no-img"><span aria-hidden="true">🥋<\/span>/);
  assert.match(grid, /<img src="\/images\/a\.jpg" alt="대표"/);

  const one = await renderWith(data, 'info=20261201-aaaa');
  assert.equal(one.status, 200);
  assert.match(one.body, /<title>오래된 &lt;b&gt;안내 – 차 태권도<\/title>/);
  assert.match(one.body, /<div class="article-cat">심사 안내<\/div>/);
  assert.match(one.body, /<div class="article-meta">2026년 11월 1일 · 차 태권도<\/div>/);
  assert.match(one.body, /<p>본문<\/p>/);
  assert.doesNotMatch(one.body, /<script>alert|class="article-hero"/); // 사진이 없으면 대표 사진 자리도 없음
  assert.match(one.body, /<a href="info\.html" class="back-btn">/);
  assert.match(one.body, /<a href="info\.html" style="color:var\(--accent\)">태권도 정보<\/a>/);
  assert.equal((await renderWith(data, 'info=20261203-cccc')).status, 404);
  assert.equal((await renderWith(data, 'info=nope')).status, 404);
  assert.equal((await renderWith(data, 'info=..%2Fsecret')).status, 404);
  // 도장 소식과 섞이지 않음
  const news = await renderWith(data, 'page=news');
  assert.doesNotMatch(news.body, /최신 본문|info-2026/);
  // 페이지 문구로 소개 문구 수정
  const desc = await renderWith(d => { block(d, 'info.hero.desc').value = '새 소개'; }, 'page=info');
  assert.match(desc.body, /data-cms="info.hero.desc"[^>]*>새 소개<\/p>/);
});

test('기관 배너: 저장소에 없으면 기본 5개, 공개만 순서대로 새 탭, 모두 비공개면 영역 없음', async () => {
  const { DEFAULT_ORGS } = await import('../api/_lib/orgs.js');
  const { orgsSection } = await import('../api/_lib/lists.js');
  const def = await renderWith(() => {}, 'page=index');
  const area = html => html.split('<div data-cms-list="index-orgs">')[1].split('<div id="cha-footer-placeholder">')[0].replace(/\r\n/g, '\n');
  // 기본 배너 = index.html 원본 = 기본 목록으로 만든 화면
  assert.equal(area(def.body).trim(), `${orgsSection(DEFAULT_ORGS.map((o, i) => ({ ...o, sort: i })))}</div>`.trim());
  for (const o of DEFAULT_ORGS) assert.match(area(def.body), new RegExp(`href="${o.link_url.replace(/[./]/g, '\\$&')}" target="_blank" rel="noopener noreferrer"`));
  assert.ok(def.body.indexOf('cha-map-section') < def.body.indexOf('cha-orgs-grid'), '지도 아래 · 푸터 위');

  const r = await renderWith(d => {
    d.orgs = [
      { id: 'b', name: '둘째 <i>', link_url: 'https://b.example.org/x?a=1&b=2', image_url: '/images/logo.jpg', image_alt: '', is_published: true, sort: 1 },
      { id: 'a', name: '첫째', link_url: 'https://a.example.org', image_url: null, is_published: true, sort: 0 },
      { id: 'c', name: '숨김', link_url: 'https://c.example.org', is_published: false, sort: 2 },
      { id: 'd', name: '나쁜 주소', link_url: 'javascript:alert(1)', is_published: true, sort: 3 },
    ];
  }, 'page=index');
  const sec = area(r.body);
  assert.ok(sec.indexOf('첫째') < sec.indexOf('둘째'));
  assert.doesNotMatch(sec, /숨김|javascript:|나쁜 주소|<i>/);
  assert.match(sec, /href="https:\/\/b\.example\.org\/x\?a=1&amp;b=2" target="_blank" rel="noopener noreferrer"/);
  assert.match(sec, /<img src="\/images\/logo\.jpg" alt="둘째 &lt;i&gt;"/);
  assert.match(sec, /a\.example\.org ↗/);
  const empty = await renderWith(d => { d.orgs = [{ id: 'c', name: '숨김', link_url: 'https://c.example.org', is_published: false }]; }, 'page=index');
  assert.equal(area(empty.body), '</div>\n\n');
  const zero = await renderWith(d => { d.orgs = []; }, 'page=index');
  assert.doesNotMatch(zero.body, /class="cha-orgs"/);
  // 다른 페이지에는 영향 없음
  assert.doesNotMatch((await renderWith(d => { d.orgs = []; }, 'page=news')).body, /cha-orgs-grid/);
});

test('DB 미설정 시 원본 그대로', async () => {
  const saved = process.env.CMS_LOCAL_DATA;
  delete process.env.CMS_LOCAL_DATA;
  process.env.CMS_CONTENT_DIR = join(ROOT, '.cms', 'no-content'); // 프로젝트의 동기화된 content/ 사본도 없는 상태
  resetLocalCache();
  let body = '';
  const res = { statusCode: 200, headers: {}, setHeader(k, v) { this.headers[k] = v; }, end(b) { body = b; } };
  await handler({ url: '/api/render?page=greeting' }, res);
  process.env.CMS_LOCAL_DATA = saved;
  const { readFileSync } = await import('node:fs');
  assert.equal(body, readFileSync(join(ROOT, 'greeting.html'), 'utf8'));
  assert.equal(res.headers['X-CMS'], 'static');
});
