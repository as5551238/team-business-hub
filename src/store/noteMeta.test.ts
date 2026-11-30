/**
 * 笔记模块 13 项进化（对标 OneNote）— 纯逻辑层单测
 * 覆盖: P0-1回收站标记 / P1-4子笔记父标记 / P1-5标记 / P1-6搜索纯文本 / P0-2模板 / P2-8版本
 */
import { describe, it, expect, beforeEach } from 'vitest';
import {
  isNoteDeleted, noteDeletedAtMs, isTrashExpired, withDeletedTag, withRestoredTags,
  noteParentId, withParentTag, withoutParentTag, isAncestorOf, isMetaTag,
  markTagsOf, withMarkTags, hasAnyMark, TRASH_RETENTION_MS,
} from './noteMeta';
import { htmlToText, noteMatchesQuery, matchSnippet, extractOutline, extractMarkNames } from '@/lib/noteSearch';
import { PRESET_NOTE_TEMPLATES, saveCustomTemplate, deleteCustomTemplate, listNoteTemplates, findTemplate } from '@/lib/noteTemplates';
import { saveNoteSnapshot, listNoteVersions, deleteNoteVersions, countAllVersions } from '@/lib/noteVersioning';

beforeEach(() => { localStorage.clear(); });

// ===== P0-1 回收站 =====
describe('noteMeta 回收站标记', () => {
  it('软删除写入 del:<ts> 标记并可读取', () => {
    const tags = withDeletedTag(['a', 'b'], 1700000000000);
    expect(isNoteDeleted(tags)).toBe(true);
    expect(noteDeletedAtMs(tags)).toBe(1700000000000);
    expect(tags).toEqual(['a', 'b', 'del:1700000000000']);
  });
  it('恢复移除 del 标记且保留业务 tags', () => {
    const tags = withRestoredTags(withDeletedTag(['x', 'del:1'], 123));
    expect(isNoteDeleted(tags)).toBe(false);
    expect(tags).toEqual(['x']); // 旧的非法 del:1 也被清掉
  });
  it('30 天超期判定', () => {
    const now = Date.now();
    expect(isTrashExpired(withDeletedTag([], now - TRASH_RETENTION_MS - 1), now)).toBe(true);
    expect(isTrashExpired(withDeletedTag([], now - TRASH_RETENTION_MS + 1), now)).toBe(false);
    expect(isTrashExpired(['a'], now)).toBe(false);
  });
  it('重复软删除刷新时间戳不叠加', () => {
    const t1 = withDeletedTag(['a'], 1000);
    const t2 = withDeletedTag(t1, 2000);
    expect(t2.filter(t => t.startsWith('del:'))).toHaveLength(1);
    expect(noteDeletedAtMs(t2)).toBe(2000);
  });
});

// ===== P1-4 子笔记 =====
describe('noteMeta 子笔记父标记', () => {
  it('写入并读取父关系', () => {
    expect(noteParentId(withParentTag(['a'], 'p1'))).toBe('p1');
    expect(noteParentId(['a'])).toBeNull();
  });
  it('解除父关系', () => {
    expect(noteParentId(withoutParentTag(withParentTag(['a'], 'p1')))).toBeNull();
  });
  it('防环：祖先检测', () => {
    const map: Record<string, string[]> = { c: withParentTag([], 'b'), b: withParentTag([], 'a') };
    const tagsOf = (id: string) => map[id] || null;
    expect(isAncestorOf('a', 'c', tagsOf)).toBe(true);  // a 是 c 的祖先
    expect(isAncestorOf('c', 'a', tagsOf)).toBe(false);
  });
});

// ===== P1-5 标记 =====
describe('noteMeta 标记系统', () => {
  it('写入与读取标记', () => {
    expect(markTagsOf(withMarkTags(['x'], ['重要', '待办']))).toEqual(['重要', '待办']);
  });
  it('去重且过滤空值', () => {
    expect(markTagsOf(withMarkTags([], ['重要', '重要', '']))).toEqual(['重要']);
  });
  it('hasAnyMark 与元数据隐藏', () => {
    expect(hasAnyMark(withMarkTags([], ['问题']))).toBe(true);
    expect(hasAnyMark(['普通tag'])).toBe(false);
    expect(isMetaTag('del:1')).toBe(true);
    expect(isMetaTag('p:1')).toBe(true);
    expect(isMetaTag('mark:重要')).toBe(true);
    expect(isMetaTag('业务tag')).toBe(false);
  });
});

// ===== P1-6 搜索 =====
describe('noteSearch 纯文本搜索', () => {
  it('HTML 剥离后匹配（不再命中标签名）', () => {
    const html = '<p>供应商会议 <span style="color:red">重点</span></p>';
    const text = htmlToText(html);
    expect(text).toContain('供应商会议');
    expect(text).not.toContain('span');
    expect(text).not.toContain('color');
  });
  it('标签属性不再导致误命中', () => {
    const text = htmlToText('<p data-x="审计">正常内容</p>');
    expect(noteMatchesQuery('标题', text, 'span')).toBe(false);
    expect(noteMatchesQuery('标题', text, '正常内容')).toBe(true);
  });
  it('命中片段生成', () => {
    const text = '前端会议上决定 三天后 复审供应商名单';
    const sn = matchSnippet(text, '供应商');
    expect(sn?.hit).toBe('供应商');
    expect(sn?.after).toContain('名单');
    expect(matchSnippet(text, '不存在词')).toBeNull();
  });
  it('大纲提取', () => {
    const out = extractOutline('<h1>总</h1><p>x</p><h2>分1</h2><h3>细</h3>');
    expect(out.map(h => h.text)).toEqual(['总', '分1', '细']);
    expect(out.map(h => h.level)).toEqual([1, 2, 3]);
  });
  it('标记提取（data-note-mark）', () => {
    expect(extractMarkNames('<p>a</p><span data-note-mark="重要">关键</span><span data-note-mark="重要">二</span>')).toEqual(['重要']);
  });
});

// ===== P0-2 模板 =====
describe('noteTemplates 模板体系', () => {
  it('预置 3 个质量场景模板且内容含结构', () => {
    expect(PRESET_NOTE_TEMPLATES.map(t => t.title)).toEqual(['现场过程审核记录', '供应商会议纪要', '8D 问题报告']);
    PRESET_NOTE_TEMPLATES.forEach(t => expect(t.contentHtml.length).toBeGreaterThan(50));
    PRESET_NOTE_TEMPLATES.forEach(t => expect(t.id.startsWith('tpl-')).toBe(true));
  });
  it('自定义模板：保存/列出/删除/查重', () => {
    expect(saveCustomTemplate({ id: 'tpl-x', title: '自定义', description: 'd', folder: '工作', category: '', contentHtml: '<p>x</p>' })).toBe(true);
    expect(saveCustomTemplate({ id: 'tpl-x', title: '自定义', description: 'd', folder: '工作', category: '', contentHtml: '<p>x</p>' })).toBe(false); // 查重拒绝
    expect(listNoteTemplates().some(t => t.id === 'tpl-x')).toBe(true);
    expect(findTemplate('tpl-x')?.title).toBe('自定义');
    expect(deleteCustomTemplate('tpl-x')).toBe(true);
    expect(deleteCustomTemplate('tpl-x')).toBe(false);
    expect(listNoteTemplates().some(t => t.id === 'tpl-x')).toBe(false);
  });
});

// ===== P2-8 版本历史 =====
describe('noteVersioning 版本快照', () => {
  it('5 分钟节流：同笔记不重复快照', () => {
    const t0 = 1700000000000;
    expect(saveNoteSnapshot('n1', 'v1', 'c1', t0)).toBe(true);
    expect(saveNoteSnapshot('n1', 'v1b', 'c1b', t0 + 1000)).toBe(false);   // 节流窗口内
    expect(saveNoteSnapshot('n1', 'v1b', 'c1b', t0 + 5 * 60 * 1000 + 1)).toBe(true);
    expect(listNoteVersions('n1')).toHaveLength(2);
    expect(listNoteVersions('n1')[0].title).toBe('v1b');
  });
  it('内容无变化跳过快照', () => {
    const t0 = 1700000000000;
    saveNoteSnapshot('n2', 't', 'c', t0);
    expect(saveNoteSnapshot('n2', 't', 'c', t0 + 10 * 60 * 1000)).toBe(false); // 内容相同
  });
  it('每笔记最多 10 版，最新在前', () => {
    const t0 = 1700000000000;
    for (let i = 0; i < 14; i++) saveNoteSnapshot('n3', `t${i}`, `c${i}`, t0 + i * 10 * 60 * 1000);
    expect(listNoteVersions('n3')).toHaveLength(10);
    expect(listNoteVersions('n3')[0].content).toBe('c13');
  });
  it('删除与全局计数', () => {
    saveNoteSnapshot('n4', 't', 'c', 1700000000000);
    saveNoteSnapshot('n5', 't', 'c', 1700000000100);
    expect(countAllVersions()).toBe(2);
    deleteNoteVersions('n4');
    expect(countAllVersions()).toBe(1);
    expect(listNoteVersions('n4')).toHaveLength(0);
  });
});
