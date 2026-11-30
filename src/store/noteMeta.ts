/**
 * noteMeta — 笔记元数据标记层（无 DDL 架构）
 *
 * 线上 notes 表无 deleted_at/parent_id 列（2026-11-30 探测确认，DDL 不可在线执行），
 * 软删除/父笔记/标记三类元数据全部复用 tags jsonb 列的字符串标记：
 *   - 回收站：`del:<毫秒时间戳>`
 *   - 子笔记：`p:<父笔记id>`
 *   - 标记：`mark:<标记名>`（重要/问题/待办）
 * UI 层永远不应直接展示以这三个前缀开头的 tag。
 */

const DEL_PREFIX = 'del:';
const PARENT_PREFIX = 'p:';
const MARK_PREFIX = 'mark:';

/** 回收站保留 30 天，超期自动彻底删除 */
export const TRASH_RETENTION_MS = 30 * 24 * 60 * 60 * 1000;

function tags(tags?: string[] | null): string[] {
  return Array.isArray(tags) ? tags.filter(t => typeof t === 'string') : [];
}

// ===== 回收站（软删除） =====
export function isNoteDeleted(noteTags?: string[] | null): boolean {
  return tags(noteTags).some(t => t.startsWith(DEL_PREFIX));
}

export function noteDeletedAtMs(noteTags?: string[] | null): number | null {
  const marker = tags(noteTags).find(t => t.startsWith(DEL_PREFIX));
  if (!marker) return null;
  const ts = Number.parseInt(marker.slice(DEL_PREFIX.length), 10);
  return Number.isFinite(ts) ? ts : null;
}

export function isTrashExpired(noteTags?: string[] | null, now = Date.now()): boolean {
  const ts = noteDeletedAtMs(noteTags);
  return ts !== null && (now - ts) > TRASH_RETENTION_MS;
}

export function withDeletedTag(noteTags: string[] | null | undefined, now = Date.now()): string[] {
  const base = tags(noteTags).filter(t => !t.startsWith(DEL_PREFIX));
  return [...base, `${DEL_PREFIX}${now}`];
}

export function withRestoredTags(noteTags?: string[] | null): string[] {
  return tags(noteTags).filter(t => !t.startsWith(DEL_PREFIX));
}

// ===== 子笔记（父关系） =====
export function noteParentId(noteTags?: string[] | null): string | null {
  const marker = tags(noteTags).find(t => t.startsWith(PARENT_PREFIX));
  return marker ? marker.slice(PARENT_PREFIX.length) || null : null;
}

export function withParentTag(noteTags: string[] | null | undefined, parentId: string): string[] {
  const base = tags(noteTags).filter(t => !t.startsWith(PARENT_PREFIX));
  return [...base, `${PARENT_PREFIX}${parentId}`];
}

export function withoutParentTag(noteTags?: string[] | null): string[] {
  return tags(noteTags).filter(t => !t.startsWith(PARENT_PREFIX));
}

/** 判断 candidateId 是否为 noteId 的祖先（防拖拽成环） */
export function isAncestorOf(noteId: string, candidateId: string, tagsByNote: (id: string) => string[] | null): boolean {
  let cur = candidateId;
  for (let i = 0; i < 50; i++) {
    const parent = noteParentId(tagsByNote(cur));
    if (!parent) return false;
    if (parent === noteId) return true;
    cur = parent;
  }
  return false;
}

// ===== 标记（重要/问题/待办） =====
export const NOTE_MARK_NAMES = ['重要', '问题', '待办'] as const;
export type NoteMarkName = typeof NOTE_MARK_NAMES[number];

export function markTagsOf(noteTags?: string[] | null): string[] {
  return tags(noteTags).filter(t => t.startsWith(MARK_PREFIX)).map(t => t.slice(MARK_PREFIX.length));
}

export function withMarkTags(noteTags: string[] | null | undefined, marks: string[]): string[] {
  const base = tags(noteTags).filter(t => !t.startsWith(MARK_PREFIX));
  const uniq = [...new Set(marks.filter(Boolean))];
  return [...base, ...uniq.map(m => `${MARK_PREFIX}${m}`)];
}

/** 是否含任一标记（用于「仅看标记」过滤） */
export function hasAnyMark(noteTags?: string[] | null): boolean {
  return markTagsOf(noteTags).length > 0;
}

/** 元数据前缀集合 — UI 展示 tags 时应过滤掉这些 */
export function isMetaTag(t: string): boolean {
  return t.startsWith(DEL_PREFIX) || t.startsWith(PARENT_PREFIX) || t.startsWith(MARK_PREFIX);
}
