/**
 * 写入层的共同类型（第二十八轮 AP-5，agent-interface §2）：页面认可端点、命令行、MCP 都只经 vite/write/ 写描述。
 */
import type { Actor, WriteResult } from '../../src/model/contracts/agentInterface'

/** agent-interface §3 的写入结果（旧的 WriteResult = { file } 仍由 ./model 导出，供旧调用方） */
export type WriteDoc = WriteResult

export interface WriteCtx {
  /** model/ 根 */
  modelRoot: string
  project: string
  /** 源码根（代码事实、hints.undescribed 用）；设计的 base.commit 不取它，取描述目录所在仓库的 HEAD（headModel） */
  root: string
  actor: Actor
  /** 人的原话（DR-5） */
  said?: string
  /** 命令行参数原文（DR-6：原话不得与参数原样相同） */
  argv?: readonly string[]
  /** 界面认可写的理由 */
  reason?: string
  /** 测试注入 */
  now?: () => Date
}
