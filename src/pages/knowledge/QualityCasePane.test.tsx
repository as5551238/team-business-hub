import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { Note } from '@/types';
import { QCASE_FOLDER, QCASE_TAG, emptyQualityCase, qualityCaseToday, shiftMonths, type QualityCaseData } from '@/lib/qualityCase';

const mocks = vi.hoisted(() => {
  const member = (id: string, name: string, role: string) => ({ id, name, role, status: 'active' });
  const state: {
    currentUser: { id: string; name: string; role: string; status: string } | null;
    members: ReturnType<typeof member>[];
    notes: import('@/types').Note[];
  } = {
    currentUser: member('u1', '张三', 'member'),
    members: [member('u1', '张三', 'member'), member('u2', '李四', 'member'), member('u9', '王管理', 'admin')],
    notes: [],
  };
  return { dispatch: vi.fn(), state };
});

vi.mock('@/store/useStore', () => ({ useStore: () => ({ state: mocks.state, dispatch: mocks.dispatch }) }));
vi.mock('@/pages/knowledge/QualityCaseCharts', async () => {
  const { createElement } = await import('react');
  return { default: () => createElement('div', { 'data-testid': 'qcase-charts-mock' }, '图表（测试替身）') };
});

import QualityCasePane from './QualityCasePane';

const today = qualityCaseToday();
const past = shiftMonths(today, -1);
const future = shiftMonths(today, 1);
/** 编号里的年份跟着当前日期走，测试在任何年份运行结果都一样 */
const no = (n: number) => `Q-${today.slice(2, 4)}-${String(n).padStart(3, '0')}`;

function record(over: Partial<QualityCaseData> = {}): QualityCaseData {
  return { ...emptyQualityCase(today), no: no(1), defect: '外观划伤', occurredOn: past, description: '壳体出现划痕', ...over };
}

function noteOf(id: string, ownerId: string, content: unknown, extra: Partial<Note> = {}): Note {
  return {
    id, teamId: '__default__', title: '质量问题记录', content: typeof content === 'string' ? content : JSON.stringify(content),
    folder: QCASE_FOLDER, color: '#ffffff', isPinned: false, category: '', tags: [QCASE_TAG], linkedItemId: null, linkedItemType: null,
    createdBy: ownerId, updatedBy: ownerId, createdAt: '2026-11-02T00:00:00.000Z', updatedAt: '2026-11-03T00:00:00.000Z', ...extra,
  };
}

/** 张三的四条记录，四种状态各一条；李四一条 */
const sampleNotes = (): Note[] => [
  noteOf('c-processing', 'u1', record({ no: no(1) })),
  noteOf('c-tracking', 'u1', record({ no: no(2), defect: '尺寸超差', trackPoints: [{ date: past, result: '抽检合格' }] })),
  noteOf('c-pending', 'u1', record({ no: no(3), defect: '标识错误', trackPoints: [{ date: past, result: '' }] })),
  noteOf('c-closed', 'u1', record({ no: no(4), defect: '毛刺', closeDate: past })),
  noteOf('c-lisi', 'u2', record({ no: no(1), defect: '变形' })),
];

function login(id: string, role: string) {
  const member = mocks.state.members.find(m => m.id === id);
  mocks.state.currentUser = member ? { ...member, role } : null;
}

function desktopRows(prefix = 'qcase-row-') {
  return Array.from(document.querySelectorAll(`[data-testid^="${prefix}"]`)).filter(el => !el.getAttribute('data-testid')?.includes('-mobile-'));
}

describe('质量问题库：列表与可见范围', () => {
  beforeEach(() => { cleanup(); mocks.dispatch.mockReset(); mocks.state.notes = sampleNotes(); login('u1', 'member'); });
  afterEach(() => { cleanup(); vi.restoreAllMocks(); Object.defineProperty(URL, 'createObjectURL', { value: undefined, configurable: true, writable: true }); });

  it('普通成员只看到本人的记录，以及本人的状态总览', () => {
    render(<QualityCasePane />);
    expect(desktopRows().map(el => el.getAttribute('data-testid'))).toEqual([
      'qcase-row-c-processing', 'qcase-row-c-tracking', 'qcase-row-c-pending', 'qcase-row-c-closed',
    ]);
    const overview = screen.getByTestId('qcase-overview');
    for (const [status, label] of [['processing', '处理中'], ['tracking', '跟踪中'], ['pending', '待跟进'], ['closed', '已关闭']] as const) {
      const chip = within(overview).getByTestId(`qcase-status-${status}`);
      expect(chip.textContent).toContain(label);
      expect(chip.textContent).toMatch(new RegExp(`${label}\\s*1$`));
    }
    expect(screen.queryByTestId('qcase-team')).toBeNull();
    expect(screen.getByTestId('qcase-count').textContent).toContain('共 4 条');
  });

  it('点状态可以筛选；可以搜索', () => {
    render(<QualityCasePane />);
    fireEvent.click(screen.getByTestId('qcase-status-pending'));
    expect(desktopRows().map(el => el.getAttribute('data-testid'))).toEqual(['qcase-row-c-pending']);
    fireEvent.click(screen.getByTestId('qcase-clear-filters'));
    expect(desktopRows()).toHaveLength(4);
    fireEvent.change(screen.getByLabelText('搜索记录'), { target: { value: '尺寸' } });
    expect(desktopRows().map(el => el.getAttribute('data-testid'))).toEqual(['qcase-row-c-tracking']);
  });

  it('管理员可以看到团队汇总和所有人的记录', () => {
    login('u9', 'admin');
    mocks.state.notes.push(noteOf('c-admin', 'u9', record({ no: no(1), defect: '漏装' })));
    render(<QualityCasePane />);
    const team = screen.getByTestId('qcase-team');
    expect(team.querySelector('[data-testid="qcase-team-row-u1"]')?.textContent).toContain('张三');
    expect(within(team).getAllByText('李四').length).toBeGreaterThan(0);
    expect(within(team).getAllByText('王管理').length).toBeGreaterThan(0);
    expect(desktopRows()).toHaveLength(6);
    expect(screen.getByTestId('qcase-count').textContent).toContain('本人 1 条，团队其他成员 5 条');
  });

  it('管理员打开别人的记录：可以查看，但没有编辑和删除按钮', () => {
    login('u9', 'admin');
    render(<QualityCasePane />);
    fireEvent.click(screen.getByTestId('qcase-row-c-lisi'));
    expect(screen.getByText(new RegExp(`· 变形$`))).toBeTruthy();
    expect(screen.getByText('负责人：李四')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /编辑/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /^删除$/ })).toBeNull();
    expect(screen.getByRole('button', { name: /导出本条/ })).toBeTruthy();
  });

  it('没有登录时提示先登录', () => {
    mocks.state.currentUser = null;
    render(<QualityCasePane />);
    expect(screen.getByText('请先登录，再使用质量问题库。')).toBeTruthy();
  });
});

describe('质量问题库：录入', () => {
  beforeEach(() => { cleanup(); mocks.dispatch.mockReset(); mocks.state.notes = sampleNotes(); login('u1', 'member'); });

  it('快速录入：只填三项就能保存，保存后进入质量问题库', () => {
    render(<QualityCasePane />);
    fireEvent.click(screen.getByTestId('qcase-quick-toggle'));
    fireEvent.change(screen.getByLabelText('不良区分'), { target: { value: ' 标识错误 ' } });
    fireEvent.change(screen.getByLabelText('产线'), { target: { value: '包装线' } });
    fireEvent.change(screen.getByLabelText('问题描述'), { target: { value: '外箱标签批次号印错' } });
    fireEvent.click(screen.getByTestId('qcase-quick-save'));

    expect(mocks.dispatch).toHaveBeenCalledTimes(1);
    const action = mocks.dispatch.mock.calls[0][0];
    expect(action.type).toBe('ADD_NOTE');
    expect(action.payload.folder).toBe(QCASE_FOLDER);
    expect(action.payload.tags).toEqual([QCASE_TAG]);
    expect(action.payload.createdBy).toBe('u1');
    expect(action.payload.title).toBe(`质量问题记录 ${no(5)} 标识错误`);
    const saved = JSON.parse(action.payload.content);
    expect(saved).toMatchObject({ kind: QCASE_TAG, defect: '标识错误', line: '包装线', description: '外箱标签批次号印错', occurredOn: today });
    expect(saved.photos).toEqual([]);
    expect(saved.trackPoints).toEqual([]);
  });

  it('快速录入：缺少必填项时不保存，并提示缺了什么', () => {
    render(<QualityCasePane />);
    fireEvent.click(screen.getByTestId('qcase-quick-toggle'));
    fireEvent.click(screen.getByTestId('qcase-quick-save'));
    expect(mocks.dispatch).not.toHaveBeenCalled();
    expect(screen.getByRole('alert').textContent).toContain('不良区分');
    expect(screen.getByRole('alert').textContent).toContain('问题具体描述');
  });

  it('新建记录：必填项没有填齐时不保存，并提示缺了哪几项', () => {
    render(<QualityCasePane />);
    fireEvent.click(screen.getByTestId('qcase-new'));
    // 发生日期默认是今天，所以这时只缺不良区分
    fireEvent.change(screen.getByLabelText(/问题具体描述/), { target: { value: '支架弯曲' } });
    fireEvent.click(screen.getByRole('button', { name: '保存' }));
    expect(mocks.dispatch).not.toHaveBeenCalled();
    expect(screen.getByRole('alert').textContent).toBe('还有必填项没有填写：不良区分');
    fireEvent.change(screen.getByLabelText(/发生日期/), { target: { value: '' } });
    fireEvent.click(screen.getByRole('button', { name: '保存' }));
    expect(screen.getByRole('alert').textContent).toBe('还有必填项没有填写：不良区分、发生日期');
    expect(mocks.dispatch).not.toHaveBeenCalled();
  });

  it('新建记录：按 8D 的结构保存，包括跟踪点、五个方面的原因分析和自定义字段', () => {
    render(<QualityCasePane />);
    fireEvent.click(screen.getByTestId('qcase-new'));
    fireEvent.change(screen.getByLabelText(/不良区分/), { target: { value: '变形' } });
    fireEvent.change(screen.getByLabelText(/发生日期/), { target: { value: past } });
    fireEvent.change(screen.getByLabelText(/问题具体描述/), { target: { value: '支架弯曲' } });
    fireEvent.change(screen.getByLabelText(/产线/), { target: { value: '注塑线' } });
    fireEvent.change(screen.getByLabelText(/原因分析（机）/), { target: { value: '模具温度传感器漂移' } });
    fireEvent.change(screen.getByLabelText(/长期措施/), { target: { value: '更换传感器' } });
    fireEvent.click(screen.getByRole('button', { name: '添加跟踪点' }));
    fireEvent.change(screen.getByLabelText('第 1 个跟踪点的日期'), { target: { value: future } });
    fireEvent.click(screen.getByRole('button', { name: '添加自定义字段' }));
    fireEvent.change(screen.getByLabelText('第 1 个自定义字段的字段名'), { target: { value: '客户' } });
    fireEvent.change(screen.getByLabelText('第 1 个自定义字段的内容'), { target: { value: '客户甲' } });
    fireEvent.click(screen.getByRole('button', { name: '保存' }));

    expect(mocks.dispatch).toHaveBeenCalledTimes(1);
    const action = mocks.dispatch.mock.calls[0][0];
    expect(action.type).toBe('ADD_NOTE');
    const saved = JSON.parse(action.payload.content);
    expect(saved).toMatchObject({
      defect: '变形', occurredOn: past, description: '支架弯曲', line: '注塑线', permanentAction: '更换传感器',
      causes: { man: '', machine: '模具温度传感器漂移', material: '', method: '', env: '' },
      trackPoints: [{ date: future, result: '' }],
      customFields: [{ name: '客户', value: '客户甲' }],
    });
  });

  it('编辑自己的记录：保存时更新原来的笔记，不新建', () => {
    render(<QualityCasePane />);
    fireEvent.click(screen.getByTestId('qcase-row-c-processing'));
    fireEvent.click(screen.getByRole('button', { name: /编辑/ }));
    fireEvent.change(screen.getByLabelText(/长期措施/), { target: { value: '供应商改用带隔层的包装盘' } });
    fireEvent.click(screen.getByRole('button', { name: '保存' }));

    expect(mocks.dispatch).toHaveBeenCalledTimes(1);
    const action = mocks.dispatch.mock.calls[0][0];
    expect(action.type).toBe('UPDATE_NOTE');
    expect(action.payload.id).toBe('c-processing');
    expect(action.payload.updates.tags).toContain(QCASE_TAG);
    expect(action.payload.updates.updatedBy).toBe('u1');
    expect(JSON.parse(action.payload.updates.content).permanentAction).toBe('供应商改用带隔层的包装盘');
    expect(JSON.parse(action.payload.updates.content).no).toBe(no(1));
  });

  it('在详情里直接填写跟踪结果', () => {
    render(<QualityCasePane />);
    fireEvent.click(screen.getByTestId('qcase-row-c-pending'));
    const input = screen.getByLabelText('第 1 个跟踪点的结果');
    expect(input).toBeTruthy();
    fireEvent.change(input, { target: { value: '已复查，未再发生' } });
    fireEvent.click(screen.getByRole('button', { name: '保存' }));

    const action = mocks.dispatch.mock.calls[0][0];
    expect(action.type).toBe('UPDATE_NOTE');
    expect(JSON.parse(action.payload.updates.content).trackPoints).toEqual([{ date: past, result: '已复查，未再发生' }]);
  });

  it('删除前需要确认，确认后删除', () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    render(<QualityCasePane />);
    fireEvent.click(screen.getByTestId('qcase-row-c-processing'));
    fireEvent.click(screen.getByRole('button', { name: /^删除$/ }));
    expect(mocks.dispatch).not.toHaveBeenCalled();
    confirm.mockReturnValue(true);
    fireEvent.click(screen.getByRole('button', { name: /^删除$/ }));
    expect(mocks.dispatch).toHaveBeenCalledWith({ type: 'DELETE_NOTE', payload: 'c-processing' });
  });
});

describe('质量问题库：读不出来的记录', () => {
  beforeEach(() => { cleanup(); mocks.dispatch.mockReset(); mocks.state.notes = sampleNotes(); login('u1', 'member'); });

  it('内容损坏的记录标成「无法读取」，不影响其他记录', () => {
    mocks.state.notes.push(noteOf('c-bad', 'u1', '这不是数据'));
    render(<QualityCasePane />);
    expect(screen.getByTestId('qcase-unreadable').textContent).toContain('无法读取的记录（1 条）');
    expect(screen.getByTestId('qcase-unreadable-c-bad').textContent).toContain('内容不是有效的数据格式');
    expect(desktopRows()).toHaveLength(4);
  });

  it('无法读取的记录可以重新填写或删除', () => {
    mocks.state.notes.push(noteOf('c-bad', 'u1', '这不是数据'));
    render(<QualityCasePane />);
    fireEvent.click(screen.getByRole('button', { name: '重新填写' }));
    fireEvent.change(screen.getByLabelText(/不良区分/), { target: { value: '补录' } });
    fireEvent.change(screen.getByLabelText(/问题具体描述/), { target: { value: '重新填写的内容' } });
    fireEvent.click(screen.getByRole('button', { name: '保存' }));
    const action = mocks.dispatch.mock.calls[0][0];
    expect(action.type).toBe('UPDATE_NOTE');
    expect(action.payload.id).toBe('c-bad');

    vi.spyOn(window, 'confirm').mockReturnValue(true);
    fireEvent.click(screen.getByRole('button', { name: /^删除$/ }));
    expect(mocks.dispatch).toHaveBeenCalledWith({ type: 'DELETE_NOTE', payload: 'c-bad' });
  });
});

describe('质量问题库：汇总、图表与分享', () => {
  beforeEach(() => { cleanup(); mocks.dispatch.mockReset(); mocks.state.notes = sampleNotes(); login('u1', 'member'); });
  afterEach(() => { Object.defineProperty(URL, 'createObjectURL', { value: undefined, configurable: true, writable: true }); });

  it('汇总表：显示全部记录和状态统计，可以导出', () => {
    Object.defineProperty(URL, 'createObjectURL', { value: () => 'blob:mock', configurable: true, writable: true });
    Object.defineProperty(URL, 'revokeObjectURL', { value: () => {}, configurable: true, writable: true });
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    render(<QualityCasePane />);
    fireEvent.click(screen.getByTestId('qcase-summary-entry'));
    expect(screen.getByText(/本人的记录，共 4 条/)).toBeTruthy();
    expect(screen.getAllByTestId(/^qcase-sum-row-c-/)).toHaveLength(4);
    fireEvent.click(screen.getByTestId('qcase-export'));
    expect(screen.getByTestId('qcase-export-note').textContent).toBe('已导出 4 条记录');
  });

  it('汇总表：环境不支持下载时如实提示', () => {
    render(<QualityCasePane />);
    fireEvent.click(screen.getByTestId('qcase-summary-entry'));
    fireEvent.click(screen.getByTestId('qcase-export'));
    expect(screen.getByTestId('qcase-export-note').textContent).toContain('无法下载');
  });

  it('图表分析：点开后才加载图表，并切换到图表页', async () => {
    render(<QualityCasePane />);
    fireEvent.click(screen.getByTestId('qcase-charts'));
    expect(await screen.findByTestId('qcase-charts-mock')).toBeTruthy();
    expect(screen.queryByTestId('qcase-pane')).toBeNull();
  });

  it('分享：提供复制摘要、系统分享、邮件三种方式，并说明微信的限制', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    render(<QualityCasePane />);
    fireEvent.click(screen.getByTestId('qcase-share-entry'));
    expect(screen.getByTestId('share-text').textContent).toContain('质量问题记录');
    expect(screen.getByTestId('share-mail').getAttribute('href')?.startsWith('mailto:?subject=')).toBe(true);
    expect(screen.getByTestId('share-note').textContent).toContain('个人微信无法由系统自动发送');
    fireEvent.click(screen.getByTestId('share-copy'));
    expect(await screen.findByText('已复制文字摘要，可以粘贴到微信或邮件')).toBeTruthy();
    expect(writeText).toHaveBeenCalledWith((screen.getByTestId('share-text') as HTMLTextAreaElement).value);
    // 测试环境没有系统分享，如实提示而不是假装成功
    fireEvent.click(screen.getByTestId('share-sys'));
    expect(await screen.findByText(/不支持系统分享/)).toBeTruthy();
  });
});
