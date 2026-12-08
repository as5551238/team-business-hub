/**
 * 今日看板（纯逻辑，不依赖 React）
 *
 * - 今日焦点：从我负责或参与、还没有完成的任务里挑出最多 3 条。先看是不是已经逾期或今天到期，
 *   再看优先级（紧急 > 高 > 中 > 低），再优先已经挂在目标或项目上的任务。
 *   用户通过「伙伴建议」加进来的任务记在本机的补充清单里，由 mergeFocusExtra 合并显示。
 * - 收进任何东西：把一句话变成今天到期、由我负责的任务，并尽量自动归位——
 *   某个目标或项目的名称（或描述）里有词出现在这句话里，就挂到它上面。
 * - 需要我回应：最近 30 天内 @ 到我的评论（我还没有回应过），加上别人发起、还没有人认领的求助。
 * - 收到的认可：存在通知里，见 interactions.ts。
 * - 与我相关：别人在我的任务或目标下的评论、别人对我负责的任务做过的更新、我收到或发出的认可，
 *   合在一起按时间倒序排列（见 buildRelatedStream）。
 *
 * 口径：已删除（deletedAt 有值）的事项不参与；「没有完成」= 状态既不是 done，也不是 cancelled。
 * 日期按 YYYY-MM-DD 比较；无法解析的时间按最早处理，不会抛错。
 */
import type { Activity, Comment, Goal, Member, Notification, Project, Task, TaskPriority } from '@/types';
import { helpContent, isClaimedHelpRequest, isClaimableHelpRequest, isHelpRequest, recognitionRole, taskPayloadBase, type AddTaskPayload, type UpdateTaskPayload } from './interactions';

export const FOCUS_LIMIT = 3;
/** 候选超过 3 条时的提醒 */
export const OVERLOAD_HINT = '今天的事超过 3 件了，专注更少，完成更多';

export const CAPTURE_TITLE_MAX = 60;
export const CAPTURE_SOURCES = ['手动', '微信', '邮件', '图片', '文档'] as const;
export type CaptureSource = (typeof CAPTURE_SOURCES)[number];
/** 收进来的任务，描述以「来源：」开头，后面跟来源 */
export const CAPTURE_SOURCE_PREFIX = '来源：';
/** 内容里出现这些词，优先级记为高，否则为中 */
export const URGENT_WORDS: readonly string[] = ['急', '今天', '尽快', '马上'];
/** 「最近收进」最多显示几条 */
export const RECENT_CAPTURE_LIMIT = 5;

/** 「需要我回应」只看最近这么多天内的评论 */
export const MENTION_WINDOW_DAYS = 30;

const DAY_MS = 86400000;

function timeOf(value: unknown): number {
  const t = typeof value === 'string' || typeof value === 'number' ? new Date(value).getTime() : NaN;
  return Number.isFinite(t) ? t : 0;
}

/** 日期时间取日期部分 YYYY-MM-DD；没有日期时为空字符串 */
function dayOf(value: string | null | undefined): string {
  return typeof value === 'string' ? value.slice(0, 10) : '';
}

// ── 今日焦点 ──

export type FocusDue = 'overdue' | 'today' | 'later';

export interface FocusItem {
  task: Task;
  due: FocusDue;
  /** 「为了：某目标 · 某项目」这一行；任务没有挂在目标或项目上（或挂的已删除）时为空字符串 */
  purpose: string;
  /** 这一条是不是用户通过「加入今日焦点」加进来的（记在本机的补充清单里，可以撤销） */
  pinned?: boolean;
}

const DUE_RANK: Record<FocusDue, number> = { overdue: 0, today: 1, later: 2 };
const PRIORITY_RANK: Record<TaskPriority, number> = { urgent: 0, high: 1, medium: 2, low: 3 };

function priorityRank(priority: TaskPriority | undefined): number {
  return PRIORITY_RANK[priority ?? 'medium'] ?? PRIORITY_RANK.medium;
}

/** 这条任务是不是由我负责或参与 */
export function isMyTask(task: Task, userId: string): boolean {
  return !!userId && (task.leaderId === userId || (task.supporterIds ?? []).includes(userId));
}

/** 还没有完成、也没有删除的任务 */
export function isOpenTask(task: Task): boolean {
  return !task.deletedAt && task.status !== 'done' && task.status !== 'cancelled';
}

/** 截止情况：已逾期 / 今天到期 / 以后（或没有截止日期） */
export function dueState(task: Pick<Task, 'dueDate'>, today: string): FocusDue {
  const due = dayOf(task.dueDate);
  if (!due) return 'later';
  return due < today ? 'overdue' : due === today ? 'today' : 'later';
}

function compareCandidates(a: Task, b: Task, today: string): number {
  const byDue = DUE_RANK[dueState(a, today)] - DUE_RANK[dueState(b, today)];
  if (byDue !== 0) return byDue;
  const byPriority = priorityRank(a.priority) - priorityRank(b.priority);
  if (byPriority !== 0) return byPriority;
  const aAttached = !!(a.goalId || a.projectId);
  const bAttached = !!(b.goalId || b.projectId);
  if (aAttached !== bAttached) return aAttached ? -1 : 1;
  // 同一档里：截止早的在前，创建早的在前
  const aDue = dayOf(a.dueDate);
  const bDue = dayOf(b.dueDate);
  if (aDue !== bDue) {
    if (!aDue) return 1;
    if (!bDue) return -1;
    return aDue < bDue ? -1 : 1;
  }
  const byCreated = timeOf(a.createdAt) - timeOf(b.createdAt);
  if (byCreated !== 0) return byCreated;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

/** 任务挂着的目标、项目的名称，目标在前。已经删除或名称为空的不列 */
export function homeNames(task: Pick<Task, 'goalId' | 'projectId'>, goals: Goal[] | undefined, projects: Project[] | undefined): string[] {
  const goal = task.goalId ? (goals ?? []).find(g => g && g.id === task.goalId && !g.deletedAt) : undefined;
  const project = task.projectId ? (projects ?? []).find(p => p && p.id === task.projectId && !p.deletedAt) : undefined;
  return [goal?.title, project?.title]
    .filter((title): title is string => typeof title === 'string' && title.trim() !== '');
}

/** 「为了：某目标 · 某项目」。任务没有挂在目标或项目上（或挂的已删除）时为空字符串 */
export function purposeText(task: Pick<Task, 'goalId' | 'projectId'>, goals: Goal[] | undefined, projects: Project[] | undefined): string {
  const names = homeNames(task, goals, projects);
  return names.length > 0 ? `为了：${names.join(' · ')}` : '';
}

/** 我所有还没有完成的任务，按「今天先做什么」排好序 */
export function focusCandidates(tasks: Task[] | undefined, goals: Goal[] | undefined, projects: Project[] | undefined, userId: string, today: string): FocusItem[] {
  if (!userId) return [];
  return (tasks ?? [])
    .filter((task): task is Task => !!task && isMyTask(task, userId) && isOpenTask(task))
    .sort((a, b) => compareCandidates(a, b, today))
    .map(task => ({ task, due: dueState(task, today), purpose: purposeText(task, goals, projects) }));
}

/** 今日焦点：排在前面的最多 3 条 */
export function pickFocus(tasks: Task[] | undefined, goals: Goal[] | undefined, projects: Project[] | undefined, userId: string, today: string): FocusItem[] {
  return focusCandidates(tasks, goals, projects, userId, today).slice(0, FOCUS_LIMIT);
}

/**
 * 今日焦点加上补充清单：先列自动挑出的前几条，再列用户通过「加入今日焦点」加进来的任务（按加入的先后）。
 * 补充的任务必须仍然是我负责或参与、还没有完成的（完成或删除后自动不再显示）；已经在前面列出的不重复。
 * 加进来的那几条 pinned 为 true，界面上给一个「撤销」。
 */
export function mergeFocusExtra(candidates: FocusItem[], extraIds: readonly string[] | undefined): FocusItem[] {
  const merged: FocusItem[] = candidates.slice(0, FOCUS_LIMIT).map(item => ({ ...item, pinned: false }));
  const shown = new Set(merged.map(item => item.task.id));
  for (const id of extraIds ?? []) {
    if (!id || shown.has(id)) continue;
    const item = candidates.find(candidate => candidate.task.id === id);
    if (!item) continue;
    shown.add(id);
    merged.push({ ...item, pinned: true });
  }
  return merged;
}

/** 在今日焦点里勾选完成：用现有的更新任务，把状态改为已完成 */
export function completeTaskAction(taskId: string): UpdateTaskPayload {
  return { id: taskId, updates: { status: 'done' } };
}

// ── 收进任何东西 ──

/** 内容里有「急、今天、尽快、马上」时优先级为高，否则为中 */
export function capturePriority(text: string): TaskPriority {
  return URGENT_WORDS.some(word => text.includes(word)) ? 'high' : 'medium';
}

/** 按字符数截断，不会把一个字符（例如表情）截成两半 */
function clip(text: string, max: number): string {
  return Array.from(text.trim()).slice(0, max).join('');
}

export interface CaptureHome {
  kind: 'goal' | 'project';
  id: string;
  title: string;
}

/**
 * 从名称或描述里取「词」：按标点、空格、数字与文字的边界切开。
 * 较长的中文词组（例如「供应商来料质量提升」）很少原样出现在一句话里，所以名称里再补上其中的 4 字片段。
 */
function wordsOf(text: string | undefined, addFragments: boolean): string[] {
  const words: string[] = [];
  for (const chunk of (text ?? '').split(/[^\p{L}\p{N}]+/u)) {
    if (chunk.length < 2) continue;
    words.push(chunk.toLowerCase());
    if (addFragments && chunk.length > 4 && /^[\u4e00-\u9fff]+$/.test(chunk)) {
      for (let i = 0; i + 4 <= chunk.length; i++) words.push(chunk.slice(i, i + 4).toLowerCase());
    }
  }
  return words;
}

/** text 里出现了这个目标或项目的多少内容：整个名称 > 名称里的词 > 描述里的词。没有出现为 0 */
function mentionScore(text: string, title: string | undefined, description: string | undefined): number {
  const full = (title ?? '').trim().toLowerCase();
  if (full.length >= 2 && text.includes(full)) return 3000 + full.length;
  let best = 0;
  for (const word of wordsOf(title, true)) {
    if (text.includes(word)) best = Math.max(best, 1000 + word.length);
  }
  for (const word of wordsOf(description, false)) {
    if (text.includes(word)) best = Math.max(best, word.length);
  }
  return best;
}

function canBeHome(item: Pick<Goal, 'status' | 'deletedAt' | 'title'>): boolean {
  if (!item || item.deletedAt) return false;
  if (item.status === 'done' || item.status === 'cancelled') return false;
  return typeof item.title === 'string' && item.title.trim() !== '';
}

/**
 * 自动归位：哪个目标或项目的名称（或描述）里的词出现在这句话里，就归到它上面。
 * 多个都对得上时，选对上得最多的那个（先比目标，再比项目，分数相同取先出现的）。
 * 已经完成、取消或删除的目标和项目不参与；都对不上时返回 null，由界面上显示「待归位」。
 */
export function suggestHome(text: string, goals: Goal[] | undefined, projects: Project[] | undefined): CaptureHome | null {
  const haystack = text.trim().toLowerCase();
  if (!haystack) return null;
  let best: CaptureHome | null = null;
  let bestScore = 0;
  const consider = (home: CaptureHome, title: string | undefined, description: string | undefined) => {
    const score = mentionScore(haystack, title, description);
    if (score > bestScore) {
      bestScore = score;
      best = home;
    }
  };
  for (const goal of goals ?? []) {
    if (goal && canBeHome(goal)) consider({ kind: 'goal', id: goal.id, title: goal.title }, goal.title, goal.description);
  }
  for (const project of projects ?? []) {
    if (project && canBeHome(project)) consider({ kind: 'project', id: project.id, title: project.title }, project.title, project.description);
  }
  return best;
}

export interface CaptureInput {
  text: string;
  source: CaptureSource;
  userId: string;
  /** YYYY-MM-DD */
  today: string;
  teamId: string;
}

export interface CaptureResult {
  payload: AddTaskPayload;
  /** 归到了哪里；没有归位时为 null */
  home: CaptureHome | null;
}

/**
 * 「收进 TBH」要创建的任务：标题是输入的内容（最多 60 个字），负责人是我，今天截止，
 * 来源记在描述里（「来源：微信」），能自动归位就挂到对应的目标或项目上。
 */
export function buildCapturePayload(input: CaptureInput, goals: Goal[] | undefined, projects: Project[] | undefined): CaptureResult {
  const text = input.text.trim();
  const home = suggestHome(text, goals, projects);
  const payload: AddTaskPayload = {
    ...taskPayloadBase({ title: clip(text, CAPTURE_TITLE_MAX), leaderId: input.userId, startDate: input.today, dueDate: input.today, teamId: input.teamId }),
    description: `${CAPTURE_SOURCE_PREFIX}${input.source}`,
    priority: capturePriority(text),
    goalId: home?.kind === 'goal' ? home.id : null,
    projectId: home?.kind === 'project' ? home.id : null,
  };
  return { payload, home };
}

/** 这条任务是从哪里收进来的（描述里「来源：」后面的文字）；不是从「收进任何东西」进来的任务返回 null */
export function captureSource(task: Pick<Task, 'description'> | null | undefined): string | null {
  const description = task?.description ?? '';
  if (!description.startsWith(CAPTURE_SOURCE_PREFIX)) return null;
  return description.slice(CAPTURE_SOURCE_PREFIX.length).split('\n')[0].trim() || null;
}

/** 收进来之后还没有归位（既没挂目标，也没挂项目） */
export function isPendingHome(task: Pick<Task, 'description' | 'goalId' | 'projectId'>): boolean {
  return captureSource(task) !== null && !task.goalId && !task.projectId;
}

/** 最近收进的任务：我负责的、还没有完成、也没有删除的，新的在前 */
export function recentCaptures(tasks: Task[] | undefined, userId: string): Task[] {
  if (!userId) return [];
  return (tasks ?? [])
    .filter((task): task is Task => !!task && task.leaderId === userId && isOpenTask(task) && captureSource(task) !== null)
    .sort((a, b) => timeOf(b.createdAt) - timeOf(a.createdAt))
    .slice(0, RECENT_CAPTURE_LIMIT);
}

// ── 需要我回应 ──

export type InboxKind = 'mention' | 'help';

export interface InboxEntry {
  /** 评论的 id，或求助任务的 id */
  id: string;
  kind: InboxKind;
  fromId: string;
  fromName: string;
  /** 评论原文，或求助的内容 */
  content: string;
  itemType: Comment['itemType'];
  itemId: string;
  createdAt: string;
  /** 求助对应的任务，认领时用；评论类为 null */
  taskId: string | null;
}

/**
 * 这条评论有没有 @ 到我：内容里有「@」加我的姓名或昵称，或者这条评论的提及名单里有我。
 * 姓名或昵称为空时不拿来比对（否则任何带「@」的评论都会算进来）。
 */
export function commentMentionsMe(comment: Pick<Comment, 'content' | 'mentionedMemberIds'>, me: Pick<Member, 'name' | 'nickname'> | null | undefined, userId: string): boolean {
  if (!userId) return false;
  const content = comment.content ?? '';
  const names = [me?.name, me?.nickname].filter((name): name is string => typeof name === 'string' && name.trim() !== '');
  if (names.some(name => content.includes(`@${name.trim()}`))) return true;
  return (comment.mentionedMemberIds ?? []).includes(userId);
}

/**
 * 需要我回应的事，新的在前：
 * ① 最近 30 天内，别人发的、@ 到我的评论，而且我在这条评论之后没有在同一条目下回复过；
 * ② 别人发起的、还没有人认领的求助。
 */
export function deriveInbox(comments: Comment[] | undefined, tasks: Task[] | undefined, members: Member[] | undefined, userId: string, now: Date = new Date()): InboxEntry[] {
  if (!userId) return [];
  const memberList = members ?? [];
  const me = memberList.find(m => m && m.id === userId);
  const nameOf = (memberId: string) => memberList.find(m => m && m.id === memberId)?.name?.trim() || '团队成员';
  const since = now.getTime() - MENTION_WINDOW_DAYS * DAY_MS;
  const commentList = (comments ?? []).filter(c => c && c.id);
  const entries: InboxEntry[] = [];

  for (const comment of commentList) {
    // 我自己发的评论不算；我在这条评论之后、同一条目下回复过，就算已经回应
    if (comment.memberId === userId) continue;
    if (!commentMentionsMe(comment, me, userId)) continue;
    const at = timeOf(comment.createdAt);
    if (at < since) continue;
    const replied = commentList.some(reply => reply !== comment && reply.memberId === userId && reply.itemId === comment.itemId && reply.itemType === comment.itemType && timeOf(reply.createdAt) > at);
    if (replied) continue;
    entries.push({
      id: comment.id,
      kind: 'mention',
      fromId: comment.memberId ?? '',
      fromName: comment.memberName?.trim() || nameOf(comment.memberId ?? ''),
      content: comment.content ?? '',
      itemType: comment.itemType,
      itemId: comment.itemId ?? '',
      createdAt: comment.createdAt ?? '',
      taskId: null,
    });
  }

  for (const task of tasks ?? []) {
    if (!task || task.leaderId === userId || !isClaimableHelpRequest(task)) continue;
    entries.push({
      id: task.id,
      kind: 'help',
      fromId: task.leaderId ?? '',
      fromName: nameOf(task.leaderId ?? ''),
      content: helpContent(task),
      itemType: 'task',
      itemId: task.id,
      createdAt: task.createdAt ?? '',
      taskId: task.id,
    });
  }

  return entries.sort((a, b) => timeOf(b.createdAt) - timeOf(a.createdAt));
}

// ── 与我相关 ──

/** 别人对我负责的任务做过的更新，只看最近这么多天 */
export const RELATED_UPDATE_DAYS = 7;
/** 「与我相关」一开始显示几条 */
export const RELATED_SHOW_LIMIT = 6;

export type RelatedKind = 'comment' | 'task-update' | 'recognition';

export interface RelatedItem {
  /** 唯一的标识：来源类型加来源记录的 id */
  id: string;
  kind: RelatedKind;
  /** 发生的时间（ISO 字符串）；没有记录时间时为空字符串 */
  at: string;
  /** 做这件事的成员 id；通知里没有记下对方 id 时为空字符串 */
  whoId: string;
  /** 谁做的 */
  who: string;
  /** 是不是当前用户自己做的（自己送出去的认可） */
  mine: boolean;
  /** 做了什么，例如「发表了评论」「添加了跟进记录」 */
  what: string;
  /** 针对哪类事项；认可没有关联的事项时为 null */
  itemType: 'goal' | 'project' | 'task' | null;
  itemId: string | null;
  /** 事项的名称；找不到事项时为空字符串 */
  itemTitle: string;
  /** 补充内容：评论原文、认可的说明等 */
  detail: string;
}

export interface RelatedData {
  comments?: Comment[] | null;
  tasks?: Task[] | null;
  goals?: Goal[] | null;
  projects?: Project[] | null;
  members?: Member[] | null;
  notifications?: Notification[] | null;
  activities?: Activity[] | null;
}

function rowsOf<T>(value: T[] | null | undefined): T[] {
  return Array.isArray(value) ? value.filter((x): x is T => x != null) : [];
}

function textOf(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

/** 时间字符串对应的时间戳。只有日期（YYYY-MM-DD）的值按本地日历日的零点算，不会被时区挪到前一天 */
function timeOfLocal(value: unknown): number {
  const plain = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(textOf(value));
  if (!plain) return timeOf(value);
  const t = new Date(Number(plain[1]), Number(plain[2]) - 1, Number(plain[3])).getTime();
  return Number.isFinite(t) ? t : 0;
}

/** 认可通知的内容格式见 interactions.ts 的 recognitionMessage */
const RECOGNITION_MESSAGE = /^认可 · (.+?)：(.+?) —— ([^：（]+)(?:（关于(.+?)）)?(?:：([\s\S]*))?$/;

/** 从认可通知的内容里取出各类文字；内容不是这个格式时返回 null */
function parseRecognition(message: string): { type: string; recipientName: string; senderName: string; contextTitle: string; note: string } | null {
  const match = RECOGNITION_MESSAGE.exec(message);
  if (!match) return null;
  return {
    type: match[1].trim(),
    recipientName: match[2].trim(),
    senderName: match[3].trim(),
    contextTitle: (match[4] ?? '').trim(),
    note: (match[5] ?? '').trim(),
  };
}

/** 操作日志里「做了什么」。日志自带的说明（details）与它相同时不再重复显示 */
function activityText(activity: Pick<Activity, 'action' | 'details'>): { what: string; detail: string } {
  const details = textOf(activity.details);
  if (activity.action === '创建') return { what: '创建了任务并交给你负责', detail: details === '创建' ? '' : details };
  if (activity.action === 'done' || details.includes('已完成')) return { what: '把任务标记为已完成', detail: '' };
  return { what: '更新了任务', detail: details };
}

/**
 * 「与我相关」：三类内容合在一起，新的在前。每一条都写明谁、做了什么、针对哪条事项、什么时候。
 *
 * ① 别人在我的任务或目标（我负责或参与的）下发表的评论。我自己发的评论不算。
 * ② 别人对我负责的任务做过的、最近 7 天的更新。系统只记录得下这几类，所以只列这几类：
 *    - 操作日志里有名有姓的记录（例如别人创建了任务并交给你负责、把任务标记为已完成）；
 *    - 别人添加的跟进记录、别人上传的附件；
 *    - 我发起的求助被别人认领（时间取这条任务最近一次更新的时间）。
 *    别人只改了任务的状态、截止日期这类字段时，系统不记录是谁改的，这类更新识别不出来，不会列在这里。
 *    「sync_overwrite」日志记的是本机的当前用户而不是真正修改的人，不采用。
 * ③ 我收到的和自己送出的认可（存在通知里，见 interactions.ts）。
 *
 * 已经删除的任务、目标下的内容不列。时间无法识别、或者晚于当前时间的记录不参与第 ② 类的时间判断。
 */
export function buildRelatedStream(data: RelatedData | null | undefined, userId: string, now: Date = new Date()): RelatedItem[] {
  if (!userId) return [];
  const source: RelatedData = data ?? {};
  const members = rowsOf(source.members);
  const nameOf = (id: unknown) => (typeof id === 'string' && id ? textOf(members.find(member => member.id === id)?.name) : '') || '团队成员';
  const until = now.getTime();
  const since = until - RELATED_UPDATE_DAYS * DAY_MS;
  const inWindow = (ms: number) => ms > 0 && ms >= since && ms <= until;
  // 我负责或参与的（任务、目标都按负责人和参与人判断）
  const involvesMe = (item: { leaderId?: string | null; supporterIds?: string[] | null }) =>
    item.leaderId === userId || rowsOf(item.supporterIds).includes(userId);

  const tasks = rowsOf(source.tasks).filter(task => task.id);
  const goals = rowsOf(source.goals).filter(goal => goal.id);
  const projects = rowsOf(source.projects).filter(project => project.id);
  const taskById = new Map(tasks.map(task => [task.id, task]));
  const goalById = new Map(goals.map(goal => [goal.id, goal]));
  const items: RelatedItem[] = [];

  // ① 评论
  for (const comment of rowsOf(source.comments)) {
    if (!comment.id || comment.memberId === userId) continue;
    if (comment.itemType !== 'task' && comment.itemType !== 'goal') continue;
    const item = comment.itemType === 'task' ? taskById.get(comment.itemId) : goalById.get(comment.itemId);
    if (!item || item.deletedAt || !involvesMe(item)) continue;
    items.push({
      id: `comment:${comment.id}`,
      kind: 'comment',
      at: comment.createdAt ?? '',
      whoId: comment.memberId ?? '',
      who: textOf(comment.memberName) || nameOf(comment.memberId),
      mine: false,
      what: '发表了评论',
      itemType: comment.itemType,
      itemId: item.id,
      itemTitle: textOf(item.title),
      detail: comment.content ?? '',
    });
  }

  // ② 别人对我负责的任务做过的更新
  const activities = rowsOf(source.activities);
  for (const task of tasks) {
    if (task.deletedAt || task.leaderId !== userId) continue;
    const base = { kind: 'task-update' as const, itemType: 'task' as const, itemId: task.id, itemTitle: textOf(task.title), mine: false };

    activities.forEach((activity, index) => {
      if (!activity || activity.targetId !== task.id || !activity.memberId || activity.memberId === userId) return;
      // 操作日志里的类型可能是英文（同步回来的），也可能是中文（本机写入时用的）
      const targetType = String(activity.targetType ?? '');
      if (targetType !== 'task' && targetType !== '任务') return;
      if (activity.action === 'sync_overwrite') return;
      if (!inWindow(timeOf(activity.createdAt))) return;
      const { what, detail } = activityText(activity);
      items.push({ ...base, id: `activity:${activity.id || index}`, at: activity.createdAt ?? '', whoId: activity.memberId, who: nameOf(activity.memberId), what, detail });
    });

    for (const record of rowsOf(task.trackingRecords)) {
      if (!record.id || !record.recordedBy || record.recordedBy === userId) continue;
      if (!inWindow(timeOf(record.createdAt) || timeOfLocal(record.date))) continue;
      items.push({
        ...base,
        id: `tracking:${record.id}`,
        at: record.createdAt ?? '',
        whoId: record.recordedBy,
        who: nameOf(record.recordedBy),
        what: '添加了跟进记录',
        detail: [textOf(record.content), textOf(record.result)].filter(Boolean).join(' · '),
      });
    }

    for (const file of rowsOf(task.attachments)) {
      if (!file.id || !file.uploadedBy || file.uploadedBy === userId) continue;
      if (!inWindow(timeOf(file.uploadedAt))) continue;
      items.push({
        ...base,
        id: `attachment:${file.id}`,
        at: file.uploadedAt ?? '',
        whoId: file.uploadedBy,
        who: nameOf(file.uploadedBy),
        what: '上传了附件',
        detail: textOf(file.name),
      });
    }

    if (isHelpRequest(task) && isClaimedHelpRequest(task)) {
      const claimers = rowsOf(task.supporterIds).filter(id => id && id !== userId);
      if (claimers.length > 0 && inWindow(timeOf(task.updatedAt))) {
        items.push({
          ...base,
          id: `claim:${task.id}`,
          at: task.updatedAt ?? '',
          whoId: claimers[0],
          who: claimers.map(nameOf).join('、'),
          what: '认领了你发起的求助',
          detail: '',
        });
      }
    }
  }

  // ③ 认可：一份认可在通知里有两条，发给对方的那条是「收到的」，留给送出的人的那条是「送出的」
  for (const notification of rowsOf(source.notifications)) {
    if (!notification.id) continue;
    const role = recognitionRole(notification);
    if (!role || notification.memberId !== userId) continue;
    const received = role === 'received';
    const parts = parseRecognition(notification.message ?? '');
    // 认可所关于的项目或目标：先看通知指向的事项，再按内容里写的事项名称找
    let context: { type: 'goal' | 'project'; id: string; title: string } | null = null;
    const relatedId = notification.relatedId ?? '';
    const relatedType = notification.relatedType;
    if (relatedId && (relatedType === 'goal' || relatedType === 'project')) {
      const item = relatedType === 'goal' ? goalById.get(relatedId) : projects.find(project => project.id === relatedId);
      if (item && !item.deletedAt) context = { type: relatedType, id: item.id, title: textOf(item.title) };
    }
    if (!context && parts?.contextTitle) {
      const goal = goals.find(row => !row.deletedAt && textOf(row.title) === parts.contextTitle);
      const project = goal ? undefined : projects.find(row => !row.deletedAt && textOf(row.title) === parts.contextTitle);
      if (goal) context = { type: 'goal', id: goal.id, title: textOf(goal.title) };
      else if (project) context = { type: 'project', id: project.id, title: textOf(project.title) };
    }
    items.push({
      id: `recognition:${notification.id}`,
      kind: 'recognition',
      at: notification.createdAt ?? '',
      // 通知里没有记下对方的 id
      whoId: received ? '' : userId,
      who: received ? (parts?.senderName || '团队成员') : nameOf(userId),
      mine: !received,
      what: received ? '送给你一份认可' : `认可了 ${parts?.recipientName || '团队成员'}`,
      itemType: context?.type ?? null,
      itemId: context?.id ?? null,
      itemTitle: context?.title ?? '',
      detail: [parts?.type, parts?.note].filter(Boolean).join('：'),
    });
  }

  // 新的排在前面；时间相同或缺失的保持原来的先后
  return items.sort((a, b) => timeOf(b.at) - timeOf(a.at));
}
