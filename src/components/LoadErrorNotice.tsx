/**
 * 页面或页面里的一个分区加载出错时显示的提示。各个出错边界（页面、页签、手机端的外壳）共用这一处
 *
 * - 应用发布了新版本，旧页面找不到新文件，而且自动重新加载的次数已经用完：说明原因，按钮改为「刷新页面」
 * - 其他错误：显示错误内容，可以重试
 */
import { AlertTriangle, RefreshCw } from 'lucide-react';
import { CHUNK_MISSING_TEXT, isChunkMissing } from '@/lib/chunkReload';

export function LoadErrorNotice({ name, error, onRetry, className }: {
  /** 出错的页面或分区的名称，显示在标题里 */
  name: string;
  error: Error | null;
  /** 点「重试」时执行（「刷新页面」不需要，直接重新加载页面） */
  onRetry: () => void;
  /** 外层占位的大小，由各个出错边界按自己的位置决定 */
  className?: string;
}) {
  const chunkMissing = isChunkMissing(error);
  return (
    <div role="alert" className={`flex flex-col items-center justify-center gap-3 text-muted-foreground p-6 text-center ${className || 'py-10'}`}>
      <AlertTriangle className="w-8 h-8 text-amber-500" aria-hidden="true" />
      <div className="text-sm font-medium text-foreground">{name}加载出错</div>
      <div data-testid="load-error-message" className={chunkMissing ? 'text-xs max-w-md' : 'text-xs text-red-500 bg-red-50 rounded-lg px-3 py-2 max-w-md break-all'}>
        {chunkMissing ? CHUNK_MISSING_TEXT : error?.message || '未知错误'}
      </div>
      <button type="button" onClick={() => { if (chunkMissing) window.location.reload(); else onRetry(); }} className="flex items-center gap-1.5 px-3 py-1.5 text-xs border border-border rounded-lg hover:bg-muted text-foreground">
        <RefreshCw size={14} /> {chunkMissing ? '刷新页面' : '重试'}
      </button>
    </div>
  );
}
