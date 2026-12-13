/**
 * 侧栏逾期提醒：只算本人的、未处理的逾期任务；稍后提醒、忽略、全部已读之后不再计数
 */
import { describe, it, expect, beforeEach } from 'vitest';
import type { Task } from '@/types';
import { dismissItem, snoozeItem, type InboxItem } from './inboxModel';
import { ACK_VALID_MS, acknowledgeReminders, overdueReminders } from './sidebarReminders';

const DAY = 86400000;
const NOW = new Date(2026, 11, 13, 10).getTime();
const TODAY = '2026-12-13';
const iso = (offset: number) => new Date(NOW + offset * DAY).toISOString().slice(0, 10);

const task = (id: string, extra: Partial<Task>): Task => ({ id, title: id, status: 'todo', leaderId: 'me', supporterIds: [], blockedBy: [], dueDate: iso(-1), ...extra } as Task);
const srcOf = (tasks: Task[]) => ({ tasks, goals: [], comments: [], risks: [], userId: 'me', isAdmin: false, today: TODAY });
const ids = (items: InboxItem[]) => items.map(item => item.taskId);

describe('侧栏逾期提醒', () => {
  beforeEach(() => { localStorage.clear(); });

  it('只算本人负责或参与的、已逾期、未完成的任务；别人的、未到期的、已完成的、已删除的不算', () => {
    const items = overdueReminders(srcOf([
      task('mine', {}),
      task('support', { leaderId: 'other', supporterIds: ['me'] }),
      task('others', { leaderId: 'other' }),
      task('future', { dueDate: iso(2) }),
      task('done', { status: 'done' }),
      task('deleted', { deletedAt: new Date(NOW).toISOString() }),
    ]), NOW);
    expect(ids(items).sort()).toEqual(['mine', 'support']);
  });

  it('「稍后提醒」的任务在提醒时间到之前不计数，到了之后重新计数', () => {
    const all = overdueReminders(srcOf([task('a', {}), task('b', {})]), NOW);
    expect(ids(all).sort()).toEqual(['a', 'b']);
    snoozeItem(all.find(item => item.taskId === 'a')!, '3h', undefined, new Date(NOW));
    expect(ids(overdueReminders(srcOf([task('a', {}), task('b', {})]), NOW + 60 * 1000))).toEqual(['b']);
    expect(ids(overdueReminders(srcOf([task('a', {}), task('b', {})]), NOW + 4 * 60 * 60 * 1000)).sort()).toEqual(['a', 'b']);
  });

  it('「忽略」的任务不再计数', () => {
    const [item] = overdueReminders(srcOf([task('a', {})]), NOW);
    dismissItem(item);
    expect(overdueReminders(srcOf([task('a', {})]), NOW + DAY)).toEqual([]);
  });

  it('「全部已读」之后，当时那批提醒不再计数；新出现的逾期任务照常计数；过了有效期后重新计数', () => {
    acknowledgeReminders(['old'], NOW);
    expect(overdueReminders(srcOf([task('old', {})]), NOW + 60 * 1000)).toEqual([]);
    expect(ids(overdueReminders(srcOf([task('old', {}), task('new', {})]), NOW + 60 * 1000))).toEqual(['new']);
    expect(ids(overdueReminders(srcOf([task('old', {})]), NOW + ACK_VALID_MS + 1000))).toEqual(['old']);
  });

  it('保存的「已读」记录损坏时按没有记录处理', () => {
    localStorage.setItem('tbh-reminders-ack', '{坏');
    expect(ids(overdueReminders(srcOf([task('a', {})]), NOW))).toEqual(['a']);
  });
});
