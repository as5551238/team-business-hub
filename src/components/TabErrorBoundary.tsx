/**
 * TabErrorBoundary + TabLoader — 页面分区 Tab 的统一错误边界与加载态
 * 被 Admin / Dashboard / Insight 共享复用
 */
import { Component, type ReactNode, type ErrorInfo } from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';
import { isChunkLoadError, reloadForNewVersion } from '@/lib/chunkReload';

type TabErrorBoundaryProps = { children: ReactNode; name: string };
type TabErrorBoundaryState = { hasError: boolean; error: Error | null; chunkMissing: boolean };

export class TabErrorBoundary extends Component<TabErrorBoundaryProps, TabErrorBoundaryState> {
  state: TabErrorBoundaryState = { hasError: false, error: null, chunkMissing: false };
  static getDerivedStateFromError(error: Error) { return { hasError: true, error }; }
  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error(`TabErrorBoundary [${this.props.name}]:`, error, info.componentStack);
    // 应用发布了新版本，这个页面需要的文件已经换成新的文件名：自动重新加载一次取得新版本
    if (isChunkLoadError(error)) this.setState({ chunkMissing: true });
  }
  render() {
    if (this.state.hasError && this.state.chunkMissing && reloadForNewVersion()) {
      return (
        <div className="flex flex-col items-center justify-center py-16 gap-3 text-muted-foreground">
          <RefreshCw className="w-8 h-8 animate-spin text-primary" />
          <div className="text-sm font-medium">应用已更新，正在刷新到最新版本…</div>
        </div>
      );
    }
    if (this.state.hasError) {
      return (
        <div className="flex flex-col items-center justify-center py-16 gap-3 text-muted-foreground">
          <AlertTriangle className="w-8 h-8 text-amber-500" />
          <div className="text-sm font-medium">{this.props.name}加载出错</div>
          <div className="text-xs max-w-md text-center">{this.state.chunkMissing ? '应用刚刚更新过，这个页面的文件需要重新加载。' : this.state.error?.message || ''}</div>
          <button onClick={() => { if (this.state.chunkMissing) window.location.reload(); else this.setState({ hasError: false, error: null, chunkMissing: false }); }} className="flex items-center gap-1.5 px-3 py-1.5 text-xs border border-border rounded-lg hover:bg-muted">
            <RefreshCw size={14} /> 重试
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

export function TabLoader() {
  return <div className="flex items-center justify-center py-16 text-muted-foreground text-sm">加载中...</div>;
}
