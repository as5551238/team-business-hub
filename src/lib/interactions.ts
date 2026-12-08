/**
 * 求助与认可（纯逻辑，不依赖 React）
 *
 * 不新增数据库表，只用已有的、会同步到云端的实体：
 * - 求助 = 一条任务（ADD_TASK）。标题以「求助：」开头，负责人是发起人，未完成，7 天后截止，
 *   tags 里带「求助」。认领（UPDATE_TASK）= 把认领人加进参与人 supporterIds，标题前缀改成「已认领·求助：」。
 * - 认可 = 两条站内通知（ADD_NOTIFICATION）：一条发给对方，一条留给送出认可的人自己。
 *   认可靠内容前缀「认可 · 」识别，再按通知 id 前缀区分「收到的」（nrcv_）和「自己送出的」（nrcs_）。
 *   不靠通知类型识别：本地类型写云端时会被映射，同步回来后可能已经不是原来的值。
 *
 * 通知类型只用 assigned：它在本地类型定义（src/types）和云端白名单
 * （src/store/supabase.ts 的 DB_NOTIFICATION_TYPES）里都合法，同步回来仍然是 assigned。
 */
import type { Notification, Task } from '@/types';
import type { Action } from '@/store/types';

export type AddTaskPayload = Extract<Action, { type: 'ADD_TASK' }>['payload'];
export type UpdateTaskPayload = Extract<Action, { type: 'UPDATE_TASK' }>['payload'];
export type AddNotificationPayload = Extract<Action, { type: 'ADD_NOTIFICATION' }>['payload'];

const DAY_MS = 86400000;

// ── 日期 ──

const two = (n: number) => String(n).padStart(2, '0');

/** 本地日历日 YYYY-MM-DD。按本地时间取值：toISOString() 在北京时间早上 8 点前会算成前一天 */
export function dayKey(date: Date = new Date()): string {
  return `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`;
}

/** 在 YYYY-MM-DD 上加减天数；格式不是 YYYY-MM-DD 时原样返回 */
export function addDays(day: string, days: number): string {
  const m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(day);
  if (!m) return day;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]) + days));
  return `${d.getUTCFullYear()}-${two(d.getUTCMonth() + 1)}-${two(d.getUTCDate())}`;
}

function timeOf(value: unknown): number {
  const t = typeof value === 'string' || typeof value === 'number' ? new Date(value).getTime() : NaN;
  return Number.isFinite(t) ? t : 0;
}

/** 新的排在前面；时间相同或缺失时保持原来的先后 */
function byNewest(a: { createdAt?: string }, b: { createdAt?: string }): number {
  return timeOf(b.createdAt) - timeOf(a.createdAt);
}

// ── 新建任务的公共字段 ──

/**
 * 一条新任务的公共字段。今日看板的「收进」和「发起求助」都从它出发，只改标题等个别字段。
 * teamId 传空字符串时，store 会改用当前所在的团队。
 */
export function taskPayloadBase(input: { title: string; leaderId: string; startDate: string; dueDate: string; teamId: string }): AddTaskPayload {
  return {
    title: input.title,
    description: '',
    status: 'todo',
    priority: 'medium',
    leaderId: input.leaderId,
    supporterIds: [],
    tags: [],
    category: '',
    parentId: null,
    goalId: null,
    projectId: null,
    appType: 'personal',
    discussionThreadId: null,
    summary: '',
    startDate: input.startDate,
    dueDate: input.dueDate,
    reminderDate: null,
    completedAt: null,
    sprintId: null,
    subtasks: [],
    attachments: [],
    trackingRecords: [],
    repeatCycle: 'none',
    blockedBy: [],
    teamId: input.teamId,
  };
}

// ── 求助 ──

export const HELP_PREFIX = '求助：';
export const HELP_CLAIMED_PREFIX = '已认领·求助：';
/** 任务 tags 里的标记，方便在任务中心按标签筛出求助 */
export const HELP_TAG = '求助';
/** 求助几天没人认领就算过期 */
export const HELP_DUE_DAYS = 7;
export const HELP_CONTENT_MAX = 60;

/** 是不是一条求助（不管有没有被认领）。认领后标题前缀会变，所以两种前缀都算 */
export function isHelpRequest(task: Pick<Task, 'title'> | null | undefined): boolean {
  const title = task?.title ?? '';
  return title.startsWith(HELP_PREFIX) || title.startsWith(HELP_CLAIMED_PREFIX);
}

/** 已经有人认领：标题已改成「已认领」，或者参与人里已经有人 */
export function isClaimedHelpRequest(task: Pick<Task, 'title' | 'supporterIds'>): boolean {
  return (task.title ?? '').startsWith(HELP_CLAIMED_PREFIX) || (task.supporterIds ?? []).length > 0;
}

/** 还在等人认领的求助：是求助、没有删除、没有完成或取消、还没有人认领 */
export function isClaimableHelpRequest(task: Task): boolean {
  if (!isHelpRequest(task)) return false;
  if (task.deletedAt) return false;
  if (task.status === 'done' || task.status === 'cancelled') return false;
  return !isClaimedHelpRequest(task);
}

/** 求助的内容 = 去掉标题前缀后的文字 */
export function helpContent(task: Pick<Task, 'title'>): string {
  const title = task.title ?? '';
  if (title.startsWith(HELP_CLAIMED_PREFIX)) return title.slice(HELP_CLAIMED_PREFIX.length);
  if (title.startsWith(HELP_PREFIX)) return title.slice(HELP_PREFIX.length);
  return title;
}

/** 所有还在等人认领的求助，新的在前 */
export function openHelpRequests(tasks: Task[] | undefined): Task[] {
  return (tasks ?? []).filter(task => task && isClaimableHelpRequest(task)).sort(byNewest);
}

/** 发起一条求助：负责人是发起人，7 天后截止，未完成 */
export function createHelpRequestPayload(input: { content: string; requesterId: string; today: string; teamId: string }): AddTaskPayload {
  const content = Array.from(input.content.trim()).slice(0, HELP_CONTENT_MAX).join('');
  return {
    ...taskPayloadBase({ title: `${HELP_PREFIX}${content}`, leaderId: input.requesterId, startDate: input.today, dueDate: addDays(input.today, HELP_DUE_DAYS), teamId: input.teamId }),
    tags: [HELP_TAG],
  };
}

/**
 * 认领一条求助：把认领人加进参与人（已经在里面就不重复加），
 * 并把标题开头的「求助：」换成「已认领·求助：」（例如「求助：核对报价」→「已认领·求助：核对报价」）。
 */
export function claimHelpRequest(task: Task, claimerId: string): UpdateTaskPayload {
  const title = task.title ?? '';
  return {
    id: task.id,
    updates: {
      supporterIds: Array.from(new Set([...(task.supporterIds ?? []), claimerId])),
      title: title.startsWith(HELP_CLAIMED_PREFIX) ? title : `${HELP_CLAIMED_PREFIX}${helpContent(task)}`,
    },
  };
}

// ── 认可 ──

/** 认可内容的开头。「收到的认可」= 我收到的、内容以此开头的通知 */
export const RECOGNITION_PREFIX = '认可 · ';
export const RECOGNITION_TYPES = ['帮了大忙', '很专业', '谢谢'] as const;
export type RecognitionType = (typeof RECOGNITION_TYPES)[number];
/** 「本周的认可」统计最近几天 */
export const RECOGNITION_WINDOW_DAYS = 7;

/** 通知 id 前缀：nrcv_ = 这条认可是发给我的；nrcs_ = 这条认可是我送给别人的（留给自己的那一份） */
const RECEIVED_ID_PREFIX = 'nrcv_';
const SENT_ID_PREFIX = 'nrcs_';

/** 通知类型。取值理由见文件开头 */
const RECOGNITION_NOTIFICATION_TYPE: Notification['type'] = 'assigned';

export interface RecognitionContext {
  type: 'project' | 'goal';
  id: string;
  title: string;
}

export interface RecognitionInput {
  recipientId: string;
  recipientName: string;
  senderId: string;
  senderName: string;
  type: RecognitionType;
  /** 一句话说明，可以不填 */
  note?: string;
  /** 关于哪个项目或目标，可以不填 */
  context?: RecognitionContext | null;
  /** 送出那天的本地日期 YYYY-MM-DD，用来生成通知 id */
  today: string;
  createdAt: string;
}

export type RecognitionRole = 'received' | 'sent';

/** 同一份文字的 32 位哈希，用来生成稳定的通知 id */
function hashKey(text: string): string {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(36);
}

/** 认可的内容，例如「认可 · 帮了大忙：张三 —— 李四（关于供应商审核项目）：帮我及时改好了报告」 */
export function recognitionMessage(input: Pick<RecognitionInput, 'type' | 'recipientName' | 'senderName' | 'note' | 'context'>): string {
  const head = `${RECOGNITION_PREFIX}${input.type}：${input.recipientName.trim()} —— ${input.senderName.trim()}`;
  const about = input.context ? `（关于${input.context.title}）` : '';
  const note = (input.note ?? '').trim();
  return note ? `${head}${about}：${note}` : `${head}${about}`;
}

/**
 * 生成一条认可对应两条通知：第一条发给对方，第二条留给送出的人自己。
 * 同一个人、同一天、送给同一个人、同样的一句话只记一条（通知 id 由这些内容决定），
 * 所以连点两次或在另一台设备上再点一次，都不会让对方收到两份。
 * 给自己送认可没有意义，返回空数组。
 */
export function buildRecognitionNotifications(input: RecognitionInput): AddNotificationPayload[] {
  const { recipientId, senderId, recipientName, senderName } = input;
  if (!recipientId || !senderId || recipientId === senderId) return [];

  const context = input.context && input.context.id ? input.context : null;
  const key = hashKey([senderId, recipientId, input.type, context ? `${context.type}:${context.id}` : '', (input.note ?? '').trim()].join('|'));
  // 两条通知共有的部分。relatedId / relatedType 指向认可所关于的项目或目标，点开通知就能直接看到它
  const shared: Omit<AddNotificationPayload, 'id' | 'title' | 'memberId'> = {
    type: RECOGNITION_NOTIFICATION_TYPE,
    message: recognitionMessage(input),
    relatedId: context?.id ?? '',
    relatedType: context?.type ?? 'task',
    read: false,
    createdAt: input.createdAt,
  };
  return [
    { ...shared, id: `${RECEIVED_ID_PREFIX}${input.today}_${key}`, title: `${senderName.trim()} 送你一份认可`, memberId: recipientId },
    { ...shared, id: `${SENT_ID_PREFIX}${input.today}_${key}`, title: `你送给 ${recipientName.trim()} 一份认可`, memberId: senderId },
  ];
}

/** 内容是不是一条认可 */
export function isRecognition(n: Pick<Notification, 'title' | 'message'> | null | undefined): boolean {
  return (n?.message ?? '').startsWith(RECOGNITION_PREFIX) || (n?.title ?? '').startsWith(RECOGNITION_PREFIX);
}

/**
 * 这条认可是我收到的，还是我送出去的。按通知 id 的前缀区分。
 * 内容是认可、但 id 不是约定格式（例如从别处导入的数据）时，按「收到的」处理，不会漏掉别人送我的认可。
 */
export function recognitionRole(n: Pick<Notification, 'id' | 'title' | 'message'>): RecognitionRole | null {
  if (!isRecognition(n)) return null;
  const id = typeof n.id === 'string' ? n.id : '';
  return id.startsWith(SENT_ID_PREFIX) ? 'sent' : 'received';
}

/** 我收到的认可，新的在前。自己送出去时留给自己的那一份不算 */
export function receivedRecognitions(notifications: Notification[] | undefined, userId: string | undefined): Notification[] {
  if (!userId) return [];
  return (notifications ?? []).filter(n => n && n.memberId === userId && recognitionRole(n) === 'received').sort(byNewest);
}

/** 最近几天里团队里送出的认可，新的在前。每份认可只出现一次（只数发给对方的那一条） */
export function recentRecognitions(notifications: Notification[] | undefined, now: Date, days: number = RECOGNITION_WINDOW_DAYS): Notification[] {
  const until = now.getTime();
  const since = until - days * DAY_MS;
  return (notifications ?? [])
    .filter(n => {
      if (!n || recognitionRole(n) !== 'received') return false;
      const at = timeOf(n.createdAt);
      return at >= since && at <= until;
    })
    .sort(byNewest);
}
