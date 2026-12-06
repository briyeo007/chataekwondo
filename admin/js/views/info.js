// 태권도 정보: 목록 · 작성 · 수정 · 삭제 · 공개 여부 (도장 소식과 따로 관리)
// 홈페이지 주소: 목록 /info.html, 글 /info-<주소>.html
import { db } from '../api.js';
import { $, $$, esc, toast, confirmBox, busy, fmtDate, fmtDateTime, todayKST, friendlyError, isConflict } from '../ui.js';
import { createEditor } from '../editor.js';
import { uploadImage, pickFiles, checkFile } from '../upload.js';
import { go, setDirty } from '../app.js';

const DEFAULT_CATEGORY = '태권도 정보';

/* ── 목록 ─────────────────────────────────────────────── */
export async function renderInfoList(main) {
  const rows = await db.listInfo();
  const shown = rows.filter(p => p.is_published).length;

  main.innerHTML = `
    <div class="page-head">
      <h1 class="page-title">태권도 정보</h1>
      <div class="btn-row">
        <a class="btn btn-ghost" href="/info.html" target="_blank" rel="noopener">홈페이지에서 보기 ↗</a>
        <button class="btn btn-primary" data-new>✍️ 새 글 쓰기</button>
      </div>
    </div>
    <p class="muted small">상단 메뉴 <b>태권도 정보</b>에 보이는 글입니다. 도장 소식과는 따로 관리됩니다.
      <b>공개</b>로 둔 글만 홈페이지에 보입니다. (전체 ${rows.length}개 · 공개 ${shown}개)<br>
      목록 위 소개 문구는 <a href="#" data-goto-page>페이지 문구·사진 › 태권도 정보 페이지</a>에서 바꿀 수 있습니다.</p>
    <input type="search" class="search" placeholder="제목으로 찾기">
    <div class="post-list">
      ${rows.map(p => `
        <div class="card post-row info-row" data-id="${esc(p.id)}" data-title="${esc(p.title.toLowerCase())}">
          ${p.cover_url ? `<img src="${esc(p.cover_url)}" alt="" loading="lazy">` : '<span class="info-noimg" aria-hidden="true">🥋</span>'}
          <div class="post-info">
            <b>${esc(p.title)}</b> <span class="badge ${p.is_published ? '' : 'badge-gray'}">${p.is_published ? '공개' : '비공개'}</span>
            <small>${fmtDate(p.published_on)}${p.category ? ` · ${esc(p.category)}` : ''}</small>
            <small class="muted">작성 ${fmtDateTime(p.created_at)} · 수정 ${fmtDateTime(p.updated_at)}</small>
          </div>
          <div class="row-actions">
            ${p.is_published ? `<a class="btn btn-sm btn-ghost" href="/info-${esc(p.slug)}.html" target="_blank" rel="noopener">보기</a>` : ''}
            <button class="btn btn-sm" data-toggle>${p.is_published ? '비공개로' : '공개하기'}</button>
            <button class="btn btn-sm" data-edit>수정</button>
            <button class="btn btn-sm btn-danger-ghost" data-del>삭제</button>
          </div>
        </div>`).join('') || '<div class="card empty">아직 등록된 글이 없습니다. [✍️ 새 글 쓰기]를 눌러 첫 글을 올려 보세요.</div>'}
    </div>`;

  $('.search', main).addEventListener('input', e => {
    const q = e.target.value.trim().toLowerCase();
    $$('.info-row', main).forEach(r => { r.hidden = q && !r.dataset.title.includes(q); });
  });

  main.addEventListener('click', async e => {
    const t = e.target;
    if (t.closest('[data-new]')) return go('info', { id: 'new' });
    if (t.closest('[data-goto-page]')) { e.preventDefault(); return go('page', { p: 'info' }); }
    const row = t.closest('.info-row');
    if (!row) return;
    const p = rows.find(x => x.id === row.dataset.id);
    if (t.closest('[data-edit]')) return go('info', { id: p.id });
    try {
      if (t.closest('[data-toggle]')) {
        await busy(t.closest('[data-toggle]'), () => db.updateInfo(p.id, p.version, { is_published: !p.is_published }));
        toast(p.is_published ? '비공개로 바꿨습니다. 홈페이지에서 보이지 않습니다.' : '공개했습니다. 1분 안에 홈페이지에 보입니다.');
        return go('infos', {}, { replace: true });
      }
      if (t.closest('[data-del]')) {
        if (!(await confirmBox('글 삭제', `"${p.title}"\n\n이 글을 삭제할까요? 홈페이지에서 바로 사라집니다.\n실수로 지웠다면 [변경 기록]에서 되돌릴 수 있습니다.`, '삭제', true))) return;
        await db.deleteInfo(p.id);
        toast('삭제했습니다.');
        return go('infos', {}, { replace: true });
      }
    } catch (err) {
      toast(isConflict(err) ? '다른 곳에서 먼저 수정되었습니다. 화면을 새로 불러옵니다.' : friendlyError(err), 'error', 6000);
      if (isConflict(err)) go('infos', {}, { replace: true });
    }
  });
}

/* ── 작성 / 수정 ────────────────────────────────────────── */
export async function renderInfoEdit(main, params) {
  const isNew = params.id === 'new';
  let post = isNew
    ? { title: '', category: DEFAULT_CATEGORY, published_on: todayKST(), excerpt: '', cover_url: '', cover_alt: '', body_html: '', is_published: true }
    : await db.getInfo(params.id);

  main.innerHTML = `
    <div class="page-head">
      <div><a href="#" class="back" data-back>← 태권도 정보 목록</a><h1 class="page-title">${isNew ? '태권도 정보 새 글' : '태권도 정보 수정'}</h1></div>
      ${!isNew && post.is_published ? `<a class="btn btn-ghost" href="/info-${esc(post.slug)}.html" target="_blank" rel="noopener">홈페이지에서 보기 ↗</a>` : ''}
    </div>
    ${isNew ? '' : `<p class="muted small">작성 ${fmtDateTime(post.created_at)} · 마지막 수정 ${fmtDateTime(post.updated_at)}</p>`}
    <form class="post-form stack" novalidate>
      <section class="card stack">
        <label class="field"><span>제목 <em>*</em></span><input name="title" required maxlength="300" value="${esc(post.title)}"></label>
        <div class="grid-2">
          <label class="field"><span>분류 <small>(예: 태권도 정보, 대회 안내, 심사 안내)</small></span><input name="category" maxlength="60" value="${esc(post.category)}"></label>
          <label class="field"><span>날짜</span><input type="date" name="published_on" value="${esc(post.published_on)}"></label>
        </div>
        <label class="field"><span>요약 <small>(목록에 보이는 2~3줄 설명, 비워도 됩니다)</small></span><textarea name="excerpt" rows="3" maxlength="1000">${esc(post.excerpt)}</textarea></label>
      </section>

      <section class="card stack">
        <h2>대표 사진 <small class="muted">(선택)</small></h2>
        <div class="image-field">
          <img class="cover-preview" src="${esc(post.cover_url)}" alt="" ${post.cover_url ? '' : 'hidden'}>
          <div class="stack">
            <div class="btn-row">
              <button type="button" class="btn" data-cover>${post.cover_url ? '사진 바꾸기' : '사진 올리기'}</button>
              <button type="button" class="btn btn-ghost" data-cover-remove ${post.cover_url ? '' : 'hidden'}>사진 빼기</button>
            </div>
            <p class="hint">사진이 없으면 목록에 🥋 그림이 표시됩니다. 본문 안에도 사진을 넣을 수 있습니다.</p>
            <label class="field"><span>사진 설명 <small>(시각장애인용 설명·검색에 사용)</small></span><input name="cover_alt" maxlength="300" value="${esc(post.cover_alt)}"></label>
          </div>
        </div>
      </section>

      <section class="card stack">
        <h2>본문</h2>
        <div class="body-editor"></div>
      </section>

      <section class="card">
        <label class="check"><input type="checkbox" name="is_published" ${post.is_published ? 'checked' : ''}> 홈페이지에 공개 <small class="muted">(체크를 풀면 저장해도 홈페이지에 보이지 않습니다)</small></label>
      </section>

      <div class="save-bar">
        <button type="button" class="btn" data-cancel>취소</button>
        <button type="submit" class="btn btn-primary">${isNew ? '글 올리기' : '저장'}</button>
      </div>
    </form>`;

  const form = $('form', main);
  const markDirty = () => setDirty(true);
  form.addEventListener('input', markDirty);
  const editor = createEditor($('.body-editor', main), post.body_html, { folder: 'posts', onChange: markDirty });
  let coverUrl = post.cover_url || '';

  main.addEventListener('click', async e => {
    const t = e.target;
    try {
      if (t.closest('[data-back]')) { e.preventDefault(); return go('infos'); }
      if (t.closest('[data-cancel]')) return go('infos'); // go()가 저장 안 한 내용 확인 창을 띄움
      if (t.closest('[data-cover]')) {
        const [file] = await pickFiles();
        if (!file) return;
        const problem = checkFile(file);
        if (problem) return toast(problem, 'error', 6000);
        const { url } = await busy(t.closest('button'), () => uploadImage(file, 'posts'), '올리는 중…');
        coverUrl = url;
        Object.assign($('.cover-preview', main), { src: url, hidden: false });
        $('[data-cover-remove]', main).hidden = false;
        markDirty();
      }
      if (t.closest('[data-cover-remove]')) {
        coverUrl = '';
        $('.cover-preview', main).hidden = true;
        t.closest('button').hidden = true;
        markDirty();
      }
    } catch (err) { toast(friendlyError(err), 'error', 6000); }
  });

  const collect = () => {
    const f = form.elements;
    return {
      title: f.title.value.trim(),
      category: f.category.value.trim() || DEFAULT_CATEGORY,
      published_on: f.published_on.value || todayKST(),
      excerpt: f.excerpt.value.trim(),
      cover_url: coverUrl,
      cover_alt: f.cover_alt.value.trim(),
      body_html: editor.getHtml(),
      is_published: f.is_published.checked,
    };
  };

  form.addEventListener('submit', async e => {
    e.preventDefault();
    const data = collect();
    if (!data.title) { toast('제목을 입력해 주세요.', 'error'); form.title.focus(); return; }
    await busy($('button[type=submit]', form), async () => {
      try {
        if (isNew) {
          const saved = await db.insertInfo(data);
          setDirty(false);
          toast(data.is_published ? '글을 올렸습니다. 1분 안에 홈페이지에 표시됩니다.' : '저장했습니다. (비공개라 홈페이지에는 보이지 않습니다)');
          go('info', { id: saved.id }, { replace: true });
        } else {
          post = await db.updateInfo(post.id, post.version, data);
          setDirty(false);
          toast(data.is_published ? '저장했습니다. 1분 안에 홈페이지에 반영됩니다.' : '저장했습니다. (비공개라 홈페이지에는 보이지 않습니다)');
          go('info', { id: post.id }, { replace: true });
        }
      } catch (err) {
        if (isConflict(err)) {
          const reload = await confirmBox('다른 곳에서 먼저 수정됨', '이 글을 연 뒤에 다른 곳(다른 기기)에서 먼저 수정했습니다.\n최신 내용을 불러오면 지금 입력한 내용은 사라집니다.\n\n지금 입력한 글은 복사해 두신 뒤 불러오기를 눌러 주세요.', '최신 내용 불러오기');
          if (reload) { setDirty(false); go('info', { id: post.id }, { replace: true }); }
        } else toast(friendlyError(err), 'error', 7000);
      }
    }, '저장 중…');
  });
}
