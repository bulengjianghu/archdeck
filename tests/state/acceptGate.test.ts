/**
 * DL-94、DL-90、LY-21（第二十五轮 R4.3–R4.4）：「认可」只看检查单（同一个函数）；交接条目的「已做 / 不用做了」落盘为设计记录的结项、
 * 写回后检查单就地重算；记录与草图不一致拦认可、作废后放行；「认可」被拦时点它请求展开检查单。
 */
import { describe, expect, it } from 'vitest'
import { createMemoryHistory, createRouter } from 'vue-router'
import { applyPageNoteOp, loadModel, parseDesignNotes, seedFromBaseline, serializeNotes, sketchText, type TranscriptRecord } from '../../src/model'
import { createDeskState, type ModelPayload, type ModelWriter } from '../../src/state/useDeskState'
import { NO_WRITER } from '../../src/state/sync/writer'
import { acceptGate } from '../../src/state/desk/edit/checklist'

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
relations:
  - { id: r.xy, from: core.a.x, to: core.a.y, type: commands }
`,
}
const baseline = loadModel([SYSTEM, BASE]).index
const SKETCH = { path: 'sketches/core.a.yaml', text: sketchText(seedFromBaseline('core.a', baseline, { id: 'd' })) }
const NOTES = `notes:
  lineage:
    - { id: l1, from: [core.a.y], to: [core.a.z], kind: move, at: '2026-11-16T00:00:00Z', by: ai }
`
const TRANSCRIPT: TranscriptRecord[] = [
  {
    at: '2026-11-16T01:00:00Z',
    turn: 't1',
    request: { mode: 'edit', anchor: { kind: 'none' }, text: '画', images: [] },
    result: { turn: 't1', type: 'done', blocks: [{ kind: 'handoff', items: [{ text: '定一下 X 的名字', module: 'core.a.x' }] }] },
  } as unknown as TranscriptRecord,
]

async function setup() {
  const router = createRouter({ history: createMemoryHistory(), routes: [{ path: '/', component: { render: () => null } }] })
  await router.push('/')
  let record = NOTES
  const writer: ModelWriter = {
    ...NO_WRITER,
    editRecord: async b => {
      const r = applyPageNoteOp(parseDesignNotes(record).notes, b.op, 't')
      if (!r.ok) return { ok: false, error: r.reason }
      record = serializeNotes(r.notes)
      return { ok: true, text: record }
    },
  }
  const payload: ModelPayload = {
    dir: 'x',
    files: [SYSTEM, SKETCH],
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
  return desk
}

describe('DL-94 认可门槛唯一', () => {
  it('「认可」的原因 = 检查单的拦法；记录不一致与交接各拦一条', async () => {
    const desk = await setup()
    const c = desk.edit.checklist.value!
    expect(c.counts).toMatchObject({ record: 1, handoff: 1 })
    expect(c.items.find(x => x.kind === 'handoff')).toMatchObject({ round: 1, module: 'core.a.x' })
    expect(desk.edit.approval.acceptBlocked.value).toBe(acceptGate(c))
    expect(desk.edit.approval.acceptBlocked.value).toContain('认可前还差 2 项')
    expect((await desk.edit.approval.accept()).ok).toBe(false)
  })
  it('DL-90：已做 / 作废落盘后检查单就地重算，全绿即可认可；未保存的改动照样拦（检查单包含迁移表的条件）', async () => {
    const desk = await setup()
    const h = desk.edit.checklist.value!.items.find(x => x.kind === 'handoff')!
    expect((await desk.record.act({ op: 'closeHandoff', key: h.handoff!, text: h.text, outcome: 'done' })).ok).toBe(true)
    expect(desk.record.notes.value.handoffs).toHaveLength(1)
    expect((await desk.record.act({ op: 'voidNote', id: 'l1' })).ok).toBe(true)
    expect(desk.edit.checklist.value!.green).toBe(true)
    expect(desk.edit.approval.acceptBlocked.value).toBeNull()
    desk.edit.edit({ op: 'addModule', parent: 'core.a', name: 'W', id: 'w' })
    expect(desk.edit.approval.acceptBlocked.value).toContain('未保存的张')
  })
  it('LY-21：被拦时请求展开检查单（序号递增）', async () => {
    const desk = await setup()
    const n = desk.edit.checklistReveal.value
    desk.edit.revealChecklist()
    expect(desk.edit.checklistReveal.value).toBe(n + 1)
  })
})
