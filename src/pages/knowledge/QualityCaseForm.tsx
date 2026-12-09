/**
 * 质量问题库 · 新建 / 编辑记录
 * 按 8D 的顺序分组：基本情况、临时措施、原因分析、长期措施、水平展开、有效性跟踪、关闭，最后是自定义字段。
 */
import { useId, useState, type ChangeEvent, type ReactNode } from 'react';
import { Trash2, Upload, X } from 'lucide-react';
import {
  QCASE_MAX_PHOTOS, QUALITY_CASE_CAUSES, type QualityCaseCauseKey, type QualityCaseCustomField, type QualityCaseData, type QualityCaseTrackPoint,
  normalizeQualityCase, validateQualityCase,
} from '@/lib/qualityCase';
import { QCASE_PHOTO_MAX_EDGE, compressQualityPhoto, dataUrlSize, photoBudgetError } from '@/lib/qualityCasePhoto';
import { cn } from '@/lib/utils';
import { QualityField, QualitySection, QualityViewHeader } from './QualityCaseUi';
import { QC_BUTTON_PRIMARY, QC_BUTTON_SECONDARY, QC_ICON_BUTTON, QC_INPUT, QC_NOTE_WARN, QC_TEXTAREA } from './qualityCaseStyles';

const UPLOAD_TILE = 'w-24 h-20 rounded-lg border border-dashed border-border px-2 py-2 cursor-pointer flex flex-col items-center justify-center gap-0.5 text-xs text-muted-foreground hover:bg-muted';

type TextField = { [K in keyof QualityCaseData]: QualityCaseData[K] extends string ? K : never }[keyof QualityCaseData];

interface Props {
  initial: QualityCaseData;
  /** 编辑时显示的编号；新建时为空，编号在保存时自动生成 */
  editingNumber: string | null;
  /** 输入时的联想：用过的产线、供应商、自定义字段名 */
  suggestions: { lines: string[]; suppliers: string[]; customFieldNames: string[] };
  onSave: (data: QualityCaseData) => void;
  onCancel: () => void;
}

export default function QualityCaseForm({ initial, editingNumber, suggestions, onSave, onCancel }: Props) {
  const [data, setData] = useState<QualityCaseData>(() => normalizeQualityCase(initial));
  const [photos, setPhotos] = useState<string[]>(() => initial.photos.slice(0, QCASE_MAX_PHOTOS));
  const [missing, setMissing] = useState<string[]>([]);
  const [photoError, setPhotoError] = useState<string | null>(null);
  const [photoBusy, setPhotoBusy] = useState(false);
  const listId = useId();

  const set = (key: TextField, value: string) => { setData(d => ({ ...d, [key]: value })); setMissing([]); };
  const setCause = (key: QualityCaseCauseKey, value: string) => { setData(d => ({ ...d, causes: { ...d.causes, [key]: value } })); setMissing([]); };

  function handleSubmit() {
    const absent = validateQualityCase(data);
    if (absent.length > 0) { setMissing(absent); return; }
    onSave(normalizeQualityCase({ ...data, photos }));
  }

  async function addPhotos(e: ChangeEvent<HTMLInputElement>) {
    const files = Array.from(e.target.files || []);
    e.target.value = ''; // 选同一张照片时也能再次触发
    if (files.length === 0 || photoBusy) return;
    setPhotoBusy(true);
    setPhotoError(null);
    const next = [...photos];
    let error: string | null = null;
    try {
      for (const file of files) {
        if (next.length >= QCASE_MAX_PHOTOS) { error = `每条记录最多 ${QCASE_MAX_PHOTOS} 张照片，多出的没有添加`; break; }
        const compressed = await compressQualityPhoto(file);
        if (!compressed.ok) { error = compressed.error; continue; }
        const budget = photoBudgetError(next, dataUrlSize(compressed.dataUrl));
        if (budget) { error = budget; continue; }
        next.push(compressed.dataUrl);
      }
    } finally {
      setPhotoBusy(false);
    }
    if (next.length !== photos.length) setPhotos(next);
    if (error) setPhotoError(error);
  }

  const textInput = (key: TextField, props: { placeholder?: string; maxLength?: number; list?: 'lines' | 'suppliers' }) => (id: string) => (
    <input
      id={id}
      className={QC_INPUT}
      value={data[key]}
      placeholder={props.placeholder}
      maxLength={props.maxLength}
      list={props.list ? `${listId}-${props.list}` : undefined}
      onChange={e => set(key, e.target.value)}
    />
  );
  const dateInput = (key: TextField) => (id: string) => (
    <input id={id} type="date" className={QC_INPUT} value={data[key]} onChange={e => set(key, e.target.value)} />
  );
  const textArea = (key: TextField, placeholder?: string) => (id: string) => (
    <textarea id={id} className={QC_TEXTAREA} value={data[key]} placeholder={placeholder} maxLength={5000} onChange={e => set(key, e.target.value)} />
  );

  function renderTrackPoints() {
    const update = (index: number, patch: Partial<QualityCaseTrackPoint>) => {
      setData(d => ({ ...d, trackPoints: d.trackPoints.map((p, i) => (i === index ? { ...p, ...patch } : p)) }));
    };
    return (
      <div className="space-y-2">
        {data.trackPoints.map((p, i) => (
          <div key={i} className="flex flex-col sm:flex-row gap-2">
            <input type="date" aria-label={`第 ${i + 1} 个跟踪点的日期`} className={`${QC_INPUT} sm:w-44`} value={p.date} onChange={e => update(i, { date: e.target.value })} />
            <input aria-label={`第 ${i + 1} 个跟踪点的结果`} className={`${QC_INPUT} flex-1`} placeholder="跟踪结果（可以先留空，到期后再填）" value={p.result} maxLength={500} onChange={e => update(i, { result: e.target.value })} />
            <button type="button" aria-label={`删除第 ${i + 1} 个跟踪点`} className={`${QC_ICON_BUTTON} self-end sm:self-center`} onClick={() => setData(d => ({ ...d, trackPoints: d.trackPoints.filter((_, j) => j !== i) }))}><Trash2 size={16} /></button>
          </div>
        ))}
        <button type="button" className={QC_BUTTON_SECONDARY} onClick={() => setData(d => ({ ...d, trackPoints: [...d.trackPoints, { date: '', result: '' }] }))}>添加跟踪点</button>
      </div>
    );
  }

  function renderCustomFields() {
    const update = (index: number, patch: Partial<QualityCaseCustomField>) => {
      setData(d => ({ ...d, customFields: d.customFields.map((f, i) => (i === index ? { ...f, ...patch } : f)) }));
    };
    const unusedNames = suggestions.customFieldNames.filter(n => !data.customFields.some(f => f.name === n));
    return (
      <div className="space-y-2">
        {data.customFields.map((f, i) => (
          <div key={i} className="flex flex-col sm:flex-row gap-2">
            <input aria-label={`第 ${i + 1} 个自定义字段的字段名`} className={`${QC_INPUT} sm:w-44`} placeholder="字段名" maxLength={30} value={f.name} list={`${listId}-custom`} onChange={e => update(i, { name: e.target.value })} />
            <input aria-label={`第 ${i + 1} 个自定义字段的内容`} className={`${QC_INPUT} flex-1`} placeholder="内容" maxLength={500} value={f.value} onChange={e => update(i, { value: e.target.value })} />
            <button type="button" aria-label={`删除第 ${i + 1} 个自定义字段`} className={`${QC_ICON_BUTTON} self-end sm:self-center`} onClick={() => setData(d => ({ ...d, customFields: d.customFields.filter((_, j) => j !== i) }))}><Trash2 size={16} /></button>
          </div>
        ))}
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" className={QC_BUTTON_SECONDARY} onClick={() => setData(d => ({ ...d, customFields: [...d.customFields, { name: '', value: '' }] }))}>添加自定义字段</button>
          {unusedNames.map(name => (
            <button key={name} type="button" className="px-2 py-1 rounded-full border border-border text-xs text-muted-foreground hover:bg-muted" onClick={() => setData(d => ({ ...d, customFields: [...d.customFields, { name, value: '' }] }))}>＋{name}</button>
          ))}
        </div>
      </div>
    );
  }

  const group = (title: string, body: ReactNode) => (
    <section className="space-y-3">
      <QualitySection>{title}</QualitySection>
      {body}
    </section>
  );

  return (
    <div className="flex flex-1 flex-col min-h-0 min-w-0">
      <QualityViewHeader
        title={editingNumber ? `编辑 ${editingNumber}` : '新建质量问题记录'}
        subtitle="按 8D 的顺序填写，带 ※ 的为必填"
        onBack={onCancel}
      />
      <div className="flex-1 min-h-0 overflow-y-auto p-3 sm:p-4 space-y-4">
        <datalist id={`${listId}-lines`}>{suggestions.lines.map(v => <option key={v} value={v} />)}</datalist>
        <datalist id={`${listId}-suppliers`}>{suggestions.suppliers.map(v => <option key={v} value={v} />)}</datalist>
        <datalist id={`${listId}-custom`}>{suggestions.customFieldNames.map(v => <option key={v} value={v} />)}</datalist>

        {group('基本情况', (
          <>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <QualityField label="不良区分" required>{textInput('defect', { placeholder: '如：外观划伤、尺寸超差', maxLength: 100 })}</QualityField>
              <QualityField label="发生日期" required>{dateInput('occurredOn')}</QualityField>
              <QualityField label="产线">{textInput('line', { placeholder: '如：总装线', maxLength: 50, list: 'lines' })}</QualityField>
              <QualityField label="供应商">{textInput('supplier', { placeholder: '如：华信精密，自产的可以填「自产」', maxLength: 100, list: 'suppliers' })}</QualityField>
            </div>
            <QualityField label="问题具体描述" required>{textArea('description', '发生了什么问题、数量多少、在哪里发现的')}</QualityField>
            <div className="min-w-0">
              <div className="mb-1 text-sm font-medium" id={`${listId}-photos`}>照片</div>
              <div className="flex flex-wrap gap-2">
                {photos.map((p, i) => (
                  <div key={`${i}-${p.length}`} className="relative w-20 h-20 rounded-lg border border-border overflow-hidden">
                    <img src={p} alt={`照片 ${i + 1}`} className="w-full h-20 object-cover" />
                    <button type="button" aria-label={`删除照片 ${i + 1}`} className="absolute top-0 right-0 w-9 h-9 flex items-start justify-end p-0.5 text-white" style={{ background: 'linear-gradient(225deg, rgba(0,0,0,0.65) 40%, transparent 60%)' }} onClick={() => setPhotos(prev => prev.filter((_, j) => j !== i))}>
                      <span className="flex items-center justify-center w-6 h-6 rounded-full bg-black/60"><X size={14} /></span>
                    </button>
                  </div>
                ))}
                {photos.length < QCASE_MAX_PHOTOS && (
                  <>
                    <label className={cn(UPLOAD_TILE, 'sm:hidden', photoBusy && 'opacity-60')}>
                      <Upload size={16} /><span>{photoBusy ? '处理中…' : '拍照'}</span>
                      <input type="file" accept="image/*" capture="environment" aria-labelledby={`${listId}-photos`} className="hidden" onChange={addPhotos} />
                    </label>
                    <label className={cn(UPLOAD_TILE, photoBusy && 'opacity-60')}>
                      <Upload size={16} /><span>{photoBusy ? '处理中…' : '添加照片'}</span>
                      <input type="file" accept="image/*" multiple aria-labelledby={`${listId}-photos`} className="hidden" onChange={addPhotos} />
                    </label>
                  </>
                )}
              </div>
              <div className="mt-1 text-xs text-muted-foreground">最多 {QCASE_MAX_PHOTOS} 张，单张会自动压缩到长边 {QCASE_PHOTO_MAX_EDGE} 像素以内。</div>
              {photoError && <div className="mt-2 text-xs text-red-600" role="alert">{photoError}</div>}
            </div>
          </>
        ))}

        {group('临时措施', (
          <>
            <QualityField label="临时措施">{textArea('interimAction', '先怎么控制住的：挑选、返工、隔离、加严检验等')}</QualityField>
            <QualityField label="实施日期" className="sm:max-w-[240px]">{dateInput('interimDate')}</QualityField>
          </>
        ))}

        {group('原因分析', (
          <>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {QUALITY_CASE_CAUSES.map(a => (
                <QualityField key={a.key} label={`原因分析（${a.label}）`} hint={a.hint}>
                  {id => <input id={id} className={QC_INPUT} value={data.causes[a.key]} maxLength={500} onChange={e => setCause(a.key, e.target.value)} />}
                </QualityField>
              ))}
            </div>
            <QualityField label="补充说明">{textArea('causeNote', '可以写根本原因的结论，或者不属于以上五方面的情况')}</QualityField>
          </>
        ))}

        {group('长期措施', (
          <>
            <QualityField label="长期措施">{textArea('permanentAction', '怎样从根本上解决，避免再次发生')}</QualityField>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <QualityField label="责任人">{textInput('actionOwner', { placeholder: '如：设备组、供应商 王工', maxLength: 100 })}</QualityField>
              <QualityField label="完成日期">{dateInput('actionDueDate')}</QualityField>
            </div>
          </>
        ))}

        {group('水平展开', (
          <QualityField label="水平展开结果">{textArea('horizontalSpread', '同样的做法有没有推广到其他产线、机型或物料')}</QualityField>
        ))}

        {group('有效性跟踪', renderTrackPoints())}

        {group('关闭', (
          <>
            <QualityField label="关闭日期" className="sm:max-w-[240px]">{dateInput('closeDate')}</QualityField>
            <QualityField label="关闭结论">{textArea('closeConclusion', '如：连续 5 批无异常，关闭')}</QualityField>
          </>
        ))}

        {group('自定义字段', renderCustomFields())}

        {missing.length > 0 && <div className={QC_NOTE_WARN} role="alert">还有必填项没有填写：{missing.join('、')}</div>}

        <div className="sticky bottom-0 -mx-3 sm:-mx-4 px-3 sm:px-4 py-3 border-t border-border bg-card flex flex-wrap items-center gap-2">
          <button type="button" className={QC_BUTTON_PRIMARY} onClick={handleSubmit}>保存</button>
          <button type="button" className={QC_BUTTON_SECONDARY} onClick={onCancel}>取消</button>
          <span className="text-xs text-muted-foreground">保存后只有本人和管理员可以查看。</span>
        </div>
      </div>
    </div>
  );
}
