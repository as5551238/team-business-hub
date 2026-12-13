/**
 * 侧栏逾期提醒：只算本人的、未处理的逾期任务；稍后提醒、忽略、全部已读之后不再计数；记录按账号分开
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type { Task } from '@/types';
import { dismissItem, inboxStorage, snoozeItem, type InboxItem } from './inboxModel';
import { ACK_VALID_MS, acknowledgeReminders, overdueReminders } from './sidebarReminders';

const DAY = 86400000;
const NOW = new Date(2026, 11, 13, 10).getTime();
const TODAY = '2026-12-13';
const iso = (offset: number) => new Date(NOW + offset * DAY).toISOString().slice(0, 10);

const task = (id: string, extra: Partial<Task>): Task => ({ id, title: id, status: 'todo', leaderId: 'me', supporterIds: [], blockedBy: [], dueDate: iso(-1), ...extra } as Task);
const srcOf = (tasks: Task[], userId = 'me') => ({ tasks, goals: [], comments: [], risks: [], userId, isAdmin: false, today: TODAY });
const ids = (items: InboxItem[]) => items.map(item => item.taskId);
const mine = inboxStorage('me');

describe('侧栏逾期提醒', () => {
  beforeEach(() => { localStorage.clear(); });
  afterEach(() => { vi.restoreAllMocks(); });

  it('只算本人负责或参与的、已逾期、未完成的任务；别人的、未到期的、已完成的、已删除的不算', () => {
    const items = overdueReminders(srcOf([
      task('mine', {}),
      task('support', { leaderId: 'other', supporterIds: ['me'] }),
      task('others', { leaderId: 'other' }),
      task('future', { dueDate: iso(2) }),
      task('done', { status: 'done' }),
      task('deleted', { deletedAt: new Date(NOW).toISOString() }),
    ]), NOW, 'me');
    expect(ids(items).sort()).toEqual(['mine', 'support']);
  });

  it('「稍后提醒」的任务在提醒时间到之前不计数，到了之后重新计数', () => {
    const all = overdueReminders(srcOf([task('a', {}), task('b', {})]), NOW, 'me');
    expect(ids(all).sort()).toEqual(['a', 'b']);
    snoozeItem(all.find(item => item.taskId === 'a')!, '3h', mine, new Date(NOW));
    expect(ids(overdueReminders(srcOf([task('a', {}), task('b', {})]), NOW + 60 * 1000, 'me'))).toEqual(['b']);
    expect(ids(overdueReminders(srcOf([task('a', {}), task('b', {})]), NOW + 4 * 60 * 60 * 1000, 'me')).sort()).toEqual(['a', 'b']);
  });

  it('「忽略」的任务不再计数', () => {
    const [item] = overdueReminders(srcOf([task('a', {})]), NOW, 'me');
    dismissItem(item, mine);
    expect(overdueReminders(srcOf([task('a', {})]), NOW + DAY, 'me')).toEqual([]);
  });

  it('「全部已读」之后，当时那批提醒不再计数；新出现的逾期任务照常计数；过了有效期后重新计数', () => {
    acknowledgeReminders(['old'], 'me', NOW);
    expect(overdueReminders(srcOf([task('old', {})]), NOW + 60 * 1000, 'me')).toEqual([]);
    expect(ids(overdueReminders(srcOf([task('old', {}), task('new', {})]), NOW + 60 * 1000, 'me'))).toEqual(['new']);
    expect(ids(overdueReminders(srcOf([task('old', {})]), NOW + ACK_VALID_MS + 1000, 'me'))).toEqual(['old']);
  });

  it('24 小时内第二次点「全部已读」，之前已读的那批仍然不计数，角标不会变多', () => {
    const tasks = [task('old', {}), task('new', {})];
    acknowledgeReminders(['old'], 'me', NOW);
    expect(ids(overdueReminders(srcOf(tasks), NOW + 60 * 60 * 1000, 'me'))).toEqual(['new']);
    // 过了一小时又有一项逾期，再点一次「全部已读」
    acknowledgeReminders(['new'], 'me', NOW + 60 * 60 * 1000);
    expect(overdueReminders(srcOf(tasks), NOW + 60 * 60 * 1000 + 1000, 'me')).toEqual([]);
    expect(overdueReminders(srcOf(tasks), NOW + 23 * 60 * 60 * 1000, 'me')).toEqual([]);
    // 每一批从自己被点「已读」的时间起算 24 小时：第一批先到期，重新计数
    expect(ids(overdueReminders(srcOf(tasks), NOW + ACK_VALID_MS + 2000, 'me'))).toEqual(['old']);
    expect(overdueReminders(srcOf(tasks), NOW + ACK_VALID_MS + 2 * 60 * 60 * 1000 + 2000, 'me').length).toBe(2);
  });

  it('记录按账号分开：一个人点过「全部已读」或「忽略」，不影响共用这台电脑的另一个人', () => {
    const tasks = [task('shared', { supporterIds: ['me', 'colleague'] })];
    acknowledgeReminders(['shared'], 'me', NOW);
    // 同事没有点过「全部已读」，这条提醒对他照常计数
    expect(ids(overdueReminders(srcOf(tasks, 'colleague'), NOW + 1000, 'colleague'))).toEqual(['shared']);
    dismissItem(overdueReminders(srcOf(tasks, 'colleague'), NOW, 'colleague')[0], inboxStorage('colleague'));
    expect(overdueReminders(srcOf(tasks, 'colleague'), NOW + 1000, 'colleague')).toEqual([]);
    expect(overdueReminders(srcOf(tasks), NOW + 1000, 'me')).toEqual([]);
    // 同事忽略了另一件事，与我无关
    dismissItem({ id: 'both', kind: 'overdue', title: '', detailType: 'task', detailId: 'both', taskId: 'both', commentId: null, priority: 1, goalId: null, goalTitle: null, goalProgress: null } as InboxItem, inboxStorage('colleague'));
    const both = [task('both', { supporterIds: ['colleague'] })];
    expect(ids(overdueReminders(srcOf(both), NOW + 1000, 'me'))).toEqual(['both']);
    expect(overdueReminders(srcOf(both, 'colleague'), NOW + 1000, 'colleague')).toEqual([]);
  });

  it('保存的「已读」记录损坏时按没有记录处理；批次里不是任务的条目不影响判断', () => {
    localStorage.setItem('tbh-reminders-ack:u:me', '{坏');
    expect(ids(overdueReminders(srcOf([task('a', {})]), NOW, 'me'))).toEqual(['a']);
    localStorage.setItem('tbh-reminders-ack:u:me', JSON.stringify({ at: NOW, ids: ['a'] }));
    expect(ids(overdueReminders(srcOf([task('a', {})]), NOW, 'me'))).toEqual(['a']);
    localStorage.setItem('tbh-reminders-ack:u:me', JSON.stringify(['坏', { at: 'x', ids: ['a'] }, { at: NOW, ids: ['a', 7] }]));
    expect(overdueReminders(srcOf([task('a', {})]), NOW, 'me')).toEqual([]);
  });

  it('本机留着旧版本（没有发布过）保存的「已读」记录：不影响现在的「全部已读」，第一次点击就生效', () => {
    // 旧版本按浏览器保存，记法是一个对象；现在的记法是批次列表，并且按账号分开
    localStorage.setItem('tbh-reminders-ack', JSON.stringify({ at: NOW - 1000, ids: ['old'] }));
    acknowledgeReminders(['a'], 'me', NOW);
    expect(overdueReminders(srcOf([task('a', {})]), NOW + 1000, 'me')).toEqual([]);
    expect(JSON.parse(localStorage.getItem('tbh-reminders-ack:u:me') || '[]')).toEqual([{ at: NOW, ids: ['a'] }]);
    // 没有给出账号时读的是不带账号的键：那里是旧的对象记法，按没有记录处理
    expect(ids(overdueReminders(srcOf([task('a', {})]), NOW + 1000))).toEqual(['a']);
  });

  it('浏览器不允许写入存储时，这次「全部已读」至少在当前页面有效', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('blocked'); });
    const offlineTasks = [task('a', { leaderId: 'offline' }), task('b', { leaderId: 'offline' })];
    acknowledgeReminders(['a'], 'offline', NOW);
    expect(overdueReminders(srcOf(offlineTasks, 'offline'), NOW + 1000, 'offline').map(item => item.taskId)).toEqual(['b']);
  });
});
