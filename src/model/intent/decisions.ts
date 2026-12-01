/**
 * 决定记录（DR-1–DR-8，agent-interface §4）：每个项目一份只追加的 `governance/decisions.jsonl`，界面认可与智能体执行同一个文件。
 * 本文件只有纯函数：读（宽进，DR-3）、编号（DR-2）、原话合法性（DR-6）、设计版本号（WR-2）。写在接入层（vite/write/decisions.ts）。
 * 换一个前端（命令行、页面）都要读同一份记录，所以在模型层。
 */
import { DECISION_ACTIONS, isDecisionRecord, type DecisionAction, type DecisionRecord } from '../contracts/agentInterface'

export const DECISIONS_FILE = 'decisions.jsonl'
/** DR-2：超过这么多字节的 said 截断，全文另存 governance/decisions/<id>.txt */
export const DECISION_LINE_LIMIT = 4096
export const SAID_MIN = 2
export const SAID_MAX = 2000

/** DR-3：读法宽进——坏行只丢自己并点名（第几行、原因）；不认识的 action 照样保留 */
export function parseDecisionLines(text: string): { records: DecisionRecord[]; warnings: string[] } {
  const records: DecisionRecord[] = []
  const warnings: string[] = []
  text.split('\n').forEach((line, i) => {
    if (!line.trim()) return
    let raw: unknown
    try {
      raw = JSON.parse(line)
    } catch {
      return void warnings.push(`决定记录第 ${i + 1} 行不是 JSON，已跳过`)
    }
    if (!isDecisionRecord(raw)) return void warnings.push(`决定记录第 ${i + 1} 行缺少 id、at、actor、action 或 result，已跳过`)
    records.push(raw)
  })
  return { records, warnings }
}

/** DR-2：`D-<UTC 时间到秒>-<6 位随机十六进制>` */
export function decisionId(now: Date, rand: () => number = Math.random): string {
  const t = now
    .toISOString()
    .slice(0, 19)
    .replace(/[-:]/g, '')
  const hex = Array.from({ length: 6 }, () => Math.floor(rand() * 16).toString(16)).join('')
  return `D-${t}Z-${hex}`
}

/** DR-6：原话合法——去首尾空白后 2–2000 字、不与命令参数原样相同（防把命令当原话） */
export function validSaid(said: string | undefined, argv: readonly string[] = []): { ok: true } | { ok: false; reason: string } {
  if (said === undefined) return { ok: false, reason: '没有带人的原话' }
  const s = said.trim()
  if (!s) return { ok: false, reason: '原话是空的' }
  const n = [...s].length
  if (n < SAID_MIN) return { ok: false, reason: `原话太短（至少 ${SAID_MIN} 个字）` }
  if (n > SAID_MAX) return { ok: false, reason: `原话太长（不超过 ${SAID_MAX} 个字）` }
  // 去掉原话自己那一次，其余参数里原样出现就是把命令当成了原话
  const k = argv.indexOf(said)
  const others = k >= 0 ? [...argv.slice(0, k), ...argv.slice(k + 1)] : argv
  if (others.some(a => a.trim() === s)) return { ok: false, reason: '原话与命令参数原样相同：只能填人在对话里说的话' }
  return { ok: true }
}

export const isKnownAction = (a: string): a is DecisionAction => (DECISION_ACTIONS as readonly string[]).includes(a)

/** WR-2：设计当前的版本号——这个设计的决定记录里 result.version 的最大值；没有为 0 */
export function designVersion(records: readonly DecisionRecord[], design: string): number {
  let v = 0
  for (const r of records) if (r.design === design && typeof r.result.version === 'number' && r.result.version > v) v = r.result.version
  return v
}

/** 设计的决定记录，新的在前（design status、设计页） */
export const designDecisions = (records: readonly DecisionRecord[], design: string): DecisionRecord[] =>
  records.filter(r => r.design === design).reverse()

/** 最后一条 design.accept 之后没有 design.withdraw（T6 第 5 步：智能体据它知道已经认可） */
export function lastAccept(records: readonly DecisionRecord[], design: string): DecisionRecord | null {
  let hit: DecisionRecord | null = null
  for (const r of records) {
    if (r.design !== design || r.result.outcome === 'rejected') continue
    if (r.action === 'design.accept') hit = r
    else if (r.action === 'design.withdraw') hit = null
  }
  return hit
}
