// @vitest-environment jsdom
/**
 * Codex 审核（第二十七轮 85，主会话 88 第四节）：「核对」标签的两种边界状态——
 * S1 没有核对卡的主语（束、参与者、没有实现者的端口）写一句「这类主语没有核对」并给去处，不留空白；
 * S2 核对数据没到时卡头写「读取中」，不借用「✓ 都正常」。
 */
import { afterEach, describe, expect, it } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { createMemoryHistory, createRouter } from 'vue-router'
import Panel from '../../src/components/panel/Panel.vue'
import { createDeskState } from '../../src/state/useDeskState'
import { DESK_STATE } from '../../src/state/inject'
import { sampleFiles, scenarioFiles } from '../fixtures/sample'

const mounted: VueWrapper[] = []
afterEach(() => {
  while (mounted.length) mounted.pop()!.unmount()
})

async function mountCheck(url: string, files = sampleFiles(), opts: Parameters<typeof createDeskState>[1] = {}, settle = true) {
  const router = createRouter({ history: createMemoryHistory(), routes: [{ path: '/', component: { render: () => null } }] })
  await router.push(url)
  const desk = createDeskState(async () => ({ dir: 'model/test', files }), opts)
  desk.attachRouter(router)
  await desk.init()
  const wrapper = mount(Panel, { props: { part: 'check' }, global: { provide: { [DESK_STATE as symbol]: desk }, plugins: [router] } })
  mounted.push(wrapper)
  if (settle) await flushPromises()
  return { wrapper, desk }
}

describe('S1：没有核对卡的主语', () => {
  it('束：写「这类主语没有核对」，「看这束的成员 › 描述」切到描述标签', async () => {
    const { wrapper, desk } = await mountCheck('/?sel=b:infra=>app')
    const note = wrapper.find('[data-testid="no-check"]')
    expect(note.text()).toContain('选中的是一束')
    expect(note.text()).toContain('这类主语没有核对')
    await note.find('[data-testid="no-check-go"]').trigger('click')
    expect(desk.workspace.state.value.groups.some(g => g.active === 'view:description')).toBe(true)
  })
  it('参与者同样有一句；有核对卡的主语（模块）没有这句', async () => {
    const a = await mountCheck('/?sel=a:actor.biz', scenarioFiles())
    expect(a.wrapper.find('[data-testid="no-check"]').text()).toContain('参与者')
    const m = await mountCheck('/?sel=m:infra')
    expect(m.wrapper.find('[data-testid="no-check"]').exists()).toBe(false)
    expect(m.wrapper.find('[data-card="check"]').exists()).toBe(true)
  })
})

describe('S2：核对数据没到', () => {
  it('代码事实读取中：卡头写「读取中…」，不写「✓ 都正常」，也不给 data-count', async () => {
    // 源码清单的请求一直挂着：代码事实停在 loading
    const pending = new Promise<never>(() => {})
    const { wrapper, desk } = await mountCheck('/?sel=m:infra', sampleFiles(), {
      source: { tree: () => pending, file: async () => null, exports: async () => null, facts: () => pending },
    })
    expect(desk.facts.status.value).toBe('loading')
    const head = wrapper.find('[data-testid="check-head"]')
    expect(head.text()).toBe('读取中…')
    expect(wrapper.text()).not.toContain('都正常')
    expect(wrapper.find('[data-card="check"]').attributes('data-count')).toBeUndefined()
  })
})
