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
const heroColor = () => getComputedStyle(document.querySelector('.cha-hero-btn.primary')).backgroundColor;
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
  assert.equal(await page.locator('.ds-panel textarea').count(), 0);
  assert.equal(await page.locator('.ds-panel input:not([type=color])').count(), 0);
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
  assert.match(await f.evaluate(() => document.querySelector('.video-container').style.background), /i\.ytimg\.com\/vi\/kugTDSEbQBs/);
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
  await waitPreview(new Function('return getComputedStyle(document.querySelector(".cha-hero-btn.primary")).backgroundColor === "rgb(0, 170, 17)"'));
  assert.match(await status(), /저장하지 않은 변경/);
  assert.equal(await home(), before);
  assert.equal((await (await page.request.get(`${SITE}/api/admin/design`)).json()).draft, null);
});

test('글꼴·버튼·여백 선택, 색상 조합, 낮은 대비 경고', async () => {
  await page.locator('[data-font="heading"]').selectOption('nanum-gothic');
  await page.locator('[data-path="button.shape"] button[data-v="square"]').click();
  await page.locator('[data-path="spacing"] button[data-v="wide"]').click();
  await waitPreview(new Function('return getComputedStyle(document.querySelector(".cha-hero-btn.primary")).borderRadius === "4px" && getComputedStyle(document.querySelector("h1")).fontFamily.includes("Nanum Gothic")'));
  await page.locator('[data-color="dark"]').fill('#ffffff');
  assert.equal(await page.locator('[data-warn]').isVisible(), true);
  await page.locator('[data-palette="1"]').click();
  assert.equal(await page.locator('[data-warn]').isVisible(), false);
  assert.equal(await page.locator('[data-color="dark"]').inputValue(), '#12306b');
  await page.locator('[data-palette="0"]').click();
  await page.locator('[data-color="accent"]').fill('#00aa11');
  await waitPreview(new Function('return getComputedStyle(document.querySelector(".cha-hero-btn.primary")).backgroundColor === "rgb(0, 170, 17)"'));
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
  assert.equal(await page.locator('.ds-panel').count(), 1);
});

test('임시 저장: 새로고침해도 유지, 홈페이지는 그대로', async () => {
  await page.locator('[data-save]').click();
  await page.waitForFunction(() => /임시 저장됨/.test(document.querySelector('[data-status]').textContent));
  assert.doesNotMatch(await home(), /00aa11/);
  await openDesign();
  assert.equal(await page.locator('[data-color="accent"]').inputValue(), '#00aa11');
  assert.match(await status(), /아직 게시 전/);
  await waitPreview(new Function('return getComputedStyle(document.querySelector(".cha-hero-btn.primary")).backgroundColor === "rgb(0, 170, 17)"'));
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
  await waitPreview(new Function('return getComputedStyle(document.querySelector(".cha-hero-btn.primary")).backgroundColor === "rgb(252, 175, 59)"'));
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

test('전 과정에서 스크립트 오류·보안정책 위반 없음', () => {
  assert.deepEqual(problems.filter(p => !/youtube/i.test(p)), []);
});
