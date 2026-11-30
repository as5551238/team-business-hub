/**
 * noteVersioning — 笔记版本历史（P2-8）
 * 线上无 note_versions 表（探测确认 PGRST205）且 DDL 不可执行，
 * 版本快照走 localStorage（设备级），5 分钟节流 + 每笔记最多 10 版 + 总量 512KB 上限。
 */

const VERSIONS_KEY = 'tbh-note-versions';
const THROTTLE_MS = 5 * 60 * 1000;
const MAX_PER_NOTE = 10;
const MAX_TOTAL_BYTES = 512 * 1024;

export interface NoteVersion {
  ts: number;
  title: string;
  content: string;
}

interface VersionStore {
  [noteId: string]: NoteVersion[];
}

function readStore(): VersionStore {
  try {
    const raw = localStorage.getItem(VERSIONS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch { return {}; }
}

function writeStore(store: VersionStore) {
  try {
    let json = JSON.stringify(store);
    // 总量上限：从最旧的笔记版本开始丢弃
    while (json.length > MAX_TOTAL_BYTES) {
      const ids = Object.keys(store);
      if (ids.length === 0) break;
      // 找最早快照所在的笔记
      let oldestId = ids[0];
      let oldestTs = Infinity;
      for (const id of ids) {
        const first = store[id]?.[store[id].length - 1];
        if (first && first.ts < oldestTs) { oldestTs = first.ts; oldestId = id; }
      }
      const arr = store[oldestId];
      if (!arr || arr.length === 0) { delete store[oldestId]; } else { arr.pop(); if (arr.length === 0) delete store[oldestId]; }
      json = JSON.stringify(store);
    }
    localStorage.setItem(VERSIONS_KEY, json);
  } catch { /* full: 放弃本次写入 */ }
}

/** 保存快照（同笔记 5 分钟内不重复；内容无变化也跳过） */
export function saveNoteSnapshot(noteId: string, title: string, content: string, now = Date.now()): boolean {
  if (!noteId) return false;
  const store = readStore();
  const arr = store[noteId] || [];
  const latest = arr[0];
  if (latest) {
    if (now - latest.ts < THROTTLE_MS) return false;
    if (latest.content === content && latest.title === title) return false;
  }
  arr.unshift({ ts: now, title, content });
  store[noteId] = arr.slice(0, MAX_PER_NOTE);
  writeStore(store);
  return true;
}

export function listNoteVersions(noteId: string): NoteVersion[] {
  return (readStore()[noteId] || []).slice();
}

export function deleteNoteVersions(noteId: string) {
  const store = readStore();
  if (noteId in store) {
    delete store[noteId];
    writeStore(store);
  }
}

export function countAllVersions(): number {
  const store = readStore();
  return Object.values(store).reduce((n, arr) => n + arr.length, 0);
}
