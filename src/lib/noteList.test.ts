import { describe, it, expect, beforeEach } from 'vitest';
import { ordinaryNotes, qualityCasesSeparate } from './noteList';
import { setFeature, setMaster } from '@/lib/assistant/core';

const plain = (id: string, folder = '工作') => ({ id, folder, tags: [] as string[] });
const qualityCase = (id: string, extraTags: string[] = []) => ({ id, folder: '质量问题库', tags: ['qcase', ...extraTags] });

describe('普通笔记的范围：质量问题记录不当作普通笔记列出', () => {
  beforeEach(() => { localStorage.clear(); setMaster(true); setFeature('qcase', true); });

  it('开关打开时去掉质量问题记录，其他笔记保持原有顺序', () => {
    const result = ordinaryNotes([plain('a'), qualityCase('q1'), plain('b'), qualityCase('q2')]);
    expect(result.map(n => n.id)).toEqual(['a', 'b']);
  });

  it('已删除的质量问题记录同样去掉（它们只在质量问题库里不再显示，也不进入笔记回收站）', () => {
    const result = ordinaryNotes([qualityCase('q1', ['del:1700000000000']), plain('a')]);
    expect(result.map(n => n.id)).toEqual(['a']);
  });

  it('开关关闭时原样返回，记录照常出现在笔记列表里', () => {
    const notes = [plain('a'), qualityCase('q1')];
    expect(ordinaryNotes(notes, false)).toEqual(notes);
    expect(ordinaryNotes(notes, false)).not.toBe(notes); // 新数组，不改原数组
  });

  it('只看文件夹不够：文件夹相同但没有标记的笔记仍是普通笔记', () => {
    const result = ordinaryNotes([plain('a', '质量问题库'), qualityCase('q1')]);
    expect(result.map(n => n.id)).toEqual(['a']);
  });

  it('不传开关状态时按当前开关判断', () => {
    const notes = [plain('a'), qualityCase('q1')];
    expect(ordinaryNotes(notes).map(n => n.id)).toEqual(['a']);
    setFeature('qcase', false);
    expect(ordinaryNotes(notes).map(n => n.id)).toEqual(['a', 'q1']);
  });

  it('总开关关闭时，质量问题库开关也随之关闭', () => {
    setMaster(false);
    expect(qualityCasesSeparate()).toBe(false);
    expect(ordinaryNotes([plain('a'), qualityCase('q1')])).toHaveLength(2);
  });
});
