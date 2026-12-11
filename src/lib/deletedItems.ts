/**
 * 判断一条事项是否已被删除（纯逻辑，不依赖其他模块）
 *
 * 任务、目标、项目采用“软删除”：删除后事项仍留在列表里，并带有 deletedAt（删除时间）。
 * 提醒、待我处理清单等在生成之前先用这里判断，已删除的事项不再出现。
 * 传入不存在的对象（null / undefined）时按“未删除”处理，调用方需要的话请另外判断事项是否存在。
 */

export function isItemDeleted(item: object | null | undefined): boolean {
  if (!item) return false;
  const deletedAt = (item as { deletedAt?: unknown }).deletedAt;
  return deletedAt !== undefined && deletedAt !== null && deletedAt !== '';
}
