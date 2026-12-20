/**
 * 知识库手机端减负用的两个小组件：默认收起的工具栏块、右下角的悬浮按钮。
 * 规则说明和其余工具在 mobileSlim.ts。
 */
import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';
import { usePhoneChromeClass } from './mobileSlim';

/** 手机上默认收起的工具栏块（搜索、筛选、次要操作），从页面右上角的「筛选和工具」或壳层顶栏的菜单里展开 */
export function PhoneTools({ children, label = '筛选和工具', testId, className }: {
  children: ReactNode;
  /** 这个块的名称（测量时写进结果） */
  label?: string;
  testId?: string;
  className?: string;
}) {
  return (
    <div
      data-testid={testId}
      data-k-chrome={label}
      className={cn(usePhoneChromeClass(), 'min-w-0 px-3 py-2 border-b border-border bg-muted/20 flex-shrink-0', className)}
    >
      {children}
    </div>
  );
}

/**
 * 手机上页面唯一的主动作按钮（右下角）。
 * 壳层在知识库页面不显示自己的悬浮按钮，本按钮放在右下角、底部导航的上方。
 * （原来的说明：壳层自钮不互相遮挡。
 */
export function KnowledgeFab({ label, icon, onClick, testId }: { label: string; icon: ReactNode; onClick: () => void; testId?: string }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      data-testid={testId}
      onClick={onClick}
      className="fixed right-4 z-30 inline-flex min-h-[48px] cursor-pointer items-center gap-2 rounded-full bg-primary pl-4 pr-5 text-sm font-medium text-primary-foreground shadow-lg active:bg-primary/90"
      /* 壳层在知识库页面不显示自己的悬浮按钮，所以只需要让开底部导航 */
      style={{ bottom: 'calc(env(safe-area-inset-bottom, 0px) + 76px)' }}
    >
      {icon}
      <span>{label}</span>
    </button>
  );
}
