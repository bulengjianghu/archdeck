/**
 * DL-101（第二十六轮审核 Codex 1，ADR-0088）：AI 回合中，凡是会改草图或丢弃改动的编辑入口一律被锁并给出原因——
 * 编辑操作（工具、面板表单、右键菜单都经 run）、撤销 / 重做、保存、复制展开指令、放弃、重新加载并重放、退出 / 离开、撤回一项 / 一轮、换带、
 * 认可 / 回到起草 / 放弃设计 / 归档；只读的（切张、对比口径）照常；「停止」可用，停止后全部恢复。
 * 认可锁定时：编辑与撤销被锁（approvalLock.test 已覆盖其余），放弃 / 重放只在有未保存改动时锁，离开草图放行。
 */
import { describe, expect, it } from 'vitest'
import { createMemoryHistory, createRouter } from 'vue-router'
import { loadModel, seedFromBaseline, sketchText, type DesignStatus } from '../../src/model'
import { createDeskState, type ModelPayload, type ModelWriter } from '../../src/state/useDeskState'
import { NO_WRITER } from '../../src/state/sync/writer'
import type { AgentTransport } from '../../src/state/desk/dialogue'
import { AI_BUSY } from '../../src/state/desk/edit/commands/commands'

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
          - { id: core.a.z, name: Z }
relations:
  - { id: r.xy, from: core.a.x, to: core.a.y, type: commands }
`,
}
const STRATA = {
  path: 'intent/strata.yaml',
  text: `strata:
  core.a:
    - { id: top, name: 上, order: 1, asks: 问, admits: 判, mayDependOn: [low], members: [core.a.x] }
    - { id: low, name: 下, order: 2, asks: 问, admits: 判, members: [core.a.y, core.a.z] }
`,
}
const baseline = loadModel([SYSTEM, BASE, STRATA]).index
const SKETCH = { path: 'sketches/core.a.yaml', text: sketchText(seedFromBaseline('core.a', baseline, { id: 'd' })) }

async function setup(status: DesignStatus = 'draft') {
  const writes: string[] = []
  const writer: ModelWriter = {
    ...NO_WRITER,
    saveDesignSketches: async b => (
      writes.push('save'),
      { ok: true, files: b.sketches.map(x => ({ mount: x.mount, file: `designs/d/sketches/${x.mount}.yaml`, hash: 'n' })), removed: [], dropped: [] }
    ),
    designStatus: async () => (writes.push('status'), { ok: true, file: 'design.yaml' }),
    archive: async () => (writes.push('archive'), { ok: true, file: 'design.yaml' }),
  }
  const stops: string[] = []
  const agent: AgentTransport = { turn: async () => ({ ok: true }), stop: async (_p, t) => void stops.push(t), subscribe: () => () => {} }
  const router = createRouter({ history: createMemoryHistory(), routes: [{ path: '/', component: { render: () => null } }] })
  await router.push('/')
  const payload: ModelPayload = {
    dir: 'x',
    files: [SYSTEM, STRATA, SKETCH],
    compare: { current: { label: '当前版本', dir: 'x', files: [SYSTEM, BASE, STRATA] } },
    sketch: { file: 'designs/d/sketches/core.a.yaml', path: 'sketches/core.a.yaml', hash: 'h0' },
    sketchFiles: [{ mount: 'core.a', file: 'designs/d/sketches/core.a.yaml', path: 'sketches/core.a.yaml', hash: 'h0' }],
    sketchPrompt: 'PROMPT',
    designs: [{ id: 'd', name: 'D', status, revisions: [], problems: [] }],
  }
  const desk = createDeskState(async () => payload, { version: { design: 'd', revision: 'sketch' }, writer, project: 'p', agent })
  desk.attachRouter(router)
  await desk.init()
  return { desk, writes, stops }
}
const flush = () => new Promise(r => setTimeout(r, 0))
const refused = (r: unknown) => expect(r).toMatchObject({ ok: false, reason: AI_BUSY })

describe('DL-101 AI 回合中：会改草图或丢弃改动的入口全部被锁，停止可用', () => {
  it('入口 → 受锁（逐个）；锁住时会话、编号表与文件都不动；只读的照常；停止后恢复', async () => {
    const { desk, writes, stops } = await setup()
    const e = desk.edit
    // 进入 AI 回合前先有一处没保存的改动（放弃会丢掉它）与一轮可撤回的东西
    expect(e.restratify('core.a.x', 'low')).toMatchObject({ ok: true })
    desk.dialogue.send({ text: '整理一下', mode: 'edit', images: [] })
    await flush()
    expect(e.aiBusy.value).toBe(true)
    const before = e.session.value
    const table = e.changes.table.value

    // 编辑操作（页头工具、面板表单、右键菜单都走这些命令 → run）
    refused(e.addModule('W', 'w'))
    refused(e.edit({ op: 'addStratum', parent: 'core.a', name: '中', id: 'mid' }))
    refused(e.connect('core.a.y', 'core.a.z', 'queries'))
    refused(e.updateModule('core.a.y', { responsibility: '改' }))
    refused(e.rename('core.a.y', 'yy'))
    refused(e.merge(['core.a.y', 'core.a.z'], 'YZ', 'yz'))
    refused(
      e.split('core.a.y', [
        { name: 'Y1', id: 'y1' },
        { name: 'Y2', id: 'y2' },
      ]),
    )
    refused(e.demote('core.a.z', 'core.a.y'))
    refused(e.promote('core.a.z'))
    refused(e.setAbstraction('新原则'))
    refused(e.addReference('core'))
    refused(e.remove(['core.a.z']))
    refused(e.run({ op: 'edit', sketch: 'core.a', edit: { op: 'removeRelation', id: 'r.xy' } }))
    expect(e.restratify('core.a.y', 'top')).toMatchObject({ ok: false, reason: 'AI 回合中不能拖动' })
    expect(e.restratifyRefusal('core.a.y')).toBe('AI 回合中不能拖动')
    // 撤销 / 重做
    expect(e.undo()).toBe(false)
    expect(e.redo()).toBe(false)
    // 保存、复制展开指令
    expect(await e.save()).toMatchObject({ ok: false, error: AI_BUSY })
    refused(await e.saveAndHandToAi())
    // 放弃、重新加载并重放（Codex 1）
    expect(e.dropRefusal()).toBe(AI_BUSY)
    refused(await e.discard())
    expect(await e.replayOnReload()).toEqual({ failed: [], reason: AI_BUSY })
    // 退出 / 离开草图
    expect(e.leaveRefusal()).toContain(AI_BUSY)
    expect(e.exit(true)).toBe('locked')
    expect(e.active.value).toBe(true)
    // 撤回一项 / 一轮
    expect(e.changes.withdrawItem(1)).toMatchObject({ ok: false, reason: AI_BUSY })
    // 认可、回到起草、放弃设计、归档
    expect(e.approval.acceptBlocked.value).toBe(AI_BUSY)
    refused(await e.approval.accept())
    refused(await e.approval.abandon())
    refused(await e.approval.withdraw())
    expect(e.approval.archiveBlocked.value).toBe(AI_BUSY)
    refused(await e.approval.archive())

    // 什么都没变
    expect(e.session.value).toBe(before)
    expect(e.changes.table.value).toBe(table)
    expect(e.dirty.value).toBe(true)
    expect(writes).toEqual([])

    // 只读的照常：对比口径
    e.setCompareMode('current')
    expect(e.compareMode.value).toBe('current')
    e.setCompareMode('baseline')

    // 停止可用；停止后全部恢复
    desk.dialogue.stop()
    await flush()
    expect(stops).toHaveLength(1)
    expect(e.aiBusy.value).toBe(false)
    expect(e.leaveRefusal()).toBeNull()
    expect(e.undo()).toBe(true)
    expect(e.redo()).toBe(true)
    expect(await e.discard()).toEqual({ ok: true })
    expect(e.dirty.value).toBe(false)
  })
})

describe('DL-101 认可锁定时', () => {
  it('编辑与撤销被锁；没有未保存改动时放弃 / 重放只是重读、放行；离开草图放行；复制展开指令被锁', async () => {
    const { desk } = await setup('accepted')
    const e = desk.edit
    expect(e.addModule('W', 'w')).toMatchObject({ ok: false, reason: expect.stringContaining('回到起草') })
    expect(e.undo()).toBe(false)
    expect(e.dropRefusal()).toBeNull()
    expect(await e.discard()).toEqual({ ok: true })
    expect(e.leaveRefusal()).toBeNull()
    expect(await e.saveAndHandToAi()).toMatchObject({ ok: false, reason: expect.stringContaining('回到起草') })
    expect(e.exit()).toBe('done')
  })
})
