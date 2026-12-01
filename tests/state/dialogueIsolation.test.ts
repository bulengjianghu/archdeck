/**
 * 第二十三轮 R1（DA-12，ADR-0065）的视图状态层：AI 改动块逐条隔离——不合法的单条不应用、列进提议卡，其余照常成一步；
 * 收下的操作互相依赖、应用时做不成（先加框后连线、加框那条没收下）整块不落；对不上的引用不显示（不画「引用无效」）。
 */
import { describe, expect, it } from 'vitest'
import { createMemoryHistory, createRouter } from 'vue-router'
import { loadModel, seedFromBaseline, sketchText, type EditBlock } from '../../src/model'
import { createDeskState, type ModelPayload } from '../../src/state/useDeskState'
import { NO_WRITER } from '../../src/state/sync/writer'
import { citeViews } from '../../src/state/desk/dialogue'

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
const SKETCH = { path: 'sketches/core.a.yaml', text: sketchText(seedFromBaseline('core.a', baseline, { id: 'd' })) }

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

const edit = (ops: unknown[]): EditBlock => ({ kind: 'edit', ops: ops as EditBlock['ops'] })
const ADD_W = { op: 'edit', sketch: 'core.a', edit: { op: 'addModule', parent: 'core.a', name: 'W', id: 'w' } }

describe('DA-12 改动块逐条隔离', () => {
  it('不合法的单条（AI 不许的 moveNode、不认识的操作）不应用、列进提议卡，其余照常成一步', async () => {
    const desk = await setup()
    const out = desk.edit.changes.applyAgentRound(
      [edit([ADD_W, { op: 'edit', sketch: 'core.a', edit: { op: 'moveNode', positions: {} } }, { op: 'teleport' }])],
      't1',
    )
    expect(out).toMatchObject({ kind: 'proposal', applied: true, round: 1 })
    expect(out?.applied && out.skipped).toEqual([expect.stringMatching(/^第 2 条：.*moveNode/), expect.stringMatching(/^第 3 条：.*teleport/)])
    expect(desk.edit.session.value?.doc.sketches['core.a'] && JSON.stringify(desk.edit.session.value.doc.sketches['core.a'])).toContain('core.a.w')
    expect(desk.edit.session.value?.past).toHaveLength(1)
  })

  it('收下的操作互相依赖：加框那条没收下、连线那条做不成——整块不落，原因里列出没收下的', async () => {
    const desk = await setup()
    const before = desk.edit.session.value
    const out = desk.edit.changes.applyAgentRound(
      [
        edit([
          { op: 'edit', sketch: 'core.a', edit: { op: 'addModule', parent: 'core.a', id: 'w' } },
          { op: 'edit', sketch: 'core.a', edit: { op: 'connect', from: 'core.a.w', to: 'core.a.x', type: 'queries' } },
        ]),
      ],
      't1',
    )
    expect(out).toMatchObject({ kind: 'proposal', applied: false })
    expect(!out?.applied && out?.reasons.some(r => r.startsWith('（没收下）第 1 条'))).toBe(true)
    expect(desk.edit.session.value).toBe(before)
  })

  it('全部不合法：不落，原因就是各条的原因', async () => {
    const desk = await setup()
    const out = desk.edit.changes.applyAgentRound([edit([{ op: 'edit', sketch: 'core.a', edit: { op: 'autoArrange' } }])], 't1')
    expect(out).toEqual({ kind: 'proposal', applied: false, reasons: [expect.stringMatching(/^第 1 条：.*autoArrange/)] })
  })
})

describe('X28、X29（第二十三轮补丁 C23）按张隔离与地址换算', () => {
  it('一条做不成：只这一条不落（O4，第二十八轮 1a），其余照常成一步；提议卡写哪张第几条、为什么；写到层（core）的换算到根草图', async () => {
    const desk = await setup()
    const out = desk.edit.changes.applyAgentRound(
      [
        edit([
          ADD_W,
          { op: 'edit', sketch: 'core.a', edit: { op: 'removeRelation', id: 'rel.nope' } },
          { op: 'edit', sketch: 'core', edit: { op: 'updateModule', id: 'core.a', patch: { name: 'A2' } } },
        ]),
      ],
      't1',
    )
    expect(out).toMatchObject({
      kind: 'proposal',
      applied: true,
      round: 1,
      failed: [{ sheet: 'core.a', ops: 1, op: 2, reason: expect.stringContaining('rel.nope') }],
    })
    const doc = desk.edit.session.value!.doc.sketches
    // 同张的加框照常落了（此前整张回滚）
    expect(JSON.stringify(doc['core.a'])).toContain('core.a.w')
    expect(JSON.stringify(doc.root)).toContain('A2')
    expect(desk.edit.session.value?.past).toHaveLength(1)
  })

  it('全部没落：整轮不落，原因按条列出', async () => {
    const desk = await setup()
    const before = desk.edit.session.value
    const out = desk.edit.changes.applyAgentRound([edit([{ op: 'edit', sketch: 'core.a', edit: { op: 'removeRelation', id: 'rel.nope' } }])], 't1')
    expect(out).toEqual({ kind: 'proposal', applied: false, reasons: [expect.stringMatching(/^「A」那张第 1 条没落：.*rel\.nope/)] })
    expect(desk.edit.session.value).toBe(before)
  })
})

describe('X29 修订（第二十四轮 R3）：0 条操作的张不计入失败', () => {
  it('回放 sketch-editor2 那一轮：当前张是空推出张（叶子推出、没有模块），AI 只改别的张——照常落、不报「部分生效」', async () => {
    const desk = await setup()
    expect(desk.edit.openMount('core.a.x').ok).toBe(true)
    expect(desk.edit.sheets.value.find(x => x.mount === 'core.a.x')).toMatchObject({ blank: true, file: false })
    const out = desk.edit.changes.applyAgentRound([edit([ADD_W])], 't1')
    expect(out).toMatchObject({ kind: 'proposal', applied: true, round: 1 })
    expect(out && 'failed' in out && out.failed).toBeFalsy()
    // 空推出张不写：保存请求里没有它
    expect(desk.edit.dirtySketches.value).not.toContain('core.a.x')
  })
})

describe('DA-12 引用宽进', () => {
  it('abstraction 等补进的字段按描述填原文；对不上的（模块不在、字段为空）不显示', () => {
    const v = citeViews(baseline, [
      { module: 'core', field: 'abstraction' },
      { module: 'core', field: 'excludes' },
      { module: 'ghost', field: 'summary' },
    ])
    expect(v).toEqual([{ ok: true, cite: { module: 'core', field: 'abstraction' }, module: 'core', name: 'Core', label: '切分原则', text: '按读写切' }])
  })
})
