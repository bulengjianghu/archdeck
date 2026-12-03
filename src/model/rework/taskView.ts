/**
 * 任务视角的叠加分类（TV-3–TV-7，契约 X2 §2.3 / X4 / X5，ADR-0094）：一个 GIX 任务的落点（约定）与实际叠在同一份描述上——
 * 约定 = 草图写了要加 / 改的模块；实际 = 结构差异（X4 §4.1）里动到的模块；偏离 = 外部草图核验（X4 §4.2）对不上的；违规 = 架构检查（X3）新增的违规、环与未描述依赖。
 * D8（44 号裁决）：实际与违规直接消费 `diffSides`（compareGate + compareDiff，`arch diff` 同一份），偏离消费 `checkSketchAgainstHead`（`arch sketch-check --sketch` 同一份），
 * 这里不另算。纯函数：两次加载的治理报告、改动的文件清单怎么来（按提交取事实，I1）在接入层；这里只分类、投影到层次视图、给定位用的层。
 * 换成命令行或导出脚本同样成立，所以在模型层（CLAUDE.md §2.3）；放在交付（返工清单所在的 model.rework）——它只汇总草图核对（意图）与架构治理已有的结果，
 * 治理按白名单不依赖意图、意图按「描述不依赖解释」不依赖治理，两边都能依赖的只有交付（strata.yaml 次序规则）。
 */
import { moduleName } from '../names'
import { compareSketch } from '../intent/check'
import type { SketchCheck, SketchDeviation } from '../intent/types'
import type { PackageEntry } from '../source/types'
import type { LevelView, ModelIndex, SketchEntity } from '../types'
import type { ChangedFile, CodeDeps, DiffResult, GateResult, GovernanceReport, PlannedNewModule } from '../governance'
import { checkSketchAgainstHead, type PlannedNewInput } from './sketchAgainst'

/** TV-1、TV-4：开发服务器给任务视角的源码载荷（GET /source/<项目>/task.json?base=&head=）——head 的清单与事实走 `?at=<head>` 的源码端点；
 * 改到的文件与 `arch diff` 同一条取法（git diff --numstat --no-renames --relative，GD-1） */
export interface TaskSourcePayload {
  base: { ref: string; commit: string; files: string[]; packages: Record<string, PackageEntry>; deps: CodeDeps }
  head: { ref: string; commit: string }
  changed: ChangedFile[]
}

/** 一处违规（X3 新增的）：违规键、两端或环的成员 */
export interface TaskViolation {
  kind: 'rule' | 'cycle' | 'undescribed'
  key: string
  modules: string[]
  text: string
}

/** 一个模块直接带的标记 */
export interface TaskModuleMark {
  /** TV-3：约定要加 / 改 */
  agreed: boolean
  /** TV-4：实际改到的文件数 */
  files: number
  /** TV-5：偏离的稳定键（X4） */
  deviations: string[]
  /** TV-6：违规键（X3） */
  violations: string[]
}

export interface TaskOverlay {
  modules: Map<string, TaskModuleMark>
  agreed: string[]
  actual: string[]
  /** 改到了、没有归属的文件 */
  unowned: string[]
  /** 草图核对的偏离（error / warning；已认可、只提示的 info 不算） */
  deviations: SketchDeviation[]
  violations: TaskViolation[]
  /** 草图本身的核对结果；没有草图为 null */
  sketch: SketchCheck | null
  /** TV-7：架构检查的结论；两边报告不全时为 null */
  verdict: 'green' | 'red' | null
  counts: { agreed: number; actual: number; deviations: number; violations: number }
  /** R3（L-89）：约定新建、代码已落在父模块下的模块（不算偏离，合入后说明书补上） */
  plannedNewModules: PlannedNewModule[]
}

export interface TaskOverlayInput {
  /** head 的描述（两边共用，I1） */
  index: ModelIndex
  /** diffSides 的结果（base 与 head 两份报告都在时）：实际取 diff.modules，违规取 gate（compareDiff 用的同一份） */
  branch: { gate: GateResult; diff: DiffResult } | null
  /** 约定的草图；没有为 null */
  sketch: SketchEntity | null
  /** head 的治理报告：草图核验用它的端口实现者与模块依赖（X24、SK-3，契约 X4 §4.2「核验对象是 I1 在 head 上的加载结果」） */
  headReport?: Pick<GovernanceReport, 'implementers' | 'moduleDeps'> | null
  /** R3（L-89）：约定新建的模块与核对它的连线要用的 head 代码事实（同 `sketch-check --sketch --base`）；没有为 null */
  plannedNew?: PlannedNewInput | null
}

const emptyMark = (): TaskModuleMark => ({ agreed: false, files: 0, deviations: [], violations: [] })

/**
 * TV-3：约定的模块——草图相对描述要加 / 改的模块（compareSketch 当前口径的改动）、草图里写了 designNote 的模块、
 * 草图要加 / 改的关系与写了 designNote 的关系的两端；只留描述里有的模块（草图新建的模块描述里还没有，画布上没有位置，列在偏离里）。
 * 描述里还没有的关系（missing-relation）与模块（missing-module）由 taskOverlay 按草图核对补进落点
 */
export function agreedModules(index: ModelIndex, sketch: SketchEntity): string[] {
  const out = new Set<string>()
  const add = (id: string | undefined) => {
    if (id && index.modules.has(id) && id !== index.rootId) out.add(id)
  }
  const relations = new Map((sketch.def.relations ?? []).map(r => [r.id, r]))
  const cmp = compareSketch(sketch, index, { mode: 'current' })
  for (const c of cmp.changes) {
    if (c.entity === 'module') {
      add(c.id)
      for (const id of c.to ?? []) add(id)
    } else if (c.entity === 'relation') {
      const r = relations.get(c.id) ?? index.relations.get(c.id)
      add(r?.from)
      add(r?.to)
    }
  }
  const walk = (list: readonly { id: string; designNote?: string; children?: unknown }[] | undefined) => {
    for (const m of list ?? []) {
      if (m.designNote) add(m.id)
      walk(m.children as typeof list)
    }
  }
  walk(sketch.def.modules)
  for (const r of sketch.def.relations ?? [])
    if (r.designNote) {
      add(r.from)
      add(r.to)
    }
  return [...out].sort()
}

/** 偏离落在哪些模块：先看 target.modules，再看关系（草图里的或描述里的两端） */
function deviationModules(index: ModelIndex, sketch: SketchEntity, d: SketchDeviation): string[] {
  if (d.target.modules?.length) return d.target.modules.filter(id => index.modules.has(id))
  const id = d.target.relation
  if (!id) return []
  const r = sketch.def.relations?.find(x => x.id === id) ?? index.relations.get(id)
  return r ? [r.from, r.to].filter(m => index.modules.has(m)) : []
}

export function taskOverlay(input: TaskOverlayInput): TaskOverlay {
  const { index, branch, sketch } = input
  const modules = new Map<string, TaskModuleMark>()
  const mark = (id: string) => {
    let m = modules.get(id)
    if (!m) modules.set(id, (m = emptyMark()))
    return m
  }

  // TV-4：实际——结构差异里动到的模块（GD-1：删掉的文件按 base 的归属，一个文件多个归属各记一次）
  const unowned = branch ? [...branch.diff.modules.unowned] : []
  for (const t of branch?.diff.modules.touched ?? []) if (index.modules.has(t.module.id)) mark(t.module.id).files += t.files.length

  // TV-3、TV-5：约定与偏离（偏离 = 外部草图核验的 error / warning；SK-3 降为 info 的不算）
  let check: SketchCheck | null = null
  const deviations: SketchDeviation[] = []
  if (sketch) {
    for (const id of agreedModules(index, sketch)) mark(id).agreed = true
    // SK-6：有 base..head 的结构差异时出「约定外」（与 `arch diff --sketch`、`sketch-check --sketch --base` 同一份）
    const added = branch ? [...branch.diff.deps.added, ...branch.diff.deps.reversed].map(d => ({ key: d.key, from: d.from.id, to: d.to.id, files: d.files })) : null
    const r = checkSketchAgainstHead(index, sketch, { head: input.headReport ?? null, added, planned: input.plannedNew ?? null })
    check = r.check
    // R3：约定新建的模块在画布上还没有位置，它的父模块是落点
    for (const m of r.plannedNewModules) if (index.modules.has(m.parent) && m.parent !== index.rootId) mark(m.parent).agreed = true
    for (const { deviation: d } of r.deviations) {
      if (d.severity === 'info') continue
      deviations.push(d)
      // 草图要加、描述里还没有的关系与模块：它的两端 / 父模块也是落点（约定要加的，同时标偏离）
      const adds = d.code === 'sketch.missing-relation' || d.code === 'sketch.missing-module'
      for (const id of deviationModules(index, sketch, d)) {
        const m = mark(id)
        m.deviations.push(d.key)
        if (adds && id !== index.rootId) m.agreed = true
      }
    }
  }

  // TV-6：违规——X3 新增的违规、新出现的环、新增的未描述依赖
  const violations: TaskViolation[] = []
  const gate = branch?.gate ?? null
  if (gate) {
    for (const v of gate.violations)
      violations.push({ kind: 'rule', key: v.key, modules: [v.from.id, v.to.id], text: `${v.from.name} → ${v.to.name}：${v.rule}` })
    for (const c of gate.cycles.added)
      violations.push({ kind: 'cycle', key: `cycle:${c.members.map(m => m.id).join(',')}`, modules: c.members.map(m => m.id), text: `新出现的环：${c.members.map(m => m.name).join(' → ')}` })
    for (const u of gate.undescribed)
      violations.push({ kind: 'undescribed', key: u.key, modules: [u.from.id, u.to.id], text: `没描述的依赖：${u.from.name} → ${u.to.name}` })
    for (const v of violations) for (const id of v.modules) if (index.modules.has(id)) mark(id).violations.push(v.key)
  }

  const agreed = [...modules].filter(([, m]) => m.agreed).map(([id]) => id)
  const actual = [...modules].filter(([, m]) => m.files > 0).map(([id]) => id)
  return {
    modules,
    agreed,
    actual,
    unowned,
    deviations,
    violations,
    sketch: check,
    verdict: gate ? gate.verdict : null,
    counts: { agreed: agreed.length, actual: actual.length, deviations: deviations.length, violations: violations.length },
    plannedNewModules: sketch ? [...(input.plannedNew?.modules ?? [])] : [],
  }
}

/** TV-8：画布节点上的任务标记——本节点（及子树）里有约定、实际、偏离、违规；色调取最重的（违规 > 偏离） */
export interface TaskNodeMark {
  agreed: boolean
  /** 子树里实际改到的文件数 */
  files: number
  deviations: number
  violations: number
  tone: 'violation' | 'deviation' | null
}

/** TV-8：把直接标记投影到本层的视图节点——节点的模块是标记模块本身或其祖先 */
export function taskNodeMarks(overlay: TaskOverlay, index: ModelIndex, view: Pick<LevelView, 'nodes'>): Map<string, TaskNodeMark> {
  const out = new Map<string, TaskNodeMark>()
  for (const n of view.nodes) {
    if (n.role === 'actor' || n.role === 'more' || !index.modules.has(n.moduleId)) continue
    const acc: TaskNodeMark = { agreed: false, files: 0, deviations: 0, violations: 0, tone: null }
    const dev = new Set<string>()
    const vio = new Set<string>()
    for (const [id, m] of overlay.modules) {
      if (id !== n.moduleId && !(index.pathOf.get(id) ?? []).includes(n.moduleId)) continue
      acc.agreed ||= m.agreed
      acc.files += m.files
      m.deviations.forEach(k => dev.add(k))
      m.violations.forEach(k => vio.add(k))
    }
    acc.deviations = dev.size
    acc.violations = vio.size
    acc.tone = vio.size ? 'violation' : dev.size ? 'deviation' : null
    if (acc.agreed || acc.files || acc.tone) out.set(n.id, acc)
  }
  return out
}

/**
 * TV-2（X5 `m`）：打开即定位的层——涉及模块的最近公共祖先；它本身就是涉及的模块之一（或只有一个模块）时取它的父模块，让它作为节点出现。
 * 不存在的模块丢弃；一个都不剩时为 null（不改层次）
 */
export function taskViewLevel(index: ModelIndex, ids: readonly string[]): string | null {
  const known = ids.filter(id => index.modules.has(id) && id !== index.rootId)
  if (!known.length) return null
  const paths = known.map(id => index.pathOf.get(id) ?? [index.rootId, id])
  let lca = index.rootId
  for (let i = 0; i < paths[0].length; i++) {
    const x = paths[0][i]
    if (paths.every(p => p[i] === x)) lca = x
    else break
  }
  if (known.includes(lca)) return index.modules.get(lca)?.parentId ?? index.rootId
  return lca
}

/** 信息条上的人话：模块名清单（最多 n 个，其余「等 k 个」） */
export function taskModuleNames(index: ModelIndex, ids: readonly string[], n = 3): string {
  const names = ids.slice(0, n).map(id => moduleName(index, id))
  return ids.length > n ? `${names.join('、')} 等 ${ids.length} 个` : names.join('、')
}

/**
 * TV-12（联调 48 C-2，X5 `sel`）：约定草图已加载时，深链的 `sel` 指的是草图里的实体（描述里还没有，X4 偏离的锚点 `r:<草图关系>` / `m:<草图模块>`）——
 * 换成描述里能选中的：草图关系两端都在描述里 → 两端之间的依赖（`d:<从>-><到>`），只有一端在 → 那一端的模块；
 * 草图模块 → 最近的在描述里的祖先（草图里写的父，没有时挂载点）。描述里本来就有的、草图里也没有的给 null（照常「不存在的选中被丢弃」）
 */
export function sketchAnchorTarget(index: ModelIndex, sketch: SketchEntity, anchor: string): { kind: 'module' | 'dep'; id: string } | null {
  const m = /^([mr]):(.+)$/.exec(anchor)
  if (!m) return null
  const [, kind, id] = m
  const known = (x: string) => index.modules.has(x) && x !== index.rootId
  const flat = (list: SketchEntity['def']['modules'] = [], parent?: string): { id: string; parent?: string }[] =>
    list.flatMap(x => [{ id: x.id, parent: x.parent ?? parent }, ...flat(x.children, x.id)])
  const mods = flat(sketch.def.modules)
  const ancestor = (x: string): string | null => {
    for (let cur: string | undefined = x, n = 0; cur && n < 32; n++) {
      if (known(cur)) return cur
      const def = mods.find(d => d.id === cur)
      cur = def ? (def.parent ?? (cur === sketch.def.mount ? undefined : sketch.def.mount)) : cur.includes('.') ? cur.slice(0, cur.lastIndexOf('.')) : undefined
    }
    return null
  }
  if (kind === 'r') {
    if (index.relations.has(id)) return null
    const r = sketch.def.relations?.find(x => x.id === id)
    if (!r) return null
    if (known(r.from) && known(r.to)) return { kind: 'dep', id: `${r.from}->${r.to}` }
    const end = ancestor(r.from) ?? ancestor(r.to)
    return end ? { kind: 'module', id: end } : null
  }
  if (known(id) || !mods.some(d => d.id === id)) return null
  const up = ancestor(id)
  return up ? { kind: 'module', id: up } : null
}
