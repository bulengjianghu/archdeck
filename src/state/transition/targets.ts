/**
 * 选中键的扩展与统一悬停（V18、V19，ADR-0083）：
 * - 束（`b:`）：当前层次两个视图节点之间全部种类的关系，id 为 `<视图节点>=><视图节点>`；
 * - 输入输出的伪端口（`p:`）：本体 `<模块>#body`、表面未描述按来源 `<模块>#from:<来源视图节点>`；
 * - targetsOf：一个选中 / 悬停对象在当前视图里对应哪些节点与边（画布、矩阵、输入输出共用）。
 * 纯函数。
 */
import type { LevelView, ModelIndex, ViewEdge } from '@/model'
import type { Selection } from './types'

/** V18：束的键 */
export const pairKey = (from: string, to: string) => `${from}=>${to}`

/** V18：拆束的键；格式不对返回 null */
export function pairEnds(id: string): [string, string] | null {
  const parts = id.split('=>')
  if (parts.length !== 2 || !parts[0] || !parts[1] || parts[0] === parts[1]) return null
  return [parts[0], parts[1]]
}

/** V18：输入输出的本体伪端口键 */
export const bodyPortKey = (moduleId: string) => `${moduleId}#body`
/** V18：表面未描述的模块按调用来源列的伪端口键 */
export const sourcePortKey = (moduleId: string, sourceNode: string) => `${moduleId}#from:${sourceNode}`

export type PortRef = { kind: 'interface'; id: string } | { kind: 'body'; module: string } | { kind: 'from'; module: string; source: string }

/** V18：拆端口键——不带 `#` 的是接口 ID；伪端口拆出模块与来源 */
export function parsePort(id: string): PortRef | null {
  const at = id.indexOf('#')
  if (at < 0) return id ? { kind: 'interface', id } : null
  const module = id.slice(0, at)
  const rest = id.slice(at + 1)
  if (!module) return null
  if (rest === 'body') return { kind: 'body', module }
  if (rest.startsWith('from:') && rest.length > 'from:'.length) return { kind: 'from', module, source: rest.slice('from:'.length) }
  return null
}

/** 视图节点 ID 对应的模型实体 ID（边界节点去掉前缀） */
const entityOfNode = (nodeId: string) => (nodeId.startsWith('boundary:') ? nodeId.slice('boundary:'.length) : nodeId)

/** V18：一个视图节点 ID 在模型里是否可能存在（模块、参与者、根、层的带 `s:`）；只按模型判，视图里在不在由 pairInView 判 */
export function nodeIdExists(index: ModelIndex, nodeId: string): boolean {
  const id = entityOfNode(nodeId)
  return index.modules.has(id) || index.actors.has(id) || id === index.rootId || id.startsWith('s:') || id.startsWith('more:')
}

/** V18：束的两端都是这个视图里的节点 */
export function pairInView(view: LevelView, id: string): boolean {
  const ends = pairEnds(id)
  if (!ends) return false
  const ids = new Set(view.nodes.map(n => n.id))
  return ends.every(e => ids.has(e))
}

const allEdges = (view: LevelView): ViewEdge[] => [...view.edges, ...(view.coreEdges ?? []), ...(view.shelfEdges ?? [])]

/** 模块或参与者在本层的视图节点（自己、边界节点；视图里只按 ID / moduleId 找，不求祖先） */
function nodesOfEntity(view: LevelView, id: string): string[] {
  const hit = view.nodes.filter(n => n.id === id || n.moduleId === id || n.id === `boundary:${id}`)
  return [...new Set(hit.map(n => n.id))]
}

const endsOf = (edges: readonly ViewEdge[]) => [...new Set(edges.flatMap(e => [e.from, e.to]))]

/**
 * V19：一个选中 / 悬停对象在当前视图里对应的节点与边（视图边 ID）。画布、矩阵、输入输出都按它高亮，同一个对象两边同亮。
 * - 模块、参与者：它在本层的节点；
 * - 关系：承载它的视图边与两端；视图边：这条边与两端；
 * - 束：这对节点（有向）之间的全部视图边与两端；
 * - 依赖、耦合：两端模块的节点（依赖线不在 LevelView 里，画布另按依赖束取）；
 * - 端口：定义它的模块的节点（伪端口为所属模块，按来源的另加来源节点）；
 * - 层：带节点（`s:<键>` 或成员模块）；文件、环：空（由各自的呈现另取）。
 */
export function targetsOf(sel: Selection, view: LevelView): { nodes: string[]; edges: string[] } {
  const none = { nodes: [], edges: [] }
  switch (sel.kind) {
    case 'module':
    case 'actor':
      return { nodes: nodesOfEntity(view, sel.id), edges: [] }
    case 'relation': {
      const hit = allEdges(view).filter(e => e.relationIds.includes(sel.id))
      return { nodes: endsOf(hit), edges: hit.map(e => e.id) }
    }
    case 'edge': {
      const hit = allEdges(view).filter(e => e.id === sel.id)
      return { nodes: endsOf(hit), edges: hit.map(e => e.id) }
    }
    case 'pair': {
      const ends = pairEnds(sel.id)
      if (!ends) return none
      const ids = new Set(view.nodes.map(n => n.id))
      const hit = allEdges(view).filter(e => e.from === ends[0] && e.to === ends[1])
      return { nodes: ends.filter(e => ids.has(e)), edges: hit.map(e => e.id) }
    }
    case 'dep': {
      const ends = sel.id.split('->')
      return { nodes: [...new Set(ends.flatMap(id => nodesOfEntity(view, id)))], edges: [] }
    }
    case 'couple': {
      const ends = sel.id.split('~')
      return { nodes: [...new Set(ends.flatMap(id => nodesOfEntity(view, id)))], edges: [] }
    }
    case 'port': {
      const p = parsePort(sel.id)
      if (!p || p.kind === 'interface') return none
      const own = nodesOfEntity(view, p.module)
      const src = p.kind === 'from' && view.nodes.some(n => n.id === p.source) ? [p.source] : []
      return { nodes: [...new Set([...own, ...src])], edges: [] }
    }
    case 'stratum':
      return { nodes: view.nodes.filter(n => n.stratum === sel.id || n.moduleId === `s:${sel.id}`).map(n => n.id), edges: [] }
    case 'file':
    case 'cycle':
      return none
  }
}

/** 端口（接口）所属模块：接口查模型，伪端口取键里的模块 */
export function portOwner(index: ModelIndex, id: string): string | null {
  const p = parsePort(id)
  if (!p) return null
  return p.kind === 'interface' ? (index.interfaces.get(p.id)?.owner ?? null) : p.module
}

/** V19：悬停时序图消息 / 步骤树的一步——写这一步对应的关系（没有对应关系的帧不悬停） */
export function stepHover(plan: { frames: ReadonlyMap<string, { relation?: string }> } | null, frameId: string): Selection | null {
  const r = plan?.frames.get(frameId)?.relation
  return r ? { kind: 'relation', id: r } : null
}
