/**
 * 从模板新建的笔记进入当前选中的文件夹
 *
 * 选中了某个具体文件夹（例如「生活」）时，从模板新建的笔记进入这个文件夹；
 * 选中的是「全部」时，仍使用模板自带的文件夹（三个预置模板都是「工作」）。
 * 普通新建的笔记原来就会进入选中的文件夹，这里一并确认没有被改坏。
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { Note } from '@/types';
import { PRESET_NOTE_TEMPLATES } from '@/lib/noteTemplates';

const mocks = vi.hoisted(() => ({ dispatch: vi.fn() }));

let mockState: { currentUser: { id: string } | null; members: unknown[]; notes: Note[] };
vi.mock('@/store/useStore', () => ({
  useStore: () => ({ state: mockState, dispatch: mocks.dispatch }),
}));
// 这几项只在选中笔记后才会用到，这里只验证新建，替换成空实现
vi.mock('@/components/RichTextEditor', () => ({ default: () => null }));
vi.mock('@/components/NoteOverlay', () => ({ default: () => null }));
vi.mock('@/supabase/wechat', () => ({ sendWeChatMessage: vi.fn() }));

import { NotesPane } from './knowledge/NotesPane';

/** 新建笔记时传给状态容器的数据 */
function createdNotes() {
  return mocks.dispatch.mock.calls
    .filter(([action]) => action.type === 'ADD_NOTE')
    .map(([action]) => ({ title: action.payload.title as string, folder: action.payload.folder as string, category: action.payload.category as string }));
}

/** 选中一个文件夹。「生活」不在预置选项里，走的是「+ 新建文件夹」这条路（会弹出一个输入框） */
function selectFolder(name: string) {
  const promptSpy = vi.spyOn(window, 'prompt').mockReturnValue(name);
  fireEvent.change(screen.getByTestId('note-folder-filter'), { target: { value: '__new__' } });
  promptSpy.mockRestore();
}

function createFromTemplate(title: string) {
  fireEvent.click(screen.getByTestId('new-note-from-template'));
  fireEvent.click(screen.getByText(title));
}

beforeEach(() => {
  localStorage.clear();
  mocks.dispatch.mockReset();
  mockState = { currentUser: { id: 'me' }, members: [], notes: [] };
});
afterEach(() => { cleanup(); localStorage.clear(); });

describe('从模板新建的笔记保存到哪个文件夹', () => {
  it('选中「生活」后从模板新建，笔记进入「生活」', () => {
    render(<NotesPane />);
    selectFolder('生活');
    createFromTemplate('现场过程审核记录');
    expect(createdNotes()).toEqual([{ title: '现场过程审核记录', folder: '生活', category: '审核' }]);
  });

  it('选中「全部」时，笔记进入模板自带的文件夹', () => {
    render(<NotesPane />);
    createFromTemplate('供应商会议纪要');
    const template = PRESET_NOTE_TEMPLATES.find(t => t.title === '供应商会议纪要');
    expect(template?.folder).toBe('工作');
    expect(createdNotes()).toEqual([{ title: '供应商会议纪要', folder: '工作', category: '会议' }]);
  });

  it('选中一个预置文件夹（「个人」）后从模板新建，笔记进入「个人」', () => {
    render(<NotesPane />);
    fireEvent.change(screen.getByTestId('note-folder-filter'), { target: { value: '个人' } });
    createFromTemplate('8D 问题报告');
    expect(createdNotes()).toEqual([{ title: '8D 问题报告', folder: '个人', category: '质量' }]);
  });
});

describe('普通新建的笔记保存到哪个文件夹（原有行为）', () => {
  it('选中「全部」时放进「工作」', () => {
    render(<NotesPane />);
    fireEvent.click(screen.getByTestId('new-note'));
    expect(createdNotes()).toEqual([{ title: '新建笔记', folder: '工作', category: '' }]);
  });

  it('选中「生活」时进入「生活」', () => {
    render(<NotesPane />);
    selectFolder('生活');
    fireEvent.click(screen.getByTestId('new-note'));
    expect(createdNotes()).toEqual([{ title: '新建笔记', folder: '生活', category: '' }]);
  });
});
