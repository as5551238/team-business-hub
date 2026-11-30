/**
 * useFocusTrap — 焦点陷阱 Hook
 *
 * 当模态框/对话框打开时，将 Tab 键焦点限制在容器内部循环，
 * 防止键盘用户逸出到背景页面。
 *
 * 用法：
 *   const ref = useRef<HTMLDivElement>(null);
 *   useFocusTrap(ref, open);
 *   return <div ref={ref}>...</div>
 *
 * 功能：
 * 1. 打开时自动聚焦容器内第一个可聚焦元素
 * 2. Tab/Shift+Tab 在容器内循环
 * 3. 关闭时恢复之前的焦点
 */
import { useEffect, type RefObject } from 'react';

const FOCUSABLE_SELECTOR = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled]):not([type="hidden"])',
  'textarea:not([disabled])',
  'select:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
  '[contenteditable="true"]',
].join(', ');

export function useFocusTrap(
  containerRef: RefObject<HTMLElement | null>,
  active: boolean,
  options?: { initialFocusSelector?: string }
): void {
  useEffect(() => {
    if (!active) return;
    const container = containerRef.current;
    if (!container) return;

    // 保存当前焦点，用于关闭时恢复
    const previouslyFocused = document.activeElement as HTMLElement | null;

    // 聚焦容器内第一个可聚焦元素（或指定的初始焦点）
    const focusInitial = () => {
      if (options?.initialFocusSelector) {
        const el = container.querySelector<HTMLElement>(options.initialFocusSelector);
        if (el) { el.focus(); return; }
      }
      const focusable = container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR);
      if (focusable.length > 0) {
        focusable[0].focus();
      } else {
        // 容器本身可聚焦
        container.setAttribute('tabindex', '-1');
        container.focus();
      }
    };

    // 延迟一帧确保 DOM 已渲染
    const rafId = requestAnimationFrame(focusInitial);

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Tab') return;

      const focusable = container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR);
      if (focusable.length === 0) {
        e.preventDefault();
        return;
      }

      const first = focusable[0];
      const last = focusable[focusable.length - 1];

      if (e.shiftKey) {
        // Shift+Tab: 从第一个 → 循环到最后一个
        if (document.activeElement === first || !container.contains(document.activeElement)) {
          e.preventDefault();
          last.focus();
        }
      } else {
        // Tab: 从最后一个 → 循环到第一个
        if (document.activeElement === last || !container.contains(document.activeElement)) {
          e.preventDefault();
          first.focus();
        }
      }
    };

    container.addEventListener('keydown', handleKeyDown);

    return () => {
      cancelAnimationFrame(rafId);
      container.removeEventListener('keydown', handleKeyDown);
      // 恢复之前的焦点
      if (previouslyFocused && typeof previouslyFocused.focus === 'function') {
        previouslyFocused.focus();
      }
    };
  }, [active, containerRef, options?.initialFocusSelector]);
}
