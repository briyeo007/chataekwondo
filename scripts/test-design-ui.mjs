// 디자인 편집 화면 실제 브라우저 시험: 로컬 테스트 저장소에서 관장님이 쓰는 흐름을 그대로 실행한다.
//   npm run test:design-ui
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';
import { chromium } from 'playwright';
import { ROOT, extractAll } from './lib/extract.mjs';

const PORT = 4500 + Math.floor(Math.random() * 90);
const SITE = `http://localhost:${PORT}`;
const WORK = join(ROOT, '.cms', `test-ui-${Date.now()}`);
const TOKEN = randomBytes(32).toString('base64url');
const ALLOW = [/^http:\/\/localhost/, /fonts\.(googleapis|gstatic)\.com/, /cdn\.jsdelivr\.net/, /unpkg\.com/];
const PASSWORD = 'Taekwondo2026';

let server; let browser; let ctx; let page; let cookie;
const problems = [];

const sync = async (method, path, body) => (await fetch(`${SITE}/api/sync/${path}`, {
  method, headers: { Authorization: `Bearer ${TOKEN}`, 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined,
})).json();
const home = async (path = '/') => (await fetch(SITE + path)).text();
const previewFrame = () => page.frames().find(f => f.url().includes('/api/admin/preview'));

/** 미리보기 iframe 이 조건을 만족할 때까지 대기 */
async function waitPreview(fn, arg) {
  await page.waitForFunction(() => !document.querySelector('.ds-frame.pending') && document.querySelectorAll('.ds-frame').length === 1 && !document.querySelector('[data-preview-state]').textContent, null, { timeout: 15000 });
  const started = Date.now();
  for (;;) {
    try {
      const f = previewFrame();
      if (f && await f.evaluate(fn, arg)) return f;
    } catch { /* 프레임 교체 중 */ }
    if (Date.now() - started > 15000) throw new Error('미리보기 조건 시간 초과');
    await page.waitForTimeout(100);
  }
}
const heroColor = () => getComputedStyle(document.querySelector('.cha-dot.is-on'), '::before').backgroundColor;
const status = () => page.locator('[data-status]').textContent();
const openDesign = async () => { await page.goto(`${SITE}/admin/?v=design`); await page.waitForSelector('.ds-frame:not(.pending)'); };
const clickConfirm = name => page.locator('.modal-actions button', { hasText: name }).click();

before(async () => {
  mkdirSync(WORK, { recursive: true });
  const env = join(WORK, 'test.env');
  writeFileSync(env, [`CMS_SITE_URL=${SITE}`, `CMS_SYNC_TOKEN=${TOKEN}`, `SESSION_SECRET=${randomBytes(32).toString('base64url')}`,
    `BACKUP_KEY=${randomBytes(32).toString('base64url')}`, `CMS_STORE_DIR=${join(WORK, 'store').replace(/\\/g, '/')}`].join('\n'));
  server = spawn(process.execPath, [join(ROOT, 'scripts', 'dev-server.mjs'), '--env', env], { env: { ...process.env, PORT: String(PORT), CMS_DOC_CACHE_MS: '0' }, stdio: ['ignore', 'pipe', 'inherit'] });
  await new Promise(r => server.stdout.on('data', d => { if (String(d).includes('http://localhost')) r(); }));
  await sync('POST', 'seed', extractAll());
  const { token } = await sync('POST', 'admin-link');
  const res = await fetch(`${SITE}/api/admin/setup`, { method: 'POST', headers: { 'X-CMS': '1', Origin: SITE, 'Content-Type': 'application/json' }, body: JSON.stringify({ token, password: PASSWORD }) });
  cookie = res.headers.get('set-cookie').split(';')[0].split('=');
  browser = await chromium.launch();
  ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await ctx.addCookies([{ name: cookie[0], value: cookie.slice(1).join('='), domain: 'localhost', path: '/api/admin', httpOnly: true, sameSite: 'Strict' }]);
  await ctx.route('**/*', r => (ALLOW.some(x => x.test(r.request().url())) ? r.continue() : r.abort()));
  page = await ctx.newPage();
  page.on('pageerror', e => problems.push(`스크립트 오류: ${e.message}`));
  page.on('console', m => { if (m.type() === 'error' && /Content Security Policy|Refused to/.test(m.text())) problems.push(`보안정책 위반: ${m.text().slice(0, 200)}`); });
});
after(async () => { await browser?.close(); server?.kill(); rmSync(WORK, { recursive: true, force: true }); });

test('기존 관리자 메뉴 유지, 디자인 편집 메뉴 추가', async () => {
  await page.goto(`${SITE}/admin/`);
  await page.waitForSelector('.sidebar a');
  const labels = (await page.locator('.sidebar a').allTextContents()).map(s => s.trim());
  for (const l of ['홈', '도장 소식', '갤러리', '페이지 문구·사진', '디자인 편집', '변경 기록', '계정 설정']) assert.ok(labels.some(x => x.endsWith(l)), l);
  for (const v of ['posts', 'gallery', 'pages', 'history', 'account']) {
    await page.goto(`${SITE}/admin/?v=${v}`);
    await page.waitForSelector('#main .page-title');
    assert.equal(await page.locator('.error-box').count(), 0, v);
  }
  await page.goto(`${SITE}/admin/?v=page&p=index`);
  await page.waitForSelector('.blocks-form');
});

test('편집 화면: 사이드바에서 열기, 코드 입력란 없음', async () => {
  await page.goto(`${SITE}/admin/`);
  await page.locator('.sidebar a[data-nav="design"]').click();
  await page.waitForSelector('.ds-frame:not(.pending)');
  assert.equal(await page.locator('[data-theme-panel] textarea').count(), 0);
  assert.equal(await page.locator('[data-theme-panel] input:not([type=color])').count(), 0);
  assert.match(await status(), /원래 디자인/);
  assert.equal(await page.locator('[data-publish]').isDisabled(), true);
});

test('미리보기는 격리됨: 관리자 권한·쿠키에 접근 불가, 폼 전송 차단', async () => {
  assert.equal(await page.locator('.ds-frame').getAttribute('sandbox'), 'allow-scripts');
  const f = previewFrame();
  assert.equal(await f.evaluate(() => self.origin), 'null');
  assert.equal(await f.evaluate(() => { try { return document.cookie; } catch { return 'blocked'; } }), 'blocked');
  assert.equal(await f.evaluate(() => fetch('/api/admin/me').then(r => r.status, () => 'blocked')), 'blocked');
  // 재생되지 않는 영상은 대표 사진으로 표시
  assert.match(await f.evaluate(() => document.querySelector('.cha-slide').style.background), /i\.ytimg\.com\/vi\/kugTDSEbQBs/);
});

test('PC·태블릿·모바일 미리보기: 실제 화면 폭으로 그려짐', async () => {
  const widths = { pc: 1280, tablet: 820, mobile: 390 };
  for (const [d, w] of Object.entries(widths)) {
    await page.locator(`[data-device="${d}"]`).click();
    await page.waitForTimeout(150);
    const f = previewFrame();
    assert.equal(await f.evaluate(() => window.innerWidth), w, d);
    const box = await page.locator('[data-device-box]').boundingBox();
    const stage = await page.locator('[data-stage]').boundingBox();
    assert.ok(box.width <= stage.width && box.height <= stage.height, `${d} 화면이 영역 안에 들어감`);
  }
  await page.locator('[data-device="mobile"]').click();
  assert.equal(await previewFrame().evaluate(() => matchMedia('(max-width: 768px)').matches), true);
  await page.locator('[data-device="pc"]').click();
});

test('색상을 바꾸면 미리보기에 바로 반영, 홈페이지·임시 저장은 그대로', async () => {
  const before = await home();
  await page.locator('[data-color="accent"]').fill('#00aa11');
  await waitPreview(fn => fn, true);
  await waitPreview(new Function('return getComputedStyle(document.querySelector(".cha-dot.is-on"), "::before").backgroundColor === "rgb(0, 170, 17)"'));
  assert.match(await status(), /저장하지 않은 변경/);
  assert.equal(await home(), before);
  assert.equal((await (await page.request.get(`${SITE}/api/admin/design`)).json()).draft, null);
});

test('글꼴·버튼·여백 선택, 색상 조합, 낮은 대비 경고', async () => {
  await page.locator('[data-font="heading"]').selectOption('nanum-gothic');
  await page.locator('[data-path="button.shape"] button[data-v="square"]').click();
  await page.locator('[data-path="spacing"] button[data-v="wide"]').click();
  await waitPreview(new Function('return getComputedStyle(document.querySelector(".cha-btn")).borderRadius === "4px" && getComputedStyle(document.querySelector("h1")).fontFamily.includes("Nanum Gothic")'));
  await page.locator('[data-color="dark"]').fill('#ffffff');
  assert.equal(await page.locator('[data-warn]').isVisible(), true);
  await page.locator('[data-palette="1"]').click();
  assert.equal(await page.locator('[data-warn]').isVisible(), false);
  assert.equal(await page.locator('[data-color="dark"]').inputValue(), '#12306b');
  await page.locator('[data-palette="0"]').click();
  await page.locator('[data-color="accent"]').fill('#00aa11');
  await waitPreview(new Function('return getComputedStyle(document.querySelector(".cha-dot.is-on"), "::before").backgroundColor === "rgb(0, 170, 17)"'));
});

test('미리보기 안의 링크를 눌러도 미리보기 안에서 이동', async () => {
  const f = previewFrame();
  await f.evaluate(() => document.querySelector('.cha-nav-links a[href="gallery.html"]').click());
  await waitPreview(new Function('return location.search.includes("page=gallery") && !!document.querySelector(".cha-nav-links")'));
  assert.equal(page.url(), `${SITE}/admin/?v=design`);
  assert.equal(await page.locator('[data-page]').inputValue(), 'page=gallery');
  await page.locator('[data-page]').selectOption('page=index');
  await waitPreview(new Function('return location.search.includes("page=index")'));
});

test('저장하지 않고 나가면 확인 창, 취소하면 남음', async () => {
  await page.locator('.sidebar a[data-nav="posts"]').click();
  await page.waitForSelector('.modal');
  await clickConfirm('취소');
  assert.ok(page.url().includes('v=design'));
  assert.equal(await page.locator('[data-theme-panel]').count(), 1);
});

test('임시 저장: 새로고침해도 유지, 홈페이지는 그대로', async () => {
  await page.locator('[data-save]').click();
  await page.waitForFunction(() => /임시 저장됨/.test(document.querySelector('[data-status]').textContent));
  assert.doesNotMatch(await home(), /00aa11/);
  await openDesign();
  assert.equal(await page.locator('[data-color="accent"]').inputValue(), '#00aa11');
  assert.match(await status(), /아직 게시 전/);
  await waitPreview(new Function('return getComputedStyle(document.querySelector(".cha-dot.is-on"), "::before").backgroundColor === "rgb(0, 170, 17)"'));
  assert.doesNotMatch(await home(), /00aa11/);
});

test('게시: 확인 후 홈페이지 전체 반영, 메뉴 구조·링크 유지', async () => {
  const navOf = h => [...h.match(/id="navLinks"[\s\S]*?<\/button>/)[0].matchAll(/<a href="([^"]+)"[^>]*>([^<]+)</g)].map(m => `${m[1]}=${m[2].trim()}`);
  const pages = ['/', '/contact.html', '/post-kbs.html'];
  const before = await Promise.all(pages.map(async p => navOf(await home(p))));
  await page.locator('[data-publish]').click();
  await clickConfirm('게시하기');
  await page.waitForFunction(() => /홈페이지에 게시됨/.test(document.querySelector('[data-status]').textContent));
  for (const p of ['/', '/greeting.html', '/register.html', '/post-kbs.html']) assert.match(await home(p), /00aa11/, p);
  assert.deepEqual(await Promise.all(pages.map(async p => navOf(await home(p)))), before);
  assert.equal(await page.locator('[data-publish]').isDisabled(), true);
});

test('이전 디자인: 불러와도 게시 전에는 홈페이지 유지, 게시하면 원래 디자인으로 복귀', async () => {
  await page.locator('[data-history]').click();
  await page.waitForSelector('.ds-history');
  assert.equal(await page.locator('.ds-history-row').count(), 2);
  assert.match(await page.locator('.ds-history').textContent(), /현재 홈페이지/);
  await page.locator('[data-load="original"]').click();
  await page.waitForFunction(() => /아직 게시 전/.test(document.querySelector('[data-status]').textContent));
  assert.equal(await page.locator('[data-color="accent"]').inputValue(), '#fcaf3b');
  await waitPreview(new Function('return getComputedStyle(document.querySelector(".cha-dot.is-on"), "::before").backgroundColor === "rgb(252, 175, 59)"'));
  assert.match(await home(), /00aa11/);
  await page.locator('[data-publish]').click();
  await clickConfirm('게시하기');
  await page.waitForFunction(() => /홈페이지에 게시됨/.test(document.querySelector('[data-status]').textContent));
  const h = await home();
  assert.doesNotMatch(h, /00aa11/);
  assert.doesNotMatch(h, /id="cms-design"/);
});

test('변경 취소: 마지막 저장 상태로 복귀', async () => {
  await page.locator('[data-color="accent"]').fill('#123456');
  await page.locator('[data-cancel]').click();
  await clickConfirm('되돌리기');
  await page.waitForFunction(() => document.querySelector('[data-color="accent"]').value === '#fcaf3b');
  assert.equal(await page.locator('[data-save]').isDisabled(), true);
});

test('휴대폰으로 열어도 편집 화면이 가로로 넘치지 않음', async () => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openDesign();
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
  await page.locator('[data-device="mobile"]').click();
  assert.equal(await previewFrame().evaluate(() => window.innerWidth), 390);
  await page.setViewportSize({ width: 1440, height: 900 });
});

/* ── 메인 페이지 섹션 ─────────────────────────────────────── */
const openSections = async () => { await openDesign(); await page.locator('[data-tab="sections"]').click(); await page.waitForSelector('.sec-row'); };
const rowIds = () => page.locator('.sec-row').evaluateAll(rows => rows.map(r => r.dataset.id));
const settle = async () => {
  await page.waitForTimeout(450);
  await page.waitForFunction(() => !document.querySelector('.ds-frame.pending') && document.querySelectorAll('.ds-frame').length === 1 && !document.querySelector('[data-preview-state]').textContent, null, { timeout: 15000 });
};
/** 미리보기 안의 섹션 표시 순서 */
const previewOrder = () => previewFrame().evaluate(() => {
  const find = { join: '[data-cms="index.join.title"]', cta: '[data-cms="index.cta.title"]', program1: '[data-cms="index.program1.title"]', program2: '[data-cms="index.program2.title"]' };
  return Object.fromEntries(Object.entries(find).map(([k, s]) => [k, Math.round(document.querySelector(s).getBoundingClientRect().top + scrollY)]));
});
async function dragRow(fromIndex, toIndex) {
  const handles = page.locator('.sec-row [data-handle]');
  const from = await handles.nth(fromIndex).boundingBox();
  const to = await page.locator('.sec-row').nth(toIndex).boundingBox();
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(from.x + 10, (from.y + to.y + to.height) / 2, { steps: 4 });
  await page.mouse.move(from.x + 10, to.y + to.height - 2, { steps: 4 });
  await page.mouse.up();
}
const publish = async () => {
  await page.locator('[data-publish]').click();
  await clickConfirm('게시하기');
  await page.waitForFunction(() => /홈페이지에 게시됨/.test(document.querySelector('[data-status]').textContent));
};

test('섹션: 드래그로 순서 변경 → 미리보기 반영, 게시 전 홈페이지 유지', async () => {
  await openSections();
  const before = await rowIds();
  assert.deepEqual(before, ['hero', 'join', 'features', 'stats', 'cta', 'news', 'program1', 'program2', 'program3', 'map']);
  await dragRow(1, 4);
  const after = await rowIds();
  assert.equal(after.indexOf('join'), 4, after.join());
  await settle();
  const o = await previewOrder();
  assert.ok(o.cta < o.join, JSON.stringify(o));
  const h = await home();
  assert.ok(h.indexOf('index.join.title') < h.indexOf('index.cta.title'));
});

test('섹션: 위아래 버튼, 숨기기·다시 표시, 삭제·복구', async () => {
  await page.locator('.sec-row[data-id="program2"] [data-up]').click();
  let ids = await rowIds();
  assert.ok(ids.indexOf('program2') < ids.indexOf('program1'));
  await page.locator('.sec-row[data-id="program2"] [data-down]').click();

  await page.locator('.sec-row[data-id="features"] [data-select]').click();
  await page.locator('.sec-row[data-id="features"] [data-toggle]').click();
  await settle();
  assert.equal(await previewFrame().evaluate(() => getComputedStyle(document.querySelector('[data-cms="index.feature1.title"]').closest('section')).display), 'none');
  assert.match(await page.locator('.sec-row[data-id="features"]').textContent(), /숨김/);
  await page.locator('.sec-row[data-id="features"] [data-toggle]').click();
  await settle();
  assert.notEqual(await previewFrame().evaluate(() => getComputedStyle(document.querySelector('[data-cms="index.feature1.title"]').closest('section')).display), 'none');

  await page.locator('.sec-row[data-id="news"] [data-select]').click();
  await page.locator('.sec-row[data-id="news"] [data-delete]').click();
  await clickConfirm('삭제');
  assert.equal(await page.locator('.sec-row[data-id="news"]').count(), 0);
  await page.waitForSelector('[data-restore="news"]');
  await settle();
  assert.equal(await previewFrame().evaluate(() => getComputedStyle(document.querySelector('[data-cms-list="index-news"]').closest('section')).display), 'none');
  await page.locator('[data-restore="news"]').click();
  ids = await rowIds();
  assert.equal(ids.indexOf('news'), 5, ids.join());
  assert.equal(await page.locator('[data-restore]').count(), 0);
});

test('섹션: 사진·글 위치와 크기·정렬 변경, 미리보기 반영', async () => {
  await page.locator('.sec-row[data-id="program1"] [data-select]').click();
  const row = page.locator('.sec-row[data-id="program1"]');
  await row.locator('[data-option="imagePosition"] button[data-v="right"]').click();
  await row.locator('[data-option="imageWidth"] button[data-v="30"]').click();
  await row.locator('[data-option="textAlign"] button[data-v="center"]').click();
  await row.locator('[data-option="textSize"] button[data-v="large"]').click();
  await row.locator('[data-option="spacing"] button[data-v="wide"]').click();
  await row.locator('[data-bg-mode] button[data-v="color"]').click();
  await row.locator('[data-bg-color]').fill('#fff3e0');
  await settle();
  const m = await previewFrame().evaluate(() => {
    const s = document.querySelector('[data-cha-section="program1"]');
    const box = s.querySelector(':scope > div');
    const img = box.querySelector('img');
    const text = box.querySelector(':scope > div');
    const r = e => e.getBoundingClientRect();
    return { dir: getComputedStyle(box).flexDirection, imgRight: r(img).left > r(text).left, ratio: r(img).width / r(box).width, align: getComputedStyle(text).textAlign, h2: parseFloat(getComputedStyle(text.querySelector('h2')).fontSize), bg: getComputedStyle(s).backgroundColor, pad: getComputedStyle(s).paddingTop };
  });
  assert.equal(m.dir, 'row-reverse');
  assert.ok(m.imgRight);
  assert.ok(Math.abs(m.ratio - 0.3) < 0.02, String(m.ratio));
  assert.equal(m.align, 'center');
  assert.ok(m.h2 > 30, String(m.h2));
  assert.equal(m.bg, 'rgb(255, 243, 224)');
  assert.equal(m.pad, '72px');
  // 모바일은 항상 세로 배치
  await page.locator('[data-device="mobile"]').click();
  await page.waitForTimeout(200);
  const mobile = await previewFrame().evaluate(() => {
    const box = document.querySelector('[data-cha-section="program1"] > div');
    return { dir: getComputedStyle(box).flexDirection, over: document.documentElement.scrollWidth - innerWidth, imgW: Math.round(box.querySelector('img').getBoundingClientRect().width), boxW: Math.round(box.getBoundingClientRect().width) };
  });
  assert.equal(mobile.dir, 'column');
  assert.ok(mobile.over <= 0);
  assert.ok(Math.abs(mobile.imgW - mobile.boxW) <= 1);
  await page.locator('[data-device="pc"]').click();
});

test('섹션 추가: 틀 선택, 글·사진·버튼 입력, 삭제 (코드 입력 없음)', async () => {
  await page.locator('.sec-row[data-id="join"] [data-select]').click();
  const count = (await rowIds()).length;
  const joinAt = (await rowIds()).indexOf('join');
  await page.locator('[data-add]').click();
  await page.locator('[data-template="cta"]').click();
  await page.waitForSelector('.sec-row.open [data-field="title"]');
  const ids = await rowIds();
  assert.equal(ids.length, count + 1);
  assert.match(ids[joinAt + 1], /^a[0-9a-f]{8}$/);
  const row = page.locator('.sec-row.open');
  await row.locator('[data-field="title"]').fill('<b>겨울 특강 안내</b>');
  await row.locator('[data-field="body"]').fill('12월 한정\n모집합니다');
  await row.locator('[data-field="buttonLabel"]').fill('전화 상담');
  await row.locator('[data-button-href]').selectOption('tel:01031809209');
  assert.equal(await row.locator('input[type=url]').count(), 0);
  await settle();
  const info = await previewFrame().evaluate(id => {
    const s = document.querySelector(`[data-cha-section="${id}"]`);
    return { h2: s.querySelector('h2').textContent, inner: s.querySelector('h2').children.length, br: !!s.querySelector('p br'), href: s.querySelector('a').getAttribute('href'), label: s.querySelector('a').textContent };
  }, ids[joinAt + 1]);
  assert.deepEqual(info, { h2: '<b>겨울 특강 안내</b>', inner: 0, br: true, href: 'tel:01031809209', label: '전화 상담' });

  await page.locator('[data-add]').click();
  await page.locator('[data-template="imageText"]').click();
  await page.waitForSelector('.sec-row.open [data-pick-image]');
  await page.locator('.sec-row.open [data-delete]').click();
  await clickConfirm('삭제');
  assert.equal((await rowIds()).length, count + 1);
});

test('섹션: 사진 올려서 추가 섹션에 넣기', async () => {
  await page.locator('[data-add]').click();
  await page.locator('[data-template="imageText"]').click();
  await page.waitForSelector('.sec-row.open [data-pick-image]');
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAoAAAAKCAYAAACNMs+9AAAAFUlEQVR42mP8z8BQz0AEYBxVSF+FABJADveWkH6oAAAAAElFTkSuQmCC', 'base64');
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.locator('.sec-row.open [data-pick-image]').click()]);
  await chooser.setFiles({ name: 'photo.png', mimeType: 'image/png', buffer: png });
  await page.waitForSelector('.sec-row.open .sec-photo img');
  await settle();
  const loaded = await previewFrame().evaluate(async () => {
    const img = [...document.querySelectorAll('[data-cha-section] img')].find(i => i.src.includes('/cms-media/pages/'));
    if (!img) return false;
    img.loading = 'eager';
    await img.decode();
    return img.naturalWidth > 0;
  });
  assert.equal(loaded, true);
});

test('섹션 게시: 홈페이지 반영, 태블릿·모바일 가로 넘침 없음, 새로고침 후 유지', async () => {
  await publish();
  const h = await home();
  assert.match(h, /&lt;b&gt;겨울 특강 안내&lt;\/b&gt;/);
  assert.ok(h.indexOf('index.cta.title') < h.indexOf('index.join.title'));
  const check = await browser.newContext();
  for (const [width, height] of [[1280, 900], [820, 1100], [390, 844], [320, 640]]) {
    const p = await check.newPage();
    await p.setViewportSize({ width, height });
    await p.route('**/*', r => (ALLOW.some(x => x.test(r.request().url())) ? r.continue() : r.abort()));
    await p.goto(`${SITE}/`, { waitUntil: 'load' });
    await p.waitForTimeout(300);
    assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${width}px 가로 넘침`);
    await p.close();
  }
  await check.close();
  const ids = await rowIds();
  await openSections();
  assert.deepEqual(await rowIds(), ids);
  assert.equal(await page.locator('[data-publish]').isDisabled(), true);
});

test('섹션: 미리보기에서 섹션을 누르면 왼쪽 목록에서 선택', async () => {
  await settle();
  await previewFrame().evaluate(() => document.querySelector('.cha-stats').click());
  await page.waitForSelector('.sec-row.open[data-id="stats"]');
});

test('섹션: 태블릿·모바일 폭 관리자 화면에서도 조작 가능', async () => {
  for (const [width, height] of [[820, 1100], [390, 844]]) {
    await page.setViewportSize({ width, height });
    await openSections();
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), `${width}px 관리자 가로 넘침`);
    const before = await rowIds();
    await page.locator('.sec-row').nth(2).scrollIntoViewIfNeeded();
    await dragRow(2, 3);
    const after = await rowIds();
    assert.equal(after[3], before[2], `${width}px 드래그`);
    await page.locator('[data-cancel]').click();
    await clickConfirm('되돌리기');
    await page.waitForFunction(() => document.querySelector('[data-save]').disabled);
    assert.deepEqual(await rowIds(), before);
  }
  await page.setViewportSize({ width: 1440, height: 900 });
});

test('섹션: 변경 취소·이전 디자인 불러오기 후 목록도 함께 복귀, 원래 디자인 복구', async () => {
  await openSections();
  await page.locator('[data-history]').click();
  await page.waitForSelector('.ds-history');
  await page.locator('[data-load="original"]').click();
  await page.waitForFunction(() => /아직 게시 전/.test(document.querySelector('[data-status]').textContent));
  assert.deepEqual(await rowIds(), ['hero', 'join', 'features', 'stats', 'cta', 'news', 'program1', 'program2', 'program3', 'map']);
  await publish();
  const h = await home();
  assert.doesNotMatch(h, /겨울 특강/);
  assert.doesNotMatch(h, /id="cms-design"/);
});

/* ── 메뉴 관리 ─────────────────────────────────────── */
const openMenus = async () => { await openDesign(); await page.locator('[data-tab="menu"]').click(); await page.waitForSelector('.menu-row'); };
const topIds = () => page.locator('[data-list="top"] > .menu-row').evaluateAll(rows => rows.map(r => r.dataset.id));
const childIds = () => page.locator('[data-list="children"] > .menu-row').evaluateAll(rows => rows.map(r => r.dataset.id));
const navLabels = () => [...document.querySelectorAll('#navLinks > a, #navLinks > .cha-nav-dropdown > span')].map(e => e.textContent.trim());
const liveNav = html => html.match(/id="navLinks"[\s\S]*?<\/button>/)[0];
async function dragMenu(selector, fromIndex, toIndex) {
  const rows = page.locator(selector);
  await rows.nth(fromIndex).locator('[data-handle]').first().scrollIntoViewIfNeeded();
  const from = await rows.nth(fromIndex).locator('[data-handle]').first().boundingBox();
  const to = await rows.nth(toIndex).boundingBox();
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(from.x + 10, to.y + 20, { steps: 4 });
  await page.mouse.move(from.x + 10, to.y + 42, { steps: 4 });
  await page.mouse.up();
}

test('메뉴: 탭을 열면 3가지 구성이 그대로 표시되고 주소는 수정 불가', async () => {
  await openMenus();
  assert.equal(await page.locator('[data-variant]').count(), 3);
  assert.deepEqual(await topIds(), ['index', 'about', 'gallery', 'contact', 'news', 'info', 'register-adult']);
  assert.deepEqual(await childIds(), ['instructor', 'greeting', 'philosophy', 'facility']);
  assert.equal(await page.locator('[data-menu] input:not([data-label])').count(), 0);
  assert.equal(await page.locator('[data-menu] textarea').count(), 0);
  assert.match(await page.locator('.menu-row[data-id="gallery"] .menu-link').first().textContent(), /gallery\.html/);
  await page.locator('[data-variant="legacy"]').click();
  await waitPreview(() => /directions\.html/.test(document.getElementById('navLinks').innerHTML));
  assert.deepEqual(await topIds(), ['index', 'about', 'news', 'info', 'register-adult']);
  await page.locator('[data-variant="register"]').click();
  await waitPreview(() => /href="register\.html"/.test(document.getElementById('navLinks').innerHTML));
  await page.locator('[data-variant="main"]').click();
  await waitPreview(() => /href="register-adult\.html"/.test(document.getElementById('navLinks').innerHTML));
});

test('메뉴: 이름·표시·드래그·위아래 버튼 → 미리보기 반영, 게시 전 홈페이지 유지', async () => {
  await page.locator('.menu-row[data-id="gallery"] [data-label]').first().fill('사진<첩>');
  assert.equal(await page.locator('.menu-row[data-id="gallery"] [data-label]').first().inputValue(), '사진첩');
  await page.locator('.menu-row[data-id="contact"] [data-toggle]').first().click();
  await page.locator('.menu-row[data-id="news"] [data-up]').first().click();
  await dragMenu('[data-list="top"] > .menu-row', 0, 1);
  await dragMenu('[data-list="children"] > .menu-row', 0, 1);
  assert.deepEqual(await topIds(), ['about', 'index', 'gallery', 'news', 'contact', 'info', 'register-adult']);
  assert.deepEqual(await childIds(), ['greeting', 'instructor', 'philosophy', 'facility']);
  await waitPreview(() => /사진첩/.test(document.getElementById('navLinks').textContent));
  await settle();
  const labels = await previewFrame().evaluate(navLabels);
  assert.deepEqual(labels, ['도장 소개', 'HOME', '사진첩', '도장 소식', '태권도 정보', '가입 신청']);
  const h = await home();
  assert.doesNotMatch(liveNav(h), /사진첩/);
  assert.match(liveNav(h), /contact\.html/);
});

test('메뉴: 마지막 항목은 숨길 수 없고, 비운 이름은 원래 이름으로 표시', async () => {
  for (const k of ['greeting', 'instructor', 'philosophy']) await page.locator(`.menu-row[data-id="${k}"] [data-toggle]`).click();
  assert.equal(await page.locator('.menu-row[data-id="facility"] [data-toggle]').getAttribute('aria-pressed'), 'true');
  await page.locator('.menu-row[data-id="facility"] [data-toggle]').click();
  await page.waitForSelector('.toast');
  assert.equal(await page.locator('.menu-row[data-id="facility"] [data-toggle]').getAttribute('aria-pressed'), 'true');
  for (const k of ['greeting', 'instructor', 'philosophy']) await page.locator(`.menu-row[data-id="${k}"] [data-toggle]`).click();
  await page.locator('.menu-row[data-id="news"] [data-label]').first().fill('소식');
  await page.locator('.menu-row[data-id="news"] [data-label]').first().fill('');
  await settle();
  assert.ok((await previewFrame().evaluate(navLabels)).includes('도장 소식'));
});

test('메뉴: 구성별로 따로 저장되고, 임시 저장·새로 열기 후 유지', async () => {
  await page.locator('[data-variant="legacy"]').click();
  await page.locator('.menu-row[data-id="news"] [data-label]').first().fill('옛 소식');
  await page.locator('[data-save]').click();
  await page.waitForFunction(() => /아직 게시 전/.test(document.querySelector('[data-status]').textContent));
  await openMenus();
  assert.deepEqual(await topIds(), ['about', 'index', 'gallery', 'news', 'contact', 'info', 'register-adult']);
  assert.equal(await page.locator('.menu-row[data-id="gallery"] [data-label]').first().inputValue(), '사진첩');
  await page.locator('[data-variant="register"]').click();
  assert.deepEqual(await topIds(), ['index', 'about', 'gallery', 'contact', 'news', 'info', 'register']);
  assert.equal(await page.locator('.menu-row[data-id="gallery"] [data-label]').first().inputValue(), '갤러리');
  await page.locator('[data-variant="legacy"]').click();
  assert.equal(await page.locator('.menu-row[data-id="news"] [data-label]').first().inputValue(), '옛 소식');
});

test('메뉴: 게시하면 구성별 페이지에 반영, 다른 구성·연결 주소는 유지', async () => {
  await publish();
  const main = liveNav(await home('/news.html'));
  assert.match(main, /<a href="gallery\.html">사진첩<\/a>/);
  assert.doesNotMatch(main, /contact\.html/);
  assert.ok(main.indexOf('cha-nav-dropdown') < main.indexOf('href="index.html"'));
  const reg = liveNav(await home('/gallery.html'));
  assert.match(reg, /갤러리<\/a>/);
  assert.match(reg, /href="contact\.html"/);
  assert.ok(reg.indexOf('href="index.html"') < reg.indexOf('cha-nav-dropdown'));
  const legacy = liveNav(await home('/post-kbs.html'));
  assert.match(legacy, /<a href="news\.html"[^>]*>옛 소식<\/a>/);
  assert.match(legacy, /href="directions\.html"/);
});

test('메뉴: PC·태블릿·모바일에서 표시, 펼침 메뉴와 숨긴 페이지 직접 접속 정상', async () => {
  const check = await browser.newContext();
  for (const [width, height] of [[1280, 900], [1024, 768], [821, 1100], [820, 1100], [390, 844], [320, 640]]) {
    const p = await check.newPage();
    await p.setViewportSize({ width, height });
    await p.route('**/*', r => (ALLOW.some(x => x.test(r.request().url())) ? r.continue() : r.abort()));
    await p.goto(`${SITE}/news.html`, { waitUntil: 'load' });
    if (width <= 820) {
      await p.locator('.cha-hamburger').click();
      await p.locator('#navLinks .cha-nav-dropdown > span').click();
    } else await p.locator('#navLinks .cha-nav-dropdown').hover();
    await p.locator('.cha-dropdown a').first().waitFor({ state: 'visible' });
    const r = await p.evaluate(() => ({
      over: document.documentElement.scrollWidth - innerWidth,
      out: [...document.querySelectorAll('#navLinks a, #navLinks span')].filter(e => { const b = e.getBoundingClientRect(); return b.width && (b.left < -1 || b.right > innerWidth + 1); }).length,
    }));
    assert.deepEqual(r, { over: 0, out: 0 }, `${width}px`);
    await p.close();
  }
  await check.close();
  assert.equal((await fetch(`${SITE}/contact.html`)).status, 200);
});

test('메뉴: 변경 취소, 이 구성만 원래대로, 이전 디자인 복구', async () => {
  await openMenus();
  await page.locator('.menu-row[data-id="news"] [data-label]').first().fill('임시');
  await page.locator('[data-cancel]').click();
  await clickConfirm('되돌리기');
  await page.waitForFunction(() => document.querySelector('[data-save]').disabled);
  assert.equal(await page.locator('.menu-row[data-id="news"] [data-label]').first().inputValue(), '도장 소식');
  await page.locator('[data-reset-variant]').click();
  await clickConfirm('되돌리기');
  await page.waitForSelector('[data-reset-variant]:disabled');
  assert.deepEqual(await topIds(), ['index', 'about', 'gallery', 'contact', 'news', 'info', 'register-adult']);
  await page.locator('[data-variant="legacy"]').click();
  assert.equal(await page.locator('.menu-row[data-id="news"] [data-label]').first().inputValue(), '옛 소식');
  await publish();
  assert.doesNotMatch(liveNav(await home('/news.html')), /사진첩/);
  assert.match(liveNav(await home('/post-kbs.html')), /옛 소식/);
  // 바로 전 게시본(사진첩 메뉴)으로 복구
  await page.locator('[data-history]').click();
  await page.waitForSelector('.ds-history');
  await page.locator('[data-load]').nth(2).click();
  await page.waitForFunction(() => /아직 게시 전/.test(document.querySelector('[data-status]').textContent));
  await page.locator('[data-variant="main"]').click();
  assert.equal(await page.locator('.menu-row[data-id="gallery"] [data-label]').first().inputValue(), '사진첩');
  await publish();
  assert.match(liveNav(await home('/news.html')), /사진첩/);
  // 처음 상태로
  await page.locator('[data-history]').click();
  await page.waitForSelector('.ds-history');
  await page.locator('[data-load="original"]').click();
  await page.waitForFunction(() => /아직 게시 전/.test(document.querySelector('[data-status]').textContent));
  await publish();
  assert.doesNotMatch(await home('/news.html'), /cms-design-menu/);
});

test('메뉴: 태블릿·모바일 폭 관리자 화면에서도 조작 가능', async () => {
  for (const [width, height] of [[820, 1100], [390, 844]]) {
    await page.setViewportSize({ width, height });
    await openMenus();
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), `${width}px 관리자 가로 넘침`);
    await page.locator('[data-list="top"] > .menu-row').nth(2).scrollIntoViewIfNeeded();
    await page.locator('.menu-row[data-id="gallery"] [data-down]').first().click();
    assert.equal((await topIds())[3], 'gallery', `${width}px 아래로`);
    await page.locator('[data-cancel]').click();
    await clickConfirm('되돌리기');
    await page.waitForFunction(() => document.querySelector('[data-save]').disabled);
  }
  await page.setViewportSize({ width: 1440, height: 900 });
});

test('전 과정에서 스크립트 오류·보안정책 위반 없음', () => {
  assert.deepEqual(problems.filter(p => !/youtube/i.test(p)), []);
});
