// @vitest-environment jsdom
/**
 * 验收 #12（SY-14；00 §3.4 L1-1）：原则树行尾「先猜 ›」进入猜一猜——先收起主语（支撑与透镜会露答案），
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
