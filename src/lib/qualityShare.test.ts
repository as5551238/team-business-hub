/**
 * 供应商链接：纯逻辑测试
 * - 链接地址、随机串、访问码
 * - 供应商可以看到的内容（不含内部信息；照片过大时不包含）
 * - 合并规则
 * - 五个云端函数的结果映射，以及调用不可用时的处理
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { emptyQualityCase, type QualityCaseData } from './qualityCase';
import {
  ACCESS_CODE_ALPHABET, SUPPLIER_SNAPSHOT_LIMIT_BYTES, buildSupplierSnapshot, buildSupplierShareUrl, checkSupplierData,
  createQualityShare, describeAccessError, describeCreateError, emptySupplierData, formatShareTime, generateAccessCode,
  generateShareToken, hasSupplierContent, isSupplierShareAddress, listMyQualityShares, loadSeenShares, markShareSeen,
  mergeSupplierSubmissions, openQualityShare, readSupplierData, readSupplierSnapshot, revokeQualityShare, shareExpiresAt,
  submitQualityShare, supplierShareTokenFromHash, toSupplierPayload, toTimeMs,
  type QualityShareLink,
} from './qualityShare';

const mocks = vi.hoisted(() => ({
  rpc: vi.fn(),
  client: null as { rpc: typeof vi.fn } | null,
  // initSupabase 创建出来的客户端；为 null 表示无法创建
  initClient: null as { rpc: typeof vi.fn } | null,
  initArgs: [] as unknown[],
}));
// 云端：只记录调用了哪个函数、传了什么参数；client 为 null 表示浏览器里还没有云端客户端
vi.mock('@/supabase/client', () => ({
  getSupabaseClient: () => mocks.client,
  initSupabase: (...args: unknown[]) => { mocks.initArgs = args; return mocks.initClient; },
}));

const T = '2026-12-11';

function record(over: Partial<QualityCaseData> = {}): QualityCaseData {
  return { ...emptyQualityCase(T), no: 'Q-26-001', defect: '外观划伤', occurredOn: '2026-11-02', line: '总装线', supplier: '华信精密', description: '壳体出现划痕', ...over };
}

/** 造一张指定字节数的内嵌图片 */
function fakePhoto(bytes: number): string {
  const b64 = 'A'.repeat(Math.ceil(bytes / 3) * 4);
  return `data:image/jpeg;base64,${b64.slice(0, -2)}==`;
}

function share(over: Partial<QualityShareLink> = {}): QualityShareLink {
  return { id: 's1', noteId: 'n1', token: 'b'.repeat(32), caseNo: 'Q-26-001', supplierName: '华信精密', defect: '外观划伤', expiresAt: '2027-01-10T08:00:00Z', state: 'active', createdAt: '2026-12-11T01:00:00Z', updatedAt: '2026-12-10T02:00:00.000Z', supplierData: emptySupplierData(), ...over };
}

function answered(data: unknown, error: unknown = null) {
  mocks.client = { rpc: mocks.rpc };
  mocks.rpc.mockResolvedValue({ data, error });
}

beforeEach(() => { localStorage.clear(); mocks.rpc.mockReset(); mocks.client = { rpc: mocks.rpc }; });
afterEach(() => { localStorage.clear(); vi.restoreAllMocks(); });

describe('供应商链接：链接地址', () => {
  it('当前地址里 # 之后的部分去掉，再接上 #/q/ 和随机串', () => {
    expect(buildSupplierShareUrl('https://example.com/app/?from=x#/knowledge', 'abc123')).toBe('https://example.com/app/?from=x#/q/abc123');
    expect(buildSupplierShareUrl('https://example.com/app/index.html', 'abc123')).toBe('https://example.com/app/index.html#/q/abc123');
    expect(buildSupplierShareUrl('https://example.com/app/', 'abc123')).toBe('https://example.com/app/#/q/abc123');
  });

  it('从地址里认出供应商链接页面，并取出随机串；其他地址不是', () => {
    expect(supplierShareTokenFromHash('#/q/abc123')).toBe('abc123');
    expect(supplierShareTokenFromHash('#/q/abc123?x=1')).toBe('abc123');
    expect(isSupplierShareAddress('#/q/abc123')).toBe(true);
    for (const hash of ['', '#', '#/', '#/dashboard', '#/knowledge', '#/q/', '#/quality/abc', 'dashboard']) {
      expect(supplierShareTokenFromHash(hash)).toBeNull();
      expect(isSupplierShareAddress(hash)).toBe(false);
    }
  });
});

describe('供应商链接：随机串与访问码', () => {
  it('随机串是 32 位字母和数字，访问码是 6 位且不含容易看错的字符', () => {
    expect(generateShareToken()).toMatch(/^[A-Za-z0-9]{32}$/);
    const code = generateAccessCode();
    expect(code).toMatch(/^[A-Z0-9]{6}$/);
    for (const ch of code) expect(ACCESS_CODE_ALPHABET).toContain(ch);
    expect(ACCESS_CODE_ALPHABET).not.toMatch(/[0OI1L]/);
  });

  it('连续生成 200 次，随机串和访问码都没有重复', () => {
    const tokens = new Set(Array.from({ length: 200 }, () => generateShareToken()));
    const codes = new Set(Array.from({ length: 200 }, () => generateAccessCode()));
    expect(tokens.size).toBe(200);
    expect(codes.size).toBe(200);
  });

  it('浏览器不支持安全随机数时，仍然能生成符合要求的随机串和访问码', () => {
    vi.spyOn(globalThis.crypto, 'getRandomValues').mockImplementation(() => { throw new Error('not supported'); });
    expect(generateShareToken()).toMatch(/^[A-Za-z0-9]{32}$/);
    expect(generateAccessCode()).toMatch(/^[A-Z0-9]{6}$/);
  });
});

describe('供应商链接：有效期', () => {
  const now = new Date('2026-12-11T08:00:00.000Z');

  it('有效期从现在算起，7 天和 30 天是整的时间', () => {
    expect(shareExpiresAt(7, now)).toBe('2026-12-18T08:00:00.000Z');
    expect(shareExpiresAt(30, now)).toBe('2027-01-10T08:00:00.000Z');
  });

  it('90 天的一档提前几分钟，避免手机时间比云端略快时被拒绝', () => {
    expect(shareExpiresAt(90, now)).toBe(new Date(now.getTime() + 90 * 86400000 - 5 * 60000).toISOString());
  });
});

describe('供应商链接：供应商可以看到的内容', () => {
  const secret = {
    interimDate: '内部日期-保密', causes: { man: '内部原因人-保密', machine: '内部原因机-保密', material: '', method: '', env: '' },
    causeNote: '内部原因说明-保密', actionOwner: '内部责任人-保密', closeDate: '2026-12-01', closeConclusion: '内部关闭结论-保密',
    customFields: [{ name: '内部字段名-保密', value: '内部字段内容-保密' }],
  };

  it('只有编号、不良区分、发生日期、产线、供应商、问题描述和照片', () => {
    const snap = buildSupplierSnapshot(record({ ...secret, photos: ['data:image/jpeg;base64,AAAA'] }));
    expect(Object.keys(snap).sort()).toEqual(['defect', 'description', 'line', 'no', 'occurredOn', 'photos', 'photosOmitted', 'supplier', 'v']);
    expect(snap).toMatchObject({ v: 1, no: 'Q-26-001', defect: '外观划伤', occurredOn: '2026-11-02', line: '总装线', supplier: '华信精密', description: '壳体出现划痕', photosOmitted: false });
    expect(snap.photos).toEqual(['data:image/jpeg;base64,AAAA']);
  });

  it('不包含原因分析、原因说明、关闭结论、自定义字段等内部信息', () => {
    const snap = buildSupplierSnapshot(record(secret));
    const json = JSON.stringify(snap);
    for (const value of ['内部日期-保密', '内部原因人-保密', '内部原因机-保密', '内部原因说明-保密', '内部责任人-保密', '内部关闭结论-保密', '内部字段名-保密', '内部字段内容-保密']) {
      expect(json).not.toContain(value);
    }
    for (const key of ['causes', 'causeNote', 'closeConclusion', 'closeDate', 'customFields', 'actionOwner', 'interimDate', 'interimAction', 'permanentAction', 'trackPoints', 'horizontalSpread']) {
      expect(json).not.toContain(`"${key}"`);
    }
  });

  it('照片不是图片的数据不放进来，最多 4 张', () => {
    const snap = buildSupplierSnapshot(record({ photos: ['不是图片', 'data:image/png;base64,AAAA', 'data:image/png;base64,BBBB', 'data:image/png;base64,CCCC', 'data:image/png;base64,DDDD', 'data:image/png;base64,EEEE'] }));
    expect(snap.photos).toHaveLength(4);
    expect(snap.photos.every(p => p.startsWith('data:image/'))).toBe(true);
  });

  it('照片加入后整体超过约 200KB 时不放入照片，并标记照片未包含', () => {
    const snap = buildSupplierSnapshot(record({ photos: [fakePhoto(210 * 1024)] }));
    expect(snap.photos).toEqual([]);
    expect(snap.photosOmitted).toBe(true);
    // 两张合起来超过上限时，只放得下第一张
    const two = buildSupplierSnapshot(record({ photos: [fakePhoto(120 * 1024), fakePhoto(120 * 1024)] }));
    expect(two.photos).toHaveLength(1);
    expect(two.photosOmitted).toBe(true);
    // 放入照片时，整体不超过上限
    const small = buildSupplierSnapshot(record({ photos: [fakePhoto(100 * 1024)] }));
    expect(small.photos).toHaveLength(1);
    expect(snap.description).toBe('壳体出现划痕'); // 文字内容照常保留
    expect(new TextEncoder().encode(JSON.stringify(small)).length).toBeLessThanOrEqual(SUPPLIER_SNAPSHOT_LIMIT_BYTES);
  });

  it('没有照片时不会标记照片未包含', () => {
    expect(buildSupplierSnapshot(record()).photosOmitted).toBe(false);
  });

  it('读出云端返回的问题信息：只保留清单里的字段，清单之外的内容丢弃', () => {
    const snap = readSupplierSnapshot({ no: 'Q-1', defect: '划伤', causes: { man: '不应该出现' }, causeNote: '不应该出现', photos: ['data:image/png;base64,AAAA', 5, '不是图片'], photosOmitted: true, extra: 1 });
    expect(snap).toEqual({ v: 1, no: 'Q-1', defect: '划伤', occurredOn: '', line: '', supplier: '', description: '', photos: ['data:image/png;base64,AAAA'], photosOmitted: true });
    expect(readSupplierSnapshot(null)).toBeNull();
    expect(readSupplierSnapshot('文字')).toBeNull();
    expect(readSupplierSnapshot([1])).toBeNull();
  });
});

describe('供应商链接：供应商提交的内容', () => {
  it('只保留五个字段，不是文字的按空值处理', () => {
    expect(readSupplierData({ interim: '临时措施', action: 7, hoshin: null, other: '不要', track: '跟踪' })).toEqual({ interim: '临时措施', action: '', actionDate: '', hoshin: '', track: '跟踪' });
    expect(readSupplierData(null)).toEqual(emptySupplierData());
    expect(readSupplierData('文字')).toEqual(emptySupplierData());
  });

  it('是否填写过内容', () => {
    expect(hasSupplierContent(emptySupplierData())).toBe(false);
    expect(hasSupplierContent({ ...emptySupplierData(), track: '  ' })).toBe(false);
    expect(hasSupplierContent({ ...emptySupplierData(), track: '首批合格' })).toBe(true);
  });

  it('保存前检查完成日期', () => {
    expect(checkSupplierData({ ...emptySupplierData(), actionDate: '2026-12-31' })).toBeNull();
    expect(checkSupplierData({ ...emptySupplierData(), actionDate: '' })).toBeNull();
    expect(checkSupplierData({ ...emptySupplierData(), actionDate: '2026-02-30' })).toContain('完成日期');
  });

  it('提交给云端的内容只有五个字段，去掉首尾空格，每项最多 2000 字', () => {
    const payload = toSupplierPayload({ ...emptySupplierData(), interim: '  临时措施  ', track: '长'.repeat(2500) });
    expect(Object.keys(payload).sort()).toEqual(['action', 'actionDate', 'hoshin', 'interim', 'track']);
    expect(payload.interim).toBe('临时措施');
    expect(payload.track).toHaveLength(2000);
  });
});

describe('供应商链接：时间', () => {
  it('云端返回的时间都能读出来，包括带 6 位小数和带时区的写法', () => {
    expect(toTimeMs('2026-12-10T02:00:00Z')).toBe(Date.UTC(2026, 11, 10, 2));
    expect(toTimeMs('2026-12-10T02:00:00.123456+00:00')).toBe(Date.UTC(2026, 11, 10, 2, 0, 0, 123));
    expect(toTimeMs('2026-12-10T10:00:00+08:00')).toBe(Date.UTC(2026, 11, 10, 2));
    expect(toTimeMs('2026-12-10T02:00:00.000Z')).toBe(Date.UTC(2026, 11, 10, 2));
    expect(toTimeMs('')).toBeNull();
    expect(toTimeMs('不是时间')).toBeNull();
  });

  it('把时间写成「2026-12-18 14:30」（按本机时区）', () => {
    const d = new Date(Date.UTC(2026, 11, 18, 14, 30));
    const local = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
    expect(formatShareTime('2026-12-18T14:30:00Z')).toBe(local);
    expect(formatShareTime('')).toBe('—');
  });
});

describe('供应商链接：合并规则', () => {
  it('记录里还是空白的栏目，直接填入供应商提交的内容', () => {
    const data = record();
    const r = mergeSupplierSubmissions(data, '2026-12-01T00:00:00.000Z', [share({ supplierData: { ...emptySupplierData(), interim: '临时隔离库存', action: '增加出货检验', actionDate: '2027-01-15', hoshin: '同类产品一并排查', track: '首批 200 件合格' } })]);
    expect(r.data).toMatchObject({ interimAction: '临时隔离库存', permanentAction: '增加出货检验', actionDueDate: '2027-01-15', horizontalSpread: '同类产品一并排查', trackPoints: [{ date: '2026-12-10', result: '首批 200 件合格' }] });
    expect(r.applied).toEqual(['interim', 'action', 'actionDate', 'hoshin', 'track']);
    expect(r.kept).toEqual([]);
    // 传入的记录不会被改动
    expect(data.interimAction).toBe('');
    expect(data.trackPoints).toEqual([]);
  });

  it('供应商没有填写的项不处理；全都没有填写时记录保持原样', () => {
    const data = record({ interimAction: '本人的临时措施' });
    const r = mergeSupplierSubmissions(data, '2026-12-01T00:00:00.000Z', [share({ supplierData: { ...emptySupplierData(), interim: '   ', actionDate: '' } })]);
    expect(r.data).toBe(data);
    expect(r.applied).toEqual([]);
    expect(r.data.interimAction).toBe('本人的临时措施');
  });

  it('记录的这一栏已经有内容时不覆盖（即使记录的更新时间早于供应商提交），留给本人决定；本人选择采用后才写入', () => {
    const data = record({ permanentAction: '原来的长期措施' });
    const shares = [share({ supplierData: { ...emptySupplierData(), action: '供应商提交的长期措施' } })];
    const r = mergeSupplierSubmissions(data, '2026-12-09T00:00:00.000Z', shares);
    expect(r.data.permanentAction).toBe('原来的长期措施');
    expect(r.applied).toEqual([]);
    expect(r.kept.map(k => k.key + ':' + k.value)).toEqual(['action:供应商提交的长期措施']);
    const forced = mergeSupplierSubmissions(data, '2026-12-09T00:00:00.000Z', shares, { force: true });
    expect(forced.data.permanentAction).toBe('供应商提交的长期措施');
    expect(forced.applied).toEqual(['action']);
  });
  it('记录的这一栏有内容，并且记录在供应商提交之后更新过：不覆盖，留给本人决定', () => {
    const data = record({ permanentAction: '本人后来修改的长期措施' });
    const r = mergeSupplierSubmissions(data, '2026-12-11T00:00:00.000Z', [share({ supplierData: { ...emptySupplierData(), action: '供应商提交的长期措施' } })]);
    expect(r.data).toBe(data);
    expect(r.data.permanentAction).toBe('本人后来修改的长期措施');
    expect(r.applied).toEqual([]);
    expect(r.kept).toEqual([{ shareId: 's1', key: 'action', value: '供应商提交的长期措施', submittedAt: '2026-12-10T02:00:00.000Z' }]);
  });

  it('记录里已经是相同的内容时，既不重复填入，也不提示', () => {
    const r = mergeSupplierSubmissions(record({ permanentAction: '相同的长期措施' }), '2026-12-11T00:00:00.000Z', [share({ supplierData: { ...emptySupplierData(), action: ' 相同的长期措施 ' } })]);
    expect(r.applied).toEqual([]);
    expect(r.kept).toEqual([]);
  });

  it('记录的更新时间读不出来时，有内容的栏目不覆盖', () => {
    const r = mergeSupplierSubmissions(record({ permanentAction: '本人的内容' }), '', [share({ supplierData: { ...emptySupplierData(), action: '供应商的内容' } })]);
    expect(r.data.permanentAction).toBe('本人的内容');
    expect(r.kept.map(k => k.key)).toEqual(['action']);
  });

  it('本人决定采用时，直接用供应商的内容覆盖', () => {
    const r = mergeSupplierSubmissions(record({ permanentAction: '本人的内容' }), '2026-12-11T00:00:00.000Z', [share({ supplierData: { ...emptySupplierData(), action: '供应商的内容' } })], { force: true });
    expect(r.data.permanentAction).toBe('供应商的内容');
    expect(r.applied).toEqual(['action']);
    expect(r.kept).toEqual([]);
  });

  it('已作废的链接：只填入空白栏目，不覆盖已有内容，跟踪结果也不自动追加', () => {
    // 作废会刷新链接上的时间，无法判断供应商是在本人修改之前还是之后提交的
    const revoked = share({ state: 'revoked', updatedAt: '2026-12-12T00:00:00.000Z', supplierData: { ...emptySupplierData(), interim: '供应商的临时措施', action: '供应商的长期措施', track: '供应商的跟踪结果' } });
    const data = record({ permanentAction: '本人的长期措施' });
    const r = mergeSupplierSubmissions(data, '2026-12-01T00:00:00.000Z', [revoked]);
    expect(r.data.interimAction).toBe('供应商的临时措施'); // 空白栏目照常填入
    expect(r.data.permanentAction).toBe('本人的长期措施'); // 已有内容不覆盖，即使记录早于链接上的时间
    expect(r.data.trackPoints).toEqual([]);
    expect(r.applied).toEqual(['interim']);
    expect(r.kept.map(k => k.key)).toEqual(['action', 'track']);
    // 本人决定采用时照常写入
    const forced = mergeSupplierSubmissions(data, '2026-12-01T00:00:00.000Z', [revoked], { force: true });
    expect(forced.data.permanentAction).toBe('供应商的长期措施');
    expect(forced.data.trackPoints).toEqual([{ date: '2026-12-12', result: '供应商的跟踪结果' }]);
    expect(forced.kept).toEqual([]);
  });

  it('跟踪结果追加为一条跟踪记录，日期是供应商提交的日期；相同的记录不重复追加', () => {
    const s = share({ supplierData: { ...emptySupplierData(), track: '第二批抽检合格' } });
    const once = mergeSupplierSubmissions(record({ trackPoints: [{ date: '2026-12-01', result: '本人填写的跟踪结果' }] }), '2026-12-01T00:00:00.000Z', [s]);
    expect(once.data.trackPoints).toEqual([{ date: '2026-12-01', result: '本人填写的跟踪结果' }, { date: '2026-12-10', result: '第二批抽检合格' }]);
    expect(once.applied).toEqual(['track']);
    // 合并过一次之后再打开：内容相同的跟踪记录不再追加
    const again = mergeSupplierSubmissions(once.data, '2026-12-11T00:00:00.000Z', [s]);
    expect(again.data).toBe(once.data);
    expect(again.applied).toEqual([]);
  });

  it('跟踪记录的日期按提交时间换算；供应商修改跟踪结果后追加新的一条', () => {
    const first = share({ updatedAt: '2026-12-09T23:30:00.000Z', supplierData: { ...emptySupplierData(), track: '第一批合格' } });
    const r1 = mergeSupplierSubmissions(record(), '2026-12-01T00:00:00.000Z', [first]);
    const localDate = new Date(Date.UTC(2026, 11, 9, 23, 30));
    const expected = `${localDate.getFullYear()}-${String(localDate.getMonth() + 1).padStart(2, '0')}-${String(localDate.getDate()).padStart(2, '0')}`;
    expect(r1.data.trackPoints).toEqual([{ date: expected, result: '第一批合格' }]);
    const second = share({ updatedAt: '2026-12-12T01:00:00.000Z', supplierData: { ...emptySupplierData(), track: '第二批合格' } });
    const r2 = mergeSupplierSubmissions(r1.data, '2026-12-12T00:00:00.000Z', [first, second]);
    expect(r2.data.trackPoints.map(p => p.result)).toEqual(['第一批合格', '第二批合格']);
  });

  it('完成日期不是真实的日期时不写入', () => {
    const r = mergeSupplierSubmissions(record(), '2026-12-01T00:00:00.000Z', [share({ supplierData: { ...emptySupplierData(), actionDate: '2026-13-45' } })]);
    expect(r.data.actionDueDate).toBe('');
    expect(r.applied).toEqual([]);
    expect(r.kept).toEqual([]);
  });

  it('多条链接按提交时间从早到晚合并：空白栏目先到先得；后提交的不同内容不覆盖，留给本人决定', () => {
    const older = share({ id: 'old', updatedAt: '2026-12-08T00:00:00.000Z', supplierData: { ...emptySupplierData(), interim: '先提交的临时措施' } });
    const newer = share({ id: 'new', updatedAt: '2026-12-09T00:00:00.000Z', supplierData: { ...emptySupplierData(), interim: '后提交的临时措施', hoshin: '水平展开' } });
    const r = mergeSupplierSubmissions(record(), '2026-12-01T00:00:00.000Z', [newer, older]);
    expect(r.data.interimAction).toBe('先提交的临时措施');
    expect(r.data.horizontalSpread).toBe('水平展开');
    expect(r.applied).toEqual(['interim', 'hoshin']);
    expect(r.kept.map(k => k.shareId + ':' + k.key)).toEqual(['new:interim']);
  });

  it('合并只改动供应商填写的栏目：原因、自定义字段、关闭结论保持原样', () => {
    const data = record({ causeNote: '原因说明', customFields: [{ name: '客户', value: '客户甲' }], closeConclusion: '关闭结论' });
    const r = mergeSupplierSubmissions(data, '2026-12-01T00:00:00.000Z', [share({ supplierData: { ...emptySupplierData(), interim: '临时措施' } })]);
    expect(r.data.causeNote).toBe('原因说明');
    expect(r.data.customFields).toEqual([{ name: '客户', value: '客户甲' }]);
    expect(r.data.closeConclusion).toBe('关闭结论');
  });
});

describe('供应商链接：已经看过的供应商提交', () => {
  it('记下和读出某条链接上已经看过的提交', () => {
    expect(loadSeenShares()).toEqual({});
    markShareSeen('s1', '2026-12-10T02:00:00.000Z');
    markShareSeen('s2', '2026-12-11T02:00:00.000Z');
    expect(loadSeenShares()).toEqual({ s1: '2026-12-10T02:00:00.000Z', s2: '2026-12-11T02:00:00.000Z' });
    markShareSeen('s1', '2026-12-12T02:00:00.000Z');
    expect(loadSeenShares().s1).toBe('2026-12-12T02:00:00.000Z');
  });

  it('本机保存的内容损坏时按没有看过处理', () => {
    localStorage.setItem('tbh-qshare-seen', '不是数据');
    expect(loadSeenShares()).toEqual({});
    localStorage.setItem('tbh-qshare-seen', JSON.stringify({ s1: 7 }));
    expect(loadSeenShares()).toEqual({});
  });
});

describe('供应商链接：云端调用', () => {
  const snapshot = buildSupplierSnapshot(record());

  describe('生成链接', () => {
    const input = { token: 'a'.repeat(32), accessCode: 'AB2345', ownerId: 'u1', teamId: 't1', noteId: 'n1', caseNo: 'Q-26-001', supplierName: '华信精密', snapshot, expiresAt: '2027-01-10T08:00:00.000Z' };

    it('成功：参数名与云端一致，问题信息整项传入', async () => {
      answered({ ok: true });
      const r = await createQualityShare(input);
      expect(r).toEqual({ ok: true });
      expect(mocks.rpc.mock.calls[0]).toEqual(['qcs_create', {
        p_token: 'a'.repeat(32), p_access_code: 'AB2345', p_owner_id: 'u1', p_team_id: 't1', p_note_id: 'n1',
        p_case_no: 'Q-26-001', p_supplier_name: '华信精密', p_snapshot: snapshot, p_expires_at: '2027-01-10T08:00:00.000Z',
      }]);
    });

    it.each(['bad_token', 'bad_code', 'no_owner', 'no_note', 'bad_expiry', 'duplicate'] as const)('云端返回 %s 时原样带回，并有对应的说明', async (error) => {
      answered({ ok: false, error });
      const r = await createQualityShare(input);
      expect(r).toEqual({ ok: false, error });
      expect(describeCreateError(error).length).toBeGreaterThan(0);
    });

    it('云端返回不认识的结果时按未知错误处理', async () => {
      answered({ ok: false, error: '不认识' });
      expect(await createQualityShare(input)).toEqual({ ok: false, error: 'unknown' });
      answered(null);
      expect(await createQualityShare(input)).toEqual({ ok: false, error: 'unknown' });
      expect(describeCreateError('unknown')).toContain('没有成功');
    });
  });

  describe('查看自己的链接', () => {
    const row = (over: Record<string, unknown> = {}) => ({
      id: 's1', token: 'b'.repeat(32), noteId: 'n1', caseNo: 'Q-26-001', supplierName: '华信精密', defect: '外观划伤',
      expiresAt: '2027-01-10T08:00:00Z', state: 'active', supplierData: { interim: '临时措施', track: '合格' },
      createdAt: '2026-12-11T02:00:00Z', updatedAt: '2026-12-11T03:00:00Z', ...over,
    });

    it('成功：逐项读出每条链接', async () => {
      answered([row(), row({ id: 's2', state: 'revoked', supplierData: {} })]);
      const r = await listMyQualityShares('u1');
      expect(mocks.rpc.mock.calls[0]).toEqual(['qcs_list_mine', { p_owner_id: 'u1' }]);
      expect(r.ok).toBe(true);
      if (!r.ok) return;
      expect(r.shares).toEqual([
        { id: 's1', token: 'b'.repeat(32), noteId: 'n1', caseNo: 'Q-26-001', supplierName: '华信精密', defect: '外观划伤', expiresAt: '2027-01-10T08:00:00Z', state: 'active', supplierData: { interim: '临时措施', action: '', actionDate: '', hoshin: '', track: '合格' }, createdAt: '2026-12-11T02:00:00Z', updatedAt: '2026-12-11T03:00:00Z' },
        expect.objectContaining({ id: 's2', state: 'revoked', supplierData: emptySupplierData() }),
      ]);
    });

    it('内容不完整的链接（缺少编号、状态不认识、时间读不出来）不返回；没有链接时返回空列表', async () => {
      answered([row(), row({ id: '' }), row({ state: 'other' }), row({ updatedAt: '' }), null, '文字']);
      const r = await listMyQualityShares('u1');
      expect(r.ok).toBe(true);
      if (!r.ok) return;
      expect(r.shares.map(s => s.id)).toEqual(['s1']);
      answered([]);
      expect(await listMyQualityShares('u1')).toEqual({ ok: true, shares: [] });
      answered('不是列表');
      expect(await listMyQualityShares('u1')).toEqual({ ok: true, shares: [] });
    });
  });

  describe('作废链接', () => {
    it('成功、已经作废或不存在，分别返回', async () => {
      answered({ ok: true });
      expect(await revokeQualityShare('s1', 'u1')).toEqual({ ok: true });
      expect(mocks.rpc.mock.calls[0]).toEqual(['qcs_revoke', { p_id: 's1', p_owner_id: 'u1' }]);
      answered({ ok: false });
      expect(await revokeQualityShare('s1', 'u1')).toEqual({ ok: false });
    });
  });

  describe('供应商打开链接', () => {
    it('成功：返回问题信息、上次提交的内容和有效期', async () => {
      answered({ ok: true, case: snapshot, data: { interim: '上次的临时措施', other: '不要' }, supplierName: '华信精密', expiresAt: '2027-01-10T08:00:00Z' });
      const r = await openQualityShare('tok', 'AB2345');
      expect(mocks.rpc.mock.calls[0]).toEqual(['qcs_open', { p_token: 'tok', p_access_code: 'AB2345' }]);
      expect(r).toEqual({ ok: true, share: { snapshot, data: { ...emptySupplierData(), interim: '上次的临时措施' }, supplierName: '华信精密', expiresAt: '2027-01-10T08:00:00Z' } });
    });

    it.each([
      [{ error: 'not_found' }, { code: 'not_found' }, '链接不存在'],
      [{ error: 'revoked' }, { code: 'revoked' }, '已经作废'],
      [{ error: 'expired' }, { code: 'expired' }, '超过有效期'],
      [{ error: 'locked', waitSeconds: 120 }, { code: 'locked', waitSeconds: 120 }, '请 120 秒后再试'],
      [{ error: 'locked' }, { code: 'locked', waitSeconds: null }, '稍后再试'],
      [{ error: 'wrong_code', remaining: 3 }, { code: 'wrong_code', remaining: 3 }, '还可以尝试 3 次'],
      [{ error: 'wrong_code', remaining: 0 }, { code: 'wrong_code', remaining: 0 }, '再输错一次'],
      [{ error: 'wrong_code' }, { code: 'wrong_code', remaining: null }, '访问码不正确'],
      [{ error: '不认识' }, { code: 'unknown', error: '不认识' }, '出了一个问题'],
      [null, { code: 'unknown', error: '' }, '出了一个问题'],
    ] as const)('失败时说明原因：%j', async (data, error, message) => {
      answered(data);
      const r = await openQualityShare('tok', 'AB2345');
      expect(r).toEqual({ ok: false, error });
      expect(describeAccessError(error)).toContain(message);
    });

    it('成功但问题信息读不出来时按失败处理', async () => {
      answered({ ok: true, case: '不是对象' });
      const r = await openQualityShare('tok', 'AB2345');
      expect(r.ok).toBe(false);
    });
  });

  describe('供应商提交内容', () => {
    it('成功：只提交五个字段', async () => {
      answered({ ok: true, submittedAt: '2026-12-11T03:00:00Z' });
      const r = await submitQualityShare('tok', 'AB2345', { ...emptySupplierData(), interim: ' 临时措施 ' });
      expect(r).toEqual({ ok: true });
      expect(mocks.rpc.mock.calls[0]).toEqual(['qcs_submit', { p_token: 'tok', p_access_code: 'AB2345', p_data: { interim: '临时措施', action: '', actionDate: '', hoshin: '', track: '' } }]);
    });

    it.each([
      [{ error: 'wrong_code', remaining: 2 }, { code: 'wrong_code', remaining: 2 }],
      [{ error: 'locked', waitSeconds: 60 }, { code: 'locked', waitSeconds: 60 }],
      [{ error: 'expired' }, { code: 'expired' }],
      [{ error: 'revoked' }, { code: 'revoked' }],
      [{ error: 'bad_data' }, { code: 'bad_data' }],
      [{ error: 'bad_date' }, { code: 'bad_date' }],
      [{ error: '别的' }, { code: 'unknown', error: '别的' }],
    ] as const)('失败时带回原因：%j', async (data, error) => {
      answered(data);
      expect(await submitQualityShare('tok', 'AB2345', emptySupplierData())).toEqual({ ok: false, error });
      expect(describeAccessError(error).length).toBeGreaterThan(0);
    });
  });

  describe('调用不可用', () => {
    const calls = [
      ['生成链接', () => createQualityShare({ token: 'a'.repeat(32), accessCode: 'AB2345', ownerId: 'u1', teamId: 't1', noteId: 'n1', caseNo: '', supplierName: '', snapshot, expiresAt: '2027-01-10T08:00:00.000Z' })],
      ['查看链接', () => listMyQualityShares('u1')],
      ['作废链接', () => revokeQualityShare('s1', 'u1')],
      ['打开链接', () => openQualityShare('tok', 'AB2345')],
      ['提交内容', () => submitQualityShare('tok', 'AB2345', emptySupplierData())],
    ] as const;

    it.each(calls)('%s：浏览器里没有云端客户端时返回不可用，不抛出异常', async (_name, call) => {
      mocks.client = null;
      const r = await call();
      expect(r).toMatchObject({ ok: false, unavailable: true, reason: 'no_client' });
      expect(mocks.rpc).not.toHaveBeenCalled();
    });

    it.each(calls)('%s：网络出错时返回不可用，不抛出异常', async (_name, call) => {
      answered(null, { message: 'TypeError: Failed to fetch' });
      const r = await call();
      expect(r).toMatchObject({ ok: false, unavailable: true, reason: 'network', detail: 'TypeError: Failed to fetch' });
    });

    it.each(calls)('%s：云端还没有这个函数时返回不可用，并说明原因', async (_name, call) => {
      answered(null, { message: 'Could not find the function public.qcs_open(p_token, p_access_code) in the schema cache' });
      const r = await call();
      expect(r).toMatchObject({ ok: false, unavailable: true, reason: 'not_deployed' });
      if (!r.ok && 'unavailable' in r) expect(r.message).toContain('还没有在云端准备好');
    });

    it.each(calls)('%s：调用过程抛出异常时返回不可用，不抛出异常', async (_name, call) => {
      mocks.rpc.mockRejectedValue(new Error('boom'));
      const r = await call();
      expect(r).toMatchObject({ ok: false, unavailable: true, reason: 'unknown', detail: 'boom' });
    });
  });
});

describe('供应商页面在没有团队状态仓库时也能调用接口', () => {
  it('云端客户端还没有创建时，先创建客户端再调用接口', async () => {
    mocks.client = null; mocks.initClient = { rpc: mocks.rpc }; mocks.initArgs = [];
    mocks.rpc.mockResolvedValueOnce({ data: { ok: false, error: 'not_found' }, error: null });
    const r = await openQualityShare('a'.repeat(32), 'ABC123');
    expect(mocks.initArgs).toHaveLength(2);
    expect(String(mocks.initArgs[0]).startsWith('https://')).toBe(true);
    expect(String(mocks.initArgs[1]).length).toBeGreaterThan(10);
    expect(mocks.rpc).toHaveBeenCalledWith('qcs_open', expect.objectContaining({ p_token: 'a'.repeat(32), p_access_code: 'ABC123' }));
    expect(r).toMatchObject({ ok: false, error: { code: 'not_found' } });
    mocks.initClient = null;
  });
  it('无法创建客户端时返回不可用，不抛出异常', async () => {
    mocks.client = null; mocks.initClient = null;
    const r = await openQualityShare('a'.repeat(32), 'ABC123');
    expect(r).toMatchObject({ ok: false, unavailable: true, reason: 'no_client' });
  });
});

describe('照片能放几张放几张', () => {
  it('第一张放得下、第二张放不下时，只放入第一张并标记有照片未包含', () => {
    const small = fakePhoto(1000);
    const big = fakePhoto(SUPPLIER_SNAPSHOT_LIMIT_BYTES);
    const s = buildSupplierSnapshot(record({ photos: [small, big] }));
    expect(s.photos).toHaveLength(1);
    expect(s.photosOmitted).toBe(true);
  });
  it('两张都放得下时全部放入', () => {
    const s = buildSupplierSnapshot(record({ photos: [fakePhoto(1000), fakePhoto(2000)] }));
    expect(s.photos).toHaveLength(2);
    expect(s.photosOmitted).toBe(false);
  });
});
