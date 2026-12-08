/**
 * 横向展开（纯函数）：找出与当前项目相似的其他项目，提示把经验用到它们身上
 *
 * 比较的是名称和描述：
 * - 先去掉「的、和、与」这类连接词，以及「项目、计划、方案」这种每个项目都会带的词
 * - 英文和数字按整个词算，不分大小写，例如 OKR、q3
 * - 中文词与词之间没有空格，所以按相邻的两个字作为一个词单位来比较
 * - 至少有 2 个共同的词才算相似；共同的词越多排得越靠前，最多返回 limit 个
 *
 * 本模块不读写存储，方便单独测试。
 */
import type { Project } from '@/types';

/** 至少要有这么多个共同的词才算相似 */
export const MIN_SHARED_WORDS = 2;

/** 默认最多列出几个候选项目 */
export const SPREAD_LIMIT = 3;

/** 比较时用到的项目字段；完整的 Project 可以直接传入 */
export type ProjectText = Pick<Project, 'id' | 'title' | 'description'> & Partial<Pick<Project, 'deletedAt'>>;

export interface SimilarProject {
  id: string;
  title: string;
  description: string;
  /** 与当前项目共同的词。只用来排序，界面不显示：其中有跨词边界拼出来的两个字，直接给人看会不好懂 */
  sharedWords: string[];
}

/** 没有区分意义的词：连接词，以及每个项目都会带的词 */
const STOPWORDS = ['的', '和', '与', '及', '或', '了', '项目', '计划', '方案'];

const STOPWORD_PATTERN = new RegExp(STOPWORDS.join('|'), 'g');

/** 一段文字里的「词」：英文数字一个整词，中文相邻两个字 */
const RUN_PATTERN = /[a-z0-9]+|[\u3400-\u4dbf\u4e00-\u9fff]+/g;

const LATIN_WORD = /^[a-z0-9]+$/;

/** 一个项目的名称和描述里出现的全部词 */
export function wordsOf(text: string | null | undefined): Set<string> {
  const words = new Set<string>();
  if (typeof text !== 'string') return words;
  const cleaned = text.toLowerCase().replace(STOPWORD_PATTERN, ' ');
  for (const run of cleaned.match(RUN_PATTERN) ?? []) {
    if (LATIN_WORD.test(run)) {
      words.add(run);
      continue;
    }
    for (let start = 0; start + 2 <= run.length; start++) words.add(run.slice(start, start + 2));
  }
  return words;
}

/** other 与当前项目共同的词（当前项目的词只需要算一次） */
function sharedWordsOf(mine: Set<string>, other: ProjectText): string[] {
  return Array.from(wordsOf(textOf(other))).filter(word => mine.has(word));
}

function textOf(project: ProjectText): string {
  // 名称和描述之间留一个空格，避免名称最后一个字和描述第一个字被拼成一个词
  return `${typeof project.title === 'string' ? project.title : ''} ${typeof project.description === 'string' ? project.description : ''}`;
}

/**
 * 找出与 project 相似的项目：不包括它自己，也不包括已删除的项目。
 * 按共同的词从多到少排列；数量相同时保持 allProjects 里原来的顺序。
 */
export function findSimilarProjects(
  project: ProjectText,
  allProjects: readonly ProjectText[] | null | undefined,
  limit: number = SPREAD_LIMIT,
): SimilarProject[] {
  const max = Number.isFinite(limit) ? Math.max(0, Math.floor(limit)) : 0;
  if (!project || typeof project.id !== 'string' || !project.id || !Array.isArray(allProjects) || max === 0) return [];
  const mine = wordsOf(textOf(project));
  const found: SimilarProject[] = [];
  for (const other of allProjects) {
    if (!other || other.id === project.id || other.deletedAt) continue;
    const sharedWords = sharedWordsOf(mine, other);
    if (sharedWords.length >= MIN_SHARED_WORDS) {
      found.push({ id: other.id, title: other.title ?? '', description: other.description ?? '', sharedWords });
    }
  }
  return found.sort((a, b) => b.sharedWords.length - a.sharedWords.length).slice(0, max);
}
