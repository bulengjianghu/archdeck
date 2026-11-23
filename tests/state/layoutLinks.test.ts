import { describe, expect, it } from 'vitest'
import { levelTiers, projectLevel, structureView } from '../../src/model'
import { cacheKey } from '../../src/layout/layout'
import { frozenProject as loadProject } from '../layout/clarity/frozen'
import { toLayoutTiers } from '../../src/state/desk/browse/layoutLinks'
import { pilotFrozenSourceAvailable } from '../pilot-fixture'

// 冻结的试点项目源码不在本机（缺 ARCH_WORKSPACE_ROOT 指向上游检出）时跳过（用例保留，环境配好即全量）；加载放在 it 里，收集期不碰源码
describe.skipIf(!pilotFrozenSourceAvailable('h5player'))('L57、C2（ADR-0081；ADR-0087 起由画布场景另行走线）：依赖线不进布局', () => {
  it('布局的缓存键只含视图、行与列数：依赖线不进键（三态切换节点不动）', () => {
    const { index, report } = loadProject('h5player')
    const v = projectLevel(index, 'infra')
    const tiers = toLayoutTiers(levelTiers(index, v, report!))
    const key = cacheKey(v, {}, tiers)
    const sv = structureView(index, v, report)
    const bundles = sv.facts ? sv.bundles : []
    expect(bundles.length).toBeGreaterThan(0)
    for (const b of bundles) expect(key).not.toContain(b.id)
  })
})

describe('审核 Codex（第二十六轮实现审核）：缓存键含带成员、核心跨层线端点与边界角色的朝向，改了必重排', () => {
  const { index } = loadProject('h5p-arch-desk')

  // 第二十七轮 ADR-0090：DeskState 不再分层，改用声明了分层的「状态」（state.desk 带里有核心模块「浏览」「编辑」）
  it('分层总览（状态）：改一个带的成员、改一条核心跨层线的端点、改边界角色的 side，缓存键都变', () => {
    const v = projectLevel(index, 'state')
    expect(v.mode).toBe('layered')
    const key = cacheKey(v, {}, null)
    const [b0, ...rest] = v.bands!
    expect(b0.coreModuleIds.length).toBeGreaterThan(0)
    const moved = { ...v, bands: [{ ...b0, coreModuleIds: b0.coreModuleIds.slice(1) }, ...rest] }
    expect(cacheKey(moved, {}, null)).not.toBe(key)
    const ce = v.coreEdges ?? []
    expect(ce.length).toBeGreaterThan(0)
    const rewired = { ...v, coreEdges: [{ ...ce[0], to: ce[0].from }, ...ce.slice(1)] }
    expect(cacheKey(rewired, {}, null)).not.toBe(key)
  })

  it('普通层次：框外芯片换一侧（above / below）、边换端点（同 ID），缓存键都变', () => {
    const v = projectLevel(index, 'state.desk.browse')
    const key = cacheKey(v, {}, null)
    const i = v.nodes.findIndex(n => n.role === 'boundary' && n.side)
    expect(i).toBeGreaterThanOrEqual(0)
    const flipped = { ...v, nodes: v.nodes.map((n, k) => (k === i ? { ...n, side: n.side === 'above' ? ('below' as const) : ('above' as const) } : n)) }
    expect(cacheKey(flipped, {}, null)).not.toBe(key)
    expect(v.edges.length).toBeGreaterThan(0)
    const e = v.edges[0]
    const rewired = { ...v, edges: [{ ...e, to: e.from, from: e.to }, ...v.edges.slice(1)] }
    expect(cacheKey(rewired, {}, null)).not.toBe(key)
  })
})
