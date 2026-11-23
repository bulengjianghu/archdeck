/** 第二十七轮线 A（ADR-0090 ST-8；03 第六节）：旧地址的多成员层选中键 s:<父>/<层> 的迁移 */
import { describe, expect, it } from 'vitest'
import { loadModel } from '../../src/model'
import { decodeSelection, migrateStratum } from '../../src/state/transition/url'

const files = (strata: string) => [
  { path: 'system.yaml', text: 'system: { id: sys, name: S }' },
  {
    path: 'm.yaml',
    text: 'modules:\n  - id: app\n    name: App\n    children:\n      - { id: app.a, name: A }\n      - { id: app.b, name: B }\n      - { id: app.c, name: C }\n',
  },
  { path: 'intent/strata.yaml', text: strata },
]

describe('migrateStratum', () => {
  it('这一层现在是单成员层 → m:<层模块>；不存在的层原样（随后被当作不存在的选中丢弃）；别的选中不动', () => {
    const { index } = loadModel(
      files(
        'strata:\n  app:\n    - { id: top, name: 上, order: 1, members: [app.a] }\n    - { id: low, name: 下, order: 2, members: [app.b] }\n    - { id: z, name: Z, order: 3, members: [app.c] }\n',
      ),
    )
    expect(migrateStratum(index, decodeSelection('s:app/top'))).toEqual({ kind: 'module', id: 'app.a' })
    expect(migrateStratum(index, decodeSelection('s:app/gone'))).toEqual({ kind: 'stratum', id: 'app/gone' })
    expect(migrateStratum(index, decodeSelection('m:app.b'))).toEqual({ kind: 'module', id: 'app.b' })
    expect(migrateStratum(index, null)).toBeNull()
  })

  it('仍是多成员层（草图与设计版本里只提醒、照旧生效）→ 原样保留 s:', () => {
    const { index } = loadModel(
      files('strata:\n  app:\n    - { id: top, name: 上, order: 1, members: [app.a, app.b] }\n    - { id: low, name: 下, order: 2, members: [app.c] }\n'),
    )
    expect(migrateStratum(index, decodeSelection('s:app/top'))).toEqual({ kind: 'stratum', id: 'app/top' })
  })
})
