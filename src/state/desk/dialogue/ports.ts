/**
 * 对外端口（DA-6、DA-11；设计 dialogue-layers 的「对外端口」）：对话与外界的边界——agent 传输端口与一轮请求、草图那一面，以及没注入时的空实现。
 * 不含任何实现（传输由 agent 通道同步 state/sync/agent.ts 实现，草图那一面由编辑分组给）。
 */
import {
  type AgentBlock,
  type AgentSettings,
  type Anchor,
  type ChangeRef,
  type DialogueMode,
  type RecentRound,
  type SayPurpose,
  type SayResponse,
  type SketchContext,
} from '@/model'
import type { ProposalOutcome } from '../edit/commands/changes'
import type { AgentPush, ImageAttachment } from './state'

/**
 * LY-25（W11）：发一轮时连不上架构台服务（开发服务器没在运行、端口连不上——请求根本没有到达）：传输把出错原文加上这个前缀，
 * 出错卡据此写明「服务没在运行」，不再只说「出错」。服务回了错误（HTTP 4xx / 5xx）不算。
 */
export const AGENT_UNREACHABLE = 'unreachable: '
export const isUnreachable = (message: string): boolean => message.startsWith(AGENT_UNREACHABLE)
export const unreachableDetail = (message: string): string => (isUnreachable(message) ? message.slice(AGENT_UNREACHABLE.length) : message)

/** 对话的传输端口（同步适配器 state/sync/agent.ts 实现；测试注入假的） */
export interface AgentTransport {
  turn(project: string, request: AgentTurnRequest): Promise<{ ok: true } | { ok: false; error: string }>
  stop(project: string, turn: string): Promise<void>
  /** DL-51（收尾 S3）：设计里「改」一轮的提议卡结果随转录落盘（页面应用改动块之后才有）；没有实现时不落 */
  outcome?(project: string, record: { design: string; turn: string; outcome: ProposalOutcome }): Promise<void>
  /** DL-59：各模式的模型与推理强度（与本机缺省）；没有实现或取不到时为 null，对话标签不显示 */
  settings?(): Promise<AgentSettings | null>
  /** 订阅本项目的推送；返回取消订阅 */
  subscribe(project: string, cb: (e: AgentPush) => void): () => void
}

export interface AgentTurnRequest {
  session: string
  turn: string
  mode: DialogueMode
  anchor: Anchor
  text: string
  images: ImageAttachment[]
  /** 设计里的对话随设计落盘；当前版本上不带（不落盘，DA-1） */
  design?: string
  /** 草图里：草图上下文（DL-14，波 2） */
  sketch?: SketchContext
  /** DL-69：设计里：最近几轮的摘要（页面从转录取） */
  recent?: RecentRound[]
  /** AP-74：说一说（mode 为 say）：用途、第几轮、上一轮的回应（规格 §15.2；更早的轮次不带，SY-9） */
  say?: { purpose: SayPurpose; round: number; previous: SayResponse | null }
}

/**
 * DA-6：对话在草图里的一面（编辑分组给）——在不在草图里、设计、当前张、草图上下文、把一轮的改动块应用到编辑会话（提议卡的结果）、名称。
 */
export interface DialogueSketchPort {
  active: () => boolean
  design: () => string | undefined
  mount: () => string | null
  context: () => SketchContext | null
  /** DL-98：发出一句时交出本回合人的改动（含撤回）——清掉「本回合」、返回附件；没有时为空 */
  handOff?: () => ChangeRef[]
  apply: (blocks: readonly AgentBlock[], turn: string) => ProposalOutcome | undefined
  nameOf: (id: string) => string | undefined
  /** DL-34：设计的状态锁（已认可 / 已实现 / 已放弃时的原因），没有时可改 */
  lock?: () => string | null
  /** DL-41：当前张上有没有这个模块（挂载点与它画着的框）——草图里机制图的 data-arch 按它查 */
  sheetHas?: (id: string) => boolean
  /** DL-81（R1）：一轮说完时收下这一轮的图解块（判别、盖依据、写盘；任何模式都收） */
  explainers?: (blocks: readonly AgentBlock[], turn: string) => void
}

export const NO_AGENT: AgentTransport = {
  turn: async () => ({ ok: false, error: '没有注入 agent 通道（只看描述的测试）' }),
  stop: async () => {},
  subscribe: () => () => {},
}
