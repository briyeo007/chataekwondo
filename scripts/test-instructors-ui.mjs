// 사범 프로필·대표사범 호칭·메인 숫자 실제 브라우저 시험 (로컬 테스트 저장소, 운영 데이터와 무관)
//   npm run test:instructors-ui
// 시험용 이름은 모두 "시험 사범 N" 이며 시험이 끝나면 저장소째 지운다.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';
import { chromium } from 'playwright';
import { ROOT, extractAll } from './lib/extract.mjs';

const PORT = 4600 + Math.floor(Math.random() * 90);
const SITE = `http://localhost:${PORT}`;
const WORK = join(ROOT, '.cms', `test-ui-staff-${Date.now()}`);
const TOKEN = randomBytes(32).toString('base64url');
const ALLOW = [/^http:\/\/localhost/, /fonts\.(googleapis|gstatic)\.com/, /cdn\.jsdelivr\.net/, /unpkg\.com/];
const PASSWORD = 'Taekwondo2026';
const SHOTS = join(ROOT, '.cms', 'visual', 'instructors');

let server; let browser; let ctx; let page; let cookie;
const problems = [];

const sync = async (method, path, body) => (await fetch(`${SITE}/api/sync/${path}`, {
  method, headers: { Authorization: `Bearer ${TOKEN}`, 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined,
})).json();
const adminApi = async (method, path, body) => (await fetch(`${SITE}/api/admin/${path}`, {
  method, headers: { 'X-CMS': '1', Origin: SITE, Cookie: cookie.join('='), 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined,
})).json();
const modalBtn = name => page.locator('.modal-actions button', { hasText: name });
const rows = () => page.locator('.staff-row');
const rowNames = async () => (await page.locator('.staff-row .staff-info b').allTextContents()).map(s => s.trim());

before(async () => {
  mkdirSync(WORK, { recursive: true });
  mkdirSync(SHOTS, { recursive: true });
  const env = join(WORK, 'test.env');
  writeFileSync(env, [`CMS_SITE_URL=${SITE}`, `CMS_SYNC_TOKEN=${TOKEN}`, `SESSION_SECRET=${randomBytes(32).toString('base64url')}`,
    `BACKUP_KEY=${randomBytes(32).toString('base64url')}`, `CMS_STORE_DIR=${join(WORK, 'store').replace(/\\/g, '/')}`].join('\n'));
  server = spawn(process.execPath, [join(ROOT, 'scripts', 'dev-server.mjs'), '--env', env], { env: { ...process.env, PORT: String(PORT), CMS_DOC_CACHE_MS: '0' }, stdio: ['ignore', 'pipe', 'inherit'] });
  await new Promise(r => server.stdout.on('data', d => { if (String(d).includes('http://localhost')) r(); }));
  await sync('POST', 'seed', extractAll());
  const { token } = await sync('POST', 'admin-link');
  const res = await fetch(`${SITE}/api/admin/setup`, { method: 'POST', headers: { 'X-CMS': '1', Origin: SITE, 'Content-Type': 'application/json' }, body: JSON.stringify({ token, password: PASSWORD }) });
  cookie = res.headers.get('set-cookie').split(';')[0].split('=');
  cookie = [cookie[0], cookie.slice(1).join('=')];
  browser = await chromium.launch();
  ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await ctx.addCookies([{ name: cookie[0], value: cookie[1], domain: 'localhost', path: '/api/admin', httpOnly: true, sameSite: 'Strict' }]);
  await ctx.route('**/*', r => (ALLOW.some(x => x.test(r.request().url())) ? r.continue() : r.abort()));
  page = await ctx.newPage();
  page.on('pageerror', e => problems.push(`스크립트 오류: ${e.message}`));
  page.on('console', m => { if (m.type() === 'error' && /Content Security Policy|Refused to/.test(m.text())) problems.push(`보안정책 위반: ${m.text().slice(0, 200)}`); });
});
after(async () => { await browser?.close(); server?.kill(); rmSync(WORK, { recursive: true, force: true }); });

test('메인 숫자: "다수"는 그대로, 숫자는 관리자 값까지 올라가고 끝나면 정확히 그 값', async () => {
  const b = (await adminApi('GET', 'blocks?page=index')).find(x => x.key === 'index.stat1.num');
  await adminApi('PATCH', 'block', { key: b.key, version: b.version, patch: { value: '28' } });
  const s4 = (await adminApi('GET', 'blocks?page=index')).find(x => x.key === 'index.stat4.num');
  assert.equal(s4.value, '다수');
  await page.goto(`${SITE}/`);
  await page.locator('.cha-stats').scrollIntoViewIfNeeded();
  await page.waitForTimeout(2500);
  const stats = await page.$$eval('.cha-stat .cha-stat-row', els => els.map(e => e.textContent.replace(/\s+/g, '')));
  assert.deepEqual(stats, ['28년+', '세계각국', '8단', '다수']);
  assert.equal(await page.locator('.cha-stat .num[data-target="2"]').count(), 0);
});

test('대표사범 호칭: 메뉴·푸터·인사말 제목·인용 이름, 관리자에서 바꾸면 반영', async () => {
  await page.goto(`${SITE}/greeting.html`);
  assert.equal(await page.title(), '대표사범 인사말 – 차 태권도');
  assert.equal((await page.locator('.page-hero h1').textContent()).trim(), '대표사범 인사말');
  await page.waitForSelector('.cha-footer-director');
  assert.equal((await page.locator('.cha-footer-director').textContent()).trim(), '대표사범 차동술');
  assert.ok((await page.locator('#navLinks a[href="greeting.html"]').textContent()).includes('대표사범 인사말'));
  assert.doesNotMatch(await page.content(), /관장 차동술|차동술 관장|관장님 인사말/);

  // 관리자 › 페이지 문구·사진 › 모든 페이지 공통
  await page.goto(`${SITE}/admin/?v=pages`);
  await page.locator('.page-card', { hasText: '모든 페이지 공통' }).click();
  const input = page.locator('[data-block="site.footer.director"] [name=value]');
  assert.equal(await input.inputValue(), '대표사범 차동술');
  await input.fill('대표사범 차동술 (시험)');
  await page.locator('.save-bar .btn-primary').click();
  await page.waitForSelector('.toast-ok');
  for (const p of ['/', '/instructor.html', '/post-minami.html']) {
    await page.goto(SITE + p);
    await page.waitForSelector('.cha-footer-director');
    assert.equal((await page.locator('.cha-footer-director').textContent()).trim(), '대표사범 차동술 (시험)', p);
  }
  // 인용 아래 이름 · 인사말 제목도 관리자 항목
  const inst = (await adminApi('GET', 'blocks?page=instructor')).map(x => x.key);
  assert.ok(inst.includes('instructor.quote.by'));
  const gr = await adminApi('GET', 'blocks?page=greeting');
  assert.equal(gr.find(x => x.key === 'greeting.photo').label, '대표사범 사진');
  assert.ok(gr.some(x => x.key === 'greeting.hero.title'));
});

test('사범 프로필 없음: 지도자 소개에 사범진 칸이 없고 대표사범 프로필 유지', async () => {
  await page.goto(`${SITE}/instructor.html`);
  assert.equal(await page.locator('.staff-section').count(), 0);
  assert.equal((await page.locator('.profile-name').textContent()).trim(), '차동술 대표사범');
  assert.equal((await page.locator('.philosophy-quote cite').textContent()).trim(), '— 차동술 대표사범');
});

test('관리자: 사범 5명 추가(사진 포함), 이름 없이 저장 불가', async () => {
  await page.goto(`${SITE}/admin/`);
  await page.waitForSelector('.sidebar a');
  assert.ok((await page.locator('.sidebar a').allTextContents()).some(s => s.trim().endsWith('사범 프로필')));
  await page.goto(`${SITE}/admin/?v=instructors`);
  await page.waitForSelector('.staff-admin-list');
  assert.match(await page.locator('.staff-admin-list').textContent(), /아직 등록된 사범 프로필이 없습니다/);

  // 이름 없이 저장
  await page.locator('[data-add]').click();
  await modalBtn('추가').click();
  assert.match(await page.locator('.modal [data-err]').textContent(), /이름을 입력/);
  await modalBtn('취소').click();

  // 사진용 JPEG (브라우저에서 생성)
  const b64 = await page.evaluate(() => { const c = document.createElement('canvas'); c.width = 400; c.height = 500; const g = c.getContext('2d'); g.fillStyle = '#12306b'; g.fillRect(0, 0, 400, 500); return c.toDataURL('image/jpeg', 0.8).split(',')[1]; });
  for (let n = 1; n <= 5; n++) {
    await page.locator('[data-add]').click();
    await page.waitForSelector('.modal [name=name]');
    if (n === 1) {
      const chooser = page.waitForEvent('filechooser');
      await page.locator('.modal [data-pick]').click();
      await (await chooser).setFiles({ name: 'p.jpg', mimeType: 'image/jpeg', buffer: Buffer.from(b64, 'base64') });
      await page.waitForSelector('.modal [data-photo] img');
    }
    await page.fill('.modal [name=name]', `시험 사범 ${n}`);
    await page.fill('.modal [name=role]', n % 2 ? '블루관 사범' : '레드관 사범');
    await page.fill('.modal [name=intro]', `시험 소개 ${n}\n두 번째 줄`);
    await page.fill('.modal [name=career]', '시험 경력 가\n시험 경력 나');
    await page.fill('.modal [name=licenses]', '시험 자격 1\n시험 자격 2');
    if (n === 5) await page.locator('.modal [name=is_published]').uncheck();
    await modalBtn('추가').click();
    await page.waitForFunction(k => document.querySelectorAll('.staff-row').length === k, n);
  }
  assert.deepEqual(await rowNames(), [1, 2, 3, 4, 5].map(n => `시험 사범 ${n}`));
  assert.match(await rows().nth(4).textContent(), /비공개/);
  assert.equal(await rows().nth(0).locator('.staff-thumb img').count(), 1);
});

test('관리자: 수정·공개 전환·순서 변경(버튼·끌기)·삭제', async () => {
  // 수정
  await rows().nth(1).locator('[data-edit]').click();
  await page.fill('.modal [name=name]', '시험 사범 2 (수정)');
  await modalBtn('저장').click();
  await page.waitForFunction(() => [...document.querySelectorAll('.staff-info b')].some(b => b.textContent.includes('(수정)')));
  // 공개 전환
  await rows().nth(4).locator('[data-toggle]').click();
  await page.waitForFunction(() => document.querySelectorAll('.staff-row')[4]?.querySelector('[data-toggle]')?.textContent.includes('비공개로'));
  // ▲ 로 3번을 맨 위 쪽으로
  await rows().nth(2).locator('[data-move="-1"]').click();
  await page.waitForFunction(() => document.querySelectorAll('.staff-row .staff-info b')[1]?.textContent.includes('시험 사범 3'));
  // 끌어서 마지막 줄을 맨 위로
  const handle = rows().nth(4).locator('[data-handle]');
  const hb = await handle.boundingBox();
  const top = await rows().nth(0).boundingBox();
  await page.mouse.move(hb.x + hb.width / 2, hb.y + hb.height / 2);
  await page.mouse.down();
  await page.mouse.move(hb.x + hb.width / 2, top.y + 5, { steps: 12 });
  await page.mouse.up();
  await page.waitForFunction(() => document.querySelectorAll('.staff-row .staff-info b')[0]?.textContent.includes('시험 사범 5'));
  assert.deepEqual(await rowNames(), ['시험 사범 5', '시험 사범 1', '시험 사범 3', '시험 사범 2 (수정)', '시험 사범 4']);
  // 새로 불러와도 순서 유지
  await page.reload();
  await page.waitForSelector('.staff-row');
  assert.deepEqual(await rowNames(), ['시험 사범 5', '시험 사범 1', '시험 사범 3', '시험 사범 2 (수정)', '시험 사범 4']);
  // 삭제 (확인 창) → 변경 기록에 남음
  await rows().nth(4).locator('[data-del]').click();
  await modalBtn('삭제').click();
  await page.waitForFunction(() => document.querySelectorAll('.staff-row').length === 4);
  await page.goto(`${SITE}/admin/?v=history`);
  await page.waitForSelector('.history-row');
  assert.match(await page.locator('.history-row').first().textContent(), /사범 프로필.*시험 사범 4/);
  // 다시 5명으로 (되돌리기)
  await page.locator('.history-row').first().locator('[data-restore]').click();
  await modalBtn('되돌리기').click();
  await page.waitForSelector('.toast-ok');
  assert.equal((await adminApi('GET', 'instructors')).length, 5);
});

const LAYOUTS = [
  { name: 'PC', width: 1440, height: 900, cols: 3 },
  { name: '태블릿', width: 820, height: 1180, cols: 2 },
  { name: '모바일', width: 390, height: 844, cols: 1 },
];
for (const L of LAYOUTS) {
  test(`홈페이지 지도자 소개 (${L.name} ${L.width}px): ${L.cols}열, 가로 넘침 없음, 공개 순서대로`, async () => {
    const p = await ctx.newPage();
    p.on('pageerror', e => problems.push(`스크립트 오류(${L.name}): ${e.message}`));
    await p.setViewportSize({ width: L.width, height: L.height });
    await p.goto(`${SITE}/instructor.html`);
    await p.waitForSelector('.staff-section');
    const names = (await p.locator('.staff-name').allTextContents()).map(s => s.trim());
    assert.deepEqual(names, ['시험 사범 5', '시험 사범 1', '시험 사범 3', '시험 사범 2 (수정)', '시험 사범 4']);
    const tops = await p.$$eval('.staff-card', els => els.map(e => Math.round(e.getBoundingClientRect().top)));
    assert.equal(tops.filter(t => t === tops[0]).length, L.cols, `첫 줄 카드 수 ${tops}`);
    const overflow = await p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    assert.ok(overflow <= 0, `가로 넘침 ${overflow}px`);
    // 사진 있는 카드는 사진, 없는 카드는 🥋
    assert.equal(await p.locator('.staff-photo img').count(), 1);
    assert.equal(await p.locator('.staff-photo.empty').count(), 4);
    // 대표사범 프로필 섹션은 그대로
    assert.equal(await p.locator('.profile-section .profile-name').count(), 1);
    // 제목은 스크롤하면 나타나는 기존 효과(animations.js)를 그대로 따른다
    await p.locator('.staff-section .section-title').scrollIntoViewIfNeeded();
    await p.waitForTimeout(900);
    assert.equal(await p.locator('.staff-section .section-title').evaluate(e => getComputedStyle(e).opacity), '1');
    assert.equal((await p.locator('.staff-section .section-title').textContent()).trim(), '사범진 소개');
    await p.evaluate(() => document.querySelectorAll('.cha-reveal').forEach(e => e.classList.add('cha-visible')));
    await p.waitForTimeout(700);
    await p.locator('.staff-section').screenshot({ path: join(SHOTS, `staff-${L.width}.png`) });
    await p.close();
  });
}

test('비공개로 바꾸면 홈페이지에서 사라지고, 모두 비공개면 칸이 없어짐', async () => {
  for (const x of await adminApi('GET', 'instructors')) await adminApi('PATCH', 'instructor', { id: x.id, version: x.version, patch: { is_published: false } });
  await page.goto(`${SITE}/instructor.html`);
  assert.equal(await page.locator('.staff-section').count(), 0);
});

test('브라우저 오류·보안정책 위반 없음', () => {
  assert.deepEqual(problems, []);
});
