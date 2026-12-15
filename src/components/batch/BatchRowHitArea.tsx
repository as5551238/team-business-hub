/**
 * 批量模式下行首勾选框的可点范围。任务、目标、项目三个列表的视图共用。
 *
 * 勾选框的大小不变；外面这一层带内边距的包裹把可点范围向四周扩大：
 * 应用里最小的勾选框约 13 像素，四周各加 8 像素后不小于 28×28 像素。
 * 外边距取相反数，包裹在行里占的位置与原来的勾选框相同，行的排版不变。
 * 点在四周的内边距上，与点在勾选框上效果相同：只改变勾选，不会触发行本身的点击。
 * 功能开关关闭时不加这一层，界面与改动前一致。
 */
import type { ReactNode } from 'react';
import { isFeatureOn } from '@/lib/assistant/core';

/** 可点范围向四周扩大的像素数 */
export const BATCH_ROW_HIT_PADDING = 8;

export function BatchRowHitArea({ children, onHit }: { children: ReactNode; onHit: () => void }) {
  if (!isFeatureOn('batch')) return <>{children}</>;
  return (
    <span
      data-testid="batch-row-hit"
      className="inline-flex flex-shrink-0 items-center justify-center cursor-pointer"
      style={{ padding: BATCH_ROW_HIT_PADDING, margin: -BATCH_ROW_HIT_PADDING }}
      onClick={event => {
        // 不让这次点击继续传到行上（行上的点击在批量模式下会切换整行的选中）
        event.stopPropagation();
        // 点在勾选框上时由勾选框自己处理；这里只处理点在四周内边距上的情况
        if (event.target === event.currentTarget) onHit();
      }}
    >
      {children}
    </span>
  );
}
