import { describe, it, expect, beforeEach } from 'vitest';
import {
  PRESET_NOTE_TEMPLATES, resolveNewNoteFolder, findTemplate, listNoteTemplates,
  saveCustomTemplate, deleteCustomTemplate, ALL_FOLDERS, DEFAULT_NOTE_FOLDER,
} from './noteTemplates';

beforeEach(() => localStorage.clear());

describe('新建笔记保存到哪个文件夹', () => {
  it('选中了具体文件夹：从模板新建的笔记进入这个文件夹', () => {
    const template = PRESET_NOTE_TEMPLATES[0];
    expect(template.folder).toBe('工作');
    expect(resolveNewNoteFolder('生活', template)).toBe('生活');
  });

  it('选中了具体文件夹：普通新建的笔记也进入这个文件夹', () => {
    expect(resolveNewNoteFolder('生活')).toBe('生活');
    expect(resolveNewNoteFolder('个人', null)).toBe('个人');
  });

  it('选中的是「全部」：从模板新建的笔记使用模板自带的文件夹', () => {
    for (const template of PRESET_NOTE_TEMPLATES) {
      expect(resolveNewNoteFolder(ALL_FOLDERS, template)).toBe(template.folder);
    }
  });

  it('选中的是「全部」：普通新建的笔记放进「工作」', () => {
    expect(resolveNewNoteFolder(ALL_FOLDERS)).toBe(DEFAULT_NOTE_FOLDER);
  });

  it('模板没有自带文件夹时，放进「工作」', () => {
    const template = { ...PRESET_NOTE_TEMPLATES[0], folder: '' };
    expect(resolveNewNoteFolder(ALL_FOLDERS, template)).toBe('工作');
  });

  it('三个预置模板自带的文件夹都是「工作」', () => {
    expect(PRESET_NOTE_TEMPLATES).toHaveLength(3);
    expect(PRESET_NOTE_TEMPLATES.every(t => t.folder === '工作')).toBe(true);
  });
});

describe('模板的读取与自定义模板（本机保存）', () => {
  it('可以按编号找到预置模板；找不到时返回 null', () => {
    expect(findTemplate('tpl-8d')?.title).toBe('8D 问题报告');
    expect(findTemplate('tpl-none')).toBeNull();
  });

  it('自定义模板保存后出现在列表里，删除后消失；同名编号不能重复保存', () => {
    const base = PRESET_NOTE_TEMPLATES[0];
    const custom = { ...base, id: 'tpl-mine', title: '我的模板', folder: '生活' };
    expect(saveCustomTemplate(custom)).toBe(true);
    expect(listNoteTemplates().some(t => t.id === 'tpl-mine')).toBe(true);
    expect(saveCustomTemplate(custom)).toBe(false);
    expect(deleteCustomTemplate('tpl-mine')).toBe(true);
    expect(listNoteTemplates().some(t => t.id === 'tpl-mine')).toBe(false);
    // 预置模板不受影响
    expect(listNoteTemplates()).toHaveLength(PRESET_NOTE_TEMPLATES.length);
  });
});
