/**
 * 质量问题库 · 分享
 * 三种方式：复制文字摘要、系统分享（手机上可以选微信）、通过邮件发送。
 * 个人微信无法由系统自动发送，所以界面上如实说明每一步要怎么操作。
 */
import { useRef, useState, type ChangeEvent } from 'react';
import { Copy, Mail, Share2 } from 'lucide-react';
import {
  buildQualityCaseMailtoUrl, buildQualityCaseSharePayload, buildQualityCaseShareText, canUseSystemShare,
  type QualityCase,
} from '@/lib/qualityCase';
import { QualityViewHeader } from './QualityCaseUi';
import { QC_BUTTON_PRIMARY, QC_BUTTON_SECONDARY, QC_CARD, QC_INPUT, QC_NOTE_INFO } from './qualityCaseStyles';

interface Props {
  cases: ReadonlyArray<QualityCase>;
  /** 打开分享页时默认选中的记录 */
  initialId: string | null;
  onBack: () => void;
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

function isAbort(e: unknown): boolean {
  return typeof e === 'object' && e !== null && 'name' in e && (e as { name?: unknown }).name === 'AbortError';
}

export default function QualityCaseShare({ cases, initialId, onBack }: Props) {
  const [selectedId, setSelectedId] = useState<string>(initialId && cases.some(c => c.id === initialId) ? initialId : cases[0]?.id ?? '');
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const textRef = useRef<HTMLTextAreaElement>(null);

  const record = cases.find(c => c.id === selectedId) ?? cases[0];
  const text = record ? buildQualityCaseShareText(record.data) : '';
  const mailto = record ? buildQualityCaseMailtoUrl(record.data) : 'mailto:';

  async function handleCopy() {
    const ok = await copyText(text);
    if (!ok) textRef.current?.select(); // 复制不了时先选中文字，方便手动复制
    setNote(ok ? '已复制文字摘要，可以粘贴到微信或邮件' : '没能自动复制：文字已选中，请长按或按 Ctrl+C（Command+C）复制');
  }

  async function handleSystemShare() {
    if (!record || busy) return;
    if (!canUseSystemShare()) {
      setNote('当前设备或浏览器不支持系统分享。请点「复制文字摘要」，再粘贴到微信。');
      return;
    }
    setBusy(true);
    setNote(null);
    try {
      await navigator.share(buildQualityCaseSharePayload(record.data));
    } catch (e) {
      if (isAbort(e)) { setNote(null); } // 用户自己取消的不算失败
      else {
        const copied = await copyText(text);
        setNote(copied ? '系统分享没有成功，已复制文字摘要，可以粘贴到微信。' : '系统分享没有成功，请点「复制文字摘要」后粘贴。');
      }
    } finally {
      setBusy(false);
    }
  }

  function handleSelect(e: ChangeEvent<HTMLSelectElement>) { setSelectedId(e.target.value); setNote(null); }

  return (
    <div className="flex flex-1 flex-col min-h-0 min-w-0">
      <QualityViewHeader title="分享" subtitle="分享由本人主动发起" onBack={onBack} />
      <div className="flex-1 min-h-0 overflow-y-auto p-3 sm:p-4 space-y-3">
        {cases.length === 0 ? (
          <div className={`${QC_CARD} text-sm text-muted-foreground`}>还没有可以分享的记录。</div>
        ) : (
          <div className={`${QC_CARD} space-y-3`} data-testid="qcase-share">
            <label className="block min-w-0">
              <span className="mb-1 block text-xs text-muted-foreground">要分享的记录</span>
              <select className={QC_INPUT} value={record?.id ?? ''} onChange={handleSelect} data-testid="qcase-share-record">
                {cases.map(c => <option key={c.id} value={c.id}>{c.data.no} {c.data.defect}</option>)}
              </select>
            </label>
            <textarea ref={textRef} className={`${QC_INPUT} min-h-[150px] leading-relaxed`} readOnly value={text} aria-label="文字摘要" data-testid="share-text" />
            <div className="flex flex-wrap items-center gap-2" data-testid="share-actions">
              <button type="button" className={QC_BUTTON_PRIMARY} onClick={handleCopy} data-testid="share-copy"><Copy size={14} />复制文字摘要</button>
              <button type="button" className={QC_BUTTON_SECONDARY} onClick={handleSystemShare} disabled={busy} data-testid="share-sys"><Share2 size={14} />系统分享（手机上可发到微信）</button>
              <a className={QC_BUTTON_SECONDARY} href={mailto} data-testid="share-mail"><Mail size={14} />通过邮件发送</a>
            </div>
            {note && <div className="text-xs text-muted-foreground" role="status">{note}</div>}
            <div className={QC_NOTE_INFO} data-testid="share-note">
              说明：个人微信无法由系统自动发送。手机上通过「系统分享」选择微信；电脑上复制摘要后粘贴到微信或邮件。
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
