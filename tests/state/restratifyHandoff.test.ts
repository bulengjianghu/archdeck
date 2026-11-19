/**
 * 第二十六轮线 I（ADR-0088）在 DeskState 上：换带的命令入口（C6）→ 一条「换带 · 你」→ 本回合 / 全部同源（DL-99）→ 发一句话带附件（DL-98）
 * → AI 回合中换带与撤回被拒、清单记「已交给 AI」→ 结束后恢复，撤回只撤这一条且也算本回合；AI 出的换带同样成模块粒度的项（来源 AI）。
 */
import { describe, expect, it } from 'vitest'
import { createMemoryHistory, createRouter } from 'vue-router'
import { loadModel, seedFromBaseline, sketchText, type EditBlock } from '../../src/model'
import { createDeskState, type ModelPayload } from '../../src/state/useDeskState'
import { NO_WRITER } from '../../src/state/sync/writer'
import type { AgentPush, AgentTransport, AgentTurnRequest } from '../../src/state/desk/dialogue'
import { RESTRATIFY_AI_BUSY } from '../../src/state/desk/edit/commands/commands'
import { saveRequest } from '../../src/state/desk/edit/save'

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
          - { id: core.a.x, name: 路由同步 }
          - { id: core.a.y, name: 浏览 }
          - { id: core.a.z, name: 会话 }
relations:
  - { id: r.xy, from: core.a.x, to: core.a.y, type: commands }
`,
}
const STRATA = {
  path: 'intent/strata.yaml',
  text: `strata:
  core.a:
    - { id: sync, name: 同步, order: 1, asks: 问, admits: 判, mayDependOn: [session], members: [core.a.x] }
    - { id: session, name: 会话, order: 2, asks: 问, admits: 判, members: [core.a.y, core.a.z] }
`,
}
const baseline = loadModel([SYSTEM, BASE, STRATA]).index
const SKETCH = { path: 'sketches/core.a.yaml', text: sketchText(seedFromBaseline('core.a', baseline, { id: 'd' })) }

function transport() {
  const sent: AgentTurnRequest[] = []
  let push: (e: AgentPush) => void = () => {}
  const t: AgentTransport = {
    turn: async (_p, b) => (sent.push(b), { ok: true }),
    stop: async () => {},
    subscribe: (_p, cb) => ((push = cb), () => {}),
  }
  return { t, sent, push: (e: AgentPush) => push(e) }
}

async function setup() {
  const router = createRouter({ history: createMemoryHistory(), routes: [{ path: '/', component: { render: () => null } }] })
  await router.push('/')
  const payload: ModelPayload = {
    dir: 'x',
    files: [SYSTEM, STRATA, SKETCH],
    compare: { current: { label: '当前版本', dir: 'x', files: [SYSTEM, BASE, STRATA] } },
    sketch: { file: 'designs/d/sketches/core.a.yaml', path: 'sketches/core.a.yaml', hash: 'h0' },
    sketchFiles: [{ mount: 'core.a', file: 'designs/d/sketches/core.a.yaml', path: 'sketches/core.a.yaml', hash: 'h0' }],
    sketchPrompt: 'PROMPT',
    designs: [{ id: 'd', name: 'D', status: 'draft', revisions: [], problems: [] }],
  }
  const agent = transport()
  const desk = createDeskState(async () => payload, { version: { design: 'd', revision: 'sketch' }, writer: NO_WRITER, project: 'p', agent: agent.t })
  desk.attachRouter(router)
  await desk.init()
  return { desk, agent }
}

const flush = () => new Promise(r => setTimeout(r, 0))

describe('线 I：换带 → 清单 → 交给 AI → AI 回合只读', () => {
  it('换带成一条「换带 · 你」；本回合 1 · 全部 1；拖回原带这项消失', async () => {
    const { desk } = await setup()
    const ch = desk.edit.changes
    expect(ch.items.value).toEqual([])
    expect(desk.edit.restratifyRefusal('core.a.x')).toBeNull()
    expect(desk.edit.restratify('core.a.x', 'session')).toMatchObject({ ok: true })
    expect(ch.items.value.map(i => [i.key, i.kind, i.by, i.summary, i.pending])).toEqual([
      ['stratum:core.a.x', 'restratified', 'human', '换带 · 路由同步：同步 → 会话', true],
    ])
    expect(ch.items.value[0].reclassified).toEqual(['r.xy'])
    expect(ch.tally.value).toEqual({ round: 1, all: 1 })
    // 同带：空操作；不存在的带、未归层：拒绝
    expect(desk.edit.restratify('core.a.x', 'session')).toMatchObject({ ok: true })
    expect(desk.edit.session.value!.past).toHaveLength(1)
    expect(desk.edit.restratify('core.a.x', 'nope')).toMatchObject({ ok: false })
    // 拖回原带：这一项消失；AI 从没见过，本回合也不留
    desk.edit.restratify('core.a.x', 'sync')
    expect(ch.items.value).toEqual([])
    expect(ch.tally.value).toEqual({ round: 0, all: 0 })
    // 不写坐标：换带后写回的草图没有 layout（旧画布在内存里落的位置也不写）
    desk.edit.restratify('core.a.x', 'session')
    desk.edit.moveNode({ 'core.a.x': { x: 10, y: 20 } })
    const req = saveRequest(desk.edit.session.value!, baseline)
    expect(req.sketches.map(w => [w.mount, w.sketch.layout])).toEqual([['core.a', undefined]])
  })

  it('发一句话：附带本回合的改动（请求的 sketch.handoff、转录的 attachments），之后不再算本回合；AI 回合中换带与撤回被拒、清单记「已交给 AI」；结束后恢复', async () => {
    const { desk, agent } = await setup()
    const ch = desk.edit.changes
    desk.edit.restratify('core.a.x', 'session')
    desk.dialogue.send({ text: '路由同步放会话带对吗', mode: 'edit', images: [] })
    await flush()
    expect(agent.sent).toHaveLength(1)
    expect(agent.sent[0].sketch?.handoff).toEqual([{ n: 1, key: 'stratum:core.a.x', kind: 'restratified', summary: '换带 · 路由同步：同步 → 会话' }])
    const user = desk.dialogue.state.value.transcript.find(e => e.role === 'user')!
    expect(user.role === 'user' && user.input.attachments?.map(a => a.n)).toEqual([1])
    expect(ch.tally.value).toEqual({ round: 0, all: 1 })
    expect(ch.items.value[0].handedAt).toBe(ch.lastHandoff.value)
    // AI 回合中：只读
    expect(desk.edit.aiBusy.value).toBe(true)
    expect(desk.edit.restratifyRefusal('core.a.y')).toBe(RESTRATIFY_AI_BUSY)
    expect(desk.edit.restratify('core.a.y', 'sync')).toMatchObject({ ok: false, reason: RESTRATIFY_AI_BUSY })
    expect(ch.withdrawItem(1)).toMatchObject({ ok: false })
    // 这一轮说完（AI 也换了一次带：成模块粒度的项，来源 AI）
    const turn = desk.dialogue.state.value.run.status === 'running' ? desk.dialogue.state.value.run.turn : ''
    const block: EditBlock = {
      kind: 'edit',
      summary: '浏览换到同步带',
      ops: [{ op: 'edit', sketch: 'core.a', edit: { op: 'setStratum', id: 'core.a.y', stratum: 'sync' } }],
    }
    agent.push({ turn, type: 'done', blocks: [block] })
    await flush()
    expect(desk.edit.aiBusy.value).toBe(false)
    expect(ch.items.value.map(i => [i.key, i.by])).toEqual([
      ['stratum:core.a.x', 'human'],
      ['stratum:core.a.y', 'ai'],
    ])
    expect(ch.tally.value).toEqual({ round: 0, all: 2 })
    // 撤回只撤这一条；撤回 AI 已知道的改动也算本回合（下一句会告诉 AI）
    expect(ch.withdrawItem(1)).toMatchObject({ ok: true })
    expect(ch.items.value.map(i => i.key)).toEqual(['stratum:core.a.y'])
    expect(ch.roundChanges.value).toEqual([{ n: 1, key: 'stratum:core.a.x', kind: 'restratified', summary: '换带 · 路由同步：同步 → 会话', withdrawn: true }])
    expect(ch.tally.value).toEqual({ round: 1, all: 1 })
  })

  it('人再改 AI 换过带的模块：来源改记人（最后修改人）', async () => {
    const { desk, agent } = await setup()
    desk.dialogue.send({ text: '整理一下', mode: 'edit', images: [] })
    await flush()
    const turn = desk.dialogue.state.value.run.status === 'running' ? desk.dialogue.state.value.run.turn : ''
    agent.push({
      turn,
      type: 'done',
      blocks: [{ kind: 'edit', summary: 's', ops: [{ op: 'edit', sketch: 'core.a', edit: { op: 'setStratum', id: 'core.a.y', stratum: 'sync' } }] }],
    })
    await flush()
    expect(desk.edit.changes.items.value.map(i => [i.key, i.by, i.pending ?? false])).toEqual([['stratum:core.a.y', 'ai', false]])
    expect(agent.sent[0].sketch?.handoff).toBeUndefined()
    // 加一条带后人再换一次：同一项，来源改记人
    expect(desk.edit.edit({ op: 'addStratum', parent: 'core.a', name: '外壳', id: 'shell' })).toMatchObject({ ok: true })
    desk.edit.restratify('core.a.y', 'shell')
    const it = desk.edit.changes.items.value.find(i => i.key === 'stratum:core.a.y')!
    expect([it.n, it.by, it.pending]).toEqual([1, 'human', true])
  })
})
