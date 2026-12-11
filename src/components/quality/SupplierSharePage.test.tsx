/**
 * 供应商打开的页面
 * - 输入访问码：错误、锁定、链接失效时的提示；正确进入后能看到问题信息，看不到内部字段
 * - 保存：成功与失败的提示，失败时输入的内容不丢失
 * - 地址是供应商链接时：应用不连接云端、不下载团队数据、不启动需要团队数据的后台任务
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';

const mocks = vi.hoisted(() => ({
  rpc: vi.fn(),
  client: null as { rpc: typeof vi.fn } | null,
  fetchAll: vi.fn(),
  initSupabase: vi.fn(),
  setRLSContext: vi.fn(),
  startAiPushScan: vi.fn(),
  startAutomaton: vi.fn(),
}));

// 云端：页面只通过 rpc 调用「打开链接」「提交内容」两个函数
vi.mock('@/supabase/client', () => ({
  getSupabaseClient: () => mocks.client,
  initSupabase: mocks.initSupabase,
  resetSupabase: vi.fn(),
  setRLSContext: mocks.setRLSContext,
}));
// 状态仓库连接云端时下载数据的入口：换成模拟实现，用来证明有没有发起下载
vi.mock('@/store/supabase', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/store/supabase')>()),
  fetchAllFromSupabase: mocks.fetchAll,
}));
// 登录后才会用到的模块都换成空实现，测试不依赖它们
vi.mock('@/components/layout/Layout', async () => {
  const { createElement } = await import('react');
  return { default: ({ currentPage }: { currentPage: string }) => createElement('div', { 'data-testid': 'app-layout' }, `页面:${currentPage}`) };
});
vi.mock('@/components/assistant/AssistantBridge', () => ({ AssistantBridge: () => null }));
vi.mock('@/lib/featureFlags', () => ({ FeatureFlagProvider: ({ children }: { children?: unknown }) => children }));
vi.mock('@/components/DegradedMode', () => ({ DegradedBanner: () => null }));
vi.mock('@/lib/pushEventEngine', () => ({ startAiPushScan: mocks.startAiPushScan, stopAiPushScan: vi.fn() }));
vi.mock('@/lib/ai/aiAutomaton', () => ({ startAutomaton: mocks.startAutomaton, stopAutomaton: vi.fn() }));
vi.mock('@/lib/sentry', () => ({ initSentry: vi.fn(), setSentryUser: vi.fn(), clearSentryUser: vi.fn() }));
vi.mock('@/lib/swUpdate', () => ({ initSwUpdateGuard: async () => () => {} }));
vi.mock('@/lib/nativeBridge', () => ({ initNativeFeatures: vi.fn() }));
vi.mock('@/hooks/useShareTarget', () => ({ useShareTarget: () => {} }));

import SupplierSharePage from './SupplierSharePage';
import App from '@/App';
import { StoreProvider } from '@/store/useStore';

const TOKEN = 'a'.repeat(32);

/** 云端返回的问题信息。清单之外的内容是故意放进去的，用来确认页面不会显示它们 */
const caseFromCloud = {
  no: 'Q-26-001', defect: '外观划伤', occurredOn: '2026-11-02', line: '总装线', supplier: '华信精密', description: '壳体出现划痕',
  photos: ['data:image/jpeg;base64,AAAA'], photosOmitted: false,
  causes: { man: '内部原因-保密' }, causeNote: '内部原因说明-保密', closeConclusion: '内部结论-保密', customFields: [{ name: '内部字段-保密', value: '内部内容-保密' }],
};
const SECRET_TEXT = ['内部原因-保密', '内部原因说明-保密', '内部结论-保密', '内部字段-保密', '内部内容-保密'];

function answered(data: unknown, error: unknown = null) {
  mocks.client = { rpc: mocks.rpc };
  mocks.rpc.mockResolvedValue({ data, error });
}
function enterWith(code: string) {
  fireEvent.change(screen.getByLabelText('访问码'), { target: { value: code } });
  fireEvent.click(screen.getByTestId('qshare-enter'));
}
/** 打开页面，输入访问码并进入 */
async function openWith(code = 'AB2345') {
  answered({ ok: true, case: caseFromCloud, data: {}, supplierName: '华信精密', expiresAt: '2027-01-10T08:00:00Z' });
  render(<SupplierSharePage token={TOKEN} />);
  enterWith(code);
  await screen.findByTestId('qshare-case');
}
const note = () => screen.getByTestId('qshare-save-note').textContent;

beforeEach(() => {
  localStorage.clear(); sessionStorage.clear();
  window.location.hash = '';
  mocks.rpc.mockReset(); mocks.client = { rpc: mocks.rpc };
  mocks.fetchAll.mockReset(); mocks.initSupabase.mockReset(); mocks.setRLSContext.mockReset();
  mocks.startAiPushScan.mockReset(); mocks.startAutomaton.mockReset();
});
afterEach(() => { cleanup(); window.location.hash = ''; localStorage.clear(); sessionStorage.clear(); });

describe('供应商页面：第一次打开', () => {
  it('显示标题、访问码输入和页脚，此时不调用云端', () => {
    render(<SupplierSharePage token={TOKEN} />);
    expect(screen.getByText('质量问题处理进展')).toBeTruthy();
    expect(screen.getByLabelText('访问码')).toBeTruthy();
    expect(screen.getByText('由团队业务中台提供')).toBeTruthy();
    expect(screen.queryByTestId('qshare-case')).toBeNull();
    expect(mocks.rpc).not.toHaveBeenCalled();
  });

  it('访问码不足 6 位时提示输入 6 位访问码，不请求云端', async () => {
    render(<SupplierSharePage token={TOKEN} />);
    enterWith('12');
    expect((await screen.findByTestId('qshare-gate-error')).textContent).toBe('请输入 6 位访问码');
    expect(mocks.rpc).not.toHaveBeenCalled();
  });

  it('访问码里的字母不区分大小写：输入小写也能进入', async () => {
    await openWith('ab2345');
    expect(screen.getByTestId('qshare-case')).toBeTruthy();
    expect(mocks.rpc.mock.calls[0]).toEqual(['qcs_open', { p_token: TOKEN, p_access_code: 'AB2345' }]);
  });

  it('按回车键同样可以进入', async () => {
    answered({ ok: false, error: 'wrong_code', remaining: 3 });
    render(<SupplierSharePage token={TOKEN} />);
    fireEvent.change(screen.getByLabelText('访问码'), { target: { value: 'AB2345' } });
    fireEvent.keyDown(screen.getByLabelText('访问码'), { key: 'Enter' });
    expect((await screen.findByTestId('qshare-gate-error')).textContent).toBe('访问码不正确，还可以尝试 3 次');
  });
});

describe('供应商页面：访问码不对或链接失效', () => {
  it('访问码不正确：提示还可以尝试几次，不显示问题信息', async () => {
    answered({ ok: false, error: 'wrong_code', remaining: 3 });
    render(<SupplierSharePage token={TOKEN} />);
    enterWith('000000');
    expect((await screen.findByTestId('qshare-gate-error')).textContent).toBe('访问码不正确，还可以尝试 3 次');
    expect(screen.queryByTestId('qshare-case')).toBeNull();
    expect(screen.queryByTestId('qshare-form')).toBeNull();
    // 输入框还在，可以重新输入
    expect(screen.getByLabelText('访问码')).toBeTruthy();
  });

  it('输错次数过多被锁定：提示等待的秒数', async () => {
    answered({ ok: false, error: 'locked', waitSeconds: 120 });
    render(<SupplierSharePage token={TOKEN} />);
    enterWith('000000');
    expect((await screen.findByTestId('qshare-gate-error')).textContent).toBe('尝试次数过多，请 120 秒后再试');
    expect(screen.queryByTestId('qshare-case')).toBeNull();
  });

  it.each([
    ['revoked', '这条链接已经作废，请联系对方重新生成'],
    ['not_found', '链接不存在，请向对方确认链接是否完整'],
    ['expired', '这条链接已经超过有效期，请联系对方重新生成'],
  ] as const)('链接%s：显示对应的说明，不显示任何问题信息，也不能再输入访问码', async (error, message) => {
    answered({ ok: false, error });
    render(<SupplierSharePage token={TOKEN} />);
    enterWith('AB2345');
    expect((await screen.findByTestId('qshare-gate-error')).textContent).toBe(message);
    expect(screen.queryByTestId('qshare-case')).toBeNull();
    expect(screen.queryByLabelText('访问码')).toBeNull();
    expect(screen.queryByTestId('qshare-enter')).toBeNull();
  });

  it('暂时连不上云端：提示检查网络，可以再试', async () => {
    answered(null, { message: 'Failed to fetch' });
    render(<SupplierSharePage token={TOKEN} />);
    enterWith('AB2345');
    expect((await screen.findByTestId('qshare-gate-error')).textContent).toBe('暂时无法连接，请检查网络后稍后再试');
    expect(screen.getByLabelText('访问码')).toBeTruthy();
    expect(screen.queryByTestId('qshare-case')).toBeNull();
  });
});

describe('供应商页面：进入之后', () => {
  it('显示问题信息：编号、不良区分、发生日期、产线、问题描述和照片', async () => {
    await openWith();
    const info = screen.getByTestId('qshare-case').textContent ?? '';
    for (const key of ['Q-26-001', '外观划伤', '2026-11-02', '总装线', '壳体出现划痕', '华信精密']) expect(info).toContain(key);
    expect(screen.getByTestId('qshare-photos').querySelector('img')).toBeTruthy();
    expect(screen.getByText('由团队业务中台提供')).toBeTruthy();
  });

  it('不显示原因分析、原因说明、关闭结论、自定义字段等内部信息，页面上也没有团队的其他信息', async () => {
    await openWith();
    const text = screen.getByTestId('qshare-supplier-page').textContent ?? '';
    for (const secret of SECRET_TEXT) expect(text).not.toContain(secret);
    for (const label of ['原因分析', '原因说明', '关闭结论', '自定义字段', '负责人', '责任人']) expect(text).not.toContain(label);
  });

  it('照片没有放进链接时，提示照片请在电脑端查看', async () => {
    answered({ ok: true, case: { ...caseFromCloud, photos: [], photosOmitted: true }, data: {}, supplierName: '华信精密', expiresAt: '2027-01-10T08:00:00Z' });
    render(<SupplierSharePage token={TOKEN} />);
    enterWith('AB2345');
    expect((await screen.findByTestId('qshare-photos-omitted')).textContent).toBe('照片请在电脑端查看');
    expect(screen.queryByTestId('qshare-photos')).toBeNull();
  });

  it('输入框里预先填入上次提交的内容', async () => {
    answered({ ok: true, case: caseFromCloud, data: { interim: '上次的临时措施', action: '上次的长期措施', actionDate: '2027-01-15', hoshin: '上次的水平展开', track: '上次的跟踪结果' }, supplierName: '华信精密', expiresAt: '2027-01-10T08:00:00Z' });
    render(<SupplierSharePage token={TOKEN} />);
    enterWith('AB2345');
    await screen.findByTestId('qshare-form');
    expect((screen.getByTestId('qshare-interim') as HTMLTextAreaElement).value).toBe('上次的临时措施');
    expect((screen.getByTestId('qshare-action') as HTMLTextAreaElement).value).toBe('上次的长期措施');
    expect((screen.getByTestId('qshare-action-date') as HTMLInputElement).value).toBe('2027-01-15');
    expect((screen.getByTestId('qshare-hoshin') as HTMLTextAreaElement).value).toBe('上次的水平展开');
    expect((screen.getByTestId('qshare-track') as HTMLTextAreaElement).value).toBe('上次的跟踪结果');
  });

  it('保存成功：提示已保存，对方打开记录时就能看到；提交的内容只有四个方面的五个字段', async () => {
    await openWith();
    fireEvent.change(screen.getByLabelText('临时措施'), { target: { value: '临时隔离库存' } });
    fireEvent.change(screen.getByLabelText('长期措施'), { target: { value: '增加出货检验' } });
    fireEvent.change(screen.getByLabelText('完成日期'), { target: { value: '2027-01-15' } });
    fireEvent.change(screen.getByLabelText('水平展开结果'), { target: { value: '同类产品一并排查' } });
    fireEvent.change(screen.getByLabelText('跟踪结果'), { target: { value: '首批 200 件合格' } });
    fireEvent.click(screen.getByTestId('qshare-save'));
    expect(await screen.findByText('已保存，对方打开记录时就能看到')).toBeTruthy();
    expect(mocks.rpc.mock.calls[1]).toEqual(['qcs_submit', {
      p_token: TOKEN, p_access_code: 'AB2345',
      p_data: { interim: '临时隔离库存', action: '增加出货检验', actionDate: '2027-01-15', hoshin: '同类产品一并排查', track: '首批 200 件合格' },
    }]);
    // 保存后输入的内容还在，可以接着修改
    expect((screen.getByTestId('qshare-interim') as HTMLTextAreaElement).value).toBe('临时隔离库存');
  });

  it('保存没有成功：按原因提示，输入的内容不会丢失', async () => {
    await openWith();
    fireEvent.change(screen.getByLabelText('临时措施'), { target: { value: '临时隔离库存' } });
    fireEvent.change(screen.getByLabelText('跟踪结果'), { target: { value: '首批合格' } });
    mocks.rpc.mockResolvedValue({ data: { ok: false, error: 'wrong_code', remaining: 2 }, error: null });
    fireEvent.click(screen.getByTestId('qshare-save'));
    await waitFor(() => expect(note()).toBe('访问码不正确，还可以尝试 2 次'));
    expect((screen.getByTestId('qshare-interim') as HTMLTextAreaElement).value).toBe('临时隔离库存');
    expect((screen.getByTestId('qshare-track') as HTMLTextAreaElement).value).toBe('首批合格');
    // 链接过期、被锁定、连不上云端时同样保留输入的内容
    for (const [data, message] of [
      [{ ok: false, error: 'expired' }, '这条链接已经超过有效期，请联系对方重新生成'],
      [{ ok: false, error: 'locked', waitSeconds: 60 }, '尝试次数过多，请 60 秒后再试'],
      [null, '暂时无法连接，请检查网络后稍后再试'],
    ] as const) {
      mocks.rpc.mockResolvedValue({ data, error: data ? null : { message: 'Failed to fetch' } });
      fireEvent.click(screen.getByTestId('qshare-save'));
      await waitFor(() => expect(note()).toBe(message));
      expect((screen.getByTestId('qshare-interim') as HTMLTextAreaElement).value).toBe('临时隔离库存');
    }
  });

  it('完成日期填写的格式保存不了时，提示按要求填写，输入的内容不会丢失', async () => {
    await openWith();
    fireEvent.change(screen.getByLabelText('临时措施'), { target: { value: '临时隔离库存' } });
    mocks.rpc.mockResolvedValue({ data: { ok: false, error: 'bad_date' }, error: null });
    fireEvent.click(screen.getByTestId('qshare-save'));
    await waitFor(() => expect(note()).toContain('完成日期的格式不对'));
    expect((screen.getByTestId('qshare-interim') as HTMLTextAreaElement).value).toBe('临时隔离库存');
  });
});

describe('地址是供应商链接时：应用不连接云端', () => {
  it('直接显示供应商页面：不显示登录页和登录后的界面，不连接云端、不下载团队数据，也不启动后台任务', async () => {
    window.location.hash = `#/q/${TOKEN}`;
    render(<App />);
    expect(await screen.findByTestId('qshare-supplier-page')).toBeTruthy();
    expect(screen.getByText('质量问题处理进展')).toBeTruthy();
    // 没有登录页，也没有登录后的界面
    expect(screen.queryByPlaceholderText('请输入姓名、手机号、微信号或邮箱')).toBeNull();
    expect(screen.queryByText('团队业务中台')).toBeNull();
    expect(screen.queryByText(/名团队成员/)).toBeNull();
    expect(screen.queryByTestId('app-layout')).toBeNull();
    // 等挂载之后的异步步骤都执行完，再核对
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 50)); });
    expect(mocks.initSupabase).not.toHaveBeenCalled();
    expect(mocks.fetchAll).not.toHaveBeenCalled(); // 没有下载团队数据
    expect(mocks.setRLSContext).not.toHaveBeenCalled();
    expect(mocks.rpc).not.toHaveBeenCalled(); // 输入访问码之前，不调用任何云端函数
    expect(mocks.startAiPushScan).not.toHaveBeenCalled();
    expect(mocks.startAutomaton).not.toHaveBeenCalled();
  });

  it('对照：普通地址打开时，应用照常连接云端并下载数据（说明上面的检查确实能发现连接）', async () => {
    mocks.client = null;
    window.location.hash = '#/dashboard';
    render(<App />);
    await waitFor(() => expect(mocks.initSupabase).toHaveBeenCalledTimes(1));
    expect(mocks.fetchAll).toHaveBeenCalledTimes(1);
  });

  it('状态仓库本身在供应商地址下也不连接云端', async () => {
    mocks.client = null;
    window.location.hash = `#/q/${TOKEN}`;
    const first = render(<StoreProvider><div>内容</div></StoreProvider>);
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 50)); });
    expect(mocks.initSupabase).not.toHaveBeenCalled();
    expect(mocks.fetchAll).not.toHaveBeenCalled();
    first.unmount();
    cleanup();

    window.location.hash = '#/dashboard';
    render(<StoreProvider><div>内容</div></StoreProvider>);
    await waitFor(() => expect(mocks.initSupabase).toHaveBeenCalledTimes(1));
  });
});
