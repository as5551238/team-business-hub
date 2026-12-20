/** 打开应用时先显示哪个页面：一律进入任务页，提醒通知指定的页面例外 */
import { describe, it, expect, beforeEach } from 'vitest';
import { consumeNotifyLanding, isNotifyLandingPage, rememberNotifyLanding, resetNotifyLandingForTest, shouldLandOnTasks } from './landing';

describe('打开应用时的落地页（2026-12-19 确认：每次打开都先显示四象限）', () => {
  beforeEach(resetNotifyLandingForTest);

  it('普通打开：不管地址停在哪个页面，都进入任务页；任务页本身保留', () => {
    for (const page of ['dashboard', 'knowledge', 'goals', 'projects', 'admin', 'help']) expect(shouldLandOnTasks(page)).toBe(true);
    expect(shouldLandOnTasks('tasks')).toBe(false);
  });

  it('从云端恢复设置后页面会重新加载一次：通知指定的页面在重新加载之后仍然保留', () => {
    rememberNotifyLanding('goals');
    // 重新加载页面后内存里的记录没有了，从会话存储里读回来
    resetNotifyLandingForTest();
    sessionStorage.setItem('tbh-notify-landing', 'goals');
    expect(shouldLandOnTasks('goals')).toBe(false);
    consumeNotifyLanding();
    expect(sessionStorage.getItem('tbh-notify-landing')).toBeNull();
    expect(shouldLandOnTasks('goals')).toBe(true);
  });

  it('提醒通知带进来时：只有通知指定的那个页面保留', () => {
    rememberNotifyLanding('goals');
    expect(shouldLandOnTasks('goals')).toBe(false);
    expect(shouldLandOnTasks('knowledge')).toBe(true);
    consumeNotifyLanding();
    expect(isNotifyLandingPage('goals')).toBe(false);
  });
});
