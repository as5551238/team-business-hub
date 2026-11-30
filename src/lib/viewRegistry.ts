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

class ViewRegistry {
  private views: Map<string, ViewDefinition> = new Map();

  register(views: ViewDefinition[]) {
    for (const v of views) {
      this.views.set(v.id, v);
    }
  }

  get(id: string): ViewDefinition | undefined {
    return this.views.get(id);
  }

  getAll(): ViewDefinition[] {
    return Array.from(this.views.values()).sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
  }

  getByIds(ids: string[]): ViewDefinition[] {
    return ids.map(id => this.views.get(id)).filter(Boolean) as ViewDefinition[];
  }

  has(id: string): boolean {
    return this.views.has(id);
  }

  unregister(id: string) {
    this.views.delete(id);
  }

  clear() {
    this.views.clear();
  }
}

export const viewRegistry = new ViewRegistry();
