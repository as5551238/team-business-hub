/**
 * 施耐德2027 的图层现在是否显示：选了「施耐德2027」主题，并且对应的分项开关打开。
 * 界面上每个属于这些图层的地方都先用它判断，再决定要不要渲染和读取数据。
 */
import { useMemo } from 'react';
import { useThemeName } from '@/hooks/useTheme';
import { useThemeLayers, type ThemeLayerKey } from '@/lib/themeLayers';

export type Se27Layers = Record<ThemeLayerKey, boolean>;

const ALL_OFF: Se27Layers = { nav: false, band: false, growth: false, hub: false, charts: false };

export function useSe27(): Se27Layers {
  // 只读主题名：这个钩子会在很多页面里用到，不能带来额外的副作用
  const theme = useThemeName();
  const layers = useThemeLayers();
  const active = theme === 'se2027';
  return useMemo<Se27Layers>(
    () => (active ? { nav: layers.nav, band: layers.band, growth: layers.growth, hub: layers.hub, charts: layers.charts } : ALL_OFF),
    [active, layers],
  );
}
