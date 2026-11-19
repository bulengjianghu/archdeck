/**
 * 画布的「行」（C1，L55，ADR-0081；裁决 43、44）：行从哪来、行里有谁、按什么次序。
 *   声明了分层的层（分层总览，O1、ADR-0052）：一层一行，行 = 带，成员按带内声明顺序（strata.members / childrenOf 的次序）。
 *   没声明分层的层：行 = 依赖深度（L28，tiers 给出时）；依赖深度不是分类，行内、行间都画模块对模块的线（Q2）。
 *   没有层号的节点：孤立的（本层既不依赖别人、也没人依赖）一行「无依赖」；其余（草图新加的模块、tiers 里没有的）进「未归层」行，排最下。
 *   tiers 为 null（没有代码事实、也没有基点版本）：全部内部节点一行。
 * 行内次序 = 视图里的声明顺序，不排序（L56）；画布宽度只决定每行放几个（换行），不改次序。新模块在声明末尾，自然排在行尾。
 * 行只由 view 与 tiers 决定，与三态（lens）、选中、依赖线无关，所以三态切换节点不动（V12 由构造保证）。
 */
import type { LevelView, ViewNode } from '@/model'
import { compassOf } from './routes'
import type { LayoutTiers } from './tiers'

export interface LayoutRow {
  /** 声明的层：带节点 ID（bandNodeId）；依赖深度：`tier:<n>`（孤立为 `tier:isolated`）；未归层：UNSTRATIFIED_ROW */
  id: string
  kind: 'declared' | 'depth' | 'unstratified'
  /** 视图节点 ID，按声明顺序；新模块自然在尾部 */
  members: string[]
  /** 声明的层名（带节点的 moduleId 或层 ID，画布另取显示名）；依赖深度写「依赖深度 N」；未归层写「未归层」 */
  label: string
  /** 只有声明的层且不在根层为 true（裁决 36），给拖动换带（H）用 */
  draggable: boolean
}

/** 「未归层」行的 ID */
export const UNSTRATIFIED_ROW = 'row:unstratified'
/** 孤立节点（无依赖）那一行的 ID */
export const ISOLATED_ROW = 'tier:isolated'

/** 依赖深度行的 ID */
export const depthRowId = (tier: number) => `tier:${tier}`

/** 普通层次里进行的节点：父模块框内、不在共用件架上（O9）、不压在框线上（L14 port / adapter） */
export const isRowNode = (n: Pick<ViewNode, 'role' | 'actorKind' | 'rim'>) => compassOf(n) === 'inner' && n.role !== 'shared'

/** 行的来源：声明了分层 → 按声明；没声明 → 依赖深度（tiers 给出时）；tiers 为 null（没有代码事实且没有基点）→ 一行 */
export function rowsFor(view: LevelView, tiers: LayoutTiers | null): LayoutRow[] {
  if (view.mode === 'layered') {
    const byId = new Map(view.nodes.map(n => [n.id, n]))
    return (view.bands ?? []).map(b => {
      const band = byId.get(b.layerId)
      // 带内次序：声明顺序；占位块（「+N」或「收起」）排在尾部，边界角色（L14）也在行里（它们的位置另按 L14 贴带边）
      const more = b.hiddenCount > 0 || b.expanded ? [`more:${b.layerId}`] : []
      return {
        id: b.layerId,
        kind: 'declared' as const,
        members: [...b.coreModuleIds, ...more],
        label: band?.moduleId ?? b.stratum,
        // 根层的带就是层模块：stratumKey 在根层是层 ID 本身，非根是 `<父>/<层>`（names.ts stratumKey）
        draggable: b.stratum.includes('/'),
      }
    })
  }
  const inner = view.nodes.filter(isRowNode).map(n => n.id)
  if (!tiers) return inner.length ? [{ id: UNSTRATIFIED_ROW, kind: 'unstratified', members: inner, label: '未归层', draggable: false }] : []
  const isolated = new Set(tiers.isolated)
  const levels = [...new Set(inner.flatMap(id => (tiers.tier[id] === undefined ? [] : [tiers.tier[id]])))].sort((a, b) => a - b)
  const rows: LayoutRow[] = levels.map(t => ({
    id: depthRowId(t),
    kind: 'depth',
    members: inner.filter(id => tiers.tier[id] === t),
    label: `依赖深度 ${t + 1}`,
    draggable: false,
  }))
  const lone = inner.filter(id => tiers.tier[id] === undefined && isolated.has(id))
  if (lone.length) rows.push({ id: ISOLATED_ROW, kind: 'depth', members: lone, label: '无依赖', draggable: false })
  const rest = inner.filter(id => tiers.tier[id] === undefined && !isolated.has(id))
  if (rest.length) rows.push({ id: UNSTRATIFIED_ROW, kind: 'unstratified', members: rest, label: '未归层', draggable: false })
  return rows
}
