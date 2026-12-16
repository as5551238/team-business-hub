/* eslint-disable react-refresh/only-export-components */
/**
 * 事项模板的窗口共用的外壳与小提示。这个文件很小，被按需加载的窗口引用。
 */
import React, { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';

export const KIND_LABEL = { goal: '目标', project: '项目', task: '任务' } as const;

/** 应用右上角的轻提示（与应用里其他操作用的是同一个提示组件） */
export function toast(message: string, type: 'success' | 'info' | 'error' = 'success'): void {
  try { window.dispatchEvent(new CustomEvent('tbh-toast', { detail: { message, type } })); } catch { /* 环境不支持时忽略 */ }
}

/** 应用内的窗口：遮罩点击或按 Esc 关闭，右上角有关闭按钮。手机上贴底显示，电脑上居中 */
export function DialogShell({ testId, title, onClose, children, footer }: { testId: string; title: string; onClose: () => void; children: React.ReactNode; footer?: React.ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  // 关闭函数每次渲染都会变：只在打开时聚焦一次，Esc 用最新的关闭函数（否则上层一重新渲染，输入框的光标就会被抢走）
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => { ref.current?.focus(); }, []);
  // 窗口里的按键不再传到页面的全局快捷键；Esc 在这里直接关闭窗口
  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') closeRef.current();
    e.stopPropagation();
  };
  return createPortal(
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center sm:p-4">
      <div className="fixed inset-0 bg-black/50" onClick={onClose} />
      <div role="dialog" aria-modal="true" aria-label={title} tabIndex={-1} ref={ref} data-testid={testId} onKeyDown={onKeyDown} className="relative bg-card rounded-t-xl sm:rounded-xl shadow-xl border border-border w-full sm:max-w-lg max-h-[92vh] flex flex-col outline-none">
        <div className="flex items-center justify-between px-4 pt-4 pb-2">
          <h3 className="font-semibold text-base">{title}</h3>
          <button type="button" aria-label="关闭" className="p-2 -mr-2 rounded hover:bg-accent cursor-pointer min-h-[36px] min-w-[36px] flex items-center justify-center" onClick={onClose}><X size={16} /></button>
        </div>
        <div className="px-4 pb-3 overflow-y-auto flex-1">{children}</div>
        {footer && <div className="sticky bottom-0 px-4 py-3 border-t border-border bg-card rounded-b-xl">{footer}</div>}
      </div>
    </div>,
    document.body,
  );
}

export const inputClass = 'w-full rounded-lg border border-border bg-background px-3 py-2 text-sm min-h-[40px]';
export const primaryButtonClass = 'rounded-lg px-4 py-2 text-sm font-medium bg-primary text-primary-foreground hover:bg-primary/90 transition-colors min-h-[40px] cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed';
export const secondaryButtonClass = 'rounded-lg px-3 py-2 text-sm border border-border hover:bg-accent transition-colors min-h-[40px] cursor-pointer';
