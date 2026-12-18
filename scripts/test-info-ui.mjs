// 태권도 정보 메뉴·기관 배너 실제 브라우저 시험 (로컬 테스트 저장소, 운영 데이터와 무관)
//   npm run test:info-ui
// 시험용 글 제목은 모두 "시험 정보 N", 시험 기관은 "시험 기관" 이며 시험이 끝나면 저장소째 지운다.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';
import { chromium } from 'playwright';
import { ROOT, extractAll } from './lib/extract.mjs';
import { DEFAULT_ORGS } from '../api/_lib/orgs.js';

const PORT = 4700 + Math.floor(Math.random() * 90);
const SITE = `http://localhost:${PORT}`;
const WORK = join(ROOT, '.cms', `test-ui-info-${Date.now()}`);
const TOKEN = randomBytes(32).toString('base64url');
const ALLOW = [/^http:\/\/localhost/, /fonts\.(googleapis|gstatic)\.com/, /cdn\.jsdelivr\.net/, /unpkg\.com/];
const PASSWORD = 'Taekwondo2026';
const SHOTS = join(ROOT, '.cms', 'visual', 'info');

let server; let browser; let ctx; let page; let cookie;
const problems = [];

const sync = async (method, path, body) => (await fetch(`${SITE}/api/sync/${path}`, {
  method, headers: { Authorization: `Bearer ${TOKEN}`, 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined,
})).json();
const adminApi = async (method, path, body) => (await fetch(`${SITE}/api/admin/${path}`, {
  method, headers: { 'X-CMS': '1', Origin: SITE, Cookie: cookie.join('='), 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined,
})).json();
const modalBtn = name => page.locator('.modal-actions button', { hasText: name });
const orgNames = async () => (await page.locator('.org-row .staff-info b').allTextContents()).map(s => s.trim());
const jpeg = () => page.evaluate(() => { const c = document.createElement('canvas'); c.width = 600; c.height = 300; const g = c.getContext('2d'); g.fillStyle = '#12306b'; g.fillRect(0, 0, 600, 300); g.fillStyle = '#fcaf3b'; g.fillRect(150, 100, 300, 100); return c.toDataURL('image/jpeg', 0.8).split(',')[1]; });

before(async () => {
  mkdirSync(WORK, { recursive: true });
  mkdirSync(SHOTS, { recursive: true });
  const env = join(WORK, 'test.env');
  writeFileSync(env, [`CMS_SITE_URL=${SITE}`, `CMS_SYNC_TOKEN=${TOKEN}`, `SESSION_SECRET=${randomBytes(32).toString('base64url')}`,
    `BACKUP_KEY=${randomBytes(32).toString('base64url')}`, `CMS_STORE_DIR=${join(WORK, 'store').replace(/\\/g, '/')}`].join('\n'));
  server = spawn(process.execPath, [join(ROOT, 'scripts', 'dev-server.mjs'), '--env', env], { env: { ...process.env, PORT: String(PORT), CMS_DOC_CACHE_MS: '0' }, stdio: ['ignore', 'pipe', 'inherit'] });
  await new Promise(r => server.stdout.on('data', d => { if (String(d).includes('http://localhost')) r(); }));
  await sync('POST', 'seed', { ...extractAll(), orgs: DEFAULT_ORGS });
  const { token } = await sync('POST', 'admin-link');
  const res = await fetch(`${SITE}/api/admin/setup`, { method: 'POST', headers: { 'X-CMS': '1', Origin: SITE, 'Content-Type': 'application/json' }, body: JSON.stringify({ token, password: PASSWORD }) });
  cookie = res.headers.get('set-cookie').split(';')[0].split('=');
  cookie = [cookie[0], cookie.slice(1).join('=')];
  browser = await chromium.launch();
  ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await ctx.addCookies([{ name: cookie[0], value: cookie[1], domain: 'localhost', path: '/api/admin', httpOnly: true, sameSite: 'Strict' }]);
  await ctx.route('**/*', r => (ALLOW.some(x => x.test(r.request().url())) ? r.continue() : r.abort()));
  // 새 탭 확인용: 외부 기관 사이트에는 실제로 접속하지 않고 빈 화면으로 대신한다
  await ctx.route(/^https:\/\/www\.kukkiwon\.or\.kr\//, r => r.fulfill({ status: 200, contentType: 'text/html', body: '<title>stub</title>' }));
  page = await ctx.newPage();
  page.on('pageerror', e => problems.push(`스크립트 오류: ${e.message}`));
  page.on('console', m => { if (m.type() === 'error' && /Content Security Policy|Refused to/.test(m.text())) problems.push(`보안정책 위반: ${m.text().slice(0, 200)}`); });
});
after(async () => { await browser?.close(); server?.kill(); rmSync(WORK, { recursive: true, force: true }); });

test('상단 메뉴에 태권도 정보 (도장 소식 다음), 글이 없으면 안내 문구', async () => {
  for (const p of ['/', '/news.html', '/gallery.html', '/post-kbs.html', '/directions.html']) {
    await page.goto(SITE + p);
    const links = await page.$$eval('#navLinks > a, .nav-ul a, #nv-primary-navigation-main a', els => els.map(e => e.getAttribute('href')));
    const i = links.indexOf('news.html');
    assert.ok(i >= 0, p);
    assert.equal(links[i + 1], 'info.html', p);
  }
  await page.goto(`${SITE}/`);
  await page.locator('#navLinks a[href="info.html"]').click();
  await page.waitForURL(/info\.html$/);
  assert.equal(await page.title(), '태권도 정보 – 차 태권도');
  assert.match(await page.locator('.news-grid').textContent(), /아직 등록된 태권도 정보가 없습니다/);
});

test('관리자: 태권도 정보 글 작성(사진·본문), 제목 없이는 저장 불가, 비공개 글', async () => {
  await page.goto(`${SITE}/admin/`);
  await page.waitForSelector('.sidebar a');
  const nav = (await page.locator('.sidebar a').allTextContents()).map(s => s.trim());
  assert.ok(nav.some(s => s.endsWith('태권도 정보')) && nav.some(s => s.endsWith('기관 배너')), nav.join(','));
  await page.goto(`${SITE}/admin/?v=infos`);
  await page.waitForSelector('.post-list');
  assert.match(await page.locator('.post-list').textContent(), /아직 등록된 글이 없습니다/);

  await page.locator('[data-new]').click();
  await page.waitForSelector('form.post-form');
  await page.locator('.save-bar .btn-primary').click();
  await page.waitForSelector('.toast-error');
  assert.match(await page.locator('.toast-error').last().textContent(), /제목을 입력/);

  await page.fill('[name=title]', '시험 정보 1');
  await page.fill('[name=category]', '심사 안내');
  await page.fill('[name=published_on]', '2026-12-01');
  await page.fill('[name=excerpt]', '시험 요약 1');
  const b64 = await jpeg();
  const chooser = page.waitForEvent('filechooser');
  await page.locator('[data-cover]').click();
  await (await chooser).setFiles({ name: 'c.jpg', mimeType: 'image/jpeg', buffer: Buffer.from(b64, 'base64') });
  await page.waitForSelector('.cover-preview:not([hidden])');
  await page.locator('.editor-area').click();
  await page.keyboard.type('시험 본문 첫 문단');
  await page.locator('.save-bar .btn-primary').click();
  await page.waitForURL(/v=info&id=(?!new)/);
  await page.waitForSelector('.toast-ok');

  // 두 번째: 비공개
  await page.goto(`${SITE}/admin/?v=info&id=new`);
  await page.waitForSelector('form.post-form');
  await page.fill('[name=title]', '시험 정보 2');
  await page.fill('[name=published_on]', '2026-12-03');
  await page.locator('[name=is_published]').uncheck();
  await page.locator('.save-bar .btn-primary').click();
  await page.waitForURL(/v=info&id=(?!new)/);

  await page.goto(`${SITE}/admin/?v=infos`);
  await page.waitForSelector('.info-row');
  const rows = await page.locator('.info-row').allTextContents();
  assert.equal(rows.length, 2);
  assert.match(rows[0], /시험 정보 2[\s\S]*비공개/);
  assert.match(rows[1], /시험 정보 1[\s\S]*공개/);
});

test('홈페이지: 공개 글만 목록·상세에 표시, 비공개 전환·삭제·되돌리기', async () => {
  await page.goto(`${SITE}/info.html`);
  assert.deepEqual((await page.locator('.news-card-title').allTextContents()).map(s => s.trim()), ['시험 정보 1']);
  await page.locator('.news-card').first().click();
  await page.waitForURL(/info-\d{8}-[0-9a-f]{4}\.html$/);
  assert.equal(await page.title(), '시험 정보 1 – 차 태권도');
  assert.equal((await page.locator('.article-cat').textContent()).trim(), '심사 안내');
  assert.match(await page.locator('.article-body').textContent(), /시험 본문 첫 문단/);
  assert.equal(await page.locator('img.article-hero').count(), 1);
  await page.locator('.back-btn').click();
  await page.waitForURL(/info\.html$/);

  // 관리자: 2번 공개 → 최신순으로 맨 앞, 1번 삭제 → 변경 기록으로 되돌리기
  await page.goto(`${SITE}/admin/?v=infos`);
  await page.locator('.info-row', { hasText: '시험 정보 2' }).locator('[data-toggle]').click();
  await page.waitForFunction(() => [...document.querySelectorAll('.info-row')].find(r => r.textContent.includes('시험 정보 2'))?.querySelector('[data-toggle]')?.textContent.includes('비공개로'));
  await page.goto(`${SITE}/info.html`);
  assert.deepEqual((await page.locator('.news-card-title').allTextContents()).map(s => s.trim()), ['시험 정보 2', '시험 정보 1']);
  await page.goto(`${SITE}/admin/?v=infos`);
  await page.locator('.info-row', { hasText: '시험 정보 1' }).locator('[data-del]').click();
  await modalBtn('삭제').click();
  await page.waitForFunction(() => document.querySelectorAll('.info-row').length === 1);
  await page.goto(`${SITE}/admin/?v=history`);
  await page.waitForSelector('.history-row');
  assert.match(await page.locator('.history-row').first().textContent(), /태권도 정보[\s\S]*시험 정보 1/);
  await page.locator('.history-row').first().locator('[data-restore]').click();
  await modalBtn('되돌리기').click();
  await page.waitForSelector('.toast-ok');
  assert.equal((await adminApi('GET', 'infos')).length, 2);
  // 도장 소식과 섞이지 않음
  await page.goto(`${SITE}/news.html`);
  assert.doesNotMatch(await page.locator('.news-grid').textContent(), /시험 정보/);
});

test('관리자: 기관 배너 기본 5개, 주소 검증, 추가(사진)·수정·순서·비공개·삭제', async () => {
  await page.goto(`${SITE}/admin/?v=orgs`);
  await page.waitForSelector('.org-row');
  assert.deepEqual(await orgNames(), DEFAULT_ORGS.map(o => o.name));
  // 이름·주소 확인
  await page.locator('[data-add]').click();
  await modalBtn('추가').click();
  assert.match(await page.locator('.modal [data-err]').textContent(), /기관 이름/);
  await page.fill('.modal [name=name]', '시험 기관');
  await page.fill('.modal [name=link_url]', 'javascript:alert(1)');
  await modalBtn('추가').click();
  assert.match(await page.locator('.modal [data-err]').textContent(), /주소 형식/);
  // https:// 없이 입력해도 붙여서 저장
  await page.fill('.modal [name=link_url]', 'test.example.org/path');
  const chooser = page.waitForEvent('filechooser');
  await page.locator('.modal [data-pick]').click();
  await (await chooser).setFiles({ name: 'logo.jpg', mimeType: 'image/jpeg', buffer: Buffer.from(await jpeg(), 'base64') });
  await page.waitForSelector('.modal [data-photo] img');
  await modalBtn('추가').click();
  await page.waitForFunction(() => document.querySelectorAll('.org-row').length === 6);
  const added = (await adminApi('GET', 'orgs')).find(o => o.name === '시험 기관');
  assert.equal(added.link_url, 'https://test.example.org/path');
  assert.ok(added.image_url);
  // 수정
  await page.locator('.org-row', { hasText: '세계태권도연맹' }).locator('[data-edit]').click();
  await page.fill('.modal [name=name]', '세계태권도연맹 (WT)');
  await modalBtn('저장').click();
  await page.waitForFunction(() => [...document.querySelectorAll('.org-row b')].some(b => b.textContent.includes('(WT)')));
  // ▲ 로 시험 기관을 한 칸 위로, 끌어서 맨 위로
  await page.locator('.org-row').nth(5).locator('[data-move="-1"]').click();
  await page.waitForFunction(() => document.querySelectorAll('.org-row .staff-info b')[4]?.textContent.includes('시험 기관'));
  const handle = page.locator('.org-row').nth(4).locator('[data-handle]');
  const hb = await handle.boundingBox();
  const top = await page.locator('.org-row').nth(0).boundingBox();
  await page.mouse.move(hb.x + hb.width / 2, hb.y + hb.height / 2);
  await page.mouse.down();
  await page.mouse.move(hb.x + hb.width / 2, top.y + 5, { steps: 12 });
  await page.mouse.up();
  await page.waitForFunction(() => document.querySelectorAll('.org-row .staff-info b')[0]?.textContent.includes('시험 기관'));
  await page.reload();
  await page.waitForSelector('.org-row');
  assert.deepEqual(await orgNames(), ['시험 기관', '국기원', '대한태권도협회', '서울특별시태권도협회', '세계태권도연맹 (WT)', '태권도원']);
  // 비공개
  await page.locator('.org-row', { hasText: '태권도원' }).locator('[data-toggle]').click();
  await page.waitForFunction(() => [...document.querySelectorAll('.org-row')].find(r => r.textContent.includes('태권도원'))?.querySelector('[data-toggle]')?.textContent.includes('공개하기'));
});

const LAYOUTS = [
  { name: 'PC', width: 1440, height: 900, cols: 5 },
  { name: '태블릿', width: 820, height: 1180, cols: 3 },
  { name: '모바일', width: 390, height: 844, cols: 2 },
];
for (const L of LAYOUTS) {
  test(`홈페이지 (${L.name} ${L.width}px): 기관 배너 ${L.cols}열·새 탭, 태권도 정보 목록, 메뉴, 가로 넘침 없음`, async () => {
    const p = await ctx.newPage();
    p.on('pageerror', e => problems.push(`스크립트 오류(${L.name}): ${e.message}`));
    await p.setViewportSize({ width: L.width, height: L.height });
    await p.goto(`${SITE}/`);
    await p.waitForSelector('.cha-orgs');
    const names = (await p.locator('.cha-orgs-name').allTextContents()).map(s => s.trim());
    assert.deepEqual(names, ['시험 기관', '국기원', '대한태권도협회', '서울특별시태권도협회', '세계태권도연맹 (WT)']);
    const links = await p.$$eval('.cha-orgs-card', els => els.map(e => [e.getAttribute('target'), e.getAttribute('rel')]));
    assert.ok(links.every(([t, r]) => t === '_blank' && /noopener/.test(r)));
    const tops = await p.$$eval('.cha-orgs-card', els => els.map(e => Math.round(e.getBoundingClientRect().top)));
    assert.equal(tops.filter(t => t === tops[0]).length, L.cols, `첫 줄 배너 수 ${tops}`);
    // 위치: 지도 아래, 푸터 위
    const order = await p.evaluate(() => {
      const y = s => document.querySelector(s)?.getBoundingClientRect().top + window.scrollY;
      return [y('.cha-map-section'), y('.cha-orgs'), y('#cha-footer-placeholder') || y('footer')];
    });
    assert.ok(order[0] < order[1] && order[1] <= order[2], `순서 ${order}`);
    let overflow = await p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    assert.ok(overflow <= 0, `메인 가로 넘침 ${overflow}px`);
    // 새 탭으로 열림 (외부 주소는 막아 두었으므로 열린 탭의 주소만 확인)
    const [popup] = await Promise.all([p.waitForEvent('popup'), p.locator('.cha-orgs-card', { hasText: '국기원' }).click()]);
    assert.equal(popup.url().replace(/\/$/, ''), 'https://www.kukkiwon.or.kr');
    await popup.close();
    await p.locator('.cha-orgs').scrollIntoViewIfNeeded();
    await p.waitForTimeout(400);
    await p.locator('.cha-orgs').screenshot({ path: join(SHOTS, `orgs-${L.width}.png`) });

    // 메뉴: 넓은 화면은 한 줄, 좁은 화면은 햄버거 메뉴 안에 보임
    if (L.width > 820) {
      const navTops = await p.$$eval('#navLinks > a, #navLinks > .cha-nav-dropdown', els => els.map(e => Math.round(e.getBoundingClientRect().top)));
      assert.ok(Math.max(...navTops) - Math.min(...navTops) < 12, `메뉴 줄바꿈 ${navTops}`);
    } else {
      await p.locator('.cha-hamburger').click();
      assert.ok(await p.locator('#navLinks a[href="info.html"]').isVisible());
    }
    await p.screenshot({ path: join(SHOTS, `nav-${L.width}.png`) });

    await p.goto(`${SITE}/info.html`);
    await p.waitForSelector('.news-card');
    overflow = await p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    assert.ok(overflow <= 0, `목록 가로 넘침 ${overflow}px`);
    await p.screenshot({ path: join(SHOTS, `info-list-${L.width}.png`), fullPage: true });
    await p.locator('.news-card').first().click();
    await p.waitForSelector('.article-title');
    overflow = await p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    assert.ok(overflow <= 0, `글 가로 넘침 ${overflow}px`);
    await p.screenshot({ path: join(SHOTS, `info-post-${L.width}.png`), fullPage: true });
    await p.close();
  });
}

test('디자인 편집기: 메뉴 탭에 태권도 정보가 있고, 색상 변경이 기관 배너에도 적용', async () => {
  const catalog = await adminApi('GET', 'design');
  const rev = catalog.draft?.rev ?? 0;
  const d = await adminApi('POST', 'design-draft', { data: { schema: 1, theme: { colors: { accent: '#00aa11', light: '#eef3fc' } }, menu: { main: { items: { info: { label: '태권도 알림' } } } } }, rev });
  assert.ok(d.rev, JSON.stringify(d));
  await adminApi('POST', 'design-publish', { rev: d.rev });
  await page.goto(`${SITE}/`);
  assert.equal((await page.locator('#navLinks a[href="info.html"]').textContent()).trim(), '태권도 알림');
  const css = await page.locator('.cha-orgs-card').first().evaluate(e => [getComputedStyle(document.querySelector('.cha-dot.is-on'), '::before').backgroundColor, getComputedStyle(e.closest('.cha-orgs')).backgroundColor]);
  assert.deepEqual(css, ['rgb(0, 170, 17)', 'rgb(238, 243, 252)']);
  await page.goto(`${SITE}/admin/?v=design`);
  await page.waitForSelector('[data-tab="menu"], .tab-btn');
  const r = await adminApi('POST', 'design-restore', { id: 'original', rev: (await adminApi('GET', 'design')).draft?.rev ?? 0 });
  await adminApi('POST', 'design-publish', { rev: r.rev });
});

test('모든 기관을 비공개로 하면 영역이 사라짐', async () => {
  for (const o of await adminApi('GET', 'orgs')) await adminApi('PATCH', 'org', { id: o.id, version: o.version, patch: { is_published: false } });
  await page.goto(`${SITE}/`);
  assert.equal(await page.locator('.cha-orgs').count(), 0);
});

test('브라우저 오류·보안정책 위반 없음', () => {
  assert.deepEqual(problems, []);
});
