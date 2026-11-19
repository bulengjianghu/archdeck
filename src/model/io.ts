/**
 * IO（ADR-0085，第二十六轮 2-2）：输入输出——视图区二级图「端口行」的纯投影。
 *
 * 二级图是当前主语换一个维度的投影（ADR-0080）：不持有状态、不决定位置，只读描述（关系、分层）与端口次序（C4 portOrder，只由描述决定）。
 * - 一个模块（IO-1）：以它为中心的一跳；一行一个端口，次序逐个等于 portOrder；左列调用方（框外的按视图节点折叠、可展开），右列进到哪个子模块与调出到哪；
 * - 下钻（IO-1）：同一个模块，模块就是当前层次的父模块；
 * - 一层（IO-3）：只画层的边界——谁进来、进到哪个成员、从哪个成员出去、到哪；成员按「有外部入口 / 只有外部出口」分组，没有边界交互的单列一行，层内关系只给条数；
 * - 根层不提供（IO-6）。
 * 端口命中（IO-2）：交互写的接口对上端口（经交互散开数据 D7）；对不上的进伪端口——模块有描述到的端口时进「本体 · 表面未描述」（`<模块>#body`），
 * 模块一个端口也没有时按来源列（`<模块>#from:<来源视图节点>`，来源次序 = 视图节点次序）。
 * 模型层：不依赖视图状态层，主语与端口次序、散开数据都由调用方给出（同签名 C7）。
 */
import { isSingular, moduleName, stratumByKey } from './names'
import { mapEndpoint } from './project'
import { RELATION_TYPES, type LevelView, type ModelIndex, type RelationEntity, type RelationType } from './types'
import type { ElementKind, InteractionBundle } from './governance/types'
import type { PortEntry } from './ports/order'

// ── 输入：端口次序（C4 portOrder）、散开数据、主语 ──

/** C4（K25，ADR-0082）：端口条目与组，读 `model/ports/order.ts` 的 portOrder */
export type IoPortEntry = PortEntry
export type IoPortGroup = { child: string | null; ports: readonly PortEntry[] }
/** 一个模块的端口次序（调用方绑定 portOrder 与表面） */
export type IoPorts = (moduleId: string) => readonly IoPortGroup[]
/** D7：交互束按接收方表面散开（调用方绑定 interactionBundle 与接收方表面） */
export type IoSpreads = (receiver: string, relationIds: readonly string[]) => InteractionBundle
/** 主语（视图状态层 Selection 的形状；模型层不引视图状态层） */
export interface IoSubject {
  kind: string
  id: string
}

// ── 输出 ──

/** 一方相对当前层次的方位：层内（当前层次的兄弟）、上层 / 同层 / 下层（按祖先的分层）、框外（没有分层可比）、参与者 */
export type IoSide = 'inside' | 'upper' | 'same' | 'lower' | 'outside' | 'actor'

/** 一个实际端点（展开折叠的一方时列出） */
export interface IoEnd {
  id: string
  name: string
  relations: string[]
}

/** 一方：调用方或被调方，按当前视图的节点归并（IO-4：框外的按层折叠成芯片，点开展开成实际端点） */
export interface IoParty {
  /** 视图节点 ID（框外为 `boundary:<模块>`，参与者为它自己；多成员带里的模块为带节点，所以几方可同一节点） */
  node: string
  /** 视图节点对应的模块或参与者 ID */
  module: string
  name: string
  side: IoSide
  /** 方位的字样：「<父> 内」「上层」「同层」「下层」「框外」「参与者」 */
  sideLabel: string
  /** 经这一方的交互（条数即长度），按描述顺序 */
  relations: string[]
  /** 出现的交互类型，按图例顺序 */
  types: RelationType[]
  /** 实际端点（视图节点是端点的祖先时不止一个），按描述顺序首次出现 */
  ends: IoEnd[]
  /** 视图节点是端点的祖先（芯片可展开） */
  folded: boolean
  /** 这一方与对面在画布上的那一束（选中 / 悬停键 b: 的 id，`<从>=><到>`）；对面不是当前视图的节点时不给 */
  pair?: string
}

/** 一个端口行（IO-1） */
export interface IoPortRow {
  /** 选中键 p: 的 id：接口 ID，或伪端口 `<模块>#body`、`<模块>#from:<来源视图节点>` */
  key: string
  name: string
  kind: ElementKind | null
  interfaceId?: string
  /** 表面描述到了（false = 表面未描述） */
  described: boolean
  pseudo?: 'body' | 'from'
  /** 经这个端口进来的调用方 */
  callers: IoParty[]
  /** 进来的交互条数 */
  in: number
  relations: string[]
  /** 伪端口：交互实际落到的子模块（落在模块本身不列） */
  into: string[]
}

/** 一组：一个子模块（或本体）的端口与从它调出的 */
export interface IoGroup {
  child: string | null
  /** 子模块名；本体为「本体」 */
  name: string
  /** 子模块在当前视图里的节点（下钻时是画布上的节点）；没有为 null */
  node: string | null
  ports: IoPortRow[]
  /** 从这一组调出到哪（被调方，按视图节点归并） */
  calls: IoParty[]
  out: number
  outRelations: string[]
}

export interface IoModuleProjection {
  kind: 'module'
  module: string
  name: string
  /** 下钻：模块就是当前层次的父模块 */
  drill: boolean
  groups: IoGroup[]
  /** 全部端口行的键，按显示次序（= portOrder 次序，伪端口在其后） */
  ports: string[]
  in: number
  out: number
  /** 子模块之间的交互条数（不画） */
  inner: number
}

/** 一层的一个成员行（IO-3） */
export interface IoLayerRow {
  /** 成员模块 ID；落在层模块本身的为层模块 ID（本体行） */
  module: string
  /** 成员在当前视图里的节点；没有为 null */
  node: string | null
  name: string
  body?: true
  /** 所在的带（层 ID）；没有为 null */
  band: string | null
  /** 只算跨边界的 */
  in: number
  out: number
  callers: IoParty[]
  targets: IoParty[]
}

export interface IoLayerProjection {
  kind: 'layer'
  /** 层模块 ID；层（多成员带）主语为层的全局键 */
  module: string
  name: string
  /** 有外部入口：组内按带序，同带按框外调入条数降序 */
  entry: IoLayerRow[]
  /** 只有外部出口：同上 */
  exitOnly: IoLayerRow[]
  /** 没有边界交互的成员，按声明顺序 */
  idle: { module: string; name: string }[]
  /** 层内（成员之间）的交互条数 */
  inner: number
  /** 层内交互所在的成员对（`<从>=><到>`，视图节点），定位矩阵用 */
  innerPairs: string[]
  /** 成员的视图节点（定位矩阵的行） */
  members: string[]
  in: number
  out: number
  /** 全部进来的调用方 / 出去的被调方，按视图节点归并 */
  callers: IoParty[]
  targets: IoParty[]
}

export type IoProjection = IoModuleProjection | IoLayerProjection

// ── 工具 ──

const BODY = '#body'
const FROM = '#from:'
export const bodyPortKey = (moduleId: string): string => `${moduleId}${BODY}`
export const fromPortKey = (moduleId: string, sourceNode: string): string => `${moduleId}${FROM}${sourceNode}`
/** 伪端口键的模块（不是伪端口为 null） */
export const pseudoPortModule = (key: string): string | null => {
  const i = key.indexOf('#')
  return i > 0 && (key.slice(i) === BODY || key.slice(i).startsWith(FROM)) ? key.slice(0, i) : null
}

const within = (index: ModelIndex, a: string, b: string): boolean => !!index.pathOf.get(a)?.includes(b)

/** 层模块：它是单成员层（同主语条「层」徽标的口径） */
export const isLayerModule = (index: ModelIndex, id: string): boolean => (index.stratumOf.get(id)?.members.length ?? 0) === 1

/** IO-6：当前层次能不能看输入输出；能为 null，否则为原因 */
export function ioAvailability(index: ModelIndex, view: Pick<LevelView, 'parentId'>): string | null {
  return view.parentId === index.rootId ? '根层不提供输入输出' : null
}

/** 模块的子模块次序：子层带序、带内按声明顺序，没分带的子模块按声明顺序在后（同 C4 的组序） */
function childOrder(index: ModelIndex, moduleId: string): string[] {
  const out: string[] = []
  for (const s of index.strata.get(moduleId) ?? []) for (const m of s.members) if (!out.includes(m)) out.push(m)
  for (const c of index.childrenOf.get(moduleId) ?? []) if (!out.includes(c)) out.push(c)
  return out
}

/** owner 在 m 之下的那一级子模块；是 m 本身为 null */
function childUnder(index: ModelIndex, m: string, id: string): string | null {
  const p = index.pathOf.get(id) ?? []
  const i = p.indexOf(m)
  return i >= 0 && i + 1 < p.length ? p[i + 1] : null
}

/** 一个端点在当前视图里的节点与方位 */
interface Placed {
  node: string
  module: string
  side: IoSide
  folded: boolean
}

/** 边界节点 side 字段（A-02 的写法）→ 方位 */
const SIDE_OF_NODE: Record<string, IoSide> = { above: 'upper', same: 'same', below: 'lower', upper: 'upper', lower: 'lower' }

function placer(index: ModelIndex, view: LevelView) {
  const parent = view.parentId
  const parentName = moduleName(index, parent)
  const nodes = new Set(view.nodes.map(n => n.id))
  const order = new Map(view.nodes.map((n, i) => [n.id, i] as const))
  /**
   * 框外节点 X 相对当前层次的方位（议）：按顶层的层（根的分层）比——X 与当前层次在同一个顶层模块里为同层；
   * 不同的顶层模块按根的层序（自上而下）比上层 / 下层；根没有分层或其一不在层里为框外（同原型 3、4、5 号的芯片字样）
   */
  const sideOf = (x: string): IoSide => {
    const tx = index.pathOf.get(x)?.[1]
    const tp = index.pathOf.get(parent)?.[1]
    if (!tx || !tp) return 'outside'
    if (tx === tp) return 'same'
    const a = index.stratumOf.get(tx)
    const b = index.stratumOf.get(tp)
    if (!a || !b || a.parent !== b.parent) return 'outside'
    const oa = a.order ?? 0
    const ob = b.order ?? 0
    return oa < ob ? 'upper' : oa > ob ? 'lower' : 'same'
  }
  // R1（03 §9）：边界节点上有方位（F 的 side，按顶层的层比）就读它，没有时用 sideOf 兜底（同一口径）
  const sideField = new Map(view.nodes.flatMap(n => ((n as { side?: string }).side ? [[n.id, (n as { side?: string }).side!] as const] : [])))
  const place = (id: string): Placed => {
    const e = mapEndpoint(index, parent, id)
    if (e.kind === 'actor') return { node: id, module: id, side: 'actor', folded: false }
    if (e.kind === 'local') {
      const node = view.alias?.[e.node] ?? e.node
      return { node, module: e.node, side: 'inside', folded: !e.exact || node !== e.node }
    }
    if (e.kind === 'external') {
      const node = `boundary:${e.node}`
      return { node, module: e.node, side: SIDE_OF_NODE[sideField.get(node) ?? ''] ?? sideOf(e.node), folded: !e.exact }
    }
    return { node: parent, module: parent, side: 'inside', folded: false }
  }
  const label = (side: IoSide): string =>
    side === 'inside' ? `${parentName} 内` : { upper: '上层', same: '同层', lower: '下层', outside: '框外', actor: '参与者' }[side]
  const rank = (node: string) => order.get(node) ?? Number.MAX_SAFE_INTEGER
  return { place, label, rank, has: (n: string) => nodes.has(n) }
}

type Placer = ReturnType<typeof placer>

/**
 * IO-4：把一组交互按「另一端」归并成各方——另一端映射到当前视图的节点，同一节点一方；
 * 次序 = 视图节点次序（不按条数，宽度与折叠不改它）；pairOf 给出这一方与对面在画布上的束键。
 */
function parties(
  index: ModelIndex,
  pl: Placer,
  rels: readonly RelationEntity[],
  otherEnd: (r: RelationEntity) => string,
  pairOf: (node: string, r: RelationEntity) => string | undefined,
): IoParty[] {
  const by = new Map<string, IoParty & { typeSet: Set<RelationType> }>()
  for (const r of rels) {
    const end = otherEnd(r)
    const p = pl.place(end)
    // 层内的按模块分（同一条带的几个模块在画布上是一个带节点，在这里各是一方）；框外、参与者按视图节点
    const key = p.side === 'inside' ? p.module : p.node
    let x = by.get(key)
    if (!x) {
      x = {
        node: p.node,
        module: p.module,
        name: moduleName(index, p.module),
        side: p.side,
        sideLabel: pl.label(p.side),
        relations: [],
        types: [],
        ends: [],
        folded: p.folded,
        typeSet: new Set(),
      }
      const pair = pairOf(p.node, r)
      if (pair) x.pair = pair
      by.set(key, x)
    }
    x.relations.push(r.id)
    x.typeSet.add(r.type)
    const hit = x.ends.find(e => e.id === end)
    if (hit) hit.relations.push(r.id)
    else x.ends.push({ id: end, name: moduleName(index, end), relations: [r.id] })
    if (end !== p.module) x.folded = true
  }
  return [...by.values()]
    .sort((a, b) => pl.rank(a.node) - pl.rank(b.node) || pl.rank(a.module) - pl.rank(b.module) || a.name.localeCompare(b.name))
    .map(({ typeSet, ...x }) => ({ ...x, types: RELATION_TYPES.filter(t => typeSet.has(t)) }))
}

const bySeq = (a: RelationEntity, b: RelationEntity) => a.seq - b.seq

// ── 一个模块（IO-1、IO-2） ──

function moduleProjection(index: ModelIndex, view: LevelView, m: string, ports: IoPorts, spreads: IoSpreads): IoModuleProjection {
  const pl = placer(index, view)
  const drill = m === view.parentId
  const inside = (x: string) => within(index, x, m)
  const all = [...index.relations.values()].sort(bySeq)
  const inbound = all.filter(r => !inside(r.from) && inside(r.to))
  const outbound = all.filter(r => inside(r.from) && !inside(r.to))
  const inner = all.filter(r => inside(r.from) && inside(r.to) && childUnder(index, m, r.from) !== childUnder(index, m, r.to)).length
  // 主语在视图里的节点：下钻时对面是子模块的节点，否则是主语自己的节点
  const self = drill ? null : pl.place(m).node
  const nodeOfChild = (c: string | null) => (drill && c ? pl.place(c).node : null)
  const target = (r: RelationEntity, end: string) => (drill ? nodeOfChild(childUnder(index, m, end)) : self)
  const pairIn = (node: string, r: RelationEntity) => {
    const t = target(r, r.to)
    return t && pl.has(t) && pl.has(node) ? `${node}=>${t}` : undefined
  }
  const pairOut = (node: string, r: RelationEntity) => {
    const t = target(r, r.from)
    return t && pl.has(t) && pl.has(node) ? `${t}=>${node}` : undefined
  }

  // 端口次序（C4）：深拷贝成可变的组
  // B 的表面未描述伪端口（`<模块>#from:<来源模块>`，按 seq）换成按视图算的（来源换成层内模块或视图节点、次序按视图节点，C4、E-01）
  const groups0 = ports(m)
    .map(g => ({ child: g.child, ports: g.ports.filter(p => p.described || !p.key.startsWith(`${m}${FROM}`)) }))
    .filter(g => g.ports.length)
  const entryOf = new Map<string, IoPortEntry>()
  for (const g of groups0) for (const p of g.ports) if (p.interfaceId && !entryOf.has(p.interfaceId)) entryOf.set(p.interfaceId, p)
  const anyDescribed = groups0.some(g => g.ports.some(p => p.described))

  // IO-2：交互 → 端口键；按来源的伪端口，来源是层内的模块或框外、参与者的视图节点（同调用方的归并）
  const sourceOf = (id: string) => {
    const p = pl.place(id)
    return p.side === 'inside' ? p.module : p.node
  }
  const spread = spreads(m, inbound.map(r => r.id))
  const elementOf = new Map(spread.items.map(i => [i.relation, i.element] as const))
  const keyOf = new Map<string, string>()
  for (const r of inbound) {
    const el = elementOf.get(r.id)
    const hit = (el?.interfaceId && entryOf.get(el.interfaceId)) || (r.interface && entryOf.get(r.interface)) || null
    keyOf.set(r.id, hit ? hit.key : anyDescribed ? bodyPortKey(m) : fromPortKey(m, sourceOf(r.from)))
  }

  // 伪端口：端口次序里没有的补进本体组（本体在后、来源按视图节点次序）
  const known = new Set(groups0.flatMap(g => g.ports.map(p => p.key)))
  const extra = [...new Set(inbound.map(r => keyOf.get(r.id)!))].filter(k => !known.has(k))
  if (extra.length) {
    let body = groups0.find(g => g.child === null)
    if (!body) groups0.push((body = { child: null, ports: [] }))
    const rankOf = (k: string) => {
      if (k.endsWith(BODY)) return -1
      const src = k.slice(k.indexOf(FROM) + FROM.length)
      return pl.rank(pl.has(src) ? src : pl.place(src).node) * 4096 + pl.rank(src)
    }
    for (const k of extra.sort((a, b) => rankOf(a) - rankOf(b) || a.localeCompare(b))) {
      const isBody = k.endsWith(BODY)
      body.ports.push({ key: k, name: isBody ? '本体' : moduleName(index, k.slice(k.indexOf(FROM) + FROM.length).replace(/^boundary:/, '')), kind: 'operation', described: false })
    }
  }
  // 调出的子模块若端口次序里没有这一组，按子模块次序插入（本体在最后）
  const outChildren = new Set(outbound.map(r => childUnder(index, m, r.from)))
  const order = childOrder(index, m)
  const pos = (c: string | null) => (c === null ? Number.MAX_SAFE_INTEGER : order.indexOf(c) < 0 ? Number.MAX_SAFE_INTEGER - 1 : order.indexOf(c))
  for (const c of outChildren) {
    if (groups0.some(g => g.child === c)) continue
    const i = groups0.findIndex(g => pos(g.child) > pos(c))
    groups0.splice(i < 0 ? groups0.length : i, 0, { child: c, ports: [] })
  }

  const groups: IoGroup[] = groups0.flatMap(g => {
    const rows: IoPortRow[] = g.ports.map(p => {
      const rels = inbound.filter(r => keyOf.get(r.id) === p.key)
      const pseudo = p.key.endsWith(BODY) ? ('body' as const) : p.key.includes(FROM) && pseudoPortModule(p.key) === m ? ('from' as const) : undefined
      return {
        key: p.key,
        name: p.name,
        kind: pseudo ? null : p.kind,
        ...(p.interfaceId ? { interfaceId: p.interfaceId } : {}),
        described: p.described && !pseudo,
        ...(pseudo ? { pseudo } : {}),
        callers: parties(index, pl, rels, r => r.from, pairIn),
        in: rels.length,
        relations: rels.map(r => r.id),
        into: pseudo ? [...new Set(rels.flatMap(r => childUnder(index, m, r.to) ?? []))] : [],
      }
    })
    const outs = outbound.filter(r => childUnder(index, m, r.from) === g.child)
    if (!rows.length && !outs.length) return []
    return [
      {
        child: g.child,
        name: g.child ? moduleName(index, g.child) : '本体',
        node: nodeOfChild(g.child),
        ports: rows,
        calls: parties(index, pl, outs, r => r.to, pairOut),
        out: outs.length,
        outRelations: outs.map(r => r.id),
      },
    ]
  })
  return {
    kind: 'module',
    module: m,
    name: moduleName(index, m),
    drill,
    groups,
    ports: groups.flatMap(g => g.ports.map(p => p.key)),
    in: inbound.length,
    out: outbound.length,
    inner,
  }
}

// ── 一层（IO-3） ──

function layerProjection(index: ModelIndex, view: LevelView, id: string, name: string, members: readonly string[], body: string | null): IoLayerProjection {
  const pl = placer(index, view)
  const memberOf = (x: string): string | null => members.find(mm => within(index, x, mm)) ?? (body && x === body ? body : null)
  const nodeOf = (mm: string) => {
    const n = pl.place(mm).node
    return pl.has(n) ? n : null
  }
  const all = [...index.relations.values()].sort(bySeq)
  const ins = new Map<string, RelationEntity[]>()
  const outs = new Map<string, RelationEntity[]>()
  const innerPairs = new Set<string>()
  let inner = 0
  for (const r of all) {
    const f = memberOf(r.from)
    const t = memberOf(r.to)
    if (f === null && t !== null) (ins.get(t) ?? ins.set(t, []).get(t)!).push(r)
    else if (f !== null && t === null) (outs.get(f) ?? outs.set(f, []).get(f)!).push(r)
    else if (f !== null && t !== null && f !== t) {
      inner++
      const a = nodeOf(f)
      const b = nodeOf(t)
      if (a && b) innerPairs.add(`${a}=>${b}`)
    }
  }
  const rowOf = (mm: string): IoLayerRow => {
    const node = nodeOf(mm)
    const i = ins.get(mm) ?? []
    const o = outs.get(mm) ?? []
    const isBody = mm === body
    return {
      module: mm,
      node,
      name: isBody ? '本体' : moduleName(index, mm),
      ...(isBody ? { body: true as const } : {}),
      band: index.stratumOf.get(mm)?.id ?? null,
      in: i.length,
      out: o.length,
      callers: parties(index, pl, i, r => r.from, n => (node && pl.has(n) ? `${n}=>${node}` : undefined)),
      targets: parties(index, pl, o, r => r.to, n => (node && pl.has(n) ? `${node}=>${n}` : undefined)),
    }
  }
  const list = body ? [...members, body] : [...members]
  const decl = new Map(list.map((mm, i) => [mm, i] as const))
  const band = (mm: string) => (mm === body ? Number.MAX_SAFE_INTEGER : (index.stratumOf.get(mm)?.order ?? Number.MAX_SAFE_INTEGER - 1))
  const rows = list.map(rowOf)
  const sort = (a: IoLayerRow, b: IoLayerRow) => band(a.module) - band(b.module) || b.in - a.in || decl.get(a.module)! - decl.get(b.module)!
  const inAll = [...ins.values()].flat().sort(bySeq)
  const outAll = [...outs.values()].flat().sort(bySeq)
  return {
    kind: 'layer',
    module: id,
    name,
    entry: rows.filter(r => r.in > 0).sort(sort),
    exitOnly: rows.filter(r => r.in === 0 && r.out > 0).sort(sort),
    idle: rows.filter(r => !r.in && !r.out && !r.body).map(r => ({ module: r.module, name: r.name })),
    inner,
    innerPairs: [...innerPairs],
    members: [...new Set(members.flatMap(mm => nodeOf(mm) ?? []))],
    in: inAll.length,
    out: outAll.length,
    callers: parties(index, pl, inAll, r => r.from, () => undefined),
    targets: parties(index, pl, outAll, r => r.to, () => undefined),
  }
}

// ── 入口 ──

/**
 * IO-5：端口选中时的模块——伪端口的键自带模块；接口端口在候选里找端口次序含它的那一个：
 * 当前层次的父模块不是层模块时（下钻）先看父模块，再看画着接口所属模块的视图节点；是层模块时只看视图节点。
 */
function portModule(index: ModelIndex, view: LevelView, key: string, ports: IoPorts): string | null {
  const own = pseudoPortModule(key)
  if (own) return index.modules.has(own) ? own : null
  const owner = index.interfaces.get(key)?.owner ?? [...index.modules.values()].find(mm => mm.provides?.includes(key))?.id ?? null
  const cands: string[] = []
  const p = view.parentId
  if (!isLayerModule(index, p) && p !== index.rootId) cands.push(p)
  if (owner) {
    const e = mapEndpoint(index, p, owner)
    if (e.kind === 'local' && !cands.includes(e.node)) cands.push(e.node)
  }
  return cands.find(c => ports(c).some(g => g.ports.some(x => x.key === key || x.interfaceId === key))) ?? null
}

/**
 * C7、IO-1–IO-6：当前主语的输入输出。根层、主语不是模块 / 层 / 端口时为 null。
 * 主语为空 = 当前层次的父模块：层模块按「一层」，否则按「一个模块」（下钻）；选中的模块是层模块时也按「一层」；
 * 选中多成员的层（`s:`）按「一层」（成员即那条带的模块）；选中端口时按它所在的模块（IO-5）。
 */
export function ioProjection(index: ModelIndex, view: LevelView, subject: IoSubject | null, ports: IoPorts, spreads: IoSpreads): IoProjection | null {
  if (ioAvailability(index, view)) return null
  const asModule = (m: string): IoProjection =>
    isLayerModule(index, m)
      ? layerProjection(index, view, m, moduleName(index, m), index.childrenOf.get(m) ?? [], m)
      : moduleProjection(index, view, m, ports, spreads)
  if (!subject) return index.modules.has(view.parentId) ? asModule(view.parentId) : null
  switch (subject.kind) {
    case 'module':
      return index.modules.has(subject.id) ? asModule(subject.id) : null
    case 'stratum': {
      const s = stratumByKey(index, subject.id)
      if (!s) return null
      return isSingular(s) ? asModule(s.members[0]) : layerProjection(index, view, subject.id, s.name, s.members, null)
    }
    case 'port': {
      const m = portModule(index, view, subject.id, ports)
      return m ? moduleProjection(index, view, m, ports, spreads) : null
    }
    default:
      return null
  }
}

/** IO-5：选中端口时亮的来去方——这一行的调用方节点与它所在组的被调方节点；其余淡显 */
export function ioPortFocus(p: IoModuleProjection, key: string): { row: IoPortRow; group: IoGroup; nodes: string[] } | null {
  for (const g of p.groups) {
    const row = g.ports.find(r => r.key === key)
    if (row) return { row, group: g, nodes: [...new Set([...row.callers.map(c => c.node), ...g.calls.map(c => c.node)])] }
  }
  return null
}
