import { useSyncExternalStore } from 'react';
import { getSyncHealth, subscribeSyncHealth, type SyncHealth } from './syncPings';

/** 通道健康状态变化时重新渲染（供侧栏的连接状态显示使用） */
export function useSyncHealth(): SyncHealth {
  return useSyncExternalStore(subscribeSyncHealth, getSyncHealth, getSyncHealth);
}
