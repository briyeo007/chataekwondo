// 메인 페이지 › 태권도 관련 기관 배너: 추가 · 수정 · 삭제 · 순서 · 공개 여부
// 배너를 누르면 기관 홈페이지가 새 탭으로 열린다. 공개된 기관이 없으면 영역 자체가 보이지 않는다.
import { db } from '../api.js';
import { $, esc, toast, confirmBox, modal, busy, friendlyError, isConflict } from '../ui.js';
import { uploadImage, pickFiles, checkFile } from '../upload.js';
import { attachSort } from './sortable.js';
import { go } from '../app.js';

const MAX = 30;
const hostOf = u => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return u; } };

/** 관장님이 주소를 "www.xxx.or.kr" 처럼 입력해도 되도록 https:// 를 붙이고 형식을 확인 */
export function normalizeLink(raw) {
  let s = String(raw || '').trim();
  if (!s) return { error: '홈페이지 주소를 입력해 주세요.' };
  if (!/^https?:\/\//i.test(s)) s = `https://${s.replace(/^\/+/, '')}`;
  let u;
  try { u = new URL(s); } catch { return { error: '홈페이지 주소 형식이 올바르지 않습니다. 예: https://www.kukkiwon.or.kr' }; }
  if (!u.hostname.includes('.') || /\s/.test(s)) return { error: '홈페이지 주소 형식이 올바르지 않습니다. 예: https://www.kukkiwon.or.kr' };
  return { url: s };
}

export async function renderOrgs(main) {
  let list = await db.listOrgs();
  const reload = () => go('orgs', {}, { replace: true });

  main.innerHTML = `
    <div class="page-head">
      <div><h1 class="page-title">기관 배너</h1></div>
      <div class="btn-row">
        <a class="btn btn-ghost" href="/#cha-orgs-title" target="_blank" rel="noopener">홈페이지에서 보기 ↗</a>
        <button class="btn btn-primary" data-add ${list.length >= MAX ? 'disabled' : ''}>＋ 기관 추가</button>
      </div>
    </div>
    <p class="muted small">메인 화면 맨 아래(푸터 위) <b>태권도 관련 기관</b>에 보이는 배너입니다. 배너를 누르면 기관 홈페이지가 <b>새 탭</b>으로 열립니다.<br>
      <b>공개</b>로 둔 기관만 보이며, 공개된 기관이 하나도 없으면 이 영역은 보이지 않습니다.
      ⠿ 손잡이를 끌거나 ▲▼ 버튼으로 순서를 바꿀 수 있습니다. (최대 ${MAX}개)</p>
    <div class="staff-admin-list">
      ${list.map((o, i) => rowHtml(o, i, list.length)).join('') || '<div class="card empty">등록된 기관이 없습니다. [＋ 기관 추가]를 눌러 주세요.</div>'}
    </div>`;

  const saveOrder = async ids => {
    try {
      list = await db.reorderOrgs(ids);
      toast('순서를 저장했습니다. 1분 안에 홈페이지에 반영됩니다.');
    } catch (err) {
      toast(isConflict(err) ? '다른 곳에서 먼저 수정되었습니다. 화면을 새로 불러옵니다.' : friendlyError(err), 'error', 6000);
    }
    reload();
  };
  attachSort(main, { row: '.org-row', onEnd: ids => saveOrder(ids) });

  main.addEventListener('click', async e => {
    const t = e.target;
    if (t.closest('[data-add]')) return editFlow(null, reload);
    const row = t.closest('.org-row');
    if (!row) return;
    const o = list.find(x => x.id === row.dataset.id);
    try {
      if (t.closest('[data-edit]')) return editFlow(o, reload);
      const mv = t.closest('[data-move]');
      if (mv) {
        const ids = list.map(x => x.id);
        const i = ids.indexOf(o.id);
        const j = i + Number(mv.dataset.move);
        if (j < 0 || j >= ids.length) return;
        [ids[i], ids[j]] = [ids[j], ids[i]];
        return saveOrder(ids);
      }
      if (t.closest('[data-toggle]')) {
        await busy(t.closest('[data-toggle]'), () => db.updateOrg(o.id, o.version, { is_published: !o.is_published }));
        toast(o.is_published ? '비공개로 바꿨습니다. 홈페이지에서 보이지 않습니다.' : '공개했습니다. 1분 안에 홈페이지에 보입니다.');
        return reload();
      }
      if (t.closest('[data-del]')) {
        if (!(await confirmBox('기관 삭제', `"${o.name}" 배너를 삭제할까요?\n홈페이지에서 바로 사라집니다. 실수로 지웠다면 [변경 기록]에서 되돌릴 수 있습니다.`, '삭제', true))) return;
        await db.deleteOrg(o.id);
        toast('삭제했습니다.');
        return reload();
      }
    } catch (err) {
      toast(isConflict(err) ? '다른 곳에서 먼저 수정되었습니다. 화면을 새로 불러옵니다.' : friendlyError(err), 'error', 6000);
      if (isConflict(err)) reload();
    }
  });
}

function rowHtml(o, i, n) {
  return `<div class="card staff-row org-row" data-id="${esc(o.id)}">
    <button type="button" class="sec-handle" data-handle aria-label="끌어서 순서 바꾸기">⠿</button>
    <div class="org-thumb">${o.image_url ? `<img src="${esc(o.image_url)}" alt="" loading="lazy">` : '<span>🔗</span>'}</div>
    <div class="staff-info">
      <b>${esc(o.name)}</b> <span class="badge ${o.is_published ? '' : 'badge-gray'}">${o.is_published ? '공개' : '비공개'}</span>
      <small class="muted"><a href="${esc(o.link_url)}" target="_blank" rel="noopener noreferrer">${esc(hostOf(o.link_url))} ↗</a> · 배너 사진 ${o.image_url ? '있음' : '없음(이름으로 표시)'}</small>
    </div>
    <div class="row-actions">
      <button class="btn btn-sm btn-icon" data-move="-1" ${i === 0 ? 'disabled' : ''} aria-label="위로">▲</button>
      <button class="btn btn-sm btn-icon" data-move="1" ${i === n - 1 ? 'disabled' : ''} aria-label="아래로">▼</button>
      <button class="btn btn-sm" data-toggle>${o.is_published ? '비공개로' : '공개하기'}</button>
      <button class="btn btn-sm" data-edit>수정</button>
      <button class="btn btn-sm btn-danger-ghost" data-del>삭제</button>
    </div>
  </div>`;
}

async function editFlow(o, reload) {
  const isNew = !o;
  const cur = o || { name: '', link_url: '', image_url: null, image_alt: '', is_published: true };
  let image = cur.image_url || null;

  const result = await modal({
    title: isNew ? '기관 추가' : `기관 수정 — ${cur.name}`,
    wide: true,
    body: `
      <div class="grid-2">
        <label class="field"><span>기관 이름 <small>(필수)</small></span><input name="name" maxlength="60" value="${esc(cur.name)}" placeholder="예: 국기원"></label>
        <label class="field"><span>홈페이지 주소 <small>(필수)</small></span><input name="link_url" maxlength="1000" value="${esc(cur.link_url)}" placeholder="예: https://www.kukkiwon.or.kr" inputmode="url"></label>
      </div>
      <div class="image-field staff-photo-field">
        <div class="org-thumb big" data-photo>${image ? `<img src="${esc(image)}" alt="">` : '<span>🔗</span>'}</div>
        <div class="stack">
          <button type="button" class="btn" data-pick>🖼 배너 사진 ${image ? '바꾸기' : '올리기'}</button>
          <button type="button" class="btn btn-sm btn-danger-ghost" data-noimage ${image ? '' : 'hidden'}>사진 빼기</button>
          <p class="hint">기관 로고처럼 가로로 긴 사진이 잘 어울립니다. 사진이 없으면 기관 이름과 주소가 글자로 표시됩니다.
            (투명 배경 로고는 흰 배경으로 바뀝니다)</p>
        </div>
      </div>
      <label class="field"><span>사진 설명 <small>(시각장애인용, 비우면 기관 이름)</small></span><input name="image_alt" maxlength="300" value="${esc(cur.image_alt)}"></label>
      <label class="check"><input type="checkbox" name="is_published" ${cur.is_published ? 'checked' : ''}> 홈페이지에 공개</label>
      <p class="form-error" data-err hidden></p>`,
    onOpen: root => {
      const box = $('[data-photo]', root);
      const pick = $('[data-pick]', root);
      const none = $('[data-noimage]', root);
      pick.addEventListener('click', async () => {
        const [file] = await pickFiles();
        if (!file) return;
        const problem = checkFile(file);
        if (problem) return toast(problem, 'error', 6000);
        try {
          const { url } = await busy(pick, () => uploadImage(file, 'pages'), '올리는 중…');
          image = url;
          box.innerHTML = `<img src="${esc(url)}" alt="">`;
          pick.textContent = '🖼 배너 사진 바꾸기';
          none.hidden = false;
        } catch (err) { toast(friendlyError(err), 'error', 6000); }
      });
      none.addEventListener('click', () => {
        image = null;
        box.innerHTML = '<span>🔗</span>';
        pick.textContent = '🖼 배너 사진 올리기';
        none.hidden = true;
      });
      // 이름·주소를 확인한 뒤에만 닫히도록
      const save = root.querySelector('.modal-actions .btn-primary');
      save.addEventListener('click', e => {
        const err = $('[data-err]', root);
        const name = root.querySelector('[name=name]');
        const link = root.querySelector('[name=link_url]');
        const problem = !name.value.trim() ? ['기관 이름을 입력해 주세요.', name] : normalizeLink(link.value).error ? [normalizeLink(link.value).error, link] : null;
        if (!problem) return;
        e.stopPropagation();
        err.textContent = problem[0];
        err.hidden = false;
        problem[1].focus();
      }, true);
    },
    buttons: [
      { label: '취소', value: null },
      {
        label: isNew ? '추가' : '저장', kind: 'primary', value: root => {
          const v = n => root.querySelector(`[name=${n}]`).value.trim();
          return {
            name: v('name'), link_url: normalizeLink(v('link_url')).url, image_url: image, image_alt: v('image_alt'),
            is_published: root.querySelector('[name=is_published]').checked,
          };
        },
      },
    ],
  });
  if (!result) return;
  try {
    if (isNew) await db.insertOrg(result);
    else await db.updateOrg(o.id, o.version, result);
    toast(result.is_published ? '저장했습니다. 1분 안에 홈페이지에 반영됩니다.' : '저장했습니다. (비공개라 홈페이지에는 보이지 않습니다)');
  } catch (err) {
    toast(isConflict(err) ? '다른 곳에서 먼저 수정되었습니다. 다시 시도해 주세요.' : friendlyError(err), 'error', 7000);
  }
  reload();
}
