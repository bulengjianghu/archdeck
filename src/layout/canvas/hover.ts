/**
 * L25 悬停边看两端（ADR-0034，第十一轮修订）：悬停的边加衬边与投影、提到最上层（且不变淡），两端节点加描边环（类名 `edge-end`）；
 * 悬停回调边时它配对的正向边减一档（`hoverPair`）同时高亮（L24）。
 * 画布局部状态，不改选中、不进 URL、不重新布局；其余边与节点原样返回（同一对象），便于 Vue Flow 只更新变的几个。
 */
import { EDGE_Z } from './edges'
import type { CanvasEdge, CanvasNode } from './types'

/** 悬停边的层级：高于回放当前（EDGE_Z.current），不被任何边或选中节点压住 */
export const EDGE_HOVER_Z = EDGE_Z.current + 1

export function withEdgeHover<N extends Pick<CanvasNode, 'id' | 'class'>, E extends CanvasEdge>(
  nodes: readonly N[],
  edges: readonly E[],
  hoverId: string | readonly string[] | null,
): { nodes: N[]; edges: E[] } {
  // V21⑱：二级图悬停一束时可能落到几条画布边（同一对节点之间的交互线与依赖线），一起高亮
  const ids = new Set(hoverId == null ? [] : typeof hoverId === 'string' ? [hoverId] : hoverId)
  const hits = edges.filter(e => ids.has(e.id))
  if (!hits.length) return { nodes: [...nodes], edges: [...edges] }
  const hitSet = new Set<E>(hits)
  // ADR-0091（L70）：悬停一束只给它的成员模块描黄（不加线、不描整条带与两端）
  const members = new Set(hits.flatMap(h => h.data.bundleMembers ?? []))
  const ends = new Set(hits.flatMap(h => [h.source, h.target]))
  // L24：悬停回调边时，交来执行器的正向边减一档同时高亮
  // 只认端点正好相反的边（本层同一对节点之间），层间聚合边等含配对关系但端点不同的不亮
  const paired = (e: E) =>
    !hitSet.has(e) &&
    hits.some(h => {
      const pairs = new Set(h.data.callbackPairs ?? [])
      return pairs.size > 0 && e.source === h.target && e.target === h.source && e.data.edge.relationIds.some(id => pairs.has(id))
    })
  return {
    nodes: nodes.map(n =>
      members.has(n.id)
        ? { ...n, class: [n.class, 'bundle-peek'].filter(Boolean).join(' ') }
        : ends.has(n.id) && !members.size
          ? { ...n, class: [n.class, 'edge-end'].filter(Boolean).join(' ') }
          : n,
    ),
    edges: edges.map(e =>
      hitSet.has(e)
        ? { ...e, zIndex: EDGE_HOVER_Z, data: { ...e.data, hovered: true, dim: false } }
        : paired(e)
          ? { ...e, zIndex: EDGE_HOVER_Z - 1, data: { ...e.data, hoverPair: true, dim: false } }
          : e,
    ),
  }
}

/** L20④（ADR-0036）：一条画布边是否落在 node 的端口点 element 上——结构视角的元素级边（dep.element）、交互视角的散开段（`<视图边>#to:<元素>`） */
export const landsOn = (e: Pick<CanvasEdge, 'id' | 'target' | 'data'>, node: string, element: string): boolean =>
  e.target === node && !e.data.dep?.rest && (e.data.dep?.element?.name === element || e.id.endsWith(`#to:${element}`))
