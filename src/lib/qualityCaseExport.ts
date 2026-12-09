/**
 * 质量问题库 · 汇总导出（不依赖界面，可直接测试）
 *
 * 导出为带 BOM 的 CSV 文本：电脑和手机都可以下载，用 Excel 打开时中文不会乱码。
 */
import type { Member } from '@/types';
import {
  QUALITY_CASE_STATUS_LABELS, qualityCaseCustomText, qualityCaseStatus, qualityCaseToday,
  qualityCaseTrackText, type QualityCase,
} from './qualityCase';

export const QUALITY_CASE_CSV_HEADERS: readonly string[] = [
  '编号', '负责人', '发生日期', '产线', '供应商', '不良区分', '问题描述',
  '临时措施', '实施日期',
  '原因分析（人）', '原因分析（机）', '原因分析（料）', '原因分析（法）', '原因分析（环）', '原因分析补充',
  '长期措施', '责任人', '完成日期', '水平展开结果', '有效性跟踪', '关闭日期', '关闭结论',
  '状态', '照片数', '自定义字段', '创建时间', '更新时间',
];

export interface QualityCaseExportOptions {
  /** 用来把归属人显示成姓名 */
  members?: ReadonlyArray<Pick<Member, 'id' | 'name'>>;
  today?: string;
}

function pad2(n: number): string { return String(n).padStart(2, '0'); }

/** ISO 时间 → 本地的「年-月-日 时:分」；无效时间返回空字符串 */
function formatTime(iso: string): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

/**
 * 单元格加引号并转义。
 * 以 = + @ 开头、或以「-」开头但后面不是数字的内容，前面加一个单引号，
 * 避免 Excel 把它当成公式执行。
 */
export function csvCell(value: string | number): string {
  const s = String(value ?? '');
  const risky = /^[=+@\t\r]/.test(s) || /^\s*[=+@]/.test(s) || (/^\s*-/.test(s) && !/^\s*-\d+(\.\d+)?$/.test(s));
  const safe = (s && risky ? `'${s}` : s).replace(/\r\n?/g, '\n');
  return `"${safe.replace(/"/g, '""')}"`;
}

export function qualityCaseCsvRows(cases: ReadonlyArray<QualityCase>, opts: QualityCaseExportOptions = {}): string[][] {
  const today = opts.today ?? qualityCaseToday();
  const nameOf = (id: string) => opts.members?.find(m => m.id === id)?.name || '';
  return cases.map(({ ownerId, data: c, createdAt, updatedAt }) => [
    c.no, nameOf(ownerId), c.occurredOn, c.line, c.supplier, c.defect, c.description,
    c.interimAction, c.interimDate,
    c.causes.man, c.causes.machine, c.causes.material, c.causes.method, c.causes.env, c.causeNote,
    c.permanentAction, c.actionOwner, c.actionDueDate, c.horizontalSpread, qualityCaseTrackText(c), c.closeDate, c.closeConclusion,
    QUALITY_CASE_STATUS_LABELS[qualityCaseStatus(c, today)], String(c.photos.length), qualityCaseCustomText(c),
    formatTime(createdAt), formatTime(updatedAt),
  ]);
}

/** 生成带 BOM 的 CSV 文本：第一行是表头，之后每条记录一行 */
export function buildQualityCaseCsv(cases: ReadonlyArray<QualityCase>, opts: QualityCaseExportOptions = {}): string {
  const lines = [QUALITY_CASE_CSV_HEADERS, ...qualityCaseCsvRows(cases, opts)].map(row => row.map(csvCell).join(','));
  return `\ufeff${lines.join('\r\n')}`;
}

/** 下载用的文件名 */
export function qualityCaseCsvFilename(cases: ReadonlyArray<QualityCase>, today: string = qualityCaseToday()): string {
  if (cases.length === 1 && cases[0].data.no) return `质量问题记录_${cases[0].data.no}.csv`;
  return `质量问题汇总_${today}.csv`;
}

/** 触发浏览器下载；在不支持下载的环境里返回 false，由界面提示用户 */
export function downloadQualityCaseCsv(cases: ReadonlyArray<QualityCase>, opts: QualityCaseExportOptions = {}): boolean {
  if (typeof document === 'undefined' || typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function') return false;
  try {
    const blob = new Blob([buildQualityCaseCsv(cases, opts)], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = qualityCaseCsvFilename(cases, opts.today);
    a.rel = 'noopener';
    a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    return true;
  } catch {
    return false;
  }
}
