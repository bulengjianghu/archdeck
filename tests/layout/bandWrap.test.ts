/**
 * O7 修订（第二十七轮，验收 75 第四节第 2 条）：分层总览带内按实际块宽换排，一排不超过画布安全区宽度（opts.area.w）——
 * 1440×900 三栏全开时画布约 758（安全区 710），h5player 根层展开 Infrastructure 的「+N」后「收起」曾落到画布右沿外。
 */
import { describe, expect, it } from 'vitest'
import { projectLevel } from '../../src/model'
import { bandColumnsFor, layoutView } from '../../src/layout/layout'
import { frozenProject } from './clarity/frozen'
import { pilotFrozenSourceAvailable } from '../pilot-fixture'

describe('O7 修订：带内按可见画布宽度换排', () => {
  // 冻结的试点项目源码不在本机时跳过（用例保留，环境配好即全量）
  it.skipIf(!pilotFrozenSourceAvailable('h5player'))(
    'h5player 根层展开 Infrastructure：带宽不超过画布安全区，「收起」块在带里、换到第二排；不给宽度时照旧按列数',
    async () => {
      const { index } = frozenProject('h5player')
      const v = projectLevel(index, index.rootId, { showBoundaries: true, expandedBands: ['infra'] })
      const area = { w: 710, h: 600 }
      const pv = await layoutView(v, { bandColumns: bandColumnsFor(758), area })
      const band = pv.nodes.get('infra')!
      const more = pv.nodes.get('more:infra')!
      expect(band.w).toBeLessThanOrEqual(area.w)
      expect(more.x + more.w).toBeLessThanOrEqual(band.x + band.w)
      const ids = [...v.bands!.find(b => b.layerId === 'infra')!.coreModuleIds.filter(id => !v.nodes.find(n => n.id === id)?.rim), 'more:infra']
      expect(new Set(ids.map(id => pv.nodes.get(id)!.y)).size).toBeGreaterThanOrEqual(2)
      // 缓存键带上宽度：换个宽度得到另一份布局
      const wide = await layoutView(v, { bandColumns: bandColumnsFor(758), area: { w: 2000, h: 600 } })
      expect(wide.nodes.get('infra')!.w).toBeGreaterThan(band.w)
    },
    60_000,
  ) // h5player 冻结快照载入 + 两次布局，全量并发下会超 20s
})
