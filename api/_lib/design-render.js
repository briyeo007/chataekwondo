// 게시된 디자인을 방문자 페이지에 적용한다.
// 변경 사항이 없으면 받은 HTML 을 그대로 돌려주고, 처리 중 문제가 생겨도 원래 페이지를 표시한다.
// 생성되는 CSS 에는 검증을 통과한 값(목록의 글꼴·모양, #rrggbb, 안전한 문자만의 사진 주소)만 들어간다.
import {
  parseDoc, walk, isEl, getAttr, hasClass, findFirst, innerRange, outerRange,
  attrReplacement, applyReplacements, escapeHtml, escapeAttr, textToHtml,
} from './html.js';
import {
  validateDesign, isEmptyDesign, DEFAULT_COLORS, FONTS, INDEX_SECTIONS, MENU_VARIANTS,
  SECTION_TEMPLATES, defaultIndexOrder,
} from './design-schema.js';

const SECTION_ATTR = 'data-cha-section';
const SCALE = { compact: 0.75, wide: 1.3 };
const RADIUS = { square: 4, rounded: 12, pill: 30 };
const BUTTON_PADDING = { small: '10px 24px', large: '18px 48px' };
const BUTTON_FONT = { small: 13, large: 17 };
const HERO_ID = 'wp-block-themeisle-blocks-advanced-columns-463d6b3a';

// 버튼으로 쓰이는 요소 (카드형 링크인 border-radius:12px 은 제외)
const BUTTONS = ['a[style*="border-radius:30px"]', 'a[style*="border-radius:4px"]', '.cha-btn', '.back-btn', '.loc-btn', '.branch-cta', '.cat-btn', '.tab-btn', '.btn'];
const SIZED_BUTTONS = BUTTONS.map(s => `${s}:not(.cha-nav-links a)`);
const BODY_TEXT = 'body,p,li,a,span,div,td,th,label,input,select,textarea,button,blockquote,figcaption';
const HEADINGS = 'h1,h2,h3,h4,h5,h6,h1 *,h2 *,h3 *,h4 *,h5 *,h6 *';
const SECTION_CLASSES = ['cha-map-section', 'dir-section', 'form-section', 'location-section', 'page-hero', 'profile-section', 'overseas-section', 'news-section', 'gallery-section', 'career-section', 'branch-section', 'awards-section'];

const rgb = hex => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));
const closest = (el, tag) => { let n = el; while (n && n.tagName !== tag) n = n.parentNode; return n || null; };
const dataCms = (doc, key) => findFirst(doc, n => getAttr(n, 'data-cms') === key);

/* ── 메인 페이지 섹션 찾기: 템플릿을 고치지 않고 기존 표시로 위치를 찾는다 ───── */
function findSections(doc) {
  const inSection = key => { const el = dataCms(doc, key); return el && closest(el, 'section'); };
  const found = {
    hero: findFirst(doc, n => getAttr(n, 'id') === HERO_ID),
    join: inSection('index.join.title'),
    features: inSection('index.feature1.title'),
    stats: findFirst(doc, n => n.tagName === 'section' && hasClass(n, 'cha-stats')),
    cta: inSection('index.cta.title'),
    news: (() => { const el = findFirst(doc, n => getAttr(n, 'data-cms-list') === 'index-news'); return el && closest(el, 'section'); })(),
    program1: inSection('index.program1.title'),
    program2: inSection('index.program2.title'),
    program3: inSection('index.program3.title'),
    map: findFirst(doc, n => n.tagName === 'section' && hasClass(n, 'cha-map-section')),
  };
  const missing = INDEX_SECTIONS.filter(s => !found[s.id] || !found[s.id].sourceCodeLocation).map(s => s.id);
  if (missing.length) {
    console.error('[cms] 디자인: 메인 페이지 섹션을 찾지 못해 섹션 설정을 건너뜁니다', missing.join(','));
    return null;
  }
  return found;
}

/** 요소들의 자리는 그대로 두고 내용만 pieces 순서로 채운다 (요소 사이 공백·주석·닫는 태그 유지) */
function fillSlots(html, ranges, pieces) {
  let out = '';
  ranges.forEach((r, i) => {
    out += pieces[i];
    if (i < ranges.length - 1) out += html.slice(r.end, ranges[i + 1].start);
  });
  return out;
}

/* 추가 섹션: 정해진 틀에 관장님이 입력한 글(이스케이프)과 검증된 사진 주소만 넣는다. 기존 섹션과 같은 구조·문양을 쓴다. */
const H2 = 'font-size:clamp(28px,calc(16.8px + 1.61vw),40px);font-weight:500;line-height:1.1;overflow-wrap:anywhere;';
const H2_MEDIA = 'font-size:clamp(34px,4.2vw,60px);font-weight:700;line-height:1.1;overflow-wrap:anywhere;';
function renderAdded(a) {
  const open = (padding, background, extra = '') => `<section ${SECTION_ATTR}="${a.id}" style="padding:${padding}px 20px;background:${background};${extra}">`;
  const title = (color, more = '', base = H2) => (a.title ? `<h2 style="${base}color:var(--cha-fg,${color});margin-bottom:12px;${more}">${textToHtml(a.title)}</h2>` : '');
  const body = (color, more = '') => (a.body ? `<p style="font-size:18px;color:var(--cha-sub,${color});line-height:1.55;overflow-wrap:anywhere;${more}">${textToHtml(a.body)}</p>` : '');
  switch (a.type) {
    case 'imageText':
      return `${open(55, '#fff')}
  <div class="cha-media" style="max-width:1110px;margin:0 auto;display:flex;align-items:center;gap:40px;flex-wrap:wrap;">
    ${a.image ? `<img class="is-poster" loading="lazy" src="${escapeAttr(a.image)}" alt="${escapeAttr(a.imageAlt || a.title || '')}">` : ''}
    <div style="flex:1;min-width:260px;">${title('#14171c', '', H2_MEDIA)}${body('#6b6b6b')}</div>
  </div>
</section>`;
    case 'cta':
      return `${open(55, '#fff', 'text-align:center;')}
  ${title('#14171c', 'margin-bottom:6px;')}
  ${body('#494848', 'max-width:1140px;font-size:clamp(20px,5vw,25px);font-weight:500;line-height:1.6;margin:0 auto 20px;')}
  ${a.buttonLabel && a.buttonHref ? `<a href="${escapeAttr(a.buttonHref)}" class="cha-btn">${escapeHtml(a.buttonLabel)}</a>` : ''}
</section>`;
    case 'gallery':
      return `${open(55, '#fff')}
  <div style="max-width:1140px;margin:0 auto;">
    ${title('#14171c', 'text-align:center;margin-bottom:32px;')}
    <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(min(260px,100%),1fr));gap:4px;">
      ${(a.photos || []).map(u => `<img loading="lazy" src="${escapeAttr(u)}" alt="${escapeAttr(a.title || '')}" style="width:100%;aspect-ratio:4/3;object-fit:cover;">`).join('\n      ')}
    </div>
  </div>
</section>`;
    default:
      return `${open(55, '#fff', 'text-align:center;')}
  <div style="max-width:1140px;margin:0 auto;">${title('#14171c')}${body('#494848')}</div>
</section>`;
  }
}

function moveSections(html, order, added) {
  const found = findSections(parseDoc(html));
  if (!found) return html;
  const addedById = new Map(added.map(a => [a.id, a]));
  const piece = id => {
    if (addedById.has(id)) return renderAdded(addedById.get(id));
    const r = outerRange(found[id]);
    return html.slice(r.start, r.end);
  };
  // 지도만 <main> 밖에 있어 폭이 다르다. 다른 섹션이 그 자리로 가면 혼자 넓어지므로,
  // 지도가 맨 끝이면 그대로 두고, 다른 위치로 옮기면 다른 섹션과 같은 <main> 안에 넣는다.
  const ranges = INDEX_SECTIONS.filter(s => s.id !== 'map').map(s => outerRange(found[s.id])).sort((a, b) => a.start - b.start);
  const reps = [];
  const mapLast = order[order.length - 1] === 'map';
  if (!mapLast) reps.push({ ...outerRange(found.map), text: '' });
  const all = (mapLast ? order.slice(0, -1) : order).map(piece);
  const pieces = [...all.slice(0, ranges.length - 1), all.slice(ranges.length - 1).join('\n\n')];
  reps.push({ start: ranges[0].start, end: ranges[ranges.length - 1].end, text: fillSlots(html, ranges, pieces) });
  return applyReplacements(html, reps);
}

/* ── 메뉴: 각 페이지의 기존 구성·주소를 유지하고 이름·순서·표시 여부만 반영 ──── */
const elementKids = el => (el.childNodes || []).filter(isEl);
const hrefKey = el => (getAttr(el, 'href') || '').replace(/\.html$/, '');

function readNav(doc) {
  const nav = findFirst(doc, n => getAttr(n, 'id') === 'navLinks');
  if (!nav) return null;
  const top = elementKids(nav).map(el => {
    if (el.tagName === 'a') return { key: hrefKey(el), el };
    if (hasClass(el, 'cha-nav-dropdown')) {
      const span = findFirst(el, n => n.tagName === 'span');
      const box = findFirst(el, n => hasClass(n, 'cha-dropdown'));
      if (!span || !box) return null;
      return { key: 'about', el, span, box, children: elementKids(box).filter(a => a.tagName === 'a').map(a => ({ key: hrefKey(a), el: a })) };
    }
    return null;
  });
  if (top.some(x => !x)) return null;
  const group = top.find(x => x.children);
  return { top, children: group ? group.children : [], group };
}

/** 이 페이지의 메뉴가 어떤 구성인지 판별. 알 수 없는 구성은 건드리지 않는다. */
function variantOf(nav) {
  const same = (a, b) => a.length === b.length && a.every((x, i) => x.key === b[i].key);
  return Object.keys(MENU_VARIANTS).find(name => same(nav.top, MENU_VARIANTS[name].top) && same(nav.children, MENU_VARIANTS[name].children)) || null;
}

function arrange(entries, order, render) {
  const byKey = new Map(entries.map(e => [e.key, e]));
  return (order || entries.map(e => e.key)).map(k => render(byKey.get(k)));
}

/**
 * 바뀐 메뉴가 화면에서 깨지지 않게 하는 보완 CSS. 이름·순서를 바꾸지 않은 페이지에는 넣지 않는다.
 * 페이지의 햄버거 메뉴 기준 폭(820px)보다 넓을 때가 가로 메뉴이다.
 */
function menuCss(cfg, nav) {
  const items = cfg.items || {};
  const shown = (cfg.order || nav.top.map(t => t.key)).filter(k => !items[k]?.hidden);
  const groupAt = shown.indexOf('about');
  const wide = [];
  const css = [];
  if (Object.values(items).some(i => i.label)) {
    css.push('.cha-nav-links a,.cha-nav-dropdown span{overflow-wrap:anywhere}');
    wide.push('.cha-header,.cha-nav{height:auto!important;min-height:100px}.cha-logo{flex:none}.cha-nav-links{flex-wrap:wrap;justify-content:flex-end;row-gap:8px;padding:8px 0}.cha-dropdown{max-width:280px}');
  }
  // 오른쪽 절반으로 옮긴 묶음의 펼침 목록이 화면 밖으로 나가지 않게 오른쪽에 맞춘다
  if (groupAt >= shown.length / 2) wide.push('.cha-dropdown{left:auto!important;right:0!important}');
  if (wide.length) css.push(`@media(min-width:821px){${wide.join('')}}`);
  return css.join('');
}

function applyMenu(html, menu) {
  const doc = parseDoc(html);
  const nav = readNav(doc);
  if (!nav) return html;
  const name = variantOf(nav);
  const cfg = name && menu[name];
  if (!cfg) return html;
  const items = cfg.items || {};
  const hidden = k => items[k]?.hidden;

  const renderLink = e => {
    if (hidden(e.key)) return '';
    const outer = outerRange(e.el);
    const label = items[e.key]?.label;
    const inner = innerRange(e.el);
    if (label === undefined || !inner) return html.slice(outer.start, outer.end);
    return html.slice(outer.start, inner.start) + escapeHtml(label) + html.slice(inner.end, outer.end);
  };
  const renderGroup = g => {
    if (hidden(g.key)) return '';
    const outer = outerRange(g.el);
    const reps = [];
    const label = items[g.key]?.label;
    if (label !== undefined) reps.push({ ...innerRange(g.span), text: escapeHtml(label) });
    if (g.children.length) {
      const ranges = g.children.map(c => outerRange(c.el));
      reps.push({
        start: ranges[0].start, end: ranges[ranges.length - 1].end,
        text: fillSlots(html, ranges, arrange(g.children, cfg.children, renderLink)),
      });
    }
    const shifted = reps.map(r => ({ start: r.start - outer.start, end: r.end - outer.start, text: r.text }));
    return applyReplacements(html.slice(outer.start, outer.end), shifted);
  };

  const ranges = nav.top.map(t => outerRange(t.el));
  const pieces = arrange(nav.top, cfg.order, e => (e.children ? renderGroup(e) : renderLink(e)));
  const reps = [{ start: ranges[0].start, end: ranges[ranges.length - 1].end, text: fillSlots(html, ranges, pieces) }];
  const css = menuCss(cfg, nav);
  const pos = css ? headEnd(html, doc) : -1;
  if (pos >= 0) reps.push({ start: pos, end: pos, text: `<style id="cms-design-menu">${css}</style>` });
  return applyReplacements(html, reps);
}

/* ── 색상·여백: 페이지에 직접 적힌 값을 바꾼다 ─────────────────────────── */
function makeRecolor(colors) {
  const map = new Map();
  for (const k of ['accent', 'dark', 'light']) if (colors?.[k]) map.set(DEFAULT_COLORS[k], colors[k]);
  if (!map.size) return null;
  const parts = [...map.keys()].map(c => `${c}\\b`);
  const accent = colors.accent ? rgb(colors.accent) : null;
  if (accent) parts.push('rgba\\(\\s*252\\s*,\\s*175\\s*,\\s*59\\s*,');
  const re = new RegExp(parts.join('|'), 'gi');
  return s => s.replace(re, m => (m[0] === '#' ? map.get(m.toLowerCase()) : `rgba(${accent.join(',')},`));
}

function scalePadding(value, factor) {
  const parts = value.trim().split(/\s+/);
  if (!parts.every(p => /^\d+(\.\d+)?px$/.test(p))) return value;
  const n = parts.map(parseFloat);
  const s = x => `${Math.round(x * factor)}px`;
  const px = x => `${x}px`;
  if (n.length === 1) return `${s(n[0])} ${px(n[0])}`;
  if (n.length === 2) return `${s(n[0])} ${px(n[1])}`;
  if (n.length === 3) return `${s(n[0])} ${px(n[1])} ${s(n[2])}`;
  if (n.length === 4) return `${s(n[0])} ${px(n[1])} ${s(n[2])} ${px(n[3])}`;
  return value;
}
const CLASS_PADDING = new RegExp(`(\\.(?:${SECTION_CLASSES.join('|')})\\s*\\{[^}]*?\\bpadding:\\s*)([^;}]+)`, 'g');
const INLINE_PADDING = /((?:^|[;"'\s])padding:\s*)([^;"']+)/;

/* ── 추가 CSS 생성 ─────────────────────────────────────────────── */
function themeCss(theme = {}) {
  const css = [];
  const { colors = {}, fonts = {}, button = {} } = theme;
  // renewal.css 는 별도 파일이라 여백 값을 바꿔 쓸 수 없으므로 배율을 변수로 전달한다
  if (SCALE[theme.spacing]) css.push(`:root{--cha-space:${SCALE[theme.spacing]}!important}`);
  if (colors.page) css.push(`body{background:${colors.page}!important}`);
  // footer.js 가 화면에서 직접 넣는 스타일은 서버에서 바꿀 수 없어 덮어쓴다
  if (colors.dark) css.push(`.cha-footer-unified{background:${colors.dark}!important}`);
  if (fonts.body) css.push(`${BODY_TEXT}{font-family:${FONTS[fonts.body].stack}!important}`);
  if (fonts.heading) css.push(`${HEADINGS}{font-family:${FONTS[fonts.heading].stack}!important}`);
  if (button.shape) css.push(`${BUTTONS.join(',')}{border-radius:${RADIUS[button.shape]}px!important}`);
  if (button.size) {
    css.push(`${SIZED_BUTTONS.join(',')}{padding:${BUTTON_PADDING[button.size]}!important;font-size:${BUTTON_FONT[button.size]}px!important;max-width:100%}`);
    // 좁은 화면에서는 큰 버튼도 화면 밖으로 나가지 않게 줄인다
    if (button.size === 'large') css.push(`@media(max-width:480px){${SIZED_BUTTONS.join(',')}{padding:14px 24px!important;font-size:15px!important}}`);
  }
  return css;
}

const TEXT_PRESET = {
  small: { h2: 'clamp(21px,2.6vw,31px)', h3: '18px', p: '15px' },
  large: { h2: 'clamp(30px,4.6vw,56px)', h3: '27px', p: '20px' },
};

/** 관리자가 고른 배경색 위에서 잘 보이는 글자색 (WCAG 명도 대비가 더 큰 쪽) */
function textOn(hex, dark) {
  const lum = h => rgb(h).map(v => v / 255).map(v => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
    .reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i], 0);
  const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
  const ink = ratio(hex, dark) >= 4.5 ? dark : DEFAULT_COLORS.dark;
  return ratio(hex, '#ffffff') > ratio(hex, ink)
    ? '--cha-fg:#ffffff;--cha-sub:rgba(255,255,255,.86)'
    : `--cha-fg:${ink};--cha-sub:#3b414d`;
}

function sectionCss(items = {}, added = [], dark = DEFAULT_COLORS.dark) {
  const css = [];
  const entries = [
    ...INDEX_SECTIONS.map(def => [def, items[def.id]]),
    ...added.map(a => [{ ...SECTION_TEMPLATES[a.type], id: a.id }, a]),
  ];
  for (const [def, item] of entries) {
    if (!item) continue;
    const sel = `[${SECTION_ATTR}="${def.id}"]`;
    if (item.hidden || item.removed) { css.push(`${sel}{display:none!important}`); continue; }
    if (item.textSize) {
      const t = TEXT_PRESET[item.textSize];
      css.push(`${sel} h2{font-size:${t.h2}!important}${sel} h3{font-size:${t.h3}!important}${sel} p{font-size:${t.p}!important}`);
    }
    if (item.background?.color) css.push(`${sel}{background:${item.background.color}!important;${textOn(item.background.color, dark)}}`);
    if (item.background?.image) css.push(`${sel}{background:url("${item.background.image}") center/cover no-repeat!important}`);
    if (item.spacing) {
      const p = Math.round(def.padding * SCALE[item.spacing]);
      css.push(`${sel}{padding-top:${p}px!important;padding-bottom:${p}px!important}`);
    }
    if (item.textAlign) {
      const justify = { left: 'flex-start', center: 'center', right: 'flex-end' }[item.textAlign];
      css.push(`${sel},${sel} .cha-feat-grid,${sel}>div>div{text-align:${item.textAlign}!important}`);
      css.push(`${sel} div[style*="justify-content"]{justify-content:${justify}!important}`);
      // 폭이 제한된 설명 문단도 글과 같은 쪽으로 붙인다
      const margin = { left: ['0', 'auto'], center: ['auto', 'auto'], right: ['auto', '0'] }[item.textAlign];
      css.push(`${sel}>p{margin-left:${margin[0]}!important;margin-right:${margin[1]}!important}`);
    }
    if (item.imagePosition || item.imageWidth) {
      const dir = { left: 'row', right: 'row-reverse', top: 'column' }[item.imagePosition || def.image];
      const pc = [`${sel}>div{flex-direction:${dir}!important}`];
      if (item.imagePosition === 'top') pc.push(`${sel}>div>div{flex:none!important;width:100%}`);
      if (item.imageWidth) pc.push(`${sel}>div>img{width:${item.imageWidth}%!important;flex:0 0 ${item.imageWidth}%}`);
      css.push(`@media(min-width:769px){${pc.join('')}}`);
      // 모바일은 항상 사진 위·글 아래의 세로 배치
      css.push(`@media(max-width:768px){${sel}>div{flex-direction:column!important}${sel}>div>img{width:100%!important;flex:none}${sel}>div>div{flex:none!important;width:100%;min-width:0!important}}`);
    }
  }
  return css;
}

function fontLinks(fonts = {}) {
  const hrefs = [...new Set([fonts.body, fonts.heading].filter(Boolean).map(f => FONTS[f].href).filter(Boolean))];
  return hrefs.map(h => `<link rel="stylesheet" href="${h.replace(/&/g, '&amp;')}">`).join('');
}

/**
 * 스타일을 넣을 위치. WordPress 에서 옮겨 온 페이지는 head 안에 허용되지 않는 태그가 있어
 * 파서가 head 를 일찍 닫으므로, 그때는 파일에 적힌 </head> 자리를 쓴다. 모든 규칙이 !important 라 순서와 무관하다.
 */
function headEnd(html, doc) {
  const head = findFirst(doc, n => n.tagName === 'head');
  const parsed = head?.sourceCodeLocation?.endTag?.startOffset;
  if (parsed !== undefined) return parsed;
  const body = html.search(/<body[\s>]/i);
  return html.lastIndexOf('</head>', body < 0 ? html.length : body);
}

/* ── 페이지에 입히기 ─────────────────────────────────────────────── */
function paint(html, design, page) {
  const doc = parseDoc(html);
  const reps = [];
  const theme = design.theme || {};
  const recolor = makeRecolor(theme.colors);
  const factor = SCALE[theme.spacing];
  const items = page === 'index' ? design.sections?.index?.items : null;

  walk(doc, n => {
    if (!isEl(n) || !n.sourceCodeLocation) return;
    const styleLoc = n.sourceCodeLocation.attrs?.style;
    if (styleLoc && (recolor || (factor && n.tagName === 'section'))) {
      const src = html.slice(styleLoc.startOffset, styleLoc.endOffset);
      let text = recolor ? recolor(src) : src;
      if (factor && n.tagName === 'section') text = text.replace(INLINE_PADDING, (m, a, v) => a + scalePadding(v, factor));
      if (text !== src) reps.push({ start: styleLoc.startOffset, end: styleLoc.endOffset, text });
    }
    if (n.tagName === 'style' && (recolor || factor)) {
      const t = n.childNodes?.[0];
      if (t?.nodeName === '#text' && t.sourceCodeLocation) {
        const { startOffset: start, endOffset: end } = t.sourceCodeLocation;
        const src = html.slice(start, end);
        let text = recolor ? recolor(src) : src;
        if (factor) text = text.replace(CLASS_PADDING, (m, a, v) => a + scalePadding(v, factor));
        if (text !== src) reps.push({ start, end, text });
      }
    }
  });

  if (items) {
    const found = findSections(doc);
    if (found) for (const def of INDEX_SECTIONS) if (items[def.id]) reps.push(attrReplacement(html, found[def.id], SECTION_ATTR, def.id));
  }

  const added = page === 'index' ? design.sections?.index?.added : null;
  const css = [...themeCss(theme), ...sectionCss(items || {}, added || [], theme.colors?.dark)];
  const tag = (fontLinks(theme.fonts) + (css.length ? `<style id="cms-design">${css.join('')}</style>` : ''));
  if (tag) {
    const pos = headEnd(html, doc);
    if (pos >= 0) reps.push({ start: pos, end: pos, text: tag });
    else console.error('[cms] 디자인: 스타일을 넣을 위치를 찾지 못했습니다');
  }
  return applyReplacements(html, reps);
}

// 같은 디자인 객체는 다시 검증하지 않는다 (null = 형식 오류로 적용하지 않음)
const checked = new WeakMap();
function normalized(raw) {
  if (checked.has(raw)) return checked.get(raw);
  let d = null;
  try { d = validateDesign(raw); } catch (e) { console.error('[cms] 디자인 형식 오류, 적용하지 않음:', e.message); }
  checked.set(raw, d);
  return d;
}

/**
 * @param {string} html 콘텐츠까지 적용된 페이지
 * @param {string} page 페이지 이름 ('index' 등, 글 페이지는 'post')
 * @param {object|null|undefined} raw 게시된 디자인
 */
export function applyDesign(html, page, raw) {
  if (!html || !raw || typeof raw !== 'object') return html;
  try {
    const design = normalized(raw);
    if (!design || isEmptyDesign(design)) return html;
    let out = html;
    const index = page === 'index' ? design.sections?.index : null;
    if (index?.order || index?.added) out = moveSections(out, index.order || defaultIndexOrder(index.added), index.added || []);
    if (design.menu) out = applyMenu(out, design.menu);
    return design.theme || index?.items || index?.added ? paint(out, design, page) : out;
  } catch (e) {
    console.error('[cms] 디자인 적용 실패, 원래 페이지 표시:', e);
    return html;
  }
}
