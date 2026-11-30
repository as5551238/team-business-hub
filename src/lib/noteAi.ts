/**
 * noteAi — 笔记级 AI 三件套（P0-3）：摘要 / 要点 / 行动项
 * 复用既有 callLLM（DeepSeek/豆包链路，内置 Key 兜底 + 缓存 + RPC 代理降级）。
 * AI 不可用（未启用/异常）时降级为本地抽取式摘要，功能不断。
 */
import { callLLM } from '@/lib/ai/llmService';
import { loadAIConfig } from '@/lib/ai/types';
import { htmlToText } from './noteSearch';

export interface NoteAiResult {
  summary: string;
  keyPoints: string[];
  actionItems: string[];
  source: 'ai' | 'local';
}

const AI_THROTTLE_MS = 5 * 60 * 1000;
const throttleAt = new Map<string, number>();

export function isNoteAiThrottled(noteId: string, now = Date.now()): boolean {
  const last = throttleAt.get(noteId) || 0;
  return now - last < AI_THROTTLE_MS;
}

function markNoteAiUsed(noteId: string) {
  throttleAt.set(noteId, Date.now());
}

/** 本地抽取兜底：首两句当摘要、疑似行动句当行动项 */
function localExtract(title: string, text: string): NoteAiResult {
  const sentences = text.split(/[。！？!?\n]+/).map(s => s.trim()).filter(Boolean);
  const summary = sentences.slice(0, 2).join('。') || title;
  const actionRe = /(需要|必须|负责|截止|跟进|落实|尽快|确认后|待办|行动|执行)/;
  const actionItems = sentences.filter(s => actionRe.test(s)).slice(0, 6);
  const keyPoints = sentences.slice(2, 7);
  return { summary, keyPoints, actionItems, source: 'local' };
}

function parseAiJson(raw: string): NoteAiResult | null {
  let text = raw.trim();
  const fence = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fence) text = fence[1].trim();
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start === -1 || end === -1 || end <= start) return null;
  try {
    const obj = JSON.parse(text.slice(start, end + 1));
    if (typeof obj.summary !== 'string') return null;
    return {
      summary: obj.summary,
      keyPoints: Array.isArray(obj.keyPoints) ? obj.keyPoints.map(String).filter(Boolean).slice(0, 10) : [],
      actionItems: Array.isArray(obj.actionItems) ? obj.actionItems.map(String).filter(Boolean).slice(0, 10) : [],
      source: 'ai',
    };
  } catch { return null; }
}

export async function aiNoteAnalysis(noteId: string, title: string, contentHtml: string): Promise<NoteAiResult> {
  const text = htmlToText(contentHtml);
  if (!text && !title) return { summary: '', keyPoints: [], actionItems: [], source: 'local' };
  if (text.length < 80) return localExtract(title, text);

  const config = loadAIConfig();
  if (!config || !config.enabled) return localExtract(title, text);

  const prompt = [
    '你是会议纪要与质量记录分析助手。阅读以下笔记，输出纯 JSON（不要 markdown 代码块）：',
    '{"summary":"3句话以内摘要","keyPoints":["要点..."],"actionItems":["含负责人/截止的行动项原文..."]}',
    '要求：actionItems 只收录明确带行动语义的条目；没有就返回空数组；全部用中文。',
    `笔记标题：${title}`,
    `笔记内容：${text.slice(0, 4000)}`,
  ].join('\n');

  try {
    const raw = await callLLM(prompt, config, 'moderate');
    if (raw) {
      const parsed = parseAiJson(raw);
      if (parsed) { markNoteAiUsed(noteId); return parsed; }
    }
  } catch { /* 降级 */ }
  return localExtract(title, text);
}
