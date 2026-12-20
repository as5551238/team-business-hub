/**
 * 「帮助与更新说明」页面
 *
 * - 开关打开：显示更新说明、按角色的上手指南、重新查看新手引导、提交反馈
 * - 开关关闭：入口不显示，直接打开时只有一句未开启的说明
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { Member } from '@/types';
import { setFeature, setMaster } from '@/lib/assistant/core';
import { HELP_FEEDBACK_KEY } from '@/lib/helpFeedback';

const mocks = vi.hoisted(() => ({ dispatch: vi.fn() }));

const ADMIN: Member = {
  id: 'boss', name: '张明', nickname: '', wechatId: '', phone: '', email: '', role: 'admin', department: '', avatar: '张',
  status: 'active', joinDate: '2026-01-01', permissions: [], teamId: '__default__',
};
const ADMIN_2: Member = { ...ADMIN, id: 'boss2', name: '赵敏', avatar: '赵' };
const MEMBER: Member = { ...ADMIN, id: 'li', name: '李聪', avatar: '李', role: 'member' };

let mockState: { currentUser: Member | null; members: Member[] };
vi.mock('@/store/useStore', () => ({
  useStore: () => ({ state: mockState, dispatch: mocks.dispatch }),
}));

import HelpPage from './HelpPage';

function setUser(user: Member | null) {
  mockState = { currentUser: user, members: [ADMIN, ADMIN_2, MEMBER] };
}

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  setMaster(true);
  setFeature('help', true);
  mocks.dispatch.mockReset();
  setUser(MEMBER);
});
afterEach(() => { cleanup(); localStorage.clear(); });

describe('帮助与更新说明：开关', () => {
  it('开关关闭时不显示页面内容，只有一句未开启的说明', () => {
    setFeature('help', false);
    render(<HelpPage />);
    expect(screen.getByTestId('feature-off-notice').textContent).toContain('「帮助与更新说明」尚未开启');
    expect(screen.queryByTestId('help-page')).toBeNull();
    expect(screen.queryByTestId('update-item')).toBeNull();
  });

  it('总开关关闭时同样不显示', () => {
    setMaster(false);
    render(<HelpPage />);
    expect(screen.getByTestId('feature-off-notice')).toBeTruthy();
    expect(screen.queryByTestId('help-page')).toBeNull();
  });

  it('正在使用时关掉开关，页面内容立即换成未开启的说明', () => {
    render(<HelpPage />);
    expect(screen.getByTestId('help-page')).toBeTruthy();
    act(() => { setFeature('help', false); });
    expect(screen.queryByTestId('help-page')).toBeNull();
    expect(screen.getByTestId('feature-off-notice')).toBeTruthy();
  });
});

describe('帮助与更新说明：更新说明与上手指南', () => {
  it('显示六次更新，最新的在最上面；每条都有日期、影响对象、改了什么和上手指南', () => {
    render(<HelpPage />);
    const items = screen.getAllByTestId('update-item');
    expect(items).toHaveLength(6);
    const [second19, first19, newest, latest, second, earlier] = items;
    expect(within(second19).getByText('设置跟随账号、打开即进入四象限、手机界面减负')).toBeTruthy();
    expect(within(second19).getByText('2026-12-19')).toBeTruthy();
    expect(within(second19).getByText('影响：全体成员')).toBeTruthy();
    expect(within(first19).getByText('登录更稳定、手机四象限可以拖动、界面更紧凑')).toBeTruthy();
    expect(within(first19).getByText('2026-12-19')).toBeTruthy();
    expect(within(first19).getByText('影响：全体成员')).toBeTruthy();
    expect(within(newest).getByText('手机端四象限首页、批量操作更好找、版本号')).toBeTruthy();
    expect(within(newest).getByText('2026-12-18')).toBeTruthy();
    expect(within(newest).getByText('影响：全体成员')).toBeTruthy();
    expect(within(latest).getByText('第二轮优化：提醒、批量操作、工作台、密码登录')).toBeTruthy();
    expect(within(latest).getByText('2026-12-11')).toBeTruthy();
    expect(within(latest).getByText('影响：全体成员')).toBeTruthy();
    expect(latest.textContent).toContain('改了什么');
    expect(latest.textContent).toContain('3 分钟上手指南');
    expect(latest.textContent).toContain('从 2026 年 12 月 14 日起，除管理员外，所有成员登录时需要设置登录密码');
    // 管理员的管理密码：提醒尽快设置，并写明原因
    expect(latest.textContent).toContain('管理员需要尽快设置管理密码');
    expect(latest.textContent).toContain('在管理员设置之前，别人可能用管理员的姓名登录并抢先设置管理密码');
    expect(within(second).getByText('员工反馈优化第一期')).toBeTruthy();
    expect(second.textContent).toContain('知识库新增「质量问题库」和「模版」');
    expect(within(earlier).getByText('助手功能上线')).toBeTruthy();
    expect(within(earlier).getByText('2026-12-04')).toBeTruthy();
  });

  it('默认显示与自己角色对应的那份指南：员工看到员工指南', () => {
    render(<HelpPage />);
    expect(screen.getByRole('tab', { name: '员工' }).getAttribute('aria-selected')).toBe('true');
    expect(screen.getByTestId('guide-text').textContent).toContain('5 分钟上手');
    expect(screen.getByTestId('guide-text').textContent).not.toContain('查看所负责项目的进展');
  });

  it('切换标签：经理指南多一步「查看所负责项目的进展」，管理员指南讲团队整体', () => {
    render(<HelpPage />);
    fireEvent.click(screen.getByRole('tab', { name: '经理' }));
    expect(screen.getByRole('tab', { name: '经理' }).getAttribute('aria-selected')).toBe('true');
    expect(screen.getByTestId('guide-text').textContent).toContain('查看所负责项目的进展');

    fireEvent.click(screen.getByRole('tab', { name: '管理员' }));
    const text = screen.getByTestId('guide-text').textContent || '';
    expect(text).toContain('团队整体');
    expect(text).not.toContain('查看所负责项目的进展');
  });

  it('管理员打开时默认显示管理员指南', () => {
    setUser(ADMIN);
    render(<HelpPage />);
    expect(screen.getByRole('tab', { name: '管理员' }).getAttribute('aria-selected')).toBe('true');
  });
});

describe('帮助与更新说明：重新查看新手引导', () => {
  it('点按钮打开引导向导；点「跳过」后关闭', async () => {
    render(<HelpPage />);
    expect(screen.queryByRole('dialog', { name: '引导向导' })).toBeNull();
    fireEvent.click(screen.getByTestId('reopen-onboarding'));
    const wizard = await screen.findByRole('dialog', { name: '引导向导' });
    expect(wizard).toBeTruthy();
    fireEvent.click(within(wizard).getByRole('button', { name: '跳过' }));
    expect(screen.queryByRole('dialog', { name: '引导向导' })).toBeNull();
  });
});

describe('帮助与更新说明：提交反馈', () => {
  it('没有内容时不能提交，并给出提示', () => {
    render(<HelpPage />);
    fireEvent.click(screen.getByTestId('feedback-submit'));
    expect(screen.getByTestId('feedback-error').textContent).toContain('请先写下遇到的问题或建议');
    expect(screen.queryByTestId('feedback-ok')).toBeNull();
    expect(mocks.dispatch).not.toHaveBeenCalled();
  });

  it('提交后显示「已收到 N 条反馈」，本机保存记录，并给团队里的管理员各发一条通知', () => {
    render(<HelpPage />);
    const input = screen.getByLabelText('遇到的问题或建议') as HTMLTextAreaElement;
    fireEvent.change(input, { target: { value: '  导出时少了一列  ' } });
    fireEvent.click(screen.getByTestId('feedback-submit'));

    expect(screen.getByTestId('feedback-ok').textContent).toBe('已收到 1 条反馈');
    expect(screen.queryByTestId('feedback-error')).toBeNull();
    expect(input.value).toBe('');
    const saved = JSON.parse(localStorage.getItem(HELP_FEEDBACK_KEY) || '[]');
    expect(saved).toHaveLength(1);
    expect(saved[0].text).toBe('导出时少了一列');

    const notices = mocks.dispatch.mock.calls.filter(([action]) => action.type === 'ADD_NOTIFICATION').map(([action]) => action.payload);
    expect(notices.map((n: { memberId: string }) => n.memberId)).toEqual(['boss', 'boss2']);
    expect(notices[0].type).toBe('assigned');
    expect(notices[0].message).toBe('李聪 在「帮助与更新说明」里提交了反馈：导出时少了一列');
    expect(notices[0].title).toBe('收到一条使用反馈');
  });

  it('再提交一条时条数接着往上数；本机已有的记录也算在内', () => {
    localStorage.setItem(HELP_FEEDBACK_KEY, JSON.stringify([{ id: 'old', text: '以前的反馈', createdAt: '2026-12-08T00:00:00.000Z' }]));
    render(<HelpPage />);
    fireEvent.change(screen.getByLabelText('遇到的问题或建议'), { target: { value: '第二条' } });
    fireEvent.click(screen.getByTestId('feedback-submit'));
    expect(screen.getByTestId('feedback-ok').textContent).toBe('已收到 2 条反馈');
    fireEvent.change(screen.getByLabelText('遇到的问题或建议'), { target: { value: '第三条' } });
    expect(screen.queryByTestId('feedback-ok')).toBeNull(); // 重新输入后，上一次的提示先收起
    fireEvent.click(screen.getByTestId('feedback-submit'));
    expect(screen.getByTestId('feedback-ok').textContent).toBe('已收到 3 条反馈');
  });

  it('管理员自己提交反馈时，通知只发给其他管理员', () => {
    setUser(ADMIN);
    render(<HelpPage />);
    fireEvent.change(screen.getByLabelText('遇到的问题或建议'), { target: { value: '建议增加暗色模式' } });
    fireEvent.click(screen.getByTestId('feedback-submit'));
    const notices = mocks.dispatch.mock.calls.filter(([action]) => action.type === 'ADD_NOTIFICATION').map(([action]) => action.payload);
    expect(notices.map((n: { memberId: string }) => n.memberId)).toEqual(['boss2']);
    expect(notices[0].message).toContain('张明 在「帮助与更新说明」里提交了反馈');
  });
});
