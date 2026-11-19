import { describe, expect, it } from 'vitest'
import { levelTiers, projectLevel, structureView } from '../../src/model'
import { cacheKey } from '../../src/layout/layout'
import { frozenProject as loadProject } from '../layout/clarity/frozen'
import { toLayoutTiers } from '../../src/state/desk/browse/layoutLinks'

describe('L57、C2（ADR-0081；ADR-0087 起由画布场景另行走线）：依赖线不进布局', () => {
  const { index, report } = loadProject('h5player')

  it('布局的缓存键只含视图、行与列数：依赖线不进键（三态切换节点不动）', () => {
    const v = projectLevel(index, 'infra')
    const tiers = toLayoutTiers(levelTiers(index, v, report!))
    const key = cacheKey(v, {}, tiers)
    const sv = structureView(index, v, report)
    const bundles = sv.facts ? sv.bundles : []
    expect(bundles.length).toBeGreaterThan(0)
    for (const b of bundles) expect(key).not.toContain(b.id)
  })
})
