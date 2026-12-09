/**
 * 只对管理员开放的页面：不能打开的人看到这一句说明，不显示页面内容。
 * 用在管理中心、整体业务、Agent 协作三个页面，以及工作台的风险分析。
 */
import { Lock } from 'lucide-react';

export const ADMIN_ONLY_TEXT = '这些功能目前只对管理员开放';

export function AdminOnlyNotice() {
  return (
    <div className="flex flex-col items-center justify-center gap-2 text-muted-foreground p-6" style={{ minHeight: '40vh' }} role="status" data-testid="admin-only-notice">
      <Lock className="w-8 h-8 opacity-40" aria-hidden="true" />
      <p className="text-sm m-0">{ADMIN_ONLY_TEXT}</p>
    </div>
  );
}
