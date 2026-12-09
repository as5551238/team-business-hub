/**
 * 甘特图 Tab
 *
 * 「个人聚焦与可见范围」开关打开时：打开页签就直接显示完整的甘特图（可以筛选、分组、拖动调整时间），
 * 不需要再点「打开甘特图」；这个按钮保留，用来全屏查看。
 * 开关关闭时与原来一样：上方是「打开甘特图」按钮，下方是甘特图预览。
 */
import { GlobalGanttView } from '../admin/GlobalGanttTab';
import { GanttModal } from '@/components/GanttModal';
import { isFeatureOn } from '@/lib/assistant/core';
import type { DashboardTabProps } from './shared';

const OPEN_BUTTON = 'text-xs px-2.5 py-1 rounded-lg bg-primary text-primary-foreground hover:bg-primary/90 transition-colors';

export default function GanttTab({ onOpenGantt }: DashboardTabProps) {
  if (!isFeatureOn('focus')) {
    return (
      <div className="space-y-4">
        <div className="bg-card rounded-xl border border-border shadow-sm">
          <div className="flex items-center justify-between p-4 border-b border-border">
            <span className="text-xs font-semibold text-muted-foreground">项目甘特图</span>
            <button className={OPEN_BUTTON} onClick={onOpenGantt}>打开甘特图</button>
          </div>
          <div className="p-2 max-h-[600px] overflow-auto">
            <GlobalGanttView />
          </div>
        </div>
      </div>
    );
  }
  return (
    <div className="space-y-3" data-testid="gantt-tab">
      <div className="bg-card rounded-xl border border-border shadow-sm p-3 flex flex-wrap items-center justify-between gap-3">
        <span className="text-xs font-semibold text-muted-foreground">项目甘特图</span>
        <span className="text-xs text-muted-foreground">拖动色条可以调整时间；需要全屏查看时点右侧按钮</span>
        <button className={OPEN_BUTTON} onClick={onOpenGantt}>打开甘特图</button>
      </div>
      {/* 甘特图在固定高度的区域里滚动，打开页签就能看到全部内容 */}
      <div className="bg-card rounded-xl border border-border shadow-sm overflow-hidden" style={{ height: 'calc(100vh - 270px)', minHeight: 420 }}>
        <GanttModal inline open onClose={() => {}} />
      </div>
    </div>
  );
}
