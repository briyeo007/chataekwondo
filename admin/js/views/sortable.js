// 손잡이([data-handle])를 끌어 같은 목록 안에서 순서를 바꾼다. 마우스와 터치를 모두 지원한다.

const idsOf = list => [...list.children].map(r => r.dataset.id);
// 펼쳐진 긴 줄도 제목 부근을 지나면 바로 자리가 바뀌도록 기준선을 위쪽으로 제한한다
const SWAP_LINE = 28;

/**
 * @param {HTMLElement} root 이벤트를 받을 요소 (목록을 다시 그려도 유지되는 요소)
 * @param {{ row: string, onEnd: (ids: string[], list: HTMLElement) => void }} opts
 *   row: 움직일 줄의 선택자. onEnd: 순서가 실제로 바뀌었을 때 새 순서로 호출
 */
export function attachSort(root, { row: rowSelector, onEnd }) {
  let drag = null;
  root.addEventListener('pointerdown', e => {
    const handle = e.target.closest('[data-handle]');
    if (!handle) return;
    e.preventDefault();
    const row = handle.closest(rowSelector);
    handle.setPointerCapture(e.pointerId);
    row.classList.add('dragging');
    drag = { row, before: idsOf(row.parentElement) };
  });
  root.addEventListener('pointermove', e => {
    if (!drag) return;
    const list = drag.row.parentElement;
    const next = [...list.children].filter(r => r !== drag.row)
      .find(r => { const b = r.getBoundingClientRect(); return e.clientY < b.top + Math.min(b.height / 2, SWAP_LINE); });
    if (next) { if (next !== drag.row.nextElementSibling) list.insertBefore(drag.row, next); }
    else if (list.lastElementChild !== drag.row) list.appendChild(drag.row);
  });
  const end = () => {
    if (!drag) return;
    const { row, before } = drag;
    drag = null;
    row.classList.remove('dragging');
    const list = row.parentElement;
    const after = idsOf(list);
    if (after.some((id, i) => id !== before[i])) onEnd(after, list);
  };
  root.addEventListener('pointerup', end);
  root.addEventListener('pointercancel', end);
}
