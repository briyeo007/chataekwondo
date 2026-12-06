// 디자인 데이터 형식과 검증.
// 관장님이 고른 값만 저장한다: 색상(#rrggbb), 정해진 목록의 글꼴·모양·여백, 업로드된 사진.
// HTML·CSS·JavaScript 를 입력받는 항목은 없으며, 형식에 없는 값이나 항목은 저장을 거부한다.
// 기본값과 같은 항목은 저장하지 않으므로 "아무것도 바꾸지 않은 디자인" = { schema: 1 } 이다.
import { HttpError } from './content.js';

export const SCHEMA_VERSION = 1;
const MAX_JSON = 100 * 1024;
const MAX_LABEL = 30;
const MAX_TOP_LABEL = 15; // 가로로 나란히 표시되는 상단 메뉴는 더 짧게

export const DEFAULT_COLORS = Object.freeze({ accent: '#fcaf3b', dark: '#14171c', light: '#f8f8f8', page: '#ffffff' });

const gf = family => `https://fonts.googleapis.com/css2?family=${family}&display=swap`;
export const FONTS = Object.freeze({
  'noto-sans-kr': { label: '노토 산스', stack: "'Noto Sans KR', sans-serif", href: null }, // 모든 페이지에서 이미 불러옴
  'nanum-gothic': { label: '나눔고딕', stack: "'Nanum Gothic', sans-serif", href: gf('Nanum+Gothic:wght@400;700;800') },
  'nanum-myeongjo': { label: '나눔명조', stack: "'Nanum Myeongjo', serif", href: gf('Nanum+Myeongjo:wght@400;700;800') },
  'gothic-a1': { label: '고딕 A1', stack: "'Gothic A1', sans-serif", href: gf('Gothic+A1:wght@400;500;700;900') },
  'ibm-plex-sans-kr': { label: 'IBM 플렉스', stack: "'IBM Plex Sans KR', sans-serif", href: gf('IBM+Plex+Sans+KR:wght@400;500;700') },
  'gowun-dodum': { label: '고운돋움', stack: "'Gowun Dodum', sans-serif", href: gf('Gowun+Dodum') },
  'black-han-sans': { label: '검은고딕 (제목용)', stack: "'Black Han Sans', sans-serif", href: gf('Black+Han+Sans') },
});

export const BUTTON_SHAPES = ['original', 'square', 'rounded', 'pill'];
export const BUTTON_SIZES = ['original', 'small', 'large'];
export const SPACING = ['original', 'compact', 'wide'];
export const TEXT_ALIGN = ['left', 'center', 'right'];
export const IMAGE_POSITION = ['left', 'right', 'top'];
export const IMAGE_WIDTH = ['original', '30', '40', '50', '60'];
export const TEXT_SIZE = ['original', 'small', 'large'];

const CONTENT_CAPS = ['background', 'spacing', 'textAlign', 'textSize'];
const PROGRAM_CAPS = ['background', 'spacing', 'textAlign', 'textSize', 'imagePosition', 'imageWidth'];

/** 새로 추가할 수 있는 섹션 틀. fields: 관장님이 입력하는 글·사진 항목 */
export const SECTION_TEMPLATES = Object.freeze({
  text: { label: '글', desc: '제목과 설명 글', caps: CONTENT_CAPS, fields: ['title', 'body'], padding: 72, align: 'center' },
  imageText: { label: '사진 + 글', desc: '사진 한 장과 제목·설명', caps: PROGRAM_CAPS, fields: ['title', 'body', 'image', 'imageAlt'], padding: 72, align: 'left', image: 'left' },
  cta: { label: '안내 + 버튼', desc: '눈에 띄는 안내 문구와 버튼', caps: CONTENT_CAPS, fields: ['title', 'body', 'buttonLabel', 'buttonHref'], padding: 64, align: 'center', lightText: true },
  gallery: { label: '사진 모음', desc: '사진 최대 6장', caps: ['background', 'spacing'], fields: ['title', 'photos'], padding: 64 },
});
/** 추가 섹션의 버튼이 연결될 수 있는 곳 (직접 주소 입력 없음) */
export const BUTTON_TARGETS = Object.freeze([
  { href: 'register-adult.html', label: '성인반 가입 신청' },
  { href: 'register-kids.html', label: '유소년반 가입 신청' },
  { href: 'register.html', label: '가입 안내' },
  { href: 'greeting.html', label: '대표사범 인사말' },
  { href: 'instructor.html', label: '지도자 소개' },
  { href: 'gallery.html', label: '갤러리' },
  { href: 'contact.html', label: '오시는 길' },
  { href: 'news.html', label: '도장 소식' },
  { href: 'info.html', label: '태권도 정보' },
  { href: 'tel:01031809209', label: '블루관 전화' },
  { href: 'tel:01049529397', label: '레드관 전화' },
]);
const MAX_ADDED = 10;
const MAX_PHOTOS = 6;
const LIMITS = { title: 100, body: 2000, imageAlt: 200, buttonLabel: 30 };

/** 메인 페이지 섹션 (원래 화면 순서). padding: 원본의 위아래 여백(px) */
export const INDEX_SECTIONS = Object.freeze([
  { id: 'hero', label: '첫 화면 영상', caps: [] },
  { id: 'join', label: '가입 신청 안내', caps: CONTENT_CAPS, padding: 56, align: 'center' },
  { id: 'features', label: '특징 3가지', caps: CONTENT_CAPS, padding: 64, align: 'center' },
  { id: 'stats', label: '숫자 소개', caps: ['background'] },
  { id: 'cta', label: '체험 권유', caps: CONTENT_CAPS, padding: 64, align: 'center' },
  { id: 'news', label: '최근 도장 소식', caps: ['background', 'spacing'], padding: 64 },
  { id: 'program1', label: '프로그램 1', caps: PROGRAM_CAPS, padding: 72, align: 'left', image: 'left' },
  { id: 'program2', label: '프로그램 2', caps: PROGRAM_CAPS, padding: 72, align: 'left', image: 'right' },
  { id: 'program3', label: '프로그램 3', caps: PROGRAM_CAPS, padding: 72, align: 'left', image: 'left' },
  { id: 'map', label: '오시는 길 지도', caps: ['background', 'spacing'], padding: 64 },
]);
const SECTION_IDS = INDEX_SECTIONS.map(s => s.id);
const ADDED_ID = /^a[0-9a-f]{8}$/;

/** 메뉴는 현재 페이지마다 3가지 구성이 있으며, 통일하지 않고 구성별로 따로 관리한다. */
const link = (key, label) => ({ key, label });
const ABOUT_LABEL = '도장 소개';
export const MENU_VARIANTS = Object.freeze({
  main: {
    label: '기본 메뉴',
    desc: '메인 화면, 대표사범 인사말, 교육 철학, 시설 안내, 도장 소식, 가입 신청서, 대부분의 소식 글',
    preview: { page: 'index', label: '메인 화면' },
    top: [link('index', 'HOME'), link('about', ABOUT_LABEL), link('gallery', '갤러리'), link('contact', '오시는 길'), link('news', '도장 소식'), link('info', '태권도 정보'), link('register-adult', '가입 신청')],
    children: [link('instructor', '지도자 소개'), link('greeting', '대표사범 인사말'), link('philosophy', '교육 철학'), link('facility', '시설 안내')],
  },
  register: {
    label: '가입 안내 연결 메뉴',
    desc: '갤러리, 지도자 소개, 오시는 길, 가입 안내',
    preview: { page: 'gallery', label: '갤러리' },
    top: [link('index', 'HOME'), link('about', ABOUT_LABEL), link('gallery', '갤러리'), link('contact', '오시는 길'), link('news', '도장 소식'), link('info', '태권도 정보'), link('register', '가입 신청')],
    children: [link('instructor', '지도자 소개'), link('greeting', '대표사범 인사말'), link('philosophy', '교육 철학'), link('facility', '시설 안내')],
  },
  legacy: {
    label: '이전 소식 글 메뉴',
    desc: '예전에 올린 소식 글 7개',
    preview: { posts: ['france-millau', 'water-sports', 'kbs', 'france-cagnes', '4th-degree', 'disability-class', 'poomsae-tournament'], label: '이전 소식 글 예시' },
    top: [link('index', 'HOME'), link('about', ABOUT_LABEL), link('news', '도장 소식'), link('info', '태권도 정보'), link('register-adult', '가입 신청')],
    children: [link('greeting', '대표사범 인사말'), link('philosophy', '차 태권도의 철학 및 교육 목표'), link('facility', '도장 시설 안내'), link('directions', '오시는 길')],
  },
});

/** 다음 단계의 편집 화면이 선택지를 그릴 때 쓰는 목록 */
export const DESIGN_CATALOG = Object.freeze({
  schema: SCHEMA_VERSION,
  colors: DEFAULT_COLORS,
  fonts: Object.fromEntries(Object.entries(FONTS).map(([id, f]) => [id, f.label])),
  buttonShapes: BUTTON_SHAPES, buttonSizes: BUTTON_SIZES, spacing: SPACING,
  textAlign: TEXT_ALIGN, imagePosition: IMAGE_POSITION, imageWidth: IMAGE_WIDTH, textSize: TEXT_SIZE,
  sections: { index: INDEX_SECTIONS },
  templates: SECTION_TEMPLATES, buttonTargets: BUTTON_TARGETS,
  limits: { added: MAX_ADDED, photos: MAX_PHOTOS, menuTop: MAX_TOP_LABEL, menuChild: MAX_LABEL, ...LIMITS },
  menus: MENU_VARIANTS,
});

export const emptyDesign = () => ({ schema: SCHEMA_VERSION });

const fail = message => { throw new HttpError(400, 'invalid_design', message); };
const isObj = v => !!v && typeof v === 'object' && !Array.isArray(v);
const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);

function known(obj, keys, where) {
  if (!isObj(obj)) fail(`${where}: 형식 오류`);
  for (const k of Object.keys(obj)) if (!keys.includes(k)) fail(`${where}: 허용되지 않은 항목입니다 (${k.slice(0, 40)})`);
}
function oneOf(v, list, where) {
  if (typeof v !== 'string' || !list.includes(v)) fail(`${where}: 허용되지 않은 값입니다`);
  return v;
}
function color(v, where) {
  if (typeof v !== 'string' || !/^#[0-9a-f]{6}$/i.test(v)) fail(`${where}: 색상 형식 오류 (#rrggbb)`);
  return v.toLowerCase();
}

// 사진 주소는 CSS 안에 들어가므로 따옴표·괄호·공백이 들어갈 수 없는 문자만 허용한다
function imageUrl(v, where, mediaUrls) {
  if (typeof v !== 'string' || v.length > 1000 || v.includes('..')
    || !/^(?:https:\/\/[a-z0-9.-]+)?\/[A-Za-z0-9._~/-]+\.(?:jpe?g|png|webp)$/i.test(v)) fail(`${where}: 사진 주소 형식 오류`);
  if (mediaUrls && !v.startsWith('/images/') && !mediaUrls.has(v)) fail(`${where}: 업로드되지 않은 사진입니다`);
  return v;
}

/** 전체 목록의 순서를 바꾼 배열만 허용. 원래 순서와 같으면 null */
function permutation(v, ids, where) {
  if (!Array.isArray(v) || v.length !== ids.length || new Set(v).size !== ids.length || !v.every(x => typeof x === 'string' && ids.includes(x))) {
    fail(`${where}: 순서 정보 오류`);
  }
  return v.every((x, i) => x === ids[i]) ? null : [...v];
}

function label(v, where, max) {
  if (typeof v !== 'string') fail(`${where}: 형식 오류`);
  const s = v.trim();
  if (!s || s.length > max) fail(`${where}: 메뉴 이름은 1~${max}자로 입력해 주세요`);
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f\u007f<>]/.test(s)) fail(`${where}: 사용할 수 없는 문자가 있습니다`);
  return s;
}

function theme(raw) {
  known(raw, ['colors', 'fonts', 'button', 'spacing'], '전체 디자인');
  const out = {};
  if (raw.colors !== undefined) {
    known(raw.colors, Object.keys(DEFAULT_COLORS), '색상');
    const c = {};
    for (const k of Object.keys(DEFAULT_COLORS)) {
      if (raw.colors[k] === undefined) continue;
      const v = color(raw.colors[k], `색상 ${k}`);
      if (v !== DEFAULT_COLORS[k]) c[k] = v;
    }
    if (Object.keys(c).length) out.colors = c;
  }
  if (raw.fonts !== undefined) {
    known(raw.fonts, ['body', 'heading'], '글꼴');
    const f = {};
    for (const k of ['body', 'heading']) {
      if (raw.fonts[k] === undefined || raw.fonts[k] === 'original') continue;
      f[k] = oneOf(raw.fonts[k], Object.keys(FONTS), `글꼴 ${k}`);
    }
    if (Object.keys(f).length) out.fonts = f;
  }
  if (raw.button !== undefined) {
    known(raw.button, ['shape', 'size'], '버튼');
    const b = {};
    if (raw.button.shape !== undefined && oneOf(raw.button.shape, BUTTON_SHAPES, '버튼 모양') !== 'original') b.shape = raw.button.shape;
    if (raw.button.size !== undefined && oneOf(raw.button.size, BUTTON_SIZES, '버튼 크기') !== 'original') b.size = raw.button.size;
    if (Object.keys(b).length) out.button = b;
  }
  if (raw.spacing !== undefined && oneOf(raw.spacing, SPACING, '여백') !== 'original') out.spacing = raw.spacing;
  return Object.keys(out).length ? out : null;
}

/** 입력한 글: 화면에는 항상 글자로만 표시되며(이스케이프), 빈 값은 저장하지 않는다 */
function plain(v, key, where) {
  if (typeof v !== 'string') fail(`${where}: 형식 오류`);
  const s = v.replace(/\r\n?/g, '\n');
  if (s.length > LIMITS[key]) fail(`${where}: 글자 수가 너무 많습니다 (최대 ${LIMITS[key]}자)`);
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u0008\u000b-\u001f\u007f]/.test(s)) fail(`${where}: 사용할 수 없는 문자가 있습니다`);
  return s;
}

function layoutOptions(raw, def, where, mediaUrls, out) {
  if (raw.background !== undefined) {
    known(raw.background, ['color', 'image'], `${where} 배경`);
    const hasColor = raw.background.color !== undefined;
    const hasImage = raw.background.image !== undefined;
    if (hasColor && hasImage) fail(`${where} 배경: 색상과 사진 중 하나만 선택해 주세요`);
    if (hasColor) out.background = { color: color(raw.background.color, `${where} 배경색`) };
    if (hasImage) out.background = { image: imageUrl(raw.background.image, `${where} 배경 사진`, mediaUrls) };
  }
  if (raw.spacing !== undefined && oneOf(raw.spacing, SPACING, `${where} 여백`) !== 'original') out.spacing = raw.spacing;
  if (raw.textAlign !== undefined && oneOf(raw.textAlign, TEXT_ALIGN, `${where} 글 정렬`) !== def.align) out.textAlign = raw.textAlign;
  if (raw.imagePosition !== undefined && oneOf(raw.imagePosition, IMAGE_POSITION, `${where} 사진 위치`) !== def.image) out.imagePosition = raw.imagePosition;
  if (raw.imageWidth !== undefined && oneOf(raw.imageWidth, IMAGE_WIDTH, `${where} 사진 너비`) !== 'original') out.imageWidth = raw.imageWidth;
  if (raw.textSize !== undefined && oneOf(raw.textSize, TEXT_SIZE, `${where} 글자 크기`) !== 'original') out.textSize = raw.textSize;
}

function flag(raw, key, where, out, name) {
  if (raw[key] === undefined) return;
  if (typeof raw[key] !== 'boolean') fail(`${where}: ${name} 값 오류`);
  if (raw[key]) out[key] = true;
}

function sectionItem(raw, def, mediaUrls) {
  const where = `섹션 ${def.label}`;
  known(raw, ['hidden', 'removed', ...def.caps], where);
  const out = {};
  flag(raw, 'hidden', where, out, '숨김');
  flag(raw, 'removed', where, out, '삭제');
  layoutOptions(raw, def, where, mediaUrls, out);
  return Object.keys(out).length ? out : null;
}

function addedSection(raw, mediaUrls) {
  if (!isObj(raw)) fail('추가 섹션: 형식 오류');
  if (typeof raw.id !== 'string' || !ADDED_ID.test(raw.id)) fail('추가 섹션: 번호 형식 오류');
  if (typeof raw.type !== 'string' || !has(SECTION_TEMPLATES, raw.type)) fail('추가 섹션: 없는 틀입니다');
  const def = SECTION_TEMPLATES[raw.type];
  const where = `추가 섹션 ${def.label}`;
  known(raw, ['id', 'type', 'hidden', ...def.caps, ...def.fields], where);
  const out = { id: raw.id, type: raw.type };
  flag(raw, 'hidden', where, out, '숨김');
  for (const key of ['title', 'body', 'imageAlt', 'buttonLabel']) {
    if (!def.fields.includes(key) || raw[key] === undefined) continue;
    const s = plain(raw[key], key, where);
    if (s) out[key] = s;
  }
  if (def.fields.includes('image') && raw.image !== undefined) out.image = imageUrl(raw.image, `${where} 사진`, mediaUrls);
  if (def.fields.includes('buttonHref') && raw.buttonHref !== undefined) {
    out.buttonHref = oneOf(raw.buttonHref, BUTTON_TARGETS.map(t => t.href), `${where} 버튼 연결`);
  }
  if (def.fields.includes('photos') && raw.photos !== undefined) {
    if (!Array.isArray(raw.photos) || raw.photos.length > MAX_PHOTOS) fail(`${where}: 사진은 ${MAX_PHOTOS}장까지 넣을 수 있습니다`);
    const photos = raw.photos.map(u => imageUrl(u, `${where} 사진`, mediaUrls));
    if (photos.length) out.photos = photos;
  }
  layoutOptions(raw, def, where, mediaUrls, out);
  return out;
}

/** 기본 순서: 원래 섹션 → 추가 섹션 → 지도 */
export function defaultIndexOrder(added = []) {
  return [...SECTION_IDS.filter(id => id !== 'map'), ...added.map(a => a.id), 'map'];
}

function sections(raw, mediaUrls) {
  known(raw, ['index'], '섹션');
  if (raw.index === undefined) return null;
  known(raw.index, ['order', 'items', 'added'], '메인 페이지 섹션');
  const out = {};
  let added = [];
  if (raw.index.added !== undefined) {
    if (!Array.isArray(raw.index.added)) fail('추가 섹션: 형식 오류');
    if (raw.index.added.length > MAX_ADDED) fail(`추가 섹션은 ${MAX_ADDED}개까지 만들 수 있습니다`);
    added = raw.index.added.map(a => addedSection(a, mediaUrls));
    if (new Set(added.map(a => a.id)).size !== added.length) fail('추가 섹션: 번호가 겹칩니다');
    if (added.length) out.added = added;
  }
  if (raw.index.order !== undefined) {
    const order = permutation(raw.index.order, defaultIndexOrder(added), '메인 페이지 섹션');
    if (order) out.order = order;
  }
  if (raw.index.items !== undefined) {
    known(raw.index.items, SECTION_IDS, '메인 페이지 섹션');
    const items = {};
    for (const def of INDEX_SECTIONS) {
      if (raw.index.items[def.id] === undefined) continue;
      const item = sectionItem(raw.index.items[def.id], def, mediaUrls);
      if (item) items[def.id] = item;
    }
    if (Object.keys(items).length) out.items = items;
  }
  return Object.keys(out).length ? { index: out } : null;
}

/** 나중에 추가된 상단 메뉴. 그 전에 저장한 순서에는 없으므로 기본 위치(앞 메뉴 바로 뒤)에 끼워 넣는다. */
const ADDED_MENUS = Object.freeze([{ key: 'info', after: 'news' }]);
function withAddedMenus(order, topKeys) {
  if (!Array.isArray(order)) return order;
  let out = order;
  for (const m of ADDED_MENUS) {
    if (!topKeys.includes(m.key) || out.includes(m.key) || out.length !== topKeys.length - 1) continue;
    const at = out.indexOf(m.after);
    out = at < 0 ? [...out, m.key] : [...out.slice(0, at + 1), m.key, ...out.slice(at + 1)];
  }
  return out;
}

function menuVariant(raw, name, def) {
  const where = `메뉴 ${def.label}`;
  known(raw, ['order', 'children', 'items'], where);
  const out = {};
  const topKeys = def.top.map(x => x.key);
  const childKeys = def.children.map(x => x.key);
  if (raw.order !== undefined) { const o = permutation(withAddedMenus(raw.order, topKeys), topKeys, where); if (o) out.order = o; }
  if (raw.children !== undefined) { const o = permutation(raw.children, childKeys, `${where} 하위 메뉴`); if (o) out.children = o; }
  if (raw.items !== undefined) {
    const all = [...def.top, ...def.children];
    known(raw.items, all.map(x => x.key), where);
    const items = {};
    for (const item of all) {
      if (!has(raw.items, item.key)) continue;
      const cfg = raw.items[item.key];
      known(cfg, ['label', 'hidden'], `${where} ${item.label}`);
      const c = {};
      const max = topKeys.includes(item.key) ? MAX_TOP_LABEL : MAX_LABEL;
      if (cfg.label !== undefined) { const l = label(cfg.label, `${where} ${item.label}`, max); if (l !== item.label) c.label = l; }
      if (cfg.hidden !== undefined) {
        if (typeof cfg.hidden !== 'boolean') fail(`${where} ${item.label}: 숨김 값 오류`);
        if (cfg.hidden) c.hidden = true;
      }
      if (Object.keys(c).length) items[item.key] = c;
    }
    if (Object.keys(items).length) out.items = items;
    // 메뉴가 통째로 사라지거나, 펼쳐도 아무것도 없는 묶음이 생기지 않게 한다
    const shown = list => list.some(x => !items[x.key]?.hidden);
    if (!shown(def.top)) fail(`${where}: 상단 메뉴를 모두 숨길 수는 없습니다`);
    if (!items.about?.hidden && !shown(def.children)) fail(`${where}: ${ABOUT_LABEL}의 하위 메뉴를 모두 숨기려면 ${ABOUT_LABEL}를 숨겨 주세요`);
  }
  return Object.keys(out).length ? out : null;
}

function menu(raw) {
  known(raw, Object.keys(MENU_VARIANTS), '메뉴');
  const out = {};
  for (const [name, def] of Object.entries(MENU_VARIANTS)) {
    if (raw[name] === undefined) continue;
    const v = menuVariant(raw[name], name, def);
    if (v) out[name] = v;
  }
  return Object.keys(out).length ? out : null;
}

/**
 * 입력을 검증하고 "기본값이 아닌 항목만" 남긴 새 객체를 돌려준다. 문제가 있으면 HttpError(400).
 * @param {unknown} raw
 * @param {{ mediaUrls?: Set<string> }} [opts] mediaUrls 를 주면 업로드된 사진인지도 확인
 */
export function validateDesign(raw, { mediaUrls } = {}) {
  known(raw, ['schema', 'theme', 'sections', 'menu'], '디자인');
  if (raw.schema !== SCHEMA_VERSION) fail('디자인 버전이 맞지 않습니다');
  if (JSON.stringify(raw).length > MAX_JSON) throw new HttpError(413, 'too_large', '디자인 데이터가 너무 큽니다.');
  const out = emptyDesign();
  const t = raw.theme === undefined ? null : theme(raw.theme);
  const s = raw.sections === undefined ? null : sections(raw.sections, mediaUrls);
  const m = raw.menu === undefined ? null : menu(raw.menu);
  if (t) out.theme = t;
  if (s) out.sections = s;
  if (m) out.menu = m;
  return out;
}

export const isEmptyDesign = d => !d.theme && !d.sections && !d.menu;
export const designEquals = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/** 디자인이 사용하는 업로드 사진 주소 */
export function mediaUrlsOf(design) {
  const index = design?.sections?.index || {};
  const urls = Object.values(index.items || {}).map(i => i.background?.image);
  for (const a of index.added || []) urls.push(a.background?.image, a.image, ...(a.photos || []));
  return [...new Set(urls.filter(u => u && !u.startsWith('/images/')))];
}
