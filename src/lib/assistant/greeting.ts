/**
 * TBH 助手层 · 开场问候
 *
 * 打开工作台时的一张问候卡。内容来自可选的内容库，并根据当天的情况选择：
 * 忙乱时给鼓励，顺利时一起高兴，周一引导从容开始，周五引导回顾。
 * 短句全部为原创，不引用真实人物。可随时关闭。
 */
import { loadJSON, saveJSON, todayISO } from './core';
import { type WinItem } from './priorities';

export type QuoteLib = 'team' | 'quality' | 'peer' | 'fun' | 'classic' | 'ancient' | 'bilingual' | 'soup' | 'motto';
export const QUOTE_LIBS: { k: QuoteLib; n: string; d: string }[] = [
  { k: 'team', n: '团队喜讯', d: '来自业务闭环和团队的真实进展' },
  { k: 'quality', n: '质量与工作智慧', d: '贴合制造与质量管理场景' },
  { k: 'peer', n: '同行的一句话', d: '团队成员贡献，管理员审核' },
  { k: 'fun', n: '轻松一刻', d: '行业冷知识' },
  { k: 'classic', n: '经典励志', d: '默认少量' },
  // 以下四类为「问候自选」新增，默认关闭，由每位成员自己选择
  { k: 'ancient', n: '古文名句', d: '经典古文，配一句白话解释' },
  { k: 'bilingual', n: '中英文励志短句', d: '中英对照，简短有力' },
  { k: 'soup', n: '心灵鸡汤', d: '温暖、减压的短句' },
  { k: 'motto', n: '我的座右铭', d: '自己写，可以写多条，每天最多出现一次' },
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
  // 古文名句：more 为白话解释
  { lib: 'ancient', text: '不积跬步，无以至千里。', more: '不走一小步，就到不了千里之外。事情是一点点做成的。', tags: ['usual', 'monday'] },
  { lib: 'ancient', text: '千里之行，始于足下。', more: '再远的事情，也要从眼前这一步开始。', tags: ['monday'] },
  { lib: 'ancient', text: '凡事预则立，不预则废。', more: '有准备的事容易做成，没有准备的事容易落空。', tags: ['usual'] },
  { lib: 'ancient', text: '知之愈明，则行之愈笃。', more: '理解得越清楚，做起来就越踏实。', tags: ['smooth'] },
  { lib: 'ancient', text: '博学之，审问之，慎思之，明辨之，笃行之。', more: '多学、多问、想清楚、分明白，然后认真去做。', tags: ['usual'] },
  { lib: 'ancient', text: '工欲善其事，必先利其器。', more: '想做好一件事，先把方法和工具准备好。', tags: ['busy'] },
  { lib: 'ancient', text: '吾日三省吾身。', more: '每天回头看一看，哪里做得好，哪里可以更好。', tags: ['friday'] },
  { lib: 'ancient', text: '过而能改，善莫大焉。', more: '出了错能改正，就是最大的进步。', tags: ['busy'] },
  { lib: 'ancient', text: '锲而不舍，金石可镂。', more: '坚持下去，再难的事也能做成。', tags: ['busy', 'usual'] },
  { lib: 'ancient', text: '一张一弛，文武之道也。', more: '紧一段、松一段，才是能长久的工作节奏。', tags: ['friday'] },
  { lib: 'ancient', text: '路虽远，行则将至；事虽难，做则必成。', more: '路远不怕，走就能到；事难不怕，做就能成。', tags: ['monday', 'usual'] },
  // 中英文励志短句
  { lib: 'bilingual', text: '把一件事做扎实。Do one thing well.', more: '今天把最要紧的一件事做完整。', tags: ['usual'] },
  { lib: 'bilingual', text: '先完成，再完美。Done is better than perfect.', more: '先交出一版，再慢慢改进。', tags: ['busy'] },
  { lib: 'bilingual', text: '每天进步一点点。A little progress every day.', more: '哪怕只前进一小步。', tags: ['usual', 'monday'] },
  { lib: 'bilingual', text: '难的事，拆开就不难。Break it down.', more: '把大事拆成几件小事，逐件完成。', tags: ['busy'] },
  { lib: 'bilingual', text: '休息也是工作的一部分。Rest is part of the work.', more: '忙的时候，别忘了喘口气。', tags: ['busy'] },
  { lib: 'bilingual', text: '问得好，等于答对了一半。A good question is half the answer.', more: '遇到卡点，先把问题问清楚。', tags: ['usual'] },
  { lib: 'bilingual', text: '今天的事，今天清一件。Clear one thing today.', more: '只清一件就很好。', tags: ['usual'] },
  { lib: 'bilingual', text: '慢一点没关系，方向对就好。Direction matters more than speed.', more: '确认方向，再加快。', tags: ['busy'] },
  { lib: 'bilingual', text: '回头看一眼，会走得更远。Look back to go further.', more: '周五花几分钟回顾本周。', tags: ['friday'] },
  { lib: 'bilingual', text: '新的一周，从容开始。Start the week calmly.', more: '先想清楚这周最重要的三件事。', tags: ['monday'] },
  { lib: 'bilingual', text: '做对了，就把它写下来。Write down what works.', more: '有效的做法值得留给团队。', tags: ['friday', 'smooth'] },
  // 心灵鸡汤
  { lib: 'soup', text: '今天的努力，是明天的底气。', more: '不用一下子做完很多事。', tags: ['usual'] },
  { lib: 'soup', text: '慢一点没关系，方向对就好。', more: '忙乱的时候，先确认方向。', tags: ['busy'] },
  { lib: 'soup', text: '你比昨天的自己又多走了一步。', more: '和自己的昨天比，不和别人比。', tags: ['usual', 'smooth'] },
  { lib: 'soup', text: '把今天过好，就是对明天最好的准备。', more: '先做眼前这一件。', tags: ['monday', 'usual'] },
  { lib: 'soup', text: '累了就歇一歇，事情不会跑掉。', more: '节奏也是生产力的一部分。', tags: ['busy', 'friday'] },
  { lib: 'soup', text: '每一件认真做完的小事，都算数。', more: '今天完成的那件小事，也值得记一笔。', tags: ['smooth', 'friday'] },
  { lib: 'soup', text: '不必事事完美，重要的是持续推进。', more: '先推进，再完善。', tags: ['busy'] },
  { lib: 'soup', text: '给自己一点耐心，也给同事一点耐心。', more: '顺利的协作，从耐心开始。', tags: ['usual', 'smooth'] },
];

export interface GreetingSettings { libs: QuoteLib[]; frequency: 'daily' | 'monday' | 'always' | 'off'; mottos?: string[] }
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

const isObj = (v: unknown): v is Partial<GreetingSettings> => !!v && typeof v === 'object' && !Array.isArray(v);
/**
 * 读取问候设置。传入用户编号时按人保存；这位成员还没有保存过的话，
 * 沿用本机原来的整体设置（升级后不丢失原来的选择）。
 */
export function getGreetingSettings(userId?: string): GreetingSettings {
  const own = loadJSON<Partial<GreetingSettings> | null>(userKey(SETTINGS_KEY, userId), null);
  const legacy = userId && own === null ? loadJSON<Partial<GreetingSettings> | null>(SETTINGS_KEY, null) : null;
  const v: Partial<GreetingSettings> = isObj(own) ? own : isObj(legacy) ? legacy : {};
  const validLibs = QUOTE_LIBS.map(l => l.k);
  const libs = Array.isArray(v.libs) ? v.libs.filter((x): x is QuoteLib => validLibs.includes(x)) : [];
  const frequency = ['daily', 'monday', 'always', 'off'].includes(v.frequency as string) ? v.frequency as GreetingSettings['frequency'] : DEFAULTS.frequency;
  const mottos = Array.isArray(v.mottos) ? v.mottos.filter((x): x is string => typeof x === 'string' && !!x.trim()).map(x => x.trim()).slice(0, 20) : [];
  return { libs: libs.length ? libs : DEFAULTS.libs, frequency, ...(mottos.length ? { mottos } : {}) };
}
export function setGreetingSettings(s: GreetingSettings, userId?: string): void { saveJSON(userKey(SETTINGS_KEY, userId), s); }
/* 座右铭每天最多出现一次：记录最近一次出现的日期 */
const MOTTO_KEY = 'tbh-greeting-motto';
export function mottoShownToday(userId?: string, today: string = todayISO()): boolean { return loadJSON<string>(userKey(MOTTO_KEY, userId), '') === today; }
export function markMottoShown(userId?: string, today: string = todayISO()): void { saveJSON(userKey(MOTTO_KEY, userId), today); }
function userKey(base: string, userId?: string): string { return userId ? `${base}:${userId}` : base; }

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
export function pickQuote(settings: GreetingSettings, ctx: QuoteCtx, seed = 0, allowMotto = true): Quote | null {
  const pool = QUOTES.filter(q => settings.libs.includes(q.lib));
  // 「我的座右铭」由成员自己写；allowMotto 为 false 表示今天已经出现过，不再参与轮换
  if (allowMotto && settings.libs.includes('motto') && settings.mottos?.length) {
    pool.push(...settings.mottos.map(text => ({ lib: 'motto' as QuoteLib, text, more: '—— 我的座右铭', tags: [] as QuoteCtx[] })));
  }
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

/** 根据今天做成的事生成一句个人喜讯（只与本人有关）；今天还没有做成的事时返回空字符串 */
export function winsNewsLine(wins: WinItem[]): string {
  if (!wins.length) return '';
  return `今天已经做成了 ${wins.length} 件事，最近的一件是「${wins[0].title}」。`;
}

/** 团队花园的进展。这是团队层面的内容，只对管理员显示 */
export function gardenNewsLine(gardenNow: number, gardenGoal: number): string {
  return `团队花园已经长出 ${gardenNow} 片叶子（目前只统计本机的记录），本月目标 ${gardenGoal} 片。`;
}

/** 根据今天做成的事生成一句团队喜讯：优先说做成的事，没有时说团队花园的进展 */
export function teamNewsLine(gardenNow: number, gardenGoal: number, wins: WinItem[]): string {
  return winsNewsLine(wins) || gardenNewsLine(gardenNow, gardenGoal);
}

/**
 * 开场问候里的一句喜讯。
 * - 可以显示团队内容时（showTeamNews 为 true）：与原来一样，本人选择了「团队喜讯」才显示 teamNewsLine。
 * - 只使用个人界面时：不显示团队花园，改为本人今天做成的事；没有做成的事时返回空字符串，
 *   由界面显示本人所选内容库里的一句话。
 */
export function greetingNews(input: { showTeamNews: boolean; teamNewsWanted: boolean; gardenNow: number; gardenGoal: number; wins: WinItem[] }): string {
  if (input.showTeamNews) return input.teamNewsWanted ? teamNewsLine(input.gardenNow, input.gardenGoal, input.wins) : '';
  return winsNewsLine(input.wins);
}

/** 个人界面里可以选择的问候内容：不含「团队喜讯」（它来自业务闭环和团队的进展） */
export function quoteLibsFor(showTeamNews: boolean): { k: QuoteLib; n: string; d: string }[] {
  return QUOTE_LIBS.filter(l => showTeamNews || l.k !== 'team');
}

/** 个人界面里实际参与轮换的内容库：去掉「团队喜讯」后，如果本人没有别的选择，用默认的几类 */
export function quoteLibsForPick(libs: QuoteLib[], showTeamNews: boolean): QuoteLib[] {
  if (showTeamNews) return libs;
  const own = libs.filter(lib => lib !== 'team');
  return own.length ? own : DEFAULTS.libs.filter(lib => lib !== 'team');
}
