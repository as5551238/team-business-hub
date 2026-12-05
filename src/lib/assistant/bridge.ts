/**
 * TBH 助手层 · 全局监听的判断逻辑（纯函数，便于测试）
 *
 * 「做成了一件事」只统计本人负责、并且刚刚从未完成变为已完成的任务。
 * 团队里其他成员完成的任务也会同步到本机的数据里，但不能算作本人的成绩，
 * 否则别人每完成一件事，这里都会弹出庆祝提示并给本人记成长值。
 */
export interface BridgeTask { id: string; status: string; title: string; leaderId?: string; category?: string; goalId?: string | null }

/** 对比前后状态，找出本人刚刚完成的任务 */
export function findNewlyCompleted(prev: Map<string, string>, tasks: BridgeTask[], meId: string | undefined): BridgeTask[] {
  if (!meId || prev.size === 0) return [];
  const out: BridgeTask[] = [];
  for (const t of tasks) {
    if (t.leaderId !== meId || t.status !== 'done') continue;
    const before = prev.get(t.id);
    if (before !== undefined && before !== 'done') out.push(t);
  }
  return out;
}

/** 当前全部任务的状态快照，供下一次对比使用 */
export function snapshotStatuses(tasks: BridgeTask[]): Map<string, string> {
  return new Map(tasks.map(t => [t.id, t.status]));
}
