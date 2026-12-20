import React, { createContext, useContext, useReducer, useEffect, useCallback, useRef, useState, useMemo, useSyncExternalStore, type ReactNode } from 'react';
import type { AppState } from '@/types';
import { getSupabaseClient, initSupabase, resetSupabase } from '@/supabase/client';
import type { ConnectionMode, SupabaseConfig, Action } from './types';
import { SUPABASE_CONFIG_KEY, ensureAppStateDefaults } from './types';
import { replayFailedWrites } from './supabase';

// Timeout wrapper for fetch operations — prevents infinite "连接中..." when Supabase is down
function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  return Promise.race([
    promise,
    new Promise<never>((_, reject) => setTimeout(() => reject(new Error(`${label} 超时(${ms / 1000}s)`)), ms)),
  ]);
}
import { toCamel } from './types';
import { reducer, hasPermission } from './reducer';
import { pushUndo, popUndo, popRedo, canUndo, canRedo, getUndoLabel, getRedoLabel, clearUndoStack } from './undo';
import { loadLocalState, saveLocalStateImmediate, fetchAllFromSupabase, supabaseUpsert, setOnWriteError, setCurrentTeamId } from './supabase';
import { setRLSContext } from '@/supabase/client';
import { isSupplierShareAddress } from '@/lib/qualityShare';
import { defaultCloudConfig } from '@/lib/cloudConfig';
import { CURRENT_USER_KEY } from './types';
import { generateAllData } from '@/data/dataGenerator';
import { syncTeamData, teamCloudOn } from '@/lib/assistant/teamCloud';
import { pullPrefs } from '@/lib/assistant/prefsCloud';
import { startSyncPings, keepRecentTimes, isPingBurst, pingKey, PING_FETCH_COALESCE_MS, PING_BURST_COOLDOWN_MS, isSyncLive, recordSyncPoll, nextPollAction, QUICK_POLL_TABLES, type SyncPing, type SyncPingEventType } from '@/lib/syncPings';
import { loadTicket, refreshSyncKey } from '@/lib/appTicket';

// --- Split Context Pattern ---
// StateContext: only changes when state changes (consumed by components needing data)
// ActionsContext: stable reference, never changes due to state updates (dispatch, methods)
export interface ActionsContextType {
  dispatch: React.Dispatch<Action>;
  connectSupabase: (url: string, anonKey: string) => Promise<boolean>;
  disconnectSupabase: () => void;
  initializeSupabaseData: () => Promise<boolean>;
  connectionMode: ConnectionMode;
  connectionError: string | null;
  stateRef: React.RefObject<AppState>;
  undoInfo: { canUndo: boolean; canRedo: boolean; undoLabel: string | null; redoLabel: string | null };
}

const StateContext = createContext<AppState | null>(null);
const ActionsContext = createContext<ActionsContextType | null>(null);

import { setAsyncDispatch } from '@/store/shared';
import { setCollabDispatch } from '@/lib/collab';
import { trackBehavior, setBehaviorUserId } from '@/store/behaviorTracking';

// Module-level dispatch bridge for collab operations (set by StoreProvider)
let _collabDispatch: ((action: any) => void) | null = null;
export function collabDispatch(action: any) { _collabDispatch?.(action); }

// Store context approach (stable and proven)
export function StoreProvider({ children }: { children: ReactNode }) {
  const [state, dispatch] = useReducer(reducer, null, loadLocalState);
  const [connectionMode, setConnectionMode] = useReducer((_: ConnectionMode, v: ConnectionMode) => v, 'local' as ConnectionMode);
  const [connectionError, setConnectionError] = useState<string | null>(null);
  const realtimeChannels = useRef<any[]>([]);
  const debounceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const offlineWriteCountRef = useRef(0);

  const [undoCounter, setUndoCounter] = useState(0);

  // P3#9 fix: Realtime dedup — shared lastWriteAt map accessible to trackedDispatch
  const lastWriteAtRef = useRef<Record<string, number>>({});
  const ACTION_TO_TABLE: Record<string, string> = {
    ADD_GOAL: 'goals', UPDATE_GOAL: 'goals', DELETE_GOAL: 'goals',
    ADD_PROJECT: 'projects', UPDATE_PROJECT: 'projects', DELETE_PROJECT: 'projects',
    ADD_TASK: 'tasks', UPDATE_TASK: 'tasks', DELETE_TASK: 'tasks',
    ADD_NOTIFICATION: 'notifications', UPDATE_NOTIFICATION: 'notifications', DELETE_NOTIFICATION: 'notifications',
    ADD_MEMBER: 'members', UPDATE_MEMBER: 'members', DELETE_MEMBER: 'members',
    ADD_COMMENT: 'comments', UPDATE_COMMENT: 'comments', DELETE_COMMENT: 'comments',
  };
  const ACTION_TO_EVENT: Record<string, string> = {
    ADD_GOAL: 'INSERT', ADD_PROJECT: 'INSERT', ADD_TASK: 'INSERT',
    ADD_NOTIFICATION: 'INSERT', ADD_MEMBER: 'INSERT', ADD_COMMENT: 'INSERT',
    UPDATE_GOAL: 'UPDATE', UPDATE_PROJECT: 'UPDATE', UPDATE_TASK: 'UPDATE',
    UPDATE_NOTIFICATION: 'UPDATE', UPDATE_MEMBER: 'UPDATE', UPDATE_COMMENT: 'UPDATE',
    DELETE_GOAL: 'DELETE', DELETE_PROJECT: 'DELETE', DELETE_TASK: 'DELETE',
    DELETE_NOTIFICATION: 'DELETE', DELETE_MEMBER: 'DELETE', DELETE_COMMENT: 'DELETE',
  };

  // Dispatch proxy that tracks offline writes for Layout.tsx badge + undo/redo
  const trackedDispatch = useCallback((action: any) => {
    // Handle undo/redo special actions
    if (action.type === 'UNDO') {
      const inverseAction = popUndo();
      if (inverseAction) { dispatch(inverseAction); setUndoCounter(c => c + 1); notifySelectorListeners(); }
      return;
    }
    if (action.type === 'REDO') {
      const redoAction = popRedo();
      if (redoAction) { dispatch(redoAction); setUndoCounter(c => c + 1); notifySelectorListeners(); }
      return;
    }
    dispatch(action);
    // P0: 行为事件采集（fire-and-forget，不阻塞主流程）
    trackBehavior(action);
    // Notify selector subscribers of state change
    notifySelectorListeners();
    // Track for undo — P3#29 fix: only increment counter when action was actually undoable
    if (action.type) { const pushed = pushUndo(action); if (pushed) setUndoCounter(c => c + 1); }
    // P3#9 fix: record lastWriteAt for Realtime dedup
    if (action.type && typeof action.type === 'string' && (action.type.startsWith('ADD_') || action.type.startsWith('UPDATE_') || action.type.startsWith('DELETE_'))) {
      const table = ACTION_TO_TABLE[action.type];
      const evtType = ACTION_TO_EVENT[action.type];
      if (table && evtType) {
        const writeKey = `${table}:${evtType}`;
        lastWriteAtRef.current[writeKey] = Date.now();
      }
    }
    // Track offline writes
    if (action.type && action.type !== 'MERGE_STATE' && action.type !== 'SET_STATE' && action.type !== 'MARK_NOTIFICATION_READ' && action.type !== 'MARK_ALL_NOTIFICATIONS_READ') {
      try {
        if (localStorage.getItem('tbh-went-offline-at')) {
          offlineWriteCountRef.current++;
          localStorage.setItem('tbh-offline-writes', String(offlineWriteCountRef.current));
        }
      } catch {}
    }
  }, []);

  // Wire up write-error notification (STA-01) + SYNC-03 throttle:
  // identical messages are deduplicated within 60s so one persistent failure mode
  // cannot flood the notification center (historical infinite-loop root cause).
  const lastErrNoticeRef = useRef<{ msg: string; at: number }>({ msg: '', at: 0 });
  useEffect(() => {
    setOnWriteError((msg: string) => {
      const now = Date.now();
      if (lastErrNoticeRef.current.msg === msg && now - lastErrNoticeRef.current.at < 60000) return;
      lastErrNoticeRef.current = { msg, at: now };
      dispatch({ type: 'ADD_NOTIFICATION', payload: { id: `err-${Date.now()}`, type: 'error', title: '同步失败', message: msg, relatedId: '', relatedType: 'note', memberId: '', read: false, createdAt: new Date().toISOString() } });
    });
    return () => { setOnWriteError(() => {}); };
  }, [dispatch]);

  // Bridge collab dispatch (used by collab.ts + ai_action pipeline)
  useEffect(() => {
    _collabDispatch = trackedDispatch;
    setAsyncDispatch(trackedDispatch);
    setCollabDispatch(trackedDispatch);
    return () => { _collabDispatch = null; setAsyncDispatch(() => {}); setCollabDispatch(() => {}); };
  }, [trackedDispatch]);

  useEffect(() => {
    if (debounceTimerRef.current) clearTimeout(debounceTimerRef.current);
    const doSave = () => {
      if ('requestIdleCallback' in window) {
        requestIdleCallback(() => saveLocalStateImmediate(stateRef.current));
      } else {
        saveLocalStateImmediate(stateRef.current);
      }
    };
    debounceTimerRef.current = setTimeout(doSave, 2000);
    return () => {
      if (debounceTimerRef.current) {
        clearTimeout(debounceTimerRef.current);
        debounceTimerRef.current = null;
        saveLocalStateImmediate(stateRef.current);
      }
    };
  }, [state]);

  // Ensure localStorage is saved before page unload/refresh
  useEffect(() => {
    const handler = () => { saveLocalStateImmediate(stateRef.current); };
    window.addEventListener('beforeunload', handler);
    return () => window.removeEventListener('beforeunload', handler);
  }, []);

  // No separate immediate-save effect: the 2s debounce above already handles persistence.
  // The old per-render localStorage write was removed — it caused I/O blocking on every render.

  useEffect(() => {
    // 供应商打开链接时（地址是 #/q/随机串），这台设备不属于团队：不连接云端，也不把团队数据下载到这台设备上
    if (isSupplierShareAddress(window.location.hash)) return;
    try {
      const configStr = localStorage.getItem(SUPABASE_CONFIG_KEY);
      if (configStr) {
        const config: SupabaseConfig = JSON.parse(configStr);
        if (config.url && config.anonKey) doConnect(config.url, config.anonKey);
      } else {
        const { url: defaultUrl, anonKey: defaultKey } = defaultCloudConfig();
        doConnect(defaultUrl, defaultKey);
      }
    } catch (e) {
      console.error('[StoreProvider] failed to load Supabase config:', e);
    }
    return () => { connectSeqRef.current++; cleanupRealtime(); };
  }, []);

  const connectSeqRef = useRef(0);
  const doConnect = useCallback(async (url: string, anonKey: string): Promise<boolean> => {
    const mySeq = ++connectSeqRef.current;
    setConnectionMode('loading');
    setConnectionError(null);
    try {
      cleanupRealtime();
      initSupabase(url, anonKey);
      // BUG FIX: Set teamId BEFORE fetching data to prevent empty queries with '__default__'
      const preTeamId = (() => { try { return localStorage.getItem('tbh-current-team'); } catch { return null; } })();
      if (preTeamId) setCurrentTeamId(preTeamId);
      const data = await withTimeout(fetchAllFromSupabase(), 15000, '数据加载');
      if (connectSeqRef.current !== mySeq) return false;
      if (data) {
        // Set current team from localStorage or data
        const savedTeamId = preTeamId;
        const teamId = savedTeamId || data.currentTeamId || null;
        if (teamId && teamId !== preTeamId) setCurrentTeamId(teamId);
        // Set RLS context for subsequent queries
        const savedUserId = (() => { try { return localStorage.getItem(CURRENT_USER_KEY); } catch { return null; } })();
        if (teamId && savedUserId) setRLSContext(teamId, savedUserId);
        if (data.currentTeamId && !savedTeamId) {
          try { localStorage.setItem('tbh-current-team', data.currentTeamId); } catch {}
        }
        data.currentTeamId = teamId;
        const curView = stateRef.current?.viewingMemberId || null;
        const localTags = Array.isArray(stateRef.current?.tags) ? stateRef.current.tags : [];
        const remoteTagIds = new Set(data.tags.map((t: any) => t.id));
        const unsyncedTags = localTags.filter(t => !remoteTagIds.has(t.id));
        if (unsyncedTags.length > 0) {
          for (const tag of unsyncedTags) { await supabaseUpsert('tags', tag); }
          data.tags = [...data.tags, ...unsyncedTags];
        }
        // Preserve local-only data + merge with remote
        const curUser = stateRef.current?.currentUser || null;
        const localBookmarks = stateRef.current?.bookmarks || [];
        const localSavedViews = stateRef.current?.savedViews || [];
        // Merge: keep local items not in remote (created offline), plus all remote items
        const remoteBmIds = new Set((data.bookmarks || []).map((b: any) => b.id));
        const remoteSvIds = new Set((data.savedViews || []).map((v: any) => v.id));
        const mergedBookmarks = [...(data.bookmarks || []), ...localBookmarks.filter((b: any) => !remoteBmIds.has(b.id))];
        const mergedSavedViews = [...(data.savedViews || []), ...localSavedViews.filter((v: any) => !remoteSvIds.has(v.id))];
        const dbUser = curUser ? data.members.find((m: any) => m.id === curUser.id) || null : null;
        // Fallback: try to find currentUser from localStorage key even if stateRef hasn't updated yet
        const dbMembers = data.members;
        let resolvedUser = dbUser || curUser;
        if (!resolvedUser) {
          try {
            const savedId = localStorage.getItem(CURRENT_USER_KEY);
            if (savedId) resolvedUser = dbMembers.find((m: any) => m.id === savedId) || null;
          } catch {}
        }
        // Single MERGE_STATE with members already included — no second SET_STATE that would overwrite
        dispatch({ type: 'MERGE_STATE', payload: { ...data, members: dbMembers, currentUser: resolvedUser, viewingMemberId: curView, bookmarks: mergedBookmarks, savedViews: mergedSavedViews } });
        // P0: 接入行为追踪的当前用户ID
        setBehaviorUserId(resolvedUser?.id || null);
        try { localStorage.setItem(SUPABASE_CONFIG_KEY, JSON.stringify({ url, anonKey })); } catch {}
        setConnectionMode('supabase');
        // setupRealtime is triggered by the useEffect on [state.currentTeamId, connectionMode]
        // Do NOT call setupRealtime() here to avoid double subscription
        return true;
      } else {
        try { localStorage.setItem(SUPABASE_CONFIG_KEY, JSON.stringify({ url, anonKey })); } catch {}
        setConnectionMode('supabase');
        // setupRealtime is triggered by the useEffect on [state.currentTeamId, connectionMode]
        return true;
      }
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : String(e);
      console.error('[doConnect] Connection failed:', msg);
      setConnectionError(msg || '连接失败');
      setConnectionMode('local');
      resetSupabase();
      return false;
    }
  }, []);

  const doInitializeData = useCallback(async (): Promise<boolean> => {
    const sb = getSupabaseClient();
    if (!sb) return false;
    try {
      setConnectionMode('loading');
      const data = generateAllData();
      // Safety: upsert first (idempotent), THEN delete stale rows not in new data.
      // This avoids data loss if upsert fails partway — old data still exists.
      // Collect upsert errors but continue; only fail if ALL upserts fail.
      let upsertErrors = 0;
      const upserts = [
        ['members', data.members],
        ['goals', data.goals],
        ['projects', data.projects],
        ['tasks', data.tasks],
        ['notifications', data.notifications],
        ['activities', data.activities],
      ] as const;
      for (const [table, rows] of upserts) {
        try {
          await supabaseUpsert(table, rows);
        } catch {
          upsertErrors++;
        }
      }
      if (upsertErrors === upserts.length) {
        throw new Error('所有数据写入失败，已中止初始化');
      }
      // Delete ancillary tables that are fully replaced (low risk)
      const ancillary = ['notes', 'schedule_events', 'templates', 'categories', 'reviews', 'item_links'];
      for (const t of ancillary) {
        try { await sb.from(t).delete().neq('id', '___never___'); } catch { /* non-critical */ }
      }
      const fresh = await fetchAllFromSupabase();
      if (fresh) {
        const curState = stateRef.current;
        const curUser = curState?.currentUser || null;
        const curView = curState?.viewingMemberId || null;
        // Preserve user-created data that may not have synced to DB yet
        const preserveKeys = ['tags', 'categories', 'templates', 'comments', 'notes', 'scheduleEvents', 'itemLinks', 'notifications', 'activities', 'reviews', 'bookmarks', 'savedViews'] as const;
        const preserved: Record<string, any> = {};
        for (const k of preserveKeys) { const local = (curState as any)?.[k]; if (local?.length) preserved[k] = local; }
        dispatch({ type: 'SET_STATE', payload: { ...fresh, currentUser: curUser, viewingMemberId: curView, ...preserved } });
      }
      setConnectionMode('supabase');
      return true;
    } catch (e: unknown) {
      setConnectionError(e instanceof Error ? e.message : '初始化失败');
      setConnectionMode('local');
      return false;
    }
  }, []);

  function setupRealtime() {
    cleanupRealtime();
    const sb = getSupabaseClient();
    if (!sb) return;

    // --- Supabase Realtime postgres_changes subscriptions ---
    // Dedup: skip events within 2s of a local write to avoid echoing our own changes (P3#9: uses shared lastWriteAtRef from trackedDispatch)
    const lastWriteAt = lastWriteAtRef.current;
    const origDispatch = dispatch;
    const dedupedDispatch = (action: Action) => {
      origDispatch(action);
      notifySelectorListeners();
    };

    const handleDbChange = (table: string, payload: any) => {
      const { eventType, new: newRow, old: oldRow } = payload;
      // Skip events caused by our own recent write (within 2s)
      const writeKey = `${table}:${eventType}`;
      if (lastWriteAt[writeKey] && Date.now() - lastWriteAt[writeKey] < 2000) return;

      if (eventType === 'INSERT' || eventType === 'UPDATE') {
        if (!newRow || !newRow.id) return;
        const camelRow = toCamel(newRow);
        dedupedDispatch({ type: 'REALTIME_UPSERT', payload: { table, item: camelRow } });
      } else if (eventType === 'DELETE') {
        const id = oldRow?.id;
        if (!id) return;
        dedupedDispatch({ type: 'REALTIME_DELETE', payload: { table, id } });
      }
    };

    const teamId = stateRef.current?.currentTeamId;
    const channelId = teamId ? `db-changes-${teamId}` : 'db-changes';
    const realtimeChannel = sb.channel(channelId)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'goals', filter: teamId ? `team_id=eq.${teamId}` : undefined }, (p) => handleDbChange('goals', p))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'projects', filter: teamId ? `team_id=eq.${teamId}` : undefined }, (p) => handleDbChange('projects', p))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'tasks', filter: teamId ? `team_id=eq.${teamId}` : undefined }, (p) => handleDbChange('tasks', p))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'members' }, (p) => handleDbChange('members', p))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'notifications' }, (p) => handleDbChange('notifications', p))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'comments', filter: teamId ? `team_id=eq.${teamId}` : undefined }, (p) => handleDbChange('comments', p))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'automation_rules', filter: teamId ? `team_id=eq.${teamId}` : undefined }, (p) => handleDbChange('automation_rules', p))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'status_flow_rules', filter: teamId ? `team_id=eq.${teamId}` : undefined }, (p) => handleDbChange('status_flow_rules', p))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'item_links', filter: teamId ? `team_id=eq.${teamId}` : undefined }, (p) => handleDbChange('item_links', p))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'tags', filter: teamId ? `team_id=eq.${teamId}` : undefined }, (p) => handleDbChange('tags', p))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'sprints', filter: teamId ? `team_id=eq.${teamId}` : undefined }, (p) => handleDbChange('sprints', p))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'knowledge', filter: teamId ? `team_id=eq.${teamId}` : undefined }, (p) => handleDbChange('knowledge', p))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'notes', filter: teamId ? `team_id=eq.${teamId}` : undefined }, (p) => handleDbChange('notes', p))
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'push_notifications' }, (p) => {
        const { new: newRow } = p;
        if (!newRow) return;
        const payload = newRow.payload;
        if (payload) {
          try {
            const data = typeof payload === 'string' ? JSON.parse(payload) : payload;
            const msg = data.message || '您有新的AI推送通知';
            window.dispatchEvent(new CustomEvent('tbh-toast', { detail: { message: msg, type: 'ai-push' } }));
          } catch {}
        }
      })
      .subscribe();

    // --- Fallback REST polling (120s) for missed Realtime events ---
    const tableKeyMap: Record<string, string> = {
      item_links: 'itemLinks', schedule_events: 'scheduleEvents', saved_views: 'savedViews',
      status_flow_rules: 'statusFlowRules', automation_rules: 'automationRules',
    };
    const allTables = ['goals', 'projects', 'tasks', 'members', 'notifications', 'activities', 'item_links', 'reviews', 'categories', 'templates', 'schedule_events', 'notes', 'comments', 'tags', 'bookmarks', 'saved_views', 'status_flow_rules', 'automation_rules', 'sprints', 'knowledge'];
    const teamScopedTables = new Set(['goals', 'projects', 'tasks', 'notifications', 'activities', 'item_links', 'comments', 'categories', 'templates', 'schedule_events', 'notes', 'reviews', 'tags', 'bookmarks', 'saved_views', 'status_flow_rules', 'automation_rules', 'sprints', 'knowledge']);
    let polling = false;
    /** 整体刷新；传入 only 时只刷新指定的表（通道不畅通时的快速刷新） */
    const fallbackPoll = async (only?: readonly string[]): Promise<boolean> => {
      if (polling || document.visibilityState === 'hidden') return true;
      polling = true;
      try {
        const teamId = stateRef.current?.currentTeamId;
        // Also fetch team_members to filter members by team (P2#20 fix)
        const queries = (only ?? allTables).map(table => {
          let query: any;
          if (table === 'members') {
            query = sb.from(table).select('*').eq('status', 'active');
          } else {
            query = sb.from(table).select('*');
          }
          // P3#1 fix: scope team-scoped tables by currentTeamId
          if (teamId && teamScopedTables.has(table)) {
            query = query.eq('team_id', teamId);
          }
          return query.then(({ data, error }: { data: any; error: any }) => {
            if (error) throw error;
            const key = tableKeyMap[table] || table;
            return { key, data: Array.isArray(data) ? data.map(toCamel) : [] };
          });
        });
        // 成员表的筛选要用团队成员关系：整体刷新，或指定刷新成员表时才附带查询
        if (!only || only.includes('members')) queries.push(
          sb.from('team_members').select('*').then(({ data, error }: { data: any; error: any }) => {
            if (error) throw error;
            return { key: '__team_members', data: Array.isArray(data) ? data.map(toCamel) : [] };
          })
        );
        const results = await Promise.allSettled(queries);
        const payload: Record<string, any> = {};
        let successCount = 0;
        let teamMemberLinks: any[] = [];
        results.forEach(r => {
          if (r.status === 'fulfilled') {
            if (r.value.key === '__team_members') {
              teamMemberLinks = r.value.data;
            } else {
              payload[r.value.key] = r.value.data;
              successCount++;
            }
          }
        });
        // Bug#7: skip dispatch if all requests failed — preserve local data
        if (successCount === 0) {
          console.warn('[fallbackPoll] all table fetches failed, skipping merge to preserve local data');
          if (!only) recordSyncPoll(false);
          return false;
        }
        // P2#20 fix: filter members by team using team_members links
        if (payload.members && teamMemberLinks.length > 0 && teamId) {
          const memberIdsInTeam = new Set(teamMemberLinks.filter((tm: any) => tm.teamId === teamId).map((tm: any) => tm.memberId));
          payload.members = payload.members.filter((m: any) => memberIdsInTeam.has(m.id) || m.teamId === teamId);
        }
        dispatch({ type: 'MERGE_STATE', payload });
        notifySelectorListeners();
        try { if (bc) bc.postMessage({ type: 'MERGE_STATE', payload }); } catch {}
        // 只有整体刷新的结果才用来判断通道是否畅通
        if (!only) recordSyncPoll(true);
        return true;
      } catch (e) {
        console.error('[fallbackPoll] data sync failed:', e);
        if (!only) recordSyncPoll(false);
        return false;
      } finally {
        polling = false;
      }
    };

    // --- 数据变更通知：不依赖「数据变更订阅」的通知方式（见 src/lib/syncPings.ts） ---
    // 2026-12-16 上午 9 点起，云端的权限策略只认可靠的身份凭证，上面的「数据变更订阅」收不到同事的变化。
    // 同事的设备保存数据之后，在团队的通知通道里广播「哪张表的哪一条数据变了」；这里收到通知后按编号读取最新的一条，合并进本地状态。
    // 通道名称由团队密钥组成，密钥保存在本机的通行凭证里；这台设备退出登录后停止监听，重新登录后自动恢复。
    let pingsLive = true;
    let stopPings: (() => void) | null = null;
    let listeningKey: string | null = null;
    /** 最近 2 秒内收到的通知的时间 */
    let recentPings: number[] = [];
    /** 等待从云端读取的变更：同一张表同一条数据只留一条 */
    const pendingReads = new Map<string, { table: string; id: string; firstAt: number }>();
    let readTimer: ReturnType<typeof setTimeout> | null = null;
    /** 改为一次整体刷新之后，到这个时间之前收到的通知不再逐条处理 */
    let burstUntil = 0;
    let burstTimer: ReturnType<typeof setTimeout> | null = null;
    /** 上面这段时间里又来了通知：时间到了再整体刷新一次 */
    let refreshAfterBurst = false;

    /** 只停止监听，丢弃还在等待的变更；之后可以重新启动 */
    const haltSyncPings = () => {
      if (readTimer !== null) { clearTimeout(readTimer); readTimer = null; }
      pendingReads.clear();
      const stop = stopPings;
      stopPings = null;
      listeningKey = null;
      try { stop?.(); } catch {}
    };
    /** 断开连接或者离开这台设备的实时同步时调用 */
    const stopSyncPings = () => {
      pingsLive = false;
      if (burstTimer !== null) { clearTimeout(burstTimer); burstTimer = null; }
      haltSyncPings();
    };

    /** 这台设备 2 秒内刚写过这张表的数据：与上面「数据变更订阅」的去重规则相同，不再处理 */
    const isOwnRecentWrite = (table: string, eventType: SyncPingEventType): boolean => {
      const now = Date.now();
      // UPSERT 可能来自新增也可能来自更新，两种都看
      return (eventType === 'UPSERT' ? ['INSERT', 'UPDATE'] : [eventType]).some(type => {
        const at = lastWriteAt[`${table}:${type}`];
        return typeof at === 'number' && now - at < 2000;
      });
    };

    /** 按编号读取这一条最新的数据：读到就按「数据变更订阅」的方式合并进本地状态；云端已经没有这一条（读不到）就按删除处理 */
    const readChangedRow = async (table: string, id: string) => {
      if (!pingsLive) return;
      let data: unknown;
      let error: unknown;
      try { ({ data, error } = await sb.from(table).select('*').eq('id', id)); } catch { return; }
      if (!pingsLive) return;
      // 读取失败时保留本地数据，等下一次兜底刷新；只有云端确实没有这一条时才按删除处理
      if (error) return;
      const rows = Array.isArray(data) ? data : [];
      const row = rows[0];
      if (!row || typeof row !== 'object') {
        dedupedDispatch({ type: 'REALTIME_DELETE', payload: { table, id } });
        return;
      }
      dedupedDispatch({ type: 'REALTIME_UPSERT', payload: { table, item: toCamel(row) } });
    };

    /** 有变更在等待时，安排在最早的一条到了读取时间的时候读取 */
    const scheduleRead = () => {
      if (readTimer !== null || pendingReads.size === 0) return;
      const earliest = Math.min(...Array.from(pendingReads.values(), item => item.firstAt));
      readTimer = setTimeout(() => { readTimer = null; void readDue(); }, Math.max(0, earliest + PING_FETCH_COALESCE_MS - Date.now()));
    };
    /** 把到了读取时间的变更取出来，逐条从云端读取 */
    const readDue = async () => {
      const now = Date.now();
      const due: Array<{ table: string; id: string }> = [];
      for (const [key, item] of pendingReads) {
        if (item.firstAt + PING_FETCH_COALESCE_MS <= now) { pendingReads.delete(key); due.push(item); }
      }
      scheduleRead();
      await Promise.all(due.map(item => readChangedRow(item.table, item.id)));
    };

    /** 通知特别多：不再逐条读取，改为调用一次兜底刷新。这段时间里再来的通知，等这段时间过去后再整体刷新一次 */
    const refreshAllInstead = () => {
      burstUntil = Date.now() + PING_BURST_COOLDOWN_MS;
      // 正在进行的一次整体刷新可能没有包含这些变化
      refreshAfterBurst = polling;
      if (readTimer !== null) { clearTimeout(readTimer); readTimer = null; }
      pendingReads.clear();
      void fallbackPoll();
      if (burstTimer === null) burstTimer = setTimeout(() => {
        burstTimer = null;
        burstUntil = 0;
        recentPings = [];
        if (pingsLive && refreshAfterBurst) { refreshAfterBurst = false; void fallbackPoll(); }
      }, PING_BURST_COOLDOWN_MS);
    };

    const handleSyncPing = (ping: SyncPing) => {
      if (!pingsLive) return;
      if (isOwnRecentWrite(ping.table, ping.eventType)) return;
      const now = Date.now();
      if (now < burstUntil) { refreshAfterBurst = true; return; }
      recentPings = [...keepRecentTimes(recentPings, now), now];
      if (isPingBurst(recentPings)) { refreshAllInstead(); return; }
      const key = pingKey(ping.table, ping.id);
      if (ping.eventType === 'DELETE') {
        // 这一条正在等着读取：不用再读了
        pendingReads.delete(key);
        dedupedDispatch({ type: 'REALTIME_DELETE', payload: { table: ping.table, id: ping.id } });
        return;
      }
      // INSERT、UPDATE、UPSERT：同一条数据 500 毫秒内只读取一次
      if (!pendingReads.has(key)) pendingReads.set(key, { table: ping.table, id: ping.id, firstAt: now });
      scheduleRead();
    };

    /** 加入团队的通知通道；已经在用同一个团队密钥监听时不重复加入 */
    const beginSyncPings = (syncKey: string) => {
      if (!pingsLive || !syncKey) return;
      if (stopPings && listeningKey === syncKey) return;
      haltSyncPings();
      try {
        // 重新登录之后云端客户端会被重新创建，所以取当前的客户端
        // 通道重新连上时立刻整体刷新一次：断开期间错过的通知不会补发，靠这一次刷新补齐
        stopPings = startSyncPings(getSupabaseClient() || sb, syncKey, handleSyncPing, { onReconnected: () => { void fallbackPoll(); } });
        listeningKey = syncKey;
      } catch { stopPings = null; listeningKey = null; }
    };
    /** 按本机的通行凭证决定监听哪个团队的通知通道：退出登录（凭证被清除）后停止，重新登录后恢复 */
    // 「团队共同记忆上云」：登录到某个团队之后，从云端读取团队原则、团队 Agent 和业务闭环（登录或切换团队时各做一次）
    let lastTeamSynced: string | null = null;
    const followTeamData = () => {
      const team = teamCloudOn() ? (loadTicket()?.teamId || null) : null;
      if (team && team !== lastTeamSynced) { lastTeamSynced = team; void syncTeamData(); }
      else if (!team) lastTeamSynced = null;
    };
    /** 个人设置跟随账号：只看凭证里的团队，不受「团队共同记忆上云」开关影响（登录或切换团队时各做一次） */
    let lastPrefsTeam: string | null = null;
    const followPrefs = () => {
      const team = loadTicket()?.teamId || null;
      if (team && team !== lastPrefsTeam) { lastPrefsTeam = team; void pullPrefs(); }
      else if (!team) lastPrefsTeam = null;
    };
    const followTicket = () => {
      followTeamData();
      followPrefs();
      const syncKey = loadTicket()?.syncKey;
      if (syncKey) beginSyncPings(syncKey);
      else haltSyncPings();
    };
    const ticket = loadTicket();
    followTicket();
    // 本机的凭证不带团队（较早签发的）：也补取一次。云端会按这位成员唯一所属的团队签发，
    // 这样 12-16 权限收紧后不会因为凭证不带团队而读不到数据；同时拿回通知通道密钥，恢复同事之间的实时通知
    if (ticket && !ticket.syncKey) {
      // 这张凭证保存得比较早，里面还没有团队密钥（或者不带团队）：向云端补取一张带团队和密钥的凭证，补取到之后再启动监听
      // 云端要求密码时需要重新登录，登录时取得的凭证会带团队密钥，上面的定时检查会自动开始监听
      void refreshSyncKey()
        .then((result) => { if (result.ok) beginSyncPings(result.ticket.syncKey ?? ''); })
        .catch(() => { /* 补取不到就先不监听：重新登录时取得的凭证会带团队密钥 */ });
    }
    const ticketWatch = window.setInterval(followTicket, 3000);

    // BroadcastChannel for cross-tab instant sync
    let bc: BroadcastChannel | null = null;
    try { bc = new BroadcastChannel('tbh-sync'); } catch {}
    const onBcMessage = (e: MessageEvent) => {
      if (e.data && e.data.type === 'MERGE_STATE' && e.data.payload) {
        // P2#3 fix: reject cross-team data contamination
        if (e.data.payload.currentTeamId && e.data.payload.currentTeamId !== stateRef.current?.currentTeamId) return;
        dispatch({ type: 'MERGE_STATE', payload: e.data.payload });
        notifySelectorListeners();
      }
    };
    if (bc) bc.addEventListener('message', onBcMessage);

    // Initial full fetch
    fallbackPoll();

    // 兜底刷新：通道畅通时每 120 秒整体刷新一次（与原来相同）；
    // 通道不畅通时（没有加入通道、通道断开、最近一次发送失败或刷新失败），每 30 秒先刷新最常用的几张表，
    // 让同事的修改最多 30 秒就能看到。通道是否畅通按「通道订阅状态 + 最近一次轮询是否成功」判断。
    // 上面已经做过一次初始刷新：从现在开始计时，避免打开页面后 5 秒又整体刷新一次
    let lastFullAt = Date.now();
    let lastQuickAt = Date.now();
    const pollTick = () => {
      const now = Date.now();
      const action = nextPollAction(now, lastFullAt, lastQuickAt, isSyncLive());
      if (action === 'full') { lastFullAt = now; void fallbackPoll(); }
      else if (action === 'quick') { lastQuickAt = now; void fallbackPoll(QUICK_POLL_TABLES); }
    };
    const fallbackTimer = window.setInterval(pollTick, 5000);

    // Visibility change: immediate poll when tab becomes visible
    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') fallbackPoll();
    };
    document.addEventListener('visibilitychange', onVisibilityChange);

    // Offline/online detection
    let reconnectFailures = 0;
    const onOffline = () => { setConnectionMode('offline'); reconnectFailures = 0; offlineWriteCountRef.current = 0; try { localStorage.setItem('tbh-went-offline-at', String(Date.now())); localStorage.setItem('tbh-offline-writes', '0'); } catch {} };
    const onOnline = () => {
      const delay = Math.min(100 * Math.pow(2, reconnectFailures), 5000);
      setTimeout(async () => {
        // P2#12 fix: use actual return value instead of always-true .then(()=>true)
        const success = await fallbackPoll().catch(() => false);
        if (success) {
          reconnectFailures = 0;
          offlineWriteCountRef.current = 0;
          setConnectionMode('supabase');
          try { localStorage.removeItem('tbh-offline-writes'); replayFailedWrites(); } catch {}
        } else { reconnectFailures++; }
      }, delay);
    };
    window.addEventListener('offline', onOffline);
    window.addEventListener('online', onOnline);

    // Store all cleanup references
    if (bc) (bc as any)._onMessage = onBcMessage;
    realtimeChannels.current = [realtimeChannel, { clear: () => window.clearInterval(fallbackTimer) } as any, onVisibilityChange, onOffline, onOnline, ...(bc ? [bc] : []), { unsubscribe: stopSyncPings }, { clear: () => window.clearInterval(ticketWatch) } as any];
  }

  function cleanupRealtime() {
    realtimeChannels.current.forEach(item => {
      if (typeof item === 'number') window.clearInterval(item);
      else if (typeof item === 'function') {
        document.removeEventListener('visibilitychange', item);
        window.removeEventListener('offline', item);
        window.removeEventListener('online', item);
      }
      else if (item instanceof BroadcastChannel) {
        if ((item as any)._onMessage) item.removeEventListener('message', (item as any)._onMessage);
        item.close();
      }
      else if (item && typeof (item as any).unsubscribe === 'function') {
        // Supabase Realtime channel
        try { (item as any).unsubscribe(); } catch {}
      }
      else if (item && typeof (item as any).clear === 'function') {
        (item as any).clear();
      }
    });
    realtimeChannels.current = [];
  }

  const disconnect = useCallback(() => {
    cleanupRealtime();
    resetSupabase();
    clearUndoStack();
    try { localStorage.removeItem(SUPABASE_CONFIG_KEY); } catch {}
    setConnectionMode('local');
    setConnectionError(null);
  }, []);

  // State ref for selector-based subscriptions (avoids full context re-render)
  const stateRef = useRef(state);
  stateRef.current = state;

  // Re-establish Realtime subscriptions when currentTeamId changes
  // P3#34 fix: sole trigger for setupRealtime — doConnect no longer calls setupRealtime directly
  useEffect(() => {
    if (connectionMode === 'supabase' && state.currentTeamId) {
      setupRealtime();
    }
  }, [state.currentTeamId, connectionMode]);

  // Undo/redo info (derived from module-level stacks + counter)
  const undoInfo = useMemo(() => ({
    canUndo: canUndo(),
    canRedo: canRedo(),
    undoLabel: getUndoLabel(),
    redoLabel: getRedoLabel(),
  }), [undoCounter]);

  // Actions context: stable reference (does NOT include state)
  const actionsValue = useMemo<ActionsContextType>(() => ({
    dispatch: trackedDispatch, connectionMode,
    connectSupabase: doConnect, disconnectSupabase: disconnect,
    initializeSupabaseData: doInitializeData, connectionError, stateRef, undoInfo
  }), [trackedDispatch, connectionMode, doConnect, disconnect, doInitializeData, connectionError, undoInfo]);

  return (
    <StateContext.Provider value={state}>
      <ActionsContext.Provider value={actionsValue}>
        {children}
      </ActionsContext.Provider>
    </StateContext.Provider>
  );
}

/** Returns both state and actions. Use this sparingly — prefer useStoreSelector for read-only data access. */
export function useStore() {
  const state = useContext(StateContext);
  const actions = useContext(ActionsContext);
  if (!state || !actions) throw new Error('useStore must be used within StoreProvider');
  // Runtime safety: ensure critical array fields are always arrays (read-only check, no mutation)
  const safeState = (Array.isArray(state.members) && Array.isArray(state.goals) && Array.isArray(state.projects) && Array.isArray(state.tasks))
    ? state
    : ensureAppStateDefaults(state);
  return { state: safeState, ...actions };
}

/**
 * Selector-based subscription: components only re-render when the selected slice changes.
 * Uses a pub/sub pattern with useSyncExternalStore to completely avoid StateContext subscriptions.
 * Components using this hook are NOT triggered by unrelated state changes.
 * Supports shallow equality check to prevent re-renders when array/object contents haven't changed.
 *
 * Usage: const tasks = useStoreSelector(s => s.tasks);
 */
// Global listener registry for selector-based subscriptions
const selectorListeners = new Set<() => void>();
let selectorStateVersion = 0;

function subscribeToSelectors(listener: () => void): () => void {
  selectorListeners.add(listener);
  return () => selectorListeners.delete(listener);
}

function getSelectorVersion(): number {
  return selectorStateVersion;
}

// Called after every dispatch to notify selector subscribers
function notifySelectorListeners() {
  selectorStateVersion++;
  selectorListeners.forEach(l => l());
}

// Shallow equality comparison (handles Date and NaN)
function shallowEqual<T>(a: T, b: T): boolean {
  if (a === b) return true;
  // Handle NaN
  if (a !== a && b !== b) return true; // NaN check
  if (typeof a !== 'object' || a === null || typeof b !== 'object' || b === null) return false;
  // Handle Date
  if (a instanceof Date && b instanceof Date) return a.getTime() === b.getTime();
  if (Array.isArray(a) && Array.isArray(b)) {
    if (a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) { if (a[i] !== b[i] && !(a[i] !== a[i] && b[i] !== b[i])) return false; }
    return true;
  }
  const keysA = Object.keys(a as Record<string, unknown>);
  const keysB = Object.keys(b as Record<string, unknown>);
  if (keysA.length !== keysB.length) return false;
  for (const k of keysA) {
    const va = (a as Record<string, unknown>)[k];
    const vb = (b as Record<string, unknown>)[k];
    if (va !== vb && !(va !== va && vb !== vb)) return false;
  }
  return true;
}

export function useStoreSelector<T>(selector: (state: AppState) => T): T {
  const actions = useContext(ActionsContext);
  if (!actions) throw new Error('useStoreSelector must be used within StoreProvider');

  const selectorRef = useRef(selector);
  selectorRef.current = selector;
  const stateRef = actions.stateRef as React.MutableRefObject<AppState>;
  const prevRef = useRef<T | null>(null);

  const getSnapshot = useCallback((): T => {
    const s = stateRef.current;
    const safeState = (s && Array.isArray(s.members)) ? s : ensureAppStateDefaults(s || ({} as AppState));
    const result = selectorRef.current(safeState);
    // Shallow equal check: if the selected slice hasn't meaningfully changed, return previous reference
    // This prevents downstream re-renders when only unrelated state changed
    if (prevRef.current !== null && shallowEqual(result, prevRef.current)) {
      return prevRef.current;
    }
    prevRef.current = result;
    return result;
  }, [stateRef]);

  const version = useSyncExternalStore(
    subscribeToSelectors,
    getSelectorVersion,
    getSelectorVersion,
  );

  // version change triggers re-read via getSnapshot
  return getSnapshot();
}
