/**
 * 列表批量操作（新）的纯逻辑。任务、目标、项目三个列表共用。
 * 这里不依赖界面，也不直接修改状态，只回答这几件事：
 * 这次操作影响哪些事项、确认文字怎么写、要派发哪些动作、怎样撤销、撤销之后怎样核对有没有完全恢复。
 *
 * 具体实现按职责放在 ./batchOps 目录下，这里只负责转出：
 * - types     几个文件共用的类型和称呼
 * - items     事项整理
 * - showDone  「显示已完成」的筛选和个人选择
 * - plan      各类操作的计划，以及执行时派发的动作
 * - snapshot  操作前后的记录
 * - undo      撤销与核对
 * 其他文件一律从这里引入（`@/lib/batchOps`），引入的位置和名字保持不变。
 */

// 共用的类型和称呼
export { BATCH_KIND_LABEL } from './batchOps/types';
export type { BatchKind, BatchOp, BatchStateSlice, BatchItem, TrackedTask, TrackedGoal, TrackedProject, BatchSnapshot, BatchChange } from './batchOps/types';

// 事项整理
export { batchItems, isCancelledItem, isDoneItem, resolveSelection } from './batchOps/items';

// 显示已完成
export { applyShowDoneFilter, SHOW_DONE_PREF_KEY, loadShowDonePref, saveShowDonePref } from './batchOps/showDone';
export type { ShowDoneFilterOptions } from './batchOps/showDone';

// 各类操作的计划，以及执行时派发的动作
export {
  BATCH_RESTORE_EMPTY_NOTICE, BATCH_EDIT_EMPTY_NOTICE, BATCH_STATUS_EMPTY_NOTICE, BATCH_MAX_ITEMS, BATCH_LIMIT_NOTICE, BATCH_BUSY_NOTICE, batchLimitNotice, BATCH_CHUNK_SIZE,
  planComplete, planRestore, BATCH_DELETE_HINT, planDelete, BATCH_STATUS_OPTIONS, planStatus, batchEditSummary, planEdit,
  batchMoveSummary, moveDestinations, goalCategoryOptions, planMove, encodeMoveTarget, decodeMoveTarget, applyActions, deleteActions,
} from './batchOps/plan';
export type { BatchUpdates, BatchPlanOk, BatchPlanBlocked, BatchPlan, BatchEditInput, BatchMoveTarget } from './batchOps/plan';

// 操作前后的记录
export { captureBatchSnapshot, diffBatchSnapshot, captureDeleteLinks } from './batchOps/snapshot';

// 撤销与核对
export { batchDoneMessage, finalizeBatch, undoActions, checkUndo, undoDoneMessage } from './batchOps/undo';
export type { BatchPending, BatchUndoRecord, BatchResult, UndoCheck } from './batchOps/undo';
