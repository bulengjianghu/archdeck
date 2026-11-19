import { describe, expect, it } from 'vitest'
import { levelTiers, projectLevel, structureView } from '../../src/model'
import { cacheKey } from '../../src/layout/layout'
import { frozenProject as loadProject } from '../layout/clarity/frozen'
import { baseOverlayLinks, toLayoutTiers } from '../../src/state/desk/browse/layoutLinks'

describe('L57、C2（ADR-0081）：依赖线另行走线，不进布局', () => {
  const { index, report } = loadProject('h5player')

  it('普通层次：本层全部束（束 ID 不变，选中键 d: 不变）；分层总览另加核心跨层束', () => {
    const v = projectLevel(index, 'infra.framework')
    const sv = structureView(index, v, report)
    const links = baseOverlayLinks(index, v, sv, report)
    expect(links.edges.map(e => e.id)).toEqual(sv.facts ? sv.bundles.map(b => b.id) : [])
    expect(links.edges.every(e => e.id.startsWith('bundle:'))).toBe(true)
    expect(links.core).toBeUndefined()
    const root = projectLevel(index, index.rootId)
    const rootLinks = baseOverlayLinks(index, root, structureView(index, root, report), report)
    expect(rootLinks.core!.every(e => e.id.startsWith('chip:bundle:'))).toBe(true)
  })

  it('没有代码事实时为允许边（U16）', () => {
    const v = projectLevel(index, index.rootId)
    const sv = structureView(index, v, null)
    expect(baseOverlayLinks(index, v, sv, null).edges.map(e => e.id)).toEqual(sv.facts ? [] : sv.edges.map(e => e.id))
  })

  it('布局的缓存键只含视图、行与列数：依赖线不进键（三态切换节点不动）', () => {
    const v = projectLevel(index, 'infra')
    const tiers = toLayoutTiers(levelTiers(index, v, report!))
    const key = cacheKey(v, {}, tiers)
    const links = baseOverlayLinks(index, v, structureView(index, v, report), report)
    expect(links.edges.length).toBeGreaterThan(0)
    for (const l of links.edges) expect(key).not.toContain(l.id)
  })
})
