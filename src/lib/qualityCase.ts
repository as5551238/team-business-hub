/**
 * 质量问题库 · 数据格式与规则（不依赖界面，可直接测试）
 *
 * 每条质量问题记录就是一条「笔记」：
 *   - folder 固定为「质量问题库」，tags 里带 qcase 标记
 *   - 结构化数据以 JSON 存放在 content 字段（见 QualityCaseData，带版本号 v）
 *   - createdBy 即记录的归属人
 * 这样记录会随现有的笔记数据同步，不需要新建数据表。
 */
import type { Member, Note } from '@/types';
import { isNoteDeleted } from '@/store/noteMeta';

export const QCASE_FOLDER = '质量问题库';
export const QCASE_TAG = 'qcase';
export const QCASE_FORMAT_VERSION = 1;
/** 每条记录最多 4 张照片 */
export const QCASE_MAX_PHOTOS = 4;

/* ==================== 状态 ==================== */

export type QualityCaseStatus = 'processing' | 'tracking' | 'pending' | 'closed';
export const QUALITY_CASE_STATUSES: readonly QualityCaseStatus[] = ['processing', 'tracking', 'pending', 'closed'];
export const QUALITY_CASE_STATUS_LABELS: Record<QualityCaseStatus, string> = {
  processing: '处理中',
  tracking: '跟踪中',
  pending: '待跟进',
  closed: '已关闭',
};

export interface QualityCaseStatusCounts { processing: number; tracking: number; pending: number; closed: number; total: number }

/* ==================== 记录结构 ==================== */

export type QualityCaseCauseKey = 'man' | 'machine' | 'material' | 'method' | 'env';
/** 原因分析的五个方面（人、机、料、法、环），每项都可以不填 */
export const QUALITY_CASE_CAUSES: ReadonlyArray<{ key: QualityCaseCauseKey; label: string; hint: string }> = [
  { key: 'man', label: '人', hint: '操作、培训、意识' },
  { key: 'machine', label: '机', hint: '设备、工装、参数' },
  { key: 'material', label: '料', hint: '来料、批次、材质' },
  { key: 'method', label: '法', hint: '作业方法、标准、检验' },
  { key: 'env', label: '环', hint: '环境、照明、温湿度' },
];
export type QualityCaseCauses = Record<QualityCaseCauseKey, string>;

export interface QualityCaseTrackPoint { date: string; result: string }
export interface QualityCaseCustomField { name: string; value: string }

/** content 字段里存放的结构 */
export interface QualityCaseData {
  /** 格式版本号 */
  v: number;
  /** 类型标记，固定为 qcase */
  kind: typeof QCASE_TAG;
  /** 编号，如 Q-26-001 */
  no: string;
  /* --- 基本情况 --- */
  /** 不良区分（必填） */
  defect: string;
  /** 发生日期（必填） */
  occurredOn: string;
  /** 产线 */
  line: string;
  /** 供应商 */
  supplier: string;
  /** 问题具体描述（必填） */
  description: string;
  /** 照片（压缩后的 base64 图片） */
  photos: string[];
  /* --- 临时措施 --- */
  interimAction: string;
  interimDate: string;
  /* --- 原因分析 --- */
  causes: QualityCaseCauses;
  /** 原因分析的补充说明 */
  causeNote: string;
  /* --- 长期措施 --- */
  permanentAction: string;
  actionOwner: string;
  actionDueDate: string;
  /* --- 水平展开 --- */
  horizontalSpread: string;
  /* --- 有效性跟踪 --- */
  trackPoints: QualityCaseTrackPoint[];
  /* --- 关闭 --- */
  closeDate: string;
  closeConclusion: string;
  /* --- 自定义字段 --- */
  customFields: QualityCaseCustomField[];
}

/** 解析后的一条记录（noteId 即对应笔记的 id） */
export interface QualityCase {
  id: string;
  ownerId: string;
  data: QualityCaseData;
  createdAt: string;
  updatedAt: string;
}

/** 属于质量问题库、但内容读不出来的记录 */
export interface UnreadableQualityCase {
  id: string;
  ownerId: string;
  title: string;
  reason: string;
  updatedAt: string;
}

/* ==================== 日期 ==================== */

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** 是否是真实存在的日期（YYYY-MM-DD） */
export function isValidDate(s: string): boolean {
  const m = DATE_RE.exec(s);
  if (!m) return false;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  const dt = new Date(y, mo - 1, d);
  return dt.getFullYear() === y && dt.getMonth() === mo - 1 && dt.getDate() === d;
}

function pad2(n: number): string { return String(n).padStart(2, '0'); }

/** 本机今天的日期（YYYY-MM-DD） */
export function qualityCaseToday(d: Date = new Date()): string {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

function toDate(iso: string): Date {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, m - 1, d);
}

/** 把日期前后移动若干个月；目标月没有这一天时取该月最后一天（如 3 月 31 日的前一个月是 2 月 28 日） */
export function shiftMonths(iso: string, delta: number): string {
  const base = toDate(iso);
  const first = new Date(base.getFullYear(), base.getMonth() + delta, 1);
  const lastDay = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate();
  first.setDate(Math.min(base.getDate(), lastDay));
  return qualityCaseToday(first);
}

/* ==================== 新建空白记录 ==================== */

export function emptyQualityCase(today: string = qualityCaseToday()): QualityCaseData {
  return {
    v: QCASE_FORMAT_VERSION, kind: QCASE_TAG, no: '',
    defect: '', occurredOn: today, line: '', supplier: '', description: '', photos: [],
    interimAction: '', interimDate: '',
    causes: { man: '', machine: '', material: '', method: '', env: '' }, causeNote: '',
    permanentAction: '', actionOwner: '', actionDueDate: '',
    horizontalSpread: '', trackPoints: [],
    closeDate: '', closeConclusion: '', customFields: [],
  };
}

/** 手机快速录入：只填不良区分、产线、问题描述三项，日期取当天 */
export function quickQualityCase(input: { defect: string; line?: string; description: string }, today: string = qualityCaseToday()): QualityCaseData {
  const d = emptyQualityCase(today);
  d.defect = input.defect.trim();
  d.line = (input.line || '').trim();
  d.description = input.description.trim();
  return d;
}

/* ==================== 读写 content ==================== */

function text(v: unknown): string { return typeof v === 'string' ? v : ''; }

function readCauses(v: unknown): QualityCaseCauses {
  const src = v && typeof v === 'object' ? (v as Record<string, unknown>) : {};
  return { man: text(src.man), machine: text(src.machine), material: text(src.material), method: text(src.method), env: text(src.env) };
}

function readTrackPoints(v: unknown): QualityCaseTrackPoint[] {
  if (!Array.isArray(v)) return [];
  const out: QualityCaseTrackPoint[] = [];
  for (const item of v) {
    if (!item || typeof item !== 'object') continue;
    const date = text((item as Record<string, unknown>).date);
    const result = text((item as Record<string, unknown>).result);
    if (!date.trim() && !result.trim()) continue; // 完全空白的行不保留
    out.push({ date, result });
  }
  return out;
}

function readCustomFields(v: unknown): QualityCaseCustomField[] {
  const out: QualityCaseCustomField[] = [];
  if (Array.isArray(v)) {
    for (const item of v) {
      if (!item || typeof item !== 'object') continue;
      const name = text((item as Record<string, unknown>).name).trim();
      if (!name) continue;
      out.push({ name, value: text((item as Record<string, unknown>).value) });
    }
  } else if (v && typeof v === 'object') {
    // 兼容「字段名: 内容」的写法
    for (const [name, value] of Object.entries(v as Record<string, unknown>)) {
      if (name.trim()) out.push({ name: name.trim(), value: text(value) });
    }
  }
  return out;
}

function readPhotos(v: unknown): string[] {
  if (!Array.isArray(v)) return [];
  return v.filter((p): p is string => typeof p === 'string' && p.startsWith('data:image/')).slice(0, QCASE_MAX_PHOTOS);
}

export type QualityCaseParseResult = { ok: true; case: QualityCase } | { ok: false; reason: string };

/** 是否为质量问题记录（文件夹 + 标记同时满足） */
export function isQualityCaseNote(note: Pick<Note, 'folder' | 'tags'>): boolean {
  return note.folder === QCASE_FOLDER && Array.isArray(note.tags) && note.tags.includes(QCASE_TAG);
}

/**
 * 把一条笔记解析成质量问题记录。
 * 读不出来时返回原因，不抛错：界面可以把它标成「无法读取」，其他记录不受影响。
 */
export function parseQualityCase(
  note: Pick<Note, 'id' | 'content' | 'createdBy' | 'createdAt' | 'updatedAt'>,
): QualityCaseParseResult {
  let raw: unknown;
  try { raw = JSON.parse(note.content); } catch { return { ok: false, reason: '内容不是有效的数据格式' }; }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { ok: false, reason: '内容不是有效的数据格式' };
  const o = raw as Record<string, unknown>;
  if (o.kind !== QCASE_TAG) return { ok: false, reason: '不是质量问题记录的内容' };
  if (typeof o.v === 'number' && o.v > QCASE_FORMAT_VERSION) return { ok: false, reason: '这条记录由更新的版本保存，请更新应用后再打开' };

  const data: QualityCaseData = {
    v: QCASE_FORMAT_VERSION,
    kind: QCASE_TAG,
    no: text(o.no),
    defect: text(o.defect),
    occurredOn: text(o.occurredOn),
    line: text(o.line),
    supplier: text(o.supplier),
    description: text(o.description),
    photos: readPhotos(o.photos),
    interimAction: text(o.interimAction),
    interimDate: text(o.interimDate),
    causes: readCauses(o.causes),
    causeNote: text(o.causeNote),
    permanentAction: text(o.permanentAction),
    actionOwner: text(o.actionOwner),
    actionDueDate: text(o.actionDueDate),
    horizontalSpread: text(o.horizontalSpread),
    trackPoints: readTrackPoints(o.trackPoints),
    closeDate: text(o.closeDate),
    closeConclusion: text(o.closeConclusion),
    customFields: readCustomFields(o.customFields),
  };
  return { ok: true, case: { id: note.id, ownerId: note.createdBy || '', data, createdAt: note.createdAt || '', updatedAt: note.updatedAt || '' } };
}

/** 保存前整理：去掉首尾空格、空白的跟踪点和没有名字的自定义字段 */
export function normalizeQualityCase(d: QualityCaseData): QualityCaseData {
  const t = (s: string) => s.trim();
  return {
    ...d,
    v: QCASE_FORMAT_VERSION, kind: QCASE_TAG,
    no: t(d.no), defect: t(d.defect), occurredOn: t(d.occurredOn), line: t(d.line), supplier: t(d.supplier),
    description: d.description.trim(), photos: d.photos.slice(0, QCASE_MAX_PHOTOS),
    interimAction: d.interimAction.trim(), interimDate: t(d.interimDate),
    causes: { man: t(d.causes.man), machine: t(d.causes.machine), material: t(d.causes.material), method: t(d.causes.method), env: t(d.causes.env) },
    causeNote: d.causeNote.trim(),
    permanentAction: d.permanentAction.trim(), actionOwner: t(d.actionOwner), actionDueDate: t(d.actionDueDate),
    horizontalSpread: d.horizontalSpread.trim(),
    trackPoints: d.trackPoints.filter(p => p.date.trim() || p.result.trim()).map(p => ({ date: p.date.trim(), result: p.result.trim() })),
    closeDate: t(d.closeDate), closeConclusion: d.closeConclusion.trim(),
    customFields: d.customFields.map(f => ({ name: f.name.trim(), value: f.value.trim() })).filter(f => f.name),
  };
}

/** 写入 content 字段的文本 */
export function serializeQualityCase(d: QualityCaseData): string {
  return JSON.stringify(normalizeQualityCase(d));
}

/** 必填项检查：返回缺失项的名称，全部填写时为空数组 */
export function validateQualityCase(d: Pick<QualityCaseData, 'defect' | 'occurredOn' | 'description'>): string[] {
  const missing: string[] = [];
  if (!d.defect.trim()) missing.push('不良区分');
  if (!isValidDate(d.occurredOn.trim())) missing.push('发生日期');
  if (!d.description.trim()) missing.push('问题具体描述');
  return missing;
}

/** 笔记标题：在其他地方（搜索、备份）看到时能认出这是质量问题记录 */
export function qualityCaseTitle(d: Pick<QualityCaseData, 'no' | 'defect'>): string {
  return [`质量问题记录`, d.no, d.defect].filter(s => s && s.trim()).join(' ').trim();
}

/** 新建记录时写入笔记的字段 */
export function buildQualityCaseNote(d: QualityCaseData, ownerId: string): Omit<Note, 'id' | 'teamId' | 'createdAt' | 'updatedAt'> {
  return {
    title: qualityCaseTitle(d),
    content: serializeQualityCase(d),
    folder: QCASE_FOLDER,
    color: '#ffffff',
    isPinned: false,
    category: '',
    tags: [QCASE_TAG],
    linkedItemId: null,
    linkedItemType: null,
    createdBy: ownerId,
    updatedBy: ownerId,
  };
}

/** 编辑记录时写入笔记的字段（保留原有的其他标记） */
export function buildQualityCaseNoteUpdates(d: QualityCaseData, currentTags: readonly string[] | undefined, editorId: string): Partial<Note> {
  const tags = Array.from(new Set([...(currentTags || []), QCASE_TAG]));
  return { title: qualityCaseTitle(d), content: serializeQualityCase(d), folder: QCASE_FOLDER, tags, updatedBy: editorId };
}

/**
 * 下一个编号：Q-年-序号，如 Q-26-001。序号按人、按年份各自从 001 开始。
 * existingNos 传这个人已有的全部编号（含已删除的），避免重复使用。
 */
export function nextQualityCaseNo(existingNos: Iterable<string>, today: string = qualityCaseToday()): string {
  const year = today.slice(2, 4);
  const prefix = `Q-${year}-`;
  let max = 0;
  for (const no of existingNos) {
    if (typeof no !== 'string' || !no.startsWith(prefix)) continue;
    const n = Number.parseInt(no.slice(prefix.length), 10);
    if (Number.isFinite(n) && n > max) max = n;
  }
  return `${prefix}${String(max + 1).padStart(3, '0')}`;
}

/** 某个人在质量问题库里的全部编号（含已删除的记录），用来生成下一个编号 */
export function qualityCaseNumbers(notes: ReadonlyArray<Note>, ownerId: string): string[] {
  const out: string[] = [];
  for (const note of notes) {
    if (!note || note.folder !== QCASE_FOLDER || note.createdBy !== ownerId || typeof note.content !== 'string') continue;
    try {
      const raw: unknown = JSON.parse(note.content);
      const no = raw && typeof raw === 'object' ? (raw as Record<string, unknown>).no : null;
      if (typeof no === 'string' && no) out.push(no);
    } catch { /* 读不出编号的记录跳过 */ }
  }
  return out;
}

/* ==================== 状态判断 ==================== */

/**
 * 已关闭：有关闭日期
 * 待跟进：有跟踪点已经到了日期，但还没有结果
 * 跟踪中：已有跟踪结果
 * 处理中：其他情况
 */
export function qualityCaseStatus(c: Pick<QualityCaseData, 'closeDate' | 'trackPoints'>, today: string = qualityCaseToday()): QualityCaseStatus {
  if ((c.closeDate || '').trim()) return 'closed';
  const points = Array.isArray(c.trackPoints) ? c.trackPoints : [];
  if (points.some(p => p && !(p.result || '').trim() && isValidDate(p.date) && p.date <= today)) return 'pending';
  if (points.some(p => p && (p.result || '').trim())) return 'tracking';
  return 'processing';
}

/** 已到日期但还没有结果的跟踪点 */
export function dueTrackPoints(c: Pick<QualityCaseData, 'trackPoints'>, today: string = qualityCaseToday()): QualityCaseTrackPoint[] {
  return (c.trackPoints || []).filter(p => !(p.result || '').trim() && isValidDate(p.date) && p.date <= today);
}

export function countQualityCaseStatuses(cases: ReadonlyArray<Pick<QualityCase, 'data'>>, today: string = qualityCaseToday()): QualityCaseStatusCounts {
  const counts: QualityCaseStatusCounts = { processing: 0, tracking: 0, pending: 0, closed: 0, total: 0 };
  for (const c of cases) {
    counts[qualityCaseStatus(c.data, today)]++;
    counts.total++;
  }
  return counts;
}

/* ==================== 可见范围 ==================== */

export interface QualityCaseViewer { id: string; role?: string }

/** 记录只有本人和管理员可见 */
export function canViewQualityCase(viewer: QualityCaseViewer | null | undefined, ownerId: string | undefined): boolean {
  if (!viewer || !viewer.id) return false;
  if (viewer.role === 'admin') return true;
  return !!ownerId && viewer.id === ownerId;
}

/** 只有本人可以修改自己的记录（管理员可以查看，但不代为修改） */
export function canEditQualityCase(viewer: QualityCaseViewer | null | undefined, ownerId: string | undefined): boolean {
  return !!viewer && !!viewer.id && !!ownerId && viewer.id === ownerId;
}

/** 从全部笔记里取出当前用户能看到的记录；读不出来的单独返回 */
export function listQualityCases(
  notes: ReadonlyArray<Note>,
  viewer: QualityCaseViewer | null | undefined,
): { cases: QualityCase[]; unreadable: UnreadableQualityCase[] } {
  const cases: QualityCase[] = [];
  const unreadable: UnreadableQualityCase[] = [];
  for (const note of notes) {
    if (!note || !isQualityCaseNote(note)) continue;
    if (isNoteDeleted(note.tags)) continue;
    if (!canViewQualityCase(viewer, note.createdBy)) continue;
    const parsed = parseQualityCase(note);
    if (parsed.ok) cases.push(parsed.case);
    else unreadable.push({ id: note.id, ownerId: note.createdBy || '', title: note.title || '', reason: parsed.reason, updatedAt: note.updatedAt || '' });
  }
  // 按发生日期从近到远；没有日期的排在后面；同一天的按创建时间从近到远
  cases.sort((a, b) => {
    const da = isValidDate(a.data.occurredOn) ? a.data.occurredOn : '';
    const db = isValidDate(b.data.occurredOn) ? b.data.occurredOn : '';
    if (da !== db) return da < db ? 1 : -1;
    if (a.createdAt === b.createdAt) return 0;
    return a.createdAt < b.createdAt ? 1 : -1;
  });
  return { cases, unreadable };
}

export interface QualityCaseTeamRow { ownerId: string; name: string; counts: QualityCaseStatusCounts }

/** 团队汇总（仅管理员使用）：每位成员各有多少条 */
export function summarizeQualityCaseTeam(
  cases: ReadonlyArray<QualityCase>,
  members: ReadonlyArray<Pick<Member, 'id' | 'name'>>,
  today: string = qualityCaseToday(),
): QualityCaseTeamRow[] {
  const nameOf = (id: string) => members.find(m => m.id === id)?.name || '未知成员';
  const map = new Map<string, QualityCaseTeamRow>();
  for (const c of cases) {
    let row = map.get(c.ownerId);
    if (!row) { row = { ownerId: c.ownerId, name: nameOf(c.ownerId), counts: { processing: 0, tracking: 0, pending: 0, closed: 0, total: 0 } }; map.set(c.ownerId, row); }
    row.counts[qualityCaseStatus(c.data, today)]++;
    row.counts.total++;
  }
  return Array.from(map.values()).sort((a, b) => b.counts.total - a.counts.total || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
}

/* ==================== 输入联想 ==================== */

function rankValues(values: ReadonlyArray<string>): string[] {
  const counts = new Map<string, number>();
  for (const raw of values) {
    const v = (raw || '').trim();
    if (v) counts.set(v, (counts.get(v) ?? 0) + 1);
  }
  return Array.from(counts.entries()).sort((a, b) => b[1] - a[1]).map(([v]) => v);
}

/** 某个字段用过的值（去掉空值和重复，用得多的排前面），用于输入时的联想 */
export function distinctQualityCaseValues(cases: ReadonlyArray<Pick<QualityCase, 'data'>>, field: 'line' | 'supplier'): string[] {
  return rankValues(cases.map(c => c.data[field] || ''));
}

/** 用过的自定义字段名，用得多的排前面 */
export function qualityCaseCustomFieldNames(cases: ReadonlyArray<Pick<QualityCase, 'data'>>): string[] {
  return rankValues(cases.flatMap(c => (c.data.customFields || []).map(f => f.name || '')));
}

/* ==================== 汇总文字 ==================== */

/** 原因分析合成一段：人：…；机：…（只列出填写了的方面） */
export function qualityCaseCauseText(c: Pick<QualityCaseData, 'causes' | 'causeNote'>): string {
  const parts = QUALITY_CASE_CAUSES.filter(a => (c.causes?.[a.key] || '').trim()).map(a => `${a.label}：${c.causes[a.key].trim()}`);
  if ((c.causeNote || '').trim()) parts.push(c.causeNote.trim());
  return parts.join('；');
}

export function qualityCaseTrackText(c: Pick<QualityCaseData, 'trackPoints'>): string {
  return (c.trackPoints || []).map(p => `${p.date || '未填日期'}：${p.result || '待填写'}`).join('；');
}

export function qualityCaseCustomText(c: Pick<QualityCaseData, 'customFields'>): string {
  return (c.customFields || []).map(f => `${f.name}：${f.value || '—'}`).join('；');
}

/** 8D 各环节的完成情况（详情页顶部的步骤条） */
export interface QualityCaseStep { key: string; label: string; done: boolean; doneText: '已填写' | '未填写' | '已完成' | '未完成' }

export function qualityCaseSteps(c: QualityCaseData): QualityCaseStep[] {
  const filled = (s: string) => !!s.trim();
  const hasCause = !!qualityCaseCauseText(c);
  const basicDone = filled(c.defect) && filled(c.description) && isValidDate(c.occurredOn);
  const tracked = (c.trackPoints || []).some(p => filled(p.result));
  const closed = filled(c.closeDate);
  const text = (done: boolean, yes: '已填写' | '已完成', no: '未填写' | '未完成') => (done ? yes : no);
  return [
    { key: 'basic', label: '基本情况', done: basicDone, doneText: text(basicDone, '已填写', '未填写') },
    { key: 'interim', label: '临时措施', done: filled(c.interimAction), doneText: text(filled(c.interimAction), '已填写', '未填写') },
    { key: 'cause', label: '原因分析', done: hasCause, doneText: text(hasCause, '已填写', '未填写') },
    { key: 'action', label: '长期措施', done: filled(c.permanentAction), doneText: text(filled(c.permanentAction), '已填写', '未填写') },
    { key: 'spread', label: '水平展开', done: filled(c.horizontalSpread), doneText: text(filled(c.horizontalSpread), '已填写', '未填写') },
    { key: 'track', label: '有效性跟踪', done: tracked, doneText: text(tracked, '已完成', '未完成') },
    { key: 'close', label: '关闭', done: closed, doneText: text(closed, '已完成', '未完成') },
  ];
}

/* ==================== 图表分析 ==================== */

export type QualityChartDim = 'line' | 'supplier' | 'defect' | 'status' | 'month';
export const QUALITY_CHART_DIMS: ReadonlyArray<{ key: QualityChartDim; label: string }> = [
  { key: 'line', label: '按产线' },
  { key: 'supplier', label: '按供应商' },
  { key: 'defect', label: '按不良区分' },
  { key: 'status', label: '按状态' },
  { key: 'month', label: '按月份' },
];
const CHART_NOUNS: Record<QualityChartDim, string> = { line: '产线', supplier: '供应商', defect: '不良区分', status: '状态', month: '月份' };

/** 字段为空的记录归入这一类 */
export const QCASE_EMPTY_LABEL = '未填写';

export type QualityCaseRangePreset = 'all' | 'm1' | 'm3' | 'm6' | 'custom';
export const QUALITY_CASE_RANGE_PRESETS: ReadonlyArray<{ key: QualityCaseRangePreset; label: string }> = [
  { key: 'all', label: '全部时间' },
  { key: 'm1', label: '近一个月' },
  { key: 'm3', label: '近三个月' },
  { key: 'm6', label: '近半年' },
  { key: 'custom', label: '自定义' },
];
export interface QualityCaseRange { preset: QualityCaseRangePreset; from: string; to: string }

/** 把时间范围换算成起止日期；返回 null 表示不限时间 */
export function resolveQualityCaseRange(range: QualityCaseRange, today: string = qualityCaseToday()): { from: string | null; to: string | null } | null {
  if (!range || range.preset === 'all') return null;
  if (range.preset === 'custom') {
    const from = isValidDate(range.from) ? range.from : null;
    const to = isValidDate(range.to) ? range.to : null;
    if (!from && !to) return null;
    if (from && to && from > to) return { from: to, to: from };
    return { from, to };
  }
  const months = { m1: 1, m3: 3, m6: 6 }[range.preset];
  return { from: shiftMonths(today, -months), to: today };
}

export interface QualityChartRow { key: string; label: string; count: number; pct: number }
export interface QualityChartResult { dim: QualityChartDim; rows: QualityChartRow[]; total: number; from: string | null; to: string | null; insight: string }

/** 按指定的维度汇总记录数，并给出一句结论 */
export function computeQualityChart(
  cases: ReadonlyArray<Pick<QualityCase, 'data'>>,
  dim: QualityChartDim,
  opts: { today?: string; range?: QualityCaseRange } = {},
): QualityChartResult {
  const today = opts.today ?? qualityCaseToday();
  const window = resolveQualityCaseRange(opts.range ?? { preset: 'all', from: '', to: '' }, today);
  const scoped = window
    ? cases.filter(c => isValidDate(c.data.occurredOn) && (!window.from || c.data.occurredOn >= window.from) && (!window.to || c.data.occurredOn <= window.to))
    : cases;

  const counts = new Map<string, number>();
  for (const c of scoped) {
    let key: string;
    if (dim === 'status') key = QUALITY_CASE_STATUS_LABELS[qualityCaseStatus(c.data, today)];
    else if (dim === 'month') key = isValidDate(c.data.occurredOn) ? c.data.occurredOn.slice(0, 7) : QCASE_EMPTY_LABEL;
    else key = (c.data[dim] || '').trim() || QCASE_EMPTY_LABEL;
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }

  let entries: Array<[string, number]>;
  if (dim === 'status') {
    entries = QUALITY_CASE_STATUSES.map(s => [QUALITY_CASE_STATUS_LABELS[s], counts.get(QUALITY_CASE_STATUS_LABELS[s]) ?? 0]);
  } else if (dim === 'month') {
    entries = Array.from(counts.entries()).sort((a, b) => {
      if (a[0] === QCASE_EMPTY_LABEL) return 1;
      if (b[0] === QCASE_EMPTY_LABEL) return -1;
      return a[0] < b[0] ? -1 : 1;
    });
  } else {
    // 条数多的排前面；条数相同时保持首次出现的顺序，「未填写」排在最后
    entries = Array.from(counts.entries()).sort((a, b) => {
      if (a[1] !== b[1]) return b[1] - a[1];
      if (a[0] === QCASE_EMPTY_LABEL) return 1;
      if (b[0] === QCASE_EMPTY_LABEL) return -1;
      return 0;
    });
  }

  const total = scoped.length;
  const rows = entries.map(([key, count]) => ({ key, label: key, count, pct: total > 0 ? Math.round(count / total * 100) : 0 }));

  const noun = CHART_NOUNS[dim];
  let insight: string;
  if (total === 0) {
    insight = '这个范围内还没有记录';
  } else {
    const max = Math.max(...rows.map(r => r.count));
    const tops = rows.filter(r => r.count === max);
    if (tops.length === 1) insight = `最多的${noun}：${tops[0].label}（${max} 件）`;
    else if (tops.length === rows.length) insight = `各${noun}的记录数相同（各 ${max} 件）`;
    else if (tops.length <= 3) insight = `最多的${noun}：${tops.map(r => r.label).join('、')}（各 ${max} 件）`;
    else insight = `最多的${noun}：${tops.slice(0, 3).map(r => r.label).join('、')}等 ${tops.length} 个（各 ${max} 件）`;
  }
  return { dim, rows, total, from: window?.from ?? null, to: window?.to ?? null, insight };
}

/* ==================== 分享 ==================== */

const SHARE_SIGN = '——来自团队业务中台·质量问题库';

/** 分享用的文字摘要 */
export function buildQualityCaseShareText(c: QualityCaseData, today: string = qualityCaseToday()): string {
  const or = (s: string) => s.trim() || '—';
  const lines = [
    `质量问题记录 ${c.no}`.trim(),
    `不良区分：${c.defect}\u3000日期：${c.occurredOn || '—'}`,
    `产线：${or(c.line)}\u3000供应商：${or(c.supplier)}`,
    `问题描述：${c.description}`,
    `临时措施：${or(c.interimAction)}`,
    `原因分析：${or(qualityCaseCauseText(c))}`,
    `长期措施：${or(c.permanentAction)}`,
  ];
  if (c.horizontalSpread.trim()) lines.push(`水平展开结果：${c.horizontalSpread.trim()}`);
  if ((c.trackPoints || []).length > 0) lines.push(`有效性跟踪：${qualityCaseTrackText(c)}`);
  if (c.closeConclusion.trim()) lines.push(`关闭结论：${c.closeConclusion.trim()}`);
  if ((c.customFields || []).length > 0) lines.push(`自定义字段：${qualityCaseCustomText(c)}`);
  lines.push(`状态：${QUALITY_CASE_STATUS_LABELS[qualityCaseStatus(c, today)]}`);
  return lines.join('\n');
}

/** 邮件分享地址（mailto） */
export function buildQualityCaseMailtoUrl(c: QualityCaseData, today: string = qualityCaseToday()): string {
  const subject = `质量问题记录 ${c.no} ${c.defect}`.trim();
  return `mailto:?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(buildQualityCaseShareText(c, today))}`;
}

/** 系统分享（手机上可以在分享面板里选微信）的内容 */
export function buildQualityCaseSharePayload(c: QualityCaseData, today: string = qualityCaseToday()): { title: string; text: string } {
  return {
    title: `质量问题记录 ${c.no} ${c.defect}`.trim(),
    text: `${buildQualityCaseShareText(c, today)}\n\n${SHARE_SIGN}`,
  };
}

/** 当前环境是否支持系统分享 */
export function canUseSystemShare(): boolean {
  return typeof navigator !== 'undefined' && typeof navigator.share === 'function';
}
