/**
 * 定位图的内容（SL-1–SL-6，契约 X2，ADR-0094 C2、C5）：画哪些模块、哪些线、各是什么画法——纯函数，只读描述与给定的差异 / 草图核验。
 * 怎么排、怎么画成 SVG 在导出脚本里（ADR-0094「导出走子进程」：布局在视图状态层，接入层不引它）。
 *
 * 三种输入：
 * - 模块（SL-2）：这些模块（涉及）+ 一跳邻居（淡显）+ 它们之间现有的关系；邻居按「对方在最近公共祖先下的那个子模块」提升，邻居之间不画线。
 * - 草图（SL-3，落点图）：草图要加 / 改的模块与关系画目标态（不用虚线，Q3）；草图里已有的模块画涉及，关系另一端是邻居。
 * - 差异（SL-4，差异图）：动到的模块 + 变化的依赖另一端（邻居）+ 新增 / 消失 / 变方向的依赖；违规、成环、没描述的标红（SL-5）；
 *   叠上草图时再加落点，核验的偏差标黄，同一条既黄又红取红。
 */
import { moduleName } from '../names'
import type { ModelIndex, ModuleDef, SketchDef } from '../types'
import type { SketchDeviation } from '../intent/types'
import type { DiffDep, DiffResult } from './branchDiff'
import type { SliceLine, SliceLineState, SliceNode, SliceNodeRole, SliceSpec } from './types'

export type { SliceNodeRole, SliceLineState, SliceNode, SliceLine, SliceSpec } from './types'

export class SliceError extends Error {}

/** 契约 §2.3 的图例（类名 → 人话） */
export const SLICE_LEGEND = [
  { class: 'ax-touched', label: '这次动到的' },
  { class: 'ax-neighbor', label: '相邻的（没动）' },
  { class: 'ax-target', label: '约定要加的' },
  { class: 'ax-existing', label: '现有的交互' },
  { class: 'ax-added', label: '新增的依赖' },
  { class: 'ax-removed', label: '消失的依赖' },
  { class: 'ax-deviation', label: '和约定对不上' },
  { class: 'ax-violation', label: '违反架构规矩' },
] as const

const pathOf = (index: ModelIndex, id: string) => index.pathOf.get(id) ?? []

/** id 落在 set 的哪个成员的子树里（成员本身或其后代）；不在为 undefined */
const memberOf = (index: ModelIndex, set: ReadonlySet<string>, id: string) => [...pathOf(index, id)].reverse().find(x => set.has(x))

/** 邻居的粒度：对方在它与 anchor 的最近公共祖先下的那个子模块（SL-2） */
function liftNeighbor(index: ModelIndex, anchor: string, other: string): string {
  const pa = pathOf(index, anchor)
  const po = pathOf(index, other)
  let i = 0
  while (i < pa.length && i < po.length && pa[i] === po[i]) i++
  return po[Math.min(i, po.length - 1)] ?? other
}

const byId = <T extends { id: string }>(a: T, b: T) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)
const byAnchor = (a: SliceLine, b: SliceLine) => (a.anchor < b.anchor ? -1 : a.anchor > b.anchor ? 1 : 0)

/** SL-2：模块输入 */
export function sliceOfModules(index: ModelIndex, ids: readonly string[], title?: string): SliceSpec {
  if (!ids.length) throw new SliceError('没有给模块（--modules a,b）')
  const missing = ids.filter(id => !index.modules.has(id))
  if (missing.length) throw new SliceError(`模块不存在：${missing.join('、')}`)
  const sel = new Set(ids)
  const nodes = new Map<string, SliceNode>(ids.map(id => [id, { id, name: moduleName(index, id), role: 'touched' }]))
  // 同一对节点（有向）只画一条线，锚点取第一条关系，条数写在标签上
  const pairs = new Map<string, { from: string; to: string; rels: string[] }>()
  for (const r of index.relations.values()) {
    if (!index.modules.has(r.from) || !index.modules.has(r.to)) continue
    const a = memberOf(index, sel, r.from)
    const b = memberOf(index, sel, r.to)
    if (!a && !b) continue
    const from = a ?? liftNeighbor(index, b!, r.from)
    const to = b ?? liftNeighbor(index, a!, r.to)
    if (from === to || pathOf(index, from).includes(to) || pathOf(index, to).includes(from)) continue
    for (const n of [from, to]) if (!nodes.has(n)) nodes.set(n, { id: n, name: moduleName(index, n), role: 'neighbor' })
    const k = `${from}->${to}`
    const p = pairs.get(k) ?? { from, to, rels: [] }
    p.rels.push(r.id)
    pairs.set(k, p)
  }
  const lines: SliceLine[] = [...pairs.values()].map(p => ({
    anchor: `r:${p.rels[0]}`,
    from: p.from,
    to: p.to,
    kind: 'relation',
    state: 'existing',
    ...(p.rels.length > 1 ? { label: `×${p.rels.length}` } : {}),
    title: `「${moduleName(index, p.from)}」→「${moduleName(index, p.to)}」：${p.rels.length} 条交互`,
  }))
  const names = ids.map(id => moduleName(index, id))
  return {
    title: title ?? `「${names.slice(0, 3).join('」「')}」${names.length > 3 ? ` 等 ${names.length} 个模块` : ''}和相邻的模块`,
    nodes: [...nodes.values()].sort(byId),
    lines: lines.sort(byAnchor),
  }
}

/** 草图里的全部模块（含子模块），扁平 */
const flat = (ms: readonly ModuleDef[] = []): ModuleDef[] => ms.flatMap(m => [m, ...flat(m.children)])

/**
 * 偏差落在哪些模块、哪条关系上（标黄，SL-5）：指到关系的只标线（两端模块不标）；缺的模块标它自己（稳定键里的实体），不标挂载点；
 * 已认可或只提示的不标
 */
function deviationMarks(devs: readonly SketchDeviation[]) {
  const live = devs.filter(d => d.severity !== 'info')
  const entity = (d: SketchDeviation) => d.key.slice(d.key.indexOf(':') + 1)
  return {
    modules: new Set(
      live.flatMap(d => (d.target.relation ? [] : d.code === 'sketch.missing-module' || d.code === 'sketch.not-removed' ? [entity(d)] : (d.target.modules ?? []))),
    ),
    relations: new Set(live.flatMap(d => (d.target.relation ? [d.target.relation] : []))),
    // 联调 54 A-2：约定外（SK-6）的偏离指到差异图里那条新增依赖（锚点 d:<从>-><到>，契约 X4 §4.2）
    deps: new Set(live.filter(d => d.code === 'sketch.unplanned' && d.target.modules?.length === 2).map(d => `d:${d.target.modules![0]}->${d.target.modules![1]}`)),
  }
}

/** SL-3：落点——草图要加 / 改的模块与关系；返回节点与线（不含标题），供草图图与差异图共用 */
function landing(index: ModelIndex, def: SketchDef, devs: readonly SketchDeviation[]) {
  const marks = deviationMarks(devs)
  const sketchMods = new Map(flat(def.modules).map(m => [m.id, m]))
  const nameOf = (id: string) => (index.modules.has(id) ? moduleName(index, id) : (sketchMods.get(id)?.name ?? id))
  const nodes = new Map<string, SliceNode>()
  const put = (id: string, role: SliceNodeRole) => {
    const prev = nodes.get(id)
    const rank = { neighbor: 0, touched: 1, target: 2 }
    if (!prev || rank[role] > rank[prev.role]) nodes.set(id, { id, name: nameOf(id), role, ...(marks.modules.has(id) ? { deviation: true as const } : {}) })
  }
  // 草图里新加的（或标了目标态的）模块画目标态；已有的、草图又写了的画涉及
  for (const m of sketchMods.values()) put(m.id, !index.modules.has(m.id) || m.status === 'target' ? 'target' : 'touched')
  const lines: SliceLine[] = []
  for (const r of def.relations ?? []) {
    const cur = index.relations.get(r.id)
    const changed = !cur || cur.from !== r.from || cur.to !== r.to || (cur.type !== r.type && r.type !== 'calls')
    // 只画要加 / 改的关系；没变的关系不画（底稿 §13.2），偏差标了的照画
    if (!changed && !marks.relations.has(r.id)) continue
    // 联调 54 A-4：要加 / 改的关系，from 端是这次动到的（画「涉及」）；to 端只是被连上的，没在草图节点里时画相邻
    if (changed && (index.modules.has(r.from) || sketchMods.has(r.from))) put(r.from, 'touched')
    for (const e of [r.from, r.to]) if (!nodes.has(e) && (index.modules.has(e) || sketchMods.has(e))) put(e, 'neighbor')
    if (!nodes.has(r.from) || !nodes.has(r.to)) continue
    lines.push({
      anchor: `r:${r.id}`,
      from: r.from,
      to: r.to,
      kind: 'relation',
      state: changed ? 'target' : 'existing',
      ...(marks.relations.has(r.id) ? { deviation: true as const } : {}),
      title: `约定：「${nameOf(r.from)}」→「${nameOf(r.to)}」${cur ? (changed ? '（改）' : '') : '（新加）'}`,
    })
  }
  // 偏差只指到模块、不在草图节点里的（如多出的子模块）也画出来
  for (const id of marks.modules) if (!nodes.has(id) && index.modules.has(id)) put(id, 'touched')
  return { nodes, lines }
}

/** SL-3：草图输入（落点图）；devs 为外部草图核验的偏差（可空） */
export function sliceOfSketch(index: ModelIndex, def: SketchDef, devs: readonly SketchDeviation[] = [], title?: string): SliceSpec {
  const { nodes, lines } = landing(index, def, devs)
  if (!nodes.size) throw new SliceError(`草图「${def.id}」里没有模块，也没有要加或改的关系`)
  return { title: title ?? '约定要动的地方', nodes: [...nodes.values()].sort(byId), lines: lines.sort(byAnchor) }
}

/** 一条依赖线的红标签（SL-5：违规 ＞ 成环 ＞ 没描述） */
const redLabel = (d: DiffDep) => (d.violation ? (d.crossesLayer ? '越层' : '违规') : d.cycle ? '成环' : d.undescribed ? '没描述' : undefined)

/** SL-4：差异输入（差异图）；有草图时叠落点（SL-5） */
export function sliceOfDiff(
  index: ModelIndex,
  diff: Pick<DiffResult, 'modules' | 'deps'>,
  sketch?: { def: SketchDef; deviations: readonly SketchDeviation[] },
  title?: string,
): SliceSpec {
  const nodes = new Map<string, SliceNode>()
  const lines: SliceLine[] = []
  for (const t of diff.modules.touched) nodes.set(t.module.id, { id: t.module.id, name: t.module.name, role: 'touched' })
  const depLine = (d: DiffDep, state: SliceLineState, how: string): SliceLine => {
    const red = state !== 'removed' && (d.violation || d.cycle || d.undescribed)
    const label = state === 'removed' ? undefined : redLabel(d)
    return {
      anchor: d.anchor,
      from: d.from.id,
      to: d.to.id,
      kind: 'dep',
      state,
      ...(red ? { violation: true as const } : {}),
      ...(label ? { label } : {}),
      title: `${how}依赖：「${d.from.name}」→「${d.to.name}」（${d.files} 处）${d.crossesLayer ? '，跨层' : ''}${d.violation ? '，违反架构规矩' : ''}${d.cycle ? '，在新出现的环上' : ''}${d.undescribed ? '，描述里没有这条交互' : ''}${d.planned ? '，约定内的新连线、描述待跟上' : ''}`,
    }
  }
  for (const d of diff.deps.added) lines.push(depLine(d, 'added', '新增'))
  for (const d of diff.deps.reversed) lines.push(depLine(d, 'added', '变方向的'))
  for (const d of diff.deps.removed) lines.push(depLine(d, 'removed', '消失的'))
  for (const l of lines)
    for (const [id, name] of [
      [l.from, moduleName(index, l.from)],
      [l.to, moduleName(index, l.to)],
    ])
      if (!nodes.has(id)) nodes.set(id, { id, name, role: 'neighbor' })
  // 线的两端是违规时，涉及的模块不另标红（红只在线上，SL-5）
  if (sketch) {
    const land = landing(index, sketch.def, sketch.deviations)
    for (const [id, n] of land.nodes) {
      const prev = nodes.get(id)
      if (!prev) nodes.set(id, n)
      else nodes.set(id, { ...prev, ...(n.role === 'target' ? { role: 'target' as const } : {}), ...(n.deviation ? { deviation: true as const } : {}) })
    }
    for (const l of land.lines) if (!lines.some(x => x.anchor === l.anchor)) lines.push(l)
    const unplanned = deviationMarks(sketch.deviations).deps
    for (let i = 0; i < lines.length; i++) if (lines[i].kind === 'dep' && unplanned.has(lines[i].anchor)) lines[i] = { ...lines[i], deviation: true }
  }
  if (!nodes.size) throw new SliceError('两个提交之间没有动到有归属的模块，也没有依赖变化')
  return { title: title ?? '这次改动在结构上做了什么', nodes: [...nodes.values()].sort(byId), lines: lines.sort(byAnchor) }
}

/** 契约 §2.1：图里全部 data-anchor（模块、线），排序去重 */
export const sliceAnchors = (spec: SliceSpec): string[] => [...new Set([...spec.nodes.map(n => `m:${n.id}`), ...spec.lines.map(l => l.anchor)])].sort()
