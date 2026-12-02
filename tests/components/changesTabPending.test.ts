// @vitest-environment jsdom
/**
 * 复核 R-09（SY-8）：「改动」页签在任务模式下读 tasks.pending——待定的改动显示「待定」，不进阶段组、不计待做，另成一组排在最后。
 * 模型根目录与 tests/access/tasks.test.ts 同形（一个已认可的设计，一项新增改动），认可记录 refs.say.pending 标了它。
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { createMemoryHistory, createRouter } from 'vue-router'
import { readSketchVersion } from '../../vite/readModelDir'
import { createDeskState } from '../../src/state/useDeskState'
import { NO_WRITER } from '../../src/state/sync/writer'
import { DESK_STATE } from '../../src/state/inject'
import ChangesTab from '../../src/components/tree/ChangesTab.vue'

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'arch-pending-'))
const P = path.join(root, 'model', 'p')
const write = (rel: string, text: string) => {
  fs.mkdirSync(path.dirname(path.join(P, rel)), { recursive: true })
  fs.writeFileSync(path.join(P, rel), text)
}
write('system.yaml', 'system: { id: p, name: P }')
write(
  'intent/skeleton.yaml',
  'sketch:\n  id: skeleton\n  mount: root\n  lifetime: persistent\n  closed: [core]\n  modules:\n    - id: core\n      name: Core\n      kind: layer\n      children:\n        - { id: core.a, name: A }\n',
)
write(
  'modules/all.yaml',
  'modules:\n  - { id: core.a.x, name: X, parent: core.a }\n  - { id: core.a.y, name: Y, parent: core.a }\nrelations:\n  - { id: rel.x-y, from: core.a.x, to: core.a.y, type: commands }\n',
)
write('designs/d/design.yaml', "design:\n  name: 拆出 Z\n  status: accepted\n  approval: { at: '2026-11-05', sketches: {} }\n")
write(
  'designs/d/sketches/core.a.yaml',
  'sketch:\n  id: d\n  mount: core.a\n  modules:\n    - { id: core.a.x, name: X }\n    - { id: core.a.y, name: Y }\n    - { id: core.a.z, name: Z }\n    - { id: core.a.w, name: W }\n  relations:\n    - { id: rel.x-y, from: core.a.x, to: core.a.y, type: commands }\n',
)
write(
  'designs/d/changes.json',
  JSON.stringify({
    nextNumber: 3,
    items: [
      { n: 1, key: 'added:module:core.a.z', kind: 'added', summary: '新增 Z', round: 1, by: 'ai' },
      { n: 2, key: 'added:module:core.a.w', kind: 'added', summary: '新增 W', round: 1, by: 'ai' },
    ],
  }),
)
afterAll(() => fs.rmSync(root, { recursive: true, force: true }))

const REC = {
  id: 'D-20261202T120000Z-0a0b0d',
  at: '2026-12-02T12:00:00Z',
  actor: { kind: 'human', via: 'ui' },
  action: 'design.accept',
  design: 'd',
  result: { outcome: 'applied', summary: '状态 起草中 → 已认可' },
  refs: { say: { final: '拆出 Z', rounds: 1, gaps: [], pending: ['added:module:core.a.w'] } },
}

describe('复核 R-09：「改动」页签的待定', () => {
  it('待定项显示「待定」、单列一组排在最后、不计待做；其余项照常', async () => {
    const payload = readSketchVersion(path.join(root, 'model'), 'p', 'd', path.join(root, 'src'))!
    const router = createRouter({ history: createMemoryHistory(), routes: [{ path: '/', component: { render: () => null } }] })
    await router.push('/')
    const writer = { ...NO_WRITER, decisions: async () => ({ ok: true as const, records: [REC], warnings: [] }) } as unknown as typeof NO_WRITER
    const desk = createDeskState(async () => payload, { version: { design: 'd', revision: 'sketch' }, writer, project: 'p' })
    desk.attachRouter(router)
    await desk.init()
    await desk.decisions.refresh()
    const w = mount(ChangesTab, { global: { provide: { [DESK_STATE as symbol]: desk }, plugins: [router] } })
    await flushPromises()
    const t = desk.edit.approval.tasks.value!
    expect(t.pending.map(r => r.n)).toEqual([2])
    expect(t.rows.map(r => r.n)).toEqual([1])
    const rows = w.findAll('[data-testid="change-row"]')
    expect(rows.map(r => r.attributes('data-n'))).toEqual(['1', '2'])
    const state = (n: string) => rows.find(r => r.attributes('data-n') === n)!.find('[data-testid="task-state"]')
    expect(state('2').text()).toBe('待定')
    expect(state('2').attributes('data-state')).toBe('pending')
    expect(state('1').text()).not.toBe('待定')
    expect(w.find('[data-testid="task-pending-head"]').text()).toContain('待定，先不实现 1')
    expect(w.find('[data-testid="task-counts"]').text()).toContain('待定 1')
    expect(w.find('[data-testid="task-counts"]').text()).toContain(`待做 ${t.counts.todo}`)
    expect(t.counts.todo + t.counts.done + t.counts.unchecked).toBe(1)
    w.unmount()
  })
})
