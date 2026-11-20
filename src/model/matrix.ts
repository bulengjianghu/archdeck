/**
 * 矩阵（MX，ADR-0084；需求 2-3）：当前主语换一个维度的投影——本层模块加框外模块排成行列，答「哪对最多、缺口分布、没画出来的线在哪」。
 * 纯投影：不持有状态、不决定位置（ADR-0080 决策 2）。行 = 发起方，列 = 接收方；行合计 = 出，列合计 = 入（MX-2）。
 *
 * 行列实体（MX-1）：
 * - 本层：根层按层汇总，下钻按带汇总（画布有折叠的带时），可切到模块粒度；没声明分层的层次总是模块粒度；
 * - 框外：边界节点按层序方位分上层（排在最前）、同层、下层（排在本层之后）；
 * - 参与者一行一个（只在有出时进行、有入时进列）；本体（写在父模块本身的交互，1-7b）一行。
 * 内容跟随画布三态（MX-3）：主张 = 交互条数（同画布聚合口径 L5，不分类型）；事实 = 依赖条数（report.moduleDeps 提升到行列实体，只引类型另计）；
 * 对照 = 交互条数加差异标记，读 levelContrast 的同一份结果（C5，四处同源）。共变（MX-6）：格内改画时间耦合（同提交次数，J7）。
 */
import { isInversion, layerUpward, levelTiers } from './governance/tiers'
import { tierOf } from './governance/surface'
import { BODY_ID, bodyNodeId, cellKey, isSingular, pairId, stratumByKey, stratumKey } from './names'
import { bandNodeId, compareKeys, edgeId, hierarchyKey, mapEndpoint } from './project'
import type { Coupling } from './evolution/types'
import type { ContrastPlace, LevelContrast } from './governance/contrast'
import type { GovernanceReport } from './governance/types'
import type { LevelView, MatrixAxis, MatrixCell, MatrixDiff, MatrixGrain, MatrixLens, MatrixOptions, MatrixProjection, MatrixSelection, MatrixSide, MatrixSummary, ModelIndex, RelationEntity, RelationType, StratumEntity } from './types'

/** C5 对照结果里矩阵读的部分（`levelContrast` 的结果直接可传；四处同源） */
export type MatrixContrastInput = Pick<LevelContrast, 'claims' | 'deps'> & { places?: readonly (Pick<ContrastPlace, 'key'> & Partial<Pick<ContrastPlace, 'members'>>)[] }

// 第二十六轮 · 线 D（W-01）：矩阵投影的类型与键的写法是契约，声明在「类型与 Schema」（types.ts、names.ts），呈现层只依赖契约（U10）；这里再导出，原有引用不变
export type {
  MatrixLens,
  MatrixGrain,
  MatrixSummary,
  MatrixSelection,
  MatrixSide,
  MatrixAxisKind,
  MatrixAxis,
  MatrixDiff,
  MatrixCell,
  MatrixProjection,
  MatrixOptions,
} from './types'
export { BODY_ID, bodyNodeId, cellKey, pairId } from './names'

const KIND_RANK: Record<MatrixSide, number> = { actor: 0, up: 1, frame: 2, body: 3, same: 4, down: 5 }

/**
 * MX-7（议）：两字短名——先去掉兄弟名字里两个以上共有的后缀（如「同步」），中文取前两个字、拉丁取前三个字母；
 * 撞名时改取首尾两字；全名不长于两字（拉丁三字母）就用全名。
 */
export function shortNames(labels: readonly string[]): string[] {
  const suffixes = new Map<string, number>()
  for (const l of labels) for (let k = 1; k < l.length - 1; k++) suffixes.set(l.slice(-k), (suffixes.get(l.slice(-k)) ?? 0) + 1)
  const strip = (l: string) => {
    let best = ''
    for (const [s, n] of suffixes) if (n >= 2 && l.endsWith(s) && l.length - s.length >= 2 && s.length > best.length && /[^ -~]/.test(s)) best = s
    return best ? l.slice(0, -best.length) : l
  }
  const cut = (l: string, mode: 0 | 1) => {
    if (/^[ -~]/.test(l)) return l.replace(/\s+/g, '').slice(0, 3)
    const cs = [...l.replace(/\s+/g, '')]
    if (cs.length <= 2) return cs.join('')
    return mode === 0 ? cs.slice(0, 2).join('') : cs[0] + cs[cs.length - 1]
  }
  const first = labels.map(l => cut(strip(l), 0))
  const seen = new Map<string, number>()
  for (const s of first) seen.set(s, (seen.get(s) ?? 0) + 1)
  return labels.map((l, i) => (seen.get(first[i])! > 1 ? cut(strip(l), 1) : first[i]))
}

/**
 * 框外节点的方位（03 第九节裁定 R1，同 L58 / F 给边界节点的 side）：按**顶层的层**比——邻居与当前框在同一个顶层的层里 = 同层（同一层里不同的带仍算同层）；
 * 邻居所在的顶层的层在上 = 上层、在下 = 下层；根没声明分层、或任一端不在声明的层里 = 同层。
 */
export function boundarySide(index: ModelIndex, parentId: string, ext: string): 'up' | 'same' | 'down' {
  const top = (id: string) => index.pathOf.get(id)?.[1]
  const strata = index.strata.get(index.rootId) ?? []
  const orderOf = (id: string) => {
    const t = top(id)
    const s = t ? strata.find(x => x.members.includes(t)) : undefined
    return s ? { key: s.id, order: s.order ?? Infinity } : undefined
  }
  const a = orderOf(parentId)
  const b = orderOf(ext)
  if (!a || !b || a.key === b.key || a.order === b.order) return 'same'
  return b.order < a.order ? 'up' : 'down'
}

/** 视图节点上的方位（F 给边界节点的 side：above / same / below，A-02）；没有时为 undefined */
function sideOnNode(view: LevelView, nodeId: string): 'up' | 'same' | 'down' | undefined {
  const side = (view.nodes.find(n => n.id === nodeId) as { side?: string } | undefined)?.side
  return side === 'above' ? 'up' : side === 'below' ? 'down' : side === 'same' ? 'same' : undefined
}

interface Unit {
  axis: MatrixAxis
  seq: number
}

const nameOf = (index: ModelIndex, id: string) => index.modules.get(id)?.name ?? index.model.actors.find(a => a.id === id)?.name ?? (id === index.rootId ? index.model.system.name : id)

function visibility(index: ModelIndex, opts: MatrixOptions) {
  if (!opts.currentOnly) return () => true
  return (id: string) => !(index.pathOf.get(id) ?? []).some(p => index.modules.get(p)?.status === 'target')
}

/**
 * MX-1–MX-8：矩阵投影（C7）。
 * @param view 当前层次的画布投影（读它的带、折叠、节点与边：auto 粒度、选中键、聚合口径都以它为准）
 * @param contrast 对照结果（C5 levelContrast），对照态读；没有代码事实时为 null
 * @param report 代码事实，事实态读；没有时为 null
 * @param couples 演化的时间耦合对（EvolutionStats.couplings），共变读
 */
export function matrixProjection(
  index: ModelIndex,
  view: LevelView,
  lens: MatrixLens,
  grain: MatrixGrain,
  contrast: MatrixContrastInput | null,
  report: Pick<GovernanceReport, 'moduleDeps'> | null,
  couples?: readonly Coupling[] | null,
  opts: MatrixOptions = {},
): MatrixProjection {
  const parentId = view.parentId
  const root = parentId === index.rootId
  const visible = visibility(index, opts)
  const layered = view.mode === 'layered' && !!view.bands?.length
  const children = (index.childrenOf.get(parentId) ?? []).filter(visible)
  const strata: StratumEntity[] = layered ? view.bands!.map(b => stratumByKey(index, b.stratum)).filter((s): s is StratumEntity => !!s) : []
  const anyFolded = layered && view.bands!.some(b => b.hiddenCount > 0 && !b.expanded)
  const summary: MatrixSummary = grain === 'module' || !layered ? 'module' : root ? 'layer' : anyFolded ? 'band' : 'module'
  const expand = new Set(opts.expand ?? [])

  // ── 行列实体 ──
  const units = new Map<string, Unit>()
  /** 模块（本层子树里任一深度的端点在本层落到的子模块 / 孙模块）→ 实体 ID */
  const childUnit = new Map<string, string>()
  /** 单成员带的成员 → 带实体（模块粒度时端点恰是成员本身落到这里） */
  const memberSelf = new Map<string, string>()
  let seq = 0
  const add = (axis: MatrixAxis) => {
    if (!units.has(axis.id)) units.set(axis.id, { axis, seq: seq++ })
    return axis.id
  }
  const moduleAxis = (id: string, block: string): MatrixAxis => ({
    id,
    kind: 'module',
    side: 'frame',
    label: nameOf(index, id),
    short: '',
    block,
    select: { kind: 'module', id },
    node: id,
    members: [id],
  })

  const expandable: MatrixProjection['expandable'] = []
  if (layered) {
    const placed = new Set<string>()
    for (const s of strata) {
      const key = stratumKey(index, s)
      const band = bandNodeId(index, s)
      const members = s.members.filter(visible)
      const single = isSingular(s) ? s.members[0] : undefined
      const contents = single ? (index.childrenOf.get(single) ?? []).filter(visible) : members
      members.forEach(m => placed.add(m))
      const asBand = summary !== 'module' && !expand.has(band)
      if (summary === 'band' && contents.length > 1) expandable.push({ id: band, label: s.name, count: contents.length, open: !asBand })
      if (asBand) {
        add({
          id: band,
          kind: summary === 'layer' ? 'layer' : 'band',
          side: 'frame',
          label: s.name,
          short: '',
          block: 'frame',
          select: { kind: 'stratum', id: key },
          node: band,
          members,
        })
        for (const m of members) childUnit.set(m, band)
        continue
      }
      // 模块粒度：带内的内容一行一个；单成员带写在成员本身的端点落到「<成员>（本体）」
      for (const c of contents) {
        add(moduleAxis(c, `band:${band}`))
        if (!single) childUnit.set(c, c)
      }
      if (single) memberSelf.set(single, band)
    }
    // 没进任何层的子模块（未归层）
    for (const c of children)
      if (!placed.has(c)) {
        add(moduleAxis(c, 'unstratified'))
        childUnit.set(c, c)
      }
  } else
    for (const c of children) {
      add(moduleAxis(c, 'frame'))
      childUnit.set(c, c)
    }

  // 端点 → 实体
  const bodyAxis: MatrixAxis = {
    id: BODY_ID,
    kind: 'body',
    side: 'body',
    label: root ? `${nameOf(index, parentId)}（系统本身）` : `本体（${nameOf(index, parentId)}自己）`,
    short: '本体',
    note: '本体',
    block: 'body',
    select: root ? null : { kind: 'module', id: parentId },
    node: bodyNodeId(parentId),
    members: [parentId],
  }
  /** 端点 → 实体（不登记；ensure 才登记，免得被丢弃的关系留下空行） */
  const resolve = (id: string): MatrixAxis | string | null => {
    if (index.actors.has(id)) {
      const a = index.model.actors.find(x => x.id === id)!
      return { id, kind: 'actor', side: 'actor', label: a.name, short: '', note: '参与者', block: 'actor', select: { kind: 'actor', id }, node: id, members: [id] }
    }
    if (!visible(id)) return null
    if (id === parentId) return bodyAxis
    const ep = mapEndpoint(index, parentId, id)
    if (ep.kind === 'skip') return null
    if (ep.kind === 'external') {
      const bid = `boundary:${ep.node}`
      const side = sideOnNode(view, bid) ?? boundarySide(index, parentId, ep.node)
      return {
        id: bid,
        kind: 'boundary',
        side,
        label: nameOf(index, ep.node),
        short: '',
        note: side === 'up' ? '上' : side === 'down' ? '下' : '同',
        block: side,
        select: { kind: 'module', id: ep.node },
        node: bid,
        members: [ep.node],
      }
    }
    if (ep.kind !== 'local') return null
    const c = ep.node
    const direct = childUnit.get(c)
    if (direct) return direct
    // 模块粒度下的单成员带：端点落到成员的子模块，或成员本身
    const band = memberSelf.get(c)
    if (band) {
      const path = index.pathOf.get(id)!
      const depth = (index.pathOf.get(parentId) ?? []).length
      const grand = path[depth + 1]
      if (grand && units.has(grand)) return grand
      const selfId = `${band}#self`
      return {
        id: selfId,
        kind: 'module',
        side: 'frame',
        label: `${nameOf(index, c)}（本体）`,
        short: '',
        block: `band:${band}`,
        select: { kind: 'module', id: c },
        node: band,
        members: [c],
      }
    }
    return null
  }
  const ensure = (x: MatrixAxis | string) => (typeof x === 'string' ? x : add(x))

  // ── 交互（主张、对照、向上） ──
  const upward = upwardRelations(index, view, report)
  const relations = index.model.relations.filter(r => !opts.relationTypes?.length || opts.relationTypes.includes(r.type))
  const cells = new Map<string, MatrixCell & { from: Set<string> }>()
  const cellAt = (row: string, col: string) => {
    const k = cellKey(row, col)
    let c = cells.get(k)
    if (!c) {
      c = { row, col, count: 0, relations: [], deps: [], typeOnly: 0, types: {}, sources: 0, inner: row === col, upward: false, select: null, from: new Set() }
      cells.set(k, c)
    }
    return c
  }
  for (const r of relations) {
    const ends = endsOf(r.from, r.to)
    if (!ends) continue
    const c = cellAt(...ends)
    c.relations.push(r.id)
    c.types[r.type] = (c.types[r.type] ?? 0) + 1
    c.from.add(r.from)
    if (upward.has(r.id)) c.upward = true
  }
  /** 两端都能落到实体且这一对算数时登记两端实体 */
  function endsOf(from: string, to: string, what: 'relation' | 'dep' = 'relation'): [string, string] | null {
    const x = resolve(from)
    const y = resolve(to)
    if (x === null || y === null) return null
    const ax = typeof x === 'string' ? units.get(x)!.axis : x
    const ay = typeof y === 'string' ? units.get(y)!.axis : y
    if (!pairAllowed(ax, ay, what)) return null
    return [ensure(x), ensure(y)]
  }
  /**
   * 同画布：参与者只和本层子树（含本体）之间；框外两端之间的交互不画（L1–L4），依赖照算（画布事实态的「外围」束、对照的处，同 levelContrast）；
   * 同一模块实体内部属于更深层次（汇总实体的内部计入层内 / 带内）
   */
  function pairAllowed(a: MatrixAxis, b: MatrixAxis, what: 'relation' | 'dep') {
    const ka = a.kind
    const kb = b.kind
    if (ka === 'boundary' && kb === 'boundary') return what === 'dep' && a.id !== b.id
    if ((ka === 'actor' && (kb === 'boundary' || kb === 'actor')) || (kb === 'actor' && ka === 'boundary')) return false
    if (a.id === b.id) return ka === 'layer' || ka === 'band'
    return true
  }

  // ── 依赖（事实、对照） ──
  let typeOnlyTotal = 0
  if (report)
    for (const d of report.moduleDeps.values()) {
      const ends = endsOf(d.from, d.to, 'dep')
      if (!ends) continue
      const c = cellAt(...ends)
      c.deps.push(d.key)
      if (tierOf(d.files) === 'type') {
        c.typeOnly++
        if (lens === 'fact') typeOnlyTotal++
      }
    }

  // ── 共变 ──
  const coupleOn = !!opts.couple
  if (coupleOn && couples) {
    const acc = new Map<string, { hashes: Set<string>; pairs: string[]; exact: string | null }>()
    for (const cp of couples) {
      const ends = endsOf(cp.a, cp.b)
      if (!ends || ends[0] === ends[1]) continue
      const [a, b] = ends
      for (const [x, y] of [
        [a, b],
        [b, a],
      ]) {
        const k = cellKey(x, y)
        const hit = acc.get(k) ?? { hashes: new Set<string>(), pairs: [], exact: null }
        cp.commits.forEach(h => hit.hashes.add(h))
        hit.pairs.push(cp.id)
        const ux = units.get(x)!.axis
        const uy = units.get(y)!.axis
        if ([ux.members, uy.members].every(ms => ms.length === 1) && [cp.a, cp.b].sort().join() === [ux.members[0], uy.members[0]].sort().join()) hit.exact = cp.id
        acc.set(k, hit)
      }
    }
    for (const [k, v] of acc) {
      const [row, col] = k.split('|')
      const c = cellAt(row, col)
      const pairs = [...v.pairs].sort((p, q) => (couples.find(x => x.id === q)?.shared ?? 0) - (couples.find(x => x.id === p)?.shared ?? 0))
      c.couple = { shared: v.hashes.size, primary: v.exact ?? pairs[0], pairs }
    }
  }

  // ── 格的数、差异、选中键 ──
  const viewNodes = new Set(view.nodes.map(n => n.id))
  const viewEdges = new Map([...view.edges, ...(view.coreEdges ?? []), ...(view.shelfEdges ?? [])].map(e => [e.id, e]))
  for (const c of cells.values()) {
    c.sources = c.from.size
    const valueDeps = c.deps.length - c.typeOnly
    if (coupleOn) c.count = c.couple?.shared ?? 0
    else if (lens === 'fact') c.count = valueDeps
    else c.count = c.relations.length
    if (lens === 'fact' || coupleOn) c.upward = false
    if (lens === 'contrast' && contrast && !coupleOn) {
      const diff: Partial<Record<MatrixDiff, number>> = {}
      const bump = (k: MatrixDiff) => (diff[k] = (diff[k] ?? 0) + 1)
      for (const id of c.relations) {
        const v = contrast.claims.get(id)?.verdict
        if (v === 'none' || v === 'partial' || v === 'unjudged') bump(v)
      }
      for (const k of c.deps) {
        const d = contrast.deps.get(k)
        if (!d) continue
        if (d.undescribed) bump('undescribed')
        // K29（B-02）：违规按条——新的记 violation、已登记的记 known，同一依赖可两样都有；未解释按依赖、与违规兼有时两样各记
        const fresh = d.violations - d.knownViolations
        if (fresh) diff.violation = (diff.violation ?? 0) + fresh
        if (d.knownViolations) diff.known = (diff.known ?? 0) + d.knownViolations
      }
      if (Object.keys(diff).length) c.diff = diff
      c.quiet = !Object.keys(diff).some(k => k !== 'unjudged')
    }
    c.select = selectionOf(c)
  }
  function selectionOf(c: MatrixCell): MatrixSelection | null {
    if (c.inner) return null
    if (coupleOn) return c.couple ? { kind: 'couple', id: c.couple.primary } : null
    const has = c.count > 0 || c.relations.length > 0 || (lens !== 'claim' && (c.deps.length > 0 || !!c.diff))
    if (!has) return null
    const a = units.get(c.row)!.axis
    const b = units.get(c.col)!.axis
    if (lens === 'claim' && viewNodes.has(a.node) && viewNodes.has(b.node)) {
      const types = Object.keys(c.types) as RelationType[]
      if (types.length === 1) {
        const e = viewEdges.get(edgeId(a.node, b.node, types[0]))
        if (e && e.relationIds.length === c.relations.length) return { kind: 'edge', id: e.id }
      }
    }
    return { kind: 'pair', id: pairId(a.node, b.node) }
  }

  // ── 排序、行列、合计 ──
  const all = [...units.values()].sort((x, y) => {
    const s = KIND_RANK[x.axis.side] - KIND_RANK[y.axis.side]
    if (s) return s
    if (x.axis.kind === 'boundary' && y.axis.kind === 'boundary') return compareKeys(hierarchyKey(index, x.axis.members[0]), hierarchyKey(index, y.axis.members[0]))
    return x.seq - y.seq
  })
  const shorts = shortNames(all.map(u => u.axis.label.replace(/（.*）$/, '')))
  all.forEach((u, i) => (u.axis.short ||= shorts[i]))
  const out = new Map<string, number>()
  const inn = new Map<string, number>()
  let total = 0
  for (const c of cells.values()) {
    out.set(c.row, (out.get(c.row) ?? 0) + c.count)
    inn.set(c.col, (inn.get(c.col) ?? 0) + c.count)
    total += c.count
  }
  /** 这一格在当前态有没有内容（参与者、本体只在有内容时进行列） */
  const relevant = (c: MatrixCell) => (coupleOn ? !!c.couple : lens === 'claim' ? c.relations.length > 0 : lens === 'fact' ? c.deps.length > 0 : c.relations.length > 0 || !!c.diff)
  const touched = (id: string, side: 'row' | 'col') => [...cells.values()].some(c => (side === 'row' ? c.row : c.col) === id && relevant(c))
  const optional = (a: MatrixAxis) => a.kind === 'actor' || a.kind === 'body'
  const rows = all.map(u => u.axis).filter(a => !optional(a) || touched(a.id, 'row'))
  const cols = all.map(u => u.axis).filter(a => !optional(a) || touched(a.id, 'col'))
  const finalCells = new Map<string, MatrixCell>()
  for (const [k, { from: _f, ...c }] of cells) if (c.count > 0 || c.relations.length || c.deps.length || c.couple) finalCells.set(k, c)

  const missing =
    coupleOn && !couples ? '没有演化数据（只有当前版本、且源码在 git 仓库里时才有）' : lens !== 'claim' && !report ? '没有代码事实' : lens === 'contrast' && !contrast ? '对照结果还没有接入：格里暂不标差异' : null

  // 任意 ID → 实体
  const axisOf = (id: string): string | null => {
    if (units.has(id)) return id
    if (id.startsWith('boundary:')) return units.has(id) ? id : null
    if (id.startsWith('body:')) return units.has(BODY_ID) ? BODY_ID : null
    if (id.startsWith('more:')) return null
    if (id.startsWith('s:')) {
      const s = stratumByKey(index, id.slice(2))
      const m = s?.members.find(x => childUnit.has(x))
      return m ? (childUnit.get(m) ?? null) : null
    }
    if (!index.modules.has(id) && !index.actors.has(id)) return null
    const ep = mapEndpoint(index, parentId, id)
    if (ep.kind === 'skip') return id === parentId && units.has(BODY_ID) ? BODY_ID : null
    if (ep.kind === 'external') return units.has(`boundary:${ep.node}`) ? `boundary:${ep.node}` : null
    if (ep.kind === 'actor') return units.has(ep.node) ? ep.node : null
    const direct = childUnit.get(ep.node)
    if (direct && units.has(direct)) return direct
    const band = memberSelf.get(ep.node)
    if (band) {
      const path = index.pathOf.get(id)!
      const grand = path[(index.pathOf.get(parentId) ?? []).length + 1]
      if (grand && units.has(grand)) return grand
      return units.has(`${band}#self`) ? `${band}#self` : null
    }
    return null
  }

  /** 一个视图节点在矩阵里对应的全部实体：带节点在模块粒度下是带里的每个模块，「+N」占位是折进去的每个模块 */
  const axesOf = (id: string): string[] => {
    if (units.has(id)) return [id]
    const block = [...units.values()].filter(u => u.axis.block === `band:${id}`).map(u => u.axis.id)
    if (block.length) return block
    if (id.startsWith('more:'))
      return [
        ...new Set(
          Object.entries(view.alias ?? {})
            .filter(([, v]) => v === id)
            .map(([k]) => axisOf(k))
            .filter((x): x is string => !!x),
        ),
      ]
    const one = axisOf(id)
    return one ? [one] : []
  }

  return {
    lens,
    couple: coupleOn,
    summary,
    root,
    rows,
    cols,
    cells: finalCells,
    out,
    in: inn,
    total,
    typeOnly: typeOnlyTotal,
    expandable,
    canModule: layered,
    missing,
    axisOf,
    axesOf,
  }
}

/**
 * MX-5（K22，裁决 40）：本层不是控制反转的向上交互——分层总览按声明的层（layerUpward），普通层次按依赖深度（levelTiers，要代码事实）。
 * 画布的「向上」记号与这里同一个判法。
 */
export function upwardRelations(index: ModelIndex, view: LevelView, report: Pick<GovernanceReport, 'moduleDeps'> | null): Set<string> {
  const out = new Set<string>()
  const edges = view.mode === 'layered' ? layerUpward(index, view) : report ? (levelTiers(index, view, report)?.upward ?? []) : []
  for (const e of edges) for (const id of e.relations) out.add(id)
  // 防御：只收不是控制反转的
  for (const id of out) {
    const r: RelationEntity | undefined = index.relations.get(id)
    if (!r || isInversion(r)) out.delete(id)
  }
  return out
}

/** 选中 / 悬停对象在矩阵里对应的格与行列（MX-4：画布上选中或悬停一束，矩阵里同一格亮起） */
export function matrixTargets(
  m: MatrixProjection,
  sel: { kind: string; id: string } | null | undefined,
  view: Pick<LevelView, 'edges' | 'coreEdges' | 'shelfEdges'>,
): { cells: string[]; axes: string[] } {
  if (!sel) return { cells: [], axes: [] }
  const byRelations = (ids: readonly string[]) => [...m.cells.values()].filter(c => c.relations.some(r => ids.includes(r))).map(c => cellKey(c.row, c.col))
  switch (sel.kind) {
    case 'pair': {
      const [a, b] = sel.id.split('=>')
      const xs = m.axesOf(a)
      const ys = m.axesOf(b)
      if (xs.length === 1 && ys.length === 1) return { cells: [cellKey(xs[0], ys[0])], axes: [] }
      // 带对带（或占位）：带里有内容的那些格
      return { cells: xs.flatMap(x => ys.map(y => cellKey(x, y))).filter(k => m.cells.has(k)), axes: [] }
    }
    case 'edge': {
      const e = [...view.edges, ...(view.coreEdges ?? []), ...(view.shelfEdges ?? [])].find(x => x.id === sel.id)
      return { cells: e ? byRelations(e.relationIds) : [], axes: [] }
    }
    case 'relation':
      return { cells: byRelations([sel.id]), axes: [] }
    case 'dep': {
      const [a, b] = sel.id.split('->')
      const hit = [...m.cells.values()].filter(c => c.deps.includes(sel.id)).map(c => cellKey(c.row, c.col))
      if (hit.length) return { cells: hit, axes: [] }
      const x = m.axisOf(a)
      const y = m.axisOf(b)
      return x && y ? { cells: [cellKey(x, y)], axes: [] } : { cells: [], axes: [] }
    }
    case 'couple': {
      const hit = [...m.cells.values()].filter(c => c.couple?.pairs.includes(sel.id)).map(c => cellKey(c.row, c.col))
      if (hit.length) return { cells: hit, axes: [] }
      const [a, b] = sel.id.split('~')
      const x = m.axisOf(a)
      const y = m.axisOf(b)
      return x && y ? { cells: [cellKey(x, y), cellKey(y, x)], axes: [] } : { cells: [], axes: [] }
    }
    case 'module':
    case 'actor': {
      const x = m.axisOf(sel.id)
      return { cells: [], axes: x ? [x] : [] }
    }
    case 'stratum': {
      const x = m.rows.find(a => a.select?.kind === 'stratum' && a.select.id === sel.id)
      return { cells: [], axes: x ? [x.id] : [] }
    }
    default:
      return { cells: [], axes: [] }
  }
}

/** 定位（C7 locate）：行（视图节点或模块 ID）与格（`<from>=><to>`）在矩阵里对应的实体与格 */
export function matrixLocate(m: MatrixProjection, rows: readonly string[], pairs: readonly string[] = []): { rows: string[]; cells: string[] } {
  const rs = [...new Set(rows.flatMap(r => m.axesOf(r)))]
  const cs: string[] = []
  for (const p of pairs) {
    const [a, b] = p.split('=>')
    const xs = m.axesOf(a)
    const ys = m.axesOf(b)
    if (xs.length === 1 && ys.length === 1) cs.push(cellKey(xs[0], ys[0]))
    else cs.push(...xs.flatMap(x => ys.map(y => cellKey(x, y))).filter(k => m.cells.has(k)))
  }
  return { rows: rs, cells: cs }
}

/**
 * L62（ADR-0086；Codex 第 8 条修订）：根层层带头的「层内 N」= 矩阵按层汇总时对角格的数——同一次 matrixProjection（同三态、同过滤），
 * 这一层内部的全部交互（事实态为值依赖），含更深一层内部的。层带视图节点 ID → 条数；没有按层汇总的轴时为空表
 */
export function layerInnerCounts(
  index: ModelIndex,
  view: LevelView,
  lens: MatrixLens,
  report: Pick<GovernanceReport, 'moduleDeps'> | null,
  opts: Pick<MatrixOptions, 'relationTypes' | 'currentOnly'> = {},
): Map<string, number> {
  const out = new Map<string, number>()
  if (view.mode !== 'layered') return out
  const m = matrixProjection(index, view, lens, 'auto', null, report, null, opts)
  for (const a of m.rows) if (a.kind === 'layer') out.set(a.node, m.cells.get(cellKey(a.id, a.id))?.count ?? 0)
  return out
}
