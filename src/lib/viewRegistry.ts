import React from 'react';

export interface ViewDefinition {
  id: string;
  label: string;
  icon?: React.ComponentType<{ size?: number }>;
  component: React.ComponentType<any>;
  description?: string;
  /** Ordering hint — lower values appear first in UI */
  order?: number;
}

/**
 * 带命名空间的视图注册表。
 *
 * 2026-12-03 P0 修复：原先为单一全局 Map，Tasks 与 Projects 两页都以
 * 'table'/'list' 等 id 注册视图，后注册页覆盖先注册页的组件 —— 任何
 * 「A 页 → B 页 → 回 A 页」序列会让 A 页拿到 B 页的视图组件（props
 * 不匹配 → Cannot read properties of undefined 崩溃，被 ErrorBoundary
 * 兜底掩盖）。引入 namespace 维度后各页面视图彼此隔离，根治互相覆盖。
 *
 * ns 缺省为 'default'，保持对既有无 ns 调用的兼容。
 */
const DEFAULT_NS = 'default';

class ViewRegistry {
  /** namespace → (id → definition) */
  private views: Map<string, Map<string, ViewDefinition>> = new Map();

  private nsMap(ns?: string): Map<string, ViewDefinition> {
    const key = ns ?? DEFAULT_NS;
    let m = this.views.get(key);
    if (!m) { m = new Map(); this.views.set(key, m); }
    return m;
  }

  register(views: ViewDefinition[], ns?: string) {
    const m = this.nsMap(ns);
    for (const v of views) {
      m.set(v.id, v);
    }
  }

  get(id: string, ns?: string): ViewDefinition | undefined {
    return this.nsMap(ns).get(id);
  }

  getAll(ns?: string): ViewDefinition[] {
    return Array.from(this.nsMap(ns).values()).sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
  }

  getByIds(ids: string[], ns?: string): ViewDefinition[] {
    const m = this.nsMap(ns);
    return ids.map(id => m.get(id)).filter(Boolean) as ViewDefinition[];
  }

  has(id: string, ns?: string): boolean {
    return this.nsMap(ns).has(id);
  }

  unregister(id: string, ns?: string) {
    this.nsMap(ns).delete(id);
  }

  clear(ns?: string) {
    this.nsMap(ns).clear();
  }
}

export const viewRegistry = new ViewRegistry();
