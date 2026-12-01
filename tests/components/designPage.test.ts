// @vitest-environment jsdom
/**
 * 侧栏「设计」页（第二十八轮 IA-30、IA-31、IA-36、IA-41，ADR-0095；高保真 H11、H12）：只读——浏览时列全部设计（长期约束、推进中、已归档折起），
 * 不放新建；设计里是这份设计的概览（状态、第 k / 5 步、草图与当前张的元信息人话摘要、设计记录计数、图解交智能体的指令）。
 */
import { afterEach, describe, expect, it } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { createMemoryHistory, createRouter } from 'vue-router'
import { loadModel, seedFromBaseline, sketchText } from '../../src/model'
import { createDeskState, type ModelPayload } from '../../src/state/useDeskState'
import { DESK_STATE } from '../../src/state/inject'
import { NO_WRITER } from '../../src/state/sync/writer'
import DesignPage from '../../src/components/tree/DesignPage.vue'

const SYSTEM = { path: 'system.yaml', text: 'system: { id: sys, name: S }' }
const BASE = {
  path: 'modules.yaml',
  text: `modules:
  - id: core
    name: Core
    children:
      - id: core.a
        name: A
        children:
          - { id: core.a.x, name: X }
`,
}
const baseline = loadModel([SYSTEM, BASE]).index
const SKETCH = { path: 'sketches/core.a.yaml', text: sketchText(seedFromBaseline('core.a', baseline, { id: 'd' })) }
const DESIGNS = [
  {
    id: 'd',
    name: '会话收口',
    status: 'draft' as const,
    mount: 'core.a',
    revisions: [],
    problems: [],
    sketches: [{ mount: 'core.a', file: 'designs/d/sketches/core.a.yaml' }],
  },
  { id: 'old', name: '旧设计', status: 'implemented' as const, revisions: [], problems: [] },
]
const routes = [
  { path: '/', name: 'project', component: { render: () => null } },
  { path: '/d/:design/:revision', name: 'design', component: { render: () => null } },
  { path: '/i/:intent', name: 'intent', component: { render: () => null } },
]
const mounted: VueWrapper[] = []
afterEach(() => mounted.splice(0).forEach(w => w.unmount()))

async function open(version?: { design: string; revision: string }) {
  const router = createRouter({ history: createMemoryHistory(), routes })
  await router.push('/')
  const payload: ModelPayload = version
    ? {
        dir: 'x',
        files: [SYSTEM, SKETCH],
        compare: { current: { label: '当前版本', dir: 'x', files: [SYSTEM, BASE] } },
        sketch: { file: 'designs/d/sketches/core.a.yaml', path: 'sketches/core.a.yaml', hash: 'h0' },
        sketchFiles: [{ mount: 'core.a', file: 'designs/d/sketches/core.a.yaml', path: 'sketches/core.a.yaml', hash: 'h0' }],
        designs: DESIGNS,
      }
    : { dir: 'x', files: [SYSTEM, BASE], designs: DESIGNS }
  const desk = createDeskState(async () => payload, { ...(version ? { version } : {}), writer: NO_WRITER, project: 'p' })
  desk.attachRouter(router)
  await desk.init()
  const w = mount(DesignPage, { global: { provide: { [DESK_STATE as symbol]: desk }, plugins: [router] } })
  mounted.push(w)
  await flushPromises()
  return { w, desk, router }
}

describe('IA-36（H11）：浏览时的「设计」页', () => {
  it('只读一行；推进中列出设计（名称、状态、挂在哪 · 几张草图，波 3 G）；已归档折成一行；没有新建', async () => {
    const { w, router } = await open()
    expect(w.get('[data-testid="design-readonly"]').text()).toBe('只读 · 新建和修改由智能体执行')
    const rows = w.findAll('[data-testid="design-row"]')
    expect(rows.map(r => r.text())).toEqual(['会话收口起草中挂在A · 1 张草图'])
    expect(w.text()).toContain('已归档 · 1')
    expect(w.findAll('button').map(b => b.text())).not.toContain('新建设计')
    await rows[0].trigger('click')
    await flushPromises()
    expect(router.currentRoute.value.params).toMatchObject({ design: 'd', revision: 'sketch' })
  })
})

describe('IA-30、IA-41（H12）：设计里的「设计」页', () => {
  it('名称与状态、第 1 / 5 步与下一步、草图列表与当前张的元信息人话摘要、设计记录计数、图解说明', async () => {
    const { w } = await open({ design: 'd', revision: 'sketch' })
    expect(w.get('[data-testid="design-status"]').text()).toBe('起草中')
    expect(w.get('[data-testid="design-steps"]').text()).toMatch(/^第 1 \/ 5 步 起草 · 下一步：认可前检查 ›$/)
    expect(w.get('[data-testid="design-sheets"]').text()).toContain('A')
    expect(w.get('[data-testid="sheet-meta"]').text()).toBe('实现前有效 · 不替换（这个挂载点没有长期约束）')
    expect(w.get('[data-testid="design-record-sec"]').text()).toContain('决定 0 · 血缘 0 · 待定 0')
    expect(w.get('[data-testid="design-explainers"]').text()).toContain('单个模块在图解标签里「重新讲 ›」')
  })
})
