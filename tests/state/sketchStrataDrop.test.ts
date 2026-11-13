/**
 * X31（第二十三轮补丁 C24）视图状态层：非根草图里把模块拖进另一条层带 = 换层（setStratum），落位与换层是一步；拖进「未归层」不做；
 * 分层的草图写位置时整张按显示的位置一起写（带内相对位置不错位）。
 */
import { describe, expect, it } from 'vitest'
import { createMemoryHistory, createRouter } from 'vue-router'
import { loadModel, seedFromBaseline, sketchText, stratumOfMember } from '../../src/model'
import { createDeskState, type ModelPayload } from '../../src/state/useDeskState'
import { NO_WRITER } from '../../src/state/sync/writer'
import { UNSTRATIFIED } from '../../src/layout/layout'

const SYSTEM = { path: 'system.yaml', text: 'system: { id: sys, name: S }' }
const BASE = {
  path: 'modules.yaml',
  text: `modules:
  - id: core
    name: Core
    kind: layer
    order: 1
    abstraction: 按读写切
    children:
      - id: core.a
        name: A
        children:
          - { id: core.a.x, name: X }
          - { id: core.a.y, name: Y }
`,
}
const baseline = loadModel([SYSTEM, BASE]).index
const seeded = seedFromBaseline('core.a', baseline, { id: 'd' })
const SKETCH = {
  path: 'sketches/core.a.yaml',
  text: sketchText({
    ...seeded,
    strata: {
      'core.a': [
        { id: 'up', name: '上', members: ['core.a.x'] },
        { id: 'down', name: '下', members: ['core.a.y'] },
      ],
    },
    layout: { modules: { 'core.a.x': { x: 0, y: 0 }, 'core.a.y': { x: 0, y: 400 } } },
  }),
}

async function setup() {
  const router = createRouter({ history: createMemoryHistory(), routes: [{ path: '/', component: { render: () => null } }] })
  await router.push('/')
  const payload: ModelPayload = {
    dir: 'x',
    files: [SYSTEM, SKETCH],
    compare: { current: { label: '当前版本', dir: 'x', files: [SYSTEM, BASE] } },
    sketch: { file: 'designs/d/sketches/core.a.yaml', path: 'sketches/core.a.yaml', hash: 'h0' },
    sketchFiles: [{ mount: 'core.a', file: 'designs/d/sketches/core.a.yaml', path: 'sketches/core.a.yaml', hash: 'h0' }],
    sketchPrompt: 'PROMPT',
    designs: [{ id: 'd', name: 'D', status: 'draft', revisions: [], problems: [] }],
  }
  const desk = createDeskState(async () => payload, { version: { design: 'd', revision: 'sketch' }, writer: NO_WRITER, project: 'p' })
  desk.attachRouter(router)
  await desk.init()
  return desk
}

describe('X31 拖进另一条层带 = 换层', () => {
  it('换层与落位一步；落点在新带里；整张的位置一起写', async () => {
    const desk = await setup()
    const scene = () => desk.edit.scene.value!
    const down = scene().strata.find(b => b.id === 'down')!
    const at = { x: 0, y: down.y + 40 - scene().origin.y }
    const r = desk.edit.moveToStratum('core.a.x', 'down', at)
    expect(r.ok).toBe(true)
    const def = desk.edit.session.value!.doc.sketches['core.a']
    expect(stratumOfMember(def, 'core.a', 'core.a.x')?.id).toBe('down')
    expect(Object.keys(def.layout!.modules!).sort()).toEqual(['core.a.x', 'core.a.y'])
    expect(desk.edit.session.value!.past).toHaveLength(1)
    expect([...scene().strata.find(b => b.id === 'down')!.members].sort()).toEqual(['core.a.x', 'core.a.y'])
  })

  it('拖进「未归层」不做，给原因', async () => {
    const desk = await setup()
    const r = desk.edit.moveToStratum('core.a.x', UNSTRATIFIED)
    expect(r.ok).toBe(false)
    expect(desk.edit.session.value!.past).toHaveLength(0)
  })
})
