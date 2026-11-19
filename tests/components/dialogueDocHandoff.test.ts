// @vitest-environment jsdom
/**
 * 第二十六轮线 I（DL-98、DL-99，ADR-0088；原型 15、16 号）：草图里人换带后，对话输入框上方「你改了 N 处，会随下一句一起交给 AI · 查看」；
 * 改动清单顶「本回合 N · 全部 M」、换带项标题「模块名：原带 → 新带」；发出后气泡带「附：你改了 1 处 · 路由同步换带」，
 * AI 回合中清单只读（撤回换成「只读」）、那条写「已交给 AI」、顶上「本回合 0 · 全部 N」；这一轮说完后恢复。
 */
import { afterEach, describe, expect, it } from 'vitest'
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { createMemoryHistory, createRouter } from 'vue-router'
import DialogueDoc from '../../src/components/dock/DialogueDoc.vue'
import ChangesTab from '../../src/components/tree/ChangesTab.vue'
import ActionZone from '../../src/components/infobar/ActionZone.vue'
import { createDeskState, type ModelPayload } from '../../src/state/useDeskState'
import { DESK_STATE } from '../../src/state/inject'
import { NO_WRITER } from '../../src/state/sync/writer'
import type { AgentPush, AgentTransport } from '../../src/state/desk/dialogue'
import { loadModel, seedFromBaseline, sketchText } from '../../src/model'
import { CHANGE_CHIP, changeRowTitle } from '../../src/components/tree/changeRow'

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
relations:
  - { id: r.xy, from: core.a.x, to: core.a.y, type: commands }
`,
}
const STRATA = {
  path: 'intent/strata.yaml',
  text: `strata:
  core.a:
    - { id: sync, name: 同步适配器, order: 1, asks: 问, admits: 判, mayDependOn: [session], members: [core.a.x] }
    - { id: session, name: 会话, order: 2, asks: 问, admits: 判, members: [core.a.y] }
`,
}
const baseline = loadModel([SYSTEM, BASE, STRATA]).index
const SKETCH = { path: 'sketches/core.a.yaml', text: sketchText(seedFromBaseline('core.a', baseline, { id: 'd' })) }

async function setup() {
  let push: (e: AgentPush) => void = () => {}
  const agent: AgentTransport = { turn: async () => ({ ok: true }), stop: async () => {}, subscribe: (_p, cb) => ((push = cb), () => {}) }
  const router = createRouter({ history: createMemoryHistory(), routes: [{ path: '/:p*', component: { render: () => null } }] })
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
  const desk = createDeskState(async () => payload, { version: { design: 'd', revision: 'sketch' }, writer: NO_WRITER, project: 'p', agent })
  desk.attachRouter(router)
  await desk.init()
  const opts = { global: { provide: { [DESK_STATE as symbol]: desk }, plugins: [router] } }
  const dialogue = mount(DialogueDoc, opts)
  const list = mount(ChangesTab, opts)
  await flushPromises()
  const zone = mount(ActionZone, { ...opts, props: { mode: 'sketch' as const } })
  await flushPromises()
  return { desk, dialogue, list, zone, push: (e: AgentPush) => push(e) }
}

enableAutoUnmount(afterEach)

describe('线 I · 改动行（X51）', () => {
  it('换带：芯片「换带」，标题「模块名：原带 → 新带」，ID 小字', () => {
    expect(CHANGE_CHIP.restratified).toBe('换带')
    const part = { kind: 'restratified' as const, entity: 'module' as const, id: 'core.a.x', name: '路由同步', message: '换带 · 路由同步：同步适配器 → 会话' }
    expect(changeRowTitle({ kind: 'restratified', entity: 'module', id: 'core.a.x', parts: [part] }, x => x)).toEqual({
      title: '路由同步：同步适配器 → 会话',
      sub: 'core.a.x',
    })
  })
})

describe('线 I · 拖动中的待定项（DL-99，原型 10 号④）', () => {
  it('手势写入待定：清单顶上「你 · 松手后加入」，顶部「本回合 1 待定 · 全部 0 + 1」；清掉后回到原样', async () => {
    const { desk, list } = await setup()
    desk.edit.changes.setDragDraft({ module: 'core.a.x', name: '路由同步', from: '同步适配器', to: '会话' })
    await flushPromises()
    expect(list.get('[data-testid="change-draft"]').text()).toContain('路由同步：同步适配器 → 会话')
    expect(list.get('[data-testid="change-draft"]').text()).toContain('你 · 松手后加入')
    expect(list.get('[data-testid="changes-tally"]').text()).toBe('本回合 1 待定 · 全部 0 + 1')
    desk.edit.changes.setDragDraft(null)
    await flushPromises()
    expect(list.find('[data-testid="change-draft"]').exists()).toBe(false)
    expect(list.get('[data-testid="changes-tally"]').text()).toBe('本回合 0 · 全部 0')
  })
})

describe('线 I · 交给 AI（DL-98、DL-99）', () => {
  it('换带后：提示条与清单顶同一个数；发出后气泡带附件、提示条消失、本回合归零；AI 回合中清单只读并写「已交给 AI」；说完后恢复', async () => {
    const { desk, dialogue, list, zone, push } = await setup()
    expect(dialogue.find('[data-testid="handoff-hint"]').exists()).toBe(false)
    expect(list.get('[data-testid="changes-tally"]').text()).toBe('本回合 0 · 全部 0')

    desk.edit.restratify('core.a.x', 'session')
    await flushPromises()
    expect(dialogue.get('[data-testid="handoff-hint"]').text()).toContain('你改了 1 处，会随下一句一起交给 AI')
    expect(list.get('[data-testid="changes-tally"]').text()).toBe('本回合 1 · 全部 1')
    expect(list.get('[data-testid="change-chip"]').text()).toBe('换带')
    expect(list.get('[data-testid="change-title"]').text()).toBe('路由同步：同步适配器 → 会话')
    expect(list.get('[data-testid="change-pending"]').text()).toContain('还没交给 AI')
    // G6：来源写「你」/「AI」
    expect(list.get('[data-testid="change-row"] .meta').text()).toContain('· 你')
    expect(list.get('[data-testid="change-row"] .meta').text()).not.toContain('人')
    expect(list.find('[data-testid="withdraw-item"]').exists()).toBe(true)
    expect(dialogue.get('textarea[aria-label="对话输入"]').attributes('placeholder')).not.toBe('AI 回合中…')
    expect(zone.get('[data-testid="discard-button"]').attributes('disabled')).toBeUndefined()

    desk.dialogue.send({ text: '路由同步挪过来以后还有没有逆着带的流', mode: 'edit', images: [] })
    await flushPromises()
    expect(dialogue.get('[data-testid="msg-attachments"]').text()).toBe('附：你改了 1 处 · 路由同步换带')
    expect(dialogue.find('[data-testid="handoff-hint"]').exists()).toBe(false)
    expect(list.get('[data-testid="changes-tally"]').text()).toBe('本回合 0 · 全部 1')
    expect(list.get('[data-testid="change-handed"]').text()).toContain('已交给 AI')
    expect(list.get('[data-testid="change-readonly"]').text()).toBe('只读')
    expect(list.find('[data-testid="withdraw-item"]').exists()).toBe(false)
    // G7：AI 回合中输入框占位「AI 回合中…」（原型 16 号⑤）
    expect(dialogue.get('textarea[aria-label="对话输入"]').attributes('placeholder')).toBe('AI 回合中…')
    // DL-101：动作区的放弃、保存、撤销、退出置灰并写原因（Codex 1）
    for (const sel of ['[data-testid="discard-button"]', '[aria-label="保存"]', '[aria-label="撤销"]', '[data-testid="exit-sketch"]']) {
      const b = zone.get(sel)
      expect(b.attributes('disabled'), sel).toBeDefined()
      expect(b.attributes('title'), sel).toContain('AI')
    }

    const run = desk.dialogue.state.value.run
    push({ turn: run.status === 'running' ? run.turn : '', type: 'done', blocks: [] })
    await flushPromises()
    expect(list.find('[data-testid="change-readonly"]').exists()).toBe(false)
    expect(list.find('[data-testid="change-handed"]').exists()).toBe(false)
    expect(list.find('[data-testid="withdraw-item"]').exists()).toBe(true)

    // 撤回 AI 已知道的这一项：本回合 1（撤回也要告诉 AI），提示条回来
    await list.get('[data-testid="withdraw-item"]').trigger('click')
    await flushPromises()
    expect(list.get('[data-testid="changes-tally"]').text()).toBe('本回合 1 · 全部 0')
    expect(dialogue.get('[data-testid="handoff-hint"]').text()).toContain('你改了 1 处')
    desk.dialogue.send({ text: '还是放回去', mode: 'edit', images: [] })
    await flushPromises()
    expect(dialogue.findAll('[data-testid="msg-attachments"]').at(-1)!.text()).toBe('附：你改了 1 处 · 撤回 #1')
  })
})
