/**
 * MobileAssistant — 移动端「助手」Tab
 *
 * 阶段 1：承载现有 AI 对话（ConversationalDashboard），带懒加载与错误边界。
 * 阶段 2 在此之上增加"行动指令条"（建任务 / 记笔记 / 查目标 / 总结昨日）。
 */
import { lazy, Suspense, Component, type ReactNode } from 'react';
import { RefreshCw } from 'lucide-react';

const ConversationalDashboard = lazy(() => import('@/components/ConversationalDashboard').then(m => ({ default: m.ConversationalDashboard })));

class AssistantBoundary extends Component<{ children: ReactNode }, { hasError: boolean; message: string }> {
  state = { hasError: false, message: '' };
  static getDerivedStateFromError(e: Error) { return { hasError: true, message: e.message }; }
  render() {
    if (this.state.hasError) {
      return (
        <div className="flex flex-col items-center justify-center h-full min-h-[60vh] gap-3 text-muted-foreground p-6 text-center">
          <div className="text-3xl">⚠️</div>
          <p className="text-sm">助手暂时不可用</p>
          <p className="text-xs opacity-70 break-all max-w-xs">{this.state.message}</p>
          <button onClick={() => this.setState({ hasError: false, message: '' })} className="flex items-center gap-1.5 px-3 py-1.5 text-xs border border-border rounded-lg hover:bg-muted">
            <RefreshCw size={14} /> 重试
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

export function MobileAssistant() {
  return (
    <AssistantBoundary>
      <Suspense fallback={<div className="flex items-center justify-center h-[60vh] text-sm text-muted-foreground">助手加载中…</div>}>
        <ConversationalDashboard />
      </Suspense>
    </AssistantBoundary>
  );
}
