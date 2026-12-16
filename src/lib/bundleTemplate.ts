/**
 * TBH · 事项模板（整组模板）
 *
 * 把一组有关联的目标、项目、任务保存为模板，之后一次性整组创建。
 * 这里只放不依赖界面的规则：从事项生成模板、校验模板、生成创建计划。
 *
 * - 模板保存的是「保存那一刻的副本」：只保存名称、说明、优先级、分类、标签、层级与关联、
 *   目标类型与关键结果、任务里的检查项；不保存负责人、状态、进度、完成记录、评论和附件。
 * - 日期不保存具体日子，保存各项相对模板内最早一天的间隔；创建时从选定的开始日期整体顺延。
 */
import type { Goal, Project, Task, TaskPriority, GoalType } from '@/types';
import { canViewItem } from '@/lib/assistant/scope';

export type BundleKind = 'goal' | 'project' | 'task';
export type BundleOrigin = 'root' | 'auto' | 'optional';
/** 一次「存为模板」直接选中的事项 */
export interface BundleRef { kind: BundleKind; id: string }

export const BUNDLE_VERSION = 1;
/** 一个模板最多包含的事项数，与现有批量操作的上限一致 */
export const BUNDLE_MAX_ITEMS = 100;
/** 单条事项说明的保存上限（超出部分不保存） */
export const BUNDLE_DESC_MAX = 4000;
/** 一项任务最多保留的前置数量，与现有规则一致 */
export const BLOCKED_BY_MAX = 20;

export interface BundleKeyResult { title: string; targetValue: number; unit: string }
export interface BundleChecklistItem { title: string }

/** 模板里的一项事项。关联都用模板内的 key 表示，不使用原来的编号 */
export interface BundleItem {
  key: string;
  kind: BundleKind;
  /** 是否是当初直接选中的事项 */
  root: boolean;
  title: string;
  description: string;
  priority: TaskPriority;
  category: string;
  tags: string[];
  /** 相对模板内最早一天的天数；null 表示原来没有填日期 */
  startOffset: number | null;
  endOffset: number | null;
  reminderOffset: number | null;
  /** 目标：上级目标 */
  parentGoalKey: string | null;
  /** 项目、任务：所属目标 */
  goalKey: string | null;
  /** 任务：所属项目 */
  projectKey: string | null;
  /** 任务：父任务 */
  parentTaskKey: string | null;
  goalType: GoalType | null;
  keyResults: BundleKeyResult[];
  repeatCycle: string;
  /** 任务里的检查项 */
  checklist: BundleChecklistItem[];
}

/** 模板的内容（保存在模板记录的 content 字段里，序列化为 JSON 文本） */
export interface BundleTemplateData {
  v: number;
  bundle: true;
  /** 当初直接选中的事项 */
  rootKeys: string[];
  items: BundleItem[];
  /** 任务之间的前置关系：[任务, 前置任务] */
  blockedBy: Array<[string, string]>;
}

/* ================= 读取与识别 ================= */

/** 这条模板记录是不是整组模板（content 是带 bundle 标记的结构化数据） */
export function isBundleTemplate(tpl: Pick<TemplateLike, 'content'>): boolean {
  return readBundle(tpl.content) !== null;
}

interface TemplateLike { content: string }

function isRecord(v: unknown): v is Record<string, unknown> { return !!v && typeof v === 'object' && !Array.isArray(v); }
const text = (v: unknown, max = 200): string => (typeof v === 'string' ? v.slice(0, max) : '');
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? Math.round(v) : null);

/** 从 content 文本里读出整组模板；不是整组模板或内容损坏时返回 null */
export function readBundle(content: unknown): BundleTemplateData | null {
  // content 通常是 JSON 文本；有些环境（例如表结构是 jsonb）读回来已经是对象，两种都接受
  let raw: unknown = content;
  if (typeof content === 'string') {
    if (content[0] !== '{') return null;
    try { raw = JSON.parse(content); } catch { return null; }
  } else if (typeof content !== 'object' || content === null) return null;
  if (!isRecord(raw) || raw.bundle !== true || !Array.isArray(raw.items)) return null;
  const items: BundleItem[] = [];
  for (const it of raw.items) {
    if (!isRecord(it)) continue;
    const kind = it.kind === 'goal' || it.kind === 'project' || it.kind === 'task' ? it.kind : null;
    const key = text(it.key, 40);
    if (!kind || !key) continue;
    const keyResults = Array.isArray(it.keyResults) ? it.keyResults.filter(isRecord).map(k => ({ title: text(k.title, 300), targetValue: typeof k.targetValue === 'number' ? k.targetValue : 0, unit: text(k.unit, 20) })) : [];
    const checklist = Array.isArray(it.checklist) ? it.checklist.filter(isRecord).map(c => ({ title: text(c.title, 300) })).filter(c => c.title) : [];
    items.push({
      key, kind, root: it.root === true,
      title: text(it.title, 300), description: text(it.description, BUNDLE_DESC_MAX),
      priority: it.priority === 'low' || it.priority === 'high' || it.priority === 'urgent' ? it.priority : 'medium',
      category: text(it.category, 100), tags: Array.isArray(it.tags) ? it.tags.filter((t): t is string => typeof t === 'string').map(t => t.slice(0, 50)).slice(0, 20) : [],
      startOffset: num(it.startOffset), endOffset: num(it.endOffset), reminderOffset: num(it.reminderOffset),
      parentGoalKey: typeof it.parentGoalKey === 'string' ? it.parentGoalKey.slice(0, 40) : null,
      goalKey: typeof it.goalKey === 'string' ? it.goalKey.slice(0, 40) : null,
      projectKey: typeof it.projectKey === 'string' ? it.projectKey.slice(0, 40) : null,
      parentTaskKey: typeof it.parentTaskKey === 'string' ? it.parentTaskKey.slice(0, 40) : null,
      goalType: it.goalType === 'okr' || it.goalType === 'kpi' || it.goalType === 'milestone' ? it.goalType : null,
      keyResults, repeatCycle: typeof it.repeatCycle === 'string' ? it.repeatCycle.slice(0, 30) : 'none',
      checklist,
    });
  }
  const keys = new Set(items.map(i => i.key));
  // 关联指向的 key 不存在时按「没有关联」处理，避免创建时找不到对应事项
  const link = (v: string | null) => (v && keys.has(v) ? v : null);
  for (const i of items) {
    i.parentGoalKey = i.kind === 'goal' ? link(i.parentGoalKey) : null;
    i.goalKey = i.kind === 'goal' ? null : link(i.goalKey);
    i.projectKey = i.kind === 'task' ? link(i.projectKey) : null;
    i.parentTaskKey = i.kind === 'task' ? link(i.parentTaskKey) : null;
  }
  const blockedBy: Array<[string, string]> = [];
  if (Array.isArray(raw.blockedBy)) {
    for (const e of raw.blockedBy) {
      if (Array.isArray(e) && typeof e[0] === 'string' && typeof e[1] === 'string' && keys.has(e[0]) && keys.has(e[1]) && e[0] !== e[1]) blockedBy.push([e[0], e[1]]);
    }
  }
  return { v: typeof raw.v === 'number' ? raw.v : BUNDLE_VERSION, bundle: true, rootKeys: Array.isArray(raw.rootKeys) ? raw.rootKeys.filter((k): k is string => typeof k === 'string' && keys.has(k)) : [], items, blockedBy: breakCycles(blockedBy).edges };
}

/** 把整组模板的内容序列化成保存到 content 字段的文本 */
export function writeBundle(data: BundleTemplateData): string {
  return JSON.stringify({ ...data, v: BUNDLE_VERSION, bundle: true });
}

/** 数量说明，例如「1 个目标、1 个项目、4 项任务」 */
export function describeBundle(data: Pick<BundleTemplateData, 'items'>): string {
  const n = { goal: 0, project: 0, task: 0 };
  for (const i of data.items) n[i.kind]++;
  const parts: string[] = [];
  if (n.goal) parts.push(`${n.goal} 个目标`);
  if (n.project) parts.push(`${n.project} 个项目`);
  if (n.task) parts.push(`${n.task} 项任务`);
  return parts.join('、') || '空模板';
}

/** 整组模板创建出来的最上层类型，用来决定它出现在哪些新建窗口里 */
export function bundleTopKinds(data: BundleTemplateData): BundleKind[] {
  const top = new Set<BundleKind>();
  for (const i of data.items) {
    if (i.kind === 'goal' && !i.parentGoalKey) top.add('goal');
    if (i.kind === 'project' && !i.goalKey) top.add('project');
    if (i.kind === 'task' && !i.parentTaskKey && !i.projectKey && !i.goalKey) top.add('task');
  }
  // 有目标或项目时，整组模板在新建目标、新建项目窗口里都出现（从那里进入最自然）
  if (top.has('goal') || top.has('project')) return ['goal', 'project'];
  return [...top];
}

/* ================= 日期间隔 ================= */

const DAY_MS = 86400000;

/** 'YYYY-MM-DD' → 当天 0 点的时间戳；格式不对时返回 null */
function dayTs(s: string | null | undefined): number | null {
  if (!s || !/^\d{4}-\d{2}-\d{2}/.test(s)) return null;
  const t = Date.parse(`${s.slice(0, 10)}T00:00:00Z`);
  return Number.isFinite(t) ? t : null;
}
function tsDay(t: number): string { return new Date(t).toISOString().slice(0, 10); }

/** 从开始日期起顺延 offset 天；offset 为 null 时返回 null（原来没有填日期的事项，创建后也不填） */
export function shiftDay(start: string, offset: number | null): string | null {
  if (offset === null) return null;
  const base = dayTs(start);
  return base === null ? null : tsDay(base + Math.max(-36500, Math.min(36500, offset)) * DAY_MS);
}

/* ================= 前置关系的成环检查 ================= */

/**
 * 去掉让前置关系成环的那几条：按给定顺序逐条加入，加入后会成环的那一条不保留。
 * 返回保留下来的关系、去掉的数量。
 */
export function breakCycles(edges: ReadonlyArray<readonly [string, string]>): { edges: Array<[string, string]>; dropped: number } {
  const next = new Map<string, Set<string>>();
  const kept: Array<[string, string]> = [];
  let dropped = 0;
  // reach 可达：a 能沿着前置关系走到 b
  const reaches = (from: string, to: string): boolean => {
    const seen = new Set<string>([from]);
    const stack = [from];
    while (stack.length) {
      const cur = stack.pop() as string;
      for (const nb of next.get(cur) ?? []) {
        if (nb === to) return true;
        if (!seen.has(nb)) { seen.add(nb); stack.push(nb); }
      }
    }
    return false;
  };
  for (const [a, b] of edges) {
    if (a === b || (next.get(a)?.has(b))) { dropped++; continue; }
    if (reaches(b, a)) { dropped++; continue; }
    if (!next.has(a)) next.set(a, new Set());
    next.get(a)!.add(b);
    kept.push([a, b]);
  }
  return { edges: kept, dropped };
}

/* ================= 从事项生成模板 ================= */

/** 生成模板时需要的数据（通常就是状态仓库） */
export interface BundleSource { goals: Goal[]; projects: Project[]; tasks: Task[]; currentUser?: { id?: string; role?: string } | null }

/** 保存窗口里列出的一项候选事项 */
export interface BundleCandidate {
  id: string;
  kind: BundleKind;
  title: string;
  /** 在窗口里的缩进层级，0 为最外层 */
  depth: number;
  /** 在窗口里的上级事项（取消上级的勾选时，因它而自动带上的事项一起取消） */
  parentId: string | null;
  /** root：直接选中的；auto：因为选中了上级而自动带上的；optional：上级事项，默认不带 */
  origin: BundleOrigin;
  defaultChecked: boolean;
}

export interface BundleScope {
  candidates: BundleCandidate[];
  /** 因没有权限查看而没有带入的下级数量 */
  hiddenCount: number;
}

type Items = { goal: Goal[]; project: Project[]; task: Task[] };
const byId = <T extends { id: string }>(rows: T[], id: string | null | undefined) => (id ? rows.find(r => r.id === id) : undefined);

/**
 * 列出「存为模板」窗口里的候选事项：
 * 直接选中的事项及其下级默认勾选；它们的上级默认不勾选，需要时可以自己勾上。
 * 只列出本人有权限查看的事项；中间某一层没有权限查看的，它下面的事项也不列出。
 */
export function collectBundleCandidates(src: BundleSource, roots: BundleRef[]): BundleScope {
  const items: Items = { goal: src.goals, project: src.projects, task: src.tasks };
  const viewer = src.currentUser ?? null;
  /** 这条事项是否存在、没有被删除，并且本人有权限查看 */
  const seen = (item: { deletedAt?: string | null; leaderId?: string; supporterIds?: string[] | null } | undefined): boolean =>
    !!item && !item.deletedAt && canViewItem(viewer, item);
  const origin = new Map<string, BundleOrigin>();
  // 因上级默认不带而默认不勾选的下级：勾选上级时一起勾选
  const deferred = new Set<string>();
  // 没有权限查看而没有带入的下级（去重后计数）
  const hidden = new Set<string>();
  const mark = (kind: BundleKind, id: string, o: BundleOrigin, defer = false) => {
    const k = `${kind}:${id}`;
    const isNew = !origin.has(k);
    // 直接选中的事项始终保持 root；可选的上级始终保持 optional
    if (isNew || (o === 'root' && origin.get(k) !== 'root')) origin.set(k, o);
    // 已经在保存范围里的事项（例如先作为直接选中的下级带到）保持原来的默认勾选状态
    if (!defer) deferred.delete(k);
    else if (isNew) deferred.add(k);
  };
  const skip = (kind: BundleKind, id: string) => hidden.add(`${kind}:${id}`);

  const addGoalTree = (g: Goal, o: BundleOrigin, defer = false) => {
    mark('goal', g.id, o, defer);
    for (const c of src.goals.filter(x => x.parentId === g.id)) { if (seen(c)) addGoalTree(c, 'auto', defer); else skip('goal', c.id); }
    for (const p of src.projects.filter(x => x.goalId === g.id)) { if (seen(p)) addProjectTasks(p, 'auto', defer); else skip('project', p.id); }
    for (const t of src.tasks.filter(x => x.goalId === g.id && !x.projectId)) { if (seen(t)) addTaskTree(t, 'auto', defer); else skip('task', t.id); }
  };
  const addProjectTasks = (p: Project, o: BundleOrigin, defer = false) => {
    mark('project', p.id, o, defer);
    for (const t of src.tasks.filter(x => x.projectId === p.id)) { if (seen(t)) addTaskTree(t, 'auto', defer); else skip('task', t.id); }
  };
  const addTaskTree = (t: Task, o: BundleOrigin, defer = false) => {
    mark('task', t.id, o, defer);
    for (const c of src.tasks.filter(x => x.parentId === t.id)) { if (seen(c)) addTaskTree(c, 'auto', defer); else skip('task', c.id); }
  };

  for (const r of roots) {
    if (r.kind === 'goal') {
      const g = byId(items.goal, r.id);
      if (!g || !seen(g)) continue;
      addGoalTree(g, 'root');
      const parent = byId(items.goal, g.parentId);
      if (parent && seen(parent)) mark('goal', parent.id, 'optional');
    } else if (r.kind === 'project') {
      const p = byId(items.project, r.id);
      if (!p || !seen(p)) continue;
      addProjectTasks(p, 'root');
      const g = byId(items.goal, p.goalId);
      if (g && seen(g)) mark('goal', g.id, 'optional');
    } else {
      const t = byId(items.task, r.id);
      if (!t || !seen(t)) continue;
      addTaskTree(t, 'root');
      const p = byId(items.project, t.projectId);
      // 勾选所属项目时，同一项目下的其他任务也一起保存
      if (p && seen(p)) mark('project', p.id, 'optional');
      const g = byId(items.goal, t.goalId ?? p?.goalId);
      if (g && seen(g)) mark('goal', g.id, 'optional');
    }
  }
  // 可选上级自己的下级也列为候选：默认不勾选，勾选这个上级时一起带上
  for (const [k, o] of [...origin]) {
    if (o !== 'optional') continue;
    const [kind, id] = k.split(':') as [BundleKind, string];
    if (kind === 'goal') { const g = byId(items.goal, id); if (g) addGoalTree(g, 'auto', true); }
    else { const p = byId(items.project, id); if (p) addProjectTasks(p, 'auto', true); }
  }

  // 窗口里的层级：按「目标 › 项目 › 任务」排列，上级事项排在下级之前
  const rows: Array<{ id: string; kind: BundleKind; title: string; parentId: string | null; origin: BundleOrigin }> = [];
  const pushTree = (kind: BundleKind, id: string, depth: number) => {
    const k = `${kind}:${id}`;
    if (!origin.has(k) || rows.some(r => r.id === id)) return;
    const o = origin.get(k) as BundleOrigin;
    const item = byId(items[kind] as Array<{ id: string; title?: string }>, id);
    rows.push({ id, kind, title: item?.title ?? '', parentId: null, origin: o });
    const base = depth + 1;
    for (const c of src.goals.filter(x => x.parentId === id && kind === 'goal')) pushTree('goal', c.id, base);
    if (kind === 'goal') {
      for (const p of src.projects.filter(x => x.goalId === id)) pushTree('project', p.id, base);
      for (const t of src.tasks.filter(x => x.goalId === id && !x.projectId)) pushTree('task', t.id, base);
    }
    if (kind === 'project') {
      for (const t of src.tasks.filter(x => x.projectId === id && !origin.has(`task:${x.parentId}`))) pushTree('task', t.id, base);
    }
    if (kind === 'task') for (const c of src.tasks.filter(x => x.parentId === id)) pushTree('task', c.id, base);
  };
  for (const r of roots) if (origin.has(`${r.kind}:${r.id}`)) pushTree(r.kind, r.id, 0);
  // 不是从根走到的可选上级（例如直接选中的任务所属的目标）：排在最前面
  for (const [k, o] of origin) {
    if (o !== 'optional' || rows.some(r => `${r.kind}:${r.id}` === k)) continue;
    const [kind, id] = k.split(':') as [BundleKind, string];
    pushTree(kind, id, 0);
  }

  // 上级关系：窗口里的上一级；没有的话按实际归属找
  const idOfRow = (kind: BundleKind, id: string | null | undefined) => (id && origin.has(`${kind}:${id}`) ? id : null);
  const candidates: BundleCandidate[] = rows.map(r => {
    let parentId: string | null = null;
    if (r.kind === 'goal') parentId = idOfRow('goal', byId(items.goal, r.id)?.parentId);
    else if (r.kind === 'project') parentId = idOfRow('goal', byId(items.project, r.id)?.goalId);
    else parentId = idOfRow('task', byId(items.task, r.id)?.parentId) ?? idOfRow('project', byId(items.task, r.id)?.projectId) ?? idOfRow('goal', byId(items.task, r.id)?.goalId);
    // 缩进按窗口里的上级链计算，避免可选上级把下级顶得很深
    let depth = 0;
    for (let cur = parentId; cur; cur = rows.find(x => x.id === cur)?.parentId ?? null) depth++;
    return { id: r.id, kind: r.kind, title: r.title, depth, parentId, origin: r.origin, defaultChecked: r.origin !== 'optional' && !deferred.has(`${r.kind}:${r.id}`) };
  });
  return { candidates, hiddenCount: hidden.size };
}

/** 在保存窗口里勾选或取消一项；返回新的勾选集合 */
export function toggleBundleCandidate(scope: BundleScope, checked: ReadonlySet<string>, id: string, next: boolean): Set<string> {
  const out = new Set(checked);
  if (next) { out.add(id); return out; }
  out.delete(id);
  const row = scope.candidates.find(c => c.id === id);
  // 取消直接选中的事项本身时，它的下级保持勾选；取消因勾选而带上的上级时，因它自动带上的下级一起取消
  if (!row || row.origin === 'root') return out;
  const childrenOf = (pid: string) => scope.candidates.filter(c => c.parentId === pid);
  const stack = [...childrenOf(id)];
  while (stack.length) {
    const c = stack.pop() as BundleCandidate;
    // 直接选中的事项（及其下级）和其他可选的上级保持原样，只取消因勾选上级而自动带上的事项
    if (c.origin === 'root' || c.origin === 'optional') continue;
    out.delete(c.id);
    stack.push(...childrenOf(c.id));
  }
  return out;
}

/** 勾选上级时，因它自动带上的下级一起勾选 */
export function checkWithChildren(scope: BundleScope, checked: ReadonlySet<string>, id: string): Set<string> {
  const out = new Set(checked).add(id);
  // 可选的上级自己没有被勾选时，不越过它去勾选更下层的项
  const walk = (pid: string) => {
    for (const c of scope.candidates.filter(x => x.parentId === pid)) {
      if (c.origin === 'optional' && !out.has(c.id)) continue;
      out.add(c.id);
      walk(c.id);
    }
  };
  walk(id);
  return out;
}

/**
 * 由勾选的事项生成模板内容。超出数量上限时返回 error。
 * 勾选范围之外的前置关系不会保存，数量记在 droppedBlockedBy 里。
 */
export function makeBundle(src: BundleSource, scope: BundleScope, checked: ReadonlySet<string>): { data?: BundleTemplateData; error?: string; droppedBlockedBy: number } {
  const sel = scope.candidates.filter(c => checked.has(c.id));
  if (sel.length === 0) return { error: '请至少选择一项事项', droppedBlockedBy: 0 };
  if (sel.length > BUNDLE_MAX_ITEMS) return { error: `一次最多保存 ${BUNDLE_MAX_ITEMS} 项事项，请先精简`, droppedBlockedBy: 0 };
  const picked = { goal: new Set(sel.filter(c => c.kind === 'goal').map(c => c.id)), project: new Set(sel.filter(c => c.kind === 'project').map(c => c.id)), task: new Set(sel.filter(c => c.kind === 'task').map(c => c.id)) };
  const keyOf = new Map<string, string>();
  const n: Record<BundleKind, number> = { goal: 0, project: 0, task: 0 };
  const key = (kind: BundleKind, id: string) => { const k = `${kind}:${id}`; if (!keyOf.has(k)) keyOf.set(k, `${kind[0]}${++n[kind]}`); return keyOf.get(k) as string; };

  // 日期间隔：以所有勾选事项里最早的一天为基准
  const dates: number[] = [];
  const push = (s: string | null | undefined) => { const t = dayTs(s); if (t !== null) dates.push(t); };
  for (const id of picked.goal) { const g = byId(src.goals, id); push(g?.startDate); push(g?.endDate); }
  for (const id of picked.project) { const p = byId(src.projects, id); push(p?.startDate); push(p?.endDate); }
  for (const id of picked.task) { const t = byId(src.tasks, id); push(t?.startDate); push(t?.dueDate); push(t?.reminderDate); }
  const base = dates.length ? Math.min(...dates) : 0;
  const off = (s: string | null | undefined) => { const t = dayTs(s); return t === null ? null : Math.round((t - base) / DAY_MS); };
  const inSet = (kind: BundleKind, id: string | null | undefined) => (!!id && picked[kind].has(id)) ? key(kind, id) : null;

  const items: BundleItem[] = [];
  for (const c of sel) {
    const common = { key: key(c.kind, c.id), kind: c.kind, root: c.origin === 'root', category: '', tags: [] as string[], goalType: null, keyResults: [] as BundleKeyResult[], repeatCycle: 'none', checklist: [] as BundleChecklistItem[] };
    if (c.kind === 'goal') {
      const g = byId(src.goals, c.id) as Goal;
      items.push({ ...common, title: g.title, description: g.description, priority: g.priority, category: g.category ?? '', tags: g.tags ?? [], goalType: g.type ?? 'okr', repeatCycle: g.repeatCycle ?? 'none',
        keyResults: (g.keyResults ?? []).map(k => ({ title: k.title, targetValue: Number(k.targetValue) || 0, unit: k.unit ?? '' })),
        startOffset: off(g.startDate), endOffset: off(g.endDate), reminderOffset: null,
        parentGoalKey: inSet('goal', g.parentId), goalKey: null, projectKey: null, parentTaskKey: null });
    } else if (c.kind === 'project') {
      const p = byId(src.projects, c.id) as Project;
      items.push({ ...common, title: p.title, description: p.description, priority: p.priority, category: p.category ?? '', tags: p.tags ?? [], repeatCycle: p.repeatCycle ?? 'none',
        startOffset: off(p.startDate), endOffset: off(p.endDate), reminderOffset: null,
        parentGoalKey: null, goalKey: inSet('goal', p.goalId), projectKey: null, parentTaskKey: null });
    } else {
      const t = byId(src.tasks, c.id) as Task;
      items.push({ ...common, title: t.title, description: t.description, priority: t.priority, category: t.category ?? '', tags: t.tags ?? [], repeatCycle: t.repeatCycle ?? 'none',
        checklist: (t.subtasks ?? []).map(s => ({ title: s.title })).filter(s => s.title),
        startOffset: off(t.startDate), endOffset: off(t.dueDate), reminderOffset: off(t.reminderDate),
        parentGoalKey: null, goalKey: inSet('goal', t.goalId), projectKey: inSet('project', t.projectId), parentTaskKey: inSet('task', t.parentId) });
    }
  }
  // 说明只保存前 BUNDLE_DESC_MAX 个字
  for (const i of items) { i.description = i.description.slice(0, BUNDLE_DESC_MAX); i.title = i.title.slice(0, 300); }

  let droppedBlockedBy = 0;
  const edges: Array<[string, string]> = [];
  for (const id of picked.task) {
    const t = byId(src.tasks, id) as Task;
    for (const b of t.blockedBy ?? []) { if (picked.task.has(b)) edges.push([key('task', id), key('task', b)]); else droppedBlockedBy++; }
  }
  const cyc = breakCycles(edges);
  return { data: { v: BUNDLE_VERSION, bundle: true, rootKeys: items.filter(i => i.root).map(i => i.key), items, blockedBy: cyc.edges }, droppedBlockedBy: droppedBlockedBy + cyc.dropped };
}

/* ================= 生成创建计划 ================= */

export interface BundleCreateOptions {
  /** 加在目标和项目名称后面的后缀，例如「· 2027 一季度」；只有任务的模板加在最上层的任务上 */
  suffix: string;
  /** 开始日期（YYYY-MM-DD），各项日期从这一天起顺延 */
  startDate: string;
  leaderId: string;
  teamId: string;
  /** 生成新编号：类型 → 编号 */
  newId: (kind: BundleKind | 'kr' | 'st') => string;
}

/** 一步创建：派发哪个动作、带什么内容 */
export interface BundleStep { kind: BundleKind; id: string; payload: Record<string, unknown> }

export interface BundlePlan {
  /** 按先后顺序排列的创建步骤：先目标（上级在前），再项目，再任务（父任务在前） */
  steps: BundleStep[];
  createdIds: { goal: string[]; project: string[]; task: string[] };
  /** 去掉的前置关系数量（成环的） */
  droppedBlockedBy: number;
}

const titleWith = (title: string, suffix: string) => (suffix ? `${title} · ${suffix}` : title);

/**
 * 生成整组创建的计划。所有事项都没有开始（目标、项目为「待办」，任务为「待处理」），进度为 0，
 * 负责人统一为指定的人，不带参与人、进度、完成记录、评论和附件。
 */
export function planBundleCreation(data: BundleTemplateData, opts: BundleCreateOptions): BundlePlan {
  const goals = data.items.filter(i => i.kind === 'goal');
  const projects = data.items.filter(i => i.kind === 'project');
  const tasks = data.items.filter(i => i.kind === 'task');
  const newId = new Map<string, string>();
  const idOf = (i: BundleItem) => { if (!newId.has(i.key)) newId.set(i.key, opts.newId(i.kind)); return newId.get(i.key) as string; };
  for (const i of data.items) idOf(i);

  // 名称后缀：加在目标和项目上；只有任务的模板加在最上层的任务上
  const hasGoalOrProject = goals.length > 0 || projects.length > 0;
  const name = (i: BundleItem) => {
    const topTask = i.kind === 'task' && !i.parentTaskKey && !i.projectKey && !i.goalKey;
    return (i.kind !== 'task' || (!hasGoalOrProject && topTask)) ? titleWith(i.title, opts.suffix) : i.title;
  };
  const base = { status: 'todo', leaderId: opts.leaderId, supporterIds: [], appType: 'personal', attachments: [], trackingRecords: [], discussionThreadId: null, summary: '', teamId: opts.teamId };

  const steps: BundleStep[] = [];
  const orderedGoals = topo(goals, i => i.parentGoalKey);
  const levelOf = new Map<string, number>();
  for (const g of orderedGoals) {
    const parentId = g.parentGoalKey ? (newId.get(g.parentGoalKey) as string) : null;
    levelOf.set(g.key, parentId ? (levelOf.get(g.parentGoalKey as string) ?? 0) + 1 : 0);
    const keyResults = g.keyResults.map(k => ({ id: opts.newId('kr'), title: k.title, targetValue: k.targetValue, currentValue: 0, unit: k.unit, selected: true }));
    steps.push({ kind: 'goal', id: idOf(g), payload: {
      ...base, id: idOf(g), title: name(g), description: g.description, type: g.goalType ?? 'okr', priority: g.priority, parentId, level: levelOf.get(g.key) ?? 0,
      // 目标和项目的日期不能为空：原来没有填日期的，开始日期取选定的开始日期，结束日期按新建时的默认天数（目标 90 天、项目 30 天）
      startDate: shiftDay(opts.startDate, g.startOffset) ?? opts.startDate, endDate: shiftDay(opts.startDate, g.endOffset) ?? shiftDay(opts.startDate, 90), category: g.category, tags: g.tags,
      keyResults, selectedKRIds: keyResults.map(k => k.id), repeatCycle: g.repeatCycle,
    } });
  }
  for (const p of projects) {
    steps.push({ kind: 'project', id: idOf(p), payload: {
      ...base, id: idOf(p), title: name(p), description: p.description, goalId: p.goalKey ? newId.get(p.goalKey) ?? null : null, parentId: null, priority: p.priority,
      startDate: shiftDay(opts.startDate, p.startOffset) ?? opts.startDate, endDate: shiftDay(opts.startDate, p.endOffset) ?? shiftDay(opts.startDate, 30), tags: p.tags, category: p.category, taskCount: 0, repeatCycle: p.repeatCycle,
    } });
  }
  for (const t of topo(tasks, i => i.parentTaskKey)) {
    const blockers = data.blockedBy.filter(e => e[0] === t.key).map(e => newId.get(e[1])).filter((x): x is string => !!x).slice(0, BLOCKED_BY_MAX);
    steps.push({ kind: 'task', id: idOf(t), payload: {
      ...base, id: idOf(t), title: name(t), description: t.description,
      projectId: t.projectKey ? newId.get(t.projectKey) ?? null : null, goalId: t.goalKey ? newId.get(t.goalKey) ?? null : null,
      parentId: t.parentTaskKey ? newId.get(t.parentTaskKey) ?? null : null, priority: t.priority,
      startDate: shiftDay(opts.startDate, t.startOffset), dueDate: shiftDay(opts.startDate, t.endOffset), reminderDate: shiftDay(opts.startDate, t.reminderOffset),
      completedAt: null, subtasks: t.checklist.map(c => ({ id: opts.newId('st'), title: c.title, completed: false })), blockedBy: blockers, sprintId: null,
      tags: t.tags, category: t.category, repeatCycle: t.repeatCycle,
    } });
  }
  const total = data.blockedBy.length;
  const kept = steps.filter(s => s.kind === 'task').reduce((n, s) => n + ((s.payload.blockedBy as string[])?.length ?? 0), 0);
  return { steps, createdIds: { goal: goals.map(idOf), project: projects.map(idOf), task: tasks.map(idOf) }, droppedBlockedBy: total - kept };
}

/** 按上级关系排序：没有上级的在前，其余跟在各自的上级之后；成环或找不到上级的按原顺序放在后面 */
function topo<T extends { key: string }>(rows: T[], parentOf: (row: T) => string | null): T[] {
  const byKey = new Map(rows.map(r => [r.key, r]));
  const done = new Set<string>();
  const out: T[] = [];
  const visit = (row: T, trail: Set<string>) => {
    if (done.has(row.key) || trail.has(row.key)) return;
    const parent = parentOf(row);
    trail.add(row.key);
    if (parent) { const p = byKey.get(parent); if (p) visit(p, trail); }
    trail.delete(row.key);
    if (!done.has(row.key)) { done.add(row.key); out.push(row); }
  };
  for (const r of rows) visit(r, new Set());
  return out;
}
