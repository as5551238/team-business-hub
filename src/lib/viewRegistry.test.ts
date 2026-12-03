import { describe, it, expect, beforeEach } from 'vitest';
import { viewRegistry } from './viewRegistry';
import type { ViewDefinition } from './viewRegistry';

// 测试组件桩
const A = () => null;
const B = () => null;
const C = () => null;

const tasksTableView: ViewDefinition = { id: 'table', label: '任务全量', component: A, order: 2 };
const tasksListView: ViewDefinition = { id: 'list', label: '任务清单', component: B, order: 1 };
const projectsTableView: ViewDefinition = { id: 'table', label: '项目全量', component: C, order: 2 };

describe('viewRegistry — 命名空间隔离（2026-12-03 P0 修复）', () => {
  beforeEach(() => {
    viewRegistry.clear('tasks');
    viewRegistry.clear('projects');
    viewRegistry.clear();
  });

  it('同 id 不同命名空间互不覆盖（任务/项目 table 并存）', () => {
    viewRegistry.register([tasksTableView, tasksListView], 'tasks');
    viewRegistry.register([projectsTableView], 'projects');
    expect(viewRegistry.get('table', 'tasks')?.component).toBe(A);
    expect(viewRegistry.get('table', 'projects')?.component).toBe(C);
    // 后注册不再覆盖先注册 —— 修复的核心断言
    expect(viewRegistry.get('table', 'tasks')?.label).toBe('任务全量');
  });

  it('无 ns 调用走 default 命名空间（兼容既有调用方）', () => {
    viewRegistry.register([tasksTableView]);
    expect(viewRegistry.get('table')?.label).toBe('任务全量');
    // default 与 tasks 互不串扰
    viewRegistry.register([projectsTableView], 'tasks');
    expect(viewRegistry.get('table')?.component).toBe(A);
    expect(viewRegistry.get('table', 'tasks')?.component).toBe(C);
  });

  it('getAll 按命名空间返回并按 order 排序', () => {
    viewRegistry.register([tasksTableView, tasksListView], 'tasks');
    viewRegistry.register([projectsTableView], 'projects');
    expect(viewRegistry.getAll('tasks').map(v => v.id)).toEqual(['list', 'table']);
    expect(viewRegistry.getAll('projects').map(v => v.id)).toEqual(['table']);
  });

  it('has/getByIds/unregister/clear 均按命名空间生效', () => {
    viewRegistry.register([tasksTableView], 'tasks');
    viewRegistry.register([projectsTableView], 'projects');
    expect(viewRegistry.has('table', 'tasks')).toBe(true);
    expect(viewRegistry.getByIds(['table'], 'tasks')).toHaveLength(1);
    viewRegistry.unregister('table', 'tasks');
    expect(viewRegistry.has('table', 'tasks')).toBe(false);
    expect(viewRegistry.has('table', 'projects')).toBe(true); // 不误伤其他 ns
    viewRegistry.clear('projects');
    expect(viewRegistry.has('table', 'projects')).toBe(false);
  });

  it('重复注册同 ns 同 id 为覆盖语义（页面热更新场景安全）', () => {
    viewRegistry.register([tasksTableView], 'tasks');
    viewRegistry.register([{ ...tasksTableView, component: C }], 'tasks');
    expect(viewRegistry.get('table', 'tasks')?.component).toBe(C);
  });
});
