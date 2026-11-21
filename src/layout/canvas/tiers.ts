/**
 * Y4（ADR-0038；ADR-0091 L66 修订）：普通层次的环组框与环编号（成员之间没有夹着别的节点时）——依赖深度不画带（层带作废）。
 * 只在结构 / 交互视角画（回放是舞台，不画）；不参与交互，压在节点与边之下。
 */
import type { SceneContext } from './context'
import { placeNode } from './nodes'
import type { CanvasNode } from './types'

export function tierNodes(ctx: SceneContext): CanvasNode[] {
  const t = ctx.pv.tiers
  if (!t || ctx.st) return []
  const base = { moduleId: '', childCount: 0, selected: false, dim: false }
  // 背景不接指针：组框压在节点所在区域，单击、悬停都落到下面的节点与空白
  const passive = (n: CanvasNode): CanvasNode => ({ ...n, style: { ...n.style, pointerEvents: 'none' } })
  return t.groups.map(g =>
    passive(placeNode(ctx, `tier-group:${g.id}`, g.box, 'tier', { ...base, name: `环 ${g.id}`, tierBand: { kind: 'group', label: `环 ${g.id}` } }, -1)),
  )
}
