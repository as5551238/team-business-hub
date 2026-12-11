/**
 * 质量问题记录 · 生成供应商链接（记录本人使用的窗口）
 *
 * 在记录详情里点「生成供应商链接」打开。可以生成链接和访问码、查看这条记录已有的链接、作废链接，
 * 也可以采用供应商在某个链接上提交的内容。
 * 访问码只在这里显示一次：云端只保存加密后的结果，窗口关闭后不能再查看，忘记时可以作废后重新生成。
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { Copy, X } from 'lucide-react';
import type { QualityCase } from '@/lib/qualityCase';
import {
  DEFAULT_SHARE_VALIDITY_DAYS, QUALITY_SHARE_STATE_LABELS, SHARE_VALIDITY_OPTIONS, buildSupplierShareUrl, buildSupplierSnapshot,
  createQualityShare, describeCreateError, formatShareTime, generateAccessCode, generateShareToken, hasSupplierContent,
  listMyQualityShares, mergeSupplierSubmissions, revokeQualityShare, shareExpiresAt, SUPPLIER_DATA_KEYS, SUPPLIER_FIELD_LABELS,
  type QualityShareLink,
} from '@/lib/qualityShare';

interface Props {
  record: QualityCase;
  /** 记录所在团队的编号，生成链接时登记在链接上 */
  teamId: string;
  /** 采用某条链接上供应商提交的内容（保存进记录的工作由记录详情完成） */
  onAdopt: (share: QualityShareLink) => void;
  onClose: () => void;
}

/** 把文字复制到剪贴板；不支持时返回 false */
async function copyText(text: string): Promise<boolean> {
  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch { /* 剪贴板不可用，按失败处理 */ }
  return false;
}

/** 读取某条记录的全部链接；读取失败时带回给使用者看的说明 */
async function fetchRecordShares(ownerId: string, noteId: string): Promise<{ ok: true; shares: QualityShareLink[] } | { ok: false; message: string }> {
  const r = await listMyQualityShares(ownerId);
  if (!r.ok) return { ok: false, message: r.message };
  return { ok: true, shares: r.shares.filter(s => s.noteId === noteId) };
}

const CARD = 'min-w-0 rounded-xl border border-border p-3 space-y-2';
const INPUT = 'w-full min-w-0 border border-border rounded-lg px-3 py-2 text-[16px] sm:text-sm bg-card text-foreground focus:outline-none focus:ring-2 focus:ring-primary/20';
const BUTTON = 'inline-flex items-center justify-center gap-1.5 min-h-9 px-3 rounded-lg text-sm font-medium transition-colors disabled:opacity-50 disabled:cursor-not-allowed';
const BUTTON_PRIMARY = `${BUTTON} bg-primary text-primary-foreground hover:bg-primary/90`;
const BUTTON_SECONDARY = `${BUTTON} border border-border text-foreground hover:bg-muted`;
const BUTTON_DANGER = `${BUTTON} border border-red-200 bg-red-50 text-red-600 hover:bg-red-100 dark:border-red-900 dark:bg-red-950 dark:text-red-400`;
const NOTE = 'rounded-lg border border-blue-200 bg-blue-50 text-blue-700 dark:border-blue-900 dark:bg-blue-950 dark:text-blue-300 px-3 py-2 text-xs leading-relaxed';

const STATE_CLASS: Record<QualityShareLink['state'], string> = {
  active: 'bg-emerald-50 text-emerald-600 dark:bg-emerald-950 dark:text-emerald-400',
  expired: 'bg-muted text-muted-foreground',
  revoked: 'bg-muted text-muted-foreground',
  locked: 'bg-amber-50 text-amber-600 dark:bg-amber-950 dark:text-amber-400',
};

/** 作废按钮只出现在还有用的链接上：有效的链接，以及暂时被锁定（锁定解除后仍然可用）的链接 */
function canRevoke(share: QualityShareLink): boolean {
  return share.state === 'active' || share.state === 'locked';
}

export default function QualityCaseShareLink({ record, teamId, onAdopt, onClose }: Props) {
  const [validityDays, setValidityDays] = useState<number>(DEFAULT_SHARE_VALIDITY_DAYS);
  const [shares, setShares] = useState<QualityShareLink[] | null>(null);
  const [listError, setListError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [created, setCreated] = useState<{ url: string; accessCode: string } | null>(null);
  const [createError, setCreateError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const urlRef = useRef<HTMLInputElement>(null);
  const codeRef = useRef<HTMLInputElement>(null);

  const showShares = useCallback((result: Awaited<ReturnType<typeof fetchRecordShares>>) => {
    if (result.ok) { setListError(null); setShares(result.shares); } else { setListError(result.message); setShares([]); }
  }, []);

  // 打开窗口时读取这条记录已有的链接（访问码不会返回，也不保存在本机）
  useEffect(() => {
    let cancelled = false;
    fetchRecordShares(record.ownerId, record.id).then(result => { if (!cancelled) showShares(result); });
    return () => { cancelled = true; };
  }, [record.ownerId, record.id, showShares]);

  // 按键盘上的 Esc 关闭窗口
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);

  async function handleGenerate() {
    if (creating) return;
    setCreating(true);
    setCreateError(null);
    setCreated(null);
    setNote(null);
    const token = generateShareToken();
    const accessCode = generateAccessCode();
    const r = await createQualityShare({
      token, accessCode,
      ownerId: record.ownerId, teamId,
      noteId: record.id, caseNo: record.data.no, supplierName: record.data.supplier,
      snapshot: buildSupplierSnapshot(record.data),
      expiresAt: shareExpiresAt(validityDays),
    });
    setCreating(false);
    if (r.ok) {
      setCreated({ url: buildSupplierShareUrl(window.location.href, token), accessCode });
      showShares(await fetchRecordShares(record.ownerId, record.id));
      return;
    }
    setCreateError('unavailable' in r ? r.message : describeCreateError(r.error));
  }

  async function handleCopy(text: string, what: string, select?: () => void) {
    const ok = await copyText(text);
    if (!ok && select) select(); // 复制不了时先选中文字，方便手动复制
    setNote(ok ? `已复制${what}` : select ? '没能自动复制：文字已选中，请长按或按 Ctrl+C（Command+C）复制' : `没能自动复制${what}，请重试`);
  }

  async function handleRevoke(share: QualityShareLink) {
    if (busyId) return;
    if (!window.confirm('作废后，供应商就不能再用这条链接打开或提交。确定作废吗？')) return;
    setBusyId(share.id);
    const r = await revokeQualityShare(share.id, record.ownerId);
    setBusyId(null);
    setNote(r.ok ? '已作废这条链接' : 'unavailable' in r ? r.message : '这条链接已经作废或不存在，列表已更新');
    showShares(await fetchRecordShares(record.ownerId, record.id));
  }

  const list = shares ?? [];

  return (
    <div className="fixed inset-0 z-[70] bg-black/50 flex items-end sm:items-center justify-center sm:p-4" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label="生成供应商链接"
        className="w-full sm:max-w-lg max-h-[92vh] flex flex-col rounded-t-2xl sm:rounded-2xl border border-border bg-card text-foreground shadow-xl"
        onClick={e => e.stopPropagation()}
        data-testid="qshare-dialog"
      >
        <div className="flex items-center gap-2 px-4 py-3 border-b border-border flex-shrink-0">
          <h2 className="flex-1 text-base font-semibold">生成供应商链接</h2>
          <button type="button" aria-label="关闭" className="w-9 h-9 inline-flex items-center justify-center rounded-lg text-muted-foreground hover:bg-muted" onClick={onClose} data-testid="qshare-close"><X size={18} /></button>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto p-4 space-y-4">
          <section className={CARD} data-testid="qshare-generate-box">
            <label className="block text-sm">
              <span className="font-medium">有效期</span>
              <select className={`${INPUT} mt-1 w-auto`} value={validityDays} onChange={e => setValidityDays(Number(e.target.value))} data-testid="qshare-validity">
                {SHARE_VALIDITY_OPTIONS.map(o => <option key={o.days} value={o.days}>{o.label}</option>)}
              </select>
            </label>
            <button type="button" className={BUTTON_PRIMARY} onClick={handleGenerate} disabled={creating} data-testid="qshare-generate">
              {creating ? '正在生成…' : '生成'}
            </button>
            {createError && <div className="text-sm text-red-600" role="alert" data-testid="qshare-create-error">{createError}</div>}
            <div className={NOTE} data-testid="qshare-generate-note">
              供应商无需账号；链接和访问码建议分两条发给供应商。供应商打开链接后只能看到问题信息，填写临时措施、长期措施及完成日期、水平展开结果、跟踪结果；原因分析、原因说明、自定义字段不会显示。
            </div>
          </section>

          {created && (
            <section className={`${CARD} border-primary/40`} data-testid="qshare-created">
              <div className="text-sm font-medium">链接已经生成，请把链接和访问码分两条发给供应商</div>
              <div className="text-xs text-muted-foreground">链接地址</div>
              <div className="flex gap-2">
                <input ref={urlRef} className={`${INPUT} flex-1 font-mono text-xs`} readOnly value={created.url} aria-label="链接地址" data-testid="qshare-url" />
                <button type="button" className={BUTTON_SECONDARY} onClick={() => handleCopy(created.url, '链接地址', () => urlRef.current?.select())} data-testid="qshare-copy-url"><Copy size={14} />复制链接</button>
              </div>
              <div className="text-xs text-muted-foreground">访问码</div>
              <div className="flex gap-2">
                <input ref={codeRef} className={`${INPUT} flex-1 font-mono text-xl tracking-[0.4em] text-center`} readOnly value={created.accessCode} aria-label="访问码" data-testid="qshare-code" />
                <button type="button" className={BUTTON_SECONDARY} onClick={() => handleCopy(created.accessCode, '访问码', () => codeRef.current?.select())} data-testid="qshare-copy-code"><Copy size={14} />复制访问码</button>
              </div>
              <div className="text-xs text-amber-700" data-testid="qshare-once-note">访问码只显示这一次，忘记时可以作废后重新生成。</div>
            </section>
          )}

          <section className={CARD} data-testid="qshare-list-box">
            <div className="text-sm font-medium">这条记录已有的链接</div>
            {listError && <div className="text-sm text-red-600" role="alert" data-testid="qshare-list-error">{listError}</div>}
            {shares === null && !listError && <div className="text-sm text-muted-foreground">正在读取…</div>}
            {shares !== null && !listError && list.length === 0 && <div className="text-sm text-muted-foreground" data-testid="qshare-list-empty">还没有生成过链接。</div>}
            {list.map(share => {
              const submitted = hasSupplierContent(share.supplierData);
              // 作废会刷新链接上的时间，所以已作废的链接无法知道供应商实际提交的时间
              const submittedText = !submitted ? '还没有提交' : share.state === 'revoked' ? '作废之前（具体时间没有记录）' : formatShareTime(share.updatedAt);
              // 供应商提交的内容里还有记录中没有采用的，才显示「采用」
              const adoptable = mergeSupplierSubmissions(record.data, record.updatedAt, [share], { force: true }).applied.length > 0;
              return (
                <div key={share.id} className="rounded-lg border border-border p-3 space-y-2" data-testid={`qshare-item-${share.id}`}>
                  <div className="flex flex-wrap items-center gap-2 text-sm">
                    <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium whitespace-nowrap ${STATE_CLASS[share.state]}`} data-testid={`qshare-item-state-${share.id}`}>{QUALITY_SHARE_STATE_LABELS[share.state]}</span>
                    <span className="text-xs text-muted-foreground">生成于 {formatShareTime(share.createdAt)}</span>
                  </div>
                  <div className="space-y-0.5 text-xs text-muted-foreground">
                    <div>有效期至 <span className="text-foreground" data-testid={`qshare-item-expires-${share.id}`}>{formatShareTime(share.expiresAt)}</span></div>
                    <div>最近一次供应商提交 <span className="text-foreground" data-testid={`qshare-item-submitted-${share.id}`}>{submittedText}</span></div>
                  </div>
                  {submitted && (
                    <dl className="space-y-1 text-sm" data-testid={`qshare-item-content-${share.id}`}>
                      {SUPPLIER_DATA_KEYS.filter(k => share.supplierData[k].trim()).map(k => (
                        <div key={k} className="flex gap-2">
                          <dt className="w-[5.5rem] shrink-0 text-muted-foreground">{SUPPLIER_FIELD_LABELS[k]}</dt>
                          <dd className="min-w-0 flex-1 whitespace-pre-wrap break-words">{share.supplierData[k]}</dd>
                        </div>
                      ))}
                    </dl>
                  )}
                  <div className="flex flex-wrap gap-2">
                    {share.state !== 'revoked' && (
                      <button type="button" className={BUTTON_SECONDARY} onClick={() => handleCopy(buildSupplierShareUrl(window.location.href, share.token), '链接地址')} data-testid={`qshare-item-copy-${share.id}`}>复制链接</button>
                    )}
                    {adoptable && (
                      <button type="button" className={BUTTON_SECONDARY} onClick={() => onAdopt(share)} data-testid={`qshare-item-adopt-${share.id}`}>采用供应商提交的内容</button>
                    )}
                    {canRevoke(share) && (
                      <button type="button" className={BUTTON_DANGER} disabled={busyId === share.id} onClick={() => handleRevoke(share)} data-testid={`qshare-item-revoke-${share.id}`}>作废</button>
                    )}
                  </div>
                </div>
              );
            })}
          </section>

          {note && <div className="text-xs text-muted-foreground" role="status" data-testid="qshare-note">{note}</div>}
        </div>
      </div>
    </div>
  );
}
