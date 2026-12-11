/**
 * 工作台合并（开关 wbmerge）的页签规则，只放规则、不依赖界面
 *
 * 「后续计划」「其他」两个页签并入「我的今日」：
 * - 页签栏和手机端「更多」里不再出现这两个页签
 * - 有地方请求打开它们时（包括保存在会话存储里的请求和事件），改为显示「我的今日」
 *
 * 开关关闭时，下面两个函数都原样返回传入的内容，页签与原来一致。
 */

/** 已经并入「我的今日」的页签 */
export const MERGED_DASHBOARD_TABS: readonly string[] = ['plans', 'other'];

/** 页签列表里的一项：可以是页签名本身，也可以是带页签名的对象（例如标签栏用的「名称 + 图标」） */
type TabLike = string | { key: string };

/**
 * 从页签列表里去掉已经并入「我的今日」的页签；其余页签的顺序不变
 */
export function withoutMergedTabs<T extends TabLike>(tabs: T[], merged: boolean): T[] {
  return merged ? tabs.filter(tab => !MERGED_DASHBOARD_TABS.includes(typeof tab === 'string' ? tab : tab.key)) : tabs;
}

/**
 * 工作台实际显示的页签：请求显示的页签已经并入「我的今日」时，改为「我的今日」。
 * 其余页签原样返回，由调用方继续按可见范围处理。
 */
export function mergeDashboardTab<T extends string>(tab: T, merged: boolean): T | 'myToday' {
  return merged && MERGED_DASHBOARD_TABS.includes(tab) ? 'myToday' : tab;
}
