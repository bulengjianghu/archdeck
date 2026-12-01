/**
 * 对话会话的值与转移（DA-1、DA-2、DA-11，DL-12；设计 dialogue-layers 的「会话的值与转移」）：一个值 DialogueState——转录（每条带当时的锚点）、
 * 锚点、视角、运行状态、排队的输入、草稿、模式与状态锁；只经纯转移函数 dialogueTransition 改变（换锚点时问「锚点」是否真的变了）。
 * 不发请求、不订阅推送、不派生显示数据。
 */
import {
  isTurnRecord,
  reviveBlock,
  type DiagramCheck,
  type AgentBlock,
  type AgentProfile,
  type Anchor,
  type ChangeRef,
  type DialogueMode,
  type TranscriptRecord,
  type TurnRecord,
} from '@/model'
import type { ProposalOutcome } from '../edit/commands/changes'
import { sameAnchor } from './anchor'

export interface ImageAttachment {
  name: string
  type: string
  /** data: URL（只在内存；发送时交给开发服务器落到临时目录） */
  dataUrl: string
}

export interface DialogueInput {
  text: string
  mode: DialogueMode
  images: ImageAttachment[]
  /** DL-98：随这句发给 AI 的人的改动（草图里发送那一刻的本回合；撤回的标 withdrawn）；消息气泡显示「附：你改了 N 处 · …」 */
  attachments?: ChangeRef[]
}

/** 重讲的结果（DL-8）：落了（题解与讲法要求已写、依据已盖）或被拒（原因） */
export type RenarrateOutcome = { applied: true; path: string; notes: string[] } | { applied: false; reasons: string[] }

/** DL-67：只写了设计记录、没有草图改动的一轮 */
export interface RecordOnlyOutcome {
  kind: 'record'
  record: TurnRecord
}

/** 一轮的结果：重讲（DL-8）、草图里的提议（DA-8，可带写设计记录的结果）或只写了设计记录（DL-67） */
export type TurnOutcome = RenarrateOutcome | ProposalOutcome | RecordOnlyOutcome

/**
 * DL-67：草图里一轮的结果 = 页面应用草图操作的提议卡结果 + 接入层写设计记录的结果（随「说完」来的 `{ record }`）；
 * 只有记录时为只含记录的结果，都没有时为空
 */
export function mergeRecord(proposal: ProposalOutcome | undefined, server: unknown): ProposalOutcome | RecordOnlyOutcome | undefined {
  const raw = server && typeof server === 'object' ? (server as { record?: unknown }).record : undefined
  const record = isTurnRecord(raw) ? raw : undefined
  if (proposal) return record ? { ...proposal, record } : proposal
  return record ? { kind: 'record', record } : undefined
}
export type { ProposalOutcome, TranscriptRecord }

export type DialogueEntry =
  | {
      id: string
      role: 'user'
      anchor: Anchor
      input: DialogueInput
      /** DL-51、DA-22：从设计目录恢复的一轮的提问（折叠时不算本次打开后说的） */ restored?: true
    }
  | {
      id: string
      role: 'agent'
      anchor: Anchor
      turn: string
      text: string
      blocks: AgentBlock[]
      outcome?: TurnOutcome
      /** DL-41：机制图块到达那一刻的检查结果（按块的下标）；之后草图再改不重判 */
      diagrams?: Record<number, DiagramCheck>
      /** DL-51：从设计目录恢复的一轮（提议卡只看不撤回，撤回看「改动」页签） */
      restored?: true
      /** DL-59：这一轮实际用的模型与推理强度（接入层报的；继承本机的强度为空） */
      agent?: AgentProfile
      /** DL-91：从设计目录恢复的一轮落盘的时间（检查单判断交接是否已写进记录） */
      at?: string
    }
  | { id: string; role: 'error'; anchor: Anchor; turn: string; message: string }
  | { id: string; role: 'stopped'; anchor: Anchor; turn: string; reason: 'stopped' | 'timeout' }

export type DialogueRun = { status: 'idle' } | { status: 'running'; turn: string; live: string; mode: DialogueMode }

/** 画布的种类（对话的锚点随它切换）：两个视角与草图画布；回放是交互视角（LY-6） */
export type CanvasPerspective = 'structure' | 'interaction' | 'sketch'

export interface DialogueState {
  transcript: DialogueEntry[]
  anchor: Anchor
  perspective: CanvasPerspective
  run: DialogueRun
  queue: DialogueInput[]
  draft: string
  mode: DialogueMode
  /** 编号来源（转录条目与轮次的 ID） */
  seq: number
  /** 对话会话的编号（一个页面一个，协调者创建时给）：轮次 = 会话-序号，多个页面的推送不串 */
  session: string
  /** DL-34：设计已认可 / 已实现 / 已放弃时草图里不能「改」，只能问（原因一句，对话标签显示） */
  lock?: string
  /** DL-102（ADR-0092）：主语芯片的 ✕——下一句不带主语（锚点按「无」发）；发出或主语换了即复原 */
  unanchored?: boolean
  /** DL-103（ADR-0092）：「新对话」收起的旧对话（新的在前）；从对话头的下拉里找回 */
  threads?: DialogueThread[]
}

/** DL-103：一条收起的对话——转录原样留着，标题取第一问的首句 */
export interface DialogueThread {
  id: string
  title: string
  transcript: DialogueEntry[]
}

/** 推送来的 agent 事件（接入层 agentProcess 的 DialogueEvent） */
export type AgentPush =
  | { turn: string; type: 'text'; text: string }
  | { turn: string; type: 'done'; blocks: AgentBlock[]; outcome?: TurnOutcome; diagrams?: Record<number, DiagramCheck>; agent?: AgentProfile }
  | { turn: string; type: 'error'; message: string }
  | { turn: string; type: 'stopped'; reason: 'stopped' | 'timeout' }

/** DL-51：落盘的各轮 → 转录（每轮一对：提问 + 回答 / 错误 / 停止，各自带当时的锚点；「改」一轮补记了提议卡结果的带上）；diagrams 给出回答里机制图的检查（恢复那一刻判一次） */
export function transcriptEntries(
  records: readonly TranscriptRecord[],
  diagrams: (blocks: readonly AgentBlock[]) => Record<number, DiagramCheck> = () => ({}),
): DialogueEntry[] {
  const out: DialogueEntry[] = []
  records.forEach((r, k) => {
    const anchor = r.request.anchor
    out.push({ id: `r${k}u`, role: 'user', anchor, input: { text: r.request.text, mode: r.request.mode, images: r.request.images ?? [] }, restored: true })
    const res = r.result
    if (res.type === 'done') {
      // DL-74：旧读法记成 invalid 的问答卡按今天的读法再读一次
      const blocks = res.blocks.map(reviveBlock)
      const checked = diagrams(blocks)
      // DL-67：提议卡结果（页面补记的）与写设计记录的结果（接入层随「说完」落的）并起来
      const outcome = r.outcome ? mergeRecord(r.outcome, r.outcome.record ?? res.outcome) : mergeRecord(undefined, res.outcome)
      out.push({
        id: `r${k}a`,
        role: 'agent',
        anchor,
        turn: r.turn,
        text: '',
        blocks,
        restored: true,
        ...(r.at ? { at: r.at } : {}),
        ...(outcome ? { outcome } : {}),
        ...(res.agent ? { agent: res.agent } : {}),
        ...(Object.keys(checked).length ? { diagrams: checked } : {}),
      })
    } else if (res.type === 'error') out.push({ id: `r${k}e`, role: 'error', anchor, turn: r.turn, message: res.message })
    else out.push({ id: `r${k}s`, role: 'stopped', anchor, turn: r.turn, reason: res.reason })
  })
  return out
}

export type DialogueAction =
  | { type: 'send'; input: DialogueInput }
  | { type: 'stop' }
  /** DL-51：打开设计时恢复落盘的转录——只在转录为空、空闲时 */
  | { type: 'restore'; entries: DialogueEntry[] }
  | { type: 'setAnchor'; anchor: Anchor }
  | { type: 'setPerspective'; perspective: CanvasPerspective; anchor: Anchor }
  | { type: 'setDraft'; text: string }
  | { type: 'setMode'; mode: DialogueMode }
  | { type: 'setLock'; lock: string | null }
  | { type: 'event'; event: AgentPush }
  /** DL-102：这一句带不带主语（芯片 ✕ / 复原） */
  | { type: 'setUnanchored'; on: boolean }
  /** DL-103：开一条新对话（AI 回合中不行）——当前的收进 threads；空对话不收 */
  | { type: 'newThread' }
  /** DL-103：找回一条旧对话——与当前的对换（AI 回合中不行） */
  | { type: 'switchThread'; id: string }

/** DL-103：对话的标题——第一问的首句（最多 24 字） */
export function threadTitle(transcript: readonly DialogueEntry[]): string {
  const u = transcript.find(e => e.role === 'user')
  const t = (u?.role === 'user' ? u.input.text : '').trim().split('\n')[0]
  return t ? (t.length > 24 ? `${t.slice(0, 24)}…` : t) : '（没有提问）'
}

export const EMPTY_DIALOGUE: DialogueState = {
  transcript: [],
  anchor: { kind: 'none' },
  perspective: 'structure',
  run: { status: 'idle' },
  queue: [],
  draft: '',
  mode: 'ask',
  seq: 0,
  session: 's',
}

/**
 * DL-12：重讲只对模块（它改的是这个模块的题解）；锚点不是模块时请求按「问」发。
 * PO-10（ADR-0098，第二十八轮 L-UI）：对话只问——「改」不再是页面的模式，任何来源的「改」一律按「问」发（写草图归智能体）
 */
export const modeFor = (anchor: Anchor, mode: DialogueMode): DialogueMode => (mode === 'edit' ? 'ask' : mode === 'renarrate' && anchor.kind !== 'module' ? 'ask' : mode)

/** DL-72 修订（PO-10）：草图里只问，与锁定无关 */
export const sketchMode = (_lock: string | undefined): DialogueMode => 'ask'

const empty = (i: DialogueInput) => !i.text.trim() && !i.images.length

/** 开一轮：记下用户条目（带此刻的锚点），进入运行 */
function begin(s: DialogueState, input: DialogueInput): DialogueState {
  // DL-72：草图里「改 / 问」合一——一律按「改」发，锁定（DL-34）时按「问」发；别处照输入的模式（锁定时「改」按「问」，重讲只对模块）
  const mode = s.perspective === 'sketch' ? sketchMode(s.lock) : modeFor(s.anchor, s.lock && input.mode === 'edit' ? 'ask' : input.mode)
  const seq = s.seq + 1
  const turn = `${s.session}-t${seq}`
  // DL-102：芯片 ✕ 过的一句不带主语（草图里锚点由当前张兜底，不受影响）；发出即复原
  const anchor: Anchor = s.unanchored && s.perspective !== 'sketch' ? { kind: 'none' } : s.anchor
  const { unanchored: _u, ...rest } = s
  return {
    ...rest,
    seq,
    transcript: [
      ...s.transcript,
      { id: `u${seq}`, role: 'user', anchor, input: { ...input, mode: anchor.kind === 'none' && mode === 'renarrate' ? 'ask' : mode } },
    ],
    run: { status: 'running', turn, live: '', mode: anchor.kind === 'none' && mode === 'renarrate' ? 'ask' : mode },
  }
}

/** 一轮结束（说完、出错）后：排队的下一条接着发 */
const next = (s: DialogueState): DialogueState => {
  const idle: DialogueState = { ...s, run: { status: 'idle' } }
  if (!s.queue.length) return idle
  const [head, ...rest] = s.queue
  return begin({ ...idle, queue: rest }, head)
}

/** 停止 / 超时：这一轮什么都不落（DA-11）；排队的输入退回草稿，不自动接着发（停下来的人要先看一眼） */
function halt(s: DialogueState, turn: string, reason: 'stopped' | 'timeout'): DialogueState {
  const back = s.queue.map(q => q.text.trim()).filter(Boolean)
  return {
    ...s,
    seq: s.seq + 1,
    run: { status: 'idle' },
    queue: [],
    draft: [s.draft.trim(), ...back].filter(Boolean).join('\n'),
    transcript: [...s.transcript, { id: `x${s.seq + 1}`, role: 'stopped', anchor: s.anchor, turn, reason }],
  }
}

export function dialogueTransition(s: DialogueState, a: DialogueAction): DialogueState {
  switch (a.type) {
    case 'send': {
      if (empty(a.input)) return s
      // DL-12 排队：AI 回合中再发的进队列，这一轮说完按序接着发
      const sent = { ...s, draft: '' }
      return s.run.status === 'running' ? { ...sent, queue: [...s.queue, a.input] } : begin(sent, a.input)
    }
    case 'stop':
      return s.run.status === 'running' ? halt(s, s.run.turn, 'stopped') : s
    case 'restore':
      return s.transcript.length || s.run.status !== 'idle' || !a.entries.length ? s : { ...s, transcript: a.entries }
    case 'setAnchor': {
      // DA-2：换锚点不动转录（历史消息各自记着当时的锚点）；DL-102：主语换了芯片复原
      if (sameAnchor(s.anchor, a.anchor)) return s
      const { unanchored: _u, ...rest } = s
      return { ...rest, anchor: a.anchor }
    }
    case 'setUnanchored': {
      if (!!s.unanchored === a.on) return s
      const { unanchored: _u, ...rest } = s
      return a.on ? { ...rest, unanchored: true } : rest
    }
    case 'newThread': {
      if (s.run.status === 'running' || !s.transcript.length) return s
      const thread: DialogueThread = { id: `th${s.seq + 1}`, title: threadTitle(s.transcript), transcript: s.transcript }
      return { ...s, seq: s.seq + 1, transcript: [], queue: [], threads: [thread, ...(s.threads ?? [])] }
    }
    case 'switchThread': {
      const list = s.threads ?? []
      const at = list.findIndex(t => t.id === a.id)
      if (s.run.status === 'running' || at < 0) return s
      const rest = list.filter((_, k) => k !== at)
      const back: DialogueThread[] = s.transcript.length ? [{ id: `th${s.seq + 1}`, title: threadTitle(s.transcript), transcript: s.transcript }] : []
      return { ...s, seq: s.seq + 1, transcript: list[at].transcript, threads: [...back, ...rest] }
    }
    case 'setPerspective': {
      // DL-12：换视角只换锚点（回放中锚点随选中的步骤），转录、运行中的一轮与队列都不动
      if (s.perspective === a.perspective && sameAnchor(s.anchor, a.anchor)) return s
      // DL-72：草图里的模式只由锁定决定；离开草图时「改」回到「问」（改只在草图里，重讲只在当前版本上）
      const mode = a.perspective === 'sketch' ? sketchMode(s.lock) : s.mode === 'edit' ? 'ask' : s.mode
      return { ...s, perspective: a.perspective, anchor: a.anchor, mode }
    }
    case 'setDraft':
      return s.draft === a.text ? s : { ...s, draft: a.text }
    case 'setMode': {
      // DL-72：草图里没有模式切换（只由锁定决定）；当前版本上只有「问 / 重讲」
      const allowed = s.perspective !== 'sketch' && a.mode !== 'edit'
      return s.mode === a.mode || !allowed ? s : { ...s, mode: a.mode }
    }
    case 'setLock': {
      // DL-34、DL-72：锁上时草图里按「问」，解锁（回到起草）后回到「改」
      const lock = a.lock ?? undefined
      if (lock === s.lock) return s
      const mode = s.perspective === 'sketch' ? sketchMode(lock) : lock && s.mode === 'edit' ? 'ask' : s.mode
      const { lock: _old, ...rest } = s
      return lock ? { ...rest, lock, mode } : { ...rest, mode }
    }
    case 'event': {
      const e = a.event
      // 停止之后迟到的事件、别的轮次的事件一律不认
      if (s.run.status !== 'running' || s.run.turn !== e.turn) return s
      const run = s.run
      if (e.type === 'text') return { ...s, run: { ...run, live: run.live + e.text } }
      if (e.type === 'stopped') return halt(s, e.turn, e.reason)
      const seq = s.seq + 1
      const entry: DialogueEntry =
        e.type === 'done'
          ? {
              id: `a${seq}`,
              role: 'agent',
              anchor: lastAnchor(s),
              turn: e.turn,
              text: run.live,
              blocks: e.blocks,
              ...(e.outcome ? { outcome: e.outcome } : {}),
              ...(e.diagrams && Object.keys(e.diagrams).length ? { diagrams: e.diagrams } : {}),
              ...(e.agent ? { agent: e.agent } : {}),
            }
          : { id: `e${seq}`, role: 'error', anchor: lastAnchor(s), turn: e.turn, message: e.message }
      return next({ ...s, seq, transcript: [...s.transcript, entry] })
    }
  }
}

/** 回答挂在提问那一刻的锚点上（提问之后换了选中，回答仍属原锚点） */
const lastAnchor = (s: DialogueState): Anchor => [...s.transcript].reverse().find(e => e.role === 'user')?.anchor ?? s.anchor
