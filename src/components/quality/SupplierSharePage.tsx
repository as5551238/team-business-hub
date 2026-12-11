/**
 * 质量问题记录 · 供应商打开的页面（地址形如 #/q/随机串）
 *
 * 供应商不用账号：第一步输入 6 位访问码，核对通过后可以查看问题信息，并填写四个方面的内容。
 * 这个页面不需要登录，也不进入团队的应用，只调用「打开链接」和「提交内容」两个接口；
 * 页面上只显示问题信息（编号、不良区分、发生日期、产线、供应商、问题描述、照片），
 * 不显示团队的其他任何信息。
 */
import { useEffect, useId, useState, type ReactNode } from 'react';
import { X } from 'lucide-react';
import {
  checkSupplierData, describeAccessError, emptySupplierData, openQualityShare, submitQualityShare,
  type OpenedShare, type ShareAccessError, type SupplierData, type SupplierDataKey, type SupplierSnapshot,
} from '@/lib/qualityShare';

const CARD = 'min-w-0 rounded-2xl border border-border bg-card p-4 sm:p-5 space-y-3';
const LABEL = 'block text-sm font-medium';
const INPUT = 'w-full min-w-0 rounded-xl border border-border bg-card px-3 py-2.5 text-base text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary disabled:opacity-60';
const TEXTAREA = `${INPUT} min-h-[96px] resize-y leading-relaxed`;
const BUTTON = 'inline-flex items-center justify-center min-h-11 px-6 rounded-xl text-base font-medium transition-colors disabled:opacity-50 disabled:cursor-not-allowed';
const BUTTON_PRIMARY = `${BUTTON} bg-primary text-primary-foreground hover:bg-primary/90`;

/** 填写项：标签和输入框关联在一起，手机上点标签也能聚焦 */
function Field({ label, hint, children }: { label: string; hint?: string; children: (id: string) => ReactNode }) {
  const id = useId();
  return (
    <div className="min-w-0">
      <label htmlFor={id} className={LABEL}>{label}</label>
      {children(id)}
      {hint && <div className="mt-1 text-xs text-muted-foreground">{hint}</div>}
    </div>
  );
}

function InfoRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex gap-3 text-sm">
      <dt className="w-[4.5rem] shrink-0 text-muted-foreground">{label}</dt>
      <dd className="min-w-0 flex-1 whitespace-pre-wrap break-words">{value.trim() || '—'}</dd>
    </div>
  );
}

/** 链接本身失效（不存在、已作废、已过期）：只显示说明，不再让供应商输入访问码 */
function isFatal(error: ShareAccessError): boolean {
  return error.code === 'not_found' || error.code === 'revoked' || error.code === 'expired';
}

interface Props {
  /** 地址里的随机串 */
  token: string;
}

export default function SupplierSharePage({ token }: Props) {
  const [accessCode, setAccessCode] = useState('');
  const [opened, setOpened] = useState<OpenedShare | null>(null);
  const [gateError, setGateError] = useState<string | null>(null);
  const [blocked, setBlocked] = useState(false);
  const [opening, setOpening] = useState(false);
  const [form, setForm] = useState<SupplierData>(emptySupplierData());
  const [saving, setSaving] = useState(false);
  const [saveNote, setSaveNote] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const titleId = useId();

  useEffect(() => {
    const previous = document.title;
    document.title = '质量问题处理进展';
    return () => { document.title = previous; };
  }, []);

  function handleCodeChange(value: string) {
    // 访问码里的字母不区分大小写：统一按大写处理，只保留字母和数字
    setAccessCode(value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6));
    setGateError(null);
  }

  async function handleEnter() {
    if (opening) return;
    const code = accessCode.trim();
    if (!/^[A-Z0-9]{6}$/.test(code)) { setGateError('请输入 6 位访问码'); return; }
    setOpening(true);
    setGateError(null);
    const r = await openQualityShare(token, code);
    setOpening(false);
    if (r.ok) {
      setOpened(r.share);
      setForm(r.share.data);
      return;
    }
    if ('unavailable' in r) { setGateError(r.message); return; }
    setGateError(describeAccessError(r.error));
    setBlocked(isFatal(r.error));
  }

  function setField(key: SupplierDataKey, value: string) {
    setForm(f => ({ ...f, [key]: value }));
    // 重新填写后，上一次「已保存」的提示先收起
    setSaveNote(n => (n && n.kind === 'ok' ? null : n));
  }

  async function handleSave() {
    if (saving || !opened) return;
    const problem = checkSupplierData(form);
    if (problem) { setSaveNote({ kind: 'error', text: problem }); return; }
    setSaving(true);
    setSaveNote(null);
    const r = await submitQualityShare(token, accessCode.trim(), form);
    setSaving(false);
    if (r.ok) { setSaveNote({ kind: 'ok', text: '已保存，对方打开记录时就能看到' }); return; }
    // 没有保存成功时不清空输入的内容，供应商可以接着修改再保存
    setSaveNote({ kind: 'error', text: 'unavailable' in r ? r.message : describeAccessError(r.error) });
  }

  const snapshot: SupplierSnapshot | null = opened?.snapshot ?? null;

  return (
    <div className="min-h-screen bg-muted/40 text-foreground" data-testid="qshare-supplier-page">
      <div className="mx-auto w-full max-w-2xl px-4 py-6 sm:py-10 space-y-4">
        <header className="text-center space-y-1">
          <h1 id={titleId} className="text-xl sm:text-2xl font-bold">质量问题处理进展</h1>
          <p className="text-sm text-muted-foreground">{opened ? '请填写处理情况，填好后点「保存」。' : '请输入对方告诉你的 6 位访问码。'}</p>
        </header>

        {!opened && (
          <section className={CARD} aria-labelledby={titleId} data-testid="qshare-gate">
            {!blocked && (
              <>
                <Field label="访问码">
                  {id => (
                    <input
                      id={id}
                      className={`${INPUT} text-center text-2xl font-mono tracking-[0.5em]`}
                      value={accessCode}
                      onChange={e => handleCodeChange(e.target.value)}
                      onKeyDown={e => { if (e.key === 'Enter') handleEnter(); }}
                      placeholder="6 位访问码"
                      autoComplete="one-time-code"
                      enterKeyHint="go"
                      maxLength={6}
                      disabled={opening}
                    />
                  )}
                </Field>
                <button type="button" className={`${BUTTON_PRIMARY} w-full`} onClick={handleEnter} disabled={opening} data-testid="qshare-enter">
                  {opening ? '正在打开…' : '进入'}
                </button>
              </>
            )}
            {gateError && <div className="text-sm text-red-600 text-center" role="alert" data-testid="qshare-gate-error">{gateError}</div>}
          </section>
        )}

        {opened && snapshot && (
          <>
            <section className={CARD} data-testid="qshare-case">
              <h2 className="text-base font-semibold">问题信息</h2>
              <dl className="space-y-2">
                <InfoRow label="编号" value={snapshot.no} />
                <InfoRow label="不良区分" value={snapshot.defect} />
                <InfoRow label="发生日期" value={snapshot.occurredOn} />
                <InfoRow label="产线" value={snapshot.line} />
                {opened.supplierName && <InfoRow label="供应商" value={opened.supplierName} />}
                <InfoRow label="问题描述" value={snapshot.description} />
              </dl>
              {snapshot.photos.length > 0 && (
                <div className="flex flex-wrap gap-2" data-testid="qshare-photos">
                  {snapshot.photos.map((p, i) => (
                    <button key={`${i}-${p.length}`} type="button" className="w-28 h-28 rounded-lg border border-border overflow-hidden p-0 bg-muted" aria-label={`放大照片 ${i + 1}`} onClick={() => setPreview(p)}>
                      <img src={p} alt={`照片 ${i + 1}`} className="w-full h-full object-cover" />
                    </button>
                  ))}
                </div>
              )}
              {snapshot.photosOmitted && <div className="text-sm text-muted-foreground" data-testid="qshare-photos-omitted">照片请在电脑端查看</div>}
            </section>

            <section className={CARD} data-testid="qshare-form">
              <h2 className="text-base font-semibold">填写处理情况</h2>
              <Field label="临时措施" hint="为了先控制住问题，采取了哪些临时的办法">
                {id => <textarea id={id} className={TEXTAREA} maxLength={2000} value={form.interim} onChange={e => setField('interim', e.target.value)} disabled={saving} data-testid="qshare-interim" />}
              </Field>
              <Field label="长期措施" hint="为了以后不再发生，采取了哪些办法">
                {id => <textarea id={id} className={TEXTAREA} maxLength={2000} value={form.action} onChange={e => setField('action', e.target.value)} disabled={saving} data-testid="qshare-action" />}
              </Field>
              <Field label="完成日期" hint="长期措施预计在哪一天完成">
                {id => <input id={id} type="date" className={INPUT} value={form.actionDate} onChange={e => setField('actionDate', e.target.value)} disabled={saving} data-testid="qshare-action-date" />}
              </Field>
              <Field label="水平展开结果" hint="类似的产品或工序有没有一起检查，结果怎样">
                {id => <textarea id={id} className={TEXTAREA} maxLength={2000} value={form.hoshin} onChange={e => setField('hoshin', e.target.value)} disabled={saving} data-testid="qshare-hoshin" />}
              </Field>
              <Field label="跟踪结果" hint="办法执行以后，检查的结果怎样">
                {id => <textarea id={id} className={TEXTAREA} maxLength={2000} value={form.track} onChange={e => setField('track', e.target.value)} disabled={saving} data-testid="qshare-track" />}
              </Field>
              <button type="button" className={`${BUTTON_PRIMARY} w-full`} onClick={handleSave} disabled={saving} data-testid="qshare-save">
                {saving ? '正在保存…' : '保存'}
              </button>
              {saveNote && (
                <div className={saveNote.kind === 'ok' ? 'text-sm text-emerald-700 text-center' : 'text-sm text-red-600 text-center'} role={saveNote.kind === 'ok' ? 'status' : 'alert'} data-testid="qshare-save-note">
                  {saveNote.text}
                </div>
              )}
            </section>
          </>
        )}

        <footer className="pt-4 pb-6 text-center text-xs text-muted-foreground">由团队业务中台提供</footer>
      </div>

      {preview && (
        <div className="fixed inset-0 z-[70] bg-black/85 flex items-center justify-center p-3" role="dialog" aria-modal="true" aria-label="查看照片" onClick={() => setPreview(null)}>
          <img src={preview} alt="照片" className="max-w-full max-h-full object-contain" />
          <button type="button" aria-label="关闭照片" className="absolute top-3 right-3 w-11 h-11 rounded-full bg-white/15 text-white flex items-center justify-center" onClick={() => setPreview(null)}><X size={20} /></button>
        </div>
      )}
    </div>
  );
}
