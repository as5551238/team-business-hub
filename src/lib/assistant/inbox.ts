/**
 * TBH 助手层 · 外部信息连接
 *
 * 外部信息（聊天消息、照片、会议纪要、邮件）先进入「待处理清单」，
 * 由规则判断建议怎样处理（转为任务 / 存为笔记 / 提取待办 / 设提醒），并建议关联到哪个业务。
 * 所有处理都由本人确认后才执行。
 *
 * 真实渠道的自动接通需要企业账号的管理员授权；这里同时提供本人主动导入的方式。
 */
import { loadJSON, saveJSON, uid } from './core';
import { hasPersonalDataOwner, loadPersonalJSON, savePersonalJSON } from './personal';

export type InboxSource = 'im' | 'photo' | 'minutes' | 'email' | 'share' | 'file';
export const SOURCE_LABEL: Record<InboxSource, string> = { im: '企业微信 / 钉钉 / 飞书', photo: '手机相册', minutes: '会议纪要', email: '邮件', share: '分享', file: '文件导入' };

export type SuggestAction = 'task' | 'note' | 'todos' | 'reminder';
export interface Suggestion { action: SuggestAction; goalId: string | null; goalName: string | null; reason: string; todos?: string[] }
export interface InboxItem { id: string; source: InboxSource; title: string; text: string; receivedAt: string; done: boolean; suggestion: Suggestion; category?: string; personal?: boolean }

export interface GoalForMatch { id: string; name: string; category?: string }

/** 从一段文字里提取「谁负责什么」式的待办句 */
export function extractTodos(text: string): string[] {
  return text.split(/[\n。；;]/).map(s => s.trim()).filter(s => /(@[\w\u4e00-\u9fa5]{1,6}|负责|需要|请|待办|行动项|完成|跟进)/.test(s) && s.length >= 4 && s.length <= 80).slice(0, 6);
}

/** 按业务名称在文字中的出现情况，找到最相关的业务 */
export function matchGoal(text: string, goals: GoalForMatch[]): GoalForMatch | null {
  let best: GoalForMatch | null = null; let bestScore = 0;
  for (const g of goals) {
    const tokens = g.name.split(/[\s·，,、/]+/).filter(t => t.length >= 2);
    let score = 0;
    for (const t of tokens) if (text.includes(t)) score += t.length;
    if (score > bestScore) { best = g; bestScore = score; }
  }
  return best;
}

/** 建议怎样处理这条信息 */
export function suggestAction(text: string, goals: GoalForMatch[] = []): Suggestion {
  const goal = matchGoal(text, goals);
  const base = { goalId: goal?.id ?? null, goalName: goal?.name ?? null };
  if (/(会议|纪要|讨论|决议|会议记录)/.test(text)) {
    const todos = extractTodos(text);
    if (todos.length) return { ...base, action: 'todos', reason: `这是会议内容，其中 ${todos.length} 句像是要办的事`, todos };
    return { ...base, action: 'note', reason: '这是会议内容，适合存为笔记' };
  }
  if (/(调整|推迟|改期|延期|改为|变更|通知[:：]?)/.test(text)) return { ...base, action: 'reminder', reason: '内容涉及时间或安排的变化，建议设提醒' };
  if (/(请|需要|安排|要求|确认|截止|之前完成|待办|负责)/.test(text)) return { ...base, action: 'task', reason: '内容里有需要你去做或确认的事' };
  return { ...base, action: 'note', reason: '这是一条参考信息，适合存为笔记' };
}

export function makeInboxItem(source: InboxSource, title: string, text: string, goals: GoalForMatch[] = [], now: Date = new Date(), extra: { category?: string; personal?: boolean } = {}): InboxItem {
  return { id: uid('inbox'), source, title: title.slice(0, 80) || SOURCE_LABEL[source], text: text.slice(0, 4000), receivedAt: now.toISOString(), done: false, suggestion: suggestAction(text, goals), ...extra };
}

/**
 * 待处理清单按成员分开保存（tbh-inbox:成员编号），换账号后读到的是另一份，互相看不到。
 * 以前这份清单固定保存在 tbh-inbox，同一台电脑上的所有账号共用：下一位登录的人能看到上一位导入的邮件、会议纪要等。
 * 旧位置的数据原样保留，不删除也不改动：更新后第一位读取这份清单的成员，会把旧数据复制一份到自己的清单（按编号去重，只复制这一次），
 * 之后登录的其他成员不会再拿到这批旧数据。
 * 没有登录人时只放在内存里，不写入本机。
 */
const INBOX_KEY = 'tbh-inbox';
/** 记录「旧位置的数据已经复制给某位成员」；这份记录不分账号，保证只复制一次 */
const INBOX_LEGACY_COPIED_KEY = 'tbh-inbox-legacy-copied';

/** 逐条校验：缺少关键字段的条目忽略；没有处理建议的按内容重新生成 */
function normalizeInbox(v: unknown): InboxItem[] {
  if (!Array.isArray(v)) return [];
  return v.filter(x => !!x && typeof x.id === 'string' && typeof x.title === 'string' && typeof x.text === 'string').map(x => {
    const source: InboxSource = SOURCE_LABEL[x.source as InboxSource] ? x.source : 'file';
    return { ...x, source, receivedAt: typeof x.receivedAt === 'string' ? x.receivedAt : '', done: x.done === true, suggestion: x.suggestion && typeof x.suggestion === 'object' && typeof x.suggestion.action === 'string' ? x.suggestion : suggestAction(x.text) };
  });
}

/** 把旧位置（不分账号）的数据复制一份给当前登录人，只做一次；旧位置的数据保持原样 */
function migrateLegacyInbox(): void {
  if (!hasPersonalDataOwner() || loadJSON<boolean>(INBOX_LEGACY_COPIED_KEY, false) === true) return;
  const mine = normalizeInbox(loadPersonalJSON<unknown>(INBOX_KEY, []));
  const seen = new Set(mine.map(x => x.id));
  const merged = [...mine, ...normalizeInbox(loadJSON<unknown>(INBOX_KEY, [])).filter(x => !seen.has(x.id))].slice(0, 200);
  savePersonalJSON(INBOX_KEY, merged);
  // 确认确实写进去了才做标记；没有写进去（例如本机存储空间已满）时，下次读取再试
  if (normalizeInbox(loadPersonalJSON<unknown>(INBOX_KEY, [])).length === merged.length) saveJSON(INBOX_LEGACY_COPIED_KEY, true);
}

export function loadInbox(): InboxItem[] {
  migrateLegacyInbox();
  return normalizeInbox(loadPersonalJSON<unknown>(INBOX_KEY, []));
}
export function saveInbox(list: InboxItem[]): void { savePersonalJSON(INBOX_KEY, list.slice(0, 200)); }
export function addInboxItem(item: InboxItem): InboxItem[] { const list = [item, ...loadInbox()]; saveInbox(list); return list; }
export function markInboxDone(id: string): InboxItem[] { const list = loadInbox().map(x => x.id === id ? { ...x, done: true } : x); saveInbox(list); return list; }
export function removeInboxItem(id: string): InboxItem[] { const list = loadInbox().filter(x => x.id !== id); saveInbox(list); return list; }

/* ================= 渠道与授权 ================= */
export interface ChannelSetting { k: string; on: boolean; personal: boolean; scope: string; note?: string; locked?: boolean }
export const DEFAULT_CHANNELS: ChannelSetting[] = [
  { k: '企业微信 / 钉钉 / 飞书', on: true, personal: false, scope: '工作账号：由本人选择要同步的群，以及群里 @我 的消息和文件', note: '自动接通需要企业管理员授权；未授权时可粘贴或转发内容导入' },
  { k: '会议录音或纪要', on: true, personal: false, scope: '只有本人上传或分享的录音和纪要文件' },
  // 涉及个人账号的渠道默认关闭，需要本人逐项打开（逐项授权）
  { k: '手机相册与拍照', on: false, personal: true, scope: '只有本人主动选择或分享的照片，不会自动读取相册' },
  { k: '邮件', on: false, personal: true, scope: '只有本人指定的邮箱和文件夹' },
  { k: '个人微信', on: false, personal: true, scope: '无法自动读取，只能由本人手动转发或分享给 TBH', locked: true },
];
export const NOT_READ = ['与工作无关的私人聊天', '没有被本人选择的照片', '本人已排除的群或联系人'];

const CHANNEL_KEY = 'tbh-connectors';
export function getChannels(): ChannelSetting[] {
  const v = loadJSON<ChannelSetting[]>(CHANNEL_KEY, DEFAULT_CHANNELS);
  if (!Array.isArray(v)) return DEFAULT_CHANNELS;
  // 以默认列表为准补齐缺失的渠道，并丢弃结构不对的条目
  const stored = v.filter(x => !!x && typeof x.k === 'string' && typeof x.on === 'boolean');
  return DEFAULT_CHANNELS.map(d => ({ ...d, ...(stored.find(x => x.k === d.k) ?? {}) }));
}
export function saveChannels(list: ChannelSetting[]): void { saveJSON(CHANNEL_KEY, list); }
/** 某个来源是否允许收集（渠道关闭时，不收集） */
export function canCollect(source: InboxSource): boolean {
  const map: Partial<Record<InboxSource, string>> = { im: '企业微信 / 钉钉 / 飞书', photo: '手机相册与拍照', minutes: '会议录音或纪要', email: '邮件' };
  const k = map[source]; if (!k) return true;
  const c = getChannels().find(x => x.k === k);
  return !c || c.on;
}

/* ================= 推送到外部（复用现有推送配置） ================= */
export const OUTBOUND_LABEL: Record<string, string> = { wechat_work: '企业微信', dingtalk: '钉钉', feishu: '飞书', email: '邮件' };
