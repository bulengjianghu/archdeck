/**
 * 决定记录（DR 组，ADR-0098 决策 3、G0-2；第二十八轮 L-UI DR-20–DR-22）：项目级一份 `governance/decisions.jsonl`，页面只读——
 * 经页面端点 GET /source/<P>/decisions.json（与 CLI `design status` / `readDecisions` 同源）取回，打开设计时按设计过滤。
 * 写入后由文件推送重新加载（N5），协调者在每次读描述后调 refresh。界面认可与智能体执行同一格式、同一存放位置，这里只换成人话的一行。
 */
import { computed, shallowRef } from 'vue'
import type { DecisionRecord, ModelWriter } from '../ports'
import type { SayRecord } from '@/model'

/** DR-20（议）：动作的人话名（不认识的动作原样写，DR-3 读法宽进） */
export const DECISION_ACTION_LABEL: Record<string, string> = {
  'design.accept': '设计认可',
  'deviation.accept': '认可偏差',
  'inbound.waive': '写理由放行',
  reviewed: '确认',
  allow: '例外',
  ignore: '忽略',
  own: '认可人拥有文件',
  baseline: '认可新基线',
  'explainer.renarrate': '重新讲图解',
  'explainer.write': '写图解',
  'design.new': '新建设计',
  'sketch.write': '写草图',
  'design.note': '写设计记录',
  'design.goal': '改目标',
  'design.withdraw': '回到起草',
  'design.abandon': '放弃设计',
  'design.handoff.add': '加交接项',
  'design.handoff.close': '交接项结项',
  'design.early': '提前生效',
  'design.early.revert': '撤回提前生效',
  'design.archive': '归档',
  'role.set': '定角色',
}

/** 一行人话：谁 · 何时 · 动作 · 理由或原话 · 结果 */
export interface DecisionRow {
  id: string
  action: string
  label: string
  /** 「你」（人在界面）/「智能体」（经 CLI / MCP，带名字时写名字） */
  who: string
  /** 本地时间 MM-DD HH:mm */
  when: string
  reason?: string
  said?: string
  summary: string
  outcome: DecisionRecord['result']['outcome']
  /** 人在界面上做的（认可类）还是智能体代办的（带原话） */
  byHuman: boolean
  /** DR-25、SY-7（第二十九轮 ⑩b）：认可带的说一说——最后一轮原话、理解缺口（公开）、标待定的改动 */
  say?: SayRecord
}

const pad = (n: number) => String(n).padStart(2, '0')

/** DR-21（议）：时间按本地时区写到分钟；读不出的原样 */
export function whenOf(at: string): string {
  const d = new Date(at)
  if (Number.isNaN(d.getTime())) return at
  return `${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`
}

export function decisionRow(r: DecisionRecord): DecisionRow {
  const human = r.actor.kind === 'human'
  return {
    id: r.id,
    action: r.action,
    label: DECISION_ACTION_LABEL[r.action] ?? r.action,
    who: human ? '你' : (r.actor.name ?? '智能体'),
    when: whenOf(r.at),
    ...(r.reason ? { reason: r.reason } : {}),
    ...(r.said ? { said: r.said } : {}),
    summary: r.result.summary,
    outcome: r.result.outcome,
    byHuman: human,
    ...(r.refs?.say ? { say: r.refs.say } : {}),
  }
}

/** DR-22（议）：新的在前；同一时刻按记录号 */
export const sortDecisions = (list: readonly DecisionRecord[]): DecisionRecord[] =>
  [...list].sort((a, b) => (a.at === b.at ? b.id.localeCompare(a.id) : b.at.localeCompare(a.at)))

export function createDecisions(i: { writer: ModelWriter; design: string | null }) {
  const records = shallowRef<DecisionRecord[]>([])
  const warnings = shallowRef<string[]>([])
  const error = shallowRef<string | null>(null)
  let asked = 0
  async function refresh(): Promise<void> {
    const n = ++asked
    const r = await i.writer.decisions(i.design ? { design: i.design } : {})
    if (n !== asked) return
    if (!r.ok) {
      error.value = r.error
      return
    }
    error.value = null
    records.value = sortDecisions(r.records)
    warnings.value = r.warnings
  }
  const rows = computed(() => records.value.map(decisionRow))
  return {
    design: i.design,
    records,
    warnings,
    error,
    /** 打开的设计的记录（没打开设计时为全项目），新的在前 */
    rows,
    /** 设计认可那一条（最近一次）；回到起草之后的不算 */
    accepted: computed<DecisionRow | null>(() => {
      for (const r of rows.value) {
        if (r.action === 'design.withdraw' && r.outcome === 'applied') return null
        if (r.action === 'design.accept' && r.outcome === 'applied') return r
      }
      return null
    }),
    refresh,
  }
}

export type DecisionsGroup = ReturnType<typeof createDecisions>
