/**
 * 知识库在手机上的减负（2026-12-19，用户确认：手机上所有页面都减负）
 *
 * 手机宽度下：页面顶部只有一行（页签下拉、文件夹下拉、「筛选和工具」），搜索和筛选放进默认收起的工具栏块，
 * 新建是右下角的悬浮按钮，笔记编辑器占满整个屏幕、格式工具栏默认收起。电脑宽度下界面与原来相同。
 */
import type { ReactNode } from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within, act } from '@testing-library/react';
import type { AppState, Member, Note } from '@/types';
import { ensureAppStateDefaults } from '@/store/types';
import { setFeature, setMaster } from '@/lib/assistant/core';
import { setChromeCollapsed } from '@/lib/mobileUiState';

Object.defineProperty(window, 'matchMedia', {
  writable: true, configurable: true,
  value: vi.fn().mockReturnValue({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }),
});

const mocks = vi.hoisted(() => ({ dispatch: vi.fn(), state: {} as AppState }));
vi.mock('@/store/useStore', () => ({ useStore: () => ({ state: mocks.state, dispatch: mocks.dispatch }) }));
// 编辑器只关心它收到的参数：工具栏是否收起、是否用手机样式
vi.mock('@/components/RichTextEditor', () => ({
  default: ({ hideToolbar, touch }: { hideToolbar?: boolean; touch?: boolean }) => <div data-testid="rte" data-hide-toolbar={String(!!hideToolbar)} data-touch={String(!!touch)} />,
}));
// 浮动窗口（与电脑端相同）只记录它是否打开
vi.mock('@/components/NoteOverlay', () => ({ default: ({ open }: { open: boolean }) => (open ? <div data-testid="note-overlay" /> : null) }));
vi.mock('@/supabase/wechat', () => ({ sendWeChatMessage: vi.fn() }));
vi.mock('@/components/QuickCreateModal', () => ({ QuickCreateModal: () => null }));
vi.mock('@/components/assistant/AssistantPanels', () => ({ ExternalBar: () => <div data-testid="external-bar">外部信息连接</div>, ReportsAssistantCards: () => null }));

import KnowledgePage from './Knowledge';
import { MobileShell, resetLandingForTest } from '@/components/mobile/MobileShell';

const ADMIN: Member = {
  id: 'boss', name: '张明', nickname: '', wechatId: '', phone: '', email: '', role: 'admin', department: '', avatar: '张',
  status: 'active', joinDate: '2026-01-01', permissions: [], teamId: '__default__',
};
const note = (id: string, folder: string, title: string): Note => ({
  id, teamId: '__default__', title, content: '', folder, color: '#ffffff', isPinned: false, category: '',
  tags: [], linkedItemId: null, linkedItemType: null, createdBy: 'boss', updatedBy: 'boss',
  createdAt: '2026-12-01T00:00:00.000Z', updatedAt: '2026-12-01T00:00:00.000Z',
});

function setWidth(width: number) { Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: width }); }

/** 点右下角的「新建笔记」。状态容器更新后界面要重新读取一次状态（真实应用里由状态容器通知），这里重新渲染一次 */
function createNoteViaFab(view: { rerender: (node: ReactNode) => void }) {
  fireEvent.click(screen.getByTestId('new-note'));
  view.rerender(<KnowledgePage />);
}

/** 让「新建笔记」真正写进状态：这样面板才能选中新笔记、打开编辑器 */
function applyNotesToState() {
  mocks.dispatch.mockImplementation((action: { type: string; payload: unknown }) => {
    if (action.type !== 'ADD_NOTE') return;
    const now = new Date().toISOString();
    const created = { ...(action.payload as object), id: `note-${mocks.state.notes.length + 1}`, createdAt: now, updatedAt: now } as Note;
    mocks.state = { ...mocks.state, notes: [...mocks.state.notes, created] };
  });
}

const shell = (page: ReactNode) => <MobileShell currentPage="knowledge" onPageChange={vi.fn()}>{page}</MobileShell>;
const mainChrome = () => document.getElementById('main-content')?.getAttribute('data-mobile-chrome');
const tools = (testId: string) => screen.getByTestId(testId);

beforeEach(() => {
  localStorage.clear();
  setMaster(true);
  setFeature('qcase', true);
  setFeature('tpl', true);
  setChromeCollapsed(true);
  resetLandingForTest();
  setWidth(390);
  mocks.dispatch.mockReset();
  mocks.state = ensureAppStateDefaults({
    members: [ADMIN], currentUser: ADMIN, viewingMemberId: ADMIN.id,
    notes: [note('n1', '工作', '工作笔记一'), note('n2', '个人', '个人笔记')],
    knowledge: [], goals: [], projects: [], tasks: [],
  } as Partial<AppState> & { members: Member[] });
});
afterEach(() => { cleanup(); localStorage.clear(); setChromeCollapsed(true); setWidth(1024); });

describe('知识库手机端：页面顶部只留一行', () => {
  it('这一行里是页签下拉、文件夹下拉和「筛选和工具」按钮；原来的页签按钮不再占一行', () => {
    render(<KnowledgePage />);
    expect(screen.getByTestId('k-compact-bar').getAttribute('data-k-chrome')).toBe('页签与文件夹切换');
    expect((screen.getByTestId('k-tab-select') as HTMLSelectElement).value).toBe('notes');
    expect((screen.getByTestId('note-folder-filter') as HTMLSelectElement).value).toBe('全部');
    expect(screen.getByTestId('k-tools-toggle').getAttribute('aria-expanded')).toBe('false');
    for (const label of ['条目', '笔记', '质量问题库', '模版']) expect(screen.queryByRole('button', { name: label })).toBeNull();
  });

  it('页签下拉可以切换页签；不是笔记页签时没有文件夹下拉', () => {
    render(<KnowledgePage />);
    fireEvent.change(screen.getByTestId('k-tab-select'), { target: { value: 'entries' } });
    expect(screen.getByTestId('k-entry-new')).toBeTruthy();
    expect(screen.queryByTestId('note-folder-filter')).toBeNull();
    fireEvent.change(screen.getByTestId('k-tab-select'), { target: { value: 'qcase' } });
    expect(screen.getByTestId('qcase-pane')).toBeTruthy();
    fireEvent.change(screen.getByTestId('k-tab-select'), { target: { value: 'tpl' } });
    expect(screen.getByTestId('tpl-pane')).toBeTruthy();
    fireEvent.change(screen.getByTestId('k-tab-select'), { target: { value: 'notes' } });
    expect(screen.getByTestId('note-folder-filter')).toBeTruthy();
  });

  it('文件夹下拉可用：选「个人」后列表里只有个人文件夹的笔记，并且自动展开；选「+ 新建文件夹」会弹出输入框', () => {
    render(<KnowledgePage />);
    // 「全部」时各文件夹默认收起
    expect(screen.queryByText('工作笔记一')).toBeNull();
    fireEvent.change(screen.getByTestId('note-folder-filter'), { target: { value: '个人' } });
    expect(screen.getByText('个人笔记')).toBeTruthy();
    expect(screen.queryByText('工作笔记一')).toBeNull();
    const promptSpy = vi.spyOn(window, 'prompt').mockReturnValue(' 生活 ');
    fireEvent.change(screen.getByTestId('note-folder-filter'), { target: { value: '__new__' } });
    promptSpy.mockRestore();
    expect((screen.getByTestId('note-folder-filter') as HTMLSelectElement).value).toBe('生活');
  });
});

describe('知识库手机端：工具栏默认收起', () => {
  it('搜索、筛选和外部信息连接都带 page-chrome 类名，并且默认收起（hidden）；功能都还在', () => {
    render(<KnowledgePage />);
    const notesTools = tools('notes-tools');
    expect(notesTools.className).toContain('page-chrome');
    expect(notesTools.className).toContain('hidden');
    expect(notesTools.querySelector('[data-search-input]')).toBeTruthy();
    expect(screen.getByTitle(/回收站/)).toBeTruthy();
    expect(screen.getByTestId('new-note-from-template')).toBeTruthy();
    // 外部信息连接同样收进默认收起的块里
    const external = screen.getByTestId('external-bar').closest('.page-chrome');
    expect(external).toBeTruthy();
    expect(external!.className).toContain('hidden');
  });

  it('点右上角的「筛选和工具」展开，再点收起', () => {
    render(<KnowledgePage />);
    const toggle = screen.getByTestId('k-tools-toggle');
    fireEvent.click(toggle);
    expect(tools('notes-tools').className).not.toContain('hidden');
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    fireEvent.click(toggle);
    expect(tools('notes-tools').className).toContain('hidden');
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
  });

  it('条目、质量问题库、模版的搜索和筛选同样默认收起', () => {
    render(<KnowledgePage />);
    fireEvent.change(screen.getByTestId('k-tab-select'), { target: { value: 'entries' } });
    expect(tools('entries-tools').className).toContain('hidden');
    expect(tools('entries-tools').querySelector('[data-search-input]')).toBeTruthy();
    fireEvent.change(screen.getByTestId('k-tab-select'), { target: { value: 'qcase' } });
    expect(tools('qcase-tools').className).toContain('hidden');
    expect(tools('qcase-tools').querySelector('[data-testid="qcase-status-filter"]')).toBeTruthy();
    fireEvent.change(screen.getByTestId('k-tab-select'), { target: { value: 'tpl' } });
    expect(tools('tpl-tools').className).toContain('hidden');
    expect(tools('tpl-tools').querySelector('[data-testid="stages"]')).toBeTruthy();
  });
});

describe('知识库手机端：与壳层的配合', () => {
  it('页面和壳层同时出现时，壳层把工具栏收起；从顶栏「更多操作」菜单里可以展开，「搜索」把焦点放进搜索框', async () => {
    render(shell(<KnowledgePage />));
    expect(mainChrome()).toBe('collapsed');
    fireEvent.click(screen.getByTestId('mobile-subpage-menu-button'));
    fireEvent.click(screen.getByTestId('mobile-subpage-chrome'));
    expect(mainChrome()).toBeNull();
    expect(tools('notes-tools').className).not.toContain('hidden');
    fireEvent.click(screen.getByTestId('mobile-subpage-menu-button'));
    fireEvent.click(screen.getByTestId('mobile-subpage-search'));
    await waitFor(() => expect(document.activeElement?.hasAttribute('data-search-input')).toBe(true));
  });

  it('知识库是按需加载的：页面比壳层晚出现时壳层检测不到工具栏，这时工具栏仍然默认收起，页面自己的按钮可以展开', () => {
    const { rerender } = render(shell(<div>加载中...</div>));
    rerender(shell(<KnowledgePage />));
    // 壳层只在切换页面的那一次检查，这时它还没有发现工具栏块
    expect(mainChrome()).toBeNull();
    expect(tools('notes-tools').className).toContain('hidden');
    fireEvent.click(screen.getByTestId('k-tools-toggle'));
    expect(tools('notes-tools').className).not.toContain('hidden');
  });
});

describe('知识库手机端：笔记编辑器', () => {
  it('点右下角的「新建笔记」直接进入编辑器：占满整个屏幕，只留一条顶栏，格式工具栏默认收起', () => {
    applyNotesToState();
    const view = render(<KnowledgePage />);
    // 列表页上唯一的主动作是悬浮的「新建笔记」
    expect(screen.getByTestId('new-note').className).toContain('fixed');
    expect(screen.queryByTestId('k-editor-overlay')).toBeNull();
    createNoteViaFab(view);
    const overlay = screen.getByTestId('k-editor-overlay');
    expect(overlay.className).toContain('fixed');
    expect(overlay.className).toContain('inset-0');
    expect(mocks.state.notes.some(n => n.title === '新建笔记')).toBe(true);
    // 格式工具栏默认收起；点「格式」展开，再点收起
    expect(screen.getByTestId('rte').getAttribute('data-hide-toolbar')).toBe('true');
    expect(screen.getByTestId('rte').getAttribute('data-touch')).toBe('true');
    expect(screen.getByTestId('k-editor-fmt').getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(screen.getByTestId('k-editor-fmt'));
    expect(screen.getByTestId('rte').getAttribute('data-hide-toolbar')).toBe('false');
    expect(screen.getByTestId('k-editor-fmt').getAttribute('aria-expanded')).toBe('true');
    fireEvent.click(screen.getByTestId('k-editor-fmt'));
    expect(screen.getByTestId('rte').getAttribute('data-hide-toolbar')).toBe('true');
  });

  it('「更多」菜单里有电脑端笔记头部的全部操作，没有丢掉任何一个', () => {
    applyNotesToState();
    createNoteViaFab(render(<KnowledgePage />));
    fireEvent.click(screen.getByTestId('k-editor-more'));
    const menu = screen.getByTestId('k-editor-menu');
    const labels = Array.from(menu.querySelectorAll('[role="menuitem"]')).map(b => b.textContent);
    for (const label of ['只读预览', '大纲导航', '折叠视图', '版本历史', 'AI 分析', '另存为模板', '颜色与分类', '置顶', '分享', '展开到浮动窗口', '移入回收站']) {
      expect(labels.some(l => l.includes(label))).toBe(true);
    }
    // 点「颜色与分类」进入二级面板：颜色和分类都在
    fireEvent.click(within(menu).getByText('颜色与分类'));
    expect(screen.getByLabelText('笔记颜色 #fef3c7')).toBeTruthy();
    expect(screen.getByPlaceholderText('分类')).toBeTruthy();
    // 点菜单以外的位置关闭菜单
    fireEvent.click(screen.getByTestId('k-editor-menu-backdrop'));
    expect(screen.queryByTestId('k-editor-menu')).toBeNull();
  });

  it('「展开到浮动窗口」：全屏编辑器先让位，浮动窗口盖在列表上（与电脑端相同）', () => {
    applyNotesToState();
    createNoteViaFab(render(<KnowledgePage />));
    fireEvent.click(screen.getByTestId('k-editor-more'));
    fireEvent.click(screen.getByText('展开到浮动窗口'));
    expect(screen.queryByTestId('k-editor-overlay')).toBeNull();
    expect(screen.getByTestId('note-overlay')).toBeTruthy();
    // 这时仍然处在「选中了一篇笔记」的状态：列表上不出现悬浮的新建按钮
    expect(screen.queryByTestId('new-note')).toBeNull();
  });

  it('点顶栏的返回回到笔记列表；列表里点一篇笔记也进入编辑器', () => {
    applyNotesToState();
    createNoteViaFab(render(<KnowledgePage />));
    fireEvent.change(screen.getByPlaceholderText('笔记标题'), { target: { value: '会议纪要' } });
    fireEvent.click(screen.getByTestId('k-editor-back'));
    expect(screen.queryByTestId('k-editor-overlay')).toBeNull();
    expect(screen.getByTestId('new-note')).toBeTruthy();
    // 新建的笔记在「工作」文件夹里；选到这个文件夹后列表自动展开（标题要等 500 毫秒才保存，这里按保存前的名称找）
    fireEvent.change(screen.getByTestId('note-folder-filter'), { target: { value: '工作' } });
    // （悬浮按钮上也写着「新建笔记」，这里点的是列表里的那一行）
    fireEvent.click(screen.getByText('新建笔记', { selector: 'span.truncate' }));
    expect(screen.getByTestId('k-editor-overlay')).toBeTruthy();
  });
});

describe('知识库手机端：质量问题库和模版', () => {
  it('质量问题库：新建记录在右下角的悬浮按钮上，其余操作和筛选默认收起，快速录入默认收起、点标题展开', () => {
    render(<KnowledgePage />);
    fireEvent.change(screen.getByTestId('k-tab-select'), { target: { value: 'qcase' } });
    expect(screen.getByTestId('qcase-new').className).toContain('fixed');
    expect(tools('qcase-tools').className).toContain('hidden');
    expect(tools('qcase-tools')).toContainElement(screen.getByTestId('qcase-summary-entry'));
    expect(tools('qcase-tools')).toContainElement(screen.getByTestId('qcase-team'));
    expect(tools('qcase-tools')).toContainElement(screen.getByTestId('qcase-overview'));
    expect(screen.queryByTestId('qcase-quick')).toBeNull();
    fireEvent.click(screen.getByTestId('qcase-quick-toggle'));
    expect(screen.getByTestId('qcase-quick')).toBeTruthy();
    fireEvent.click(screen.getByTestId('qcase-new'));
    expect(screen.getByText('新建质量问题记录')).toBeTruthy();
    expect(screen.queryByTestId('qcase-new')).toBeNull();
  });

  it('模版：说明、按阶段浏览、搜索与筛选默认收起，主屏直接是分析模型和工作模版', () => {
    render(<KnowledgePage />);
    fireEvent.change(screen.getByTestId('k-tab-select'), { target: { value: 'tpl' } });
    expect(tools('tpl-tools').className).toContain('hidden');
    expect(tools('tpl-tools')).toContainElement(screen.getByTestId('stages'));
    expect(tools('tpl-tools')).toContainElement(screen.getByTestId('search'));
    expect(document.querySelector('[data-testid^="item-"]')).toBeTruthy();
    expect(tools('tpl-tools')).toContainElement(screen.getByTestId('tpl-filters'));
    // 点「筛选和工具」后按阶段浏览、搜索都在这一块里
    fireEvent.click(screen.getByTestId('k-tools-toggle'));
    expect(tools('tpl-tools').className).not.toContain('hidden');
    expect(screen.getByTestId('search')).toBeVisible();
  });
});

  it('模版：手机端的搜索框带有壳层「搜索」要找的标记，点顶栏菜单里的「搜索」能把焦点放进去', async () => {
    // 聚焦时查找的是 main 区域里的搜索框：这里像壳层一样用 main 包起来
    render(<main><KnowledgePage /></main>);
    fireEvent.change(screen.getByTestId('k-tab-select'), { target: { value: 'tpl' } });
    const input = tools('tpl-tools').querySelector('input[data-search-input]') as HTMLInputElement | null;
    expect(input).toBeTruthy();
    // 与壳层的做法相同：先展开工具栏，再发出「搜索」指令；页面会稍等片刻再聚焦
    act(() => { setChromeCollapsed(false); window.dispatchEvent(new CustomEvent('tbh-focus-filter')); });
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 300)); });
    expect(document.activeElement).toBe(input);
  });


describe('知识库电脑端：界面与原来相同', () => {
  beforeEach(() => setWidth(1360));

  it('页签按钮、搜索筛选、外部信息连接一直显示，没有手机端的那一行和悬浮按钮', () => {
    // 聚焦时查找的是 main 区域里的搜索框：这里像壳层一样用 main 包起来
    render(<main><KnowledgePage /></main>);
    expect(screen.queryByTestId('k-compact-bar')).toBeNull();
    expect(document.querySelector('.page-chrome')).toBeNull();
    expect(screen.getByRole('button', { name: '条目' })).toBeTruthy();
    expect(screen.getByRole('button', { name: '笔记' })).toBeTruthy();
    // 文件夹下拉在工具行里；新建笔记是工具行里的按钮，不是悬浮按钮
    expect(screen.getByTestId('note-folder-filter').closest('.border-b')).toBeTruthy();
    expect(screen.getByTestId('new-note').className).not.toContain('fixed');
    expect(screen.queryByTestId('notes-tools')).toBeNull();
  });

  it('选中笔记后是原来的笔记头部（一排操作按钮），不是全屏编辑器', () => {
    // 聚焦时查找的是 main 区域里的搜索框：这里像壳层一样用 main 包起来
    render(<main><KnowledgePage /></main>);
    // 电脑端分区默认收起：点一下分区标题才会显示里面的笔记
    fireEvent.click(screen.getAllByText('个人').find(el => el.closest('.cursor-pointer.select-none'))!);
    fireEvent.click(screen.getByText('个人笔记'));
    expect(screen.queryByTestId('k-editor-overlay')).toBeNull();
    expect(screen.getByTitle('大纲导航（跳转到标题）')).toBeTruthy();
    expect(screen.getByTitle('版本历史（本设备快照）')).toBeTruthy();
    expect(screen.getByTestId('rte').getAttribute('data-hide-toolbar')).toBe('false');
    expect(screen.getByTestId('rte').getAttribute('data-touch')).toBe('false');
  });

  it('质量问题库和模版在电脑端不变', () => {
    render(<KnowledgePage />);
    fireEvent.click(screen.getByRole('button', { name: /质量问题库/ }));
    expect(screen.getByTestId('qcase-new').className).not.toContain('fixed');
    expect(document.querySelector('.page-chrome')).toBeNull();
    expect(screen.getByTestId('qcase-quick-toggle').getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(screen.getByRole('button', { name: /模版/ }));
    expect(screen.getByTestId('stages')).toBeVisible();
    expect(document.querySelector('.page-chrome')).toBeNull();
  });
});
