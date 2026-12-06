// 디자인 기능 단위 테스트: 데이터 검증, 페이지 적용, "변경 없으면 원본 그대로" 보장.
//   npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { parse } from 'parse5';
import { ROOT, CMS_PAGES, DESIGN_ONLY_PAGES, extractAll } from './lib/extract.mjs';

const dataFile = join(ROOT, '.cms', 'test-design-data.json');
mkdirSync(join(ROOT, '.cms'), { recursive: true });
process.env.CMS_LOCAL_DATA = dataFile;
delete process.env.SUPABASE_URL;

const { default: handler } = await import('../api/render.js');
const { resetLocalCache } = await import('../api/_lib/data.js');
const { validateDesign, emptyDesign, isEmptyDesign, mediaUrlsOf, MENU_VARIANTS, INDEX_SECTIONS } = await import('../api/_lib/design-schema.js');
const { applyDesign } = await import('../api/_lib/design-render.js');

const base = extractAll();
const file = f => readFileSync(join(ROOT, f), 'utf8');
const D = extra => ({ schema: 1, ...extra });
const htmlFiles = readdirSync(ROOT).filter(f => f.endsWith('.html'));

async function renderWith(design, query) {
  writeFileSync(dataFile, JSON.stringify({ ...base, ...(design === undefined ? {} : { design }) }));
  resetLocalCache();
  let body = '';
  const res = { statusCode: 200, headers: {}, setHeader(k, v) { this.headers[k] = v; }, end(b) { body = b; } };
  await handler({ url: `/api/render?${query}` }, res);
  return { status: res.statusCode, body, mode: res.headers['X-CMS'] };
}
const queries = () => [
  ...[...CMS_PAGES, ...DESIGN_ONLY_PAGES].map(p => `page=${p}`),
  ...htmlFiles.filter(f => f.startsWith('post-')).map(f => `post=${f.slice(5, -5)}`),
];

/* ── 변경이 없으면 원본 그대로 ─────────────────────────────────── */

test('디자인이 없을 때와 빈 디자인일 때 31개 파일의 출력이 한 글자도 같다', async () => {
  const qs = queries();
  assert.equal(qs.length, 31);
  for (const q of qs) {
    const none = await renderWith(undefined, q);
    const empty = await renderWith(emptyDesign(), q);
    const defaults = await renderWith(D({ theme: { colors: { accent: '#FCAF3B' }, spacing: 'original', button: { shape: 'original' } } }), q);
    assert.equal(empty.body, none.body, q);
    assert.equal(defaults.body, none.body, q);
  }
});

test('이번에 렌더링 경로로 옮긴 9개 페이지는 원본 파일과 바이트까지 같다', async () => {
  for (const p of DESIGN_ONLY_PAGES) {
    const r = await renderWith(emptyDesign(), `page=${p}`);
    assert.equal(r.status, 200);
    assert.ok(Buffer.from(r.body).equals(readFileSync(join(ROOT, `${p}.html`))), p);
  }
});

/* ── 검증: 위험한 값은 저장 거부 ───────────────────────────────── */

const bad = [
  ['HTML 주입 색상', D({ theme: { colors: { accent: '</style><script>alert(1)</script>' } } })],
  ['CSS 주입 색상', D({ theme: { colors: { accent: 'red;background:url(x)' } } })],
  ['이름 있는 색상', D({ theme: { colors: { accent: 'red' } } })],
  ['목록에 없는 글꼴', D({ theme: { fonts: { body: "x';}body{display:none" } } })],
  ['알 수 없는 항목(css)', D({ theme: { css: 'body{}' } })],
  ['최상위 알 수 없는 항목', D({ html: '<b>x</b>' })],
  ['__proto__ 항목', JSON.parse('{"schema":1,"__proto__":{"x":1}}')],
  ['메뉴 constructor', D({ menu: { main: { items: { constructor: { label: 'x' } } } } })],
  ['스키마 버전', { schema: 2 }],
  ['javascript 사진', D({ sections: { index: { items: { join: { background: { image: 'javascript:alert(1)' } } } } } })],
  ['CSS 탈출 사진', D({ sections: { index: { items: { join: { background: { image: 'https://x.co/a.jpg");}body{display:none}/*.jpg' } } } } } })],
  ['상위 경로 사진', D({ sections: { index: { items: { join: { background: { image: '/images/../secret.jpg' } } } } } })],
  ['SVG 사진', D({ sections: { index: { items: { join: { background: { image: '/images/a.svg' } } } } } })],
  ['섹션 일부만 순서', D({ sections: { index: { order: ['join', 'hero'] } } })],
  ['없는 섹션', D({ sections: { index: { items: { evil: { hidden: true } } } } })],
  ['기능 없는 설정', D({ sections: { index: { items: { hero: { background: { color: '#000000' } } } } } })],
  ['메뉴 이름 태그', D({ menu: { main: { items: { news: { label: '<img src=x onerror=alert(1)>' } } } } })],
  ['메뉴 이름 너무 김', D({ menu: { main: { items: { news: { label: 'x'.repeat(31) } } } } })],
  ['메뉴 주소 추가 시도', D({ menu: { main: { items: { news: { href: 'https://evil.example' } } } } })],
  ['메뉴 항목 누락 순서', D({ menu: { main: { order: ['index'] } } })],
  ['다른 구성의 항목', D({ menu: { legacy: { items: { gallery: { hidden: true } } } } })],
  ...[
    ['추가 섹션 없는 틀', { id: 'a12345678', type: 'script' }],
    ['추가 섹션 번호 형식', { id: 'x"><script>', type: 'text' }],
    ['추가 섹션 틀에 없는 항목', { id: 'a12345678', type: 'text', image: '/images/a.jpg' }],
    ['추가 섹션 html 항목', { id: 'a12345678', type: 'text', html: '<b>x</b>' }],
    ['추가 섹션 style 항목', { id: 'a12345678', type: 'text', style: 'color:red' }],
    ['추가 섹션 버튼 임의 주소', { id: 'a12345678', type: 'cta', buttonHref: 'javascript:alert(1)' }],
    ['추가 섹션 버튼 외부 주소', { id: 'a12345678', type: 'cta', buttonHref: 'https://evil.example' }],
    ['추가 섹션 사진 주소', { id: 'a12345678', type: 'imageText', image: 'javascript:alert(1)' }],
    ['사진 모음 7장', { id: 'a12345678', type: 'gallery', photos: Array(7).fill('/images/a.jpg') }],
    ['글자 수 초과', { id: 'a12345678', type: 'text', title: 'x'.repeat(101) }],
    ['제어 문자', { id: 'a12345678', type: 'text', title: 'a\u0000b' }],
  ].map(([n, a]) => [n, D({ sections: { index: { added: [a] } } })]),
  ['추가 섹션 번호 중복', D({ sections: { index: { added: [{ id: 'a12345678', type: 'text' }, { id: 'a12345678', type: 'cta' }] } } })],
  ['추가 섹션 11개', D({ sections: { index: { added: Array.from({ length: 11 }, (_, i) => ({ id: `a0000000${i.toString(16)}`, type: 'text' })) } } })],
  ['순서에 추가 섹션 누락', D({ sections: { index: { added: [{ id: 'a12345678', type: 'text' }], order: INDEX_SECTIONS.map(s => s.id) } } })],
  ['글자 크기 값', D({ sections: { index: { items: { join: { textSize: 'huge' } } } } })],
  ['지도에 글자 크기', D({ sections: { index: { items: { map: { textSize: 'large' } } } } })],
  ['삭제 값 형식', D({ sections: { index: { items: { join: { removed: 'yes' } } } } })],
];
for (const [name, value] of bad) {
  test(`검증 거부: ${name}`, () => {
    assert.throws(() => validateDesign(value), e => e.status === 400 && e.code === 'invalid_design');
  });
}

test('검증: 기본값은 지우고 정상 값은 남긴다', () => {
  const d = validateDesign(D({
    theme: { colors: { accent: '#FF0000', dark: '#14171c' }, fonts: { body: 'original', heading: 'nanum-gothic' }, spacing: 'wide' },
    sections: { index: { order: INDEX_SECTIONS.map(s => s.id), items: { program2: { imagePosition: 'right', textAlign: 'center' }, map: { hidden: false } } } },
    menu: { main: { items: { news: { label: '도장 소식' }, gallery: { label: '  사진첩  ' } } } },
  }));
  assert.deepEqual(d, {
    schema: 1,
    theme: { colors: { accent: '#ff0000' }, fonts: { heading: 'nanum-gothic' }, spacing: 'wide' },
    sections: { index: { items: { program2: { textAlign: 'center' } } } },
    menu: { main: { items: { gallery: { label: '사진첩' } } } },
  });
});

test('검증: 업로드되지 않은 사진 거부, 사용 중인 사진 목록', () => {
  const url = 'https://abc.supabase.co/storage/v1/object/public/cms-media/pages/2026/11/a.jpg';
  const d = D({ sections: { index: { items: { cta: { background: { image: url } } } } } });
  assert.throws(() => validateDesign(d, { mediaUrls: new Set() }), /업로드되지 않은/);
  const ok = validateDesign(d, { mediaUrls: new Set([url]) });
  assert.deepEqual(mediaUrlsOf(ok), [url]);
  assert.ok(isEmptyDesign(validateDesign(emptyDesign())));
});

/* ── 페이지 적용 ─────────────────────────────────────────────── */

test('색상: 모든 페이지의 브랜드 색을 바꾸고 다른 색은 유지', async () => {
  for (const q of queries().filter(q => q !== 'post=register-form')) {
    const { body } = await renderWith(D({ theme: { colors: { accent: '#00aa11', dark: '#fcaf3b' } } }), q);
    const styles = [...body.matchAll(/<style[^>]*>([\s\S]*?)<\/style>|style="([^"]*)"/g)].map(m => m[1] || m[2]).join('\n');
    // 두 색을 서로 맞바꿔도 한 번만 치환되어야 한다: 새 dark(#fcaf3b)만 남고 옛 #14171c 는 없어야 함
    assert.doesNotMatch(styles, /#14171c/i, q);
    if (/:root\s*\{\s*--accent/.test(styles)) assert.match(styles, /:root\s*\{\s*--accent:\s*#00aa11/, q);
    assert.match(body, /<style id="cms-design">/, q); // 페이지 구조와 상관없이 모든 페이지에 적용
  }
  const idx = await renderWith(D({ theme: { colors: { accent: '#00aa11' } } }), 'page=index');
  assert.match(idx.body, /<section style="background:#14171c;padding:64px 20px;text-align:center;margin-top:48px;">/);
  assert.match(idx.body, /\.cha-footer-unified a\{color:#00aa11!important\}/);
  assert.doesNotMatch(idx.body, /rgba\(252,\s*175,\s*59/);
});

test('글꼴·버튼·페이지 배경 CSS 생성, 추가 글꼴 불러오기', async () => {
  const { body } = await renderWith(D({ theme: { colors: { page: '#fafafa' }, fonts: { body: 'nanum-gothic', heading: 'nanum-gothic' }, button: { shape: 'square', size: 'large' } } }), 'page=greeting');
  assert.equal((body.match(/Nanum\+Gothic/g) || []).length, 1);
  assert.match(body, /<style id="cms-design">[\s\S]*body\{background:#fafafa!important\}/);
  assert.match(body, /border-radius:4px!important/);
  assert.match(body, /padding:18px 48px!important/);
  const headEnd = body.indexOf('</head>');
  assert.ok(body.indexOf('id="cms-design"') < headEnd && body.indexOf('id="cms-design"') > 0);
});

test('여백: 섹션 위아래만 비율 조정, 좌우는 유지', async () => {
  const idx = await renderWith(D({ theme: { spacing: 'compact' } }), 'page=index');
  assert.match(idx.body, /<section style="background:#f8f8f8;padding:42px 20px;text-align:center;">/);
  assert.match(idx.body, /\.cha-map-section \{ padding: 48px 20px;/);
  const news = await renderWith(D({ theme: { spacing: 'wide' } }), 'page=news');
  assert.match(news.body, /\.page-hero \{[^}]*padding: (94|104)px 24px (73|83)px/);
});

test('메인 섹션: 순서 변경 시 내용 그대로 이동, 태그 구조 유지', async () => {
  const ids = INDEX_SECTIONS.map(s => s.id);
  const order = [...ids].reverse();
  const none = await renderWith(undefined, 'page=index');
  const { body } = await renderWith(D({ sections: { index: { order } } }), 'page=index');
  const chars = s => [...s.replace(/\s/g, '')].sort().join('');
  assert.equal(chars(body), chars(none.body)); // 글자가 사라지거나 늘지 않음
  assert.ok(body.indexOf('cha-map-section"') < body.indexOf('video-container"'));
  assert.ok(body.indexOf('index.program3.title') < body.indexOf('index.program1.title'));
  assert.ok(body.indexOf('cha-map-section"') < body.indexOf('</main>')); // 지도를 옮기면 다른 섹션과 같은 영역 안으로
  assert.ok(parse(body));

  // 지도가 맨 끝이면 원래 자리 그대로 (다른 섹션이 <main> 밖으로 나가지 않음)
  const mapLast = [...ids.slice(0, -1).reverse(), 'map'];
  const kept = await renderWith(D({ sections: { index: { order: mapLast } } }), 'page=index');
  assert.ok(kept.body.indexOf('</main>') < kept.body.indexOf('<section class="cha-map-section"'));
  assert.equal(kept.body.slice(kept.body.indexOf('</main>')), none.body.slice(none.body.indexOf('</main>')));
});

test('메인 섹션: 숨김은 HTML 을 지우지 않음 (지도 스크립트 보호), 배치 설정', async () => {
  const { body } = await renderWith(D({ sections: { index: { items: {
    map: { hidden: true },
    program1: { imagePosition: 'right', imageWidth: '40', textAlign: 'center' },
    cta: { background: { color: '#123456' }, spacing: 'wide' },
    join: { textAlign: 'left' },
  } } } }), 'page=index');
  assert.match(body, /id="idx-map-gangnam"/);
  assert.match(body, /<section class="cha-map-section" data-cha-section="map">/);
  assert.match(body, /\[data-cha-section="map"\]\{display:none!important\}/);
  assert.match(body, /@media\(min-width:769px\)\{\[data-cha-section="program1"\]>div\{flex-direction:row-reverse!important\}/);
  assert.match(body, /\[data-cha-section="program1"\]>div>img\{width:40%!important/);
  assert.match(body, /@media\(max-width:768px\)\{\[data-cha-section="program1"\]>div\{flex-direction:column!important\}/);
  assert.match(body, /\[data-cha-section="cta"\]\{padding-top:83px!important;padding-bottom:83px!important\}/);
  assert.match(body, /\[data-cha-section="join"\] div\[style\*="justify-content"\]\{justify-content:flex-start!important\}/);
});

const section = (html, id) => html.match(new RegExp(`<section data-cha-section="${id}"[\\s\\S]*?</section>`))?.[0];

test('추가 섹션: 4가지 틀 생성, 입력한 글은 글자로만 표시 (XSS 방지)', async () => {
  const evil = '<script>alert(1)</script><img src=x onerror=alert(2)>"\'';
  const { body } = await renderWith(D({ sections: { index: { added: [
    { id: 'a00000001', type: 'text', title: evil, body: `줄1\n${evil}` },
    { id: 'a00000002', type: 'imageText', title: '사진 글', image: '/images/france-1.jpg', imageAlt: evil },
    { id: 'a00000003', type: 'cta', title: '안내', body: '문구', buttonLabel: '<img src=x onerror=a()>', buttonHref: 'tel:01031809209' },
    { id: 'a00000004', type: 'gallery', title: '모음', photos: ['/images/france-1.jpg', '/images/france-5.jpg'] },
  ] } } }), 'page=index');
  const added = ['a00000001', 'a00000002', 'a00000003', 'a00000004'].map(id => section(body, id));
  assert.ok(added.every(Boolean));
  const all = added.join('');
  assert.doesNotMatch(all, /<script|<img src=x/);
  assert.match(added[0], /줄1<br>&lt;script&gt;/);
  assert.match(added[1], /alt="&lt;script&gt;alert\(1\)&lt;\/script&gt;&lt;img src=x onerror=alert\(2\)&gt;&quot;/);
  assert.match(added[2], /<a href="tel:01031809209"/);
  assert.equal((added[3].match(/<img /g) || []).length, 2);
  // 기본 위치: 원래 섹션 다음, 지도 앞
  assert.ok(body.indexOf('index.program3.title') < body.indexOf('a00000001'));
  assert.ok(body.indexOf('a00000004') < body.indexOf('</main>'));
  assert.ok(body.indexOf('</main>') < body.indexOf('<section class="cha-map-section"'));
  assert.ok(parse(body));
});

test('추가 섹션: 순서·색상·배치·숨김 적용, 기존 섹션 사이에 배치', async () => {
  const ids = INDEX_SECTIONS.map(s => s.id);
  const order = [...ids.slice(0, 2), 'a00000002', ...ids.slice(2)];
  const { body } = await renderWith(D({
    theme: { colors: { accent: '#00aa11', dark: '#0b2545' } },
    sections: { index: { order, added: [{ id: 'a00000002', type: 'imageText', title: '중간', image: '/images/a.jpg', imagePosition: 'top', imageWidth: '50', textAlign: 'center', textSize: 'large', background: { color: '#eeeeee' }, spacing: 'wide' }] } },
  }), 'page=index');
  const at = body.indexOf('<section data-cha-section="a00000002"');
  assert.ok(body.indexOf('index.join.title') < at && at < body.indexOf('index.feature1.title'));
  assert.match(section(body, 'a00000002'), /color:#0b2545/); // 전체 색상이 추가 섹션에도 적용
  assert.match(body, /\[data-cha-section="a00000002"\]>div\{flex-direction:column!important\}/);
  assert.match(body, /\[data-cha-section="a00000002"\]\{padding-top:94px!important/);
  assert.match(body, /\[data-cha-section="a00000002"\] h2\{font-size:clamp\(24px,4vw,38px\)!important\}/);
  const hidden = await renderWith(D({ sections: { index: { added: [{ id: 'a00000002', type: 'text', title: '숨김', hidden: true }] } } }), 'page=index');
  assert.match(hidden.body, /\[data-cha-section="a00000002"\]\{display:none!important\}/);
});

test('섹션 삭제: 복구할 수 있게 화면에서만 제거, 빈 추가 내용은 저장 안 함', async () => {
  const { body } = await renderWith(D({ sections: { index: { items: { news: { removed: true, hidden: true } } } } }), 'page=index');
  assert.match(body, /\[data-cha-section="news"\]\{display:none!important\}/);
  assert.match(body, /data-cms-list="index-news"/);
  assert.deepEqual(validateDesign(D({ sections: { index: { added: [{ id: 'a12345678', type: 'text', title: '', body: '' }], order: [...INDEX_SECTIONS.map(s => s.id).slice(0, 9), 'a12345678', 'map'] } } })).sections.index, { added: [{ id: 'a12345678', type: 'text' }] });
  const media = 'https://abc.supabase.co/storage/v1/object/public/cms-media/pages/x.jpg';
  assert.deepEqual(mediaUrlsOf(validateDesign(D({ sections: { index: { added: [{ id: 'a12345678', type: 'gallery', photos: [media, '/images/a.jpg'] }, { id: 'a12345679', type: 'imageText', image: media }] } } }))), [media]);
});

test('메인 전용 섹션 설정은 다른 페이지에 영향 없음', async () => {
  const none = await renderWith(undefined, 'page=greeting');
  const r = await renderWith(D({ sections: { index: { order: [...INDEX_SECTIONS.map(s => s.id)].reverse(), items: { map: { hidden: true } } } } }), 'page=greeting');
  assert.equal(r.body, none.body);
});

/* ── 메뉴: 페이지별 구성·주소 유지 ─────────────────────────────── */

const navOf = html => html.match(/id="navLinks"[\s\S]*?<\/button>/)?.[0];
const expectVariant = { 'contact.html': 'register', 'gallery.html': 'register', 'instructor.html': 'register', 'register.html': 'register', 'post-kbs.html': 'legacy', 'post-water-sports.html': 'legacy', 'index.html': 'main', 'post-minami.html': 'main', 'info.html': 'main' };

test('모든 페이지의 메뉴가 알려진 3가지 구성 중 하나로 판별됨', () => {
  let seen = 0;
  for (const f of htmlFiles) {
    if (!navOf(file(f))) continue;
    seen++;
    const html = file(f);
    const before = [...navOf(html).matchAll(/href="([^"]+)"/g)].map(m => m[1]);
    const hits = Object.keys(MENU_VARIANTS).filter(name => {
      const out = applyDesign(html, 'x', D({ menu: { [name]: { items: { news: { label: '판별용' } } } } }));
      return navOf(out).includes('판별용');
    });
    assert.equal(hits.length, 1, f);
    if (expectVariant[f]) assert.equal(hits[0], expectVariant[f], f);
    const after = [...navOf(applyDesign(html, 'x', D({ menu: { [hits[0]]: { items: { news: { label: '판별용' } } } } }))).matchAll(/href="([^"]+)"/g)].map(m => m[1]);
    assert.deepEqual(after, before, f); // 주소 변경 없음
  }
  assert.equal(seen, 28); // 태권도 정보 목록(info.html) 포함
});

test('메뉴: 설정한 구성만 바뀌고 다른 구성 페이지는 그대로', () => {
  const d = D({ menu: { main: { items: { gallery: { label: '사진<첩', hidden: false }, news: { hidden: true } }, order: ['index', 'gallery', 'about', 'contact', 'news', 'register-adult'], children: ['greeting', 'instructor', 'philosophy', 'facility'] } } });
  assert.throws(() => validateDesign(d), /사용할 수 없는 문자/);
  d.menu.main.items.gallery.label = '사진 & 영상';
  const html = file('index.html');
  const nav = navOf(applyDesign(html, 'index', d));
  assert.match(nav, /<a href="gallery.html">사진 &amp; 영상<\/a>/);
  assert.doesNotMatch(nav, /href="news.html"/);
  assert.ok(nav.indexOf('gallery.html') < nav.indexOf('cha-nav-dropdown'));
  assert.ok(nav.indexOf('greeting.html') < nav.indexOf('instructor.html'));
  assert.match(nav, /<a href="index.html" class="active">HOME<\/a>/);
  assert.match(nav, /border-radius:30px;font-weight:800;">가입 신청<\/a>/);
  for (const f of ['post-kbs.html', 'contact.html', 'directions.html']) assert.equal(applyDesign(file(f), 'x', d), file(f), f);
});

test('메뉴: 모두 숨기기·긴 이름은 거부, 묶음을 숨기면 하위 메뉴 전체 숨김 허용', () => {
  const hide = keys => Object.fromEntries(keys.map(k => [k, { hidden: true }]));
  const topKeys = MENU_VARIANTS.main.top.map(x => x.key);
  const childKeys = MENU_VARIANTS.main.children.map(x => x.key);
  assert.throws(() => validateDesign(D({ menu: { main: { items: hide(topKeys) } } })), /모두 숨길 수는 없습니다/);
  assert.throws(() => validateDesign(D({ menu: { main: { items: hide(childKeys) } } })), /하위 메뉴를 모두 숨기려면/);
  assert.doesNotThrow(() => validateDesign(D({ menu: { main: { items: hide([...childKeys, 'about']) } } })));
  assert.throws(() => validateDesign(D({ menu: { main: { items: { news: { label: 'x'.repeat(16) } } } } })), /1~15자/);
  assert.doesNotThrow(() => validateDesign(D({ menu: { main: { items: { greeting: { label: 'x'.repeat(30) } } } } })));
});

test('메뉴: 이름·순서·숨김을 함께 바꿔도 모든 페이지의 연결 주소는 그대로', () => {
  const change = name => {
    const v = MENU_VARIANTS[name];
    const order = v.top.map(x => x.key).reverse();
    const children = v.children.map(x => x.key).reverse();
    const hiddenTop = v.top.find(x => x.key === 'news').key;
    const hiddenChild = v.children[1].key;
    const items = Object.fromEntries([...v.top, ...v.children].map((x, i) => [x.key, { label: `새이름${i}` }]));
    items[hiddenTop].hidden = true;
    items[hiddenChild].hidden = true;
    return { order, children, items, hidden: [`${hiddenTop}.html`, `${hiddenChild}.html`] };
  };
  const hrefs = nav => [...nav.matchAll(/href="([^"]+)"/g)].map(m => m[1]).sort();
  for (const name of Object.keys(MENU_VARIANTS)) {
    const { hidden, ...cfg } = change(name);
    const d = D({ menu: { [name]: cfg } });
    let changed = 0;
    for (const f of htmlFiles) {
      const html = file(f);
      if (!navOf(html)) continue;
      const out = applyDesign(html, 'x', d);
      if (out === html) continue;
      changed++;
      const left = [...hrefs(navOf(html))];
      for (const h of hidden) left.splice(left.indexOf(h), 1); // 숨긴 항목만 빠지고 나머지 주소는 동일
      assert.deepEqual(hrefs(navOf(out)), left, `${name} ${f}`);
      assert.doesNotMatch(navOf(out), /href="[^"]*새이름/);
    }
    assert.equal(changed, { main: 17, register: 4, legacy: 7 }[name], name);
  }
});

test('메뉴: 숨김만 바꾸면 보완 CSS 없음, 이름 변경·묶음 이동 시에만 추가', () => {
  const html = file('index.html');
  const menuStyle = d => applyDesign(html, 'index', D({ menu: { main: d } })).match(/<style id="cms-design-menu">(.*?)<\/style>/)?.[1];
  assert.equal(menuStyle({ items: { news: { hidden: true } } }), undefined);
  assert.equal(menuStyle({ order: ['about', 'index', 'gallery', 'contact', 'news', 'register-adult'] }), undefined);
  assert.match(menuStyle({ items: { news: { label: '소식' } } }), /min-width:821px.*flex-wrap:wrap/);
  assert.match(menuStyle({ order: ['index', 'gallery', 'contact', 'news', 'register-adult', 'about'] }), /right:0!important/);
  assert.equal(applyDesign(html, 'index', D({ menu: { legacy: { items: { news: { label: '소식' } } } } })), html);
});

test('디자인 적용 오류 시 원래 페이지 표시', () => {
  const html = file('greeting.html');
  assert.equal(applyDesign(html, 'greeting', { schema: 1, theme: { css: 'x' } }), html);
  assert.equal(applyDesign(html, 'greeting', null), html);
  assert.equal(applyDesign(html, 'greeting', 'nope'), html);
});
