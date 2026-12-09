/**
 * 普通笔记的范围（只放规则，不依赖界面）
 *
 * 质量问题库的每条记录也是一条笔记（文件夹「质量问题库」，带 qcase 标记，判断见 isQualityCaseNote）。
 * 质量问题库开关打开时，这些记录只在「质量问题库」页签里显示和统计，不再当作普通笔记出现在
 * 笔记的列表、搜索、按文件夹筛选和数量统计里；开关关闭时恢复原样，照常出现在笔记列表里。
 *
 * 各处列出笔记的地方都调用这里的函数，不各自写一套判断。
 */
import type { Note } from '@/types';
import { isQualityCaseNote } from '@/lib/qualityCase';
import { isFeatureOn } from '@/lib/assistant/core';

type NoteLike = Pick<Note, 'folder' | 'tags'>;

/** 质量问题库开关现在是否打开 */
export function qualityCasesSeparate(): boolean {
  return isFeatureOn('qcase');
}

/**
 * 从一组笔记里取出「普通笔记」：质量问题库开关打开时去掉质量问题记录，关闭时原样返回（新数组，不改原数组）。
 * qualityCaseOn 不传时按开关的当前状态判断。
 */
export function ordinaryNotes<T extends NoteLike>(notes: readonly T[], qualityCaseOn: boolean = qualityCasesSeparate()): T[] {
  return qualityCaseOn ? notes.filter(note => !isQualityCaseNote(note)) : notes.slice();
}
