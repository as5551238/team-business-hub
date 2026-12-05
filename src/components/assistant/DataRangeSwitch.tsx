/**
 * 数据范围切换（界面分层）：团队整体 / 我的 / 成员
 *
 * 只在「界面分层」开关打开时显示，替代头部原来的「团队视图」切换；开关关闭时原控件保持不变。
 * - 团队整体：只显示团队任务（归属团队目标或项目）。
 * - 我的：本人的全部任务。
 * - 成员：仅管理员可用，可以查看任意成员的「我的」；每次查看留痕，并通过应用通知告知对方。
 */
import { useStore } from '@/store/useStore';
import { useViewingMember } from '@/store/hooks';
import { uid } from '@/lib/assistant/core';
import { canViewMember, rangeFromViewing, recordMemberView } from '@/lib/assistant/visibility';

const PILL = 'flex items-center gap-1.5 px-2 py-1.5 rounded-lg text-xs font-medium border transition-colors';
const pill = (on: boolean) => `${PILL} ${on ? 'border-primary bg-primary/5 text-primary' : 'border-border text-muted-foreground hover:text-foreground'}`;

export function DataRangeSwitch() {
  const { state, dispatch } = useStore();
  const { viewingMemberId, setViewingMember } = useViewingMember();
  const me = state.currentUser;
  const range = rangeFromViewing(viewingMemberId, me?.id);
  const members = state.members.filter(m => m.status === 'active' && m.id !== me?.id);

  function pick(id: string) {
    if (!me || !canViewMember(me, id)) return;
    const fresh = recordMemberView({ id: me.id, role: me.role, name: me.name }, id);
    setViewingMember(id);
    if (fresh) {
      const t = new Date();
      const hm = `${String(t.getHours()).padStart(2, '0')}:${String(t.getMinutes()).padStart(2, '0')}`;
      dispatch({ type: 'ADD_NOTIFICATION', payload: { id: uid('view'), type: 'mentioned', title: '管理员查看了你的个人界面', message: `${me.name} 在 ${hm} 查看了你的个人界面。管理员查看会留下记录。`, relatedId: '', relatedType: 'note', memberId: id, read: false, createdAt: t.toISOString() } });
    }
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
