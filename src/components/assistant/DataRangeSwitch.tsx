/**
 * 数据范围切换（界面分层）：团队整体 / 我的 / 成员
 *
 * 只在「界面分层」开关打开时显示，替代头部原来的「团队视图」切换；开关关闭时原控件保持不变。
 * - 团队整体：只显示团队任务（归属团队目标或项目）。
 * - 我的：本人的全部任务。
 * - 成员：仅管理员可用，可以查看任意成员的「我的」；每次查看留痕，并通过应用通知告知对方。
 * - 个人聚焦：「个人聚焦与可见范围」开关打开后，只使用个人界面的人（员工和经理）没有这个切换，
 *   始终处于「我的」，界面只显示一个「我的」标记；管理员不变。
 */
import { useStore } from '@/store/useStore';
import { useViewingMember } from '@/store/hooks';
import { uid } from '@/lib/assistant/core';
import { canViewMember, rangeFromViewing } from '@/lib/assistant/visibility';
import { canUseTeamFeatures } from '@/lib/assistant/scope';

const PILL = 'flex items-center gap-1.5 px-2 py-1.5 rounded-lg text-xs font-medium border transition-colors';
const pill = (on: boolean) => `${PILL} ${on ? 'border-primary bg-primary/5 text-primary' : 'border-border text-muted-foreground hover:text-foreground'}`;

/** 当前范围是「我的」的标记（不能切换） */
export function PersonalScopePill() {
  return <span data-testid="scope-personal" className={pill(true)}>我的</span>;
}

export function DataRangeSwitch() {
  const { state, dispatch } = useStore();
  const { viewingMemberId, setViewingMember } = useViewingMember();
  const me = state.currentUser;
  const range = rangeFromViewing(viewingMemberId, me?.id);
  const members = state.members.filter(m => m.status === 'active' && m.id !== me?.id);
  // 个人聚焦：只使用个人界面的人（员工和经理）没有「团队整体 / 我的」切换，始终处于「我的」
  if (!canUseTeamFeatures(me)) return <PersonalScopePill />;

  function pick(id: string) {
    if (!me || !canViewMember(me, id)) return;
    setViewingMember(id);
    // 管理员查看成员的个人界面不留记录（既不保存，也不通知对方）
  }

  return (
    <div className="flex items-center gap-1.5" data-testid="data-range-switch">
      <button type="button" data-testid="range-team" className={pill(range === 'team')} onClick={() => setViewingMember(null)}>团队整体</button>
      <button type="button" data-testid="range-my" className={pill(range === 'my')} onClick={() => { if (me) setViewingMember(me.id); }}>我的</button>
      {me?.role === 'admin' && (
        <label data-testid="range-member-pill" className={`${pill(range === 'member')} cursor-pointer`}>
          成员
          <select data-testid="range-member" aria-label="选择要查看的成员" value={range === 'member' ? viewingMemberId ?? '' : ''} onChange={e => { if (e.target.value) pick(e.target.value); }} className="ml-0.5 bg-transparent text-xs font-medium outline-none max-w-[110px] cursor-pointer">
            <option value="">选择…</option>
            {members.map(m => <option key={m.id} value={m.id}>{m.name}</option>)}
          </select>
        </label>
      )}
    </div>
  );
}
