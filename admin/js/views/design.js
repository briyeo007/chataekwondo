// 디자인 편집: 전체 색상·글꼴·배경·버튼·여백을 고르고, 실제 페이지 미리보기로 확인한 뒤 게시한다.
// 임시 저장과 미리보기는 홈페이지에 영향을 주지 않으며, [게시하기]를 눌러야 반영된다.
import { db } from '../api.js';
import { $, $$, esc, toast, busy, modal, confirmBox, fmtDateTime, friendlyError } from '../ui.js';
import { go, setDirty } from '../app.js';
import { createSectionsPanel } from './design-sections.js';
import { createMenuPanel } from './design-menu.js';

const COLOR_FIELDS = [
  { key: 'accent', label: '포인트 색', desc: '강조 글자와 주요 버튼' },
  { key: 'dark', label: '진한 색', desc: '제목 글자와 어두운 배경' },
  { key: 'light', label: '연한 배경색', desc: '구역을 나누는 밝은 배경' },
  { key: 'page', label: '페이지 배경색', desc: '페이지 전체의 바탕' },
];
const PALETTES = [
  { label: '원래 색상', colors: null },
  { label: '로열 블루', colors: { accent: '#ffc247', dark: '#12306b', light: '#eef3fc' } },
  { label: '태극 레드', colors: { accent: '#d62839', dark: '#1b1f2a', light: '#f7f1f1' } },
  { label: '포레스트', colors: { accent: '#e9b44c', dark: '#1d3b2f', light: '#f0f5f1' } },
];
const SHAPES = { original: '원래대로', square: '각지게', rounded: '둥글게', pill: '알약형' };
const SIZES = { original: '원래대로', small: '작게', large: '크게' };
const SPACINGS = { original: '원래대로', compact: '좁게', wide: '넓게' };
const DEVICES = {
  pc: { label: 'PC', icon: '🖥', w: 1280, h: 800 },
  tablet: { label: '태블릿', icon: '📱', w: 820, h: 1100 },
  mobile: { label: '모바일', icon: '📲', w: 390, h: 844 },
};
const PREVIEW_PAGES = [
  ['index', '메인 화면'], ['greeting', '대표사범 인사말'], ['instructor', '지도자 소개'], ['philosophy', '교육 철학'],
  ['facility', '시설 안내'], ['gallery', '갤러리'], ['contact', '오시는 길'], ['news', '도장 소식'], ['info', '태권도 정보'],
  ['register', '가입 안내'], ['register-adult', '성인반 신청'], ['register-kids', '유소년반 신청'],
];
const HISTORY_KIND = { publish: '게시한 디자인', 'draft-backup': '게시하지 않은 작업 보관본' };

/* 키 순서와 상관없이 같은 내용인지 비교 */
function canonical(v) {
  if (Array.isArray(v)) return `[${v.map(canonical).join(',')}]`;
  if (v && typeof v === 'object') return `{${Object.keys(v).sort().map(k => `${JSON.stringify(k)}:${canonical(v[k])}`).join(',')}}`;
  return JSON.stringify(v);
}

/* 글자가 잘 보이는지 확인 (WCAG 대비 비율) */
function luminance(hex) {
  const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map(c => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
function contrast(a, b) {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
}

const seg = (path, options, label) => `
  <div class="seg" role="radiogroup" aria-label="${esc(label)}" data-path="${path}">
    ${Object.entries(options).map(([v, t]) => `<button type="button" role="radio" data-v="${v}">${esc(t)}</button>`).join('')}
  </div>`;

export async function renderDesign(main) {
  const [initial, posts] = await Promise.all([db.getDesign(), db.listPosts().catch(() => [])]);
  const catalog = initial.catalog;
  const empty = () => ({ schema: catalog.schema });
  let published = initial.published;
  let history = initial.history;
  let rev = initial.draft?.rev ?? 0;
  let savedAt = initial.draft?.updated_at ?? null;
  let data = structuredClone(initial.draft?.data ?? published?.data ?? empty());
  let saved = canonical(initial.draft ? initial.draft.data : data);
  let device = 'pc';
  let target = 'page=index';
  let previewSeq = 0;
  let previewTimer = null;
  let scrollY = 0;
  let frame = null;

  const samplePost = posts.find(p => p.is_published !== false && !p.deleted_at);
  const pageOptions = [...PREVIEW_PAGES.map(([p, l]) => [`page=${p}`, l]), ...(samplePost ? [[`post=${samplePost.slug}`, '소식 글 예시']] : [])];

  main.classList.add('design-main');
  main.innerHTML = `
    <div class="ds-bar">
      <div class="ds-title">
        <h1 class="page-title">디자인 편집</h1>
        <span class="ds-status" data-status role="status"></span>
      </div>
      <div class="btn-row">
        <button type="button" class="btn btn-sm" data-history>🕘 이전 디자인</button>
        <button type="button" class="btn btn-sm" data-cancel>변경 취소</button>
        <button type="button" class="btn btn-sm" data-save>임시 저장</button>
        <button type="button" class="btn btn-sm btn-primary" data-publish>홈페이지에 게시</button>
      </div>
    </div>
    <div class="ds-layout">
      <div class="ds-side">
      <div class="ds-tabs" role="tablist">
        <button type="button" role="tab" class="on" aria-selected="true" data-tab="theme">전체 디자인</button>
        <button type="button" role="tab" aria-selected="false" data-tab="sections">메인 페이지 섹션</button>
        <button type="button" role="tab" aria-selected="false" data-tab="menu">메뉴 관리</button>
      </div>
      <div class="ds-panel" data-sections hidden></div>
      <div class="ds-panel" data-menu hidden></div>
      <form class="ds-panel" data-theme-panel novalidate>
        <section class="ds-group">
          <h2>색상 조합</h2>
          <p class="hint">누르면 어울리는 색이 한 번에 적용됩니다.</p>
          <div class="ds-palettes">
            ${PALETTES.map((p, i) => {
              const c = p.colors || catalog.colors;
              return `<button type="button" class="ds-palette" data-palette="${i}"><span class="dots"><i style="background:${c.accent}"></i><i style="background:${c.dark}"></i><i style="background:${c.light}"></i></span>${esc(p.label)}</button>`;
            }).join('')}
          </div>
        </section>
        <section class="ds-group">
          <h2>색상과 배경</h2>
          ${COLOR_FIELDS.map(f => `
            <div class="ds-color">
              <input type="color" data-color="${f.key}" aria-label="${esc(f.label)}">
              <div><b>${esc(f.label)}</b><small class="muted">${esc(f.desc)}</small></div>
              <button type="button" class="link-sm" data-color-reset="${f.key}">원래대로</button>
            </div>`).join('')}
          <div class="ds-warn" data-warn hidden></div>
        </section>
        <section class="ds-group">
          <h2>글꼴</h2>
          <label class="field"><span>본문 글꼴</span><select data-font="body"></select></label>
          <label class="field"><span>제목 글꼴</span><select data-font="heading"></select></label>
        </section>
        <section class="ds-group">
          <h2>버튼</h2>
          <div class="field"><span>모양</span>${seg('button.shape', SHAPES, '버튼 모양')}</div>
          <div class="field"><span>크기</span>${seg('button.size', SIZES, '버튼 크기')}</div>
        </section>
        <section class="ds-group">
          <h2>여백</h2>
          <div class="field"><span>구역 위아래 간격</span>${seg('spacing', SPACINGS, '구역 여백')}</div>
        </section>
      </form>
      </div>
      <div class="ds-preview">
        <div class="ds-preview-bar">
          <div class="seg" role="radiogroup" aria-label="미리보기 화면 크기" data-devices>
            ${Object.entries(DEVICES).map(([k, d]) => `<button type="button" role="radio" data-device="${k}">${d.icon} ${esc(d.label)}</button>`).join('')}
          </div>
          <select class="ds-page" data-page aria-label="미리볼 페이지">
            ${pageOptions.map(([v, l]) => `<option value="${esc(v)}">${esc(l)}</option>`).join('')}
          </select>
          <span class="ds-preview-state muted small" data-preview-state></span>
        </div>
        <div class="ds-stage" data-stage><div class="ds-device" data-device-box></div></div>
        <p class="hint">실제 홈페이지와 같은 방식으로 그린 화면입니다. 이 미리보기와 임시 저장은 홈페이지에 영향을 주지 않습니다. 영상은 대표 사진으로 표시됩니다.</p>
      </div>
    </div>`;

  const form = $('[data-theme-panel]', main);
  const sectionsRoot = $('[data-sections]', main);
  const sections = createSectionsPanel({
    root: sectionsRoot,
    catalog,
    getData: () => data,
    onChange: () => changed(),
    onFocus: id => { pendingFocus = id; sendFocus(); },
  });
  const menuRoot = $('[data-menu]', main);
  const menus = createMenuPanel({
    root: menuRoot,
    catalog,
    getData: () => data,
    onChange: () => changed(),
    onVariant: name => showMenuPage(name),
  });
  let tab = 'theme';
  let pendingFocus = null;
  function sendFocus() {
    if (pendingFocus && frame) frame.contentWindow.postMessage({ type: 'cms-preview-focus', id: pendingFocus }, '*');
  }
  const stage = $('[data-stage]', main);
  const box = $('[data-device-box]', main);
  const previewState = $('[data-preview-state]', main);

  for (const sel of $$('[data-font]', main)) {
    sel.innerHTML = `<option value="original">원래 글꼴</option>${Object.entries(catalog.fonts).map(([id, l]) => `<option value="${esc(id)}">${esc(l)}</option>`).join('')}`;
  }

  /* ── 값 읽기·쓰기 ─────────────────────────────────── */
  const theme = () => data.theme || {};
  const getPath = path => path.split('.').reduce((o, k) => o?.[k], theme());
  function setPath(path, value, isDefault) {
    const keys = path.split('.');
    data.theme = data.theme || {};
    let node = data.theme;
    for (const k of keys.slice(0, -1)) node = node[k] = node[k] || {};
    if (isDefault) delete node[keys.at(-1)];
    else node[keys.at(-1)] = value;
    // 빈 묶음 정리
    if (keys.length > 1 && !Object.keys(data.theme[keys[0]]).length) delete data.theme[keys[0]];
    if (!Object.keys(data.theme).length) delete data.theme;
    changed();
  }
  const colorOf = k => theme().colors?.[k] ?? catalog.colors[k];
  const setColor = (k, v) => setPath(`colors.${k}`, v, v === catalog.colors[k]);

  const dirty = () => canonical(data) !== saved;
  const differsFromPublished = () => canonical(data) !== canonical(published?.data ?? empty());

  /* ── 화면 갱신 ─────────────────────────────────────── */
  function paintControls() {
    for (const input of $$('[data-color]', main)) input.value = colorOf(input.dataset.color);
    for (const btn of $$('[data-color-reset]', main)) btn.hidden = colorOf(btn.dataset.colorReset) === catalog.colors[btn.dataset.colorReset];
    for (const sel of $$('[data-font]', main)) sel.value = theme().fonts?.[sel.dataset.font] ?? 'original';
    for (const group of $$('[data-path]', main)) {
      const cur = getPath(group.dataset.path) ?? 'original';
      for (const b of $$('button', group)) {
        b.classList.toggle('on', b.dataset.v === cur);
        b.setAttribute('aria-checked', b.dataset.v === cur);
      }
    }
    for (const b of $$('[data-device]', main)) {
      b.classList.toggle('on', b.dataset.device === device);
      b.setAttribute('aria-checked', b.dataset.device === device);
    }
    const c = k => colorOf(k);
    const problems = [];
    if (contrast(c('accent'), c('dark')) < 3) problems.push('포인트 색과 진한 색이 비슷해 어두운 배경의 강조 글자가 잘 보이지 않을 수 있습니다.');
    if (contrast('#ffffff', c('dark')) < 4.5) problems.push('진한 색이 너무 밝아 어두운 배경의 흰 글자가 잘 보이지 않을 수 있습니다.');
    if (contrast(c('dark'), c('light')) < 4.5) problems.push('진한 색과 연한 배경색이 비슷해 제목이 잘 보이지 않을 수 있습니다.');
    if (contrast(c('dark'), c('page')) < 4.5) problems.push('페이지 배경색이 진한 색과 비슷해 글자가 잘 보이지 않을 수 있습니다.');
    const warn = $('[data-warn]', main);
    warn.hidden = !problems.length;
    warn.innerHTML = problems.map(p => `<p>⚠️ ${esc(p)}</p>`).join('');
  }

  function paintStatus() {
    const el = $('[data-status]', main);
    let text; let kind;
    if (dirty()) { text = '저장하지 않은 변경이 있습니다'; kind = 'warn'; }
    else if (differsFromPublished()) { text = `임시 저장됨${savedAt ? ` (${fmtDateTime(savedAt)})` : ''} · 아직 게시 전`; kind = 'info'; }
    else { text = published ? `홈페이지에 게시됨 (${fmtDateTime(published.published_at)})` : '원래 디자인 사용 중'; kind = 'ok'; }
    el.textContent = text;
    el.dataset.kind = kind;
    $('[data-cancel]', main).disabled = !dirty();
    $('[data-save]', main).disabled = !dirty();
    $('[data-publish]', main).disabled = !dirty() && !differsFromPublished();
    setDirty(dirty());
  }

  function changed() {
    paintControls();
    paintStatus();
    schedulePreview();
  }

  // 불러오기·취소처럼 데이터 전체가 바뀔 때 섹션 목록도 다시 그린다
  function reloadAll() {
    sections.render();
    menus.render();
    changed();
  }

  function openTab(name) {
    tab = name;
    for (const b of $$('[data-tab]', main)) {
      const on = b.dataset.tab === name;
      b.classList.toggle('on', on);
      b.setAttribute('aria-selected', on);
    }
    form.hidden = name !== 'theme';
    sectionsRoot.hidden = name !== 'sections';
    menuRoot.hidden = name !== 'menu';
    if (name === 'sections' && target !== 'page=index') showPage('page=index');
    if (name === 'menu') showMenuPage(menus.variant);
  }

  /* ── 미리보기 ──────────────────────────────────────── */
  function layoutDevice() {
    const d = DEVICES[device];
    const scale = Math.min(1, (stage.clientWidth - 16) / d.w, (stage.clientHeight - 16) / d.h);
    box.style.width = `${Math.round(d.w * scale)}px`;
    box.style.height = `${Math.round(d.h * scale)}px`;
    for (const f of $$('iframe', box)) {
      f.width = d.w;
      f.height = d.h;
      f.style.transform = `scale(${scale})`;
    }
  }

  function schedulePreview() {
    clearTimeout(previewTimer);
    previewState.textContent = '화면 그리는 중…';
    previewTimer = setTimeout(refreshPreview, 350);
  }

  async function refreshPreview() {
    const seq = ++previewSeq;
    previewState.textContent = '화면 그리는 중…';
    try {
      await db.previewDesign(data);
    } catch (err) {
      if (seq === previewSeq) previewState.textContent = '';
      toast(friendlyError(err), 'error', 6000);
      return;
    }
    if (seq !== previewSeq) return;
    const next = document.createElement('iframe');
    next.setAttribute('sandbox', 'allow-scripts');
    next.title = '홈페이지 미리보기';
    next.className = 'ds-frame pending';
    next.src = `/api/admin/preview?${target}&t=${seq}`;
    next.addEventListener('load', () => {
      if (seq !== previewSeq) { next.remove(); return; }
      if (frame && frame !== next) frame.remove();
      frame = next;
      next.classList.remove('pending');
      next.contentWindow.postMessage({ type: 'cms-preview-scroll', y: scrollY }, '*');
      sendFocus();
      pendingFocus = null;
      previewState.textContent = '';
    });
    box.appendChild(next);
    layoutDevice();
  }

  /** 고른 메뉴 구성을 실제로 쓰는 페이지를 맨 위부터 보여 준다 */
  function showMenuPage(name) {
    const { page, posts: slugs, label } = catalog.menus[name].preview;
    if (page) return showPage(`page=${page}`, label);
    const slug = slugs.find(s => posts.some(p => p.slug === s && p.is_published !== false && !p.deleted_at)) ?? slugs[0];
    return showPage(`post=${slug}`, label);
  }

  function showPage(value, label) {
    target = value;
    scrollY = 0;
    const select = $('[data-page]', main);
    if (![...select.options].some(o => o.value === value)) {
      const pageName = value.split('=')[1];
      select.add(new Option(label ?? pageName, value));
    }
    select.value = value;
    refreshPreview();
  }

  function onMessage(e) {
    if (!main.isConnected) { window.removeEventListener('message', onMessage); observer.disconnect(); return; }
    if (!frame || e.source !== frame.contentWindow || !e.data) return;
    if (e.data.type === 'cms-preview-y' && typeof e.data.y === 'number') scrollY = e.data.y;
    if (e.data.type === 'cms-preview-select' && typeof e.data.id === 'string' && target === 'page=index' && tab !== 'menu') {
      openTab('sections');
      sections.select(e.data.id);
    }
    if (e.data.type === 'cms-preview-go' && typeof e.data.path === 'string') {
      const m = e.data.path.match(/^\/(?:([a-z0-9-]+)\.html)?$/);
      if (!m) return;
      const name = m[1] || 'index';
      const post = name.match(/^post-(.+)$/);
      const info = name.match(/^info-(.+)$/);
      showPage(post ? `post=${post[1]}` : info ? `info=${info[1]}` : `page=${name}`);
    }
  }
  window.addEventListener('message', onMessage);
  const observer = new ResizeObserver(layoutDevice);
  observer.observe(stage);

  /* ── 저장·게시·복구 ────────────────────────────────── */
  function adopt(draft) {
    rev = draft.rev;
    savedAt = draft.updated_at;
    data = structuredClone(draft.data);
    saved = canonical(draft.data);
  }

  async function handleConflict(err) {
    if (err?.code !== 'draft_conflict') return false;
    await confirmBox('다른 곳에서 먼저 저장됨', '다른 기기에서 디자인을 먼저 임시 저장했습니다.\n화면을 새로 불러온 뒤 다시 수정해 주세요.', '새로 불러오기');
    setDirty(false);
    go('design', {}, { replace: true });
    return true;
  }

  async function saveNow() {
    adopt(await db.saveDesignDraft(data, rev));
  }

  $('.ds-bar', main).addEventListener('click', async e => {
    const btn = e.target.closest('button');
    if (!btn) return;
    try {
      if (btn.matches('[data-save]')) {
        await busy(btn, saveNow, '저장 중…');
        toast('임시 저장했습니다. 홈페이지에는 아직 반영되지 않았습니다.');
      } else if (btn.matches('[data-cancel]')) {
        if (!(await confirmBox('변경 취소', '마지막으로 저장한 상태로 되돌릴까요?', '되돌리기', true))) return;
        data = JSON.parse(saved);
        return reloadAll();
      } else if (btn.matches('[data-publish]')) {
        if (!(await confirmBox('홈페이지에 게시', '지금 디자인을 실제 홈페이지에 반영할까요?\n보통 1분 안에 방문자에게 표시됩니다.\n(문제가 있으면 [이전 디자인]에서 되돌릴 수 있습니다)', '게시하기'))) return;
        await busy(btn, async () => {
          if (dirty() || rev === 0) await saveNow();
          const r = await db.publishDesign(rev);
          published = r.published ?? published;
          history = (await db.getDesign()).history;
          toast(r.unchanged ? '이미 게시된 디자인과 같습니다.' : '게시했습니다. 1분 안에 홈페이지에 반영됩니다.', r.unchanged ? 'info' : 'ok');
        }, '게시 중…');
      } else if (btn.matches('[data-history]')) {
        await openHistory();
        return;
      } else return;
      reloadAll();
    } catch (err) {
      if (!(await handleConflict(err))) toast(friendlyError(err), 'error', 7000);
    }
  });

  async function openHistory() {
    const rows = history.map(h => `
      <div class="ds-history-row">
        <div><b>${esc(fmtDateTime(h.at))}</b>
          <small class="muted">${esc(HISTORY_KIND[h.kind] || '')}${published?.id === h.id ? ' · 현재 홈페이지' : ''}</small></div>
        <button type="button" class="btn btn-sm" data-load="${esc(h.id)}">불러오기</button>
      </div>`).join('');
    let id = null;
    await modal({
      title: '이전 디자인',
      wide: true,
      body: `<p class="small muted">불러온 디자인은 먼저 미리보기로 표시됩니다. [홈페이지에 게시]를 누르기 전까지 홈페이지는 바뀌지 않습니다.</p>
        <div class="ds-history">
          <div class="ds-history-row"><div><b>원래 디자인</b><small class="muted">처음 홈페이지 디자인</small></div>
            <button type="button" class="btn btn-sm" data-load="original">불러오기</button></div>
          ${rows || '<p class="muted small">아직 게시한 디자인이 없습니다.</p>'}
        </div>`,
      buttons: [{ label: '닫기', value: null }],
      onOpen: root => root.addEventListener('click', e => {
        const b = e.target.closest('[data-load]');
        if (b) { id = b.dataset.load; root.querySelector('.modal-actions button').click(); }
      }),
    });
    if (!id) return;
    // 저장하지 않은 작업은 먼저 저장해 서버의 작업 보관본에 남긴다
    if (dirty()) await saveNow();
    adopt(await db.restoreDesign(id, rev));
    history = (await db.getDesign()).history;
    toast('이전 디자인을 불러왔습니다. 확인 후 [홈페이지에 게시]를 눌러 주세요.', 'info', 5000);
    scrollY = 0;
    reloadAll();
  }

  /* ── 입력 연결 ─────────────────────────────────────── */
  form.addEventListener('submit', e => e.preventDefault());
  form.addEventListener('input', e => {
    if (e.target.matches('[data-color]')) setColor(e.target.dataset.color, e.target.value.toLowerCase());
  });
  form.addEventListener('change', e => {
    const f = e.target.closest('[data-font]');
    if (f) setPath(`fonts.${f.dataset.font}`, f.value, f.value === 'original');
  });
  form.addEventListener('click', e => {
    const reset = e.target.closest('[data-color-reset]');
    if (reset) return setColor(reset.dataset.colorReset, catalog.colors[reset.dataset.colorReset]);
    const pal = e.target.closest('[data-palette]');
    if (pal) {
      const { colors } = PALETTES[+pal.dataset.palette];
      for (const k of ['accent', 'dark', 'light']) setColor(k, colors ? colors[k] : catalog.colors[k]);
      return undefined;
    }
    const opt = e.target.closest('[data-path] button');
    if (opt) {
      const { path } = opt.closest('[data-path]').dataset;
      setPath(path, opt.dataset.v, opt.dataset.v === 'original');
    }
    return undefined;
  });
  $('.ds-tabs', main).addEventListener('click', e => {
    const b = e.target.closest('[data-tab]');
    if (b) openTab(b.dataset.tab);
  });
  $('[data-devices]', main).addEventListener('click', e => {
    const b = e.target.closest('[data-device]');
    if (!b) return;
    device = b.dataset.device;
    paintControls();
    layoutDevice();
  });
  $('[data-page]', main).addEventListener('change', e => showPage(e.target.value));

  sections.render();
  menus.render();
  paintControls();
  paintStatus();
  layoutDevice();
  refreshPreview();
}
