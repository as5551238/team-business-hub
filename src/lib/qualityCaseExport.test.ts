import { describe, it, expect, vi, afterEach } from 'vitest';
import { buildQualityCaseCsv, csvCell, downloadQualityCaseCsv, QUALITY_CASE_CSV_HEADERS, qualityCaseCsvFilename, qualityCaseCsvRows } from './qualityCaseExport';
import { emptyQualityCase, type QualityCase, type QualityCaseData } from './qualityCase';

const T = '2026-12-09';

function base(over: Partial<QualityCaseData> = {}): QualityCaseData {
  return { ...emptyQualityCase(T), no: 'Q-26-001', defect: '外观划伤', occurredOn: '2026-11-02', description: '壳体出现划痕', ...over };
}
const asCase = (id: string, ownerId: string, data: QualityCaseData): QualityCase => ({ id, ownerId, data, createdAt: '2026-11-02T08:05:00.000Z', updatedAt: '2026-11-03T09:06:00.000Z' });

/** 测试用的简单 CSV 解析（处理引号、转义和单元格内换行） */function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ',') { row.push(cell); cell = ''; }
    else if (ch === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; }
    else if (ch !== '\r') cell += ch;
  }
  if (cell.length > 0 || row.length > 0) { row.push(cell); rows.push(row); }
  return rows;
}

/** 读出 Blob 的字节（测试环境的 Blob 没有 text 方法） */
function readBlobBytes(blob: Blob): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(new Uint8Array(r.result as ArrayBuffer));
    r.onerror = () => reject(r.error);
    r.readAsArrayBuffer(blob);
  });
}

describe('质量问题库：汇总表导出', () => {
  const cases = [
    asCase('a', 'u1', base({ line: '总装线', causes: { man: '', machine: '传感器漂移', material: '', method: '', env: '' } })),
    asCase('b', 'u2', base({ no: 'Q-26-002', defect: '标识错误', closeDate: '2026-12-08' })),
  ];
  const members = [{ id: 'u1', name: '张三' }, { id: 'u2', name: '李四' }];

  it('第一行是中文表头，文件开头带 BOM（Excel 打开中文不乱码）', () => {
    const text = buildQualityCaseCsv(cases, { members, today: T });
    expect(text.charCodeAt(0)).toBe(0xfeff);
    const rows = parseCsv(text.slice(1));
    expect(rows[0]).toEqual([...QUALITY_CASE_CSV_HEADERS]);
    expect(rows[0]).toContain('不良区分');
  });

  it('每条记录一行，每行的列数与表头一致', () => {
    const rows = parseCsv(buildQualityCaseCsv(cases, { members, today: T }));
    expect(rows).toHaveLength(3);
    for (const r of rows) expect(r).toHaveLength(QUALITY_CASE_CSV_HEADERS.length);
    expect(qualityCaseCsvRows(cases, { members, today: T }).map(r => r[0])).toEqual(['Q-26-001', 'Q-26-002']);
  });

  it('各列的内容与记录对应，状态按规则计算', () => {
    const row = parseCsv(buildQualityCaseCsv(cases, { members, today: T }))[1];
    const col = (name: string) => row[QUALITY_CASE_CSV_HEADERS.indexOf(name)];
    expect(col('负责人')).toBe('张三');
    expect(col('产线')).toBe('总装线');
    expect(col('原因分析（机）')).toBe('传感器漂移');
    expect(col('原因分析（人）')).toBe('');
    expect(col('状态')).toBe('处理中');
    expect(col('照片数')).toBe('0');
    const closed = parseCsv(buildQualityCaseCsv(cases, { members, today: T }))[2];
    expect(closed[QUALITY_CASE_CSV_HEADERS.indexOf('状态')]).toBe('已关闭');
    expect(closed[QUALITY_CASE_CSV_HEADERS.indexOf('负责人')]).toBe('李四');
  });

  it('内容里的逗号、引号、换行不会把表格弄乱', () => {
    const tricky = '装配后,壳体"表面"约 5 毫米\n第二行说明';
    const rows = parseCsv(buildQualityCaseCsv([asCase('a', 'u1', base({ description: tricky }))], { today: T }));
    expect(rows).toHaveLength(2);
    expect(rows[1][QUALITY_CASE_CSV_HEADERS.indexOf('问题描述')]).toBe(tricky);
  });

  it('以等号、加号、@ 开头的内容不会被 Excel 当成公式', () => {
    expect(csvCell('=SUM(A1)')).toBe('"\'=SUM(A1)"');
    expect(csvCell('+1')).toBe('"\'+1"');
    expect(csvCell('@cmd')).toBe('"\'@cmd"');
    expect(csvCell('  =1+1')).toBe('"\'  =1+1"');
    expect(csvCell('-2+3')).toBe('"\'-2+3"');
    // 负数和普通的减号开头文字不受影响
    expect(csvCell('-0.08')).toBe('"-0.08"');
    expect(csvCell('-12')).toBe('"-12"');
    expect(csvCell('外观划伤')).toBe('"外观划伤"');
    expect(csvCell('含"引号"')).toBe('"含""引号"""');
    expect(csvCell('a\r\nb')).toBe('"a\nb"');
    expect(csvCell('')).toBe('""');
    expect(csvCell(3)).toBe('"3"');
  });

  it('导出的文本里已经处理好公式开头的内容', () => {
    const rows = parseCsv(buildQualityCaseCsv([asCase('a', 'u1', base({ description: '=HYPERLINK("http://x")' }))], { today: T }));
    expect(rows[1][QUALITY_CASE_CSV_HEADERS.indexOf('问题描述')]).toBe('\'=HYPERLINK("http://x")');
  });

  it('成员已不在团队里时负责人一栏留空', () => {
    const row = qualityCaseCsvRows([asCase('a', 'u9', base())], { members: [], today: T })[0];
    expect(row[QUALITY_CASE_CSV_HEADERS.indexOf('负责人')]).toBe('');
  });

  it('文件名：一条记录用编号，多条用日期', () => {
    expect(qualityCaseCsvFilename(cases.slice(0, 1), T)).toBe('质量问题记录_Q-26-001.csv');
    expect(qualityCaseCsvFilename(cases, T)).toBe(`质量问题汇总_${T}.csv`);
    expect(qualityCaseCsvFilename([], T)).toBe(`质量问题汇总_${T}.csv`);
  });
});

describe('质量问题库：下载', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    Object.defineProperty(URL, 'createObjectURL', { value: undefined, configurable: true, writable: true });
    Object.defineProperty(URL, 'revokeObjectURL', { value: undefined, configurable: true, writable: true });
  });

  it('环境不支持下载时返回 false', () => {
    Object.defineProperty(URL, 'createObjectURL', { value: undefined, configurable: true, writable: true });
    expect(downloadQualityCaseCsv([], { today: T })).toBe(false);
  });

  it('下载的内容就是带 BOM 的汇总表', async () => {    const create = vi.fn<(blob: Blob) => string>(() => 'blob:mock');
    Object.defineProperty(URL, 'createObjectURL', { value: create, configurable: true, writable: true });
    Object.defineProperty(URL, 'revokeObjectURL', { value: vi.fn(), configurable: true, writable: true });
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    const cases = [asCase('a', 'u1', base())];

    expect(downloadQualityCaseCsv(cases, { today: T })).toBe(true);
    expect(click).toHaveBeenCalledTimes(1);
    const blob = create.mock.calls[0][0] as Blob;
    const bytes = await readBlobBytes(blob);
    // 开头三个字节是 UTF-8 BOM；去掉 BOM 后与汇总表文本一致
    expect(Array.from(bytes.slice(0, 3))).toEqual([0xef, 0xbb, 0xbf]);
    expect(new TextDecoder().decode(bytes)).toBe(buildQualityCaseCsv(cases, { today: T }).slice(1));
  });
});
