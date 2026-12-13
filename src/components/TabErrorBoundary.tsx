/**
 * TabErrorBoundary + TabLoader — 页面分区 Tab 的统一错误边界与加载态
 * 被 Admin / Dashboard / Insight 共享复用
 */
import { Component, type ReactNode } from 'react';
import { LoadErrorNotice } from '@/components/LoadErrorNotice';

type TabErrorBoundaryProps = { children: ReactNode; name: string };
type TabErrorBoundaryState = { hasError: boolean; error: Error | null };

export class TabErrorBoundary extends Component<TabErrorBoundaryProps, TabErrorBoundaryState> {
  state: TabErrorBoundaryState = { hasError: false, error: null };
  static getDerivedStateFromError(error: Error) { return { hasError: true, error }; }
  componentDidCatch(error: Error, info: { componentStack?: string | null }) {
    console.error(`TabErrorBoundary [${this.props.name}]:`, error, info.componentStack);
  }
  render() {
    if (this.state.hasError) {
      // 应用发布了新版本而页面文件取不到时，提示里会说明原因并引导刷新（见 LoadErrorNotice）
      return <LoadErrorNotice name={this.props.name} error={this.state.error} onRetry={() => this.setState({ hasError: false, error: null })} />;
    }
    return this.props.children;
  }
}

export function TabLoader() {
  return <div className="flex items-center justify-center py-16 text-muted-foreground text-sm">加载中...</div>;
}
