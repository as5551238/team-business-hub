/**
 * 移动端助手行动逻辑（纯函数）
 *
 * 对标 Slack "AI delivers action, not just answers"：
 * 助手 Tab 顶部提供 4 个确定性动作（无需 LLM、即时、可靠）：
 *   建任务 / 记笔记 / 目标进度 / 总结昨日
 */
import type { Goal, Task } from '@/types';

export interface GoalProgressRow {
  id: string;
  title: string;
  progress: number;
  mine: 'leader' | 'supporter';
}

/** 我负责或参与的目标进度，按进度升序（最需要关注的排前面） */
export function buildGoalProgress(goals: Goal[], userId: string | undefined, limit = 6): GoalProgressRow[] {
  if (!userId) return [];
  return goals
    .filter(g => g.status !== 'done' && g.status !== 'cancelled' && (g.leaderId === userId || (g.supporterIds ?? []).includes(userId)))
    .map(g => ({
      id: g.id,
      title: g.title,
      progress: Math.max(0, Math.min(100, Math.round(g.progress || 0))),
      mine: g.leaderId === userId ? 'leader' as const : 'supporter' as const,
    }))
    .sort((a, b) => a.progress - b.progress)
    .slice(0, limit);
}

export interface YesterdaySummary {
  /** 昨天完成（按 completedAt 或 updatedAt 落在昨天） */
  completed: Task[];
  /** 昨天新建 */
  created: Task[];
  /** 截止昨天但仍未完成 → 顺延到今天 */
  slipped: Task[];
  text: string;
}

function sameDay(iso: string | undefined | null, day: Date): boolean {
  if (!iso) return false;
  const d = new Date(iso.length <= 10 ? `${iso}T00:00:00` : iso);
  return d.getFullYear() === day.getFullYear() && d.getMonth() === day.getMonth() && d.getDate() === day.getDate();
}

export function buildYesterdaySummary(tasks: Task[], userId: string | undefined, now: Date = new Date()): YesterdaySummary {
  const yesterday = new Date(now);
  yesterday.setDate(yesterday.getDate() - 1);
  const yISO = `${yesterday.getFullYear()}-${String(yesterday.getMonth() + 1).padStart(2, '0')}-${String(yesterday.getDate()).padStart(2, '0')}`;

  const mine = (t: Task) => !!userId && (t.leaderId === userId || (t.supporterIds ?? []).includes(userId));
  const completed = tasks.filter(t => mine(t) && t.status === 'done' && (sameDay(t.completedAt, yesterday) || (!t.completedAt && sameDay(t.updatedAt, yesterday))));
  const created = tasks.filter(t => mine(t) && sameDay(t.createdAt, yesterday));
  const slipped = tasks.filter(t => mine(t) && t.status !== 'done' && t.status !== 'cancelled' && t.dueDate === yISO);

  const parts: string[] = [];
  if (completed.length) parts.push(`完成 ${completed.length} 项`);
  if (created.length) parts.push(`新建 ${created.length} 项`);
  if (slipped.length) parts.push(`${slipped.length} 项到期未完成，已顺延`);
  const text = parts.length ? `昨天${parts.join('，')}。` : '昨天没有记录，今天从一件小事开始。';

  return { completed, created, slipped, text };
}
