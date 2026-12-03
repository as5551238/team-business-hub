import { describe, it, expect } from 'vitest';
import { buildGoalProgress, buildYesterdaySummary } from './mobileBriefing';
import type { Goal, Task } from '@/types';

const mk = (o: Partial<Task>): Task => ({ id: o.id ?? 't', title: o.title ?? '', status: o.status ?? 'todo', leaderId: o.leaderId ?? 'u1', supporterIds: o.supporterIds ?? [], ...o } as Task);
const NOW = new Date(2026, 11, 3, 10); // 2026-12-03 周四

describe('buildGoalProgress', () => {
  const goals = [
    { id: 'g1', title: 'A', progress: 70, status: 'in_progress', leaderId: 'u1', supporterIds: [] },
    { id: 'g2', title: 'B', progress: 10, status: 'in_progress', leaderId: 'u2', supporterIds: ['u1'] },
    { id: 'g3', title: 'C', progress: 50, status: 'in_progress', leaderId: 'u2', supporterIds: [] },
    { id: 'g4', title: 'D', progress: 100, status: 'done', leaderId: 'u1', supporterIds: [] },
  ] as unknown as Goal[];

  it('只含我负责或参与、未完成的目标', () => {
    const rows = buildGoalProgress(goals, 'u1');
    expect(rows.map(r => r.id)).toEqual(['g2', 'g1']);
  });

  it('按进度升序（最需关注的在前）并标注角色', () => {
    const rows = buildGoalProgress(goals, 'u1');
    expect(rows[0]).toMatchObject({ id: 'g2', mine: 'supporter', progress: 10 });
    expect(rows[1].mine).toBe('leader');
  });

  it('无用户或超限时正确处理', () => {
    expect(buildGoalProgress(goals, undefined)).toEqual([]);
    expect(buildGoalProgress(goals, 'u1', 1)).toHaveLength(1);
  });
});

describe('buildYesterdaySummary', () => {
  it('统计昨天完成 / 新建 / 到期未完成', () => {
    const tasks = [
      mk({ id: 'a', title: '完成A', status: 'done', completedAt: '2026-12-02T15:00:00Z' }),
      mk({ id: 'b', title: '新建B', status: 'todo', createdAt: '2026-12-02T09:00:00Z' }),
      mk({ id: 'c', title: '滑期C', status: 'todo', dueDate: '2026-12-02' }),
      mk({ id: 'd', title: '今天完成', status: 'done', completedAt: '2026-12-03T08:00:00Z' }),
      mk({ id: 'e', title: '别人的', status: 'done', leaderId: 'u2', completedAt: '2026-12-02T15:00:00Z' }),
    ];
    const s = buildYesterdaySummary(tasks, 'u1', NOW);
    expect(s.completed.map(t => t.id)).toEqual(['a']);
    expect(s.created.map(t => t.id)).toEqual(['b']);
    expect(s.slipped.map(t => t.id)).toEqual(['c']);
    expect(s.text).toBe('昨天完成 1 项，新建 1 项，1 项到期未完成，已顺延。');
  });

  it('无记录时给出鼓励文案', () => {
    expect(buildYesterdaySummary([], 'u1', NOW).text).toBe('昨天没有记录，今天从一件小事开始。');
  });
});
