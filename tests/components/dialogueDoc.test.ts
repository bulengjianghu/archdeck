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
    settings: async () => ({ modes: { ask: { model: 'claude-opus-5-5', effort: 'high' }, edit: {}, renarrate: {}, say: {} }, local: {} }),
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
  return { desk, wrapper, answer, push: (e: AgentPush) => push(e) }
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

describe('PO-10（第二十八轮）：对话只问', () => {
  it('问答卡给了方案时只列出（编号、短名、做法），不给「画成设计稿」；不给「存为设计说明」；占位符「问一问…」', async () => {
    const { wrapper, answer } = await setup()
    expect(wrapper.get('textarea').attributes('placeholder')).toBe('问一问…')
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
    const rows = wrapper.findAll('[data-testid="answer-option"]')
    expect(rows.map(r => r.text())).toEqual(['1方案 A拆成两块', '2方案 B合成一块'])
    expect(wrapper.find('[data-testid="draw-option"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="save-note"]').exists()).toBe(false)
  })
})

describe('PO-25（议，P0）：问答附「复制给智能体的引用」', () => {
  it('每条问答卡末尾一个次要按钮；复制的是问题、结论、方案与依据锚点（当前版本不带上下文），格式同依据面板', async () => {
    const copied: string[] = []
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: async (t: string) => void copied.push(t) }, configurable: true })
    const { desk, wrapper, answer } = await setup()
    desk.dialogue.send({ text: '要不要把核心拆开？', mode: 'ask', images: [] })
    await answer([
      {
        kind: 'answer',
        parts: [{ text: '可以拆。理由略。', cites: [{ module: 'core', field: 'responsibility' }] }],
        options: [{ label: '方案 A', plan: '拆成两块' }],
      },
    ])
    const btn = wrapper.get('[data-testid="answer-ref"] [data-testid="copy-ref"]')
    expect(btn.text()).toBe('复制给智能体的引用')
    await btn.trigger('click')
    await flushPromises()
    expect(copied).toHaveLength(1)
    const lines = copied[0].split('\n')
    expect(lines[0]).toBe('架构台 p · 问一问：「要不要把核心拆开？」 → 可以拆。')
    expect(lines).toContain('1. 方案 A：拆成两块')
    expect(lines.at(-1)).toMatch(/^- .+（m:core）· arch evidence 'm:core'$/)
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

describe('DA-20、DA-23 对话的版式（第二十四轮 R9）', () => {
  it('按轮分组：每轮一行摘要（问题 + 结果）；单击折叠行收起这一轮、再单击展开', async () => {
    const { wrapper, answer } = await setup()
    await answer([{ kind: 'answer', parts: [{ text: '因为按读写切。' }] }])
    const turn = wrapper.get('[data-testid="turn"]')
    expect(turn.get('[data-testid="turn-fold"]').text()).toContain('为什么这样分？')
    expect(turn.get('[data-testid="turn-result"]').text()).toBe('回答')
    await turn.get('[data-testid="turn-fold"]').trigger('click')
    expect(wrapper.find('[data-testid="answer-card"]').exists()).toBe(false)
    expect(wrapper.get('[data-testid="turn"]').attributes('data-open')).toBe('false')
    await wrapper.get('[data-testid="turn-fold"]').trigger('click')
    expect(wrapper.find('[data-testid="answer-card"]').exists()).toBe(true)
  })

  it('用户消息：当时的锚点是气泡里一行小字，不标模式；AI 回答不套卡', async () => {
    const { wrapper, answer } = await setup()
    await answer([{ kind: 'answer', parts: [{ text: '答。' }] }])
    const u = wrapper.get('[data-testid="msg-user"]')
    expect(u.get('.at').text()).toBe('@ 核心')
    expect(u.find('.tag').exists()).toBe(false)
    expect(wrapper.get('[data-testid="answer-card"]').classes()).not.toContain('card')
  })

  it('DL-102（ADR-0092）：主语芯片「关于：<主语> ✕」在输入框左下；✕ 这一句不带主语（发出即复原）；模型在页脚；没有模式切换（PO-10：只问，重讲在图解标签里）', async () => {
    const { desk, wrapper } = await setup()
    expect(wrapper.find('[data-testid="anchor-bar"]').exists()).toBe(false)
    const foot = wrapper.get('.composer .foot')
    const chip = foot.get('[data-testid="anchor-chip"]')
    expect(chip.text()).toBe('关于：核心 ✕')
    await chip.get('[data-testid="anchor-off"]').trigger('click')
    expect(desk.dialogue.state.value.unanchored).toBe(true)
    expect(wrapper.get('[data-testid="anchor-chip"]').attributes('data-anchor-kind')).toBe('off')
    desk.dialogue.send({ text: '整个系统怎么分？', mode: 'ask', images: [] })
    const sent = desk.dialogue.state.value.transcript.at(-1)!
    expect(sent.anchor).toEqual({ kind: 'none' })
    expect(desk.dialogue.state.value.unanchored).toBeUndefined()
    desk.dialogue.stop()
    await flushPromises()
    expect(foot.find('[data-testid="mode-pick"]').exists()).toBe(false)
    expect(foot.get('[data-testid="agent-profile"]').text()).toBe('opus-5-5 · high')
  })

  it('出错是紧凑卡：结论说人话，原始报错收进「原文」；「重发」把这一轮的原话再发一次', async () => {
    const { desk, wrapper, push } = await setup()
    desk.dialogue.send({ text: '再说一遍', mode: 'ask', images: [] })
    const run = desk.dialogue.state.value.run
    push({ turn: run.status === 'running' ? run.turn : '', type: 'error', message: 'claude 起不来：ENOENT' })
    await flushPromises()
    const card = wrapper.get('[data-testid="msg-error"]')
    expect(card.attributes('data-kind')).toBe('error')
    expect(card.text()).toContain('这一轮出错，什么都没落')
    expect(card.get('details pre').text()).toBe('claude 起不来：ENOENT')
    expect(wrapper.get('[data-testid="turn-result"]').text()).toBe('出错')
    await card.get('[data-testid="dialogue-resend"]').trigger('click')
    const users = desk.dialogue.state.value.transcript.filter(e => e.role === 'user')
    expect(users.map(e => (e.role === 'user' ? e.input.text : ''))).toEqual(['再说一遍', '再说一遍'])
  })
})
