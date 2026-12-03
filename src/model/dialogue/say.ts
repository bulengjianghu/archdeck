/**
 * 说一说（ADR-0100；02 §2.58 SY，AP-74；agent-interface §15）：页面回合 `say` 的回应结构、读法与它推出来的东西。
 * - 三项回应（覆盖 / 一致 / 升维）+ 本轮要紧的 1–2 点 + 识别出的「设计未定」（SY-6、SPEC §3.1）+ 三项都满足（done）。
 * - 回应的结构与技能 `arch-say-first` 同一份（15 交接 §3.7），所以在模型层：换一个前端（命令行、技能）照样要。
 * - 缺口分两类（S5-3）：理解缺口计数（「带缺口 N」），设计未定不计数、对应的改动标「待定」（SY-7、SY-8）。
 */
import type { Parsed } from './protocol'

/** 15 交接 §3.7 */
export interface SayResponse {
  round: number
  /** 改动清单 + 揭晓的牵动模块逐项对（M1） */
  coverage: { ok: boolean; missing: { change?: string; module?: string; note: string }[] }
  consistency: { ok: boolean; conflicts: { conclusion: string; note: string }[] }
  elevation: { ok: boolean; suggest: { to: string; note: string }[] }
  /** 本轮只提最要紧的 1–2 点（G3、SY-3） */
  focus: string[]
  /** 识别出的「设计未定」（P2）：这项改动在设计记录里没有对应决定，理由也说它还没定 */
  undecided: { change: string; note: string }[]
  /** 三项都满足 */
  done: boolean
}

/** 说一说的用途（SY-30，议）：认可前说一说（对着一份设计）、写理由（认可前识别设计未定）、讲给自己听（任何主语） */
export type SayPurpose = 'approve' | 'reason' | 'any'
export const SAY_PURPOSES: readonly SayPurpose[] = ['approve', 'reason', 'any']

/** SY-3：每轮至多提几点 */
export const SAY_FOCUS_LIMIT = 2
/** 一轮复述的字数上限（SY-31，议：说一说是短输出） */
export const SAY_TEXT_LIMIT = 2000

const isObj = (x: unknown): x is Record<string, unknown> => !!x && typeof x === 'object' && !Array.isArray(x)
const str = (x: unknown) => (typeof x === 'string' && x.trim() ? x.trim() : undefined)
const list = (x: unknown): Record<string, unknown>[] => (Array.isArray(x) ? x.filter(isObj) : [])

/**
 * AP-74：说一说块的读法——坏的条目只丢自己（DA-12）；三项缺了就当「没满足、没写原因」，
 * ok 与条目矛盾时以条目为准（有还差的就不算满足）；done 以三项都满足为准（AI 写的 done 只作参考）
 */
export function parseSayResponse(raw: unknown): Parsed<SayResponse> {
  if (!isObj(raw)) return { ok: false, error: '说一说块不是对象' }
  const cov = isObj(raw.coverage) ? raw.coverage : {}
  const con = isObj(raw.consistency) ? raw.consistency : {}
  const ele = isObj(raw.elevation) ? raw.elevation : {}
  if (!isObj(raw.coverage) && !isObj(raw.consistency) && !isObj(raw.elevation)) return { ok: false, error: '说一说块要有 coverage / consistency / elevation 三项' }
  const missing = list(cov.missing).flatMap(m => {
    const note = str(m.note)
    return note ? [{ ...(str(m.change) ? { change: str(m.change)! } : {}), ...(str(m.module) ? { module: str(m.module)! } : {}), note }] : []
  })
  const conflicts = list(con.conflicts).flatMap(c => (str(c.note) ? [{ conclusion: str(c.conclusion) ?? '', note: str(c.note)! }] : []))
  const suggest = list(ele.suggest).flatMap(s => (str(s.note) ? [{ to: str(s.to) ?? '', note: str(s.note)! }] : []))
  const undecided = list(raw.undecided).flatMap(u => (str(u.change) && str(u.note) ? [{ change: str(u.change)!, note: str(u.note)! }] : []))
  // 有「还差」条目的不算满足；没条目时只认 ok === true（R-10：ok 缺了或取值不合法都按没满足）
  const okOf = (o: Record<string, unknown>, items: unknown[]) => !items.length && o.ok === true
  const coverage = { ok: okOf(cov, missing), missing }
  const consistency = { ok: okOf(con, conflicts), conflicts }
  const elevation = { ok: okOf(ele, suggest), suggest }
  const focus = (Array.isArray(raw.focus) ? raw.focus : []).flatMap(f => (str(f) ? [str(f)!] : [])).slice(0, SAY_FOCUS_LIMIT)
  const round = typeof raw.round === 'number' && Number.isInteger(raw.round) && raw.round > 0 ? raw.round : 1
  return { ok: true, value: { round, coverage, consistency, elevation, focus, undecided, done: coverage.ok && consistency.ok && elevation.ok } }
}

/** 三项的名字（呈现用同一份） */
export const SAY_DIMENSIONS = [
  { key: 'coverage', label: '覆盖' },
  { key: 'consistency', label: '一致' },
  { key: 'elevation', label: '升维' },
] as const
export type SayDimension = (typeof SAY_DIMENSIONS)[number]['key']

/** 一项的「还差」条目（统一成 note 与指向） */
export function sayItems(r: SayResponse, d: SayDimension): { note: string; ref?: string }[] {
  if (d === 'coverage') return r.coverage.missing.map(m => ({ note: m.note, ...(m.change ? { ref: m.change } : m.module ? { ref: m.module } : {}) }))
  if (d === 'consistency') return r.consistency.conflicts.map(c => ({ note: c.note, ...(c.conclusion ? { ref: c.conclusion } : {}) }))
  return r.elevation.suggest.map(s => ({ note: s.note, ...(s.to ? { ref: s.to } : {}) }))
}

/** 「还差 N 条」：三项里没满足的条目数（没写条目的没满足项按 1 计；验收 #15 起按「条」说，不与三「项」混） */
export function sayOpenCount(r: SayResponse): number {
  return SAY_DIMENSIONS.reduce((n, d) => n + (r[d.key].ok ? 0 : Math.max(1, sayItems(r, d.key).length)), 0)
}

/**
 * 验收 #15：「还差」按条数说，并写明落在哪几项——同一项（如升维）有两条时，读作「还差 2 条：升维 2 条」，不像只差一项。
 * 都满足时为空串。
 */
export function sayOpenText(r: SayResponse): string {
  const parts = SAY_DIMENSIONS.flatMap(d => (r[d.key].ok ? [] : [`${d.label} ${Math.max(1, sayItems(r, d.key).length)} 条`]))
  return parts.length ? `还差 ${sayOpenCount(r)} 条：${parts.join('、')}` : ''
}

/** 缺口（DR-25、S5-3）：理解缺口计数；设计未定不计数、改动标待定 */
export interface SayGap {
  kind: 'understanding' | 'undecided'
  /** 覆盖 / 一致 / 升维（理解缺口） */
  dimension?: SayDimension
  note: string
  change?: string
}

/** SY-32（议）：最新一轮回应里还差的 → 理解缺口；识别出的设计未定 → 设计未定（同一改动只记一次，记成设计未定） */
export function sayGaps(r: SayResponse | null): SayGap[] {
  if (!r) return []
  const undecided = new Set(r.undecided.map(u => u.change))
  const out: SayGap[] = []
  for (const d of SAY_DIMENSIONS) {
    if (r[d.key].ok && !sayItems(r, d.key).length) continue
    const items = sayItems(r, d.key)
    if (!items.length) out.push({ kind: 'understanding', dimension: d.key, note: `${d.label}还没满足` })
    for (const it of items) {
      if (d.key === 'coverage' && it.ref && undecided.has(it.ref)) continue
      out.push({ kind: 'understanding', dimension: d.key, note: it.note, ...(d.key === 'coverage' && it.ref ? { change: it.ref } : {}) })
    }
  }
  for (const u of r.undecided) out.push({ kind: 'undecided', note: u.note, change: u.change })
  return out
}

/** 认可带的 say（agent-interface §15.3；DR-25、SY-7） */
export interface ApproveSay {
  final: string
  rounds: number
  gaps: { kind: 'understanding'; note: string }[]
  pending: string[]
}

/** 认可时交给写入端点的 say：理解缺口公开（只写 note）、设计未定的改动进 pending（SY-8） */
export function approveSay(final: string, rounds: number, gaps: readonly SayGap[], pending: readonly string[]): ApproveSay {
  return {
    final: final.trim(),
    rounds,
    gaps: gaps.filter(g => g.kind === 'understanding').map(g => ({ kind: 'understanding' as const, note: g.note })),
    pending: [...new Set(pending)],
  }
}

/** 页面回合的上下文包里说一说那一段（agent-interface §15.2：只有 say-context 的材料、这一轮、上一轮的回应） */
export interface SayPackSection {
  purpose: SayPurpose
  round: number
  design?: string
  /** `arch say-context --json` 同一份（data 线）；读不到时为 null，回应里只按描述与锚点判 */
  context: unknown
  previous: SayResponse | null
}

export interface SayPackInput {
  purpose: SayPurpose
  round: number
  design?: string
  context?: unknown
  previous?: SayResponse | null
}

export const saySection = (i: SayPackInput): SayPackSection => ({
  purpose: i.purpose,
  round: i.round,
  ...(i.design ? { design: i.design } : {}),
  context: i.context ?? null,
  previous: i.previous ?? null,
})

/** AP-74：say 模式的输出约定（与技能 arch-say-first §2 同一套回应方式） */
export const SAY_OUTPUT = [
  '一行一个 JSON：{"type":"text","text":…} 文本片段（可省）、{"type":"block","block":…} 结构化块、{"type":"done"} 结束。',
  '这是「说一说」：request.text 是人用自己的话说的理解（say.purpose：approve = 认可前说一说，对着 say.design 这份设计；reason = 人写的「为什么先认可」；any = 讲给自己听，主语是 anchor）。',
  '只回一块说一说块：{"kind":"say","round":<say.round>,"coverage":{"ok":…,"missing":[{"change":"<改动项键>"?,"module":"<模块 ID>"?,"note":"还差：…"}]},"consistency":{"ok":…,"conflicts":[{"conclusion":"<结论 ID>","note":"和 … 好像对不上：…"}]},"elevation":{"ok":…,"suggest":[{"to":"<原则或目标 ID>","note":"能不能说到：…"}]},"focus":["本轮最要紧的一两点"],"undecided":[{"change":"<改动项键>","note":"…"}],"done":…}。',
  '覆盖：改动清单（say.context.changes）+ 揭晓的牵动模块（say.context.reveal）逐项对，人没说到的写「还差：<哪项>——<一句提示>」并点名对着哪项改动或哪个模块；讲给自己听时对主语的落点或牵动模块。',
  '一致：和现行原则 / 结论（say.context.conclusions、principles）有没有矛盾；有就点名那条结论。升维：能不能归纳到原则、目标——追问往上一层（改动 → 机制 → 原则 → 目标）。',
  `每轮只提最要紧的 ${SAY_FOCUS_LIMIT} 点以内（focus），其余留到下一轮；三项都满足就 done: true，并在 focus 里明说「都说到了，可以认可」。`,
  '设计未定：某项改动在设计记录里没有对应决定（say.context.noDecision）而人的话里也说不清它为什么要改、或说它还没定——这是设计未定，不是理解问题，写进 undecided（按设计结构判断，不按关键词）；不要把它同时算成覆盖的还差。',
  '只问、不替人写：不给范文、不改写人的话、不打分；say.previous 是上一轮你的回应，接着它说，不要重复已满足的项。',
] as const
