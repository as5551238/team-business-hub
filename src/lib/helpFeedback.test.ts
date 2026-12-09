import { describe, it, expect } from 'vitest';
import {
  FEEDBACK_NOTICE_ID_PREFIX, FEEDBACK_NOTICE_MAX_LENGTH, HELP_FEEDBACK_KEY, HELP_FEEDBACK_MAX_LENGTH,
  feedbackAdminTargets, feedbackNotifications, isHelpFeedbackNotice, loadHelpFeedback, submitHelpFeedback,
  type HelpFeedbackRecord, type StorageLike,
} from './helpFeedback';

function memoryStorage(initial: Record<string, string> = {}): StorageLike & { data: Map<string, string> } {
  const data = new Map<string, string>(Object.entries(initial));
  return { data, getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => { data.set(k, v); } };
}

const ADMIN = { id: 'boss', role: 'admin' as const, status: 'active' as const };
const ADMIN_2 = { id: 'boss2', role: 'admin' as const, status: 'active' as const };
const MEMBER = { id: 'li', role: 'member' as const, status: 'active' as const };
const GONE_ADMIN = { id: 'old', role: 'admin' as const, status: 'inactive' as const };
const MEMBERS = [ADMIN, ADMIN_2, MEMBER, GONE_ADMIN];

describe('提交反馈：保存到本机', () => {
  it('提交后保存一条记录，新的排在前面，并返回累计条数', () => {
    const storage = memoryStorage();
    const first = submitHelpFeedback(' 找不到质量问题库 ', { storage, now: new Date('2026-12-09T08:00:00.000Z'), id: 'f1' });
    expect(first).toEqual({ ok: true, record: { id: 'f1', text: '找不到质量问题库', createdAt: '2026-12-09T08:00:00.000Z' }, total: 1 });
    const second = submitHelpFeedback('希望手机上也能导出', { storage, now: new Date('2026-12-09T09:00:00.000Z'), id: 'f2' });
    expect(second.ok).toBe(true);
    expect(second.ok && second.total).toBe(2);
    expect(loadHelpFeedback(storage).map(r => r.id)).toEqual(['f2', 'f1']); // 首尾空格已去掉
    expect(JSON.parse(storage.getItem(HELP_FEEDBACK_KEY) || '[]')[1].text).toBe('找不到质量问题库');
  });

  it('再次打开应用后还能读到以前的记录，累计条数接着往上数', () => {
    const saved = JSON.stringify([{ id: 'a', text: '第一条', createdAt: '2026-12-08T00:00:00.000Z' }]);
    const storage = memoryStorage({ [HELP_FEEDBACK_KEY]: saved });
    const result = submitHelpFeedback('第二条', { storage, now: new Date('2026-12-09T00:00:00.000Z'), id: 'b' });
    expect(result.ok && result.total).toBe(2);
    expect(loadHelpFeedback(storage)).toHaveLength(2);
  });

  it('内容为空或只有空格时不能提交', () => {
    for (const text of ['', '   ', '\n\t']) {
      expect(submitHelpFeedback(text, { storage: memoryStorage() })).toEqual({ ok: false, problem: '请先写下遇到的问题或建议' });
    }
  });

  it('超过字数上限时不能提交，并说明超了多少', () => {
    const long = '字'.repeat(HELP_FEEDBACK_MAX_LENGTH + 1);
    const result = submitHelpFeedback(long, { storage: memoryStorage() });
    expect(result.ok).toBe(false);
    expect(!result.ok && result.problem).toContain(`最多 ${HELP_FEEDBACK_MAX_LENGTH} 字`);
    expect(!result.ok && result.problem).toContain(String(HELP_FEEDBACK_MAX_LENGTH + 1));
    expect(submitHelpFeedback('字'.repeat(HELP_FEEDBACK_MAX_LENGTH), { storage: memoryStorage() }).ok).toBe(true);
  });

  it('存储不可用时仍然算提交成功，不报错', () => {
    const broken: StorageLike = { getItem: () => { throw new Error('quota'); }, setItem: () => { throw new Error('quota'); } };
    const result = submitHelpFeedback('一条反馈', { storage: broken, id: 'x' });
    expect(result).toEqual({ ok: true, record: { id: 'x', text: '一条反馈', createdAt: expect.any(String) }, total: 1 });
    expect(submitHelpFeedback('一条反馈', { storage: null, id: 'y' }).ok).toBe(true);
    expect(loadHelpFeedback(null)).toEqual([]);
    expect(loadHelpFeedback(broken)).toEqual([]);
  });

  it('本机保存的记录损坏时：读得出来的保留，读不出来的忽略，最多保留 100 条', () => {
    const good = { id: 'g', text: '能读出来', createdAt: '2026-12-01T00:00:00.000Z' };
    const storage = memoryStorage({ [HELP_FEEDBACK_KEY]: JSON.stringify([good, null, 5, { id: 'no-text' }, { id: 'x', text: '   ' }, { text: '没有编号' }]) });
    expect(loadHelpFeedback(storage)).toEqual([good]);
    expect(loadHelpFeedback(memoryStorage({ [HELP_FEEDBACK_KEY]: '{bad json' }))).toEqual([]);
    expect(loadHelpFeedback(memoryStorage({ [HELP_FEEDBACK_KEY]: '{"a":1}' }))).toEqual([]);

    const many = memoryStorage();
    for (let i = 0; i < 105; i++) submitHelpFeedback(`反馈 ${i}`, { storage: many, id: `f${i}` });
    expect(loadHelpFeedback(many)).toHaveLength(100);
    expect(loadHelpFeedback(many)[0].id).toBe('f104'); // 最早的几条被挤出去，最近的保留
  });
});

describe('提交反馈：通知管理员', () => {
  const record: HelpFeedbackRecord = { id: 'f1', text: '导出的表格里少了一列', createdAt: '2026-12-09T08:00:00.000Z' };

  it('给团队里在用的管理员各发一条，不给普通成员和已停用的管理员发', () => {
    expect(feedbackAdminTargets(MEMBERS, 'li').map(m => m.id)).toEqual(['boss', 'boss2']);
    expect(feedbackAdminTargets(MEMBERS, undefined).map(m => m.id)).toEqual(['boss', 'boss2']);
    const notices = feedbackNotifications(record, MEMBERS, { id: 'li', name: '李聪' });
    expect(notices.map(n => n.memberId)).toEqual(['boss', 'boss2']);
  });

  it('提交人自己是管理员时，不再给自己发', () => {
    const notices = feedbackNotifications(record, MEMBERS, { id: 'boss', name: '张明' });
    expect(notices.map(n => n.memberId)).toEqual(['boss2']);
    // 团队里只有他一位管理员时，没有通知可发，但反馈仍然保存
    expect(feedbackNotifications(record, [ADMIN, MEMBER], { id: 'boss', name: '张明' })).toEqual([]);
  });

  it('通知用现有的类型和动作格式：带提交人、反馈原文，每位管理员一条且编号各不相同', () => {
    const [notice] = feedbackNotifications(record, MEMBERS, { id: 'li', name: '李聪' });
    expect(notice).toEqual({
      id: 'nfb_f1_boss',
      type: 'assigned',
      title: '收到一条使用反馈',
      message: '李聪 在「帮助与更新说明」里提交了反馈：导出的表格里少了一列',
      relatedId: '',
      relatedType: 'note',
      memberId: 'boss',
      read: false,
      createdAt: '2026-12-09T08:00:00.000Z',
    });
    const ids = feedbackNotifications(record, MEMBERS, { id: 'li', name: '李聪' }).map(n => n.id);
    expect(new Set(ids).size).toBe(ids.length);
    // 编号带有固定的前缀，通知列表据此识别这类通知
    expect(ids.every(id => id.startsWith(FEEDBACK_NOTICE_ID_PREFIX))).toBe(true);
  });

  it('只有「成员提交的使用反馈」被识别为反馈通知：同样没有关联事项的其他通知（同步失败、管理员查看记录）不算', () => {
    const [notice] = feedbackNotifications(record, MEMBERS, { id: 'li', name: '李聪' });
    expect(isHelpFeedbackNotice(notice)).toBe(true);
    expect(isHelpFeedbackNotice({ id: 'err-1700000000000' })).toBe(false);
    expect(isHelpFeedbackNotice({ id: 'view-abc123' })).toBe(false);
    expect(isHelpFeedbackNotice({ id: 'sync-1700000000000-conflict' })).toBe(false);
    expect(isHelpFeedbackNotice({ id: 'nfb' })).toBe(false);
  });

  it('反馈很长时，通知里只带前面一部分并加省略号', () => {
    const long: HelpFeedbackRecord = { ...record, text: '长'.repeat(FEEDBACK_NOTICE_MAX_LENGTH + 50) };
    const [notice] = feedbackNotifications(long, MEMBERS, { id: 'li', name: '李聪' });
    expect(notice.message.endsWith('…')).toBe(true);
    expect(notice.message).toContain('长'.repeat(FEEDBACK_NOTICE_MAX_LENGTH));
    expect(notice.message).not.toContain('长'.repeat(FEEDBACK_NOTICE_MAX_LENGTH + 1));
  });

  it('不知道提交人是谁时，通知里写「有成员」', () => {
    const [notice] = feedbackNotifications(record, MEMBERS, { id: 'li', name: '  ' });
    expect(notice.message.startsWith('有成员 在「帮助与更新说明」里提交了反馈：')).toBe(true);
  });
});
