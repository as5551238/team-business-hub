/**
 * 快速捕获自然语言解析（纯逻辑）
 *
 * 对标 Todoist "Quick Add"：输入一句话即可完成创建。
 * 示例：
 *   "明天 审核 供应商 @姜曼"  → 截止=明天, 负责人=姜曼, 标题="审核 供应商"
 *   "周五 提交 8D 报告 !紧急" → 截止=本周五, 优先级=urgent, 标题="提交 8D 报告"
 *   "月底 整理审核清单"       → 截止=本月最后一天
 *
 * 只做确定性规则匹配，不调用 LLM；无法识别的内容原样保留在标题中。
 */

export type CapturePriority = 'urgent' | 'high' | 'medium' | 'low';

export interface ParsedCapture {
  /** 去掉已识别标记后的标题 */
  title: string;
  /** YYYY-MM-DD；未识别为 null */
  dueDate: string | null;
  /** 匹配到的成员姓名；未识别为 null */
  leaderName: string | null;
  priority: CapturePriority | null;
  /** 识别到的标记（用于向用户展示"已识别"提示） */
  matched: string[];
}

const WEEKDAYS: Record<string, number> = { '1': 1, '2': 2, '3': 3, '4': 4, '5': 5, '6': 6, '7': 0, 一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 日: 0, 天: 0 };

export function toISODate(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function startOfDay(d: Date): Date {
  const x = new Date(d);
  x.setHours(0, 0, 0, 0);
  return x;
}

/** 距 now 最近的未来周几（含今天） */
function nextWeekday(now: Date, target: number, nextWeek = false): Date {
  const base = startOfDay(now);
  const cur = base.getDay();
  let diff = (target - cur + 7) % 7;
  if (nextWeek) {
    // 下周X：先跳到下周一再偏移
    const daysToNextMonday = ((8 - cur) % 7) || 7;
    diff = daysToNextMonday + ((target + 6) % 7);
  } else if (diff === 0 && base.getTime() < Date.now()) {
    // 今天就是该周几但已过零点逻辑不适用，保持今天
    diff = 0;
  }
  base.setDate(base.getDate() + diff);
  return base;
}

/**
 * 解析一句话捕获。
 * @param input    用户原始输入
 * @param now      基准时间（默认当前），便于测试
 * @param members  可选的成员姓名列表，用于精确匹配 @姓名
 */
export function parseNaturalCapture(input: string, now: Date = new Date(), members: string[] = []): ParsedCapture {
  let s = input.trim();
  const matched: string[] = [];
  let dueDate: string | null = null;
  let leaderName: string | null = null;
  let priority: CapturePriority | null = null;

  // ---- 负责人：@姓名 ----
  const atMatch = s.match(/@([\u4e00-\u9fa5A-Za-z·\s]{1,8}?)(?=\s|$|[!！,，;；])/);
  if (atMatch) {
    const raw = atMatch[1].trim();
    const hit = members.find(m => m === raw) ?? members.find(m => raw.includes(m)) ?? null;
    if (hit) {
      leaderName = hit;
      matched.push(`@${hit}`);
      s = s.replace(atMatch[0], ' ');
    }
  }

  // ---- 优先级标记 ----
  if (/[!！]\s*(紧急|urgent)/i.test(s) || /(^|\s)紧急(?=\s|$)/.test(s)) {
    priority = 'urgent';
    matched.push('紧急');
    s = s.replace(/[!！]\s*(紧急|urgent)/i, ' ').replace(/(^|\s)紧急(?=\s|$)/, ' ');
  } else if (/(^|\s)重要(?=\s|$)/.test(s)) {
    priority = 'high';
    matched.push('重要');
    s = s.replace(/(^|\s)重要(?=\s|$)/, ' ');
  } else if (/(^|\s)不急(?=\s|$)/.test(s)) {
    priority = 'low';
    matched.push('不急');
    s = s.replace(/(^|\s)不急(?=\s|$)/, ' ');
  }

  // ---- 日期 ----
  const base = startOfDay(now);
  const dateOf = (d: Date) => toISODate(d);

  // 相对天数：N天后
  const daysLater = s.match(/(\d{1,2})\s*天[后後]/);
  // 月日：3月5号 / 12-25 / 12/25
  const monthDay = s.match(/(\d{1,2})\s*[月\-\/]\s*(\d{1,2})\s*[号日]?/);
  // 单日：25号
  const dayOnly = s.match(/(^|\s)(\d{1,2})\s*[号日](?=\s|$)/);
  // 下周X / 本周X / 周X / 星期X（X 支持中文数字与 1-7，7=周日）
  const weekday = s.match(/(下下?周|本?周|星期)([1-7一二三四五六日天])/);
  // 口语日期
  let resolved: Date | null = null;
  if (/(^|\s)今天(?=\s|$)/.test(s)) { resolved = base; s = s.replace(/(^|\s)今天(?=\s|$)/, ' '); matched.push('今天'); }
  else if (/(^|\s)明天(?=\s|$)/.test(s)) { resolved = new Date(base); resolved.setDate(resolved.getDate() + 1); s = s.replace(/(^|\s)明天(?=\s|$)/, ' '); matched.push('明天'); }
  else if (/(^|\s)后天(?=\s|$)/.test(s)) { resolved = new Date(base); resolved.setDate(resolved.getDate() + 2); s = s.replace(/(^|\s)后天(?=\s|$)/, ' '); matched.push('后天'); }
  else if (/(^|\s)月底(?=\s|$)/.test(s)) { resolved = new Date(base.getFullYear(), base.getMonth() + 1, 0); s = s.replace(/(^|\s)月底(?=\s|$)/, ' '); matched.push('月底'); }
  else if (weekday) {
    const next = weekday[1].startsWith('下');
    const skipTwo = weekday[1] === '下下周';
    const target = WEEKDAYS[weekday[2]];
    resolved = nextWeekday(now, target, next);
    if (skipTwo) resolved.setDate(resolved.getDate() + 7);
    matched.push(weekday[0]);
    s = s.replace(weekday[0], ' ');
  } else if (monthDay) {
    const mo = Number(monthDay[1]);
    const da = Number(monthDay[2]);
    if (mo >= 1 && mo <= 12 && da >= 1 && da <= 31) {
      let d = new Date(base.getFullYear(), mo - 1, da);
      if (d < base) d = new Date(base.getFullYear() + 1, mo - 1, da); // 已过则明年
      resolved = d;
      matched.push(monthDay[0]);
      s = s.replace(monthDay[0], ' ');
    }
  } else if (dayOnly) {
    const da = Number(dayOnly[2]);
    if (da >= 1 && da <= 31) {
      let d = new Date(base.getFullYear(), base.getMonth(), da);
      if (d < base) d = new Date(base.getFullYear(), base.getMonth() + 1, da); // 已过则下月
      resolved = d;
      matched.push(dayOnly[2] + '号');
      s = s.replace(dayOnly[0], ' ');
    }
  }

  if (!resolved && daysLater) {
    const n = Number(daysLater[1]);
    if (n >= 1 && n <= 365) {
      resolved = new Date(base);
      resolved.setDate(resolved.getDate() + n);
      matched.push(daysLater[0]);
      s = s.replace(daysLater[0], ' ');
    }
  }

  if (resolved) dueDate = dateOf(resolved);

  // 清理多余空白
  const title = s.replace(/\s+/g, ' ').trim();

  return { title, dueDate, leaderName, priority, matched };
}

/** 将匹配结果转成一句可读提示，例如 "📅 明天 · 👤 姜曼" */
export function describeMatched(matched: string[]): string {
  return matched
    .map(m => m.startsWith('@') ? `👤 ${m}` : Wording[m] ?? `📅 ${m}`)
    .filter(Boolean)
    .join(' · ');
}

const Wording: Record<string, string> = {
  紧急: '🔴 紧急',
  重要: '🟠 重要',
  不急: '⚪ 不急',
};
