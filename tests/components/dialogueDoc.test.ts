// @vitest-environment jsdom
/**
 * 对话标签的问答卡（第二十三轮 R1、R2、R3；DA-12、DA-13、DA-14，DL-52、DL-56、DL-58）：
 * 段落按 Markdown 渲染、「推断」是段首小标签、引用折叠成一行「模块 · 字段」点开看原文、对不上的引用不显示；
 * 没收下的块原位说一句、原文可展开；问答卡给了可画的方案时每个方案一个「画成设计稿」。
 */
import { afterEach, describe, expect, it } from 'vitest'
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { createMemoryHistory, createRouter } from 'vue-router'
import DialogueDoc from '../../src/components/dock/DialogueDoc.vue'
import { createDeskState } from '../../src/state/useDeskState'
import { DESK_STATE } from '../../src/state/inject'
import type { AgentPush, AgentTransport } from '../../src/state/desk/dialogue'
import type { AgentBlock } from '../../src/model'

const MODEL = `
modules:
  - { id: core, name: 核心, summary: 给宿主一次可靠的会话, abstraction: 按读写切 }
`

async function setup() {
  let push: (e: AgentPush) => void = () => {}
  const agent: AgentTransport = {
    turn: async () => ({ ok: true }),
    stop: async () => {},
    subscribe: (_p, cb) => ((push = cb), () => {}),
    settings: async () => ({ modes: { ask: { model: 'claude-opus-5-5', effort: 'high' }, edit: {}, renarrate: {} }, local: {} }),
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
  const wrapper = mount(DialogueDoc, { global: { provide: { [DESK_STATE as symbol]: desk }, plugins: [router] } })
  await flushPromises()
  const answer = async (blocks: AgentBlock[], used?: { model?: string; effort?: 'high' }) => {
    desk.dialogue.send({ text: '为什么这样分？', mode: 'ask', images: [] })
    const run = desk.dialogue.state.value.run
    push({ turn: run.status === 'running' ? run.turn : '', type: 'done', blocks, ...(used ? { agent: used } : {}) })
    await flushPromises()
  }
  return { desk, wrapper, answer }
}

enableAutoUnmount(afterEach)

describe('DL-56 问答卡可读', () => {
  it('段落按 Markdown 渲染（列表、加粗、行内代码、小标题），不渲染原始 HTML', async () => {
    const { wrapper, answer } = await setup()
    await answer([{ kind: 'answer', parts: [{ text: '### 结论\n**不是**入口层：\n- 走 `src/model/index.ts`\n- 第二点\n<b>x</b>' }] }])
    const part = wrapper.get('[data-testid="answer-part"]')
    expect(part.find('h3').text()).toBe('结论')
    expect(part.find('strong').text()).toBe('不是')
    expect(part.findAll('li')).toHaveLength(2)
    expect(part.find('code').text()).toBe('src/model/index.ts')
    expect(part.find('b').exists()).toBe(false)
  })

  it('「推断」是段首的小标签，段落不再整段变色；引用折叠成一行「模块 · 字段」，点「原文」才展开；对不上的引用不显示', async () => {
    const { wrapper, answer } = await setup()
    await answer([
      {
        kind: 'answer',
        parts: [
          {
            text: '它这样切。',
            inferred: true,
            cites: [
              { module: 'core', field: 'abstraction' },
              { module: 'ghost', field: 'summary' },
            ],
          },
        ],
      },
    ])
    const part = wrapper.get('[data-testid="answer-part"]')
    expect(part.get('.part-body > [data-testid="inferred"]').text()).toBe('推断')
    const cites = part.findAll('[data-testid="cite"]')
    expect(cites).toHaveLength(1)
    expect(part.get('.cite-row').text()).toContain('核心 · 切分原则')
    expect(part.find('[data-testid="cite-text"]').exists()).toBe(false)
    await part.get('[data-testid="cite-toggle"]').trigger('click')
    expect(part.get('[data-testid="cite-text"]').text()).toBe('按读写切')
    expect(wrapper.find('[data-testid="cite-bad"]').exists()).toBe(false)
    expect(wrapper.text()).not.toContain('引用无效')
  })
})

describe('DL-52 没收下的块原位说明', () => {
  it('invalid 块按自称的种类说一句、原因在后，原文在「看原文」里', async () => {
    const { wrapper, answer } = await setup()
    await answer([
      { kind: 'answer', parts: [{ text: '合法的照常。' }] },
      { kind: 'invalid', of: 'diagram', error: '机制图的 SVG 段没写完', raw: '{"kind":"diagram"}\n<svg' },
      { kind: 'invalid', error: '这一行不是协议（不是 JSON），已丢', raw: '随口一句' },
    ])
    expect(wrapper.get('[data-testid="answer-card"]').text()).toContain('合法的照常')
    const bad = wrapper.findAll('[data-testid="block-invalid"]')
    expect(bad.map(b => b.text().split('：')[0])).toEqual(['这张图没画出来', '有一行不是协议，已丢'])
    expect(bad[0].get('[data-testid="block-raw"] pre').text()).toContain('<svg')
  })
})

describe('DL-58 画成设计稿（当前版本上）', () => {
  it('问答卡给了可画的方案：每个方案一个按钮；单击打开「新建设计 / 加到进行中的设计」，带着要画的那一轮输入', async () => {
    const { newDesignRequest, closeNewDesign } = await import('../../src/components/edit/designHere')
    closeNewDesign()
    const { wrapper, answer } = await setup()
    await answer([
      {
        kind: 'answer',
        parts: [{ text: '两种分法。' }],
        options: [
          { label: '方案 A', plan: '拆成两块' },
          { label: '方案 B', plan: '合成一块' },
        ],
      },
    ])
    const btns = wrapper.findAll('[data-testid="draw-option"]')
    expect(btns.map(b => b.text())).toEqual(['画成设计稿 · 方案 A', '画成设计稿 · 方案 B'])
    await btns[1].trigger('click')
    expect(newDesignRequest.value?.draw).toMatch(/^按「方案 B」画成设计稿：合成一块/)
    closeNewDesign()
  })
})

describe('DL-59 模型与推理强度可见', () => {
  it('输入框上方写当前模式的「模型 · 强度」；每条回答末尾小字写这一轮实际用的', async () => {
    const { wrapper, answer } = await setup()
    expect(wrapper.get('[data-testid="agent-profile"]').text()).toBe('opus-5-5 · high')
    await answer([{ kind: 'answer', parts: [{ text: 'x' }] }])
    expect(wrapper.find('[data-testid="agent-used"]').exists()).toBe(false)
    await answer([{ kind: 'answer', parts: [{ text: 'y' }] }], { model: 'claude-opus-5-5', effort: 'high' })
    expect(wrapper.get('[data-testid="agent-used"]').text()).toBe('opus-5-5 · high')
  })
})
