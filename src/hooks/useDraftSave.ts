import { useRef, useCallback, useEffect, useMemo } from 'react';

/**
 * 创建对话框草稿自动保存 hook
 * 表单数据变化时自动保存到 localStorage，重新打开时自动恢复
 * 成功提交后自动清除草稿
 */
export function useDraftSave<T extends Record<string, any>>(
  key: string,
  // 这个参数在运行时不使用，只用来让 TypeScript 推断草稿的类型 T
  _initialValue: T,
  ttlMs: number = 24 * 60 * 60 * 1000 // 默认24小时过期
): {
  loadDraft: () => T | null;
  saveDraft: (data: T) => void;
  clearDraft: () => void;
} {
  const fullKey = `tbh-draft-${key}`;

  const loadDraft = useCallback((): T | null => {
    try {
      const saved = localStorage.getItem(fullKey);
      if (!saved) return null;
      const parsed = JSON.parse(saved);
      // 检查过期
      if (parsed._ts && Date.now() - parsed._ts > ttlMs) {
        localStorage.removeItem(fullKey);
        return null;
      }
      const { _ts, ...data } = parsed;
      // 只恢复非空字段（避免用空值覆盖初始值）
      const restored: Record<string, any> = {};
      for (const [k, v] of Object.entries(data)) {
        if (v !== '' && v !== null && v !== undefined && !(Array.isArray(v) && v.length === 0)) {
          restored[k] = v;
        }
      }
      return Object.keys(restored).length > 0 ? restored as T : null;
    } catch {
      return null;
    }
  }, [fullKey, ttlMs]);

  const saveDraft = useCallback((data: T) => {
    try {
      // 只保存有实际值的字段
      const toSave: Record<string, any> = { _ts: Date.now() };
      for (const [k, v] of Object.entries(data)) {
        if (v !== '' && v !== null && v !== undefined && !(Array.isArray(v) && v.length === 0)) {
          toSave[k] = v;
        }
      }
      if (Object.keys(toSave).length > 1) { // >1 因为 _ts 总是存在
        localStorage.setItem(fullKey, JSON.stringify(toSave));
      } else {
        localStorage.removeItem(fullKey);
      }
    } catch { /* ignore */ }
  }, [fullKey]);

  const clearDraft = useCallback(() => {
    try { localStorage.removeItem(fullKey); } catch { /* ignore */ }
  }, [fullKey]);

  // 返回的对象在组件的整个生命周期内保持不变：调用方把它或里面的函数放进 effect 的依赖时，
  // effect 只在真正变化时重新执行。以前每次渲染都返回新对象，调用方的“恢复草稿”会在每次输入后重复执行，
  // 把刚输入的内容冲掉（2026-12-14 反馈的“项目名称无法输入”）。
  return useMemo(() => ({ loadDraft, saveDraft, clearDraft }), [loadDraft, saveDraft, clearDraft]);
}
