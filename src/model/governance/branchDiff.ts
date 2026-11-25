/**
 * 结构差异（GD-1–GD-5，契约 X4 §4.1，ADR-0094 I1）：同一份描述下 base 与 head 两份治理报告，加上两个提交之间改了哪些文件，
 * 给出动了哪些模块、新增 / 消失 / 变方向的模块依赖（每条标跨层、未描述、违规、在新环上）、环度变化、未描述依赖的增减、
 * 涉及的场景与接口、结构上难撤回的改动。不判红绿（红绿是 compareGate 的事）。
 * 纯函数：文件清单与两份报告怎么来（git、按提交取代码事实）在接入层。
 */
import { moduleName } from '../names'
import type { ModelIndex } from '../types'
import type { SourceOwnership } from '../source'
import { layerJudgement } from './rules'
import { compareGate, type GateInput, type GateModule, type GateResult } from './branchGate'
import type { EntryOf, GovernanceReport, ModuleDep } from './types'

/** 一个改动的文件（路径相对源码根） */
export interface ChangedFile {
  file: string
  added: number
  removed: number
}

export interface DiffTouched {
  module: GateModule
  files: string[]
  added: number
  removed: number
}

/** 一条变化的模块依赖；crossesLayer 等标记按 head（消失的按 base）判 */
export interface DiffDep {
  key: string
  from: GateModule
  to: GateModule
  /** 文件依赖条数 */
  files: number
  /** 两端落在最近公共祖先下不同的层（U2 的判定口径，不论是否允许） */
  crossesLayer: boolean
  /** 没有任何关系覆盖（K7） */
  undescribed: boolean
  /** C-1(a)：没描述、但约定草图覆盖了（同 gate 的 plannedUndescribed）——不算没描述、不标红，描述待跟上（联调 64 A-1）；只在给了约定时出现 */
  planned?: boolean
  /** 这对模块上有没豁免的违规（U2、U3、U4、U20） */
  violation: boolean
  /** 两端都在 head 新出现的环里 */
  cycle: boolean
  /** X1：d:<从>-><到> */
  anchor: string
}

export type HardKind = 'cross-layer' | 'interface' | 'restratify' | 'new-module'

export interface DiffResult {
  summary: string
  modules: { touched: DiffTouched[]; unowned: string[] }
  deps: { added: DiffDep[]; removed: DiffDep[]; reversed: DiffDep[] }
  cycles: GateResult['cycles']
  undescribed: { added: number; removed: number }
  violations: { added: number; known: number; removed: number }
  scenarios: { id: string; name: string; steps: number }[]
  interfaces: { id: string; name: string; owner: GateModule; change: 'touched' }[]
  structuralHard: { kind: HardKind; text: string; anchor: string }[]
}

export interface DiffInput {
  /** 同一份描述（I1） */
  index: ModelIndex
  base: Pick<GovernanceReport, 'moduleDeps' | 'undescribed' | 'violations'>
  head: Pick<GovernanceReport, 'moduleDeps' | 'undescribed' | 'violations'>
  /** compareGate 的结果（环、新增违规沿用它的口径） */
  gate: GateResult
  changes: readonly ChangedFile[]
  /** 文件 → 归属模块：head 的（删掉的文件按 base 的） */
  ownersHead: ReadonlyMap<string, readonly string[]>
  ownersBase: ReadonlyMap<string, readonly string[]>
  /** head 上各模块的入口文件（G10）；没有为 null */
  entryOf: (module: string) => string | null
}

export function compareDiff(input: DiffInput): DiffResult {
  const { index, base, head, gate } = input
  const mod = (id: string): GateModule => ({ id, name: moduleName(index, id) })

  // GD-1：按文件归属的动到的模块（文件数降序，同数按 ID）
  const touched = new Map<string, DiffTouched>()
  const unowned: string[] = []
  for (const c of input.changes) {
    const owners = input.ownersHead.get(c.file) ?? input.ownersBase.get(c.file) ?? []
    if (!owners.length) unowned.push(c.file)
    for (const o of owners) {
      const t = touched.get(o) ?? { module: mod(o), files: [], added: 0, removed: 0 }
      t.files.push(c.file)
      t.added += c.added
      t.removed += c.removed
      touched.set(o, t)
    }
  }
  const touchedList = [...touched.values()]
    .map(t => ({ ...t, files: [...t.files].sort() }))
    .sort((a, b) => b.files.length - a.files.length || (a.module.id < b.module.id ? -1 : 1))

  // GD-2：模块依赖的增减与变方向
  const cyclePairs = new Set(gate.cycles.grew ? gate.cycles.added.flatMap(c => c.members.flatMap(a => c.members.map(b => `${a.id}->${b.id}`))) : [])
  const plannedKeys = new Set(gate.plannedUndescribed.map(u => u.key))
  const dep = (d: ModuleDep, side: DiffInput['head']): DiffDep => {
    const j = layerJudgement(index, d.from, d.to)
    const undescribed = side.undescribed.some(u => u.key === d.key)
    const planned = undescribed && side === head && plannedKeys.has(d.key)
    return {
      key: d.key,
      from: mod(d.from),
      to: mod(d.to),
      files: d.files.length,
      crossesLayer: !!j && j.from !== j.to,
      undescribed: undescribed && !planned,
      ...(planned ? { planned: true } : {}),
      violation: side.violations.some(v => v.status !== 'allowed' && v.from === d.from && v.to === d.to),
      cycle: side === head && cyclePairs.has(d.key),
      anchor: `d:${d.key}`,
    }
  }
  const rev = (d: ModuleDep) => `${d.to}->${d.from}`
  const addedRaw = [...head.moduleDeps.values()].filter(d => !base.moduleDeps.has(d.key))
  const removedRaw = [...base.moduleDeps.values()].filter(d => !head.moduleDeps.has(d.key))
  // 变方向：base 有 A→B 无 B→A，head 反之；只列在 reversed，不再算进增减
  const reversedKeys = new Set(addedRaw.filter(d => removedRaw.some(r => r.key === rev(d))).map(d => d.key))
  const byKey = (a: DiffDep, b: DiffDep) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0)
  const added = addedRaw.filter(d => !reversedKeys.has(d.key)).map(d => dep(d, head)).sort(byKey)
  const removed = removedRaw.filter(d => !reversedKeys.has(rev(d))).map(d => dep(d, base)).sort(byKey)
  const reversed = addedRaw.filter(d => reversedKeys.has(d.key)).map(d => dep(d, head)).sort(byKey)

  // GD-3：未描述依赖的增减（按模块对的键）
  const ub = new Set(base.undescribed.map(u => u.key))
  const uh = new Set(head.undescribed.map(u => u.key))
  const undescribed = { added: [...uh].filter(k => !ub.has(k) && !plannedKeys.has(k)).length, removed: [...ub].filter(k => !uh.has(k)).length }

  // GD-4：涉及的场景与接口
  const ids = touchedList.map(t => t.module.id)
  const scen = [...new Set(ids.flatMap(id => index.scenariosOf.get(id) ?? []))].sort()
  const scenarios = scen.flatMap(id => {
    const s = index.scenarios.get(id)
    return s ? [{ id, name: s.name, steps: s.steps.length }] : []
  })
  const interfaces: DiffResult['interfaces'] = []
  const entryTouched = new Set<string>()
  for (const t of touchedList) {
    const entry = input.entryOf(t.module.id)
    if (!entry || !t.files.includes(entry)) continue
    entryTouched.add(t.module.id)
    for (const x of index.interfaces.values()) if (x.owner === t.module.id) interfaces.push({ id: x.id, name: x.name, owner: t.module, change: 'touched' })
  }
  interfaces.sort((a, b) => (a.id < b.id ? -1 : 1))

  // GD-5：结构上难撤回的（跨层的新依赖、动对外入口、头一回有代码的模块）；同一份描述下不会出现改分层（restratify）
  const structuralHard: DiffResult['structuralHard'] = []
  for (const d of [...added, ...reversed].filter(d => d.crossesLayer))
    structuralHard.push({ kind: 'cross-layer', text: `新增跨层依赖：「${d.from.name}」→「${d.to.name}」`, anchor: d.anchor })
  for (const id of [...entryTouched].sort()) structuralHard.push({ kind: 'interface', text: `改了「${moduleName(index, id)}」的对外入口`, anchor: `m:${id}` })
  const hadFiles = new Set([...input.ownersBase.values()].flat())
  for (const t of touchedList)
    if (!hadFiles.has(t.module.id) && t.files.some(f => input.ownersHead.has(f)))
      structuralHard.push({ kind: 'new-module', text: `「${t.module.name}」头一回有了代码`, anchor: `m:${t.module.id}` })

  const parts = [
    touchedList.length ? `动了 ${touchedList.length} 个模块` : '没有动到有归属的模块',
    added.length || removed.length || reversed.length
      ? `模块依赖新增 ${added.length}、消失 ${removed.length}${reversed.length ? `、变方向 ${reversed.length}` : ''}`
      : '模块依赖没有变化',
    gate.cycles.grew ? '环度上升' : '环没有增加',
  ]
  return {
    summary: parts.join('；'),
    modules: { touched: touchedList, unowned: unowned.sort() },
    deps: { added, removed, reversed },
    cycles: gate.cycles,
    undescribed,
    violations: { added: gate.counts.violations, known: gate.violationsKnown, removed: gate.violationsRemoved },
    scenarios,
    interfaces,
    structuralHard,
  }
}

/** 一边的材料（I1）：同一份描述下这个提交的治理报告、文件归属与源码清单 */
export interface DiffSide {
  report: GovernanceReport
  own: Pick<SourceOwnership, 'owners' | 'ignored'>
  files: Iterable<string>
}

export interface DiffSidesInput {
  /** 同一份描述（I1） */
  index: ModelIndex
  base: DiffSide
  head: DiffSide
  /** 两个提交之间改到的文件（git diff --numstat --no-renames，路径相对源码根），未过滤 */
  changes: readonly ChangedFile[]
  /** head 上各模块的入口文件（G10） */
  entryOf: EntryOf
  /** head 的描述问题（GT-5）；任务视角不取（TV-6），缺省为空 */
  headIssues?: GateInput['headIssues']
  modelDir?: string
  /** C-1(a)：约定草图关系覆盖的新连线（plannedCover），同 `arch gate --sketch`——给了就不算「没描述」、另列 plannedUndescribed（联调 64 A-1） */
  planned?: GateInput['planned']
  /** R3（L-89）：约定新建的模块（plannedNewModules 算好的），原样进 gate 结果 */
  plannedNew?: GateInput['plannedNew']
}

/**
 * GD-1–GD-5 的唯一入口（D8，44 号裁决）：两边的材料 → compareGate 与 compareDiff。`arch diff`（接入层）与任务视角（desk.task）都走这里，
 * 所以「改到的模块 / 新增违规」同一口径：改到的文件只算两边源码清单里、不在忽略清单里的（GD-1），新增违规、环、未描述依赖都取同一份 compareGate
 */
export function diffSides(input: DiffSidesInput): { gate: GateResult; diff: DiffResult } {
  const { index, base, head } = input
  const gate = compareGate({ index, base: base.report, head: head.report, headIssues: input.headIssues ?? [], modelDir: input.modelDir ?? '', planned: input.planned, plannedNew: input.plannedNew })
  const files = new Set([...base.files, ...head.files])
  const ignored = (f: string) => head.own.ignored.has(f) || base.own.ignored.has(f)
  const diff = compareDiff({
    index,
    base: base.report,
    head: head.report,
    gate,
    changes: input.changes.filter(c => files.has(c.file) && !ignored(c.file)),
    ownersHead: head.own.owners,
    ownersBase: base.own.owners,
    entryOf: input.entryOf,
  })
  return { gate, diff }
}
