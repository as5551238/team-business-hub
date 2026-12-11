/**
 * 「本周和以后」卡片的内容规则
 * - 只列今天以后到期、还没有完成的任务
 * - 先列近 7 天内到期的，再列更晚的；每组里按到期日从早到晚
 * - 今天到期、已经逾期、已完成、已删除的任务都不列
 * - 默认只列与本人有关的任务，别人的不列；管理员查看整个团队时指定「列出全部」，此时别人的任务也列出来，排序规则不变
 * - 「今天」由调用方传入；不传时按本地的当前日期算（不用世界时）
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { addDays, daysUntil, dueLabel, splitUpcoming } from './weekAndBeyond';

const TODAY = '2026-12-11';
const ME = 'li';
const item = (id: string, dueDate: string | null, extra: object = {}) => ({ id, dueDate, status: 'todo', leaderId: ME, supporterIds: [], ...extra });
const titles = (list: { id: string }[]) => list.map(x => x.id);

describe('分组', () => {
  it('近 7 天内到期的在前，更晚到期的在后；每组里按到期日从早到晚', () => {
    const groups = splitUpcoming([
      item('far-b', '2027-01-20'), item('day-7', '2026-12-18'), item('day-3', '2026-12-14'), item('far-a', '2027-01-05'), item('day-1', '2026-12-12'),
    ], ME, TODAY);
    expect(titles(groups.soon)).toEqual(['day-1', 'day-3', 'day-7']);
    expect(titles(groups.later)).toEqual(['far-a', 'far-b']);
  });

  it('第 7 天算近 7 天，第 8 天算更晚', () => {
    const groups = splitUpcoming([item('day-7', '2026-12-18'), item('day-8', '2026-12-19')], ME, TODAY);
    expect(titles(groups.soon)).toEqual(['day-7']);
    expect(titles(groups.later)).toEqual(['day-8']);
  });

  it('今天到期、已经逾期的任务不列（它们在「我的今日」的其他卡片里）', () => {
    const groups = splitUpcoming([item('overdue', '2026-12-01'), item('today', TODAY), item('tomorrow', '2026-12-12')], ME, TODAY);
    expect(titles(groups.soon)).toEqual(['tomorrow']);
    expect(groups.later).toEqual([]);
  });

  it('已完成、已取消、已删除、没有截止日期的任务不列', () => {
    const groups = splitUpcoming([
      item('done', '2026-12-14', { status: 'done' }), item('cancelled', '2026-12-14', { status: 'cancelled' }),
      item('deleted', '2026-12-14', { deletedAt: '2026-12-10T00:00:00Z' }), item('no-date', null),
    ], ME, TODAY);
    expect(groups).toEqual({ soon: [], later: [] });
  });

  it('只列本人负责或参与的任务，别人的不列', () => {
    const groups = splitUpcoming([
      item('led-by-me', '2026-12-14'),
      item('supporting', '2026-12-15', { leaderId: 'boss', supporterIds: [ME] }),
      item('others', '2026-12-16', { leaderId: 'boss' }),
      item('others-support', '2026-12-16', { leaderId: 'boss', supporterIds: ['wang'] }),
    ], ME, TODAY);
    expect(titles(groups.soon)).toEqual(['led-by-me', 'supporting']);
  });

  it('不指定范围时只列与这个人有关的任务，即使他是管理员（与「我的今日」的其他卡片相同）', () => {
    const groups = splitUpcoming([item('admin-own', '2026-12-14', { leaderId: 'boss' }), item('theirs', '2026-12-14')], 'boss', TODAY);
    expect(titles(groups.soon)).toEqual(['admin-own']);
    expect(groups.later).toEqual([]);
  });

  it('没有登录用户、或者没有任何任务时，两组都是空的', () => {
    expect(splitUpcoming([item('a', '2026-12-14')], undefined, TODAY)).toEqual({ soon: [], later: [] });
    expect(splitUpcoming([item('a', '2026-12-14')], '', TODAY)).toEqual({ soon: [], later: [] });
    expect(splitUpcoming([], ME, TODAY)).toEqual({ soon: [], later: [] });
  });

  it('到期日相同的话保持原来的先后顺序；不改动传入的列表', () => {
    const source = [item('second', '2026-12-14'), item('first', '2026-12-14'), item('early', '2026-12-12')];
    const groups = splitUpcoming(source, ME, TODAY);
    expect(titles(groups.soon)).toEqual(['early', 'second', 'first']);
    expect(titles(source)).toEqual(['second', 'first', 'early']);
  });
});

describe('管理员查看整个团队（指定列出全部）', () => {
  const BOSS = 'boss';
  const WHOLE_TEAM = { everyone: true };

  it('别人的任务也列出来，每条任务仍然带着自己的负责人', () => {
    const groups = splitUpcoming([
      item('zhao-later', '2027-01-05', { leaderId: 'zhao' }),
      item('li-soon', '2026-12-15'),
      item('zhao-soon', '2026-12-13', { leaderId: 'zhao' }),
    ], BOSS, TODAY, WHOLE_TEAM);
    expect(titles(groups.soon)).toEqual(['zhao-soon', 'li-soon']);
    expect(titles(groups.later)).toEqual(['zhao-later']);
    expect(groups.soon.map(x => x.leaderId)).toEqual(['zhao', 'li']);
  });

  it('排序规则不变：先近 7 天内到期的，再列更晚的；同组内按到期日从早到晚', () => {
    const groups = splitUpcoming([
      item('far-b', '2027-01-20', { leaderId: 'wang' }), item('day-7', '2026-12-18', { leaderId: 'zhao' }),
      item('day-3', '2026-12-14', { leaderId: 'li' }), item('far-a', '2027-01-05'), item('day-1', '2026-12-12', { leaderId: 'wang' }),
    ], BOSS, TODAY, WHOLE_TEAM);
    expect(titles(groups.soon)).toEqual(['day-1', 'day-3', 'day-7']);
    expect(titles(groups.later)).toEqual(['far-a', 'far-b']);
  });

  it('已完成、已取消、已删除、今天到期、已经逾期、没有截止日期的任务仍然不列', () => {
    const groups = splitUpcoming([
      item('done', '2026-12-14', { status: 'done', leaderId: 'wang' }), item('cancelled', '2026-12-14', { status: 'cancelled', leaderId: 'wang' }),
      item('deleted', '2026-12-14', { deletedAt: '2026-12-10T00:00:00Z', leaderId: 'wang' }),
      item('overdue', '2026-12-01', { leaderId: 'wang' }), item('today', TODAY, { leaderId: 'wang' }),
      item('no-date', null, { leaderId: 'wang' }), item('kept', '2026-12-16', { leaderId: 'wang' }),
    ], BOSS, TODAY, WHOLE_TEAM);
    expect(titles(groups.soon)).toEqual(['kept']);
    expect(groups.later).toEqual([]);
  });

  it('不改动传入的列表；第 7 天算近 7 天，第 8 天算更晚', () => {
    const source = [item('day-8', '2026-12-19', { leaderId: 'wang' }), item('day-7', '2026-12-18', { leaderId: 'wang' })];
    const groups = splitUpcoming(source, BOSS, TODAY, WHOLE_TEAM);
    expect(titles(groups.soon)).toEqual(['day-7']);
    expect(titles(groups.later)).toEqual(['day-8']);
    expect(titles(source)).toEqual(['day-8', 'day-7']);
  });

  it('调用方只传入某一位成员的任务时（管理员正在查看这位成员），列出的就是这位成员的任务', () => {
    const zhaosTasks = [
      item('zhao-leads', '2026-12-14', { leaderId: 'zhao' }),
      item('zhao-supports', '2026-12-15', { leaderId: 'li', supporterIds: ['zhao'] }),
    ];
    const groups = splitUpcoming(zhaosTasks, BOSS, TODAY, WHOLE_TEAM);
    expect(titles(groups.soon)).toEqual(['zhao-leads', 'zhao-supports']);
  });

  it('列出全部时也需要有登录用户，否则两组都是空的', () => {
    expect(splitUpcoming([item('a', '2026-12-14', { leaderId: 'wang' })], undefined, TODAY, WHOLE_TEAM)).toEqual({ soon: [], later: [] });
    expect(splitUpcoming([], BOSS, TODAY, WHOLE_TEAM)).toEqual({ soon: [], later: [] });
  });

  it('everyone 不是 true 时，仍按默认规则只列与自己有关的任务', () => {
    const groups = splitUpcoming([item('mine', '2026-12-14', { leaderId: 'boss' }), item('theirs', '2026-12-14', { leaderId: 'wang' })], BOSS, TODAY, { everyone: false });
    expect(titles(groups.soon)).toEqual(['mine']);
  });
});;

describe('日期', () => {
  afterEach(() => { vi.useRealTimers(); });

  it('传入的「今天」决定分组：以传入的日期为准，跨年时也算对', () => {
    const NEW_YEAR_EVE = '2026-12-31';
    const groups = splitUpcoming([
      item('today', NEW_YEAR_EVE), item('day-1', '2027-01-01'), item('day-7', '2027-01-07'),
      item('day-8', '2027-01-08'), item('overdue', '2026-12-30'),
    ], ME, NEW_YEAR_EVE);
    expect(titles(groups.soon)).toEqual(['day-1', 'day-7']);
    expect(titles(groups.later)).toEqual(['day-8']);
  });

  it('不传「今天」时，按本地的当前日期分组（不用世界时的日期）', () => {
    // 本地时间 2026-12-31 凌晨 0 点 30 分。在东八区，这一刻的世界时日期还是 12 月 30 日
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 11, 31, 0, 30));
    const groups = splitUpcoming([item('today', '2026-12-31'), item('day-1', '2027-01-01'), item('overdue', '2026-12-30')], ME);
    expect(titles(groups.soon)).toEqual(['day-1']);
    expect(groups.later).toEqual([]);
  });

  it('之后的第 n 天：跨月、跨年也算对', () => {
    expect(addDays('2026-12-11', 7)).toBe('2026-12-18');
    expect(addDays('2026-12-28', 7)).toBe('2027-01-04');
    expect(addDays('2027-02-26', 3)).toBe('2027-03-01');
  });

  it('相隔几天', () => {
    expect(daysUntil('2026-12-11', TODAY)).toBe(0);
    expect(daysUntil('2026-12-12', TODAY)).toBe(1);
    expect(daysUntil('2027-01-10', TODAY)).toBe(30);
  });

  it('时间说明：近 7 天的写「明天」「3天后」，更晚的写「几月几日」，不是今年的带上年份', () => {
    expect(dueLabel('2026-12-12', TODAY, 'soon')).toBe('明天');
    expect(dueLabel('2026-12-14', TODAY, 'soon')).toBe('3天后');
    expect(dueLabel('2026-12-18', TODAY, 'soon')).toBe('7天后');
    expect(dueLabel('2026-12-25', TODAY, 'later')).toBe('12月25日');
    expect(dueLabel('2027-01-05', TODAY, 'later')).toBe('2027年1月5日');
  });
});
