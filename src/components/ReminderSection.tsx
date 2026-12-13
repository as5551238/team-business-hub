/**
 * 通知里「提醒」一节：还没有处理的逾期提醒。电脑端的通知下拉和手机端的通知列表共用
 * 每条提醒可以点标题去处理，也可以选择稍后提醒或忽略（规则见 lib/sidebarReminders）
 */
import { SNOOZE_OPTIONS, type InboxItem } from '@/lib/inboxModel';

export function ReminderSection({ reminders, onOpen, onSnooze, onDismiss, comfortable }: {
  reminders: InboxItem[];
  onOpen: (item: InboxItem) => void;
  onSnooze: (item: InboxItem, key: string) => void;
  onDismiss: (item: InboxItem) => void;
  /** 手机端用大一些的按钮和选择框，保证手指点得到 */
  comfortable?: boolean;
}) {
  if (reminders.length === 0) return null;
  const control = comfortable ? 'text-xs px-2 py-1.5 min-h-[36px]' : 'text-[11px] px-1 py-0.5';
  return (
    <div data-testid="reminder-list">
      <div className="px-4 py-1.5 text-[11px] text-muted-foreground bg-muted/40">提醒 · {reminders.length} 项逾期。点标题去处理，或选择稍后提醒、忽略。</div>
      {reminders.slice(0, 5).map(item => (
        <div key={item.id} className="px-4 py-2 border-b border-border/50" data-testid="reminder-row">
          <div className="flex items-start gap-2">
            <div className="w-1.5 h-1.5 rounded-full bg-destructive mt-1.5 flex-shrink-0" />
            <div className="flex-1 min-w-0">
              <button type="button" className="text-sm font-medium text-left hover:underline truncate block max-w-full" data-testid="reminder-open" onClick={() => onOpen(item)}>{item.title}</button>
              {item.sub && <div className="text-xs text-muted-foreground mt-0.5">{item.sub}</div>}
              <div className={`flex items-center flex-wrap ${comfortable ? 'gap-2 mt-1.5' : 'gap-1.5 mt-1'}`}>
                <select aria-label="稍后提醒" data-testid="reminder-snooze" className={`border border-border rounded bg-card max-w-[130px] ${control}`} value="" onChange={e => { if (e.target.value) onSnooze(item, e.target.value); }}>
                  <option value="">稍后提醒</option>
                  {SNOOZE_OPTIONS.map(option => <option key={option.key} value={option.key}>{option.label}</option>)}
                </select>
                <button type="button" className={`border border-border rounded hover:bg-muted ${comfortable ? 'text-xs px-2.5' : 'text-[11px] px-1.5 py-0.5'}`} data-testid="reminder-dismiss" onClick={() => onDismiss(item)}>忽略</button>
              </div>
            </div>
          </div>
        </div>
      ))}
      {reminders.length > 5 && <div className="px-4 py-1.5 text-[11px] text-muted-foreground">还有 {reminders.length - 5} 项，到「任务中心」查看</div>}
    </div>
  );
}
