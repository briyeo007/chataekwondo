// 디자인 편집 › 메뉴 관리: 3가지 메뉴 구성의 이름·표시 여부·순서를 구성별로 바꾼다.
// 연결 주소는 표시만 하며 바꿀 수 없다. 값은 디자인 데이터(data.menu)에 기본값이 아닌 것만 남긴다.
import { $, esc, toast, confirmBox } from '../ui.js';
import { attachSort } from './sortable.js';

const FORBIDDEN = /[\u0000-\u001f\u007f<>]/g; // eslint-disable-line no-control-regex
const LONG_TOP_MENU = 34; // 좁은 PC 화면에서 한 줄에 들어가는 상단 메뉴 글자 수의 대략적인 값
const GROUP = 'about';
const sameList = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);

/**
 * @param {{ root: HTMLElement, catalog: object, getData: () => object, onChange: () => void, onVariant: (name: string) => void }} opts
 */
export function createMenuPanel({ root, catalog, getData, onChange, onVariant }) {
  const variants = catalog.menus;
  let current = Object.keys(variants)[0];

  /* ── 데이터 ──────────────────────────────────────── */
  const def = () => variants[current];
  const cfg = () => getData().menu?.[current] ?? {};
  const keysOf = kids => kids.map(x => x.key);
  const topOrder = () => cfg().order ?? keysOf(def().top);
  const childOrder = () => cfg().children ?? keysOf(def().children);
  const itemOf = key => cfg().items?.[key] ?? {};
  const isTop = key => def().top.some(x => x.key === key);
  const defaultLabel = key => [...def().top, ...def().children].find(x => x.key === key).label;
  const labelOf = key => itemOf(key).label ?? defaultLabel(key);

  function ensure() {
    const d = getData();
    d.menu = d.menu || {};
    d.menu[current] = d.menu[current] || {};
    return d.menu[current];
  }
  function writable(key) {
    const c = ensure();
    c.items = c.items || {};
    c.items[key] = c.items[key] || {};
    return c.items[key];
  }
  /** 비었거나 기본값과 같은 항목 정리: 저장된 내용과 비교할 때 차이가 생기지 않도록 */
  function tidy() {
    const d = getData();
    const c = d.menu?.[current];
    if (!c) return;
    if (c.order && sameList(c.order, keysOf(def().top))) delete c.order;
    if (c.children && sameList(c.children, keysOf(def().children))) delete c.children;
    if (c.items) {
      for (const k of Object.keys(c.items)) if (!Object.keys(c.items[k]).length) delete c.items[k];
      if (!Object.keys(c.items).length) delete c.items;
    }
    if (!Object.keys(c).length) delete d.menu[current];
    if (!Object.keys(d.menu).length) delete d.menu;
  }
  function commit({ redraw = true } = {}) {
    tidy();
    if (redraw) render(); else paintWarning();
    onChange();
  }

  /* ── 화면 ────────────────────────────────────────── */
  function rowHtml(key, childrenHtml = '') {
    const item = itemOf(key);
    const top = isTop(key);
    const max = top ? catalog.limits.menuTop : catalog.limits.menuChild;
    const placeholder = defaultLabel(key);
    return `<li class="menu-row ${item.hidden ? 'off' : ''}" data-id="${esc(key)}">
      <div class="sec-head">
        <button type="button" class="sec-handle" data-handle aria-label="${esc(placeholder)} 순서 이동">⠿</button>
        <input type="text" class="menu-label" data-label value="${esc(item.label ?? placeholder)}" maxlength="${max}" placeholder="${esc(placeholder)}" aria-label="${esc(placeholder)} 메뉴 이름">
        <button type="button" class="menu-eye" data-toggle aria-pressed="${!item.hidden}">${item.hidden ? '숨김' : '표시'}</button>
        <button type="button" class="sec-act" data-up aria-label="위로">▲</button>
        <button type="button" class="sec-act" data-down aria-label="아래로">▼</button>
      </div>
      <div class="menu-link">
        <span>${key === GROUP && top ? '🔒 아래 메뉴를 펼치는 묶음' : `🔒 ${esc(key)}.html`}</span>
        ${item.label ? '<button type="button" class="link-sm" data-reset-label>원래 이름</button>' : ''}
      </div>
      ${childrenHtml}
    </li>`;
  }

  function render() {
    const hasChanges = name => !!getData().menu?.[name];
    const group = def().children.length
      ? `<ul class="sec-list menu-children" data-list="children">${childOrder().map(k => rowHtml(k)).join('')}</ul>` : '';
    root.innerHTML = `
      <section class="ds-group">
        <h2>메뉴 관리</h2>
        <p class="hint">홈페이지에는 메뉴 구성이 3가지 있습니다. 구성마다 따로 바꾸며, 한 구성을 바꿔도 나머지 구성은 그대로입니다.</p>
        <div class="menu-variants" role="radiogroup" aria-label="메뉴 구성">
          ${Object.entries(variants).map(([name, v]) => `<button type="button" role="radio" class="${name === current ? 'on' : ''}" aria-checked="${name === current}" data-variant="${esc(name)}">${esc(v.label)}${hasChanges(name) ? ' <i aria-label="변경됨">●</i>' : ''}</button>`).join('')}
        </div>
        <p class="hint"><b>사용하는 페이지:</b> ${esc(def().desc)}</p>
      </section>
      <section class="ds-group">
        <p class="hint">⠿ 를 끌거나 ▲▼ 로 순서를 바꾸고, 칸을 눌러 이름을 고칩니다. 🔒 연결 주소는 바뀌지 않습니다.</p>
        <ul class="sec-list" data-list="top">${topOrder().map(k => rowHtml(k, k === GROUP ? group : '')).join('')}</ul>
        <div class="ds-warn" data-long-warn hidden><p>⚠️ 메뉴 이름이 길어 PC 화면에서 두 줄로 표시될 수 있습니다. 미리보기로 확인해 주세요.</p></div>
        <p class="hint">메뉴에서 숨겨도 페이지는 삭제되지 않으며, 주소로 접속하거나 다른 링크로 들어갈 수 있습니다.</p>
        <button type="button" class="btn btn-sm" data-reset-variant ${hasChanges(current) ? '' : 'disabled'}>이 메뉴 구성을 원래대로</button>
      </section>`;
    paintWarning();
  }

  function paintWarning() {
    const chars = topOrder().filter(k => !itemOf(k).hidden).reduce((n, k) => n + labelOf(k).length, 0);
    $('[data-long-warn]', root).hidden = chars <= LONG_TOP_MENU;
  }

  /* ── 순서 ────────────────────────────────────────── */
  function setOrder(field, list) {
    ensure()[field] = list;
    commit();
  }
  const fieldOf = key => (isTop(key) ? 'order' : 'children');
  function moveBy(key, delta) {
    const field = fieldOf(key);
    const list = [...(field === 'order' ? topOrder() : childOrder())];
    const at = list.indexOf(key);
    const to = at + delta;
    if (to < 0 || to >= list.length) return;
    [list[at], list[to]] = [list[to], list[at]];
    setOrder(field, list);
  }
  attachSort(root, {
    row: '.menu-row',
    onEnd: (after, list) => setOrder(list.dataset.list === 'children' ? 'children' : 'order', after),
  });

  /* ── 표시 여부 ───────────────────────────────────── */
  function toggle(key) {
    if (itemOf(key).hidden) {
      delete writable(key).hidden;
      commit();
      return;
    }
    const peers = isTop(key) ? topOrder() : childOrder();
    if (!peers.some(k => k !== key && !itemOf(k).hidden)) {
      toast(isTop(key) ? '상단 메뉴는 하나 이상 표시해야 합니다.' : `하위 메뉴를 모두 숨기려면 "${labelOf(GROUP)}" 묶음을 숨겨 주세요.`, 'error', 5000);
      return;
    }
    writable(key).hidden = true;
    commit();
  }

  /* ── 입력 연결 ───────────────────────────────────── */
  root.addEventListener('click', async e => {
    const variant = e.target.closest('[data-variant]');
    if (variant) {
      current = variant.dataset.variant;
      render();
      onVariant(current);
      return;
    }
    if (e.target.closest('[data-reset-variant]')) {
      if (!(await confirmBox('메뉴 원래대로', `"${def().label}"의 이름·순서·표시 여부를 처음 상태로 되돌릴까요?\n(저장 전이면 [변경 취소]로 다시 되돌릴 수 있습니다)`, '되돌리기', true))) return;
      delete getData().menu?.[current];
      if (getData().menu && !Object.keys(getData().menu).length) delete getData().menu;
      commit();
      return;
    }
    const key = e.target.closest('.menu-row')?.dataset.id;
    if (!key) return;
    if (e.target.closest('[data-up]')) moveBy(key, -1);
    else if (e.target.closest('[data-down]')) moveBy(key, 1);
    else if (e.target.closest('[data-toggle]')) toggle(key);
    else if (e.target.closest('[data-reset-label]')) {
      delete writable(key).label;
      commit();
    }
  });

  root.addEventListener('input', e => {
    if (!e.target.matches('[data-label]')) return;
    const clean = e.target.value.replace(FORBIDDEN, '');
    if (clean !== e.target.value) e.target.value = clean;
    const key = e.target.closest('.menu-row').dataset.id;
    const name = clean.trim();
    // 비워 두면 원래 이름으로 표시한다 (칸에는 원래 이름이 흐리게 보임)
    if (!name || name === defaultLabel(key)) delete writable(key).label;
    else writable(key).label = name;
    commit({ redraw: false });
  });

  return {
    render,
    get variant() { return current; },
  };
}
