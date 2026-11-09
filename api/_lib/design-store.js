// 디자인 저장: 임시 저장 · 게시 · 복구.
//   cms:doc 안의 design          게시된 디자인 (방문자 페이지가 읽는 값, 콘텐츠와 함께 원자적으로 저장)
//   cms:doc 안의 design_history  게시 기록 목록 (최근 30개)
//   cms:design:draft            임시 저장본 (운영에 영향 없음, 자동 저장이 동기화를 깨우지 않도록 문서 밖에 보관)
//   cms:design:rev:<id>         각 기록의 전체 내용
import { randomUUID } from 'node:crypto';
import { kv } from './kv.js';
import { HttpError, loadDoc, mutate, DESIGN_DRAFT_KEY, designRevKey } from './content.js';
import { validateDesign, emptyDesign, designEquals, mediaUrlsOf, DESIGN_CATALOG } from './design-schema.js';

const PREVIEW_KEY = 'cms:design:preview';
const PREVIEW_TTL = 2 * 3600;
const MAX_HISTORY = 30;
const ID_RE = /^\d{13}-[0-9a-f]{8}$/;
export const ORIGINAL_ID = 'original';

const now = () => new Date().toISOString();
const newId = () => `${Date.now()}-${randomUUID().slice(0, 8)}`;
const mediaSet = doc => new Set(Object.values(doc.media).map(m => m.url));
const publishedData = doc => doc.design?.data ?? emptyDesign();

async function store() {
  const s = await kv();
  if (!s) throw new HttpError(503, 'not_configured', '저장소가 설정되지 않았습니다.');
  return s;
}
async function readDraft(s) {
  const raw = await s.get(DESIGN_DRAFT_KEY);
  return raw ? JSON.parse(raw) : null;
}
const conflict = () => new HttpError(409, 'draft_conflict', '다른 곳에서 먼저 임시 저장되었습니다. 화면을 새로 불러와 주세요.');
const checkRev = (draft, rev) => { if ((draft?.rev ?? 0) !== Number(rev)) throw conflict(); };

const historyMeta = ({ id, kind, at, actor }) => ({ id, kind, at, actor });

/** 기록 추가 + 30개 초과분 삭제 (현재 게시된 기록은 지우지 않음) */
function addHistory(doc, tx, entry, data) {
  doc.design_history = [entry, ...(doc.design_history || [])];
  tx.sets[designRevKey(entry.id)] = JSON.stringify(data);
  pruneHistory(doc, tx);
}
function pruneHistory(doc, tx) {
  const list = doc.design_history || [];
  while (list.length > MAX_HISTORY) {
    let i = list.length - 1;
    while (i >= 0 && list[i].id === doc.design?.id) i--;
    if (i < 0) break;
    const [gone] = list.splice(i, 1);
    delete tx.sets[designRevKey(gone.id)];
    tx.dels.push(designRevKey(gone.id));
  }
}

/** 임시 저장본을 덮어쓰기 전, 게시되지 않은 내용이면 기록에 보관 */
function keepDraft(doc, tx, draft, nextData, actor) {
  if (!draft || designEquals(draft.data, publishedData(doc)) || designEquals(draft.data, nextData)) return;
  addHistory(doc, tx, { id: newId(), kind: 'draft-backup', at: now(), actor, media: mediaUrlsOf(draft.data) }, draft.data);
}

export async function getDesignState() {
  const s = await store();
  const [{ doc }, draft] = await Promise.all([loadDoc(), readDraft(s)]);
  return {
    catalog: DESIGN_CATALOG,
    published: doc.design ?? null,
    draft,
    has_unpublished: !!draft && !designEquals(draft.data, publishedData(doc)),
    history: (doc.design_history || []).map(historyMeta),
  };
}

export async function saveDraft(raw, rev) {
  const s = await store();
  const { doc } = await loadDoc();
  const data = validateDesign(raw, { mediaUrls: mediaSet(doc) });
  const cur = await readDraft(s);
  checkRev(cur, rev);
  const next = { rev: (cur?.rev ?? 0) + 1, data, updated_at: now() };
  await s.set(DESIGN_DRAFT_KEY, JSON.stringify(next));
  return next;
}

/** 미리보기용 디자인을 잠시 보관. 임시 저장본·게시본·콘텐츠 버전에는 영향이 없다. */
export async function savePreview(raw) {
  const s = await store();
  const { doc } = await loadDoc();
  const data = validateDesign(raw, { mediaUrls: mediaSet(doc) });
  await s.set(PREVIEW_KEY, JSON.stringify(data), PREVIEW_TTL);
  return { ok: true };
}

/** 미리보기에 표시할 디자인: 편집 중인 내용 → 임시 저장본 → 게시본 → 원본 */
export async function loadPreview() {
  const s = await store();
  const raw = await s.get(PREVIEW_KEY);
  if (raw) return validateDesign(JSON.parse(raw));
  const draft = await readDraft(s);
  if (draft) return validateDesign(draft.data);
  return publishedData((await loadDoc()).doc);
}

export async function discardDraft(rev) {
  const s = await store();
  checkRev(await readDraft(s), rev);
  await s.del(DESIGN_DRAFT_KEY);
  return { ok: true };
}

export async function publishDesign(rev, { actor = 'admin' } = {}) {
  const s = await store();
  const before = await readDraft(s);
  if (!before) throw new HttpError(409, 'no_draft', '게시할 임시 저장본이 없습니다.');
  checkRev(before, rev);
  const { doc: current } = await loadDoc();
  if (designEquals(before.data, publishedData(current))) return { unchanged: true, published: current.design ?? null };

  const { result } = await mutate(async (doc, tx) => {
    const draft = await readDraft(s);
    if (!draft) throw new HttpError(409, 'no_draft', '게시할 임시 저장본이 없습니다.');
    checkRev(draft, rev);
    // 임시 저장 뒤 사진이 지워졌을 수 있으므로 게시 시점에 다시 검증
    const data = validateDesign(draft.data, { mediaUrls: mediaSet(doc) });
    const entry = { id: newId(), kind: 'publish', at: now(), actor, media: mediaUrlsOf(data) };
    doc.design = { id: entry.id, data, published_at: entry.at, published_by: actor };
    addHistory(doc, tx, entry, data);
    return doc.design;
  });
  return { unchanged: false, published: result };
}

/** 이전 디자인(또는 원본)을 임시 저장본으로 불러온다. 게시 버튼을 누르기 전까지 운영에는 영향 없음. */
export async function restoreDesign(id, rev, { actor = 'admin' } = {}) {
  const s = await store();
  let target;
  if (id === ORIGINAL_ID) target = emptyDesign();
  else {
    if (typeof id !== 'string' || !ID_RE.test(id)) throw new HttpError(400, 'invalid', '잘못된 기록입니다.');
    const raw = await s.get(designRevKey(id));
    if (!raw) throw new HttpError(404, 'not_found', '디자인 기록을 찾을 수 없습니다.');
    target = validateDesign(JSON.parse(raw));
  }
  const { result } = await mutate(async (doc, tx) => {
    const cur = await readDraft(s);
    checkRev(cur, rev);
    keepDraft(doc, tx, cur, target, actor);
    const next = { rev: (cur?.rev ?? 0) + 1, data: target, updated_at: now(), restored_from: id };
    tx.sets[DESIGN_DRAFT_KEY] = JSON.stringify(next);
    return next;
  });
  return result;
}

/** 사진 삭제 전 확인용: 게시본·임시 저장본·기록이 사용하는 사진 주소 */
export async function designMediaInUse(doc) {
  const s = await kv();
  const used = new Set(mediaUrlsOf(doc.design?.data));
  for (const h of doc.design_history || []) for (const u of h.media || []) used.add(u);
  if (s) for (const u of mediaUrlsOf((await readDraft(s))?.data)) used.add(u);
  return used;
}

/**
 * 백업에서 디자인 복구 (npm run cms:restore).
 * 복구 직전의 게시본은 기록에 남아 있고, 게시되지 않은 임시 저장본은 기록에 보관한다.
 * @param {{ published:object, history?:object[], store?:{draft?:object, snapshots?:object} }} backup
 * @param {{ dry?: boolean }} [opts] dry: 바뀌는 내용만 계산
 */
export async function importDesignBackup({ published, history = [], store: saved = {} }, { dry = false, actor = 'restore' } = {}) {
  if (!published?.data || !published.id) throw new HttpError(400, 'invalid', '백업에 디자인이 없습니다.');
  const s = await store();
  const data = validateDesign(published.data);
  const snapshots = {};
  for (const [id, snap] of Object.entries(saved.snapshots || {})) {
    if (ID_RE.test(id)) snapshots[id] = validateDesign(snap);
  }
  const draftData = saved.draft?.data ? validateDesign(saved.draft.data) : null;
  const entries = history.filter(h => h && ID_RE.test(h.id) && snapshots[h.id]);

  const summarize = (doc, cur) => {
    const known = new Set((doc.design_history || []).map(h => h.id));
    return {
      published: doc.design?.id !== published.id || !designEquals(publishedData(doc), data),
      draft: !!draftData && !designEquals(cur?.data ?? null, draftData),
      history: entries.filter(h => !known.has(h.id)).length,
    };
  };
  const { doc: current } = await loadDoc();
  const plan = summarize(current, await readDraft(s));
  const changed = plan.published || plan.draft || plan.history > 0;
  if (dry || !changed) return { ...plan, changed, applied: false };

  await mutate(async (doc, tx) => {
    const cur = await readDraft(s);
    if (draftData) {
      keepDraft(doc, tx, cur, draftData, actor);
      tx.sets[DESIGN_DRAFT_KEY] = JSON.stringify({ rev: (cur?.rev ?? 0) + 1, data: draftData, updated_at: now(), restored_from: 'backup' });
    }
    doc.design = { ...published, data };
    const known = new Set((doc.design_history || []).map(h => h.id));
    const added = entries.filter(h => !known.has(h.id));
    for (const h of added) tx.sets[designRevKey(h.id)] = JSON.stringify(snapshots[h.id]);
    doc.design_history = [...(doc.design_history || []), ...added.map(h => ({ id: h.id, kind: h.kind, at: h.at, actor: h.actor, media: mediaUrlsOf(snapshots[h.id]) }))]
      .sort((a, b) => b.id.localeCompare(a.id));
    pruneHistory(doc, tx);
  });
  return { ...plan, changed, applied: true };
}
