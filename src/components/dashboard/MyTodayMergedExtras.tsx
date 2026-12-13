/**
 * 「工作台合并」（开关 wbmerge）打开后，追加在「我的今日」最后的内容
 *
 * 「我的今日」原有的卡片全部保留、顺序不变，它们后面依次是：
 * 1. 本周和以后：原「后续计划」页签里的「即将到期」
 * 2. 团队工作量：原「其他」页签里的，只有管理员能看到；员工和经理的工作台里不出现
 * 3. 更多：默认收起，点开后是原「其他」页签里的常用网址、最近动态、回收站
 *
 * 原「其他」页签里的「快捷操作」由右上角悬浮的「新建」按钮承担，这里不再显示。
 * 几块内容各自加载、各自兜住错误：一块加载或出错不影响其他内容。
 */
import { Suspense, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { useStore } from '@/store/useStore';
import { isAdminRole } from '@/lib/roleUtils';
import { TabErrorBoundary } from '@/components/TabErrorBoundary';
import { lazyLoad } from '@/lib/lazyLoad';

const WeekAndBeyondCard = lazyLoad(() => import('./WeekAndBeyondCard'));
const TeamWorkloadCard = lazyLoad(() => import('@/pages/dashboard/OtherTab').then(m => ({ default: m.TeamWorkloadCard })));
// 「更多」里的三块内容与原「其他」页签是同一份界面，点开「更多」时才加载
const MergedOtherSections = lazyLoad(() => import('@/pages/dashboard/OtherTab').then(m => ({ default: m.MergedOtherSections })));

interface MyTodayMergedExtrasProps {
  onOpenDetail: (id: string, type: 'goal' | 'project' | 'task') => void;
}

export default function MyTodayMergedExtras({ onOpenDetail }: MyTodayMergedExtrasProps) {
  const { state } = useStore();
  const [moreOpen, setMoreOpen] = useState(false);
  // 团队工作量只给管理员看，与「个人聚焦与可见范围」开关无关：员工和经理这里不渲染任何内容
  const showTeamWorkload = isAdminRole(state.currentUser?.role);

  return (
    <div className="mt-5 space-y-5" data-testid="my-today-merged-extras">
      <TabErrorBoundary name="本周和以后">
        <Suspense fallback={null}>
          <WeekAndBeyondCard onOpenDetail={onOpenDetail} />
        </Suspense>
      </TabErrorBoundary>

      {showTeamWorkload && (
        <TabErrorBoundary name="团队工作量">
          <Suspense fallback={null}>
            <TeamWorkloadCard />
          </Suspense>
        </TabErrorBoundary>
      )}

      <section data-testid="my-today-more-section">
        <button
          type="button"
          aria-expanded={moreOpen}
          data-testid="my-today-more-toggle"
          onClick={() => setMoreOpen(open => !open)}
          className="w-full flex items-center justify-center gap-2 min-h-[44px] px-4 py-3 rounded-xl border border-dashed border-border text-sm font-medium text-muted-foreground hover:text-foreground hover:bg-muted/40 transition-colors"
        >
          <span>更多</span>
          {!moreOpen && <span className="text-xs font-normal">常用网址、最近动态、回收站</span>}
          <ChevronDown size={16} className={`transition-transform ${moreOpen ? 'rotate-180' : ''}`} />
        </button>
        {moreOpen && (
          <TabErrorBoundary name="更多">
            <Suspense fallback={<div className="py-6 text-center text-sm text-muted-foreground">加载中...</div>}>
              <div className="mt-4">
                <MergedOtherSections onOpenDetail={onOpenDetail} />
              </div>
            </Suspense>
          </TabErrorBoundary>
        )}
      </section>
    </div>
  );
}
