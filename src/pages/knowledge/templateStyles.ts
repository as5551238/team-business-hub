/**
 * 模版库界面共用的样式类
 * 沿用知识库现有页面的写法：圆角、边框、主色按钮；手机上输入框用 16 号字，避免聚焦时被自动放大。
 * 可点击的区域在电脑上不小于 36 像素；手机上（宽度小于 768 像素）不小于 44 像素，输入框不低于 44 像素（2026-12-19 减负）。
 */

export const TPL_INPUT = 'w-full min-w-0 min-h-[44px] md:min-h-0 border border-border rounded-lg px-3 py-2 text-[16px] sm:text-sm bg-card text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/20 disabled:opacity-60';
export const TPL_TEXTAREA = `${TPL_INPUT} min-h-[84px] resize-y leading-relaxed`;
export const TPL_BUTTON = 'inline-flex items-center justify-center gap-1.5 min-h-[44px] min-w-[44px] md:min-h-9 md:min-w-9 px-3 rounded-lg text-sm font-medium whitespace-nowrap transition-colors disabled:opacity-50 disabled:cursor-not-allowed';
export const TPL_BUTTON_PRIMARY = `${TPL_BUTTON} bg-primary text-primary-foreground hover:bg-primary/90`;
export const TPL_BUTTON_SECONDARY = `${TPL_BUTTON} border border-border text-foreground hover:bg-muted`;
export const TPL_BUTTON_DANGER = `${TPL_BUTTON} border border-red-200 bg-red-50 text-red-600 hover:bg-red-100 dark:border-red-900 dark:bg-red-950 dark:text-red-400`;
export const TPL_BUTTON_ICON = 'inline-flex items-center justify-center w-[44px] h-[44px] md:w-9 md:h-9 shrink-0 rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-50';
export const TPL_CARD = 'min-w-0 rounded-xl border border-border p-3 sm:p-4';
export const TPL_LABEL = 'block text-sm font-medium mb-1';
export const TPL_NOTE_INFO = 'rounded-lg border border-blue-200 bg-blue-50 text-blue-700 dark:border-blue-900 dark:bg-blue-950 dark:text-blue-300 px-3 py-2 text-xs leading-relaxed break-words';
export const TPL_NOTE_WARN = 'rounded-lg border border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-300 px-3 py-2 text-xs leading-relaxed break-words';
export const TPL_NOTE_OK = 'rounded-lg border border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-900 dark:bg-emerald-950 dark:text-emerald-300 px-3 py-2 text-xs leading-relaxed break-words';

/** 标签 */
export const TPL_TAG = 'inline-flex items-center rounded-full px-2 py-0.5 text-xs whitespace-nowrap';
export const TPL_TAG_MODEL = `${TPL_TAG} bg-violet-50 text-violet-700 dark:bg-violet-950 dark:text-violet-300`;
export const TPL_TAG_WORK = `${TPL_TAG} bg-emerald-50 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300`;
export const TPL_TAG_NEUTRAL = `${TPL_TAG} bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300`;
export const TPL_TAG_DRAFT = `${TPL_TAG} bg-orange-600 text-white font-semibold`;

/** 可以点选的按钮（阶段、页签、问题） */
export const TPL_CHOICE = 'min-h-[44px] min-w-[44px] md:min-h-9 md:min-w-9 rounded-lg border border-border text-sm text-foreground transition-colors inline-flex items-center justify-center';

/** 分栏：电脑上并排，手机上上下排列 */
export const TPL_COL_GRID: Record<number, string> = {
  2: 'grid grid-cols-1 sm:grid-cols-2 gap-3',
  3: 'grid grid-cols-1 sm:grid-cols-3 gap-3',
  4: 'grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3',
  5: 'grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-5 gap-3',
};

/** 格子：2×2 或 3×3 */
export const TPL_ZONE_GRID: Record<number, string> = {
  2: 'grid grid-cols-2 gap-2',
  3: 'grid grid-cols-3 gap-2',
};
