import { describe, it, expect } from 'vitest';
import { UPDATES, listUpdates, type UpdateEntry } from './updates';

/** 日期是真实存在的 YYYY-MM-DD */
const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
function isRealDate(s: string): boolean {
  const m = DATE_RE.exec(s);
  if (!m) return false;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return d.getFullYear() === Number(m[1]) && d.getMonth() === Number(m[2]) - 1 && d.getDate() === Number(m[3]);
}

describe('更新说明：数据结构', () => {
  it('每条都有日期、标题、影响的对象、改了什么和上手指南，且都不是空的', () => {
    expect(UPDATES.length).toBeGreaterThan(0);
    for (const u of UPDATES as readonly UpdateEntry[]) {
      expect(isRealDate(u.date)).toBe(true);
      expect(u.id).toMatch(/^\d{4}-\d{2}-\d{2}-\d+$/);
      expect(u.id.startsWith(u.date)).toBe(true);
      for (const text of [u.title, u.audience]) expect(text.trim()).not.toBe('');
      expect(u.changes.length).toBeGreaterThan(0);
      expect(u.guide.length).toBeGreaterThan(0);
      for (const text of [...u.changes, ...u.guide]) expect(text.trim()).not.toBe('');
    }
  });

  it('编号不重复', () => {
    const ids = UPDATES.map(u => u.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('按日期从近到远排列，最新的在最上面', () => {
    const dates = UPDATES.map(u => u.date);
    expect(dates).toEqual([...dates].sort().reverse());
  });

  it('已写入两次更新：员工反馈优化第一期（12 月 9 日）和助手功能上线（12 月 4 日）', () => {
    expect(UPDATES.map(u => [u.date, u.title, u.audience])).toEqual([
      ['2026-12-09', '员工反馈优化第一期', '全体成员'],
      ['2026-12-04', '助手功能上线', '全体成员'],
    ]);
  });

  it('员工反馈优化第一期：说明了五项变化，指南有三步，最后一步指向提交反馈', () => {
    const u = UPDATES.find(x => x.id === '2026-12-09-1');
    expect(u).toBeTruthy();
    const text = (u as UpdateEntry).changes.join('\n');
    for (const key of ['工作台', '管理员仍然可以查看团队整体', '当前页面打开', '清单视图', '质量问题库', '模版', '隐私声明']) expect(text).toContain(key);
    expect((u as UpdateEntry).changes.some(c => c.includes('首次使用不再连续弹出多个引导窗口'))).toBe(true);
    expect((u as UpdateEntry).guide).toHaveLength(3);
    expect((u as UpdateEntry).guide[2]).toContain('提交反馈');
  });

  it('助手功能上线：说明开场问候、我的业务优先级、整体业务和 Agent 协作，指南有设置问候内容这一步', () => {
    const u = UPDATES.find(x => x.id === '2026-12-04-1');
    const text = (u as UpdateEntry).changes.join('\n');
    for (const key of ['开场问候', '我的业务优先级', '整体业务', 'Agent 协作']) expect(text).toContain(key);
    expect((u as UpdateEntry).guide.join('\n')).toContain('设置问候内容');
  });

  it('listUpdates 返回的是副本，改动它不影响数据', () => {
    const copy = listUpdates();
    expect(copy.length).toBe(UPDATES.length);
    copy.pop();
    expect(UPDATES.length).toBeGreaterThan(0);
    expect(listUpdates().length).toBe(UPDATES.length);
  });
});
