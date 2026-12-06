// 통합 테스트: 로컬 테스트 저장소로 개발 서버를 띄워 관리자 로그인·수정·충돌 방지·업로드·복구·동기화를 실제로 시험한다.
//   npm test
//   npm run test:storage → 실제 Supabase(데이터베이스·Storage)로 같은 시험 (.cms/vercel-dev.env 의 연결 정보 사용).
//     모든 키·파일에 임의 접두사를 붙여 운영 데이터와 분리하고, 끝나면 시험 데이터를 모두 지운다.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { mkdirSync, writeFileSync, readFileSync, rmSync, existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';
import { ROOT, extractAll } from './lib/extract.mjs';

const PORT = 3900 + Math.floor(Math.random() * 90);
const SITE = `http://localhost:${PORT}`;
const WORK = join(ROOT, '.cms', `test-${Date.now()}`);
const STORE = join(WORK, 'store');
const CONTENT = join(WORK, 'content');
const ENV_FILE = join(WORK, 'test.env');
const TOKEN = randomBytes(32).toString('base64url');
const REAL = process.env.CMS_TEST_STORAGE || (process.argv.includes('--storage') ? join(ROOT, '.cms', 'vercel-dev.env') : null);
const RUN_ID = randomBytes(4).toString('hex');
const KEY_PREFIX = `cmstest-${RUN_ID}:`;
const MEDIA_PREFIX = `_cmstest-${RUN_ID}/`;
let realEnv = null;
let prodKeysBefore = null;
let server;
let cookie = '';
let recoveryCode = '';
const PASSWORD = 'Taekwondo2026';

const sleep = ms => new Promise(r => setTimeout(r, ms));

async function startServer(env, port = PORT) {
  // Vercel 함수처럼 ES 모듈 require() 미지원 조건으로 실행
  const p = spawn(process.execPath, ['--no-experimental-require-module', join(ROOT, 'scripts', 'dev-server.mjs'), '--env', env.file], {
    env: { ...process.env, PORT: String(port), CMS_DOC_CACHE_MS: '0', ...env.extra }, stdio: ['ignore', 'pipe', 'pipe'],
  });
  await new Promise((resolve, reject) => {
    p.stdout.on('data', d => { if (String(d).includes('http://localhost')) resolve(); });
    p.stderr.on('data', d => process.stderr.write(d));
    p.on('exit', c => reject(new Error(`server exit ${c}`)));
  });
  return p;
}

/* ── 실제 저장소 모드 도우미 ─────────────────────────────── */
async function supa(method, path, body) {
  const { supabaseHeaders } = await import('../api/_lib/supabase.js');
  const res = await fetch(realEnv.SUPABASE_URL.replace(/\/+$/, '') + path, {
    method, headers: supabaseHeaders(realEnv.SUPABASE_SECRET_KEY, { 'Content-Type': 'application/json' }), body: body && JSON.stringify(body),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`Supabase ${method} ${path} ${res.status}: ${text}`);
  return text ? JSON.parse(text) : null;
}
// 키·변경 기록 (pattern 의 * 는 임의 문자열)
const kvRows = (pattern = '*') => supa('GET', `/rest/v1/cms_kv?select=key,value&key=like.${encodeURIComponent(pattern)}&order=key`);
const revRows = (pattern = '*') => supa('GET', `/rest/v1/cms_revisions?select=list_key,value&list_key=like.${encodeURIComponent(pattern)}&order=id`);
/** 버킷 안 폴더의 모든 파일 경로 (하위 폴더 포함) */
async function storageFiles(bucket, folder) {
  const out = [];
  const items = await supa('POST', `/storage/v1/object/list/${bucket}`, { prefix: folder, limit: 1000, offset: 0 });
  for (const it of items) {
    if (it.id) out.push(`${folder}/${it.name}`);
    else out.push(...await storageFiles(bucket, `${folder}/${it.name}`));
  }
  return out;
}
/** 이번 시험이 만든 키·파일 모두 삭제 */
async function cleanupReal() {
  const pattern = encodeURIComponent(`${KEY_PREFIX}*`);
  const keys = (await kvRows(`${KEY_PREFIX}*`)).length;
  await supa('DELETE', `/rest/v1/cms_kv?key=like.${pattern}`);
  await supa('DELETE', `/rest/v1/cms_revisions?list_key=like.${pattern}`);
  let files = 0;
  for (const bucket of ['cms-media', 'cms-backups']) {
    const paths = await storageFiles(bucket, MEDIA_PREFIX.replace(/\/$/, ''));
    files += paths.length;
    if (paths.length) await supa('DELETE', `/storage/v1/object/${bucket}`, { prefixes: paths });
  }
  const left = (await kvRows(`${KEY_PREFIX}*`)).length + (await revRows(`${KEY_PREFIX}*`)).length;
  return { keys, files, left };
}
const otherKeys = async () => {
  const keys = (await kvRows()).filter(r => !r.key.startsWith('cmstest-')).map(r => `${r.key}=${r.value.length}`);
  const revs = (await revRows()).filter(r => !r.list_key.startsWith('cmstest-')).length;
  return [...keys, `revisions=${revs}`];
};

before(async () => {
  mkdirSync(WORK, { recursive: true });
  const lines = [`CMS_SITE_URL=${SITE}`, `CMS_SYNC_TOKEN=${TOKEN}`, `SESSION_SECRET=${randomBytes(32).toString('base64url')}`,
    `BACKUP_KEY=${randomBytes(32).toString('base64url')}`];
  if (REAL) {
    if (!existsSync(REAL)) throw new Error(`연결 정보 파일이 없습니다: ${REAL}`);
    const { parseEnv } = await import('node:util');
    realEnv = parseEnv(readFileSync(REAL, 'utf8'));
    if (process.env.CMS_TEST_SUPABASE_URL) realEnv.SUPABASE_URL = process.env.CMS_TEST_SUPABASE_URL; // 주소만 바꿔서 시험할 때
    if (!realEnv.SUPABASE_URL || !realEnv.SUPABASE_SECRET_KEY) throw new Error(`${REAL} 에 SUPABASE_URL / SUPABASE_SECRET_KEY 가 없습니다`);
    prodKeysBefore = await otherKeys();
    console.log(`실제 저장소 시험 — 키 접두사 ${KEY_PREFIX}, 사진 폴더 ${MEDIA_PREFIX}, 기존 항목 ${prodKeysBefore.length - 1}개`);
    lines.push(`SUPABASE_URL=${realEnv.SUPABASE_URL}`, `SUPABASE_SECRET_KEY=${realEnv.SUPABASE_SECRET_KEY}`,
      `CMS_KEY_PREFIX=${KEY_PREFIX}`, `CMS_MEDIA_PREFIX=${MEDIA_PREFIX}`);
  } else {
    lines.push(`CMS_STORE_DIR=${STORE.replace(/\\/g, '/')}`);
  }
  writeFileSync(ENV_FILE, lines.join('\n'));
  server = await startServer({ file: ENV_FILE });
});
after(async () => {
  server?.kill();
  rmSync(WORK, { recursive: true, force: true });
  if (REAL) await cleanupReal().catch(e => console.error(`✗ 시험 데이터 정리 실패 (접두사 ${KEY_PREFIX}):`, e.message));
});

/* ── 요청 도우미 ─────────────────────────────────────────── */
async function admin(method, path, body, { headers = {}, raw } = {}) {
  const res = await fetch(`${SITE}/api/admin/${path}`, {
    method,
    headers: { 'X-CMS': '1', Origin: SITE, ...(cookie ? { Cookie: cookie } : {}), ...(body !== undefined && !raw ? { 'Content-Type': 'application/json' } : {}), ...headers },
    body: body === undefined ? undefined : raw ? body : JSON.stringify(body),
  });
  const setCookie = res.headers.get('set-cookie');
  if (setCookie) cookie = setCookie.split(';')[0];
  return { status: res.status, data: await res.json().catch(() => ({})), setCookie };
}
async function sync(method, path, body, token = TOKEN) {
  const res = await fetch(`${SITE}/api/sync/${path}`, {
    method, headers: { Authorization: `Bearer ${token}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, data: await res.json().catch(() => ({})) };
}
async function page(path) {
  const res = await fetch(SITE + path);
  return { status: res.status, mode: res.headers.get('x-cms'), html: await res.text() };
}
const runSync = (extraEnv = {}) => spawnSync(process.execPath, [join(ROOT, 'scripts', 'cms-sync.mjs'), '--env', ENV_FILE], {
  env: { ...process.env, CMS_CONTENT_DIR: CONTENT, CMS_WORK_DIR: WORK, ...extraEnv }, encoding: 'utf8',
});

/* ── 테스트 ─────────────────────────────────────────────── */

// Vercel 함수 실행 환경은 CommonJS 모듈에서 ES 모듈을 require() 할 수 없다 (2026-11-05 운영 500 오류 원인).
// 같은 조건으로 서버 함수와 저장소 라이브러리를 불러와 본다.
test('Vercel 실행 환경 호환: 서버 함수 로딩', () => {
  const url = f => 'file:///' + join(ROOT, f).replace(/\\/g, '/');
  const code = ['api/render.js', 'api/admin.js', 'api/sync.js'].map(f => `await import(${JSON.stringify(url(f))});`).join('')
    + "await import('sanitize-html'); await import('parse5');";
  const r = spawnSync(process.execPath, ['--no-experimental-require-module', '--input-type=module', '-e', code], { cwd: ROOT, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
});

test('설정 상태 · 토큰 없는 동기화 요청 차단', async () => {
  assert.equal((await admin('GET', 'status')).data.configured, true);
  assert.equal((await sync('GET', 'pull', null, '')).status, 401);
  assert.equal((await sync('GET', 'pull', null, 'x'.repeat(43))).status, 401);
});

test('최초 이전: 없는 것만 추가, 두 번 실행해도 덮어쓰지 않음', async () => {
  const src = extractAll();
  const r1 = await sync('POST', 'seed', src);
  assert.deepEqual([r1.data.blocks, r1.data.posts, r1.data.gallery], [src.blocks.length, src.posts.length, src.gallery.length]);
  const r2 = await sync('POST', 'seed', src);
  assert.deepEqual([r2.data.blocks, r2.data.posts, r2.data.gallery], [0, 0, 0]);
  const p = await page('/greeting.html');
  assert.equal(p.mode, 'db');
  assert.match(p.html, /수련생 여러분 환영합니다/);
});

test('비밀번호 설정 전 로그인 불가 · 일회용 링크로 설정', async () => {
  assert.equal((await admin('GET', 'me')).status, 401);
  assert.equal((await admin('POST', 'login', { username: 'master', password: PASSWORD })).status, 401);
  const { data: { token } } = await sync('POST', 'admin-link');
  assert.equal((await admin('GET', `setup-check?token=${token}`)).data.valid, true);
  assert.equal((await admin('POST', 'setup', { token, password: 'short1' })).status, 400);
  const ok = await admin('POST', 'setup', { token, password: PASSWORD });
  assert.equal(ok.status, 200);
  assert.match(ok.data.recoveryCode, /^[A-Z2-9]{5}(-[A-Z2-9]{5}){3}$/);
  assert.match(ok.setCookie, /HttpOnly/);
  assert.match(ok.setCookie, /SameSite=Strict/);
  recoveryCode = ok.data.recoveryCode;
  assert.equal((await admin('POST', 'setup', { token, password: PASSWORD })).data.error, 'bad_token'); // 재사용 불가
  assert.equal((await admin('GET', 'me')).data.username, 'master');
});

test('비밀번호는 해시로만 저장', async () => {
  const kv = REAL
    ? [...await kvRows(`${KEY_PREFIX}*`), ...await revRows(`${KEY_PREFIX}*`)].map(r => `${r.key || r.list_key}=${r.value}`).join('\n')
    : readFileSync(join(STORE, 'kv.json'), 'utf8');
  assert.doesNotMatch(kv, new RegExp(PASSWORD));
  assert.doesNotMatch(kv, new RegExp(recoveryCode));
  assert.match(kv, /scrypt\$/);
});

test('다른 사이트에서 보낸 요청 차단 (CSRF)', async () => {
  assert.equal((await admin('PATCH', 'block', {}, { headers: { 'X-CMS': '' } })).status, 403);
  assert.equal((await admin('PATCH', 'block', {}, { headers: { Origin: 'https://evil.example' } })).status, 403);
});

test('문구 수정 → 홈페이지 반영, 옛 버전으로 저장하면 충돌', async () => {
  const blocks = (await admin('GET', 'blocks?page=index')).data;
  const b = blocks.find(x => x.key === 'index.hero.desc');
  const r = await admin('PATCH', 'block', { key: b.key, version: b.version, patch: { value: '관장님이 수정한 문구' } });
  assert.equal(r.status, 200);
  assert.equal(r.data.version, b.version + 1);
  const again = await admin('PATCH', 'block', { key: b.key, version: b.version, patch: { value: '덮어쓰기 시도' } });
  assert.equal(again.status, 409);
  assert.equal(again.data.error, 'version_conflict');
  assert.match((await page('/')).html, /관장님이 수정한 문구/);
});

test('사진 업로드: JPEG만 허용, 업로드한 사진 열람 가능', async () => {
  assert.equal((await admin('POST', 'upload?folder=gallery', Buffer.from('<svg/>'), { raw: true, headers: { 'Content-Type': 'image/svg+xml' } })).status, 415);
  assert.equal((await admin('POST', 'upload?folder=gallery', Buffer.from('notajpeg'.repeat(20)), { raw: true, headers: { 'Content-Type': 'image/jpeg' } })).status, 415);
  const jpeg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), randomBytes(500)]);
  const up = await admin('POST', 'upload?folder=gallery', jpeg, { raw: true, headers: { 'Content-Type': 'image/jpeg' } });
  assert.equal(up.status, 200);
  if (REAL) assert.ok(up.data.url.startsWith(`${realEnv.SUPABASE_URL.replace(/\/+$/, '')}/storage/v1/object/public/cms-media/${MEDIA_PREFIX}`), up.data.url);
  const img = await fetch(new URL(up.data.url, SITE));
  assert.equal(img.status, 200);
  const g = await admin('POST', 'gallery', { rows: [{ pane: 'daily', src: up.data.url, storage_path: up.data.path, caption: '새 사진', title: '새 사진', sort: -1 }] });
  assert.equal(g.status, 200);
  assert.match((await page('/gallery.html')).html, /새 사진/);
});

test('새 글 작성 → 페이지 생성, 휴지통 → 404', async () => {
  const r = await admin('POST', 'post', { title: '테스트 소식', category: '공지', published_on: '2026-11-05', excerpt: '요약', body_html: '<p>본문<script>x</script></p>' });
  assert.equal(r.status, 200);
  const p = await page(`/post-${r.data.slug}.html`);
  assert.equal(p.status, 200);
  assert.match(p.html, /<h1 class="article-title">테스트 소식<\/h1>/);
  assert.doesNotMatch(p.html, /<script>x<\/script>/);
  assert.match((await page('/news.html')).html, new RegExp(`post-${r.data.slug}`));
  await admin('PATCH', 'post', { id: r.data.id, version: r.data.version, patch: { deleted_at: new Date().toISOString() } });
  assert.equal((await page(`/post-${r.data.slug}.html`)).status, 404);
});

test('매일 자동 백업: 암호화 저장 → 목록 → 내려받기', async () => {
  const r = await sync('GET', 'cron-backup');
  assert.equal(r.status, 200, JSON.stringify(r.data));
  const list = (await sync('GET', 'backups')).data;
  const item = list.find(b => b.pathname === `backups/${r.data.saved}.json.enc`);
  assert.ok(item, JSON.stringify(list));
  const file = await fetch(new URL(item.url, SITE));
  assert.equal(file.status, 200);
  const buf = Buffer.from(await file.arrayBuffer());
  assert.doesNotMatch(buf.toString('latin1'), /index\.hero/); // 암호화되어 내용이 보이지 않음
  if (REAL) { // 비공개 버킷: 서명 없는 주소로는 열리지 않음
    const plain = item.url.replace('/object/sign/', '/object/public/').split('?')[0];
    assert.notEqual((await fetch(plain)).status, 200);
  }
});

test('변경 기록으로 되돌리기', async () => {
  const revs = (await admin('GET', 'revisions')).data;
  const rev = revs.find(x => x.row_key === 'index.hero.desc');
  assert.ok(rev);
  assert.equal((await admin('POST', 'restore', { id: rev.id })).status, 200);
  assert.match((await page('/')).html, /20년 이상의 지도력/);
});

test('로그인 5회 실패 → 잠금, 개발자 명령으로 해제', async () => {
  const saved = cookie;
  cookie = '';
  for (let i = 0; i < 4; i++) assert.equal((await admin('POST', 'login', { username: 'master', password: 'wrong-pass-1' })).status, 401);
  assert.equal((await admin('POST', 'login', { username: 'master', password: 'wrong-pass-1' })).status, 429);
  assert.equal((await admin('POST', 'login', { username: 'master', password: PASSWORD })).status, 429); // 맞아도 잠김
  await sync('POST', 'admin-unlock');
  assert.equal((await admin('POST', 'login', { username: 'master', password: PASSWORD })).status, 200);
  cookie = cookie || saved;
});

test('복구 코드로 비밀번호 재설정 → 이전 세션·코드 무효', async () => {
  const oldCookie = cookie;
  cookie = '';
  const r = await admin('POST', 'recover', { username: 'master', code: recoveryCode.toLowerCase().replace(/-/g, ' '), password: 'NewPassword2026' });
  assert.equal(r.status, 200);
  assert.notEqual(r.data.recoveryCode, recoveryCode);
  const fresh = cookie;
  cookie = oldCookie;
  assert.equal((await admin('GET', 'me')).status, 401); // 이전 기기 로그아웃됨
  cookie = '';
  assert.equal((await admin('POST', 'recover', { username: 'master', code: recoveryCode, password: 'Another2026x' })).status, 401);
  cookie = fresh;
  assert.equal((await admin('GET', 'me')).status, 200);
});

test('동기화: 서버 → content/ 파일, 사진 사본', async () => {
  const r = runSync();
  assert.equal(r.status, 0, r.stdout + r.stderr);
  const blocks = JSON.parse(readFileSync(join(CONTENT, 'blocks.json'), 'utf8'));
  assert.equal(blocks.length, extractAll().blocks.length);
  assert.ok(existsSync(join(CONTENT, 'posts', 'minami.body.html')));
  assert.ok(readdirSync(join(CONTENT, 'media', 'gallery'), { recursive: true }).some(f => f.endsWith('.jpg')));
  assert.ok(readdirSync(join(WORK, 'backups')).some(d => d.startsWith('daily-')));
});

test('동기화: content/ 수정 → 서버 반영', async () => {
  const file = join(CONTENT, 'blocks.json');
  const blocks = JSON.parse(readFileSync(file, 'utf8'));
  blocks.find(b => b.key === 'news.hero.desc').value = 'VS Code에서 수정한 문구';
  writeFileSync(file, JSON.stringify(blocks, null, 2));
  writeFileSync(join(CONTENT, 'posts', 'dev-note.json'), JSON.stringify({ title: '개발자가 쓴 글', published_on: '2026-11-06', excerpt: '요약' }));
  writeFileSync(join(CONTENT, 'posts', 'dev-note.body.html'), '<p>파일로 작성</p>');
  const r = runSync();
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match((await page('/news.html')).html, /VS Code에서 수정한 문구/);
  assert.equal((await page('/post-dev-note.html')).status, 200);
  assert.ok(JSON.parse(readFileSync(join(CONTENT, 'posts', 'dev-note.json'), 'utf8')).id); // 서버 id가 기록됨
});

test('동기화: 관장님과 같은 항목을 동시에 수정 → 관장님 내용 유지, 내 수정은 _충돌 에 보관', async () => {
  const b = (await admin('GET', 'blocks?page=news')).data.find(x => x.key === 'news.hero.desc');
  await admin('PATCH', 'block', { key: b.key, version: b.version, patch: { value: '관장님 최신 문구' } });
  const file = join(CONTENT, 'blocks.json');
  const blocks = JSON.parse(readFileSync(file, 'utf8'));
  blocks.find(x => x.key === 'news.hero.desc').value = '내 PC 문구';
  writeFileSync(file, JSON.stringify(blocks, null, 2));
  const r = runSync();
  assert.equal(r.status, 0);
  assert.match((await page('/news.html')).html, /관장님 최신 문구/);
  assert.equal(JSON.parse(readFileSync(file, 'utf8')).find(x => x.key === 'news.hero.desc').value, '관장님 최신 문구');
  const conflicts = readdirSync(join(CONTENT, '_충돌'), { recursive: true }).filter(f => f.endsWith('.json'));
  assert.equal(conflicts.length, 1);
});

test('동기화: PC가 꺼진 동안의 변경도 다음 실행 때 모두 받음', async () => {
  const p = (await admin('GET', 'posts')).data.find(x => x.slug === 'kbs');
  await admin('PATCH', 'post', { id: p.id, version: p.version, patch: { title: 'PC 꺼진 동안 수정 1' } });
  const g = (await admin('GET', 'gallery')).data.find(x => x.pane === 'france');
  await admin('PATCH', 'gallery', { id: g.id, version: g.version, patch: { caption: 'PC 꺼진 동안 수정 2' } });
  assert.equal(runSync().status, 0);
  assert.equal(JSON.parse(readFileSync(join(CONTENT, 'posts', 'kbs.json'), 'utf8')).title, 'PC 꺼진 동안 수정 1');
  assert.ok(readFileSync(join(CONTENT, 'gallery.json'), 'utf8').includes('PC 꺼진 동안 수정 2'));
});

test('저장소 장애 시 content/ 사본으로 표시', async () => {
  const port = PORT + 100;
  const env = join(WORK, 'nostore.env');
  writeFileSync(env, `CMS_SITE_URL=http://localhost:${port}\n`);
  const s2 = await startServer({ file: env, extra: { CMS_CONTENT_DIR: CONTENT, CMS_STORE_DIR: '' } }, port);
  try {
    const res = await fetch(`http://localhost:${port}/news.html`);
    assert.equal(res.headers.get('x-cms'), 'content-files');
    assert.match(await res.text(), /관장님 최신 문구/);
  } finally { s2.kill(); }
});

/* ── 디자인: 임시 저장 · 게시 · 복구 · 백업 · 동기화 ─────────────── */
const designA = { schema: 1, theme: { colors: { accent: '#00aa11' } } };
const designB = { schema: 1, theme: { colors: { accent: '#3366cc' } } };
const getDesign = async () => (await admin('GET', 'design')).data;
const draftRev = async () => (await getDesign()).draft?.rev ?? 0;

test('디자인: 로그인 없이는 조회·저장·게시 불가, 다른 사이트 요청 차단', async () => {
  const saved = cookie;
  cookie = '';
  assert.equal((await admin('GET', 'design')).status, 401);
  assert.equal((await admin('POST', 'design-draft', { data: designA, rev: 0 })).status, 401);
  assert.equal((await admin('POST', 'design-publish', { rev: 0 })).status, 401);
  assert.equal((await admin('POST', 'design-restore', { id: 'original', rev: 0 })).status, 401);
  cookie = saved;
  assert.equal((await admin('POST', 'design-publish', { rev: 0 }, { headers: { 'X-CMS': '' } })).status, 403);
  assert.equal((await admin('POST', 'design-publish', { rev: 0 }, { headers: { Origin: 'https://evil.example' } })).status, 403);
});

test('디자인: 임시 저장은 운영에 반영되지 않고, 게시해야 반영', async () => {
  assert.equal((await getDesign()).published, null);
  assert.equal((await admin('POST', 'design-publish', { rev: 0 })).data.error, 'no_draft');
  const verBefore = (await sync('GET', 'pull?since=-1')).data.ver;
  const s1 = await admin('POST', 'design-draft', { data: designA, rev: 0 });
  assert.equal(s1.status, 200, JSON.stringify(s1.data));
  assert.equal(s1.data.rev, 1);
  assert.equal((await sync('GET', 'pull?since=-1')).data.ver, verBefore); // 임시 저장은 동기화를 깨우지 않음
  assert.doesNotMatch((await page('/')).html, /00aa11/);
  const st = await getDesign();
  assert.equal(st.has_unpublished, true);
  assert.equal(st.catalog.schema, 1);
  const pub = await admin('POST', 'design-publish', { rev: 1 });
  assert.equal(pub.status, 200, JSON.stringify(pub.data));
  assert.equal(pub.data.unchanged, false);
  for (const p of ['/', '/greeting.html', '/facility.html', '/register.html', '/post-kbs.html']) assert.match((await page(p)).html, /00aa11/, p);
  assert.equal((await getDesign()).has_unpublished, false);
  assert.equal((await admin('POST', 'design-publish', { rev: 1 })).data.unchanged, true); // 같은 내용은 기록을 늘리지 않음
  assert.equal((await getDesign()).history.length, 1);
});

test('디자인: 잘못된 값 거부, 다른 기기에서 먼저 저장하면 충돌', async () => {
  const bad = await admin('POST', 'design-draft', { data: { schema: 1, theme: { colors: { accent: '</style><script>' } } }, rev: 1 });
  assert.equal(bad.status, 400);
  assert.equal(bad.data.error, 'invalid_design');
  const notUploaded = { schema: 1, sections: { index: { items: { cta: { background: { image: 'https://evil.example/x.jpg' } } } } } };
  assert.equal((await admin('POST', 'design-draft', { data: notUploaded, rev: 1 })).status, 400);
  assert.equal((await admin('POST', 'design-draft', { data: designB, rev: 99 })).data.error, 'draft_conflict');
  assert.equal((await admin('POST', 'design-publish', { rev: 99 })).data.error, 'draft_conflict');
  assert.equal(await draftRev(), 1);
});

test('디자인: 이전 디자인 복구는 임시 저장본으로만, 게시 전 운영 유지, 미게시 내용 보관', async () => {
  await admin('POST', 'design-draft', { data: designB, rev: 1 });
  await admin('POST', 'design-publish', { rev: 2 });
  assert.match((await page('/')).html, /3366cc/);
  const st = await getDesign();
  assert.deepEqual(st.history.map(h => h.kind), ['publish', 'publish']);
  const firstId = st.history[1].id;
  const unpublished = { schema: 1, theme: { spacing: 'wide' } };
  await admin('POST', 'design-draft', { data: unpublished, rev: 2 });
  const r = await admin('POST', 'design-restore', { id: firstId, rev: 3 });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.deepEqual(r.data.data, designA);
  assert.match((await page('/')).html, /3366cc/); // 운영은 아직 그대로
  const after = await getDesign();
  assert.equal(after.history[0].kind, 'draft-backup');
  await admin('POST', 'design-publish', { rev: r.data.rev });
  assert.match((await page('/')).html, /00aa11/);
  assert.equal((await admin('POST', 'design-restore', { id: 'nope', rev: 0 })).status, 400);
  assert.equal((await admin('POST', 'design-restore', { id: '1234567890123-abcdef12', rev: r.data.rev })).status, 404);
});

test('디자인: 기록은 30개까지, 현재 게시본은 지워지지 않음', async () => {
  let rev = await draftRev();
  for (let i = 0; i < 32; i++) {
    const data = { schema: 1, theme: { colors: { accent: `#00aa${String(i).padStart(2, '0')}` } } };
    rev = (await admin('POST', 'design-draft', { data, rev })).data.rev;
    assert.equal((await admin('POST', 'design-publish', { rev })).status, 200);
  }
  const st = await getDesign();
  assert.equal(st.history.length, 30);
  assert.equal(st.history[0].id, st.published.id);
  const exp = (await sync('GET', 'backup')).data;
  assert.equal(Object.keys(exp.design_store.snapshots).length, 30);
});

test('디자인: 글·사진 수정과 충돌 없이 함께 동작', async () => {
  const b = (await admin('GET', 'blocks?page=index')).data.find(x => x.key === 'index.cta.title');
  assert.equal((await admin('PATCH', 'block', { key: b.key, version: b.version, patch: { value: '디자인 후 문구 수정' } })).status, 200);
  const html = (await page('/')).html;
  assert.match(html, /디자인 후 문구 수정/);
  assert.match(html, /id="cms-design"|#00aa31/);
});

test('디자인에 쓰는 사진은 갤러리에서 지워도 파일을 보존', async () => {
  const jpeg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), randomBytes(500)]);
  const up = await admin('POST', 'upload?folder=gallery', jpeg, { raw: true, headers: { 'Content-Type': 'image/jpeg' } });
  const g = await admin('POST', 'gallery', { rows: [{ pane: 'daily', src: up.data.url, storage_path: up.data.path, caption: '배경', title: '배경', sort: -2 }] });
  let rev = await draftRev();
  const data = { schema: 1, sections: { index: { items: { cta: { background: { image: up.data.url } } } } } };
  const saved = await admin('POST', 'design-draft', { data, rev });
  assert.equal(saved.status, 200, JSON.stringify(saved.data));
  rev = saved.data.rev;
  assert.equal((await admin('POST', 'design-publish', { rev })).status, 200);
  assert.equal((await admin('DELETE', `gallery?id=${g.data[0].id}`)).status, 200);
  assert.equal((await fetch(new URL(up.data.url, SITE))).status, 200);
  assert.match((await page('/')).html, new RegExp(`url\\("${up.data.url.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')}"\\)`));
});

test('디자인 동기화: 게시본이 content/design.json 에 기록, PC 수정은 서버에 안 올라가고 덮어씀', async () => {
  assert.equal(runSync().status, 0);
  const file = join(CONTENT, 'design.json');
  const pub = (await getDesign()).published;
  assert.equal(JSON.parse(readFileSync(file, 'utf8')).id, pub.id);
  // 한 번 더: 변경 없으면 그대로
  const ver = (await sync('GET', 'pull?since=-1')).data.ver;
  writeFileSync(file, JSON.stringify({ id: 'x', data: { schema: 1, theme: { colors: { accent: '#ff0000' } } } }));
  // 서버에서 변경이 있어야 pull 이 파일을 다시 쓴다
  let rev = await draftRev();
  rev = (await admin('POST', 'design-draft', { data: designA, rev })).data.rev;
  await admin('POST', 'design-publish', { rev });
  assert.equal(runSync().status, 0);
  assert.notEqual((await sync('GET', 'pull?since=-1')).data.ver, ver);
  assert.deepEqual(JSON.parse(readFileSync(file, 'utf8')).data, designA);
  assert.doesNotMatch((await page('/')).html, /#ff0000/);
});

test('디자인 사본: 저장소 장애 시 content/ 의 디자인 적용, 손상된 사본은 원본 디자인으로', async () => {
  const port = PORT + 101;
  const env = join(WORK, 'nostore2.env');
  writeFileSync(env, `CMS_SITE_URL=http://localhost:${port}\n`);
  const s2 = await startServer({ file: env, extra: { CMS_CONTENT_DIR: CONTENT, CMS_STORE_DIR: '' } }, port);
  try {
    const res = await fetch(`http://localhost:${port}/`);
    assert.equal(res.headers.get('x-cms'), 'content-files');
    assert.match(await res.text(), /00aa11/);
  } finally { s2.kill(); }
  const file = join(CONTENT, 'design.json');
  const good = readFileSync(file, 'utf8');
  writeFileSync(file, '{ 손상');
  const s3 = await startServer({ file: env, extra: { CMS_CONTENT_DIR: CONTENT, CMS_STORE_DIR: '' } }, port);
  try {
    const res = await fetch(`http://localhost:${port}/`);
    assert.equal(res.status, 200);
    assert.doesNotMatch(await res.text(), /00aa11/);
  } finally { s3.kill(); writeFileSync(file, good); }
});

test('디자인 백업·복구: 전체 백업 → 변경 → cms:restore 로 게시본·임시 저장본 복구', async () => {
  const dir = join(WORK, 'restore-backup');
  const script = name => join(ROOT, 'scripts', name);
  const b = spawnSync(process.execPath, [script('cms-backup.mjs'), '--env', ENV_FILE, '--out', dir, '--no-files'], { encoding: 'utf8' });
  assert.equal(b.status, 0, b.stdout + b.stderr);
  const backup = JSON.parse(readFileSync(join(dir, 'backup.json'), 'utf8'));
  assert.deepEqual(backup.doc.design.data, designA);
  assert.deepEqual(backup.design_store.draft.data, designA);

  let rev = await draftRev();
  rev = (await admin('POST', 'design-draft', { data: designB, rev })).data.rev;
  await admin('POST', 'design-publish', { rev });
  assert.match((await page('/')).html, /3366cc/);

  const preview = spawnSync(process.execPath, [script('cms-restore.mjs'), dir, '--env', ENV_FILE], { encoding: 'utf8' });
  assert.equal(preview.status, 0, preview.stdout + preview.stderr);
  assert.match(preview.stdout, /디자인: 게시본 되돌림/);
  assert.match((await page('/')).html, /3366cc/); // 미리보기는 변경 없음

  const apply = spawnSync(process.execPath, [script('cms-restore.mjs'), dir, '--env', ENV_FILE, '--apply', '--yes'], { encoding: 'utf8' });
  assert.equal(apply.status, 0, apply.stdout + apply.stderr);
  assert.match(apply.stdout, /디자인 복구/);
  const html = (await page('/')).html;
  assert.match(html, /00aa11/);
  assert.doesNotMatch(html, /3366cc/);
  const st = await getDesign();
  assert.deepEqual(st.published.data, designA);
  assert.deepEqual(st.draft.data, designA);

  const again = spawnSync(process.execPath, [script('cms-restore.mjs'), dir, '--env', ENV_FILE], { encoding: 'utf8' });
  assert.match(again.stdout, /디자인: 게시본 같음, 임시 저장본 같음/);
});

test('디자인 없는 옛 백업으로 복구해도 현재 디자인 유지', async () => {
  const dir = join(WORK, 'old-backup');
  mkdirSync(dir, { recursive: true });
  const exp = (await sync('GET', 'backup')).data;
  delete exp.doc.design; delete exp.doc.design_history; delete exp.design_store;
  writeFileSync(join(dir, 'backup.json'), JSON.stringify(exp));
  const r = spawnSync(process.execPath, [join(ROOT, 'scripts', 'cms-restore.mjs'), dir, '--env', ENV_FILE, '--apply', '--yes'], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /백업에 디자인 없음/);
  assert.match((await page('/')).html, /00aa11/);
});

test('원본 디자인으로 되돌리기: 게시하면 첫 화면이 원래 색으로', async () => {
  const rev = await draftRev();
  const r = await admin('POST', 'design-restore', { id: 'original', rev });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.deepEqual(r.data.data, { schema: 1 });
  await admin('POST', 'design-publish', { rev: r.data.rev });
  const html = (await page('/')).html;
  assert.doesNotMatch(html, /id="cms-design"/);
  assert.match(html, /--accent|#fcaf3b/);
});

test('추가 섹션 백업·복구: 게시 → 백업 → 삭제 → cms:restore 로 글·사진 복구, 사진 파일 보존', async () => {
  const jpeg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), randomBytes(500)]);
  const up = await admin('POST', 'upload?folder=pages', jpeg, { raw: true, headers: { 'Content-Type': 'image/jpeg' } });
  assert.equal(up.status, 200);
  const g = await admin('POST', 'gallery', { rows: [{ pane: 'daily', src: up.data.url, storage_path: up.data.path, caption: '섹션 사진', title: '섹션 사진', sort: -3 }] });
  const order = ['hero', 'a0000000a', 'join', 'features', 'stats', 'cta', 'news', 'program1', 'program2', 'program3', 'a0000000b', 'map'];
  const design = { schema: 1, sections: { index: { order, added: [
    { id: 'a0000000a', type: 'imageText', title: '복구 시험 섹션', body: '본문', image: up.data.url, imagePosition: 'right' },
    { id: 'a0000000b', type: 'gallery', title: '사진 모음', photos: [up.data.url] },
  ], items: { news: { removed: true }, program1: { imageWidth: '40', textSize: 'large' } } } } };
  let rev = await draftRev();
  const saved = await admin('POST', 'design-draft', { data: design, rev });
  assert.equal(saved.status, 200, JSON.stringify(saved.data));
  rev = saved.data.rev;
  assert.equal((await admin('POST', 'design-publish', { rev })).status, 200);
  const live = (await page('/')).html;
  assert.match(live, /복구 시험 섹션/);
  assert.ok(live.indexOf('data-cha-section="a0000000a"') < live.indexOf('index.join.title'));

  // 갤러리에서 같은 사진을 지워도 디자인이 쓰는 파일은 남아야 함
  assert.equal((await admin('DELETE', `gallery?id=${g.data[0].id}`)).status, 200);
  assert.equal((await fetch(new URL(up.data.url, SITE))).status, 200);

  assert.equal(runSync().status, 0);
  assert.equal(JSON.parse(readFileSync(join(CONTENT, 'design.json'), 'utf8')).data.sections.index.added.length, 2);

  const dir = join(WORK, 'section-backup');
  const script = name => join(ROOT, 'scripts', name);
  assert.equal(spawnSync(process.execPath, [script('cms-backup.mjs'), '--env', ENV_FILE, '--out', dir, '--no-files'], { encoding: 'utf8' }).status, 0);

  rev = await draftRev();
  rev = (await admin('POST', 'design-draft', { data: { schema: 1 }, rev })).data.rev;
  await admin('POST', 'design-publish', { rev });
  assert.doesNotMatch((await page('/')).html, /복구 시험 섹션/);

  const apply = spawnSync(process.execPath, [script('cms-restore.mjs'), dir, '--env', ENV_FILE, '--apply', '--yes'], { encoding: 'utf8' });
  assert.equal(apply.status, 0, apply.stdout + apply.stderr);
  const back = (await page('/')).html;
  assert.match(back, /복구 시험 섹션/);
  assert.match(back, /\[data-cha-section="news"\]\{display:none!important\}/);
  assert.ok(back.indexOf('data-cha-section="a0000000a"') < back.indexOf('index.join.title'));
  assert.deepEqual((await getDesign()).published.data.sections.index.order, order);

  // 화면에서 쓰는 이전 디자인 복구 경로도 확인: 빈 디자인 게시 기록으로 되돌리면 섹션이 사라지고, 다시 되돌릴 수 있음
  const st = await getDesign();
  const withSections = st.published.id;
  const empty = st.history.find(h => h.kind === 'publish' && h.id !== withSections);
  const r1 = await admin('POST', 'design-restore', { id: empty.id, rev: await draftRev() });
  assert.equal(r1.status, 200);
  await admin('POST', 'design-publish', { rev: r1.data.rev });
  assert.doesNotMatch((await page('/')).html, /복구 시험 섹션/);
  const r2 = await admin('POST', 'design-restore', { id: withSections, rev: r1.data.rev });
  assert.equal(r2.status, 200, JSON.stringify(r2.data));
  await admin('POST', 'design-publish', { rev: r2.data.rev });
  assert.match((await page('/')).html, /복구 시험 섹션/);
  // 이후 시험을 위해 원본 디자인으로
  const r3 = await admin('POST', 'design-restore', { id: 'original', rev: r2.data.rev });
  await admin('POST', 'design-publish', { rev: r3.data.rev });
});

test('메뉴 백업·복구: 게시 → 동기화 사본 → 백업 → 초기화 → 복구, 이전 디자인 되돌리기', async () => {
  const menu = {
    main: { order: ['about', 'index', 'gallery', 'contact', 'news', 'info', 'register-adult'], children: ['greeting', 'instructor', 'philosophy', 'facility'], items: { gallery: { label: '사진첩' }, contact: { hidden: true } } },
    legacy: { items: { news: { label: '옛 소식' } } },
  };
  const design = { schema: 1, menu };
  let rev = await draftRev();
  const saved = await admin('POST', 'design-draft', { data: design, rev });
  assert.equal(saved.status, 200, JSON.stringify(saved.data));
  assert.deepEqual(saved.data.data.menu, menu);
  rev = saved.data.rev;
  assert.doesNotMatch((await page('/news.html')).html, /사진첩/); // 임시 저장은 홈페이지에 영향 없음
  assert.equal((await admin('POST', 'design-publish', { rev })).status, 200);
  const live = (await page('/news.html')).html;
  assert.match(live, /<a href="gallery\.html">사진첩<\/a>/);
  assert.doesNotMatch(live, /<a href="contact\.html">/);
  assert.match((await page('/gallery.html')).html, /<a href="contact\.html">오시는 길<\/a>/); // 다른 구성은 그대로

  assert.equal(runSync().status, 0);
  assert.deepEqual(JSON.parse(readFileSync(join(CONTENT, 'design.json'), 'utf8')).data.menu, menu);

  const dir = join(WORK, 'menu-backup');
  const script = name => join(ROOT, 'scripts', name);
  assert.equal(spawnSync(process.execPath, [script('cms-backup.mjs'), '--env', ENV_FILE, '--out', dir, '--no-files'], { encoding: 'utf8' }).status, 0);
  rev = await draftRev();
  rev = (await admin('POST', 'design-draft', { data: { schema: 1 }, rev })).data.rev;
  await admin('POST', 'design-publish', { rev });
  assert.doesNotMatch((await page('/news.html')).html, /사진첩/);

  const apply = spawnSync(process.execPath, [script('cms-restore.mjs'), dir, '--env', ENV_FILE, '--apply', '--yes'], { encoding: 'utf8' });
  assert.equal(apply.status, 0, apply.stdout + apply.stderr);
  assert.match((await page('/news.html')).html, /사진첩/);
  assert.deepEqual((await getDesign()).published.data.menu, menu);

  const st = await getDesign();
  const empty = st.history.find(h => h.kind === 'publish' && h.id !== st.published.id);
  const r1 = await admin('POST', 'design-restore', { id: empty.id, rev: await draftRev() });
  await admin('POST', 'design-publish', { rev: r1.data.rev });
  assert.doesNotMatch((await page('/news.html')).html, /사진첩/);
  const r2 = await admin('POST', 'design-restore', { id: st.published.id, rev: r1.data.rev });
  await admin('POST', 'design-publish', { rev: r2.data.rev });
  assert.match((await page('/news.html')).html, /사진첩/);
  const r3 = await admin('POST', 'design-restore', { id: 'original', rev: r2.data.rev });
  await admin('POST', 'design-publish', { rev: r3.data.rev });
  assert.doesNotMatch((await page('/news.html')).html, /cms-design-menu|사진첩/);
});

/* ── 미리보기 ─────────────────────────────────────────────── */
async function preview(query) {
  const res = await fetch(`${SITE}/api/admin/preview?${query}`, { headers: cookie ? { Cookie: cookie } : {} });
  return { status: res.status, csp: res.headers.get('content-security-policy'), cache: res.headers.get('cache-control'), html: await res.text() };
}
const stripPreview = h => h.replace('<base href="/">', '').replace('<script src="/admin/js/preview-frame.js"></script>', '');

test('미리보기: 로그인 필요, 격리 헤더, 저장되지 않음', async () => {
  const saved = cookie;
  cookie = '';
  assert.equal((await preview('page=index')).status, 401);
  assert.equal((await admin('POST', 'design-preview', { data: designA })).status, 401);
  cookie = saved;
  assert.equal((await admin('POST', 'design-preview', { data: designA }, { headers: { 'X-CMS': '' } })).status, 403);
  assert.equal((await admin('POST', 'design-preview', { data: { schema: 1, theme: { css: 'x' } } })).status, 400);
  const p = await preview('page=index');
  assert.equal(p.status, 200);
  assert.match(p.csp, /sandbox allow-scripts/);
  assert.doesNotMatch(p.csp, /allow-same-origin/);
  assert.match(p.csp, /frame-ancestors 'self'/);
  assert.equal(p.cache, 'no-store');
});

test('미리보기는 게시본·임시 저장본·콘텐츠 버전·홈페이지에 영향 없음', async () => {
  const before = { st: await getDesign(), ver: (await sync('GET', 'pull?since=-1')).data.ver, home: (await page('/')).html };
  assert.equal((await admin('POST', 'design-preview', { data: designB })).status, 200);
  assert.match((await preview('page=index')).html, /3366cc/);
  assert.match((await preview('page=facility')).html, /3366cc/);
  assert.match((await preview('post=kbs')).html, /3366cc/);
  const st = await getDesign();
  assert.deepEqual(st.draft, before.st.draft);
  assert.deepEqual(st.published, before.st.published);
  assert.deepEqual(st.history, before.st.history);
  assert.equal((await sync('GET', 'pull?since=-1')).data.ver, before.ver);
  assert.equal((await page('/')).html, before.home);
});

test('미리보기 화면은 게시 후 실제 페이지와 동일 (추가 태그 2개 제외, 모든 페이지)', async () => {
  const design = { schema: 1, theme: { colors: { accent: '#00aa11', dark: '#0b2545' }, fonts: { heading: 'nanum-gothic' }, button: { shape: 'square', size: 'large' }, spacing: 'wide' } };
  await admin('POST', 'design-preview', { data: design });
  const list = [['', 'page=index'], ['greeting.html', 'page=greeting'], ['facility.html', 'page=facility'], ['register.html', 'page=register'], ['gallery.html', 'page=gallery'], ['post-kbs.html', 'post=kbs']];
  const views = {};
  for (const [, q] of list) views[q] = (await preview(q)).html;
  let rev = await draftRev();
  rev = (await admin('POST', 'design-draft', { data: design, rev })).data.rev;
  await admin('POST', 'design-publish', { rev });
  for (const [url, q] of list) assert.equal(stripPreview(views[q]), (await page(`/${url}`)).html, q);
});

test('사범 프로필: 추가·수정·공개·순서·삭제, 충돌 방지, 변경 기록 복구', async () => {
  assert.equal((await admin('GET', 'instructors')).data.length, 0);
  assert.doesNotMatch((await page('/instructor.html')).html, /<section class="staff-section">/);
  assert.equal((await admin('POST', 'instructor', { name: '' })).status, 400); // 이름 필수
  assert.equal((await admin('POST', 'instructor', { name: 'x', photo_url: 'javascript:alert(1)' })).status, 400);
  const a = (await admin('POST', 'instructor', { name: '시험 사범 A', role: '블루관 사범', career: '경력 A', licenses: '4단', intro: '소개 A', is_published: true })).data;
  const b = (await admin('POST', 'instructor', { name: '시험 사범 B', is_published: false })).data;
  assert.deepEqual([a.sort, b.sort], [0, 1]);
  let html = (await page('/instructor.html')).html;
  assert.match(html, /시험 사범 A/);
  assert.doesNotMatch(html, /시험 사범 B/); // 비공개
  const b2 = (await admin('PATCH', 'instructor', { id: b.id, version: b.version, patch: { is_published: true } })).data;
  assert.equal((await admin('PATCH', 'instructor', { id: b.id, version: b.version, patch: { name: '옛 버전' } })).status, 409);
  const order = await admin('POST', 'instructors-order', { ids: [b.id, a.id] });
  assert.equal(order.status, 200);
  html = (await page('/instructor.html')).html;
  assert.ok(html.indexOf('시험 사범 B') < html.indexOf('시험 사범 A'));
  assert.equal((await admin('POST', 'instructors-order', { ids: [b.id, 'nope'] })).status, 409);
  // 삭제 → 변경 기록으로 되돌리기
  const cur = (await admin('GET', 'instructors')).data.find(x => x.id === a.id);
  assert.equal((await admin('DELETE', `instructor?id=${a.id}`)).status, 200);
  assert.doesNotMatch((await page('/instructor.html')).html, /시험 사범 A/);
  const rev = (await admin('GET', 'revisions')).data.find(r => r.table_name === 'instructors' && r.row_key === a.id && r.op === 'delete');
  assert.ok(rev);
  assert.equal((await admin('POST', 'restore', { id: rev.id })).status, 200);
  const back = (await admin('GET', 'instructors')).data.find(x => x.id === a.id);
  assert.equal(back.name, cur.name);
  assert.match((await page('/instructor.html')).html, /시험 사범 A/);
  // 동기화 사본: 서버 → content/instructors.json (PC 수정은 올라가지 않고 서버 내용으로 덮어씀)
  assert.equal(runSync().status, 0);
  const file = join(CONTENT, 'instructors.json');
  const copy = JSON.parse(readFileSync(file, 'utf8'));
  assert.deepEqual(copy.map(x => x.name), ['시험 사범 B', '시험 사범 A']);
  writeFileSync(file, JSON.stringify([{ ...copy[0], name: 'PC에서 고친 이름' }]));
  let r = runSync();
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.doesNotMatch((await page('/instructor.html')).html, /PC에서 고친 이름/); // 서버에 올라가지 않음
  // 서버에서 변경이 생기면 사본을 서버 내용으로 다시 씀
  const nb = (await admin('GET', 'instructors')).data.find(x => x.id === b.id);
  await admin('PATCH', 'instructor', { id: nb.id, version: nb.version, patch: { intro: '서버에서 수정' } });
  r = runSync();
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.deepEqual(JSON.parse(readFileSync(file, 'utf8')).map(x => x.name), ['시험 사범 B', '시험 사범 A']);
  // 백업에 포함 → 삭제 후 cms:restore 로 복구
  const dir = join(WORK, 'instructors-backup');
  const script = name => join(ROOT, 'scripts', name);
  assert.equal(spawnSync(process.execPath, [script('cms-backup.mjs'), '--env', ENV_FILE, '--out', dir, '--no-files'], { encoding: 'utf8' }).status, 0);
  assert.equal(Object.keys(JSON.parse(readFileSync(join(dir, 'backup.json'), 'utf8')).doc.instructors).length, 2);
  await admin('DELETE', `instructor?id=${b2.id}`);
  const apply = spawnSync(process.execPath, [script('cms-restore.mjs'), dir, '--env', ENV_FILE, '--apply', '--yes'], { encoding: 'utf8' });
  assert.equal(apply.status, 0, apply.stdout + apply.stderr);
  assert.match(apply.stdout, /instructors: 다시 추가 1/);
  assert.equal((await admin('GET', 'instructors')).data.length, 2);
  // 정리 (다음 시험에 영향 없도록)
  for (const x of (await admin('GET', 'instructors')).data) await admin('DELETE', `instructor?id=${x.id}`);
});

test('태권도 정보: 작성·수정·공개·삭제, 도장 소식과 분리, 충돌 방지, 동기화 사본·백업 복구', async () => {
  assert.equal((await admin('GET', 'infos')).data.length, 0);
  assert.match((await page('/info.html')).html, /아직 등록된 태권도 정보가 없습니다/);
  assert.equal((await admin('POST', 'info', { title: '' })).status, 400); // 제목 필수
  assert.equal((await admin('POST', 'info', { title: 'x', published_on: '2026-12-06', cover_url: 'javascript:alert(1)' })).status, 400);
  const a = (await admin('POST', 'info', { title: '시험 정보 A', category: '심사 안내', published_on: '2026-12-01', excerpt: '요약 A', body_html: '<p>본문 A</p><img src=x onerror=alert(1)>', is_published: true })).data;
  const b = (await admin('POST', 'info', { title: '시험 정보 B', published_on: '2026-12-05', body_html: '<p>본문 B</p>', is_published: false })).data;
  assert.match(a.slug, /^\d{8}-[0-9a-f]{4}$/);
  assert.equal(b.category, '태권도 정보');
  // 로그인 없이는 불가
  const saved = cookie; cookie = '';
  assert.equal((await admin('GET', 'infos')).status, 401);
  assert.equal((await admin('POST', 'info', { title: 'x', published_on: '2026-12-06' })).status, 401);
  cookie = saved;
  let list = (await page('/info.html')).html;
  assert.match(list, /시험 정보 A/);
  assert.doesNotMatch(list, /시험 정보 B|아직 등록된/); // 비공개
  const pa = await page(`/info-${a.slug}.html`);
  assert.equal(pa.status, 200);
  assert.match(pa.html, /<h1 class="article-title">시험 정보 A<\/h1>/);
  assert.match(pa.html, /<p>본문 A<\/p>/);
  assert.doesNotMatch(pa.html, /onerror/);
  assert.equal((await page(`/info-${b.slug}.html`)).status, 404);
  assert.doesNotMatch((await page('/news.html')).html, /시험 정보/); // 도장 소식과 분리
  assert.equal((await page(`/post-${a.slug}.html`)).status, 404);
  // 공개 전환 → 최신순, 옛 버전 저장은 충돌
  const b2 = (await admin('PATCH', 'info', { id: b.id, version: b.version, patch: { is_published: true } })).data;
  assert.equal((await admin('PATCH', 'info', { id: b.id, version: b.version, patch: { title: '옛 버전' } })).status, 409);
  list = (await page('/info.html')).html;
  assert.ok(list.indexOf('시험 정보 B') < list.indexOf('시험 정보 A'));
  const full = (await admin('GET', `info?id=${a.id}`)).data;
  assert.match(full.body_html, /본문 A/);
  // 동기화 사본: 서버 → content/info/ (한 방향)
  assert.equal(runSync().status, 0);
  const jf = join(CONTENT, 'info', `${a.slug}.json`);
  assert.equal(JSON.parse(readFileSync(jf, 'utf8')).title, '시험 정보 A');
  assert.match(readFileSync(join(CONTENT, 'info', `${a.slug}.body.html`), 'utf8'), /본문 A/);
  writeFileSync(jf, JSON.stringify({ ...JSON.parse(readFileSync(jf, 'utf8')), title: 'PC에서 고친 제목' }));
  let r = runSync();
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.doesNotMatch((await page('/info.html')).html, /PC에서 고친 제목/);
  // 백업 → 삭제 → 변경 기록 / cms:restore 로 복구
  const dir = join(WORK, 'info-backup');
  const script = name => join(ROOT, 'scripts', name);
  assert.equal(spawnSync(process.execPath, [script('cms-backup.mjs'), '--env', ENV_FILE, '--out', dir, '--no-files'], { encoding: 'utf8' }).status, 0);
  assert.equal((await admin('DELETE', `info?id=${a.id}`)).status, 200);
  assert.equal((await page(`/info-${a.slug}.html`)).status, 404);
  const rev = (await admin('GET', 'revisions')).data.find(x => x.table_name === 'info_posts' && x.row_key === a.id && x.op === 'delete');
  assert.equal((await admin('POST', 'restore', { id: rev.id })).status, 200);
  assert.match((await page(`/info-${a.slug}.html`)).html, /본문 A/);
  await admin('DELETE', `info?id=${b2.id}`);
  const apply = spawnSync(process.execPath, [script('cms-restore.mjs'), dir, '--env', ENV_FILE, '--apply', '--yes'], { encoding: 'utf8' });
  assert.equal(apply.status, 0, apply.stdout + apply.stderr);
  assert.match(apply.stdout, /info_posts: 다시 추가 1/);
  assert.match((await page(`/info-${b.slug}.html`)).html, /본문 B/);
  // 서버에서 지운 글의 사본은 content/ 에서 치움
  for (const x of (await admin('GET', 'infos')).data) await admin('DELETE', `info?id=${x.id}`);
  r = runSync();
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.ok(!existsSync(jf));
});

test('기관 배너: 기본 목록은 처음 한 번만, 추가·수정·순서·공개·삭제, 주소 검증, 동기화 사본', async () => {
  const { DEFAULT_ORGS } = await import('../api/_lib/orgs.js');
  const area = html => html.split('<div data-cms-list="index-orgs">')[1].split('<div id="cha-footer-placeholder">')[0];
  // 넣기 전: 페이지에 적힌 기본 배너
  assert.equal((await admin('GET', 'orgs')).data.length, 0);
  assert.match(area((await page('/')).html), /국기원/);
  const s1 = await sync('POST', 'seed', { orgs: DEFAULT_ORGS });
  assert.equal(s1.data.orgs, 5);
  assert.equal((await sync('POST', 'seed', { orgs: DEFAULT_ORGS })).data.orgs, 0); // 두 번 넣지 않음
  let orgs = (await admin('GET', 'orgs')).data;
  assert.deepEqual(orgs.map(o => o.name), DEFAULT_ORGS.map(o => o.name));
  let home = area((await page('/')).html);
  for (const o of DEFAULT_ORGS) assert.ok(home.includes(`href="${o.link_url}" target="_blank" rel="noopener noreferrer"`), o.name);
  // 주소 검증
  assert.equal((await admin('POST', 'org', { name: 'x', link_url: 'javascript:alert(1)' })).status, 400);
  assert.equal((await admin('POST', 'org', { name: 'x', link_url: '/news.html' })).status, 400);
  assert.equal((await admin('POST', 'org', { name: 'x', link_url: 'https://nodot' })).status, 400);
  assert.equal((await admin('POST', 'org', { name: '', link_url: 'https://a.example.org' })).status, 400);
  // 추가 → 맨 뒤, 사진, 순서 변경, 비공개
  const n = (await admin('POST', 'org', { name: '시험 기관', link_url: 'https://test.example.org', image_url: '/images/logo.jpg', is_published: true })).data;
  assert.equal(n.sort, 5);
  home = area((await page('/')).html);
  assert.ok(home.indexOf('태권도원') < home.indexOf('시험 기관'));
  assert.match(home, /<img src="\/images\/logo\.jpg" alt="시험 기관"/);
  orgs = (await admin('GET', 'orgs')).data;
  assert.equal((await admin('POST', 'orgs-order', { ids: [n.id, ...orgs.filter(o => o.id !== n.id).map(o => o.id)] })).status, 200);
  home = area((await page('/')).html);
  assert.ok(home.indexOf('시험 기관') < home.indexOf('국기원'));
  const kk = (await admin('GET', 'orgs')).data.find(o => o.name === '국기원');
  await admin('PATCH', 'org', { id: kk.id, version: kk.version, patch: { is_published: false } });
  assert.equal((await admin('PATCH', 'org', { id: kk.id, version: kk.version, patch: { name: '옛 버전' } })).status, 409);
  assert.doesNotMatch(area((await page('/')).html), /국기원/);
  // 동기화 사본
  assert.equal(runSync().status, 0);
  const copy = JSON.parse(readFileSync(join(CONTENT, 'orgs.json'), 'utf8'));
  assert.equal(copy[0].name, '시험 기관');
  assert.equal(copy.length, 6);
  // 모두 삭제하면 영역이 사라지고, 다시 seed 해도 기본 목록이 되살아나지 않음
  for (const o of (await admin('GET', 'orgs')).data) assert.equal((await admin('DELETE', `org?id=${o.id}`)).status, 200);
  assert.doesNotMatch((await page('/')).html, /class="cha-orgs"/);
  assert.equal((await sync('POST', 'seed', { orgs: DEFAULT_ORGS })).data.orgs, 0);
  assert.equal((await admin('GET', 'orgs')).data.length, 0);
  assert.equal(runSync().status, 0);
  assert.deepEqual(JSON.parse(readFileSync(join(CONTENT, 'orgs.json'), 'utf8')), []);
  // 변경 기록으로 하나 되살리기
  const rev = (await admin('GET', 'revisions')).data.find(x => x.table_name === 'org_links' && x.op === 'delete' && x.old_data.name === '세계태권도연맹');
  assert.equal((await admin('POST', 'restore', { id: rev.id })).status, 200);
  assert.match(area((await page('/')).html), /세계태권도연맹/);
});

test('메뉴: 태권도 정보 추가 전에 저장한 메뉴 순서도 그대로 적용 (새 메뉴는 도장 소식 뒤)', async () => {
  const old = { schema: 1, menu: { main: { order: ['about', 'index', 'gallery', 'contact', 'news', 'register-adult'] } } };
  const rev = (await admin('POST', 'design-draft', { data: old, rev: await draftRev() })).data.rev;
  assert.equal((await admin('POST', 'design-publish', { rev })).status, 200);
  const nav = (await page('/news.html')).html.match(/id="navLinks"[\s\S]*?<\/button>/)[0];
  const hrefs = [...nav.matchAll(/href="([^"]+)"/g)].map(m => m[1]).filter(h => !h.startsWith('#'));
  assert.deepEqual(hrefs.filter(h => !['instructor.html', 'greeting.html', 'philosophy.html', 'facility.html'].includes(h)),
    ['index.html', 'gallery.html', 'contact.html', 'news.html', 'info.html', 'register-adult.html']);
  assert.ok(nav.indexOf('cha-nav-dropdown') < nav.indexOf('index.html'));
  const r = (await admin('POST', 'design-restore', { id: 'original', rev: await draftRev() })).data;
  await admin('POST', 'design-publish', { rev: r.rev });
});

test('페이지 문구 이름·종류 맞춤: 내용은 그대로, 바뀔 것 없으면 저장하지 않음', async () => {
  const before = (await sync('GET', 'pull?since=-1')).data;
  const k = 'index.stat4.num';
  const r = await sync('POST', 'block-meta', { blocks: [{ key: k, page: 'index', label: '바뀐 이름', type: 'number', sort: before.doc.blocks[k].sort }] });
  assert.deepEqual(r.data.changed.map(c => c.key), [k]);
  const mid = (await sync('GET', 'pull?since=-1')).data;
  assert.equal(mid.doc.blocks[k].label, '바뀐 이름');
  assert.equal(mid.doc.blocks[k].value, before.doc.blocks[k].value);
  assert.equal(mid.doc.blocks[k].version, before.doc.blocks[k].version);
  const src = extractAll().blocks.find(b => b.key === k);
  await sync('POST', 'block-meta', { blocks: [src] });
  const after = (await sync('GET', 'pull?since=-1')).data;
  assert.equal(after.doc.blocks[k].type, 'text');
  const none = await sync('POST', 'block-meta', { blocks: [src] });
  assert.deepEqual(none.data.changed, []);
  assert.equal((await sync('GET', 'pull?since=-1')).data.ver, after.ver);
  assert.equal((await sync('POST', 'block-meta', { blocks: [{ ...src, type: 'script' }] })).status, 400);
});

test('디자인 기능 후에도 기존 글·갤러리·문구 데이터 유지', async () => {
  const exp = (await sync('GET', 'backup')).data;
  const src = extractAll();
  assert.equal(Object.keys(exp.doc.blocks).length, src.blocks.length);
  for (const s of src.posts) assert.ok(Object.values(exp.doc.posts).some(p => p.slug === s.slug), s.slug);
  assert.ok(Object.keys(exp.doc.gallery).length >= src.gallery.length);
  assert.ok(exp.revisions.length > 0);
  assert.equal((await admin('GET', 'me')).data.username, 'master');
});

test('모든 기기에서 로그아웃', async () => {
  assert.equal((await admin('POST', 'logout-all', {})).status, 200);
  assert.equal((await admin('GET', 'me')).status, 401);
});

test('실제 저장소: 시험 데이터 정리, 기존 키 변화 없음', { skip: !REAL }, async () => {
  server.kill();
  const r = await cleanupReal();
  console.log(`정리: 키 ${r.keys}개, 사진 ${r.files}개 삭제`);
  assert.ok(r.keys > 0);
  assert.equal(r.left, 0);
  assert.deepEqual(await otherKeys(), prodKeysBefore);
});
