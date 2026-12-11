/**
 * 供应商链接：记录本人使用的界面
 * - 管理窗口：生成链接并显示链接地址和访问码；已有链接的列表与作废；采用供应商提交的内容
 * - 记录详情：入口受开关控制；打开记录时合并供应商提交的内容
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { Note } from '@/types';
import { QCASE_FOLDER, QCASE_TAG, emptyQualityCase, type QualityCase, type QualityCaseData } from '@/lib/qualityCase';
import { emptySupplierData, formatShareTime, type QualityShareLink, type SupplierData } from '@/lib/qualityShare';
import { setFeature, setMaster } from '@/lib/assistant/core';

const mocks = vi.hoisted(() => ({
  rpc: vi.fn(),
  dispatch: vi.fn(),
  state: { notes: [] as Note[], currentTeamId: 't1' as string | null },
}));
// 云端：只记录调用了哪个函数、传了什么参数
vi.mock('@/supabase/client', () => ({ getSupabaseClient: () => ({ rpc: mocks.rpc }) }));
// 状态仓库：保存合并结果时沿用「更新笔记」的动作，这里只记录动作
vi.mock('@/store/useStore', () => ({ useStore: () => ({ state: mocks.state, dispatch: mocks.dispatch }) }));

import QualityCaseShareLink from './QualityCaseShareLink';
import QualityCaseDetail from '@/pages/knowledge/QualityCaseDetail';

const OWNER = 'u1';

function record(over: Partial<QualityCaseData> = {}, extra: Partial<Pick<QualityCase, 'updatedAt'>> = {}): QualityCase {
  return {
    id: 'n1', ownerId: OWNER, createdAt: '2026-12-01T00:00:00.000Z', updatedAt: '2026-12-05T00:00:00.000Z', ...extra,
    data: {
      ...emptyQualityCase('2026-12-11'), no: 'Q-26-001', defect: '外观划伤', occurredOn: '2026-11-02', line: '总装线',
      supplier: '华信精密', description: '壳体出现划痕', causeNote: '内部原因说明-保密', ...over,
    },
  };
}

function noteOf(id: string): Note {
  return {
    id, teamId: 't1', title: '质量问题记录', content: '{}', folder: QCASE_FOLDER, color: '#ffffff', isPinned: false, category: '',
    tags: [QCASE_TAG], linkedItemId: null, linkedItemType: null, createdBy: OWNER, updatedBy: OWNER,
    createdAt: '2026-12-01T00:00:00.000Z', updatedAt: '2026-12-05T00:00:00.000Z',
  };
}

function link(over: Partial<QualityShareLink> = {}, supplierData: Partial<SupplierData> = {}): QualityShareLink {
  return {
    id: 's1', token: 'b'.repeat(32), noteId: 'n1', caseNo: 'Q-26-001', supplierName: '华信精密', defect: '外观划伤',
    expiresAt: '2027-01-10T08:00:00Z', state: 'active', supplierData: { ...emptySupplierData(), ...supplierData },
    createdAt: '2026-12-11T02:00:00Z', updatedAt: '2026-12-11T02:00:00Z', ...over,
  };
}

function answered(data: unknown, error: unknown = null) {
  mocks.rpc.mockResolvedValue({ data, error });
}

/** 让每个云端函数返回指定的内容（生成、作废之后窗口会重新读取链接） */
function cloudAnswers(answers: Record<string, unknown>) {
  mocks.rpc.mockImplementation(async (fn: string) => ({ data: answers[fn], error: null }));
}

const callsTo = (fn: string) => mocks.rpc.mock.calls.filter(c => c[0] === fn);
const now = () => new Date(2026, 11, 11, 9, 0, 0).getTime();

function renderDialog(rec: QualityCase = record(), onAdopt = vi.fn(), onClose = vi.fn()) {
  render(<QualityCaseShareLink record={rec} teamId="t1" onAdopt={onAdopt} onClose={onClose} />);
  return { onAdopt, onClose };
}

function renderDetail(rec: QualityCase, canEdit = true) {
  const noop = () => {};
  return render(
    <QualityCaseDetail
      record={rec} ownerName="张三" canEdit={canEdit} hasPrev={false} hasNext={false} today="2026-12-11"
      onBack={noop} onEdit={noop} onDelete={noop} onShare={noop} onExport={noop} onPrev={noop} onNext={noop} onFillTrack={noop}
    />,
  );
}

/** 把日期固定在 2026-12-11 09:00（本机时间），生成链接时的有效期才稳定 */
function freezeDate() {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(2026, 11, 11, 9, 0, 0));
}

beforeEach(() => {
  localStorage.clear(); sessionStorage.clear();
  setMaster(true); setFeature('qshare', true);
  mocks.rpc.mockReset(); mocks.dispatch.mockReset();
  mocks.state = { notes: [noteOf('n1')], currentTeamId: 't1' };
  freezeDate();
});
afterEach(() => { cleanup(); vi.useRealTimers(); localStorage.clear(); setFeature('qshare', true); });

describe('管理窗口：已有链接的列表', () => {
  it('列出这条记录已有的链接：状态、有效期至、最近一次供应商提交的时间；其他记录的链接不显示', async () => {
    answered([
      link({ id: 's1' }),
      link({ id: 's2', state: 'revoked', updatedAt: '2026-12-11T03:30:00Z' }, { interim: '临时隔离库存' }),
      link({ id: 's3', noteId: 'other-note' }),
    ]);
    renderDialog();
    const first = await screen.findByTestId('qshare-item-s1');
    expect(screen.getByTestId('qshare-item-state-s1').textContent).toBe('有效');
    expect(screen.getByTestId('qshare-item-expires-s1').textContent).toBe(formatShareTime('2027-01-10T08:00:00Z'));
    expect(screen.getByTestId('qshare-item-submitted-s1').textContent).toBe('还没有提交');
    expect(screen.getByTestId('qshare-item-state-s2').textContent).toBe('已作废');
    // 作废会刷新链接上的时间：已作废的链接不显示一个不准确的时间
    expect(screen.getByTestId('qshare-item-submitted-s2').textContent).toBe('作废之前（具体时间没有记录）');
    expect(screen.queryByTestId('qshare-item-s3')).toBeNull();
    expect(callsTo('qcs_list_mine')[0][1]).toEqual({ p_owner_id: OWNER });
    expect(first).toBeTruthy();
    // 窗口打开时只读取链接，不做别的云端操作
    expect(mocks.rpc.mock.calls.map(c => c[0])).toEqual(['qcs_list_mine']);
  });

  it('还没有生成过链接、或者读取失败时，如实说明', async () => {
    answered([]);
    renderDialog();
    expect((await screen.findByTestId('qshare-list-empty')).textContent).toContain('还没有生成过链接');
    cleanup();
    answered(null, { message: 'Failed to fetch' });
    renderDialog();
    expect((await screen.findByTestId('qshare-list-error')).textContent).toBe('暂时无法连接，请检查网络后稍后再试');
    expect(screen.queryByTestId('qshare-list-empty')).toBeNull();
  });

  it('状态分别是有效、已过期、已作废、已锁定；提交过内容的链接显示最近一次提交的时间', async () => {
    answered([
      link({ id: 'a' }), link({ id: 'b', state: 'expired', updatedAt: '2026-12-11T03:30:00Z' }, { interim: '临时隔离库存' }), link({ id: 'c', state: 'revoked' }), link({ id: 'd', state: 'locked' }),
    ]);
    renderDialog();
    await screen.findByTestId('qshare-item-d');
    expect(screen.getByTestId('qshare-item-state-a').textContent).toBe('有效');
    expect(screen.getByTestId('qshare-item-state-b').textContent).toBe('已过期');
    expect(screen.getByTestId('qshare-item-submitted-b').textContent).toBe(formatShareTime('2026-12-11T03:30:00Z'));
    expect(screen.getByTestId('qshare-item-state-c').textContent).toBe('已作废');
    expect(screen.getByTestId('qshare-item-state-d').textContent).toBe('已锁定');
  });
});

describe('管理窗口：生成链接', () => {
  it('说明供应商无需账号，链接和访问码建议分两条发送；默认有效期是 30 天', async () => {
    answered([]);
    renderDialog();
    await screen.findByTestId('qshare-list-empty');
    expect(screen.getByTestId('qshare-generate-note').textContent).toContain('供应商无需账号；链接和访问码建议分两条发给供应商');
    expect((screen.getByTestId('qshare-validity') as HTMLSelectElement).value).toBe('30');
    expect(screen.getByTestId('qshare-validity').textContent).toContain('7 天');
    expect(screen.getByTestId('qshare-validity').textContent).toContain('90 天');
  });

  it('点「生成」后显示链接地址和访问码，各带复制按钮；并提示访问码只显示这一次', async () => {
    answered({ ok: true }, null);
    renderDialog();
    await screen.findByTestId('qshare-list-empty');
    fireEvent.click(screen.getByTestId('qshare-generate'));
    const created = await screen.findByTestId('qshare-created');
    const args = callsTo('qcs_create')[0][1] as { p_token: string; p_access_code: string; p_snapshot: Record<string, unknown> };
    // 链接地址：当前地址（不含 # 之后的部分）+ #/q/ + 32 位随机串
    const url = (screen.getByTestId('qshare-url') as HTMLInputElement).value;
    expect(args.p_token).toMatch(/^[A-Za-z0-9]{32}$/);
    expect(url).toBe(`${window.location.href.split('#')[0]}#/q/${args.p_token}`);
    // 访问码：6 位，不含容易看错的字符
    expect(args.p_access_code).toMatch(/^[A-Z0-9]{6}$/);
    expect(args.p_access_code).not.toMatch(/[0OI1L]/);
    expect((screen.getByTestId('qshare-code') as HTMLInputElement).value).toBe(args.p_access_code);
    expect(within(created).getByTestId('qshare-copy-url').textContent).toContain('复制链接');
    expect(within(created).getByTestId('qshare-copy-code').textContent).toContain('复制访问码');
    expect(screen.getByTestId('qshare-once-note').textContent).toBe('访问码只显示这一次，忘记时可以作废后重新生成。');
    // 访问码不保存在本机
    for (let i = 0; i < localStorage.length; i++) expect(localStorage.getItem(localStorage.key(i) ?? '') ?? '').not.toContain(args.p_access_code);
  });

  it('生成时登记记录本人、记录、团队和供应商可见的内容；内部信息不会进入链接', async () => {
    answered({ ok: true });
    renderDialog(record({ permanentAction: '内部长期措施-保密', customFields: [{ name: '内部字段-保密', value: '内容' }] }));
    await screen.findByTestId('qshare-list-empty');
    fireEvent.click(screen.getByTestId('qshare-generate'));
    await screen.findByTestId('qshare-created');
    const args = callsTo('qcs_create')[0][1];
    expect(args).toMatchObject({
      p_owner_id: OWNER, p_team_id: 't1', p_note_id: 'n1', p_case_no: 'Q-26-001', p_supplier_name: '华信精密',
      p_snapshot: { no: 'Q-26-001', defect: '外观划伤', occurredOn: '2026-11-02', line: '总装线', supplier: '华信精密', description: '壳体出现划痕' },
    });
    expect(JSON.stringify(args.p_snapshot)).not.toContain('保密');
    // 默认有效期 30 天
    expect(Date.parse(args.p_expires_at) - now()).toBe(30 * 86400000);
  });

  it.each([[7, 7], [90, 90]] as const)('有效期选 %s 天时，按 %s 天生成', async (days, expected) => {
    answered({ ok: true });
    renderDialog();
    await screen.findByTestId('qshare-list-empty');
    fireEvent.change(screen.getByTestId('qshare-validity'), { target: { value: String(days) } });
    fireEvent.click(screen.getByTestId('qshare-generate'));
    await screen.findByTestId('qshare-created');
    const diff = Date.parse(callsTo('qcs_create')[0][1].p_expires_at) - now();
    expect(diff).toBeLessThanOrEqual(expected * 86400000);
    expect(diff).toBeGreaterThan((expected - 1) * 86400000);
  });

  it('生成之后重新读取链接，新的链接出现在列表里', async () => {
    let links: unknown[] = [];
    cloudAnswers({ qcs_create: { ok: true } });
    mocks.rpc.mockImplementation(async (fn: string) => ({ data: fn === 'qcs_create' ? { ok: true } : links, error: null }));
    renderDialog();
    await screen.findByTestId('qshare-list-empty');
    // 生成之后云端会多出一条新链接
    links = [link({ id: 'new', token: 'c'.repeat(32) })];
    fireEvent.click(screen.getByTestId('qshare-generate'));
    await screen.findByTestId('qshare-created');
    expect(await screen.findByTestId('qshare-item-new')).toBeTruthy();
    expect(callsTo('qcs_list_mine')).toHaveLength(2);
  });

  it('可以复制链接地址和访问码', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    answered({ ok: true });
    renderDialog();
    await screen.findByTestId('qshare-list-empty');
    fireEvent.click(screen.getByTestId('qshare-generate'));
    await screen.findByTestId('qshare-created');
    const url = (screen.getByTestId('qshare-url') as HTMLInputElement).value;
    const code = (screen.getByTestId('qshare-code') as HTMLInputElement).value;
    fireEvent.click(screen.getByTestId('qshare-copy-url'));
    await waitFor(() => expect(screen.getByTestId('qshare-note').textContent).toBe('已复制链接地址'));
    fireEvent.click(screen.getByTestId('qshare-copy-code'));
    await waitFor(() => expect(screen.getByTestId('qshare-note').textContent).toBe('已复制访问码'));
    expect(writeText.mock.calls).toEqual([[url], [code]]);
  });

  it('生成失败时说明原因，不显示链接和访问码', async () => {
    answered({ ok: false, error: 'bad_expiry' });
    renderDialog();
    await screen.findByTestId('qshare-list-empty');
    fireEvent.click(screen.getByTestId('qshare-generate'));
    expect((await screen.findByTestId('qshare-create-error')).textContent).toBe('选择的有效期不合适，请重新选择后再生成');
    expect(screen.queryByTestId('qshare-created')).toBeNull();
  });

  it('暂时连不上云端时如实提示', async () => {
    answered(null, { message: 'Failed to fetch' });
    renderDialog();
    await screen.findByTestId('qshare-list-error');
    fireEvent.click(screen.getByTestId('qshare-generate'));
    expect((await screen.findByTestId('qshare-create-error')).textContent).toBe('暂时无法连接，请检查网络后稍后再试');
    expect(screen.queryByTestId('qshare-created')).toBeNull();
  });
});

describe('管理窗口：作废链接', () => {
  it('有效和已锁定的链接有「作废」；已过期、已作废的没有', async () => {
    answered([link({ id: 'a' }), link({ id: 'b', state: 'locked' }), link({ id: 'c', state: 'expired' }), link({ id: 'd', state: 'revoked' })]);
    renderDialog();
    await screen.findByTestId('qshare-item-d');
    expect(screen.getByTestId('qshare-item-revoke-a')).toBeTruthy();
    expect(screen.getByTestId('qshare-item-revoke-b')).toBeTruthy();
    expect(screen.queryByTestId('qshare-item-revoke-c')).toBeNull();
    expect(screen.queryByTestId('qshare-item-revoke-d')).toBeNull();
  });

  it('作废前需要确认；取消时不作废', async () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    answered([link()]);
    renderDialog();
    await screen.findByTestId('qshare-item-s1');
    fireEvent.click(screen.getByTestId('qshare-item-revoke-s1'));
    expect(confirm).toHaveBeenCalledTimes(1);
    expect(callsTo('qcs_revoke')).toHaveLength(0);
  });

  it('确认后作废，列表里这条链接变为已作废', async () => {
    let revoked = false;
    vi.spyOn(window, 'confirm').mockImplementation(() => { revoked = true; return true; });
    mocks.rpc.mockImplementation(async (fn: string) => ({
      data: fn === 'qcs_revoke' ? { ok: true } : [link(revoked ? { state: 'revoked' } : {})],
      error: null,
    }));
    renderDialog();
    await screen.findByTestId('qshare-item-s1');
    fireEvent.click(screen.getByTestId('qshare-item-revoke-s1'));
    await waitFor(() => expect(screen.getByTestId('qshare-item-state-s1').textContent).toBe('已作废'));
    expect(callsTo('qcs_revoke')[0][1]).toEqual({ p_id: 's1', p_owner_id: OWNER });
    expect(screen.getByTestId('qshare-note').textContent).toBe('已作废这条链接');
    expect(screen.queryByTestId('qshare-item-revoke-s1')).toBeNull();
  });
});

describe('管理窗口：采用供应商提交的内容', () => {
  it('链接上有记录里还没有的内容时显示「采用」，点后交给记录详情处理', async () => {
    answered([link({}, { interim: '临时隔离库存', track: '首批合格' })]);
    const { onAdopt } = renderDialog();
    await screen.findByTestId('qshare-item-s1');
    const content = screen.getByTestId('qshare-item-content-s1').textContent ?? '';
    expect(content).toContain('临时措施');
    expect(content).toContain('临时隔离库存');
    expect(content).toContain('跟踪结果');
    fireEvent.click(screen.getByTestId('qshare-item-adopt-s1'));
    expect(onAdopt).toHaveBeenCalledWith(expect.objectContaining({ id: 's1' }));
  });

  it('供应商提交的内容都已经写进记录时，不再显示「采用」', async () => {
    answered([link({}, { interim: '临时隔离库存' })]);
    renderDialog(record({ interimAction: '临时隔离库存' }));
    await screen.findByTestId('qshare-item-s1');
    expect(screen.getByTestId('qshare-item-content-s1').textContent).toContain('临时隔离库存');
    expect(screen.queryByTestId('qshare-item-adopt-s1')).toBeNull();
  });

  it('供应商还没有提交内容时，不显示内容和「采用」', async () => {
    answered([link()]);
    renderDialog();
    await screen.findByTestId('qshare-item-s1');
    expect(screen.queryByTestId('qshare-item-content-s1')).toBeNull();
    expect(screen.queryByTestId('qshare-item-adopt-s1')).toBeNull();
  });
});

describe('管理窗口：关闭', () => {
  it('点关闭按钮、点窗口外的区域或按 Esc 都可以关闭', async () => {
    answered([]);
    const { onClose } = renderDialog();
    await screen.findByTestId('qshare-list-empty');
    fireEvent.click(screen.getByTestId('qshare-close'));
    fireEvent.keyDown(document, { key: 'Escape' });
    fireEvent.click(screen.getByTestId('qshare-generate-box')); // 点窗口里面不应该关闭
    expect(onClose).toHaveBeenCalledTimes(2);
  });
});

describe('记录详情：入口', () => {
  it('本人打开记录时，在「分享」旁边有「生成供应商链接」，点开是管理窗口', async () => {
    answered([]);
    renderDetail(record());
    const entry = screen.getByTestId('qcase-share-link-open');
    expect(entry.textContent).toContain('生成供应商链接');
    expect(screen.getByRole('button', { name: /分享/ })).toBeTruthy(); // 原来的「分享」还在
    fireEvent.click(entry);
    expect(await screen.findByRole('dialog', { name: '生成供应商链接' })).toBeTruthy();
    fireEvent.click(screen.getByTestId('qshare-close'));
    expect(screen.queryByTestId('qshare-dialog')).toBeNull();
  });

  it('开关关闭时没有入口，也不查询链接', async () => {
    setFeature('qshare', false);
    answered([]);
    renderDetail(record());
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 20)); });
    expect(screen.queryByTestId('qcase-share-link-open')).toBeNull();
    expect(screen.getByRole('button', { name: /分享/ })).toBeTruthy();
    expect(mocks.rpc).not.toHaveBeenCalled();
    expect(mocks.dispatch).not.toHaveBeenCalled();
  });

  it('不是本人的记录（管理员查看）没有入口，也不查询、不合并', async () => {
    answered([]);
    renderDetail(record(), false);
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 20)); });
    expect(screen.queryByTestId('qcase-share-link-open')).toBeNull();
    expect(mocks.rpc).not.toHaveBeenCalled();
    expect(mocks.dispatch).not.toHaveBeenCalled();
  });
});

describe('记录详情：打开记录时合并供应商提交的内容', () => {
  it('把供应商提交的内容填进记录里还没有填写的栏目，并追加一条跟踪记录；沿用更新笔记的保存方式', async () => {
    answered([
      link({ id: 's1', updatedAt: '2026-12-10T02:00:00Z' }, { interim: '临时隔离库存', actionDate: '2027-01-15', track: '首批 200 件合格' }),
      link({ id: 'other', noteId: 'another-note' }, { hoshin: '不属于这条记录' }),
    ]);
    renderDetail(record());
    expect(await screen.findByTestId('qcase-share-applied')).toBeTruthy();
    expect(mocks.dispatch).toHaveBeenCalledTimes(1);
    const action = mocks.dispatch.mock.calls[0][0];
    expect(action.type).toBe('UPDATE_NOTE');
    expect(action.payload.id).toBe('n1');
    expect(action.payload.updates.updatedBy).toBe(OWNER);
    expect(action.payload.updates.tags).toEqual([QCASE_TAG]);
    const saved = JSON.parse(action.payload.updates.content);
    expect(saved).toMatchObject({ interimAction: '临时隔离库存', actionDueDate: '2027-01-15', trackPoints: [{ date: '2026-12-10', result: '首批 200 件合格' }] });
    // 记录里的其他内容保持原样
    expect(saved.causeNote).toBe('内部原因说明-保密');
    expect(saved.hoshin).toBeUndefined();
    expect(saved.horizontalSpread).toBe('');
    expect(screen.getByTestId('qcase-share-applied').textContent).toContain('临时措施、完成日期、跟踪结果');
  });

  it('记录在供应商提交之后修改过的栏目不覆盖：列出供应商的内容，本人点「采用」后才写入', async () => {
    answered([link({ updatedAt: '2026-12-10T02:00:00Z' }, { action: '供应商提交的长期措施' })]);
    renderDetail(record({ permanentAction: '本人修改的长期措施' }, { updatedAt: '2026-12-11T00:00:00.000Z' }));
    const kept = await screen.findByTestId('qcase-share-kept');
    expect(kept.textContent).toContain('长期措施：供应商提交的长期措施');
    expect(mocks.dispatch).not.toHaveBeenCalled();
    fireEvent.click(within(kept).getByRole('button', { name: '采用' }));
    expect(mocks.dispatch).toHaveBeenCalledTimes(1);
    const saved = JSON.parse(mocks.dispatch.mock.calls[0][0].payload.updates.content);
    expect(saved.permanentAction).toBe('供应商提交的长期措施');
    expect(screen.queryByTestId('qcase-share-kept')).toBeNull();
  });

  it('点「知道了」后不再提示；供应商再次提交后重新提示', async () => {
    answered([link({ updatedAt: '2026-12-10T02:00:00Z' }, { action: '供应商提交的长期措施' })]);
    const rec = record({ permanentAction: '本人修改的长期措施' }, { updatedAt: '2026-12-13T00:00:00.000Z' });
    const first = renderDetail(rec);
    fireEvent.click(await screen.findByRole('button', { name: '知道了' }));
    expect(screen.queryByTestId('qcase-share-merged')).toBeNull();
    first.unmount();
    cleanup();

    // 再次打开同一条记录：同一份提交不再提示
    const second = renderDetail(rec);
    await waitFor(() => expect(callsTo('qcs_list_mine')).toHaveLength(2));
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 20)); });
    expect(screen.queryByTestId('qcase-share-merged')).toBeNull();
    second.unmount();
    cleanup();

    // 供应商重新提交（提交时间变了）：重新提示
    answered([link({ updatedAt: '2026-12-12T02:00:00Z' }, { action: '供应商重新提交的长期措施' })]);
    renderDetail(rec);
    expect((await screen.findByTestId('qcase-share-kept')).textContent).toContain('供应商重新提交的长期措施');
  });

  it('供应商提交的内容都已经在记录里时，不重复写入，也不提示', async () => {
    answered([link({ updatedAt: '2026-12-10T02:00:00Z' }, { interim: '临时隔离库存', track: '首批合格' })]);
    renderDetail(record({ interimAction: '临时隔离库存', trackPoints: [{ date: '2026-12-10', result: '首批合格' }] }));
    await waitFor(() => expect(callsTo('qcs_list_mine')).toHaveLength(1));
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 20)); });
    expect(mocks.dispatch).not.toHaveBeenCalled();
    expect(screen.queryByTestId('qcase-share-merged')).toBeNull();
  });

  it('暂时读不到链接时不合并，也不提示', async () => {
    answered(null, { message: 'Failed to fetch' });
    renderDetail(record());
    await waitFor(() => expect(callsTo('qcs_list_mine')).toHaveLength(1));
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 20)); });
    expect(mocks.dispatch).not.toHaveBeenCalled();
    expect(screen.queryByTestId('qcase-share-merged')).toBeNull();
  });

  it('开关关闭时不合并供应商提交的内容', async () => {
    setFeature('qshare', false);
    answered([link({ updatedAt: '2026-12-10T02:00:00Z' }, { interim: '临时隔离库存' })]);
    renderDetail(record());
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 20)); });
    expect(mocks.rpc).not.toHaveBeenCalled();
    expect(mocks.dispatch).not.toHaveBeenCalled();
    expect(screen.queryByTestId('qcase-share-merged')).toBeNull();
  });
});
