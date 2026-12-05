// 지도자 소개 › 사범 프로필: 추가 · 수정 · 삭제 · 순서 변경 · 공개 여부
// 대표사범 프로필은 "페이지 문구·사진 › 지도자 소개"에서 따로 수정한다.
import { db } from '../api.js';
import { $, esc, toast, confirmBox, modal, busy, friendlyError, isConflict } from '../ui.js';
import { uploadImage, pickFiles, checkFile } from '../upload.js';
import { attachSort } from './sortable.js';
import { go } from '../app.js';

const MAX = 20;
const lines = s => String(s || '').split('\n').map(l => l.trim()).filter(Boolean);

export async function renderInstructors(main) {
  let list = await db.listInstructors();
  const reload = () => go('instructors', {}, { replace: true });

  main.innerHTML = `
    <div class="page-head">
      <div><h1 class="page-title">사범 프로필</h1></div>
      <div class="btn-row">
        <a class="btn btn-ghost" href="/instructor.html" target="_blank" rel="noopener">홈페이지에서 보기 ↗</a>
        <button class="btn btn-primary" data-add ${list.length >= MAX ? 'disabled' : ''}>＋ 사범 프로필 추가</button>
      </div>
    </div>
    <p class="muted small">지도자 소개 페이지의 대표사범 프로필 아래 "사범진 소개"에 보이는 사범님들입니다.
      <b>공개</b>로 둔 프로필만 홈페이지에 보이며, 공개된 프로필이 하나도 없으면 사범진 소개 칸은 보이지 않습니다.<br>
      ⠿ 손잡이를 끌거나 ▲▼ 버튼으로 순서를 바꿀 수 있습니다. 대표사범님 프로필은
      <a href="#" data-goto-page>페이지 문구·사진 › 지도자 소개</a>에서 수정합니다. (최대 ${MAX}명)</p>
    <div class="staff-admin-list">
      ${list.map((p, i) => rowHtml(p, i, list.length)).join('') || '<div class="card empty">아직 등록된 사범 프로필이 없습니다. [＋ 사범 프로필 추가]를 눌러 주세요.</div>'}
    </div>`;

  const saveOrder = async ids => {
    try {
      list = await db.reorderInstructors(ids);
      toast('순서를 저장했습니다. 1분 안에 홈페이지에 반영됩니다.');
    } catch (err) {
      toast(isConflict(err) ? '다른 곳에서 먼저 수정되었습니다. 화면을 새로 불러옵니다.' : friendlyError(err), 'error', 6000);
    }
    reload();
  };
  attachSort(main, { row: '.staff-row', onEnd: ids => saveOrder(ids) });

  main.addEventListener('click', async e => {
    const t = e.target;
    if (t.closest('[data-goto-page]')) { e.preventDefault(); return go('page', { p: 'instructor' }); }
    if (t.closest('[data-add]')) return editFlow(null, reload);
    const row = t.closest('.staff-row');
    if (!row) return;
    const p = list.find(x => x.id === row.dataset.id);
    try {
      if (t.closest('[data-edit]')) return editFlow(p, reload);
      const mv = t.closest('[data-move]');
      if (mv) {
        const ids = list.map(x => x.id);
        const i = ids.indexOf(p.id);
        const j = i + Number(mv.dataset.move);
        if (j < 0 || j >= ids.length) return;
        [ids[i], ids[j]] = [ids[j], ids[i]];
        return saveOrder(ids);
      }
      if (t.closest('[data-toggle]')) {
        await busy(t.closest('[data-toggle]'), () => db.updateInstructor(p.id, p.version, { is_published: !p.is_published }));
        toast(p.is_published ? '비공개로 바꿨습니다. 홈페이지에서 보이지 않습니다.' : '공개했습니다. 1분 안에 홈페이지에 보입니다.');
        return reload();
      }
      if (t.closest('[data-del]')) {
        if (!(await confirmBox('프로필 삭제', `"${p.name}" 사범님 프로필을 삭제할까요?\n홈페이지에서 바로 사라집니다. 실수로 지웠다면 [변경 기록]에서 되돌릴 수 있습니다.`, '삭제', true))) return;
        await db.deleteInstructor(p.id);
        toast('삭제했습니다.');
        return reload();
      }
    } catch (err) {
      toast(isConflict(err) ? '다른 곳에서 먼저 수정되었습니다. 화면을 새로 불러옵니다.' : friendlyError(err), 'error', 6000);
      if (isConflict(err)) reload();
    }
  });
}

function rowHtml(p, i, n) {
  return `<div class="card staff-row" data-id="${esc(p.id)}">
    <button type="button" class="sec-handle" data-handle aria-label="끌어서 순서 바꾸기">⠿</button>
    <div class="staff-thumb">${p.photo_url ? `<img src="${esc(p.photo_url)}" alt="" loading="lazy">` : '<span>🥋</span>'}</div>
    <div class="staff-info">
      <b>${esc(p.name)}</b> <span class="badge ${p.is_published ? '' : 'badge-gray'}">${p.is_published ? '공개' : '비공개'}</span>
      <small class="muted">${esc(p.role || '직책 없음')} · 경력 ${lines(p.career).length}줄 · 자격증 ${lines(p.licenses).length}개</small>
    </div>
    <div class="row-actions">
      <button class="btn btn-sm btn-icon" data-move="-1" ${i === 0 ? 'disabled' : ''} aria-label="위로">▲</button>
      <button class="btn btn-sm btn-icon" data-move="1" ${i === n - 1 ? 'disabled' : ''} aria-label="아래로">▼</button>
      <button class="btn btn-sm" data-toggle>${p.is_published ? '비공개로' : '공개하기'}</button>
      <button class="btn btn-sm" data-edit>수정</button>
      <button class="btn btn-sm btn-danger-ghost" data-del>삭제</button>
    </div>
  </div>`;
}

async function editFlow(p, reload) {
  const isNew = !p;
  const cur = p || { name: '', role: '', photo_url: null, photo_alt: '', career: '', licenses: '', intro: '', is_published: true };
  let photo = cur.photo_url || null;

  const result = await modal({
    title: isNew ? '사범 프로필 추가' : `사범 프로필 수정 — ${cur.name}`,
    wide: true,
    body: `
      <div class="image-field staff-photo-field">
        <div class="staff-thumb big" data-photo>${photo ? `<img src="${esc(photo)}" alt="">` : '<span>🥋</span>'}</div>
        <div class="stack">
          <button type="button" class="btn" data-pick>📷 사진 ${photo ? '바꾸기' : '올리기'}</button>
          <button type="button" class="btn btn-sm btn-danger-ghost" data-nophoto ${photo ? '' : 'hidden'}>사진 빼기</button>
          <p class="hint">세로 사진(4:5)이 가장 보기 좋습니다. 사진이 없으면 🥋 그림이 표시됩니다.</p>
        </div>
      </div>
      <div class="grid-2">
        <label class="field"><span>이름 <small>(필수)</small></span><input name="name" maxlength="60" value="${esc(cur.name)}" placeholder="예: 홍길동"></label>
        <label class="field"><span>직책</span><input name="role" maxlength="100" value="${esc(cur.role)}" placeholder="예: 블루관 사범 / 태권도 4단"></label>
      </div>
      <label class="field"><span>소개 문구</span><textarea name="intro" rows="3" maxlength="2000" placeholder="사범님을 소개하는 짧은 글">${esc(cur.intro)}</textarea></label>
      <div class="grid-2">
        <label class="field"><span>경력 <small>(한 줄에 하나)</small></span><textarea name="career" rows="5" maxlength="3000">${esc(cur.career)}</textarea></label>
        <label class="field"><span>자격증 <small>(한 줄에 하나)</small></span><textarea name="licenses" rows="5" maxlength="3000">${esc(cur.licenses)}</textarea></label>
      </div>
      <label class="field"><span>사진 설명 <small>(시각장애인용, 비우면 "이름 직책")</small></span><input name="photo_alt" maxlength="300" value="${esc(cur.photo_alt)}"></label>
      <label class="check"><input type="checkbox" name="is_published" ${cur.is_published ? 'checked' : ''}> 홈페이지에 공개</label>
      <p class="form-error" data-err hidden></p>`,
    onOpen: root => {
      const box = $('[data-photo]', root);
      const pick = $('[data-pick]', root);
      const none = $('[data-nophoto]', root);
      pick.addEventListener('click', async () => {
        const [file] = await pickFiles();
        if (!file) return;
        const problem = checkFile(file);
        if (problem) return toast(problem, 'error', 6000);
        try {
          const { url } = await busy(pick, () => uploadImage(file, 'pages'), '올리는 중…');
          photo = url;
          box.innerHTML = `<img src="${esc(url)}" alt="">`;
          pick.textContent = '📷 사진 바꾸기';
          none.hidden = false;
        } catch (err) { toast(friendlyError(err), 'error', 6000); }
      });
      none.addEventListener('click', () => {
        photo = null;
        box.innerHTML = '<span>🥋</span>';
        pick.textContent = '📷 사진 올리기';
        none.hidden = true;
      });
      // 이름 없이 저장하지 않도록 (모달이 닫히기 전에 확인)
      const save = root.querySelector('.modal-actions .btn-primary');
      save.addEventListener('click', e => {
        if (root.querySelector('[name=name]').value.trim()) return;
        e.stopPropagation();
        const err = $('[data-err]', root);
        err.textContent = '이름을 입력해 주세요.';
        err.hidden = false;
        root.querySelector('[name=name]').focus();
      }, true);
    },
    buttons: [
      { label: '취소', value: null },
      {
        label: isNew ? '추가' : '저장', kind: 'primary', value: root => {
          const v = n => root.querySelector(`[name=${n}]`).value.replace(/\r\n/g, '\n').trim();
          return {
            name: v('name'), role: v('role'), intro: v('intro'), career: v('career'), licenses: v('licenses'),
            photo_alt: v('photo_alt'), photo_url: photo, is_published: root.querySelector('[name=is_published]').checked,
          };
        },
      },
    ],
  });
  if (!result) return;
  try {
    if (isNew) await db.insertInstructor(result);
    else await db.updateInstructor(p.id, p.version, result);
    toast(result.is_published ? '저장했습니다. 1분 안에 홈페이지에 반영됩니다.' : '저장했습니다. (비공개라 홈페이지에는 보이지 않습니다)');
  } catch (err) {
    toast(isConflict(err) ? '다른 곳에서 먼저 수정되었습니다. 다시 시도해 주세요.' : friendlyError(err), 'error', 7000);
  }
  reload();
}
