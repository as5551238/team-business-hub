/** 目标、项目中心、任务中心的默认视图 */
import { describe, it, expect, beforeEach } from 'vitest';
import { DEFAULT_VIEW_MODE, resolveTasksViewMode, saveTasksViewChoice, TASKS_VIEW_MODE_KEY, TASKS_VIEW_CHOSEN_KEY, LEGACY_DEFAULT_VIEW } from './defaultViews';

const VALID = ['board', 'list', 'table', 'matrix', 'timeline'];

describe('默认视图', () => {
  beforeEach(() => localStorage.clear());

  it('默认是清单', () => {
    expect(DEFAULT_VIEW_MODE).toBe('list');
    expect(LEGACY_DEFAULT_VIEW).toBe('board');
  });

  it('任务中心：本人主动选过就用选的（包括看板）', () => {
    expect(resolveTasksViewMode('board', null, VALID)).toBe('board');
    expect(resolveTasksViewMode('table', 'board', VALID)).toBe('table');
    expect(resolveTasksViewMode('list', null, VALID)).toBe('list');
  });

  it('任务中心：没有主动选过时用清单', () => {
    expect(resolveTasksViewMode(null, null, VALID)).toBe('list');
    expect(resolveTasksViewMode('', '', VALID)).toBe('list');
    expect(resolveTasksViewMode('board', null, VALID)).toBe('board');
  });

  it('任务中心：旧版本只打开过任务中心就存下了「看板」，按没有选过处理，显示清单', () => {
    expect(resolveTasksViewMode(null, 'board', VALID)).toBe('list');
  });

  it('任务中心：旧版本存的是其他视图，说明是本人选的，继续沿用', () => {
    expect(resolveTasksViewMode(null, 'table', VALID)).toBe('table');
    expect(resolveTasksViewMode(null, 'matrix', VALID)).toBe('matrix');
  });

  it('任务中心：存的内容不是有效的视图时用清单', () => {
    expect(resolveTasksViewMode('bogus', 'bogus', VALID)).toBe('list');
    expect(resolveTasksViewMode(null, 'bogus', VALID)).toBe('list');
  });

  it('主动选择视图后，新旧两个键都会记下', () => {
    saveTasksViewChoice('matrix');
    expect(localStorage.getItem(TASKS_VIEW_MODE_KEY)).toBe('matrix');
    expect(localStorage.getItem(TASKS_VIEW_CHOSEN_KEY)).toBe('matrix');
    expect(resolveTasksViewMode(localStorage.getItem(TASKS_VIEW_CHOSEN_KEY), localStorage.getItem(TASKS_VIEW_MODE_KEY), VALID)).toBe('matrix');
  });
});
