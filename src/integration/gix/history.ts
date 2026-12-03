/**
 * 履历标签的取数（A6，契约 X7 §7.4）：主语 → 路径 → GIX 的任务清单。
 * 换算是纯函数（主语是模块时取它子树里的全部归属文件，同「代码」标签的文件清单 G4；系统取全部已归属文件），
 * 取数经 gixClient（开发服务器转发），页面不直接调 GIX。
 */
import {
  GixError,
  GIX_UNCONNECTED_TEXT,
  gixClient,
  gixProjectOf,
  historyPaths,
  type GixClient,
  type GixStatus,
  type HistoryPaths,
  type HistoryTask,
} from '@/model'

/** 履历标签的一次结果 */
export type HistoryView =
  | { state: 'unconnected'; text: string }
  | { state: 'no-module'; text: string }
  | { state: 'no-files'; text: string }
  | { state: 'error'; text: string }
  | { state: 'ok'; tasks: HistoryTask[]; truncated: boolean; query: HistoryPaths; project: string }

export interface HistoryInput {
  archProject: string
  /** 主语：模块 ID；不是模块（关系、端口、场景…）为 null */
  module: string | null
  /** 模块子树的文件 */
  files: readonly string[]
  /** 源码全部文件 */
  all: Iterable<string>
}

let statusOnce: Promise<GixStatus> | null = null
/** 开发服务器的接通状态，整页只问一次（GIX_URL 在开发服务器启动时定） */
export const gixStatus = (c: GixClient = gixClient): Promise<GixStatus> =>
  (statusOnce ??= c.status().catch(() => ({ schemaVersion: 1, connected: false, url: null, projects: {} })))
/** 测试用：忘掉问过的状态 */
export const resetGixStatus = () => {
  statusOnce = null
}

export async function loadHistory(input: HistoryInput, c: GixClient = gixClient, status: () => Promise<GixStatus> = () => gixStatus(c)): Promise<HistoryView> {
  const st = await status()
  if (!st.connected) return { state: 'unconnected', text: `${GIX_UNCONNECTED_TEXT}：开发服务器没设 GIX_URL，看不到改过这个模块的任务` }
  if (!input.module) return { state: 'no-module', text: '履历跟着模块：选中一个模块，看改过它的 GIX 任务' }
  if (!input.files.length) return { state: 'no-files', text: '这个模块还没有归属的源码文件，GIX 按路径查不到任务' }
  const query = historyPaths(input.files, input.all)
  const project = gixProjectOf(st.projects, input.archProject)
  try {
    const doc = await c.history({ project, paths: query.paths, limit: 50 })
    return { state: 'ok', tasks: doc.tasks ?? [], truncated: !!doc.truncated, query, project }
  } catch (e) {
    if (e instanceof GixError && e.code === 'unconnected') return { state: 'unconnected', text: `${GIX_UNCONNECTED_TEXT}：${e.message}` }
    return { state: 'error', text: `取不到履历：${e instanceof Error ? e.message : String(e)}` }
  }
}

/** 一条任务的状态字 */
export const TASK_STATE_TEXT: Record<string, string> = { merged: '已合入', open: '进行中', closed: '已关闭' }
/** 状态字（联调 64 收尾复走 G-11）：merged 而没有合入请求的，是凭描述提交收尾的说明书任务（65 号 C-1），写「完成」不写「已合入」 */
export const taskStateText = (t: Pick<HistoryTask, 'state' | 'mr'>): string => (t.state === 'merged' && !t.mr ? '完成' : (TASK_STATE_TEXT[t.state] ?? t.state))

/** 任务来路的标签（E-8，59 §4）：合入后检查自建的任务标「合入后自建」；其余没有标签 */
export const CREATED_VIA_TEXT: Record<string, string> = { post_merge: '合入后自建' }
export const viaText = (t: Pick<HistoryTask, 'created_via'>): string | null => (t.created_via ? (CREATED_VIA_TEXT[t.created_via] ?? null) : null)

/** 偏离的一句话：「偏离 2 处（结构 1）」；没有为「无偏离」 */
export function deviationText(t: Pick<HistoryTask, 'deviations'>): string {
  const d = t.deviations
  if (!d || !d.count) return '无偏离'
  return `偏离 ${d.count} 处${d.structural ? `（结构 ${d.structural}）` : ''}`
}
