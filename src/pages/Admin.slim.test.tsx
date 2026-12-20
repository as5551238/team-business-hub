/**
 * 管理中心在手机宽度下的减负（2026-12-19）
 * - 手机上原来平铺的 21 个页签（要占五六行）改成一行的两个下拉框：分组 + 分组里的页面
 * - 顶部的页面标题在手机上不再重复显示（下拉框里已经写着当前页面）
 * - 电脑宽度下与原来一样
 *
 * 管理中心里的各个页签内容很重，这里只替换用到的三个。
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { AppState } from '@/types';
import { ensureAppStateDefaults } from '@/store/types';
import { ADMIN, MEMBER } from '@/test/listBatchFixtures';

Object.defineProperty(window, 'matchMedia', {
  writable: true, configurable: true,
  value: vi.fn().mockReturnValue({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }),
});

let mockState: AppState;
vi.mock('@/store/useStore', () => ({
  useStore: () => ({ state: mockState, dispatch: vi.fn() }),
}));
vi.mock('./admin/TeamTab', () => ({ TeamTab: () => <div data-testid="tab-team">团队页签的内容</div> }));
vi.mock('./admin/KpiTab', () => ({ KpiTab: () => <div data-testid="tab-kpi">KPI页签的内容</div> }));
vi.mock('./admin/DeployTab', () => ({ DeployTab: () => <div data-testid="tab-deploy">部署页签的内容</div> }));

import Admin from './Admin';

function setWidth(width: number) { Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: width }); }
const options = (select: HTMLElement) => Array.from((select as HTMLSelectElement).options).map(o => o.textContent);

beforeEach(() => {
  localStorage.clear();
  setWidth(390);
  mockState = ensureAppStateDefaults({ members: [ADMIN, MEMBER], currentUser: ADMIN, viewingMemberId: null } as AppState);
});
afterEach(() => { cleanup(); localStorage.clear(); setWidth(1024); });

describe('管理中心：手机宽度', () => {
  it('页面上是一行的两个下拉框（分组、页面），不再平铺 21 个页签', async () => {
    render(<Admin />);
    await screen.findByTestId('tab-team');
    const switcher = screen.getByTestId('admin-switcher');
    expect(within(switcher).getAllByRole('combobox')).toHaveLength(2);
    expect(options(screen.getByTestId('admin-switcher-group'))).toEqual(['团队运营', '流程自动化', 'AI 与集成', '系统运维', '工具']);
    expect(options(screen.getByTestId('admin-switcher-tab'))).toEqual(['团队', 'KPI', '风险雷达', '团队负载', '复盘跟踪']);
    // 原来平铺的页签按钮没有了
    expect(screen.queryByTestId('admin-tabs')).toBeNull();
  });

  it('右边的下拉框切换分组里的页面', async () => {
    render(<Admin />);
    await screen.findByTestId('tab-team');
    fireEvent.change(screen.getByTestId('admin-switcher-tab'), { target: { value: 'kpi' } });
    expect(await screen.findByTestId('tab-kpi')).toBeTruthy();
    expect(screen.queryByTestId('tab-team')).toBeNull();
  });

  it('左边的下拉框换分组后，右边列出这个分组里的页面，并打开其中第一个', async () => {
    render(<Admin />);
    await screen.findByTestId('tab-team');
    fireEvent.change(screen.getByTestId('admin-switcher-group'), { target: { value: 'infra' } });
    expect(options(screen.getByTestId('admin-switcher-tab'))).toEqual(['部署', '等保合规', '订阅计费', '隐私政策', '设置']);
    expect((screen.getByTestId('admin-switcher-tab') as HTMLSelectElement).value).toBe('deploy');
    expect(await screen.findByTestId('tab-deploy')).toBeTruthy();
  });

  it('页面标题不重复显示（只给读屏软件）', async () => {
    render(<Admin />);
    await screen.findByTestId('tab-team');
    const title = screen.getByTestId('admin-title');
    expect(title.textContent).toContain('团队管理');
    expect(title.className).toContain('sr-only');
  });
});

describe('管理中心：电脑宽度与原来一样', () => {
  it('页签仍然平铺显示，没有下拉框', async () => {
    setWidth(1024);
    render(<Admin />);
    await screen.findByTestId('tab-team');
    expect(screen.queryByTestId('admin-switcher')).toBeNull();
    const tabs = within(screen.getByTestId('admin-tabs')).getAllByRole('button');
    expect(tabs.map(b => b.textContent)).toEqual(['团队', 'KPI', '风险雷达', '团队负载', '复盘跟踪', '流程配置', '自动化', 'MCP工具', 'Agent市场', 'Agent审计', '自主执行', '集成', '实时协作', '模板市场', '部署', '等保合规', '订阅计费', '隐私政策', '设置', '工具箱', '日程']);
    expect(screen.getByTestId('admin-title').className).not.toContain('sr-only');
  });
});
