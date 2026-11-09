// 디자인 편집 › 메인 페이지 섹션: 드래그로 순서 변경, 숨기기·복구·추가·삭제, 사진과 글의 위치·크기·정렬.
// 값은 디자인 데이터(data.sections.index)에 기본값이 아닌 것만 남긴다.
import { $, esc, toast, busy, modal, confirmBox, friendlyError } from '../ui.js';
import { uploadImage, pickFiles, checkFile } from '../upload.js';

const OPTION_LABELS = {
  spacing: { original: '원래대로', compact: '좁게', wide: '넓게' },
  textAlign: { left: '왼쪽', center: '가운데', right: '오른쪽' },
  textSize: { original: '원래대로', small: '작게', large: '크게' },
  imagePosition: { left: '왼쪽', right: '오른쪽', top: '위' },
  imageWidth: { original: '원래대로', 30: '작게', 40: '보통', 50: '크게', 60: '아주 크게' },
};
const OPTION_TITLES = { spacing: '위아래 여백', textAlign: '글 정렬', textSize: '글자 크기', imagePosition: '사진 위치', imageWidth: '사진 크기' };
const OPTION_DEFAULT = { spacing: 'original', textSize: 'original', imageWidth: 'original' };
const NEW_TEXT = { title: '새 제목을 입력하세요', body: '여기에 설명을 입력하세요.' };
const keysOf = o => Object.keys(o);
const sameList = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);

function luminance(hex) {
  const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map(c => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function newId() {
  const bytes = crypto.getRandomValues(new Uint8Array(4));
  return `a${[...bytes].map(b => b.toString(16).padStart(2, '0')).join('')}`;
}

/**
 * @param {{ root: HTMLElement, catalog: object, getData: () => object, onChange: () => void, onFocus: (id: string) => void }} opts
 */
export function createSectionsPanel({ root, catalog, getData, onChange, onFocus }) {
  const builtins = catalog.sections.index;
  let selected = null;

  /* ── 데이터 ──────────────────────────────────────── */
  const index = () => getData().sections?.index ?? {};
  const added = () => index().added ?? [];
  function ensure() {
    const d = getData();
    d.sections = d.sections || {};
    d.sections.index = d.sections.index || {};
    return d.sections.index;
  }
  const defaultOrder = list => [...builtins.filter(b => b.id !== 'map').map(b => b.id), ...list.map(a => a.id), 'map'];
  const currentOrder = () => index().order ?? defaultOrder(added());
  const defOf = id => {
    const b = builtins.find(x => x.id === id);
    if (b) return b;
    const a = added().find(x => x.id === id);
    return a ? { ...catalog.templates[a.type], id, added: true, type: a.type, label: a.title || catalog.templates[a.type].label } : null;
  };
  const itemOf = id => (added().find(x => x.id === id) ?? index().items?.[id] ?? {});
  /** 설정을 넣을 객체 (없으면 만든다) */
  function writable(id) {
    const a = added().find(x => x.id === id);
    if (a) return a;
    const i = ensure();
    i.items = i.items || {};
    i.items[id] = i.items[id] || {};
    return i.items[id];
  }
  /** 비었거나 기본값과 같은 항목 정리: 저장된 내용과 비교할 때 차이가 생기지 않도록 */
  function tidy() {
    const d = getData();
    const i = d.sections?.index;
    if (!i) return;
    if (i.added && !i.added.length) delete i.added;
    if (i.order && sameList(i.order, defaultOrder(i.added ?? []))) delete i.order;
    if (i.items) {
      for (const k of keysOf(i.items)) if (!keysOf(i.items[k]).length) delete i.items[k];
      if (!keysOf(i.items).length) delete i.items;
    }
    if (!keysOf(i).length) delete d.sections.index;
    if (d.sections && !keysOf(d.sections).length) delete d.sections;
  }
  function setValue(id, key, value, isDefault) {
    const t = writable(id);
    if (isDefault) delete t[key]; else t[key] = value;
    tidy();
  }
  function commit({ redraw = true } = {}) {
    tidy();
    if (redraw) render();
    onChange();
  }

  /* ── 화면 ────────────────────────────────────────── */
  const optionDefault = (def, key) => {
    if (key === 'textAlign') return def.align;
    if (key === 'imagePosition') return def.image;
    return OPTION_DEFAULT[key];
  };
  const seg = (id, key, def) => {
    const cur = itemOf(id)[key] ?? optionDefault(def, key);
    return `<div class="field"><span>${OPTION_TITLES[key]}</span><div class="seg" role="radiogroup" aria-label="${OPTION_TITLES[key]}" data-option="${key}">
      ${Object.entries(OPTION_LABELS[key]).map(([v, t]) => `<button type="button" role="radio" data-v="${v}" class="${v === cur ? 'on' : ''}" aria-checked="${v === cur}">${t}</button>`).join('')}
    </div></div>`;
  };

  function backgroundHtml(id) {
    const bg = itemOf(id).background;
    const mode = bg?.image ? 'image' : bg?.color ? 'color' : 'original';
    const labels = { original: '원래대로', color: '색상', image: '사진' };
    return `<div class="field"><span>배경</span>
      <div class="seg" role="radiogroup" aria-label="배경" data-bg-mode>
        ${Object.entries(labels).map(([v, t]) => `<button type="button" role="radio" data-v="${v}" class="${v === mode ? 'on' : ''}" aria-checked="${v === mode}">${t}</button>`).join('')}
      </div>
      ${mode === 'color' ? `<input type="color" class="sec-color" data-bg-color value="${esc(bg.color)}" aria-label="배경색">` : ''}
      ${mode === 'image' ? `<div class="sec-photo"><img src="${esc(bg.image)}" alt=""><button type="button" class="btn btn-sm" data-bg-image>사진 바꾸기</button></div><p class="hint">사진 위 글자가 잘 보이는지 미리보기로 확인해 주세요.</p>` : ''}
      <div data-bg-warn></div>
    </div>`;
  }

  function bgWarning(id, def) {
    const color = itemOf(id).background?.color;
    if (!color) return '';
    const light = def.lightText || id === 'cta' || id === 'stats';
    const lum = luminance(color);
    return (light ? lum > 0.45 : lum < 0.18) ? `<p class="ds-warn">⚠️ 배경색이 글자색과 비슷해 글자가 잘 보이지 않을 수 있습니다.</p>` : '';
  }

  function fieldsHtml(id, def) {
    const a = itemOf(id);
    const { limits, buttonTargets } = catalog;
    const parts = [];
    if (def.fields.includes('title')) parts.push(`<label class="field"><span>제목</span><input type="text" data-field="title" maxlength="${limits.title}" value="${esc(a.title ?? '')}"></label>`);
    if (def.fields.includes('body')) parts.push(`<label class="field"><span>설명</span><textarea rows="4" data-field="body" maxlength="${limits.body}">${esc(a.body ?? '')}</textarea></label>`);
    if (def.fields.includes('image')) {
      parts.push(`<div class="field"><span>사진</span><div class="sec-photo">${a.image ? `<img src="${esc(a.image)}" alt="">` : ''}<button type="button" class="btn btn-sm" data-pick-image>${a.image ? '사진 바꾸기' : '사진 올리기'}</button></div></div>`);
      parts.push(`<label class="field"><span>사진 설명</span><input type="text" data-field="imageAlt" maxlength="${limits.imageAlt}" value="${esc(a.imageAlt ?? '')}"></label>`);
    }
    if (def.fields.includes('buttonLabel')) {
      parts.push(`<label class="field"><span>버튼 글자</span><input type="text" data-field="buttonLabel" maxlength="${limits.buttonLabel}" value="${esc(a.buttonLabel ?? '')}"></label>`);
      parts.push(`<label class="field"><span>버튼을 누르면</span><select data-button-href>${buttonTargets.map(t => `<option value="${esc(t.href)}" ${t.href === a.buttonHref ? 'selected' : ''}>${esc(t.label)}</option>`).join('')}</select></label>`);
    }
    if (def.fields.includes('photos')) {
      const photos = a.photos ?? [];
      parts.push(`<div class="field"><span>사진 (${photos.length}/${limits.photos})</span>
        <div class="sec-photos">${photos.map((u, i) => `<div class="sec-thumb"><img src="${esc(u)}" alt=""><button type="button" data-photo-del="${i}" aria-label="사진 삭제">×</button></div>`).join('')}</div>
        ${photos.length < limits.photos ? '<button type="button" class="btn btn-sm" data-add-photo>사진 추가</button>' : ''}</div>`);
    }
    return parts.join('');
  }

  function settingsHtml(id, def) {
    if (!def.added && !def.caps.length) return '<div class="sec-settings"><p class="hint">이 섹션은 순서와 표시 여부만 바꿀 수 있습니다.</p></div>';
    return `<div class="sec-settings">
      ${def.added ? fieldsHtml(id, def) : ''}
      ${def.caps.includes('imagePosition') ? seg(id, 'imagePosition', def) : ''}
      ${def.caps.includes('imageWidth') ? seg(id, 'imageWidth', def) : ''}
      ${def.caps.includes('textAlign') ? seg(id, 'textAlign', def) : ''}
      ${def.caps.includes('textSize') ? seg(id, 'textSize', def) : ''}
      ${def.caps.includes('spacing') ? seg(id, 'spacing', def) : ''}
      ${def.caps.includes('background') ? backgroundHtml(id) : ''}
      ${def.caps.includes('background') ? bgWarning(id, def) : ''}
    </div>`;
  }

  function render() {
    const removed = builtins.filter(b => index().items?.[b.id]?.removed);
    const visible = currentOrder().filter(id => !index().items?.[id]?.removed);
    root.innerHTML = `
      <section class="ds-group">
        <h2>메인 페이지 섹션</h2>
        <p class="hint">⠿ 를 끌어서 순서를 바꾸고, 이름을 누르면 사진과 글의 배치를 바꿀 수 있습니다.</p>
        <ul class="sec-list" data-list>
          ${visible.map(id => {
            const def = defOf(id);
            const item = itemOf(id);
            const open = id === selected;
            return `<li class="sec-row ${open ? 'open' : ''} ${item.hidden ? 'off' : ''}" data-id="${esc(id)}">
              <div class="sec-head">
                <button type="button" class="sec-handle" data-handle aria-label="${esc(def.label)} 순서 이동">⠿</button>
                <button type="button" class="sec-name" data-select aria-expanded="${open}">${esc(def.label)}${item.hidden ? ' <small>숨김</small>' : ''}${def.added ? ' <small>추가</small>' : ''}</button>
                <button type="button" class="sec-act" data-up aria-label="위로">▲</button>
                <button type="button" class="sec-act" data-down aria-label="아래로">▼</button>
              </div>
              ${open ? `${settingsHtml(id, def)}
                <div class="sec-tools">
                  <button type="button" class="btn btn-sm" data-toggle>${item.hidden ? '다시 표시' : '숨기기'}</button>
                  <button type="button" class="btn btn-sm btn-danger-ghost" data-delete>삭제</button>
                </div>` : ''}
            </li>`;
          }).join('')}
        </ul>
        <button type="button" class="btn btn-block" data-add ${added().length >= catalog.limits.added ? 'disabled' : ''}>＋ 섹션 추가</button>
      </section>
      ${removed.length ? `<section class="ds-group">
        <h2>삭제한 섹션</h2>
        <p class="hint">원래 있던 섹션은 언제든 복구할 수 있습니다.</p>
        ${removed.map(b => `<div class="sec-removed"><span>${esc(b.label)}</span><button type="button" class="btn btn-sm" data-restore="${esc(b.id)}">복구</button></div>`).join('')}
      </section>` : ''}`;
  }

  /* ── 순서 ────────────────────────────────────────── */
  function applyVisibleOrder(visible) {
    const isRemoved = id => index().items?.[id]?.removed;
    const queue = [...visible];
    ensure().order = currentOrder().map(id => (isRemoved(id) ? id : queue.shift()));
  }
  function moveBy(id, delta) {
    const visible = currentOrder().filter(x => !index().items?.[x]?.removed);
    const at = visible.indexOf(id);
    const to = at + delta;
    if (to < 0 || to >= visible.length) return;
    [visible[at], visible[to]] = [visible[to], visible[at]];
    applyVisibleOrder(visible);
    commit();
  }

  let drag = null;
  root.addEventListener('pointerdown', e => {
    const handle = e.target.closest('[data-handle]');
    if (!handle) return;
    e.preventDefault();
    const row = handle.closest('.sec-row');
    handle.setPointerCapture(e.pointerId);
    row.classList.add('dragging');
    drag = { row, handle, before: [...row.parentElement.children].map(r => r.dataset.id) };
  });
  root.addEventListener('pointermove', e => {
    if (!drag) return;
    const list = drag.row.parentElement;
    const next = [...list.children].filter(r => r !== drag.row)
      .find(r => { const b = r.getBoundingClientRect(); return e.clientY < b.top + b.height / 2; });
    if (next) { if (next !== drag.row.nextElementSibling) list.insertBefore(drag.row, next); }
    else if (list.lastElementChild !== drag.row) list.appendChild(drag.row);
  });
  const endDrag = () => {
    if (!drag) return;
    const { row, before } = drag;
    drag = null;
    row.classList.remove('dragging');
    const after = [...row.parentElement.children].map(r => r.dataset.id);
    if (sameList(before, after)) return;
    applyVisibleOrder(after);
    commit();
  };
  root.addEventListener('pointerup', endDrag);
  root.addEventListener('pointercancel', endDrag);

  /* ── 사진 ────────────────────────────────────────── */
  async function chooseImage(btn) {
    const [file] = await pickFiles();
    if (!file) return null;
    const problem = checkFile(file);
    if (problem) { toast(problem, 'error', 6000); return null; }
    try {
      const { url } = await busy(btn, () => uploadImage(file, 'pages'), '올리는 중…');
      return url;
    } catch (err) {
      toast(friendlyError(err), 'error', 6000);
      return null;
    }
  }

  /* ── 추가·삭제 ───────────────────────────────────── */
  async function addSection() {
    let type = null;
    await modal({
      title: '어떤 섹션을 추가할까요?',
      body: `<div class="sec-templates">${Object.entries(catalog.templates).map(([k, t]) => `<button type="button" class="sec-template" data-template="${esc(k)}"><b>${esc(t.label)}</b><small class="muted">${esc(t.desc)}</small></button>`).join('')}</div>`,
      buttons: [{ label: '취소', value: null }],
      onOpen: back => back.addEventListener('click', e => {
        const b = e.target.closest('[data-template]');
        if (b) { type = b.dataset.template; back.querySelector('.modal-actions button').click(); }
      }),
    });
    if (!type) return;
    const def = catalog.templates[type];
    const section = { id: newId(), type };
    if (def.fields.includes('title')) section.title = NEW_TEXT.title;
    if (def.fields.includes('body')) section.body = NEW_TEXT.body;
    if (def.fields.includes('buttonLabel')) { section.buttonLabel = '자세히 보기'; section.buttonHref = catalog.buttonTargets[0].href; }
    // 고른 섹션 바로 아래, 없으면 지도 위에 넣는다
    const before = currentOrder();
    const i = ensure();
    i.added = [...(i.added ?? []), section];
    const at = selected && before.includes(selected) ? before.indexOf(selected) + 1 : Math.max(0, before.indexOf('map'));
    i.order = [...before.slice(0, at), section.id, ...before.slice(at)];
    selected = section.id;
    commit();
    onFocus(section.id);
  }

  async function deleteSection(id) {
    const def = defOf(id);
    if (def.added) {
      if (!(await confirmBox('섹션 삭제', `"${def.label}" 섹션을 삭제할까요?\n입력한 글과 사진 연결이 함께 사라집니다.\n(게시 전이면 [변경 취소]로, 게시 후에는 [이전 디자인]으로 되돌릴 수 있습니다)`, '삭제', true))) return;
      const i = ensure();
      const order = currentOrder().filter(x => x !== id);
      i.added = added().filter(a => a.id !== id);
      i.order = order;
    } else {
      if (!(await confirmBox('섹션 삭제', `"${def.label}" 섹션을 메인 페이지에서 뺄까요?\n아래 [삭제한 섹션]에서 언제든 복구할 수 있습니다.`, '삭제', true))) return;
      const item = writable(id);
      delete item.hidden;
      item.removed = true;
    }
    selected = null;
    commit();
  }

  /* ── 입력 연결 ───────────────────────────────────── */
  root.addEventListener('click', async e => {
    const row = e.target.closest('.sec-row');
    const id = row?.dataset.id;
    if (e.target.closest('[data-add]')) return addSection();
    const restore = e.target.closest('[data-restore]');
    if (restore) {
      setValue(restore.dataset.restore, 'removed', false, true);
      return commit();
    }
    if (!id) return undefined;
    if (e.target.closest('[data-select]')) {
      selected = selected === id ? null : id;
      render();
      if (selected) onFocus(id);
      return undefined;
    }
    if (e.target.closest('[data-up]')) return moveBy(id, -1);
    if (e.target.closest('[data-down]')) return moveBy(id, 1);
    if (e.target.closest('[data-toggle]')) {
      setValue(id, 'hidden', true, !!itemOf(id).hidden);
      return commit();
    }
    if (e.target.closest('[data-delete]')) return deleteSection(id);
    const def = defOf(id);
    const opt = e.target.closest('[data-option] button');
    if (opt) {
      const { option } = opt.closest('[data-option]').dataset;
      setValue(id, option, opt.dataset.v, opt.dataset.v === optionDefault(def, option));
      return commit();
    }
    const mode = e.target.closest('[data-bg-mode] button');
    if (mode) {
      if (mode.dataset.v === 'original') setValue(id, 'background', null, true);
      else if (mode.dataset.v === 'color') setValue(id, 'background', { color: '#ffffff' }, false);
      else {
        const url = await chooseImage(mode);
        if (!url) return undefined;
        setValue(id, 'background', { image: url }, false);
      }
      return commit();
    }
    const bgImage = e.target.closest('[data-bg-image]');
    if (bgImage) {
      const url = await chooseImage(bgImage);
      if (url) { setValue(id, 'background', { image: url }, false); commit(); }
      return undefined;
    }
    const pick = e.target.closest('[data-pick-image]');
    if (pick) {
      const url = await chooseImage(pick);
      if (url) { setValue(id, 'image', url, false); commit(); }
      return undefined;
    }
    const addPhoto = e.target.closest('[data-add-photo]');
    if (addPhoto) {
      const url = await chooseImage(addPhoto);
      if (url) { setValue(id, 'photos', [...(itemOf(id).photos ?? []), url], false); commit(); }
      return undefined;
    }
    const delPhoto = e.target.closest('[data-photo-del]');
    if (delPhoto) {
      const photos = [...(itemOf(id).photos ?? [])];
      photos.splice(+delPhoto.dataset.photoDel, 1);
      setValue(id, 'photos', photos, !photos.length);
      return commit();
    }
    return undefined;
  });
  root.addEventListener('input', e => {
    const id = e.target.closest('.sec-row')?.dataset.id;
    if (!id) return;
    if (e.target.matches('[data-field]')) {
      const v = e.target.value;
      setValue(id, e.target.dataset.field, v, v === '');
      commit({ redraw: false });
      if (e.target.dataset.field === 'title') $(`.sec-row[data-id="${CSS.escape(id)}"] .sec-name`, root).firstChild.textContent = v || catalog.templates[itemOf(id).type].label;
    } else if (e.target.matches('[data-bg-color]')) {
      setValue(id, 'background', { color: e.target.value.toLowerCase() }, false);
      const box = e.target.closest('.sec-settings');
      const warn = box.querySelector(':scope > .ds-warn');
      warn?.remove();
      const html = bgWarning(id, defOf(id));
      if (html) box.insertAdjacentHTML('beforeend', html);
      commit({ redraw: false });
    }
  });
  root.addEventListener('change', e => {
    const id = e.target.closest('.sec-row')?.dataset.id;
    if (id && e.target.matches('[data-button-href]')) { setValue(id, 'buttonHref', e.target.value, false); commit({ redraw: false }); }
  });

  return {
    render,
    select(id) {
      if (!defOf(id) || index().items?.[id]?.removed) return;
      selected = id;
      render();
      root.querySelector('.sec-row.open')?.scrollIntoView({ block: 'nearest' });
    },
  };
}
