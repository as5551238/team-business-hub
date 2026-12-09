/**
 * 优化布局的手机版外壳（屏幕宽度小于 768 像素时，替代左侧栏；见 DemoShell）
 *
 * 这个文件只有三样东西，不含界面：判断窄屏的 hook、快捷操作的类型、视角切换的类型。
 * 界面在 DemoMobileTopbar（顶部标题栏）和 DemoMobileNav（底部导航栏、「＋」的面板、「更多」抽屉）里。
 */
import { useSyncExternalStore } from 'react';

/** 手机版外壳生效的最大屏幕宽度（像素）。768 及以上保持原来的左侧栏，与现有布局手机版的断点相同 */
export const DEMO_MOBILE_MAX_WIDTH = 767;

const QUERY = `(max-width: ${DEMO_MOBILE_MAX_WIDTH}px)`;

/** 屏幕跨过断点时通知组件重新读取：媒体查询的变化和窗口尺寸变化都监听（测试环境里可能没有 matchMedia） */
function subscribe(onChange: () => void): () => void {
  const mql = typeof window.matchMedia === 'function' ? window.matchMedia(QUERY) : null;
  mql?.addEventListener?.('change', onChange);
  window.addEventListener('resize', onChange);
  return () => {
    mql?.removeEventListener?.('change', onChange);
    window.removeEventListener('resize', onChange);
  };
}

/** 是否为窄屏。读窗口宽度：真实浏览器里它与上面的媒体查询结果一致 */
function isNarrow(): boolean {
  return window.innerWidth <= DEMO_MOBILE_MAX_WIDTH;
}

/** 屏幕宽度小于 768 像素时为 true，跨过断点时自动更新 */
export function useDemoNarrowScreen(): boolean {
  return useSyncExternalStore(subscribe, isNarrow, () => false);
}

/** 手机版底部「＋」面板里的三个动作 */
export type DemoQuickAction =
  /** 记一条：进入工作台，把光标放到「收进任何东西」的输入框 */
  | 'capture'
  /** 新建项目：进入项目中心 */
  | 'project'
  /** 写进展：进入目标页 */
  | 'progress';

/** 「我的视角 / 管理者视角」的当前状态；两者都不是（例如正在查看某位成员）时为 null */
export interface DemoViewSwitch {
  current: 'me' | 'team' | null;
  onChange: (target: 'me' | 'team') => void;
}
