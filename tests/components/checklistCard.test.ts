// @vitest-environment jsdom
/**
 * LY-22 检查单条目（勾、展开、跳、每类就地动作）与 LY-23 任务单里就地认可偏差（第二十五轮 R4.5、R4.6）。
 * 版面与真实点击由 E2E 守；这里守结构与意图：勾只给「需要你做的事」、带轮次、「不用做了」落盘后条目消失、记录类给补草图 / 作废，
 * 待做项的偏差旁有「认可偏差（写理由）」、提交走 accept 写端点。
 */
import { afterEach, describe, expect, it } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { createMemoryHistory, createRouter } from 'vue-router'
import { applyPageNoteOp, loadModel, parseDesignNotes, seedFromBaseline, serializeNotes, sketchText, type TranscriptRecord } from '../../src/model'
import { createDeskState, type ModelPayload, type ModelWriter } from '../../src/state/useDeskState'
import { NO_WRITER } from '../../src/state/sync/writer'
import { DESK_STATE } from '../../src/state/inject'
import ChecklistCard from '../../src/components/tree/ChecklistCard.vue'
import AcceptDeviation from '../../src/components/tree/AcceptDeviation.vue'

const SYSTEM = { path: 'system.yaml', text: 'system: { id: sys, name: S }' }
const BASE = {
  path: 'modules.yaml',
  text: `modules:
  - id: core
    name: Core
    kind: layer
    order: 1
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
const NOTES = `notes:\n  lineage:\n    - { id: l1, from: [core.a.y], to: [core.a.z], kind: move, at: '2026-11-16T00:00:00Z', by: ai }\n`
const TRANSCRIPT = [
  {
    at: '2026-11-16T01:00:00Z',
    turn: 't1',
    request: { mode: 'edit', anchor: { kind: 'none' }, text: '画', images: [] },
    result: { turn: 't1', type: 'done', blocks: [{ kind: 'handoff', items: [{ text: '定一下 X 的名字，这句话很长很长很长', module: 'core.a.x' }] }] },
  },
] as unknown as TranscriptRecord[]

const mounted: VueWrapper[] = []
afterEach(() => {
  while (mounted.length) mounted.pop()!.unmount()
})

async function setup(sketch = SKETCH) {
  const router = createRouter({ history: createMemoryHistory(), routes: [{ path: '/', component: { render: () => null } }] })
  await router.push('/')
  let record = NOTES
  const accepted: { deviation: string; reason: string }[] = []
  const writer: ModelWriter = {
    ...NO_WRITER,
    editRecord: async b => {
      const r = applyPageNoteOp(parseDesignNotes(record).notes, b.op, 't')
      if (!r.ok) return { ok: false, error: r.reason }
      record = serializeNotes(r.notes)
      return { ok: true, text: record }
    },
    accept: async b => (accepted.push({ deviation: b.deviation, reason: b.reason }), { ok: true, file: 'designs/d/design.yaml' }),
  }
  const payload: ModelPayload = {
    dir: 'x',
    files: [SYSTEM, sketch],
    compare: { current: { label: '当前版本', dir: 'x', files: [SYSTEM, BASE] } },
    sketch: { file: 'designs/d/sketches/core.a.yaml', path: 'sketches/core.a.yaml', hash: 'h0' },
    sketchFiles: [{ mount: 'core.a', file: 'designs/d/sketches/core.a.yaml', path: 'sketches/core.a.yaml', hash: 'h0' }],
    sketchPrompt: 'P',
    designs: [{ id: 'd', name: 'D', status: 'draft', revisions: [], problems: [] }],
    record: NOTES,
    transcript: TRANSCRIPT,
  }
  const desk = createDeskState(async () => payload, { version: { design: 'd', revision: 'sketch' }, writer, project: 'p' })
  desk.attachRouter(router)
  await desk.init()
  const global = { provide: { [DESK_STATE as symbol]: desk }, plugins: [router] }
  return { desk, global, accepted }
}

describe('LY-22 检查单条目', () => {
  it('勾只给「需要你做的事」，带第 N 轮；每条可展开、可跳；记录类给补草图 / 作废', async () => {
    const { global } = await setup()
    const w = mount(ChecklistCard, { global })
    mounted.push(w)
    const rows = w.findAll('[data-testid="check-item"]')
    expect(rows).toHaveLength(2)
    const handoff = w.find('[data-check="handoff"]')
    expect(handoff.find('[data-testid="check-done"]').exists()).toBe(true)
    expect(handoff.text()).toContain('第 1 轮')
    expect(w.find('[data-check="record"] [data-testid="check-done"]').exists()).toBe(false)
    expect(w.find('[data-testid="record-fill"]').exists()).toBe(true)
    expect(w.find('[data-testid="record-void"]').exists()).toBe(true)
    expect(w.findAll('[data-testid="check-jump"]')).toHaveLength(2)
    const text = handoff.find('button.text')
    await text.trigger('click')
    expect(text.attributes('aria-expanded')).toBe('true')
  })
  it('「不用做了」与「这条作废」落盘后条目消失，检查单全绿', async () => {
    const { desk, global } = await setup()
    const w = mount(ChecklistCard, { global })
    mounted.push(w)
    await w.find('[data-testid="handoff-dropped"]').trigger('click')
    await flushPromises()
    expect(desk.record.notes.value.handoffs[0]).toMatchObject({ outcome: 'dropped', round: 1 })
    await w.find('[data-testid="record-void"]').trigger('click')
    await flushPromises()
    expect(desk.edit.checklist.value!.green).toBe(true)
    expect(w.find('[data-testid="checklist-head"]').text()).toContain('认可前检查全绿')
  })
})

describe('DL-97 检查单也显示影响面（第二十五轮合并，D 线 R5 的呈现补到 B 线的检查单）', () => {
  it('有改动时检查单头下一行：直接改动按分组计数、直接受影响一跳、更远只给数，与认可总览同一份数据', async () => {
    const def = seedFromBaseline('core.a', baseline, { id: 'd' })
    def.modules!.push({ id: 'core.a.w', name: 'W' })
    const { desk, global } = await setup({ path: 'sketches/core.a.yaml', text: sketchText(def) })
    const w = mount(ChecklistCard, { global })
    mounted.push(w)
    const ov = desk.edit.approval.overview.value
    expect(ov.impact).not.toBeNull()
    const line = w.find('[data-testid="checklist-impact"]')
    expect(line.exists()).toBe(true)
    expect(line.text()).toContain(`直接改动 ${ov.impact!.directCount} 个模块`)
    for (const g of ov.direct) expect(line.find(`[data-group="${g.group}"]`).text()).toContain(String(g.modules.length))
    expect(line.text()).toContain(`直接受影响 ${ov.impact!.dependents.length} 个`)
  })
  it('没有改动时不显示', async () => {
    const { global } = await setup()
    const w = mount(ChecklistCard, { global })
    mounted.push(w)
    expect(w.find('[data-testid="checklist-impact"]').exists()).toBe(false)
  })
})

describe('LY-23 任务单里就地认可偏差', () => {
  it('每条偏差旁「认可偏差（写理由）」，提交走 accept 写端点（理由必填）', async () => {
    const { global, accepted } = await setup()
    const w = mount(AcceptDeviation, { global, props: { deviations: [{ key: 'missing-relation:rel.v4', message: '缺关系 rel.v4' }], landing: 'owner' } })
    mounted.push(w)
    expect(w.text()).toContain('缺关系 rel.v4')
    await w.find('button.link').trigger('click')
    const box = w.find('input, textarea')
    expect(box.attributes('placeholder')).toContain('归档时晋升')
    await box.setValue('第 23 轮已按代码改了')
    await w.find('form').trigger('submit')
    await flushPromises()
    expect(accepted).toEqual([{ deviation: 'missing-relation:rel.v4', reason: '第 23 轮已按代码改了' }])
  })
})
