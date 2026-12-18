/**
 * 版本号与「检查更新」（「版本号与检查更新」开关打开时显示）。
 * 电脑端侧边栏底部和手机端「我的」页面共用；开关关闭时不显示，界面与原来一致。
 */
import { useState } from 'react';
import { appVersionLabel, checkForUpdate, type UpdateCheckResult } from '@/lib/appVersionInfo';
import { cn } from '@/lib/utils';

const RESULT_TEXT: Record<UpdateCheckResult, string> = {
  latest: '已是最新版本',
  updating: '发现新版本，正在刷新…',
  reload: '发现新版本，刷新页面后即可使用',
  downloading: '新版本正在下载，稍后刷新页面即可',
  unavailable: '暂时无法自动检查，刷新页面即可取得最新版本',
};

export function VersionInfo({ tone = 'plain' }: { tone?: 'plain' | 'sidebar' }) {
  const [state, setState] = useState<'idle' | 'checking' | UpdateCheckResult>('idle');
  const sidebar = tone === 'sidebar';

  async function onCheck() {
    if (state === 'checking') return;
    setState('checking');
    setState(await checkForUpdate());
  }

  const buttonBase = 'rounded px-2.5 py-1 min-h-[44px] transition-colors cursor-pointer disabled:cursor-not-allowed disabled:opacity-60';
  return (
    <div
      data-testid="version-info"
      className={cn('flex flex-wrap items-center gap-x-2 gap-y-1 text-xs', sidebar ? 'px-3 py-1.5 text-sidebar-foreground/50' : 'text-muted-foreground')}
    >
      <span data-testid="app-version">版本 {appVersionLabel()}</span>
      <button
        type="button"
        data-testid="check-update"
        onClick={onCheck}
        disabled={state === 'checking'}
        className={cn(buttonBase, sidebar ? 'hover:bg-sidebar-accent hover:text-sidebar-foreground/80' : 'border border-border bg-card text-foreground hover:bg-muted')}
      >
        检查更新
      </button>
      {state === 'reload' && (
        <button
          type="button"
          data-testid="reload-page"
          onClick={() => window.location.reload()}
          className={cn(buttonBase, 'border border-primary bg-primary text-primary-foreground hover:bg-primary/90')}
        >
          刷新页面
        </button>
      )}
      {state !== 'idle' && (
        <span role="status" data-testid="update-status" className="basis-full">
          {state === 'checking' ? '正在检查…' : RESULT_TEXT[state]}
        </span>
      )}
    </div>
  );
}
