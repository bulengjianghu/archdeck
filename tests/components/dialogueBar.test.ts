// @vitest-environment jsdom
/**
 * 对话条（LY-36、DL-102–DL-105，ADR-0092）：视图区底部常驻；收着只有输入框，「展开」或开始输入即展开；主语换了不清空；
 * 「新对话」与历史下拉；引用带 data-ref-module（悬停描黄、单击选中）；回放胶囊（LY-37）。
 */
import { afterEach, describe, expect, it } from 'vitest'
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { createMemoryHistory, createRouter } from 'vue-router'
import { defineComponent, h, provide, ref } from 'vue'
import DialogueBar from '../../src/components/dock/DialogueBar.vue'
import DockPane from '../../src/components/dock/DockPane.vue'
import ScenarioChip from '../../src/components/ScenarioChip.vue'
import { SIDE_NAV, type SidePage } from '../../src/components/shared/navTab'
import { createDeskState } from '../../src/state/useDeskState'
import { DESK_STATE } from '../../src/state/inject'
import type { AgentPush, AgentTransport } from '../../src/state/desk/dialogue'
import { scenarioFiles } from '../fixtures/sample'

enableAutoUnmount(afterEach)

const MODEL = `
modules:
  - { id: core, name: 核心, summary: 给宿主一次可靠的会话 }
  - { id: edge, name: 边缘, summary: 外面 }
relations:
  - { id: rel.ce, from: core, to: edge, type: calls, description: 核心叫边缘 }
`

async function setup() {
  let push: (e: AgentPush) => void = () => {}
  const agent: AgentTransport = {
    turn: async () => ({ ok: true }),
    stop: async () => {},
    subscribe: (_p, cb) => ((push = cb), () => {}),
  }
  const router = createRouter({ history: createMemoryHistory(), routes: [{ path: '/:p*', component: { render: () => null } }] })
  await router.push('/?sel=m:core')
  const desk = createDeskState(
    async () => ({
      dir: 'model/test',
      files: [
        { path: 'system.yaml', text: 'system: { id: sys, name: S }' },
        { path: 'modules.yaml', text: MODEL },
      ],
    }),
    { project: 'p', agent },
  )
  desk.attachRouter(router)
  await desk.init()
  const page = ref<SidePage>('modules')
  const Host = defineComponent({
    setup() {
      provide(SIDE_NAV, { page })
      return () => h(DockPane, null, { default: () => h(DialogueBar) })
    },
  })
  const wrapper = mount(Host, { global: { provide: { [DESK_STATE as symbol]: desk }, plugins: [router] } })
  await flushPromises()
  const answer = async (text: string, cites: Record<string, string>[] = [{ module: 'edge', field: 'summary' }]) => {
    desk.dialogue.send({ text, mode: 'ask', images: [] })
    const r = desk.dialogue.state.value.run
    push({
      turn: r.status === 'running' ? r.turn : '',
      type: 'done',
      blocks: [{ kind: 'answer', parts: [{ text: '答', cites: cites as never }] }],
    })
    await flushPromises()
  }
  return { desk, wrapper, answer, page }
}

describe('LY-36 对话条', () => {
  it('在视图区（data-region=views）之内、testid 仍是 dialogue；缺省收着：只有页头与输入框，没有转录', async () => {
    const { wrapper } = await setup()
    const views = wrapper.get('[data-region=views]')
    expect(views.find('[data-dialogue-bar]').exists()).toBe(true)
    expect(views.find('[data-testid=dialogue]').exists()).toBe(true)
    expect(wrapper.find('[data-testid=dialogue-log]').exists()).toBe(false)
    expect(wrapper.find('[data-testid=dialogue-expand]').text()).toContain('展开')
    expect(wrapper.find('[data-dialogue-split]').exists()).toBe(false)
  })
  it('点「展开」或开始输入即展开（占视图区下半，分隔可拖）；「收起」只留输入框', async () => {
    const { wrapper, desk } = await setup()
    await wrapper.get('textarea').setValue('问')
    expect(desk.workspace.state.value.dialogue.open).toBe(true)
    expect(wrapper.find('[data-testid=dialogue-log]').exists()).toBe(true)
    expect(wrapper.find('[data-dialogue-split]').exists()).toBe(true)
    await wrapper.get('[data-testid=dialogue-collapse]').trigger('click')
    expect(desk.workspace.state.value.dialogue.open).toBe(false)
    await wrapper.get('[data-testid=dialogue-expand]').trigger('click')
    expect(desk.workspace.state.value.dialogue.open).toBe(true)
  })
  it('主语换了只换芯片，不清空；「新对话」开一条新的，旧的从下拉里找回', async () => {
    const { wrapper, desk, answer } = await setup()
    desk.workspace.setDialogueBar({ open: true })
    await answer('核心是什么？')
    desk.select({ kind: 'module', id: 'edge' })
    await flushPromises()
    expect(wrapper.get('[data-testid=anchor-chip]').text()).toContain('边缘')
    expect(wrapper.findAll('[data-testid=msg-user]')).toHaveLength(1)
    await wrapper.get('[data-testid=dialogue-new]').trigger('click')
    expect(wrapper.findAll('[data-testid=msg-user]')).toHaveLength(0)
    await wrapper.get('[data-testid=dialogue-threads]').trigger('click')
    const items = wrapper.findAll('[data-testid=dialogue-thread]')
    expect(items.map(i => i.text())).toEqual(['核心是什么？ · 1 问'])
    await items[0].trigger('click')
    expect(wrapper.findAll('[data-testid=msg-user]')).toHaveLength(1)
  })
  it('回答里的引用：悬停写统一悬停通道（画布描出），单击选中', async () => {
    const { wrapper, desk, answer } = await setup()
    desk.workspace.setDialogueBar({ open: true })
    await answer('边缘？')
    const cite = wrapper.get('[data-testid=cite]')
    expect(cite.attributes('data-ref-module')).toBe('edge')
    await cite.trigger('mouseover')
    expect(desk.hover.value).toEqual({ kind: 'module', id: 'edge' })
    await cite.trigger('click')
    expect(desk.selection.value).toEqual({ kind: 'module', id: 'edge' })
  })
  it('审核 S18、F4：芯片写主语——没选中时是系统名，且锚点真的是系统（发出去带上）；单击引用的关系即选中、悬停描出', async () => {
    const { wrapper, desk } = await setup()
    desk.select(null)
    await flushPromises()
    const chip = wrapper.get('[data-testid=anchor-chip]')
    expect(chip.text()).toBe('关于：S ✕')
    expect(chip.attributes('data-anchor-kind')).toBe('system')
    desk.dialogue.send({ text: '整体呢？', mode: 'ask', images: [] })
    expect(desk.dialogue.state.value.transcript.at(-1)!.anchor).toEqual({ kind: 'system' })
    desk.dialogue.stop()
    await flushPromises()
  })
  it('审核 F5：回答里引用的关系——行内写两端，悬停写统一悬停（关系），单击选中这条关系', async () => {
    const { wrapper, desk, answer } = await setup()
    desk.workspace.setDialogueBar({ open: true })
    // 接入层按 readCitation 读过的形状（{relation} → field: relation）
    await answer('核心和边缘？', [{ module: '', field: 'relation', relation: 'rel.ce' }])
    const cite = wrapper.get('[data-testid=cite]')
    expect(cite.text()).toBe('核心 → 边缘')
    expect(cite.attributes('data-ref-relation')).toBe('rel.ce')
    expect(cite.attributes('data-ref-module')).toBeUndefined()
    await cite.trigger('mouseover')
    expect(desk.hover.value).toEqual({ kind: 'relation', id: 'rel.ce' })
    await wrapper.get('[data-region=views]').trigger('mouseleave')
    expect(desk.hover.value).toBeNull()
    await cite.trigger('click')
    expect(desk.selection.value).toEqual({ kind: 'relation', id: 'rel.ce' })
  })
  it('I8 askDialogue：展开并预填（不发送）', async () => {
    const { wrapper, desk } = await setup()
    desk.dialogue.ask('给这条不变式加检查', 'edge')
    await flushPromises()
    expect(desk.workspace.state.value.dialogue.open).toBe(true)
    expect((wrapper.get('textarea').element as HTMLTextAreaElement).value).toBe('给这条不变式加检查')
    expect(desk.dialogue.state.value.transcript).toHaveLength(0)
    expect(desk.dialogue.state.value.anchor).toEqual({ kind: 'module', module: 'edge' })
  })
})

describe('LY-37 场景胶囊（ADR-0092）', () => {
  it('没进场景不出现；进了写「▶ 场景名 · 开头 / 第 k 步」，点名字切侧栏场景页，✕ 退出', async () => {
    const router = createRouter({ history: createMemoryHistory(), routes: [{ path: '/', component: { render: () => null } }] })
    await router.push('/')
    const desk = createDeskState(async () => ({ dir: 'model/test', files: scenarioFiles() }))
    desk.attachRouter(router)
    await desk.init()
    const page = ref<SidePage>('modules')
    const Host = defineComponent({
      setup() {
        provide(SIDE_NAV, { page })
        return () => h(ScenarioChip)
      },
    })
    const w = mount(Host, { global: { provide: { [DESK_STATE as symbol]: desk }, plugins: [router] } })
    await flushPromises()
    expect(w.find('[data-scene-chip]').exists()).toBe(false)
    desk.openScenario('sc.play')
    await flushPromises()
    expect(w.get('[data-scene-name]').text()).toMatch(/^▶ .+ · 开头$/)
    desk.next()
    await flushPromises()
    expect(w.get('[data-scene-step]').text()).toBe('· 第 1 步')
    await w.get('[data-scene-name]').trigger('click')
    expect(page.value).toBe('scenes')
    expect(desk.workspace.state.value.sidebar.open).toBe(true)
    await w.get('[aria-label=退出场景]').trigger('click')
    expect(desk.playback.value).toBeNull()
  })
})
