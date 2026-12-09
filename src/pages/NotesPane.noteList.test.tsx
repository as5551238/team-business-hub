/**
 * 笔记面板与质量问题库的关系（2026-12 员工反馈优化）
 *
 * 质量问题库的每条记录也是一条笔记。质量问题库开关打开时，笔记面板里不再出现这些记录：
 * 列表、搜索、分区、回收站和数量统计都只按普通笔记计算；开关关闭时恢复原样。
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { Note } from '@/types';
import { setFeature, setMaster } from '@/lib/assistant/core';
import { TRASH_RETENTION_MS } from '@/store/noteMeta';

const mocks = vi.hoisted(() => ({ dispatch: vi.fn() }));

let mockState: { currentUser: { id: string } | null; members: unknown[]; notes: Note[] };
vi.mock('@/store/useStore', () => ({
  useStore: () => ({ state: mockState, dispatch: mocks.dispatch }),
}));
// 这几项只在选中笔记后才会用到，这里只验证列表，替换成空实现
vi.mock('@/components/RichTextEditor', () => ({ default: () => null }));
vi.mock('@/components/NoteOverlay', () => ({ default: () => null }));
vi.mock('@/supabase/wechat', () => ({ sendWeChatMessage: vi.fn() }));

import { NotesPane } from './knowledge/NotesPane';

const note = (id: string, patch: Partial<Note>): Note => ({
  id, teamId: '__default__', title: id, content: '', folder: '工作', color: '#ffffff', isPinned: false, category: '',
  tags: [], linkedItemId: null, linkedItemType: null, createdBy: 'me', updatedBy: 'me',
  createdAt: '2026-12-01T00:00:00.000Z', updatedAt: '2026-12-01T00:00:00.000Z', ...patch,
});
const qualityCase = (id: string, tags: string[] = ['qcase']): Note => note(id, {
  title: '质量问题记录 Q-26-001 划伤', folder: '质量问题库', tags,
  content: JSON.stringify({ v: 1, kind: 'qcase', no: 'Q-26-001', defect: '划伤', description: '外观划伤' }),
});

function setState(notes: Note[]) {
  mockState = { currentUser: { id: 'me' }, members: [], notes };
}

/** 分区默认是收起的：点一下分区标题才会显示里面的笔记 */
function expandFolder(name: string) {
  const label = screen.getAllByText(name).find(el => el.closest('.cursor-pointer.select-none'));
  if (!label) throw new Error(`没有找到分区「${name}」`);
  fireEvent.click(label);
}

beforeEach(() => {
  localStorage.clear();
  setMaster(true);
  setFeature('qcase', true);
  mocks.dispatch.mockReset();
});
afterEach(() => { cleanup(); localStorage.clear(); });

describe('笔记面板：质量问题记录不再当作普通笔记列出', () => {
  it('开关打开时，列表里只有普通笔记，也看不到「质量问题库」分区', () => {
    setState([note('普通工作笔记', { title: '普通工作笔记' }), qualityCase('q1')]);
    render(<NotesPane />);
    expandFolder('工作');
    expect(screen.getByText('普通工作笔记')).toBeTruthy();
    expect(screen.queryByText('质量问题记录 Q-26-001 划伤')).toBeNull();
    expect(screen.queryByText('质量问题库')).toBeNull();
  });

  it('开关打开时，搜索标题或正文都搜不到质量问题记录', () => {
    setState([note('普通工作笔记', { title: '普通工作笔记' }), qualityCase('q1')]);
    render(<NotesPane />);
    expandFolder('工作');
    const search = screen.getByPlaceholderText('搜索笔记（标题+正文）...');
    fireEvent.change(search, { target: { value: '划伤' } });
    expect(screen.queryByText('质量问题记录 Q-26-001 划伤')).toBeNull();
    expect(screen.queryByText('普通工作笔记')).toBeNull();
  });

  it('开关打开时，回收站的数量不含已删除的质量问题记录', () => {
    setState([
      note('已删除的普通笔记', { tags: [`del:${Date.now()}`] }),
      qualityCase('q1', ['qcase', `del:${Date.now()}`]),
    ]);
    render(<NotesPane />);
    const trashButton = screen.getByTitle(/回收站/);
    expect(trashButton.textContent).toContain('回收站1');
    fireEvent.click(trashButton);
    expect(screen.getByText('已删除的普通笔记')).toBeTruthy();
    expect(screen.queryByText('质量问题记录 Q-26-001 划伤')).toBeNull();
    expect(screen.getByText(/回收站（1）/)).toBeTruthy();
  });

  it('开关关闭时恢复原样：质量问题记录照常出现在列表里，也能搜到', () => {
    setFeature('qcase', false);
    setState([note('普通工作笔记', { title: '普通工作笔记' }), qualityCase('q1')]);
    render(<NotesPane />);
    expect(screen.getByText('质量问题库')).toBeTruthy(); // 分区里能看到「质量问题库」
    expandFolder('质量问题库');
    expect(screen.getByText('质量问题记录 Q-26-001 划伤')).toBeTruthy();
    expandFolder('工作');
    fireEvent.change(screen.getByPlaceholderText('搜索笔记（标题+正文）...'), { target: { value: '划伤' } });
    expect(screen.getByText('质量问题记录 Q-26-001 划伤')).toBeTruthy();
    expect(screen.queryByText('普通工作笔记')).toBeNull();
  });

  it('正在使用时切换开关，列表立即跟着变化', () => {
    setState([note('普通工作笔记', { title: '普通工作笔记' }), qualityCase('q1')]);
    render(<NotesPane />);
    expect(screen.queryByText('质量问题库')).toBeNull();
    act(() => { setFeature('qcase', false); });
    expect(screen.getByText('质量问题库')).toBeTruthy();
    expandFolder('质量问题库');
    expect(screen.getByText('质量问题记录 Q-26-001 划伤')).toBeTruthy();
    act(() => { setFeature('qcase', true); });
    expect(screen.queryByText('质量问题记录 Q-26-001 划伤')).toBeNull();
    expect(screen.queryByText('质量问题库')).toBeNull();
  });

  it('已删除超过 30 天的质量问题记录虽然不在回收站里显示，进入笔记面板时仍会被清理', () => {
    const expired = Date.now() - TRASH_RETENTION_MS - 1000;
    setState([qualityCase('q-old', ['qcase', `del:${expired}`]), qualityCase('q-new', ['qcase', `del:${Date.now()}`])]);
    render(<NotesPane />);
    const purged = mocks.dispatch.mock.calls.filter(([action]) => action.type === 'PURGE_NOTE').map(([action]) => (action as { payload: string }).payload);
    expect(purged).toEqual(['q-old']);
  });
});
