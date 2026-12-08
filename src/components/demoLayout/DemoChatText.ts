/**
 * 伙伴页对话区用到的纯计算（不依赖 React）。
 * 只做统计和文字整理，不编造任何内容：数字来自应用里的真实数据。
 */
import type { Action } from '@/store/types';
import type { TodayBrief } from '@/lib/partnerAgents';

/** 演示里开场那句的后半句：不依赖任何示例数据 */
const INVITE = '你可以问我任何问题，也可以让我先替你做一些事。';

/**
 * 开场第一句。说法沿用演示（「我看过了你今天的安排……」），
 * 其中「有几件事」换成今天的真实数据（lib/partnerAgents 的今日简报），没有数据时只留邀请的那一句。
 */
export function chatOpening(brief: TodayBrief | null): string {
  if (!brief) return INVITE;
  const parts: string[] = [];
  if (brief.top.length > 0) parts.push(`今天最重要的 ${brief.top.length} 件事已经排好`);
  if (brief.waiting.length > 0) parts.push(`${brief.waiting.length} 件事等你回应`);
  const lead = parts.length > 0 ? parts.join('，') : '今天没有需要先处理的事，也没有等你回应的事';
  return `我看过了你今天的安排，${lead}。${INVITE}`;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

/** executeIntent 返回的是不是查询结果（lib/ai/aiActions 里类型为 __AI_ANALYSIS__ 的动作）；是的话取出其中的数据 */
export function analysisPayload(action: Action): Record<string, unknown> | null {
  const candidate = action as unknown as { type?: unknown; payload?: unknown };
  if (candidate.type !== '__AI_ANALYSIS__') return null;
  return isRecord(candidate.payload) ? candidate.payload : {};
}

/** 把查询结果写成一句话。四种查询对应 lib/ai/aiActions 里的四个查询动作 */
export function analysisText(payload: Record<string, unknown>): string {
  const rows = (value: unknown): Record<string, unknown>[] => (Array.isArray(value) ? value.filter(isRecord) : []);
  const count = (value: unknown): number => (typeof value === 'number' && Number.isFinite(value) ? value : 0);
  const name = (value: unknown, fallback: string): string => (typeof value === 'string' && value.trim() ? value.trim() : fallback);
  const list = (items: string[]) => items.join('、');

  switch (payload.analysisType) {
    case 'overdue_tasks': {
      const items = rows(payload.items);
      if (items.length === 0) return '目前没有逾期的任务。';
      const titles = items.slice(0, 5).map(item => `「${name(item.title, '未命名任务')}」`);
      return `目前有 ${items.length} 件逾期的任务：${list(titles)}${items.length > 5 ? ' 等' : ''}。`;
    }
    case 'team_load': {
      const members = rows(payload.members);
      if (members.length === 0) return '团队里还没有在职成员。';
      const lines = members.map(member => {
        const doing = count(member.inProgress);
        return `${name(member.name, '未命名成员')} 未完成 ${count(member.todo)} 件${doing > 0 ? `（进行中 ${doing} 件）` : ''}`;
      });
      return `每位成员手上的任务：${list(lines)}。`;
    }
    case 'goal_progress': {
      const goals = rows(payload.goals);
      if (goals.length === 0) return '目前没有进行中的目标。';
      const lines = goals.slice(0, 8).map(goal => `「${name(goal.title, '未命名目标')}」${count(goal.progress)}%`);
      return `进行中的目标进度：${list(lines)}${goals.length > 8 ? ` 等 ${goals.length} 个` : ''}。`;
    }
    case 'risk_items':
      return `目前有 ${count(payload.overdue)} 件逾期的任务、${count(payload.blocked)} 件受阻的任务、${count(payload.stalledGoals)} 个进展低于 20% 的进行中目标。`;
    default:
      return '查询完成。';
  }
}
