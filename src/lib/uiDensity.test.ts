/** 界面密度：默认紧凑，选择保存在本机，并写到页面根元素上 */
import { describe, it, expect, beforeEach } from 'vitest';
import { getUiDensity, setUiDensity, uiDensityLabel, UI_DENSITY_KEY } from './uiDensity';

describe('界面密度（2026-12-19：默认紧凑，文字和间距约小 6%）', () => {
  beforeEach(() => { localStorage.clear(); setUiDensity('compact'); });

  it('默认是紧凑；舒适的选择保存在本机，并写到页面根元素上', () => {
    expect(getUiDensity()).toBe('compact');
    expect(document.documentElement.getAttribute('data-density')).toBe('compact');
    setUiDensity('comfortable');
    expect(getUiDensity()).toBe('comfortable');
    expect(localStorage.getItem(UI_DENSITY_KEY)).toBe('comfortable');
    expect(document.documentElement.getAttribute('data-density')).toBe('comfortable');
    expect(uiDensityLabel('comfortable')).toBe('舒适（较大）');
    setUiDensity('compact');
    expect(localStorage.getItem(UI_DENSITY_KEY)).toBe('compact');
    expect(document.documentElement.getAttribute('data-density')).toBe('compact');
  });
});
