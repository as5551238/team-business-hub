/**
 * 模版库 · 分析记录（不依赖界面）
 *
 * 每条分析记录就是一条「笔记」，不新建数据表：
 *   - 文件夹固定为「分析记录」，tags 里带 tpl-record 标记
 *   - 填写的内容以 JSON 存放在 content 字段（见 TemplateRecordData，带版本号 v）
 *   - 关联了目标时，linkedItemId 和 linkedItemType 记下这个目标
 *   - createdBy 是记录的归属人
 * 可见范围沿用笔记的规则：「分析记录」不是「工作」文件夹，所以只有本人可见。
 */
import type { Note } from '@/types';
import { htmlToText } from '@/lib/noteSearch';
import { isNoteDeleted } from '@/store/noteMeta';
import { isNoteVisibleTo } from '@/lib/assistant/scope';
import { getModel, type AnalysisModel } from './templateLibrary';
import { readWorkspace, workspaceSummary, type Workspace } from './templateOps';

export const TEMPLATE_RECORD_FOLDER = '分析记录';
export const TEMPLATE_RECORD_TAG = 'tpl-record';
export const TEMPLATE_RECORD_VERSION = 1;

/** content 字段里存放的结构。summary 放在最前面，在笔记列表里一眼能看到内容 */
export interface TemplateRecordData {
  /** 一段文字摘要 */
  summary: string;
  /** 格式版本号 */
  v: number;
  /** 类型标记，固定为 tpl-record */
  kind: typeof TEMPLATE_RECORD_TAG;
  modelId: string;
  modelName: string;
  /** 填写的内容 */
  workspace: Workspace;
  goalId: string | null;
  /** 保存时的目标名称（目标之后改名或删除时，仍能看出当时关联的是什么） */
  goalTitle: string;
  /** 保存时是否还是未经修改的草稿 */
  isDraft: boolean;
  savedAt: string;
}

/** 解析后的一条记录（id 即对应笔记的 id） */
export interface TemplateRecord {
  id: string;
  ownerId: string;
  title: string;
  data: TemplateRecordData;
  createdAt: string;
  updatedAt: string;
}

/** 属于分析记录、但内容读不出来的笔记 */
export interface UnreadableTemplateRecord {
  id: string;
  ownerId: string;
  title: string;
  reason: string;
  updatedAt: string;
}

export type TemplateRecordParseResult = { ok: true; record: TemplateRecord } | { ok: false; reason: string };

/** 是否是分析记录（文件夹和标记同时满足） */
export function isTemplateRecordNote(note: Pick<Note, 'folder' | 'tags'>): boolean {
  return note.folder === TEMPLATE_RECORD_FOLDER && Array.isArray(note.tags) && note.tags.includes(TEMPLATE_RECORD_TAG);
}

/** 笔记标题：在其他地方看到时能认出这是哪个模型的分析记录 */
export function templateRecordTitle(modelName: string, number: number): string {
  return `${modelName} · 分析记录 ${number}`;
}

/* ==================== 读写 content ==================== */

/**
 * 读出 content 里的 JSON。
 * 在笔记里打开并改动过正文后，内容可能被编辑器包进了段落标签，所以取出文字后再试一次。
 */
function contentToJson(content: string): unknown {
  if (typeof content !== 'string' || !content.trim()) return undefined;
  try {
    return JSON.parse(content) as unknown;
  } catch {
    if (!content.includes('<')) return undefined;
  }
  try {
    return JSON.parse(htmlToText(content)) as unknown;
  } catch {
    return undefined;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

function text(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

/** 保存成分析记录时写入 content 的内容 */
export function buildTemplateRecordData(
  model: Pick<AnalysisModel, 'id' | 'name' | 'spec'>,
  workspace: Workspace,
  goal: { id: string; title: string } | null,
  options: { isDraft: boolean; now?: Date },
): TemplateRecordData {
  const now = options.now ?? new Date();
  return {
    summary: workspaceSummary(workspace, model.spec),
    v: TEMPLATE_RECORD_VERSION,
    kind: TEMPLATE_RECORD_TAG,
    modelId: model.id,
    modelName: model.name,
    workspace,
    goalId: goal?.id ?? null,
    goalTitle: goal?.title ?? '',
    isDraft: options.isDraft,
    savedAt: now.toISOString(),
  };
}

/** 新建记录时写入笔记的字段 */
export function buildTemplateRecordNote(data: TemplateRecordData, number: number, ownerId: string): Omit<Note, 'id' | 'teamId' | 'createdAt' | 'updatedAt'> {
  return {
    title: templateRecordTitle(data.modelName, number),
    content: JSON.stringify(data),
    folder: TEMPLATE_RECORD_FOLDER,
    color: '#ffffff',
    isPinned: false,
    category: '',
    tags: [TEMPLATE_RECORD_TAG],
    linkedItemId: data.goalId,
    linkedItemType: data.goalId ? 'goal' : null,
    createdBy: ownerId,
    updatedBy: ownerId,
  };
}

/** 更新已有的记录时写入笔记的字段（标题和原有的其他标记保持不变） */
export function buildTemplateRecordNoteUpdates(data: TemplateRecordData, currentTags: readonly string[] | null | undefined, editorId: string): Partial<Note> {
  return {
    content: JSON.stringify(data),
    tags: [...new Set([...(currentTags ?? []), TEMPLATE_RECORD_TAG])],
    folder: TEMPLATE_RECORD_FOLDER,
    linkedItemId: data.goalId,
    linkedItemType: data.goalId ? 'goal' : null,
    updatedBy: editorId,
  };
}

/**
 * 这个人用同一个模型已经保存过几条记录（含已删除的），新记录的序号接着往下排。
 * 读不出内容的笔记不计入。
 */
export function templateRecordCount(notes: ReadonlyArray<Note> | null | undefined, ownerId: string, modelId: string): number {
  let count = 0;
  for (const note of notes ?? []) {
    if (!note || !isTemplateRecordNote(note) || note.createdBy !== ownerId) continue;
    const raw = contentToJson(note.content);
    if (isRecord(raw) && text(raw.modelId) === modelId) count += 1;
  }
  return count;
}

/** 把一条笔记解析成分析记录。读不出来时返回原因，不抛错 */
export function parseTemplateRecord(note: Pick<Note, 'id' | 'title' | 'content' | 'createdBy' | 'createdAt' | 'updatedAt'>): TemplateRecordParseResult {
  const raw = contentToJson(note.content);
  if (!isRecord(raw)) return { ok: false, reason: '内容不是有效的数据格式' };
  if (raw.kind !== TEMPLATE_RECORD_TAG) return { ok: false, reason: '不是分析记录的内容' };
  if (typeof raw.v === 'number' && raw.v > TEMPLATE_RECORD_VERSION) return { ok: false, reason: '这条记录由更新的版本保存，请更新应用后再打开' };
  const model = getModel(text(raw.modelId));
  if (!model) return { ok: false, reason: '保存这条记录的模型已不存在' };
  const workspace = readWorkspace(raw.workspace, model.spec);
  if (!workspace) return { ok: false, reason: '填写的内容无法读取' };
  const data: TemplateRecordData = {
    summary: text(raw.summary) || workspaceSummary(workspace, model.spec),
    v: TEMPLATE_RECORD_VERSION,
    kind: TEMPLATE_RECORD_TAG,
    modelId: model.id,
    modelName: model.name,
    workspace,
    goalId: text(raw.goalId) || null,
    goalTitle: text(raw.goalTitle),
    isDraft: raw.isDraft === true,
    savedAt: text(raw.savedAt),
  };
  return {
    ok: true,
    record: {
      id: note.id,
      ownerId: note.createdBy || '',
      title: note.title || templateRecordTitle(model.name, 1),
      data,
      createdAt: note.createdAt || '',
      updatedAt: note.updatedAt || '',
    },
  };
}

/**
 * 某个人能看到的分析记录（可见范围沿用笔记的规则），读不出来的单独返回。
 * 已经移入回收站的记录不在其中。
 */
export function listTemplateRecords(
  notes: ReadonlyArray<Note> | null | undefined,
  viewerId: string | null | undefined,
): { records: TemplateRecord[]; unreadable: UnreadableTemplateRecord[] } {
  const records: TemplateRecord[] = [];
  const unreadable: UnreadableTemplateRecord[] = [];
  for (const note of notes ?? []) {
    if (!note || !isTemplateRecordNote(note) || isNoteDeleted(note.tags)) continue;
    if (!isNoteVisibleTo(note, viewerId)) continue;
    const parsed = parseTemplateRecord(note);
    if (parsed.ok) records.push(parsed.record);
    else unreadable.push({ id: note.id, ownerId: note.createdBy || '', title: note.title || '', reason: parsed.reason, updatedAt: note.updatedAt || '' });
  }
  // 最近保存的排在前面
  records.sort((a, b) => (a.updatedAt === b.updatedAt ? 0 : a.updatedAt < b.updatedAt ? 1 : -1));
  return { records, unreadable };
}

/** 记录列表里显示的一行说明：模型 · 关联的目标 · 保存时间 */
export function templateRecordMeta(record: Pick<TemplateRecord, 'data'>): string {
  const parts = [record.data.modelName];
  if (record.data.goalTitle || record.data.goalId) parts.push(`关联：${record.data.goalTitle || '目标已删除'}`);
  return parts.join(' · ');
}
