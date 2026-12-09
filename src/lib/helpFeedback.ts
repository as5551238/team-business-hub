/**
 * 「帮助与更新说明」里的反馈（只放规则和数据，不依赖界面）
 *
 * - 提交的反馈保存在本机（只在这台设备上保存），页面显示「已收到 N 条反馈」，N 是这台设备上提交过的条数
 * - 同时给团队里的管理员各发一条应用内通知（与现有的通知用同一个动作），通知里带有反馈原文，
 *   管理员在通知里查看。提交人本人是管理员时不再给自己发。
 * - 不新增数据表：通知用的是现有的通知数据，本机的记录只在本人设备上
 */
import type { Member, Notification } from '@/types';

export const HELP_FEEDBACK_KEY = 'tbh-help-feedback';
/** 单条反馈最多多少字 */
export const HELP_FEEDBACK_MAX_LENGTH = 500;
/** 通知里最多带多少字（超出部分用省略号表示，完整内容以提交人设备上的记录为准） */
export const FEEDBACK_NOTICE_MAX_LENGTH = 200;
/** 本机最多保存多少条 */
const HELP_FEEDBACK_KEEP = 100;

/** 给管理员的通知（反馈通知）的编号前缀 */
export const FEEDBACK_NOTICE_ID_PREFIX = 'nfb_';

export interface HelpFeedbackRecord {
  id: string;
  /** 反馈的原文（已去掉首尾空格） */
  text: string;
  /** 提交时间 */
  createdAt: string;
}

export type StorageLike = Pick<Storage, 'getItem' | 'setItem'>;

/** 给管理员的通知（与 ADD_NOTIFICATION 的内容一致） */
export type FeedbackNotification = Omit<Notification, 'read'> & { read?: boolean };

/**
 * 这条通知是不是「成员提交的使用反馈」。反馈通知没有关联事项：在通知列表里点一下只标记为已读，不跳转页面。
 * 其他通知（包括同样没有关联事项的同步失败、管理员查看记录等）点击后与原来一样处理。
 */
export function isHelpFeedbackNotice(notice: Pick<Notification, 'id'>): boolean {
  return notice.id.startsWith(FEEDBACK_NOTICE_ID_PREFIX);
}

function safeStorage(): StorageLike | null {
  try {
    return typeof localStorage !== 'undefined' ? localStorage : null;
  } catch {
    return null; // 隐私模式等情况下访问存储会报错
  }
}

/** 本机保存的反馈，新的在前；读不出来或内容不全的条目直接忽略 */
export function loadHelpFeedback(storage: StorageLike | null = safeStorage()): HelpFeedbackRecord[] {
  if (!storage) return [];
  try {
    const raw = storage.getItem(HELP_FEEDBACK_KEY);
    const list: unknown = raw ? JSON.parse(raw) : [];
    if (!Array.isArray(list)) return [];
    const out: HelpFeedbackRecord[] = [];
    for (const item of list) {
      if (!item || typeof item !== 'object') continue;
      const rec = item as Record<string, unknown>;
      if (typeof rec.id !== 'string' || typeof rec.text !== 'string' || !rec.text.trim()) continue;
      out.push({ id: rec.id, text: rec.text, createdAt: typeof rec.createdAt === 'string' ? rec.createdAt : '' });
    }
    return out;
  } catch {
    return [];
  }
}

export type HelpFeedbackResult =
  | { ok: true; record: HelpFeedbackRecord; total: number }
  | { ok: false; problem: string };

/**
 * 提交一条反馈：先检查内容，再保存到本机。返回保存的记录和本机累计的条数。
 * 存储不可用时反馈仍然算提交成功（通知照发），只是这台设备上的累计条数不会保留。
 */
export function submitHelpFeedback(
  text: string,
  opts: { storage?: StorageLike | null; now?: Date; id?: string } = {},
): HelpFeedbackResult {
  const content = text.trim();
  if (!content) return { ok: false, problem: '请先写下遇到的问题或建议' };
  if (content.length > HELP_FEEDBACK_MAX_LENGTH) {
    return { ok: false, problem: `反馈最多 ${HELP_FEEDBACK_MAX_LENGTH} 字，现在有 ${content.length} 字，请精简后再提交` };
  }
  const now = opts.now ?? new Date();
  const record: HelpFeedbackRecord = {
    id: opts.id ?? `${now.getTime().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
    text: content,
    createdAt: now.toISOString(),
  };
  const storage = opts.storage === undefined ? safeStorage() : opts.storage;
  const next = [record, ...loadHelpFeedback(storage)].slice(0, HELP_FEEDBACK_KEEP);
  if (storage) {
    try { storage.setItem(HELP_FEEDBACK_KEY, JSON.stringify(next)); } catch { /* 存储不可用：本次仍然算提交成功 */ }
  }
  return { ok: true, record, total: next.length };
}

/** 应该收到反馈通知的管理员：团队里在用的管理员，不含提交人本人 */
export function feedbackAdminTargets(
  members: ReadonlyArray<Pick<Member, 'id' | 'role' | 'status'>>,
  submitterId: string | null | undefined,
): Array<Pick<Member, 'id' | 'role' | 'status'>> {
  return members.filter(m => m.role === 'admin' && m.status === 'active' && m.id !== submitterId);
}

/**
 * 给团队里的管理员生成反馈通知，每位管理员一条。
 * 类型用现有的「assigned」（与「有一条求助转给你」相同：需要这位管理员查看的事项），
 * 不新增通知类型；关联类型用「note」，与现有的成员间通知一致，点击后不会打开别的事项。
 */
export function feedbackNotifications(
  record: HelpFeedbackRecord,
  members: ReadonlyArray<Pick<Member, 'id' | 'role' | 'status'>>,
  submitter: { id?: string | null; name?: string | null },
): FeedbackNotification[] {
  const who = submitter.name?.trim() || '有成员';
  const shown = record.text.length > FEEDBACK_NOTICE_MAX_LENGTH
    ? `${record.text.slice(0, FEEDBACK_NOTICE_MAX_LENGTH)}…`
    : record.text;
  return feedbackAdminTargets(members, submitter.id).map(admin => ({
    // 编号里带上管理员的编号：通知按编号去重，几位管理员不能共用同一个编号。前缀用来识别这类通知（见 isHelpFeedbackNotice）
    id: `${FEEDBACK_NOTICE_ID_PREFIX}${record.id}_${admin.id}`,
    type: 'assigned',
    title: '收到一条使用反馈',
    message: `${who} 在「帮助与更新说明」里提交了反馈：${shown}`,
    relatedId: '',
    relatedType: 'note',
    memberId: admin.id,
    read: false,
    createdAt: record.createdAt,
  }));
}
