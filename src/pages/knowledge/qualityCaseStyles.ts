/**
 * 质量问题库界面共用的样式类
 * 沿用知识库现有页面的写法：圆角、边框、主色按钮；手机上输入框用 16 号字，避免聚焦时被自动放大。
 * 手机上（宽度小于 768 像素）按钮和输入框不低于 44 像素，电脑上保持原来的大小（2026-12-19 减负）。
 */
import type { QualityCaseStatus } from '@/lib/qualityCase';

export const QC_INPUT = 'w-full min-w-0 min-h-[44px] md:min-h-0 border border-border rounded-lg px-3 py-2 text-[16px] sm:text-sm bg-card text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/20 disabled:opacity-60';
export const QC_TEXTAREA = `${QC_INPUT} min-h-[88px] resize-y leading-relaxed`;
export const QC_BUTTON = 'inline-flex items-center justify-center gap-1.5 min-h-[44px] min-w-[44px] md:min-h-9 md:min-w-9 px-3 rounded-lg text-sm font-medium whitespace-nowrap transition-colors disabled:opacity-50 disabled:cursor-not-allowed';
export const QC_BUTTON_PRIMARY = `${QC_BUTTON} bg-primary text-primary-foreground hover:bg-primary/90`;
export const QC_BUTTON_SECONDARY = `${QC_BUTTON} border border-border text-foreground hover:bg-muted`;
export const QC_BUTTON_DANGER = `${QC_BUTTON} border border-red-200 bg-red-50 text-red-600 hover:bg-red-100 dark:border-red-900 dark:bg-red-950 dark:text-red-400`;
export const QC_ICON_BUTTON = 'inline-flex items-center justify-center w-[44px] h-[44px] md:w-9 md:h-9 shrink-0 rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground';
export const QC_CARD = 'min-w-0 rounded-xl border border-border p-3 sm:p-4';
export const QC_SECTION = 'rounded-lg bg-primary/10 text-primary text-xs font-medium px-3 py-1.5';
export const QC_LABEL = 'block text-sm font-medium mb-1';
export const QC_NOTE_INFO = 'rounded-lg border border-blue-200 bg-blue-50 text-blue-700 dark:border-blue-900 dark:bg-blue-950 dark:text-blue-300 px-3 py-2 text-xs leading-relaxed';
export const QC_NOTE_WARN = 'rounded-lg border border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-300 px-3 py-2 text-xs leading-relaxed';

export const QC_STATUS_CLASS: Record<QualityCaseStatus, string> = {
  processing: 'bg-blue-50 text-blue-600 dark:bg-blue-950 dark:text-blue-400',
  tracking: 'bg-amber-50 text-amber-600 dark:bg-amber-950 dark:text-amber-400',
  pending: 'bg-red-50 text-red-600 dark:bg-red-950 dark:text-red-400',
  closed: 'bg-emerald-50 text-emerald-600 dark:bg-emerald-950 dark:text-emerald-400',
};

/** 图表配色（柱状图和占比图共用） */
export const QC_CHART_COLORS = ['#1e40af', '#7c3aed', '#0e7490', '#b45309', '#be185d', '#475569', '#15803d', '#b91c1c'];
