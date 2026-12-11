/**
 * 日期工具：按本地日历取日期。
 *
 * 截止日期、开始日期等在项目里按本地日期（YYYY-MM-DD）保存和比较。
 * `toISOString()` 给出的是世界时，北京时间 0 点到 8 点之间会比本地日期早一天，
 * 所以凡是表示「今天」或「某个时间所在日期」的地方都应经过这里，不要直接截取 `toISOString()`。
 */

const two = (n: number) => String(n).padStart(2, '0');

/**
 * 某个时间在本地日历上的日期（YYYY-MM-DD）；时间无效时返回空字符串，不报错。
 * 「今天」请用 lib/assistant/core 的 todayISO，它是对本函数的调用。
 */
export function toLocalDateISO(date: Date): string {
  if (Number.isNaN(date.getTime())) return '';
  return `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`;
}
