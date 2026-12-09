import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';

const mocks = vi.hoisted(() => ({ dispatch: vi.fn(), state: { currentUser: { id: 'boss' } } }));

vi.mock('@/store/useStore', () => ({ useStore: () => ({ state: mocks.state, dispatch: mocks.dispatch }) }));

import { TemplateMarketTab } from './TemplateMarketTab';

describe('模板市场：一键部署（与知识库的模版库共用同一个函数）', () => {
  beforeEach(() => { mocks.dispatch.mockReset(); });
  afterEach(() => { cleanup(); });

  it('仍然显示原来的 8 个内置模板', () => {
    render(<TemplateMarketTab />);
    expect(screen.getByText('模板总数').nextElementSibling?.textContent).toBe('8');
    for (const name of ['季度OKR管理', '产品发布管理', '新人入职引导', '课程项目管理', '个人成长计划', 'MVP 快速验证', '制造业品质管理', '金融风控项目']) {
      expect(screen.getByText(name), name).toBeTruthy();
    }
  });

  it('点「一键部署」后按模板创建目标和项目，不创建任务', () => {
    render(<TemplateMarketTab />);
    fireEvent.click(screen.getByText('季度OKR管理'));
    fireEvent.click(screen.getByRole('button', { name: /一键部署/ }));
    expect(mocks.dispatch.mock.calls.map(c => c[0].type)).toEqual(['ADD_GOAL', 'ADD_GOAL', 'ADD_PROJECT', 'ADD_PROJECT']);
    expect(mocks.dispatch.mock.calls[0][0].payload).toMatchObject({ title: 'Q3 产品增长目标', description: '来自模板: 季度OKR管理', type: 'okr', status: 'todo' });
    expect(mocks.dispatch.mock.calls[0][0].payload.keyResults.map((kr: { title: string }) => kr.title)).toEqual(['月活用户增长30%', '付费转化率提升至5%', 'NPS评分达到45+']);
    expect(mocks.dispatch.mock.calls[2][0].payload).toMatchObject({ title: '增长实验', description: '来自模板: 季度OKR管理', taskCount: 0, goalId: null });
    // 部署后目标和项目的负责人是执行部署的人（这里登录的是管理员 boss）
    expect(mocks.dispatch.mock.calls.map(c => c[0].payload.leaderId)).toEqual(['boss', 'boss', 'boss', 'boss']);
    // 概览里的「已部署」数量随之增加
    expect(screen.getByText('已部署').nextElementSibling?.textContent).toBe('1');
  });

  it('部署其他模板时生成的目标和项目数量与模板一致', () => {
    render(<TemplateMarketTab />);
    fireEvent.click(screen.getByText('金融风控项目'));
    fireEvent.click(screen.getByRole('button', { name: /一键部署/ }));
    expect(mocks.dispatch.mock.calls.map(c => c[0].type)).toEqual(['ADD_GOAL', 'ADD_PROJECT', 'ADD_PROJECT', 'ADD_PROJECT', 'ADD_PROJECT']);
    expect(screen.getByText('已部署').nextElementSibling?.textContent).toBe('1');
  });
});
