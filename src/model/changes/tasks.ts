/**
 * 任务单（TK-2–TK-4，DL-36、DL-37，ADR-0063 决策 3）：认可后的「改动」页签原号不变地变成任务单——
 * 每一项是「代码现在是这样、草图要它变成那样」的一条差别，附怎样算做到（对应的核验条目）；状态由核验推出，不接受人工勾选。
 * 设计开始前基线 = 当前版本，所以相对基线的改动项与相对当前版本的偏差是同一批；偏差按实体 ID 归到改动项，归不到的单列「对不上号」。
 * 纯函数：命令行、MCP 与页面同一份结果。
 */
import type { DesignApproval, DesignStatus } from '../design'
import type { SketchCheck, SketchDeviation, SketchSet } from '../intent/types'
import type { SketchChange } from '../intent/check'
import { CHANGE_KIND_LABELS, type ChangeKind, type ModelIndex } from '../types'
import { changeItems, type ChangeItem } from './items'
import { activeNumbers, type ChangeAuthor, type ChangeTable } from './numbering'
import { taskLanding, TASK_LANDINGS, TASK_LANDING_LABELS, EVIDENCE_LABELS, STRATA_FIELD, type CodeEvidence, type LandingFacts, type OwnerDuty, type TaskLanding } from './landing'
import { locateAll } from '../intent/edit/locate'

/** 一项的状态：✓（偏差消失）/ 待做（还在）/ 不核验（核验比不到的改动，由评审看） */
export type TaskState = 'done' | 'todo' | 'unchecked'

export const TASK_STATE_LABELS: Record<TaskState, string> = { done: '✓', todo: '待做', unchecked: '不核验' }

/** 任务单的有效性（DL-37）：按设计状态 */
export type TaskListState = 'active' | 'withdrawn' | 'preview' | 'void' | 'archived'

export interface TaskCriterion {
  /** 怎样算做到 */
  text: string
  /** 对应的核验代码（sketch.*）；不核验的为空 */
  codes: string[]
}

/** DL-46：任务单行的次序——待做 → 不核验 → ✓ */
export const TASK_ORDER: Record<TaskState, number> = { todo: 0, unchecked: 1, done: 2 }

export interface TaskRow {
  /** 改动项号；编号表里没有的为 null（「未编号」）——设计已锁定时按编号表的下一个号暂编（provisional，DL-89） */
  n: number | null
  /** DL-89：号是任务单暂编的（编号表里没有：如认可后才有的张级分层项），页面编号时以编号表为准 */
  provisional?: true
  key: string
  kind: ChangeKind
  entity: ChangeItem['entity']
  id: string
  mount: string
  summary: string
  round?: number
  by?: ChangeAuthor
  state: TaskState
  /** 验收标准：每处可核验的变更一条；不核验的一条说明 */
  criteria: TaskCriterion[]
  /** 待做：还在的偏差 */
  remaining: { key: string; code: string; message: string }[]
  /** DL-85（A/B 接缝）：落点——改代码 / 改说明 / 人来做 */
  landing: TaskLanding
  /** 为什么落在这一组 */
  landingReason: string
  /** 人拥有文件里要改的部分 */
  owner: OwnerDuty[]
  /** code 组：关系的代码证据（必要条件） */
  evidence: CodeEvidence[]
  /** 工具查不了、需要人看或测试证明的 */
  manual: string[]
  /** SY-7（第二十九轮）：认可时标了待定——「待定，先不实现」 */
  pending?: true
}

export interface TaskList {
  design: string
  name: string
  status: DesignStatus
  state: TaskListState
  /** 任务单头的一句话 */
  note: string
  /** 认可日期（有效时）与撤回日期（撤回时） */
  approvedAt?: string
  withdrawnAt?: string
  rows: TaskRow[]
  /**
   * SY-7、SY-8（R-09）：认可时标「待定，先不实现」的改动——不在 rows 里（不计待做、不进任何阶段、全 ✓ 不含它们），
   * 另列一节「待定 N」。后续设计补上决定、智能体 design note 去掉待定后回到 rows。
   */
  pending: TaskRow[]
  /** 归不到任何改动项的偏差（DL-36） */
  unmatched: { key: string; code: string; message: string; reason: string }[]
  counts: Record<TaskState, number> & { unmatched: number; pending: number }
  /** DL-85：各落点的项数 */
  landings: Record<TaskLanding, number>
  /** DL-89：实施约定的素材（血缘、决定、图解）；没给时 Markdown 只写通用约定 */
  brief?: TaskBrief
}

/** DL-89：实施约定的素材——设计记录里的血缘与决定、设计里的图解 */
export interface TaskBrief {
  /** undrawn：去向不在任何一张草图里（记录里有、图里没画），本设计不做 */
  lineage: { id: string; kind: string; from: string[]; to: string[]; note?: string; undrawn?: true }[]
  /** 仍然有效的决定（O1：作废的、被取代的不在这里） */
  decisions: { id: string; question: string; choice: string; why?: string }[]
  /** O1：被取代的决定只留一行（被谁取代）；作废的只留号。可省（旧调用方） */
  superseded?: { id: string; by: string }[]
  voided?: string[]
  /** 设计里的图解（相对项目描述目录） */
  explainers: string[]
}

export interface TaskInput {
  design: string
  name?: string
  status: DesignStatus
  approval?: DesignApproval
  sketches: SketchSet
  /** 设计的基线（base.commit 那一版；没有时为当前版本） */
  baseline: ModelIndex
  /** 编号表（changes.json） */
  table: ChangeTable
  /** 设计各张草图对当前版本的核验（X4，带基线以查「删掉的仍在」，带认可的偏差） */
  checks: readonly SketchCheck[]
  /** DL-85：当前版本（文字字段比对、骨架名称归属） */
  current?: ModelIndex
  /** DL-85：代码事实（关系的证实状态）；不可得时为 null / 不给 */
  facts?: LandingFacts | null
  /** DL-89：实施约定的素材 */
  brief?: TaskBrief
  /** SY-7（第二十九轮）：认可时标待定的改动项键（最近一次认可的 refs.say.pending） */
  pending?: readonly string[]
}

/** SY-7：标待定的改动项在任务单上的状态 */
export const TASK_PENDING_LABEL = '待定，先不实现'

/** 相对当前版本比得到的结构字段（X17：文字只参与相对基线） */
const STRUCTURAL_MODULE_FIELDS = new Set(['parent', 'kind', 'role', 'mayDependOn'])

/** 偏差落在哪个实体上：键 `<种类>:<实体>`；端口的实现者写成 `<接口>#<模块>` */
export function deviationEntity(d: Pick<SketchDeviation, 'key'>): string {
  const id = d.key.slice(d.key.indexOf(':') + 1)
  return id.includes('#') ? id.slice(0, id.indexOf('#')) : id
}

/** 改动项牵涉的实体：设计侧模块、关系、删除的基线实体、血缘来源与拆分结果 */
function touched(item: ChangeItem): Set<string> {
  const out = new Set([item.id, ...item.modules, ...item.relations, ...item.removed])
  for (const p of item.parts) {
    out.add(p.id)
    for (const x of [...(p.from ?? []), ...(p.to ?? [])]) out.add(x)
  }
  return out
}

/** 一处变更对应的核验条目（怎样算做到）；核验比不到的为 null */
function criterion(c: SketchChange): TaskCriterion | null {
  const list = (xs: readonly string[] | undefined) => (xs ?? []).join('、')
  if (c.entity === 'module') {
    if (c.kind === 'added') return { text: `当前版本里有模块 ${c.id}（${c.name}）`, codes: ['sketch.missing-module'] }
    if (c.kind === 'merged') return { text: `当前版本里有 ${c.id}（${c.name}），${list(c.from)} 不再单独存在`, codes: ['sketch.missing-module', 'sketch.not-applied'] }
    if (c.kind === 'split') return { text: `当前版本里有 ${list(c.to)}，${c.id} 不再存在`, codes: ['sketch.missing-module', 'sketch.not-applied'] }
    if (c.kind === 'renamed' || c.kind === 'moved')
      return { text: `当前版本里是 ${c.id}（${c.name}），${list(c.from)} 不在原处`, codes: ['sketch.missing-module', 'sketch.not-applied'] }
    if (c.kind === 'removed') return { text: `当前版本里没有 ${c.id}（${c.name}）`, codes: ['sketch.not-removed'] }
    // X51：换带——当前版本里它在新带（归档写入分层文件后，或人点「提前生效」后）
    if (c.kind === 'restratified' && c.facet) return { text: `当前版本里 ${c.id}（${c.name}）在「${c.facet.to}」层（分层与草图一致）`, codes: ['sketch.field'] }
    const fields = (c.fields ?? []).filter(f => STRUCTURAL_MODULE_FIELDS.has(f))
    return fields.length ? { text: `${c.id}（${c.name}）的 ${fields.join('、')} 与草图一致`, codes: ['sketch.field'] } : null
  }
  if (c.entity === 'relation') {
    if (c.kind === 'added' || (c.kind === 'changed' && (c.fields ?? []).some(f => f === 'from' || f === 'to' || f === 'type')))
      return { text: `当前版本有关系 ${c.name}（同两端与类型，或两端子树之间的同类关系）`, codes: ['sketch.missing-relation'] }
    return null
  }
  if (c.kind === 'added') return { text: `当前版本有接口 ${c.name}（${c.id}）`, codes: ['sketch.missing-interface'] }
  if (c.kind === 'changed' && c.fields?.includes('owner')) return { text: `接口 ${c.name} 的提供方与草图一致`, codes: ['sketch.interface-owner'] }
  return null
}

/** DL-87：可核验的文字字段（当前描述以草图原文开头即做到；列表字段为草图写的每一项都在） */
const TEXT_CHECK_FIELDS: Record<SketchChange['entity'], readonly string[]> = {
  module: ['name', 'responsibility', 'summary', 'abstraction', 'principle', 'includes', 'excludes', 'docRefs', 'invariants'],
  relation: ['description', 'purpose'],
  interface: ['name', 'signature', 'description', 'semantics'],
}

const norm = (x: unknown) => (typeof x === 'string' ? x.trim().replace(/\s+/g, ' ') : JSON.stringify(x ?? null))
/** 一个文字字段做到了没有：名称要相等；字符串以草图原文开头（允许在后面补充，不许改写）；列表包含草图写的每一项 */
export function textMatches(field: string, sketch: unknown, current: unknown): boolean {
  if (sketch === undefined) return true
  if (Array.isArray(sketch)) return Array.isArray(current) && sketch.every(x => current.some(y => norm(y) === norm(x)))
  if (typeof sketch !== 'string') return norm(sketch) === norm(current)
  if (typeof current !== 'string') return false
  return field === 'name' ? norm(sketch) === norm(current) : norm(current).startsWith(norm(sketch))
}

const TEXT_LABELS: Record<string, string> = {
  name: '名称',
  responsibility: '职责',
  summary: '一句话职责',
  abstraction: '原则',
  principle: '原则正文',
  includes: '包含',
  excludes: '不含',
  docRefs: '文档',
  invariants: '不变式',
  description: '说明',
  purpose: '目的',
  signature: '签名',
  semantics: '语义',
}

/** DL-87：一项里文字字段的核验——草图写的原文与当前描述比 */
function textChecks(item: ChangeItem, i: TaskInput): { criteria: TaskCriterion[]; remaining: TaskRow['remaining'] } {
  const criteria: TaskCriterion[] = []
  const remaining: TaskRow['remaining'] = []
  const cur = i.current
  if (!cur) return { criteria, remaining }
  const defs = Object.values(i.sketches)
  for (const c of item.parts) {
    // X51：换带只关分层，文字字段归同一模块的修改项
    if (c.kind === 'removed' || c.kind === 'split' || c.kind === 'restratified') continue
    // 修改：改了的文字字段；新增、移动、改 ID、合并的模块：草图写了的文字字段（新框的职责同样要照草图写）
    const node =
      c.entity === 'module' && c.kind !== 'changed'
        ? (defs.flatMap(d => locateAll(d)).find(m => m.id === c.id)?.node as unknown as Record<string, unknown> | undefined)
        : undefined
    const fields =
      c.kind === 'changed'
        ? (c.fields ?? []).filter(f => TEXT_CHECK_FIELDS[c.entity].includes(f))
        : c.entity === 'module'
          ? TEXT_CHECK_FIELDS.module.filter(f => f !== 'name' && node?.[f] !== undefined)
          : []
    for (const f of fields) {
      let want: unknown
      let have: unknown
      if (c.entity === 'module') {
        const node = defs.flatMap(d => locateAll(d)).find(m => m.id === c.id)?.node as unknown as Record<string, unknown> | undefined
        want = node?.[f] ?? (f === 'abstraction' ? defs.find(d => d.mount === c.id)?.abstraction : undefined)
        have = (cur.modules.get(c.id) as unknown as Record<string, unknown> | undefined)?.[f]
      } else if (c.entity === 'relation') {
        want = (defs.flatMap(d => d.relations ?? []).find(r => r.id === c.id) as unknown as Record<string, unknown> | undefined)?.[f]
        have = (cur.relations.get(c.id) as unknown as Record<string, unknown> | undefined)?.[f]
      } else {
        want = (defs.flatMap(d => d.interfaces ?? []).find(r => r.id === c.id) as unknown as Record<string, unknown> | undefined)?.[f]
        have = (cur.interfaces.get(c.id) as unknown as Record<string, unknown> | undefined)?.[f]
      }
      if (want === undefined) continue
      const label = TEXT_LABELS[f] ?? f
      criteria.push({ text: `当前描述里 ${c.name} 的${label}以草图原文开头（可在后面补充，不改写）`, codes: ['text.field'] })
      if (!textMatches(f, want, have)) remaining.push({ key: `text.field:${c.id}#${f}`, code: 'text.field', message: `${c.name} 的${label}还不是草图原文` })
    }
  }
  return { criteria, remaining }
}

/** DL-89：对不上号按偏差种类给具体原因 */
function unmatchedReason(d: SketchDeviation, i: TaskInput): string {
  const e = deviationEntity(d)
  const rel = Object.values(i.sketches)
    .flatMap(x => x.relations ?? [])
    .find(r => r.id === e)
  const base = rel ? i.baseline.relations.get(e) : undefined
  if (rel && base && base.from === rel.from && base.to === rel.to && base.type === rel.type)
    return '草图沿用了基线里的这条关系、设计没有改它，而当前版本在基线之后已改了它（基线之后已变）：按当前版本更新草图，或认可偏差'
  if (d.code === 'sketch.extra-child') return '当前版本在封闭子树下多了子模块，设计里没有对应的改动（设计开始后当前版本另有变化）：确认后在草图里补上或认可偏差'
  if (d.code === 'sketch.field' && d.at?.path?.startsWith('sketch.strata')) return '分层与草图不一致，但草图这一节分层相对基线没有改（设计开始后当前版本的分层另有变化）'
  if (d.code === 'sketch.field') return `「${e}」的结构字段与草图不一致，但设计相对基线没有改它（设计开始后当前版本另有变化）`
  if (d.code === 'sketch.missing-module' || d.code === 'sketch.missing-relation' || d.code === 'sketch.missing-interface')
    return '草图里有、当前版本没有，而设计相对基线没有改它（基线里有、设计开始后当前版本删掉或改了 ID）'
  if (d.code === 'sketch.not-removed' || d.code === 'sketch.not-applied') return '当前版本还留着，而设计相对基线没有动它（设计开始后当前版本新加或改了）'
  return '归不到任何改动项：设计开始后当前版本在这处另有变化（基线 = 设计开始时的当前版本）'
}

/** 不核验的说明 */
function uncheckedText(item: ChangeItem): string {
  if (item.entity === 'relation' && item.kind === 'removed') return '删除关系不进核验（X4 只比草图写了的）：由评审确认代码里已没有这条交互'
  return `只改了文字或核验比不到的字段（${(item.fields ?? []).join('、') || '—'}；相对当前版本只比结构，X17）：由评审看`
}

/** DL-37：任务单头 */
function headOf(i: TaskInput): Pick<TaskList, 'state' | 'note' | 'approvedAt' | 'withdrawnAt'> {
  const a = i.approval
  if (i.status === 'accepted') return { state: 'active', note: `有效：认可于 ${a?.at ?? '（日期未记）'}`, ...(a?.at ? { approvedAt: a.at } : {}) }
  if (i.status === 'abandoned') return { state: 'void', note: '作废：设计已放弃' }
  if (i.status === 'implemented') return { state: 'archived', note: '已归档：设计已实现' }
  if (a?.withdrawnAt) return { state: 'withdrawn', note: `认可已撤回（${a.withdrawnAt}）：重新认可后再复制`, withdrawnAt: a.withdrawnAt }
  return { state: 'preview', note: '还没认可：只是预览，不是任务单' }
}

/** DL-36：任务单——改动项带号、状态由核验推出、对不上号的偏差单列 */
export function taskList(i: TaskInput): TaskList {
  const items = changeItems(i.sketches, i.baseline, i.design, 'baseline')
  const numbers = activeNumbers(i.table)
  const open = i.checks.flatMap(c => c.deviations).filter(d => d.severity !== 'info')
  // 偏差归到改动项：先按实体 ID 精确归；归不到的再看关系的两端（取草图里的定义）或所在的模块是不是某项设计侧模块的后代
  // （改 ID、合并时随之重指向的关系与下一层，相对基线被血缘吸收、不另成项）
  const rels = new Map(Object.values(i.sketches).flatMap(d => (d.relations ?? []).map(r => [r.id, [r.from, r.to]] as const)))
  const owner = new Map<SketchDeviation, ChangeItem>()
  // DL-86：分层的偏差（位置在 sketch.strata.<父模块>）先归到那一节的分层项
  for (const d of open) {
    const at = d.at?.path?.match(/^sketch\.strata\.(.+)$/)?.[1]
    const hit = at
      ? (items.find(it => it.parts.some(c => c.fields?.includes(STRATA_FIELD) && c.id === at)) ?? items.find(it => it.facet?.parent === at))
      : undefined
    if (hit) owner.set(d, hit)
  }
  // X51：换带项按当前版本里它所在的层直接判（分层的偏差一条列着这一节的全部成员，按模块分不开）
  const restratumLeft = (item: ChangeItem): boolean =>
    !!item.facet && !!i.current && i.current.stratumOf.get(item.id)?.id !== item.facet.to
  /** 这一节的分层偏差归到了换带项上：所有换带项都已做到时它说的是别的差别，照常列为还差 */
  const strataOnlyMoves = (d: SketchDeviation): boolean => {
    const it = owner.get(d)
    return !!it?.facet && items.some(x => x.facet?.parent === it.facet!.parent && restratumLeft(x))
  }
  // DL-89：先按「所在草图 + 实体 ID」归（同一实体出现在几项里时取偏差所在那一张的）；再看关系两端或所在模块落在哪一项的设计侧模块之下，取最深的那一项
  const sheetOf = (d: SketchDeviation) => d.at?.file?.match(/sketches\/(.+)\.yaml$/)?.[1]
  for (const d of open) {
    if (owner.has(d)) continue
    const e = deviationEntity(d)
    const hits = items.filter(it => touched(it).has(e))
    const hit = hits.find(it => it.mounts?.includes(sheetOf(d) ?? '')) ?? hits[0]
    if (hit) owner.set(d, hit)
  }
  for (const d of open) {
    if (owner.has(d)) continue
    const e = deviationEntity(d)
    const at = rels.get(e) ?? [e]
    const depth = (m: string) => (at.some(x => x === m || x.startsWith(`${m}.`)) ? m.split('.').length : -1)
    let best: ChangeItem | undefined
    let bestDepth = -1
    for (const it of items) {
      if (it.kind === 'removed' || it.entity !== 'module' || it.parts.some(c => c.fields?.includes(STRATA_FIELD))) continue
      const dd = Math.max(...it.modules.map(depth), -1) + (it.mounts?.includes(sheetOf(d) ?? '') ? 0.5 : 0)
      if (dd > bestDepth && Math.max(...it.modules.map(depth), -1) >= 0) {
        best = it
        bestDepth = dd
      }
    }
    if (best) owner.set(d, best)
  }
  // DL-89：编号表里没有的项按下一个号暂编（按键排序，稳定）
  let next = i.table.nextNumber
  const provisional = new Map(
    items
      .filter(it => !numbers.has(it.key))
      .map(it => it.key)
      .sort()
      .map(k => [k, next++] as const),
  )
  const rows: TaskRow[] = items.map(item => {
    const rec = numbers.get(item.key)
    const mine = open.filter(d => owner.get(d) === item)
    const land = taskLanding(item, { sketches: i.sketches, ...(i.current ? { current: i.current } : {}), ...(i.facts !== undefined ? { facts: i.facts } : {}) })
    const text = textChecks(item, i)
    // DL-85：code 组的最低门槛——本项新增或改指的关系在代码事实里已证实（必要条件）；代码事实不可得时不判
    const proof = land.evidence.filter(e => e.status === 'unconfirmed' || e.status === 'absent')
    const criteria = [
      ...item.parts.map(criterion).filter((x): x is TaskCriterion => !!x),
      ...text.criteria,
      ...(land.evidence.length ? [{ text: `代码事实里本项的关系已证实（必要条件，不是充分证明；另需现有单测与 E2E 全绿）：${land.evidence.map(e => e.name).join('、')}`, codes: ['fact.confirmed'] }] : []),
      ...item.parts.filter(c => c.fields?.includes(STRATA_FIELD)).map(c => ({ text: `当前版本里 ${c.name} 的分层与草图一致`, codes: ['sketch.field'] })),
    ]
    const remaining = [
      ...(restratumLeft(item) ? [{ key: `stratum:${item.id}`, code: 'sketch.field', message: `${item.id}（${item.parts[0]?.name ?? item.id}）在当前版本里还不在「${item.facet!.to}」层` }] : []),
      ...mine.filter(d => !(item.facet && strataOnlyMoves(d))).map(d => ({ key: d.key, code: d.code, message: d.message })),
      ...text.remaining,
      ...proof.map(e => ({ key: `fact:${e.relation}`, code: 'fact.unconfirmed', message: `关系 ${e.name} 在代码事实里${EVIDENCE_LABELS[e.status]}` })),
    ]
    const state: TaskState = remaining.length ? 'todo' : criteria.length ? 'done' : 'unchecked'
    return {
      n: rec?.n ?? provisional.get(item.key) ?? null,
      ...(rec ? {} : { provisional: true as const }),
      key: item.key,
      kind: item.kind,
      entity: item.entity,
      id: item.id,
      mount: item.mount,
      summary: item.summary,
      ...(rec ? { round: rec.round, by: rec.by } : {}),
      state,
      criteria: criteria.length ? criteria : [{ text: uncheckedText(item), codes: [] }],
      remaining,
      landing: land.landing,
      landingReason: land.reason,
      owner: land.owner,
      evidence: land.evidence,
      manual: land.manual,
      ...(i.pending?.includes(item.key) ? { pending: true as const } : {}),
    }
  })
  // DL-46：待做在前、不核验其次、✓ 留在最后；同一态内按号
  rows.sort((a, b) => TASK_ORDER[a.state] - TASK_ORDER[b.state] || (a.n ?? Infinity) - (b.n ?? Infinity) || a.key.localeCompare(b.key))
  const unmatched = open
    .filter(d => !owner.has(d))
    .map(d => ({
      key: d.key,
      code: d.code,
      message: d.message,
      reason: unmatchedReason(d, i),
    }))
  // SY-8（R-09）：待定的改动另列，不计待做、不进阶段
  const pending = rows.filter(r => r.pending)
  const active = rows.filter(r => !r.pending)
  const counts = { done: 0, todo: 0, unchecked: 0, unmatched: unmatched.length, pending: pending.length }
  for (const r of active) counts[r.state]++
  const landings = Object.fromEntries(TASK_LANDINGS.map(l => [l, active.filter(r => r.landing === l).length])) as Record<TaskLanding, number>
  return { design: i.design, name: i.name ?? i.design, status: i.status, ...headOf(i), rows: active, pending, unmatched, counts, landings, ...(i.brief ? { brief: i.brief } : {}) }
}

/** DL-89：三组的做法（实施约定的第一节） */
export const LANDING_GUIDE: Record<TaskLanding, string> = {
  code: '改代码，让这处差别在代码里真实出现：本项新增或改指的关系要在代码事实里「已证实」（最低门槛，不是充分证明——另要现有单测与 E2E 全绿）；按下面的搬移关系搬代码，不另写一份；改完重新生成当前描述，重跑任务单看 ✓。只改描述凑出来的 ✓ 不算：归档第二关会查代码事实。',
  describe: '代码已满足或只是文字：只改 AI 拥有的描述（重新生成当前描述），文字字段以草图原文开头——可以在后面补充，不改写。',
  owner: '人的架构意图（分层、角色、骨架里的名称）：落在人拥有的意图文件里，归档时由人确认写入并登记；不要自己改这些文件。实施中如果先要它生效（如测试依赖新分层），先问人，人同意后带人的原话执行 `arch sketch early --apply --said "<原话>"`（ADR-0098）。',
}

const LANDING_HEADS: Record<TaskLanding, string> = { code: '一、改代码', describe: '二、改说明', owner: '三、人来做' }

/** DL-37、DL-89：给写代码的 agent 的 Markdown（复制）——按落点三组，末尾自带「实施约定」，接手的 agent 只看它就能做 */
export function taskMarkdown(t: TaskList): string {
  const out: string[] = [
    `# 任务单：设计「${t.name}」（${t.design}）`,
    '',
    `> ${t.note}`,
    '>',
    '> 这是任务单，不是问题清单：每一项是「代码现在是这样、草图要它变成那样」的一条差别。把代码改到位、重新生成当前描述后，架构台按核验自动重算——偏差消失即 ✓，还在即「待做」；不要手工勾选，也不要改草图、规则与确认记录。做法与禁止项见文末「实施约定」。',
    '',
    `进度：✓ ${t.counts.done} · 待做 ${t.counts.todo} · 不核验 ${t.counts.unchecked}${t.counts.unmatched ? ` · 对不上号 ${t.counts.unmatched}` : ''}${t.counts.pending ? ` · 待定 ${t.counts.pending}` : ''}`,
    `落点：${TASK_LANDINGS.map(l => `${TASK_LANDING_LABELS[l]} ${t.landings[l]}`).join(' · ')}`,
    '',
  ]
  for (const l of TASK_LANDINGS) {
    const rows = t.rows.filter(r => r.landing === l)
    if (!rows.length) continue
    out.push(`## ${LANDING_HEADS[l]}（${rows.length}）`, '')
    for (const r of rows) {
      const n = r.n === null ? '（未编号）' : `#${r.n}${r.provisional ? '（暂编）' : ''}`
      // O13：摘要本来就以种类开头（「新增 X」「修改关系 X」）时不再重复种类
      const kind = CHANGE_KIND_LABELS[r.kind]
      out.push(`### ${n} ${TASK_STATE_LABELS[r.state]} · ${r.summary.startsWith(kind) ? '' : `${kind} · `}${r.summary}`, '')
      out.push(`- 挂在：草图「${r.mount}」· ${r.entity === 'relation' ? '关系' : r.entity === 'interface' ? '接口' : '模块'} ${r.id}${r.round !== undefined ? ` · 第 ${r.round} 轮 · ${r.by === 'ai' ? 'AI' : '人'}` : ''}`)
      for (const c of r.criteria) out.push(`- 怎样算做到：${c.text}${c.codes.length ? `（核验 ${c.codes.join(' / ')}）` : ''}`)
      for (const e of r.evidence) out.push(`- 代码证据：${e.name} ${EVIDENCE_LABELS[e.status]}${e.current ? `（当前版本里是 ${e.current}）` : ''}`)
      for (const o of r.owner) out.push(`- 人来做的部分：${o.what}（${o.file}）`)
      for (const m of r.manual) out.push(`- 需要人看或测试证明：${m}`)
      for (const d of r.remaining) out.push(`- 还差：${d.message}（${d.code}）`)
      out.push('')
    }
  }
  // SY-8：待定的改动另列一节，不在任何一组的待做里
  if (t.pending.length) {
    out.push(`## ${TASK_PENDING_LABEL}（${t.pending.length}）`, '', '> 认可时这些改动还没有决定说明（设计未定）：本次不实现；后续设计补上决定、去掉待定后再做。', '')
    for (const r of t.pending) out.push(`- ${r.n === null ? '（未编号）' : `#${r.n}`} ${r.summary}（${r.key}）`)
    out.push('')
  }
  if (t.unmatched.length) {
    out.push('## 对不上号的偏差', '')
    for (const d of t.unmatched) out.push(`- ${d.message}（${d.code}）——${d.reason}`)
    out.push('')
  }
  out.push(...briefMarkdown(t))
  return out.join('\n')
}

/** DL-89：实施约定——三组的做法、搬移关系（搬代码不另写）、决定、图解、工程约定入口、禁止项 */
function briefMarkdown(t: TaskList): string[] {
  const b = t.brief
  const out = ['## 实施约定', '', '### 三组各怎么做', '']
  for (const l of TASK_LANDINGS) out.push(`- **${TASK_LANDING_LABELS[l]}**：${LANDING_GUIDE[l]}`)
  out.push('')
  out.push('### 搬移关系（设计记录的血缘：搬代码，不另写）', '')
  const drawn = (b?.lineage ?? []).filter(x => !x.undrawn)
  const undrawn = (b?.lineage ?? []).filter(x => x.undrawn)
  if (drawn.length) for (const x of drawn) out.push(`- ${x.id} ${LINEAGE_WORDS[x.kind] ?? x.kind}：${x.from.join('、')} → ${x.to.join('、')}${x.note ? `。${x.note}` : ''}`)
  else out.push('- 没有')
  if (undrawn.length)
    out.push(
      '',
      `以下血缘记在设计记录里、草图里没有画，**本设计不做**（不搬这些代码；要做需要人补草图或开新设计）：${undrawn.map(x => `${x.id}（${x.from.join('、')} → ${x.to.join('、')}）`).join('、')}`,
    )
  out.push('', '### 讨论里定下的决定（照做）', '')
  if (b?.decisions.length) for (const x of b.decisions) out.push(`- ${x.id} ${x.question}：${x.choice}${x.why ? `（${x.why}）` : ''}`)
  else out.push('- 没有')
  // O1：被取代、作废的不抄原文，只留一行去向
  if (b?.superseded?.length) out.push(`- 已被取代（不照做，以取代它的为准）：${b.superseded.map(x => `${x.id} → ${x.by}`).join('、')}`)
  if (b?.voided?.length) out.push(`- 已作废（不照做）：${b.voided.join('、')}`)
  out.push('', '### 图解（先读，讲为什么这样改）', '')
  if (b?.explainers.length) for (const f of b.explainers) out.push(`- ${f}`)
  else out.push('- 没有')
  out.push(
    '',
    '### 工程约定',
    '',
    '- 先读项目的工作约定（包内 CLAUDE.md / AGENTS.md）；新增或修改领域规则先在规则清单登记编号、再实现，每条至少一个单测。',
    `- 进度看 \`npm run arch -- tasks ${t.design}\`（与页面「任务单」同一份）；收尾跑项目的门禁（单测、类型检查、lint、\`lint:model\` 0 错误）。`,
    '- 描述跟上代码：代码改完按描述格式重新生成当前描述（AI 拥有的部分），用 `arch describe write`（MCP describe_write）写入并更新 source.commit，不直接改文件。',
    '',
    '### 不许碰',
    '',
    `- 草图与设计文件：\`designs/${t.design}/\` 下的 sketches/、design.yaml、notes.yaml、changes.json。`,
    '- 人拥有的文件：intent/（分层、角色、骨架）、rules.yaml、reviewed.yaml；遇到 owned.changed 写进报告交给人，不自己登记。',
    '- 只由人执行的命令：`arch own`、`arch baseline`。归档（`arch sketch archive`）与提前生效（`arch sketch early`）是关口动作：人同意后由你带人的原话（`--said`）执行（ADR-0098）。',
    '',
  )
  return out
}

const LINEAGE_WORDS: Record<string, string> = { move: '搬移', merge: '合并', split: '拆分' }
