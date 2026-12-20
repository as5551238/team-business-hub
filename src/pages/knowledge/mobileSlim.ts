/**
 * 知识库在手机上的减负（2026-12-19，用户确认：手机上所有页面都减负）
 *
 * - 每个页面只留一个主要操作，放在右下角的悬浮按钮上，不滚动就能点到；
 * - 搜索、筛选、视图切换、外部信息连接这些次要操作放进默认收起的工具栏块（PhoneTools，见 mobileSlimUi.tsx）；
 * - 左侧的文件夹一栏改成页面顶部的下拉；笔记编辑器占满整个屏幕，只留一条顶栏。
 * 电脑宽度（不小于 768 像素）下这些都不生效，界面与原来相同。
 *
 * data-k-chrome 是这些区域的标记，只用于测量「非操作区域占比」（.temp/qdemo/shots-slim-k.cjs）。
 */
import { useEffect, useRef } from 'react';
import { useIsPhoneWidth } from '@/lib/mobileTasksView';
import { useBatchModeActive, useChromeCollapsed } from '@/lib/mobileUiState';
import { cn } from '@/lib/utils';

/** 现在是否按手机的减负样式显示知识库（宽度小于 768 像素） */
export function useKnowledgePhone(): boolean {
  return useIsPhoneWidth();
}

/**
 * 默认收起的工具栏块的类名。
 *
 * 工具栏块带 page-chrome 类名：壳层发现页面里有这样的块，会给页面加上 data-mobile-chrome='collapsed' 把它收起
 * （样式在 index.css），从壳层顶栏的「更多操作」菜单里展开。
 * 壳层只在切换页面的那一次检查页面里有没有 .page-chrome；知识库是按需加载的，第一次进入时壳层检查到的还是「加载中」，
 * 之后不会再检查。所以这里同时按同一个状态加上 hidden，页面自己也能收起和展开（页面顶部的「筛选和工具」按钮），
 * 第一次进入时不会把工具栏全部摊开。批量模式下壳层强制展开，这里保持一致。
 */
export function usePhoneChromeClass(): string {
  const isPhone = useIsPhoneWidth();
  const collapsed = useChromeCollapsed();
  const batchActive = useBatchModeActive();
  return cn(isPhone && 'page-chrome', isPhone && collapsed && !batchActive && 'hidden');
}

/** 手机上下拉框：可点区域不小于 44×44 像素，文字不小于 12 像素 */
export const PHONE_SELECT = 'min-h-[44px] min-w-0 max-w-full appearance-none rounded-lg border border-border bg-card px-3 pr-8 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary/20';
/** 手机上带边框的按钮：可点区域不小于 44×44 像素 */
export const PHONE_BUTTON = 'inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-lg border border-border px-3 text-sm font-medium text-foreground';

/** 下拉框选了「+ 新建文件夹」：弹出输入框，返回新文件夹的名称；取消时返回空字符串 */
export function pickFolder(value: string): string {
  if (value !== '__new__') return value;
  const name = typeof window === 'undefined' ? null : window.prompt('输入新文件夹名称：');
  return name && name.trim() ? name.trim() : '';
}

/**
 * 壳层顶栏菜单里的「搜索」：页面收到 tbh-focus-filter 事件后把焦点放进搜索框。
 * 只在手机上监听：电脑上的这个事件是给任务、目标页的搜索快捷键用的，知识库原来不响应，保持不变。
 * beforeFocus：聚焦前要做的事（例如正在编辑笔记时先回到列表）。
 */
export function useFocusSearchOnRequest(isPhone: boolean, beforeFocus?: () => void): void {
  // 每次界面更新后的最新函数放进 ref：事件的监听只在手机样式开关变化时重新注册
  const beforeFocusRef = useRef(beforeFocus);
  useEffect(() => { beforeFocusRef.current = beforeFocus; });
  useEffect(() => {
    if (!isPhone) return;
    const onFocus = () => {
      beforeFocusRef.current?.();
      // 等工具栏块显示出来再聚焦
      window.setTimeout(() => {
        document.querySelector<HTMLInputElement>('main input[data-search-input]')?.focus();
      }, 0);
    };
    window.addEventListener('tbh-focus-filter', onFocus);
    return () => window.removeEventListener('tbh-focus-filter', onFocus);
  }, [isPhone]);
}
