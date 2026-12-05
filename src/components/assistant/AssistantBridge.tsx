/**
 * TBH 助手层 · 全局桥接
 *
 * 监听「任务完成」和业务推进事件 → 记录成长值、庆祝、记入「最近我做成的事」。
 * 任务完成通过对比前后状态检测，不需要修改任何任务视图。
 *
 * 单独成文件并按需加载：应用启动时只多加载功能开关（core），面板代码不占首屏脚本体积。
 */
import { useEffect, useRef } from 'react';
import { useStore } from '@/store/useStore';
import { isFeatureOn, useAssistantFeatures, onAssistant, emitAssistant } from '@/lib/assistant/core';
import { isMainCategory } from '@/lib/assistant/priorities';
import { loadGrowth, saveGrowth, recordGrowth, growthTypeForEvent } from '@/lib/assistant/growth';
import { celebrate, notify, pushWin } from '@/lib/assistant/feedback';

export function AssistantBridge() {
  const { master } = useAssistantFeatures();
  const { state } = useStore();
  const prev = useRef<Map<string, string>>(new Map());
  // 供下面的状态对比逻辑在开关变化后读取最新值；不在渲染过程中写 ref
  const featuresRef = useRef(master);
  useEffect(() => { featuresRef.current = master; }, [master]);

  // 任务完成：对比前后状态，避免修改任何任务视图
  useEffect(() => {
    const tasks = state.tasks as { id: string; status: string; title: string; category?: string; goalId?: string | null }[];
    const cur = new Map(tasks.map(t => [t.id, t.status]));
    if (prev.current.size) {
      for (const t of tasks) {
        const before = prev.current.get(t.id);
        if (before !== undefined && before !== 'done' && t.status === 'done' && featuresRef.current && isFeatureOn('succ')) {
          emitAssistant({ type: 'task.completed', taskId: t.id, title: t.title, category: t.category, goalId: t.goalId });
        }
      }
    }
    prev.current = cur;
  }, [state.tasks]);

  useEffect(() => {
    if (!master) return;
    return onAssistant(e => {
      const main = e.type === 'task.completed' && isMainCategory(e.category);
      const type = growthTypeForEvent(e, main);
      if (type) {
        const r = recordGrowth(loadGrowth(), type);
        saveGrowth(r.state);
        if (r.awarded > 0) window.dispatchEvent(new CustomEvent('tbh-assistant-changed'));
      }
      // 庆祝动画和提示属于「成功可视化」，跟随该开关；成长值照常记录（只在「我的成长」里显示）。
      if (!isFeatureOn('succ')) return;
      if (e.type === 'task.completed') { pushWin(e.title, e.goalId ?? null); celebrate(); notify(main ? `✓ 做成了一件事${e.goalId ? '，它属于团队主业务' : ''}` : '✓ 做成了一件事'); window.dispatchEvent(new CustomEvent('tbh-assistant-changed')); }
      if (e.type === 'loop.verify' || e.type === 'loop.close') { pushWin(`${e.goalTitle}${e.type === 'loop.close' ? '已关闭' : '确认有效'}`, e.goalId); celebrate(); window.dispatchEvent(new CustomEvent('tbh-assistant-changed')); }
      if (e.type === 'inbox.processed') { pushWin(`处理外部信息：${e.title}`); celebrate(); }
    });
  }, [master]);
  return null;
}
