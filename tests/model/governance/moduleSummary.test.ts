/** 模块摘要（MSU-1–MSU-4，契约「第三轮补充」S2）：给 GIX 图例的名字、一句话职责、层、父模块与深链 */
import { describe, expect, it } from 'vitest'
import { loadModel, locateAll, moduleSummaries, ROOT_MOUNT, type SketchDef } from '@/model'

/** 同接入层（scripts/agent/summary.ts）的平铺 */
const flat = (def: SketchDef) => locateAll(def).map(m => ({ id: m.id, parentId: m.parentId === ROOT_MOUNT ? undefined : m.parentId, node: m.node }))
import { files } from './helpers'

const { index } = loadModel(files())

describe('moduleSummaries', () => {
  it('MSU-1：名字、职责（responsibility 截出为待提炼）、最外一层、父模块；保持给的顺序并去重', () => {
    const r = moduleSummaries(index, 'demo', ['core.api', 'ui', 'core.api'])
    expect(r.modules.map(m => m.id)).toEqual(['core.api', 'ui'])
    const api = r.modules[0]
    expect(api).toMatchObject({
      found: true,
      planned: false,
      name: 'Api',
      summary: '对外接口',
      summaryPending: true,
      stratum: { id: 'core', name: 'Core', parent: 'sys' },
      parent: { id: 'core', name: 'Core' },
      anchor: null,
    })
    expect(api.strata).toEqual([api.stratum])
    // 层本身：所在的层就是它自己；父模块是系统根
    expect(r.modules[1]).toMatchObject({ stratum: { id: 'ui' }, parent: { id: 'sys', name: 'Sys' } })
  })

  it('MSU-1：写了 summary 的取 summary、不是待提炼；没有声明分层的祖先时层为 null', () => {
    const { index: plain } = loadModel([
      { path: 'system.yaml', text: 'system: { id: sys, name: Sys }' },
      { path: 'modules/m.yaml', text: 'modules:\n  - { id: a, name: A, summary: 做一件事, responsibility: 长一点的说明。第二句 }\n' },
    ])
    const [a] = moduleSummaries(plain, 'p', ['a']).modules
    expect(a).toMatchObject({ summary: '做一件事', summaryPending: false, stratum: null, strata: [] })
  })

  it('MSU-2：深链带父模块的 level 与 m: 选中；父模块是根时不带 level；项目首页', () => {
    const r = moduleSummaries(index, 'gix 3', ['core.impl', 'core'])
    expect(r.home).toBe('/#/p/gix%203')
    expect(r.modules[0].deepLink).toBe('/#/p/gix%203?level=core&sel=m:core.impl')
    expect(r.modules[1].deepLink).toBe('/#/p/gix%203?sel=m:core')
  })

  it('MSU-3：约定草图里的新模块——名字与职责取草图，父模块取草图父链，深链与层按描述里最近的祖先', () => {
    const sketch: SketchDef = {
      id: 'task-1',
      mount: 'core',
      modules: [
        {
          id: 'core.cache',
          name: 'Cache',
          summary: '按输入指纹复用证据',
          children: [{ id: 'core.cache.key', name: 'Key', responsibility: '算指纹。细节' }],
        },
      ],
    }
    const r = moduleSummaries(index, 'demo', ['core.cache', 'core.cache.key', 'core.impl'], flat(sketch))
    expect(r.modules[0]).toMatchObject({
      found: true,
      planned: true,
      name: 'Cache',
      summary: '按输入指纹复用证据',
      parent: { id: 'core', name: 'Core' },
      stratum: { id: 'core' },
      anchor: { id: 'core', name: 'Core' },
      deepLink: '/#/p/demo?sel=m:core',
    })
    expect(r.modules[1]).toMatchObject({
      planned: true,
      summary: '算指纹',
      summaryPending: true,
      parent: { id: 'core.cache', name: 'Cache' },
      anchor: { id: 'core' },
    })
    // 描述里有的照旧不是 planned
    expect(r.modules[2]).toMatchObject({ planned: false, deepLink: '/#/p/demo?level=core&sel=m:core.impl' })
    expect(r.unknown).toEqual([])
  })

  it('MSU-3：挂在根上的草图模块，父模块是系统根，深链给项目首页', () => {
    const sketch: SketchDef = { id: 't', mount: 'root', modules: [{ id: 'infra', name: 'Infra' }] }
    const [m] = moduleSummaries(index, 'demo', ['infra'], flat(sketch)).modules
    expect(m).toMatchObject({ planned: true, parent: { id: 'sys', name: 'Sys' }, anchor: { id: 'sys' }, deepLink: '/#/p/demo', stratum: null })
  })

  it('MSU-4：找不到的 ID 标 found: false、其余为空，并列进 unknown', () => {
    const r = moduleSummaries(index, 'demo', ['nope', 'core.api'])
    expect(r.modules[0]).toEqual({
      id: 'nope',
      found: false,
      planned: false,
      name: null,
      summary: null,
      summaryPending: false,
      stratum: null,
      strata: [],
      parent: null,
      deepLink: null,
      anchor: null,
    })
    expect(r.unknown).toEqual(['nope'])
  })
})
