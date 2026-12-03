// @vitest-environment jsdom
/**
 * 验收 #12、#21、#22（SY-14；00 §3.4 L1-1）：原则树行尾「先猜 ›」进入猜一猜——先收起主语（支撑与透镜会露答案），
 * 这次浏览里选中看过这条原则的，算复习。原则页其余由 ui-principle 线的用例覆盖，这里只用一个最小的 desk。
 */
import { describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import { computed, ref, shallowRef } from 'vue'
import { DESK_STATE } from '../../src/state/inject'
import PrinciplePage from '../../src/components/principle/PrinciplePage.vue'

function fakeDesk() {
  const selection = shallowRef<{ kind: string; id: string } | null>(null)
  const rows = [
    { id: 'SP1', name: '分开', text: '读与写分开', todo: 0, bad: false },
    { id: 'SP2', name: '单向', text: '依赖单向', todo: 0, bad: false },
  ]
  const desk = {
    principles: {
      status: ref('ready'),
      error: ref(null),
      doc: ref({ goals: [], principles: [] }),
      systemRows: computed(() => rows),
      principleById: computed(() => new Map()),
      conclusionById: computed(() => new Map()),
      diffDoc: ref(null),
      diffStatus: ref('idle'),
      derived: ref({ layer: [], module: [] }),
    },
    selection,
    state: computed(() => ({ plens: null, cmp: null })),
    select: vi.fn((s: { kind: string; id: string } | null) => void (selection.value = s)),
    revealModule: vi.fn(),
    setPrincipleLens: vi.fn(),
    say: { startPredict: vi.fn() },
  }
  return desk
}

describe('验收 #12：原则树行尾「先猜 ›」', () => {
  it('点它：收起主语、进猜一猜（原则 ID、名、原文）；没看过的不算复习，选中看过的算复习', async () => {
    const desk = fakeDesk()
    const w = mount(PrinciplePage, { global: { provide: { [DESK_STATE as symbol]: desk } } })
    const entries = w.findAll('[data-testid="predict-start"]')
    expect(entries.map(e => e.text())).toEqual(['先猜 ›', '先猜 ›'])
    await entries[0].trigger('click')
    expect(desk.select).toHaveBeenLastCalledWith(null)
    expect(desk.say.startPredict).toHaveBeenLastCalledWith({ principle: 'SP1', name: '分开', text: '读与写分开', review: false })
    // 行本身的点击（选中）不被触发
    expect(desk.select).not.toHaveBeenCalledWith({ kind: 'principle', id: 'SP1' })
    // 选中 SP2 看过它的链，再猜 = 复习
    await w.find('[data-principle="SP2"]').trigger('click')
    expect(desk.selection.value).toEqual({ kind: 'principle', id: 'SP2' })
    await w.vm.$nextTick()
    await w.findAll('[data-testid="predict-start"]')[1].trigger('click')
    expect(desk.say.startPredict).toHaveBeenLastCalledWith({ principle: 'SP2', name: '单向', text: '依赖单向', review: true })
  })
})

describe('验收 #21：NodeMarks 画 ui-say 的记号', () => {
  it('原则的记号之后接说与猜的记号（中性色、带说明）；没有时不多画', async () => {
    const NodeMarks = (await import('../../src/components/nodes/NodeMarks.vue')).default
    const say = shallowRef<Record<string, string>>({ a: '待定' })
    const desk = {
      principles: { nodeState: (id: string) => ({ marks: id === 'a' ? [{ text: '⚠ 1', tone: 'warn' }] : [] }) },
      say: { marks: () => say.value },
    }
    const global = { provide: { [DESK_STATE as symbol]: desk } }
    const a = mount(NodeMarks, { props: { moduleId: 'a' }, global })
    const marks = a.findAll('[data-node-mark]')
    expect(marks.map(m => m.text())).toEqual(['⚠ 1', '待定'])
    expect(marks[1].classes()).toContain('plain')
    expect(marks[1].attributes('title')).toContain('待定，先不实现')
    expect(
      mount(NodeMarks, { props: { moduleId: 'b' }, global })
        .find('[data-testid="node-marks"]')
        .exists(),
    ).toBe(false)
    say.value = { b: '没讲' }
    const b = mount(NodeMarks, { props: { moduleId: 'b' }, global })
    expect(b.find('[data-node-mark]').text()).toBe('没讲')
  })
})

describe('验收 #22：回忆揭晓一题后，从「下一题 ›」进下一题，下一题有输入框', () => {
  it('揭晓第 1 题（地图题）停在原题看答案；点「下一题 ›」到第 2 题，出一句话的输入框', async () => {
    const RecallPanel = (await import('../../src/components/say/RecallPanel.vue')).default
    const { EMPTY_SAY, sayTransition } = await import('../../src/state/desk/say')
    const state = shallowRef(
      sayTransition(EMPTY_SAY, {
        type: 'startRecall',
        kind: 'recall',
        from: '2026-11-22',
        to: '2026-12-01',
        questions: [
          { kind: 'map', prompt: '哪些模块变了', answer: ['a'] },
          { kind: 'text', prompt: '为什么', answer: '因为' },
        ],
      }),
    )
    const act = (a: Parameters<typeof sayTransition>[1]) => void (state.value = sayTransition(state.value, a))
    const desk = {
      say: {
        state,
        recallReveal: (skipped?: boolean) => act({ type: 'recallReveal', ...(skipped ? { skipped } : {}) }),
        recallGo: (at: number) => act({ type: 'recallGo', at }),
        recallText: (text: string) => act({ type: 'recallText', text }),
        pauseRecall: vi.fn(),
      },
      edit: { changes: { items: ref([]) }, nameOf: () => undefined },
      index: ref({ modules: new Map([['a', { name: '甲' }]]) }),
    }
    const w = mount(RecallPanel, { global: { provide: { [DESK_STATE as symbol]: desk } } })
    expect(w.find('[data-testid="recall-next"]').exists()).toBe(false)
    await w.find('[data-testid="recall-skip"]').trigger('click')
    expect(w.text()).toContain('答案：甲')
    expect(w.find('[data-testid="recall-text"]').exists()).toBe(false)
    await w.find('[data-testid="recall-next"]').trigger('click')
    expect(w.find('[data-testid="recall-text"]').exists()).toBe(true)
    expect(w.find('[data-testid="recall-next"]').exists()).toBe(false)
  })
})
