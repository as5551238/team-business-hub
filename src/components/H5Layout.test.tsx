/**
 * 微信 / 飞书内嵌的简化布局（H5Layout）
 *
 * - 知识库页签的笔记列表和数量角标不含质量问题库的记录（开关打开时）
 * - 「我的」里有「帮助与更新说明」入口，只对管理员显示，并受同名开关控制；打开后可以返回
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { Note } from '@/types';
import { setFeature, setMaster } from '@/lib/assistant/core';

// jsdom 没有 matchMedia：主题和「是否已安装」的检测会用到，这里替换成空实现
Object.defineProperty(window, 'matchMedia', {
  writable: true, configurable: true,
  value: vi.fn().mockReturnValue({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }),
});

const mocks = vi.hoisted(() => ({ dispatch: vi.fn() }));

const note = (id: string, patch: Partial<Note>): Note => ({
  id, teamId: '__default__', title: id, content: '', folder: '工作', color: '#ffffff', isPinned: false, category: '',
  tags: [], linkedItemId: null, linkedItemType: null, createdBy: 'me', updatedBy: 'me',
  createdAt: '2026-12-01T00:00:00.000Z', updatedAt: '2026-12-01T00:00:00.000Z', ...patch,
});
const plainNote = () => note('普通工作笔记', { title: '普通工作笔记' });
const qualityCase = () => note('q1', {
  title: '质量问题记录 Q-26-001 划伤', folder: '质量问题库', tags: ['qcase'],
  content: JSON.stringify({ v: 1, kind: 'qcase', no: 'Q-26-001', defect: '划伤', description: '外观划伤' }),
});

let mockState: { currentUser: { id: string; name: string; avatar: string; role: string; department: string }; members: unknown[]; notes: Note[]; tasks: unknown[]; goals: unknown[] };
vi.mock('@/store/useStore', () => ({
  useStore: () => ({ state: mockState, dispatch: mocks.dispatch }),
}));

import { H5Layout } from './H5Layout';

function renderAt(hash: string) {
  window.location.hash = hash;
  return render(<H5Layout />);
}

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  setMaster(true);
  setFeature('qcase', true);
  setFeature('help', true);
  mockState = { currentUser: { id: 'me', name: '李聪', avatar: '李', role: 'member', department: '' }, members: [], notes: [plainNote(), qualityCase()], tasks: [], goals: [] };
});
afterEach(() => { cleanup(); window.location.hash = ''; localStorage.clear(); sessionStorage.clear(); });

describe('简化布局：知识库里的笔记', () => {
  it('开关打开时，笔记列表里不出现质量问题记录，数量角标也不计入', () => {
    renderAt('#/knowledge');
    expect(screen.getByText('普通工作笔记')).toBeTruthy();
    expect(screen.queryByText('质量问题记录 Q-26-001 划伤')).toBeNull();
    expect(screen.getByText(/全部笔记 \(1\)/)).toBeTruthy();
    // 按文件夹筛选的选项里也没有「质量问题库」
    const folderSelect = screen.getByLabelText('按文件夹筛选');
    expect(within(folderSelect).queryByRole('option', { name: '质量问题库' })).toBeNull();
  });

  it('开关关闭时恢复原样：质量问题记录出现在笔记列表里', () => {
    setFeature('qcase', false);
    renderAt('#/knowledge');
    expect(screen.getByText('质量问题记录 Q-26-001 划伤')).toBeTruthy();
    expect(screen.getByText(/全部笔记 \(2\)/)).toBeTruthy();
  });
});

describe('简化布局：帮助与更新说明的入口', () => {
  it('「我的」里有入口；点开后显示帮助页面，点「返回」回到个人中心', async () => {
    // 「帮助与更新说明」只对管理员开放
    mockState = { ...mockState, currentUser: { ...mockState.currentUser, role: 'admin' } };
    renderAt('#/me');
    fireEvent.click(screen.getByTestId('h5-nav-help'));
    expect(await screen.findByTestId('help-page')).toBeTruthy();
    // 顶部标题栏和页面里各有一个标题
    expect(screen.getAllByRole('heading', { level: 1, name: '帮助与更新说明' }).length).toBe(2);
    expect(screen.getAllByTestId('update-item').length).toBeGreaterThan(0);

    fireEvent.click(screen.getByRole('button', { name: '返回' }));
    expect(screen.queryByTestId('help-page')).toBeNull();
    expect(screen.getByRole('heading', { level: 1, name: '个人中心' })).toBeTruthy();
  });

  it('员工看不到入口（帮助与更新说明只对管理员开放）', () => {
    renderAt('#/me');
    expect(screen.queryByTestId('h5-nav-help')).toBeNull();
  });

  it('帮助开关关闭时，「我的」里没有入口', () => {
    setFeature('help', false);
    renderAt('#/me');
    expect(screen.queryByTestId('h5-nav-help')).toBeNull();
  });
});
