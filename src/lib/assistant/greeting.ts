/**
 * TBH 助手层 · 开场问候
 *
 * 打开工作台时的一张问候卡。内容来自可选的内容库，并根据当天的情况选择：
 * 忙乱时给鼓励，顺利时一起高兴，周一引导从容开始，周五引导回顾。
 * 短句全部为原创，不引用真实人物。可随时关闭。
 */
import { loadJSON, saveJSON, todayISO } from './core';
import { type WinItem } from './priorities';

export type QuoteLib = 'team' | 'quality' | 'peer' | 'fun' | 'classic';
export const QUOTE_LIBS: { k: QuoteLib; n: string; d: string }[] = [
  { k: 'team', n: '团队喜讯', d: '来自业务闭环和团队的真实进展' },
  { k: 'quality', n: '质量与工作智慧', d: '贴合制造与质量管理场景' },
  { k: 'peer', n: '同行的一句话', d: '团队成员贡献，管理员审核' },
  { k: 'fun', n: '轻松一刻', d: '行业冷知识' },
  { k: 'classic', n: '经典励志', d: '默认少量' },
];
export type QuoteCtx = 'usual' | 'busy' | 'smooth' | 'monday' | 'friday';
export interface Quote { lib: QuoteLib; text: string; more: string; tags: QuoteCtx[]; team?: boolean }

export const QUOTES: Quote[] = [
  { lib: 'team', text: '团队花园又长出了新叶子。', more: '每片叶子都是大家一起推进的一个闭环节点。', tags: ['usual', 'smooth'], team: true },
  { lib: 'quality', text: '质量不是检查出来的，是在每一步里做出来的。', more: '今天的小目标可以很小：把一件事做扎实。', tags: ['usual', 'monday'] },
  { lib: 'quality', text: '没有度量的改进，只是感觉。', more: '如果今天有一件事值得确认，就为它找一个数字。', tags: ['usual'] },
  { lib: 'quality', text: '发现问题的那一刻，是最便宜的时刻。', more: '今天遇到的麻烦，也许正是明天省下的返工。', tags: ['busy'] },
  { lib: 'quality', text: '慢一点做对，比快一点返工要省时间。', more: '忙的时候，先做最重要的那一件。', tags: ['busy'] },
  { lib: 'quality', text: '把有效的做法写下来，它才真正属于团队。', more: '周五适合回顾：这周有什么值得留下？', tags: ['friday'] },
  { lib: 'peer', text: '「忙不过来的时候，先挑一件 30 分钟能完成的事开始。」', more: '—— 来自同行伙伴', tags: ['busy'] },
  { lib: 'peer', text: '「审核前把清单过一遍，比现场翻资料从容得多。」', more: '—— 来自同行伙伴', tags: ['usual'] },
  { lib: 'peer', text: '「周五下午留 20 分钟写几句复盘，下周会轻松很多。」', more: '—— 来自同行伙伴', tags: ['friday'] },
  { lib: 'peer', text: '「帮同事解决一个小问题，比自己闷头做半天更有收获。」', more: '—— 来自同行伙伴', tags: ['smooth'] },
  { lib: 'fun', text: '「PDCA」的「检查」一步常被人跳过——但正是它让改进从「做了」变成「有效」。', more: '整体业务把这一步单独列成一个阶段。', tags: ['usual'] },
  { lib: 'fun', text: '一句轻松的：今天的第二杯咖啡不算加班。', more: '节奏也是生产力的一部分。', tags: ['busy'] },
  { lib: 'classic', text: '不需要一下子做完很多事，先做好眼前的一件。', more: '今天只挑三件要紧的事。', tags: ['busy', 'monday'] },
  { lib: 'classic', text: '进步往往是看不见的，直到你回头看。', more: '周五的回顾会帮你看见它。', tags: ['friday'] },
  { lib: 'classic', text: '认真做过的事，不会白费。', more: '新的一周，从容开始。', tags: ['monday', 'usual'] },
];

export interface GreetingSettings { libs: QuoteLib[]; frequency: 'daily' | 'monday' | 'always' | 'off' }
const SETTINGS_KEY = 'tbh-greeting-settings';
const SEEN_KEY = 'tbh-greeting-seen';
const DEFAULTS: GreetingSettings = { libs: ['team', 'quality', 'peer', 'fun', 'classic'], frequency: 'daily' };

/** 按时段返回问候语（开场问候卡用；不再固定写「早上好」） */
export function helloByHour(hour: number = new Date().getHours()): string {
  if (hour < 6) return '夜深了';
  if (hour < 12) return '早上好';
  if (hour < 14) return '中午好';
  if (hour < 18) return '下午好';
  return '晚上好';
}

export function getGreetingSettings(): GreetingSettings {
  const raw = loadJSON<Partial<GreetingSettings> | null>(SETTINGS_KEY, {});
  const v = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  const validLibs = QUOTE_LIBS.map(l => l.k);
  const libs = Array.isArray(v.libs) ? v.libs.filter((x): x is QuoteLib => validLibs.includes(x)) : [];
  const frequency = ['daily', 'monday', 'always', 'off'].includes(v.frequency as string) ? v.frequency as GreetingSettings['frequency'] : DEFAULTS.frequency;
  return { libs: libs.length ? libs : DEFAULTS.libs, frequency };
}
export function setGreetingSettings(s: GreetingSettings): void { saveJSON(SETTINGS_KEY, s); }

/** 根据当天的真实情况判断语境 */
export function inferContext(input: { overdue?: number; winsToday?: number; weekday?: number }): QuoteCtx {
  const weekday = input.weekday ?? new Date().getDay();
  if ((input.overdue ?? 0) >= 3) return 'busy';
  if ((input.winsToday ?? 0) > 0) return 'smooth';
  if (weekday === 1) return 'monday';
  if (weekday === 5) return 'friday';
  return 'usual';
}

/**
 * 选择一条内容：优先选符合当天语境的，其次是通用内容；seed 用于「换一条」。
 * 语境下找不到时退回到任意已启用的内容库。
 */
export function pickQuote(settings: GreetingSettings, ctx: QuoteCtx, seed = 0): Quote | null {
  const pool = QUOTES.filter(q => settings.libs.includes(q.lib));
  if (!pool.length) return null;
  const fit = pool.filter(q => q.tags.includes(ctx));
  const list = fit.length ? fit : pool;
  return list[Math.abs(seed) % list.length];
}

/** 今天是否应该显示开场问候 */
export function shouldShowGreeting(settings: GreetingSettings, today: string = todayISO(), weekday = new Date().getDay()): boolean {
  if (settings.frequency === 'off') return false;
  if (settings.frequency === 'always') return true;
  const seen = loadJSON<string>(SEEN_KEY, '');
  if (settings.frequency === 'daily') return seen !== today;
  return weekday === 1 && seen !== today; // monday
}
export function markGreetingSeen(today: string = todayISO()): void { saveJSON(SEEN_KEY, today); }

/** 根据今天做成的事生成一句团队喜讯 */
export function teamNewsLine(gardenNow: number, gardenGoal: number, wins: WinItem[]): string {
  if (wins.length) return `今天已经做成了 ${wins.length} 件事，最近的一件是「${wins[0].title}」。`;
  return `团队花园已经长出 ${gardenNow} 片叶子（目前只统计本机的记录），本月目标 ${gardenGoal} 片。`;
}
