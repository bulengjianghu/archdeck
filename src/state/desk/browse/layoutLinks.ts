/**
 * 交给布局的输入（L28、L55，ADR-0081）：按值依赖的分层（levelTiers → 行，C1）。依赖线不进布局（L15 并集布局作废），
 * 由画布场景按三态的线集合在排好的节点上另行走线（C2 routeOverlay，ADR-0087）。
 * 纯函数：DeskState（facts.ts 的 layoutTiers）与线的几何检查器（tests/layout/clarity，L30）共用，检查器量到的就是产品的布局。
 */
import type { LevelTiers } from '@/model'
import type { LayoutTiers } from '@/layout/layout'

/** L28：交给布局的分层（纯数据，进缓存键）；没有层号但有孤立节点时只给孤立列 */
export function toLayoutTiers(t: LevelTiers | null): LayoutTiers | null {
  if (!t || !t.count) return t && t.isolated.length ? { tier: {}, count: 0, groups: [], isolated: t.isolated, banded: false } : null
  return {
    tier: Object.fromEntries(t.tier),
    count: t.count,
    groups: t.groups.map((g, i) => ({ id: t.groupIds[i], nodes: g })),
    isolated: t.isolated,
    banded: t.banded,
    ...(t.foldSpan ? { fold: t.foldSpan } : {}),
  }
}
