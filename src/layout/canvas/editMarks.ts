/**
 * 编辑层的记号（C8，X56、X59，ADR-0089；裁决 15、22、37）：草图 = 浏览的画布 + 编辑层。纯函数，浏览时不调用（画布场景的 edit 输入为空）。
 *   改动晕与徽标：被改动的模块（新 / 改 / 移）与关系画一圈晕、节点右上角一个徽标；用描边与徽标，不改线色、不借用虚线（一个通道一个意思，27 I'）。
 *   总是画出（X59）：被改动的关系与因换带变了归类的关系（跨带 ↔ 带内，裁决 22），即使是带内直连也画出；它们计入「常显关系束」、不计入「未画」（Q9）。
 *   束上的「含换带 N」：一束里有因换带变了归类的关系时，在束上写出条数（原型 9 号③）。
 * 删掉的模块和关系本轮不上画布（只在改动清单里，2-5「不做」）。
 * previewRestratum（1-3）：拖到目标带时，算松手后「向上」的关系多几条 / 少几条——对假想的分层投影一次，与画布的向上记号同一个判法（layerUpward，裁决 40）。
 */
import {
  edgeId,
  layerUpward,
  mechanismOf,
  projectLevel,
  relationMode,
  type ChangeItem,
  type ChangeKind,
  type LevelView,
  type ModelIndex,
  type ViewEdge,
} from '@/model'

/** 改动晕的种类：新增、修改（含合并、拆分、改名、移动）、换带 */
export type EditHalo = 'added' | 'changed' | 'restratified'

export interface EditMarks {
  /** 节点 ID / 视图边 ID → 改动晕 */
  halo: Map<string, EditHalo>
  /** 节点 ID → 徽标字（新 / 改 / 移） */
  badges: Map<string, string>
  /** 被改动或因改动变了归类的本层关系 ID：即使是带内直连也画出（X59） */
  alwaysDrawn: string[]
  /** 「议」关系 ID → 改动晕（总是画出的关系不一定有视图边，晕按关系给，画布把它们画成模块对模块的线时取用） */
  relations: Map<string, EditHalo>
  /** 「议」视图边 ID → 束上的注记（「含换带 N」） */
  notes: Map<string, string>
}

/** 改动的种类 → 晕；删除不上画布 */
export const haloOf = (kind: ChangeKind): EditHalo | null =>
  kind === 'removed' ? null : kind === 'added' ? 'added' : kind === 'restratified' ? 'restratified' : 'changed'

/** 徽标字（与改动清单的单字色块同字，原型 9、10、15 号） */
export const EDIT_BADGE: Readonly<Record<EditHalo, string>> = { added: '新', changed: '改', restratified: '移' }

/** 原型 9、10、15、16 号的实际样式值（呈现层取用；第二段接画布） */
export const EDIT_STYLE = {
  /** 节点晕的底色（节点外扩 6px、圆角 10），边晕为同色 10px 宽的底线 */
  halo: { added: '#cdeedb', changed: '#f8e6c4', restratified: '#e5defa' } as Readonly<Record<EditHalo, string>>,
  /** 徽标的底色（22×14、圆角 3、白字 9.5 粗体，贴节点右上角） */
  badge: { added: '#1f9d55', changed: '#c27c0e', restratified: '#6a4fc4' } as Readonly<Record<EditHalo, string>>,
  /** 束上「含换带 N」的底与字 */
  note: { fill: '#e5defa', text: '#3d2a73' },
} as const

/** 同一节点上有几项时徽标取哪个：新 > 移 > 改（「议」） */
const RANK: Readonly<Record<EditHalo, number>> = { added: 3, restratified: 2, changed: 1 }

/** 视图里代表一个模块的节点：模块本身的节点（模块、核心、单成员层的带），否则折进的「+N」占位；框外芯片（boundary:）不标 */
function nodeOfModule(view: LevelView): (id: string) => string | undefined {
  const own = new Map<string, string>()
  for (const n of view.nodes) {
    if (n.role === 'boundary' || n.role === 'actor') continue
    if (n.id === n.moduleId || !own.has(n.moduleId)) own.set(n.moduleId, n.id)
  }
  return id => own.get(id) ?? view.alias?.[id]
}

/** 本层的全部视图边（主边、核心跨层边、共用件边） */
const allEdges = (view: LevelView) => [...view.edges, ...(view.coreEdges ?? []), ...(view.shelfEdges ?? []), ...(view.editEdges ?? [])]

/**
 * C8：编辑层的记号。items 取改动清单（desk.edit.changes.items）；reclassified 取各换带项的 reclassified 之并（或 check.ts 的 reclassified）。
 * 只标本层画得到的：模块落到本层的节点（含「+N」占位），关系落到本层的视图边或本层的「未画」里。
 */
export function editMarks(view: LevelView, items: readonly ChangeItem[], reclassified: readonly string[]): EditMarks {
  const halo = new Map<string, EditHalo>()
  const badges = new Map<string, string>()
  const relations = new Map<string, EditHalo>()
  const notes = new Map<string, string>()
  const nodeOf = nodeOfModule(view)
  const put = (map: Map<string, EditHalo>, key: string, h: EditHalo) => {
    const was = map.get(key)
    if (!was || RANK[h] > RANK[was]) map.set(key, h)
  }

  for (const item of items) {
    const h = haloOf(item.kind)
    if (!h) continue
    for (const m of item.modules) {
      const n = nodeOf(m)
      if (n) put(halo, n, h)
    }
    for (const r of item.relations) put(relations, r, h === 'restratified' ? 'changed' : h)
  }
  for (const n of halo.keys()) badges.set(n, EDIT_BADGE[halo.get(n)!])
  // 裁决 22：因换带变了归类的关系算被改动，晕取换带的色（原型 15 号②）；已是改动项的关系保持自己的晕
  for (const r of reclassified) if (!relations.has(r)) relations.set(r, 'restratified')

  // 落到本层的关系：视图边或「未画」里有它
  const here = new Set<string>()
  const edges = allEdges(view)
  for (const e of edges) for (const r of e.relationIds) here.add(r)
  for (const u of view.undrawn ?? []) for (const r of u.relationIds) here.add(r)
  const alwaysDrawn = [...relations.keys()].filter(r => here.has(r))
  for (const r of [...relations.keys()]) if (!here.has(r)) relations.delete(r)

  const re = new Set(reclassified)
  for (const e of edges) {
    let n = 0
    for (const r of e.relationIds) {
      const h = relations.get(r)
      if (h) put(halo, e.id, h)
      if (re.has(r)) n++
    }
    // 束里只有一部分是变了归类的才写（原型 9 号「×4 含换带 1」）；整条都是的，晕已说明
    if (n && n < e.relationIds.length) notes.set(e.id, `含换带 ${n}`)
  }
  return { halo, badges, alwaysDrawn, relations, notes }
}

/** 空的编辑记号（草图里没有改动） */
export const NO_EDIT_MARKS: EditMarks = { halo: new Map(), badges: new Map(), alwaysDrawn: [], relations: new Map(), notes: new Map() }

/** 本层向上的（非控制反转的）关系条数——画布「向上」记号的口径（K22、裁决 40） */
const upwardCount = (index: ModelIndex, parentId: string): number =>
  // 同一条关系可能既在带间聚合线、又在核心跨层线里，按关系去重
  new Set(layerUpward(index, projectLevel(index, parentId)).flatMap(u => u.relations)).size

/**
 * 1-3：把 moduleId 换到 parentId 下的 toStratum 后，本层向上的关系条数的变化（正 = 多出，负 = 少掉，0 = 不变）。
 * index 是设计的索引；对假想的分层（只改这一个成员）投影一次，不改 index。父模块没声明分层、层不存在、模块不是成员时为 0。
 */
export function previewRestratum(
  index: ModelIndex,
  parentId: string,
  moduleId: string,
  toStratum: string,
): { upwardDelta: number; before: number; after: number } {
  const list = index.strata.get(parentId)
  if (!list?.length || !list.some(s => s.id === toStratum) || !list.some(s => s.members.includes(moduleId))) return { upwardDelta: 0, before: 0, after: 0 }
  const moved = list.map(s => {
    const rest = s.members.filter(m => m !== moduleId)
    return { ...s, members: s.id === toStratum ? [...rest, moduleId] : rest }
  })
  const strata = new Map(index.strata)
  strata.set(parentId, moved)
  const before = upwardCount(index, parentId)
  const after = upwardCount({ ...index, strata }, parentId)
  return { upwardDelta: after - before, before, after }
}

/** 提示条第二行（原型 10 号③；字用「向上」不用「逆」，裁决 40）；不变时为 null */
export function upwardHint(delta: number): string | null {
  if (!delta) return null
  return `松手后向上的关系${delta > 0 ? '多' : '少'} ${Math.abs(delta)} 条`
}

/**
 * X59、Q9：把总是画出的关系从「未画」挪进视图边——草图里被改动的带内直连（及因换带变了归类的）画成模块对模块的线，
 * 它们进 view.editEdges（不进 edges：不参与布局，节点不动），画布在排好的节点上另行走线；预算计入常显关系束、「+N 条未画」不再计入。
 * 两端落到同一个视图节点的（都折进「+N」）画不出，留在未画里。同一对节点同一类型合成一条（ID 前缀 edit:，与投影的边不重名）。
 */
export function withAlwaysDrawn(view: LevelView, alwaysDrawn: readonly string[], index: ModelIndex): LevelView {
  const want = new Set(alwaysDrawn)
  if (!want.size || !view.undrawn?.length) return view
  const edges: ViewEdge[] = []
  const undrawn: NonNullable<LevelView['undrawn']> = []
  let moved = 0
  // 未画按子模块对（模块 ID）给出：两端都是本视图的节点才画得出（非核心成员收在带节点里、折进「+N」的，画不出）
  const nodes = new Set(view.nodes.map(n => n.id))
  for (const u of view.undrawn) {
    if (!nodes.has(u.from) || !nodes.has(u.to)) {
      undrawn.push(u)
      continue
    }
    const keep = u.relationIds.filter(r => !want.has(r))
    const take = u.relationIds.filter(r => want.has(r))
    if (keep.length) undrawn.push({ ...u, relationIds: keep })
    for (const id of take) {
      const r = index.relations.get(id)
      if (!r || u.from === u.to) continue
      const eid = `edit:${edgeId(u.from, u.to, r.type)}`
      let e = edges.find(x => x.id === eid)
      if (!e) {
        e = { id: eid, kind: 'direct', from: u.from, to: u.to, type: r.type, relationIds: [], mode: relationMode(r) }
        edges.push(e)
      } else if (e.mode !== relationMode(r)) e.mode = 'mixed'
      e.relationIds.push(id)
      if (e.relationIds.length > 1) e.kind = 'aggregate'
      const m = mechanismOf(r)
      if (m) e.mechs = { ...e.mechs, [m]: (e.mechs?.[m] ?? 0) + 1 }
      moved++
    }
  }
  return moved ? { ...view, undrawn, editEdges: edges } : view
}
