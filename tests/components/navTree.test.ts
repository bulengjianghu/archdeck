// @vitest-environment jsdom
/** 侧栏（LY-3、LY-4；原导航树 W-7、T1–T8；第二十七轮 ADR-0092 LY-31–LY-35）：竖栏切模块 / 场景 / 文件 / 待办四页（草图多「改动」），页名一行右端「筛选 ▾」（LY-4d） */
import { describe, expect, it } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { defineComponent, h, provide, ref } from 'vue'
import { createMemoryHistory, createRouter } from 'vue-router'
import SideBar from '../../src/components/tree/SideBar.vue'
import SideRail from '../../src/components/tree/SideRail.vue'
import { SIDE_NAV, type SidePage } from '../../src/components/shared/navTab'
import { SIDE_FILTERS, createSideFilters } from '../../src/components/shared/sideFilters'
import { createDeskState } from '../../src/state/useDeskState'
import { DESK_STATE } from '../../src/state/inject'
import { useTodo } from '../../src/components/tree/todoSource'
import { sampleFiles, scenarioFiles } from '../fixtures/sample'

async function mountTree(url = '/', files = sampleFiles()) {
  const router = createRouter({ history: createMemoryHistory(), routes: [{ path: '/', component: { render: () => null } }] })
  await router.push(url)
  const desk = createDeskState(async () => ({ dir: 'model/test', files }))
  desk.attachRouter(router)
  await desk.init()
  // 竖栏与侧栏共用项目视图持有的页（SIDE_NAV）
  const Host = defineComponent({
    setup() {
      provide(SIDE_NAV, { page: ref<SidePage>('modules') })
      provide(SIDE_FILTERS, createSideFilters())
      return () => [h(SideRail), h(SideBar)]
    },
  })
  const wrapper = mount(Host, { global: { provide: { [DESK_STATE as symbol]: desk }, plugins: [router] } })
  await flushPromises()
  const row = (id: string) => wrapper.findAll('.row').find(r => r.attributes('data-id') === id)
  return { wrapper, desk, router, row }
}

/** 竖栏的三页（悬停名 = aria-label） */
const railNames = (wrapper: Awaited<ReturnType<typeof mountTree>>['wrapper']) => wrapper.findAll('[data-rail]').map(t => t.attributes('aria-label'))
const pageName = (wrapper: Awaited<ReturnType<typeof mountTree>>['wrapper']) => wrapper.find('[data-side-page-name]').text()

describe('模块树', () => {
  it('LY-31、T3：竖栏四页（模块、场景、文件、待办）；模块页「筛选 ▾」里没有树模式；展开到当前层次并标出它，选中的模块高亮', async () => {
    const { wrapper, row } = await mountTree('/?level=infra.framework&sel=m:infra.framework.sm')
    expect(railNames(wrapper)).toEqual(['模块', '场景', '文件', '待办'])
    expect(pageName(wrapper)).toBe('模块')
    await wrapper.find('[data-side-filter]').trigger('click')
    expect(wrapper.find('[data-filter-pop]').text()).not.toContain('按文件')
    expect(wrapper.find('[data-filter-pop]').text()).toContain('排序')
    expect(row('infra.framework')!.classes()).toContain('level')
    expect(row('infra.framework.sm')!.classes()).toContain('selected')
    // 祖先链展开，旁支不展开
    expect(row('infra')).toBeTruthy()
    expect(row('app.solution')).toBeUndefined()
  })

  it('T3：画布上下钻或选中，树同步展开与高亮', async () => {
    const { desk, row } = await mountTree()
    expect(row('infra.framework')).toBeUndefined()
    desk.drillInto('infra')
    desk.select({ kind: 'module', id: 'infra.framework' })
    await flushPromises()
    expect(row('infra')!.classes()).toContain('level')
    expect(row('infra.framework')!.classes()).toContain('selected')
  })

  it('T4：单击定位（跳到所在层次并选中），单击系统回根层，双击有子模块的下钻', async () => {
    const { desk, row, router } = await mountTree('/?level=infra')
    await row('infra.framework')!.find('.caret').trigger('click')
    await row('infra.framework.sm')!.trigger('click')
    expect(desk.levelId.value).toBe('infra.framework')
    expect(desk.selection.value).toEqual({ kind: 'module', id: 'infra.framework.sm' })
    await row('infra')!.trigger('dblclick')
    expect(desk.levelId.value).toBe('infra')
    await row('sys')!.trigger('click')
    expect(desk.levelId.value).toBe('sys')
    expect(desk.selection.value).toBeNull()
    // 在当前层次内单击不新增历史（N10）
    await flushPromises()
    const before = router.options.history.state.position
    await row('infra')!.trigger('click')
    await flushPromises()
    expect(router.options.history.state.position).toBe(before)
  })

  it('T3：悬停本层可见的模块等同悬停画布节点；不在本层的不算', async () => {
    const { desk, row } = await mountTree('/?level=infra')
    await row('infra.player')!.trigger('mouseenter')
    expect(desk.hover.value).toEqual({ kind: 'module', id: 'infra.player' })
    await row('sys')!.trigger('mouseenter')
    expect(desk.hover.value).toBeNull()
  })

  it('T2：结构视角下「只看现状」开启时不列目标态模块；运行视角下不受开关影响', async () => {
    const files = scenarioFiles({ 'modules/extra.yaml': 'modules: [{ id: infra.next, parent: infra, name: Next, responsibility: 目标态, status: target }]' })
    const { wrapper, desk, row } = await mountTree('/?level=infra', files)
    expect(row('infra.next')).toBeTruthy()
    desk.setToggles({ currentOnly: true })
    await flushPromises()
    expect(row('infra.next')).toBeUndefined()
    desk.openScenario('sc.play')
    await flushPromises()
    await wrapper.find('[data-rail=modules]').trigger('click')
    expect(row('infra.next')).toBeTruthy()
  })
})

describe('LY-3、LY-4d 竖栏与筛选（负责人 2026-11-08 走查）', () => {
  it('点当前页的图标收起侧栏，点另一页的图标展开并切页；收起时竖栏还在', async () => {
    const { wrapper, desk } = await mountTree('/', scenarioFiles())
    const ws = desk.workspace
    expect(ws.state.value.sidebar.open).toBe(false)
    await wrapper.find('[data-rail=scenes]').trigger('click')
    expect(ws.state.value.sidebar.open).toBe(true)
    expect(pageName(wrapper)).toBe('场景')
    expect(wrapper.find('[data-rail=scenes]').attributes('aria-pressed')).toBe('true')
    await wrapper.find('[data-rail=modules]').trigger('click')
    expect(ws.state.value.sidebar.open).toBe(true)
    expect(pageName(wrapper)).toBe('模块')
    await wrapper.find('[data-rail=modules]').trigger('click')
    expect(ws.state.value.sidebar.open).toBe(false)
    expect(wrapper.find('[data-rail=modules]').attributes('aria-pressed')).toBe('false')
    // 顶格的侧栏开关
    await wrapper.find('[data-head=rail] button').trigger('click')
    expect(ws.state.value.sidebar.open).toBe(true)
  })

  it('场景页的筛选收在弹层里：范围、类别、发起者；没选「全部」的项计入「筛选 · N」', async () => {
    const { wrapper } = await mountTree('/', scenarioFiles())
    await wrapper.find('[data-rail=scenes]').trigger('click')
    expect(wrapper.find('.scenario-list').exists()).toBe(true)
    expect(wrapper.find('.scenario-list [aria-label=范围]').exists()).toBe(false)
    expect(wrapper.find('[data-filter-count]').text()).toBe('2')
    await wrapper.find('[data-side-filter]').trigger('click')
    const pop = wrapper.find('[data-filter-pop]')
    expect(pop.find('[aria-label=范围]').exists()).toBe(true)
    expect(pop.find('[aria-label=类别]').exists()).toBe(true)
    expect(pop.find('select[aria-label=按发起者筛选]').exists()).toBe(true)
    await pop.findAll('[aria-label=范围] button')[1].trigger('click')
    expect(wrapper.find('[data-filter-count]').text()).toBe('1')
  })
})

describe('运行视角', () => {
  it('LY-4c：进入回放切到场景页、先列这个场景的步骤，「全部场景」换回列表；退出后场景页回到列表', async () => {
    const { wrapper, desk } = await mountTree('/', scenarioFiles())
    expect(wrapper.find('.module-tree').exists()).toBe(true)
    desk.openScenario('sc.play')
    await flushPromises()
    expect(pageName(wrapper)).toBe('场景')
    expect(wrapper.find('.step-tree').exists()).toBe(true)
    await wrapper.find('[data-testid=all-scenes]').trigger('click')
    expect(wrapper.find('.scenario-list').exists()).toBe(true)
    desk.closeScenario()
    await flushPromises()
    expect(wrapper.find('.step-tree').exists()).toBe(false)
    expect(wrapper.find('.scenario-list').exists()).toBe(true)
  })

  it('LY-32：选中文件切到文件页（ADR-0007）；文件页是独立的一页，不算筛选', async () => {
    const { wrapper, desk } = await mountTree('/', scenarioFiles())
    desk.openScenario('sc.play')
    await flushPromises()
    desk.selectFile('src/a.ts')
    await flushPromises()
    expect(pageName(wrapper)).toBe('文件')
    expect(wrapper.find('[data-rail=files]').attributes('aria-pressed')).toBe('false')
    expect(wrapper.find('[data-filter-count]').exists()).toBe(false)
    expect(wrapper.find('.file-tree').exists()).toBe(true)
    // 未注入源码来源时清单为 error，文件页签给出原因
    expect(wrapper.find('.source-note.err').text()).toContain('没有注入源码来源')
  })

  it('T5：模块树标出参与模块与当前步骤的两端', async () => {
    const { wrapper, desk, row } = await mountTree('/?level=infra&sc=sc.play&step=sc.play%23start', scenarioFiles())
    await wrapper.find('[data-rail=modules]').trigger('click')
    await flushPromises()
    expect(row('infra.player')!.classes()).toEqual(expect.arrayContaining(['part', 'active']))
    expect(row('app')!.classes()).toContain('part')
    expect(row('infra.framework')!.classes()).not.toContain('active')
    desk.next()
    await flushPromises()
    expect(row('infra.framework')!.classes()).toContain('active')
  })

  it('T6、T7：步骤树按组合结构嵌套；选中的步骤高亮，序号与本层可见消息一致；不可见的标出', async () => {
    const { wrapper, desk } = await mountTree('/?sc=sc.play', scenarioFiles())
    const text = wrapper.text()
    expect(text).toContain('分支')
    expect(text).toContain('[需要改图]')
    expect(text).toContain('[无需改图]')
    expect(text).toContain('（空分支）')
    expect(text).toContain('循环 [每个 MU]')
    expect(text).toContain('引用：决策')
    expect(wrapper.find('.frame.selected').exists()).toBe(false)
    desk.next()
    desk.next()
    await flushPromises()
    const cur = wrapper.findAll('.frame.selected')
    expect(cur).toHaveLength(1)
    expect(cur[0].find('.seq').text()).toBe(String(desk.run.currentIndex.value! + 1))
    expect(wrapper.findAll('.frame.walked').length).toBeGreaterThan(0)
    // 分支未选：其后的帧标未到达
    expect(wrapper.findAll('.frame.unreached').length).toBeGreaterThan(0)
  })

  it('T7：本层不可见的帧不编号并标「本层不可见」', async () => {
    const { wrapper } = await mountTree('/?level=infra.framework&sc=sc.play&alt=0', scenarioFiles())
    const hidden = wrapper.findAll('.frame.hidden')
    expect(hidden.length).toBeGreaterThan(0)
    expect(hidden[0].text()).toContain('本层不可见')
    expect(hidden[0].find('.seq').text()).toBe('')
  })

  it('T8：单击帧指向该步（未选分支上的先改选）；单击分支标题选该分支；「开头」回到开头', async () => {
    const { wrapper, desk } = await mountTree('/?sc=sc.play', scenarioFiles())
    const frames = wrapper.findAll('.frame')
    const update = frames.find(f => f.text().includes('StateMachine → Pipeline'))!
    await update.trigger('click')
    expect(desk.playback.value!.frameId).toBe('sc.play#update')
    expect(desk.playback.value!.choices.get('sc.play#3')).toBe(0)
    await wrapper.findAll('.option')[1].trigger('click')
    expect(desk.playback.value!.choices.get('sc.play#3')).toBe(1)
    await wrapper.find('.start').trigger('click')
    expect(desk.playback.value!.frameId).toBeNull()
  })
})

describe('LY-34 待办页（ADR-0092）', () => {
  const bad = () =>
    scenarioFiles({
      'extra.yaml': 'relations:\n  - { id: rel.bad, from: infra, to: nowhere, type: calls }\n',
      'scenarios/extra.yaml': 'scenario: { id: sc.x, name: X, steps: [{ call: { from: domain.services, to: infra.mus, label: go } }] }\n',
    })
  it('三处同一个数：竖栏徽标 = 页头「待办 N」= 待确认 + 待修（提示不计入）', async () => {
    const { wrapper, desk } = await mountTree('/', bad())
    // 读的是唯一数据源 desk.todo（I7，线 D）
    const t = desk.todo.project.value!
    expect(useTodo(desk)).toBe(desk.todo)
    expect(t.count).toBe(t.confirm.length + t.fix.length)
    expect(t.count).toBe((desk.rework.value!.counts.error ?? 0) + (desk.rework.value!.counts.warning ?? 0))
    expect(t.count).toBeGreaterThan(0)
    expect(wrapper.find('[data-rail=todo] [data-rail-count]').text()).toBe(String(t.count))
    await wrapper.find('[data-rail=todo]').trigger('click')
    expect(pageName(wrapper).replace(/\s+/g, '')).toBe(`待办${t.count}`)
    expect(wrapper.find('[data-todo-group=fix]').exists()).toBe(t.fix.length > 0)
  })
  it('按模块 / 按种类两种排法（本机记住）；单击一条选中它的目标，页面不清空、展开不变', async () => {
    const { wrapper, desk } = await mountTree('/', bad())
    await wrapper.find('[data-rail=todo]').trigger('click')
    expect(wrapper.find('[data-todo-sort=module]').attributes('aria-pressed')).toBe('true')
    // 按模块：层行可展开
    const top = wrapper.find('[data-todo-top]')
    await top.trigger('click')
    expect(top.attributes('aria-expanded')).toBe('true')
    // 按种类：种类行缺省展开，条目可单击
    await wrapper.find('[data-todo-sort=kind]').trigger('click')
    expect(localStorage.getItem('h5p-arch-desk:todo-sort')).toBe('kind')
    expect(wrapper.find('[data-testid=todo-page]').attributes('data-sort')).toBe('kind')
    const items = wrapper.findAll('[data-todo-item]')
    expect(items.length).toBeGreaterThan(0)
    const before = wrapper.findAll('[data-todo-item]').length
    // 有跳转目标的一条（模块或关系）：单击即选中
    for (const it of items) {
      await it.trigger('click')
      await flushPromises()
      if (desk.selection.value) break
    }
    expect(desk.selection.value).not.toBeNull()
    expect(wrapper.findAll('[data-todo-item]').length).toBe(before)
    expect(pageName(wrapper)).toMatch(/^待办/)
    localStorage.removeItem('h5p-arch-desk:todo-sort')
  })
  it('模块树每个模块挂 ⚠N（= 子树待办数）；「只看有待办」只列有待办的分支', async () => {
    const { wrapper, desk, row } = await mountTree('/', bad())
    const todo = useTodo(desk)
    const tops = desk.index.value!.childrenOf.get(desk.index.value!.rootId)!
    const top = tops.find(id => todo.countOf(id) > 0)!
    expect(top).toBeTruthy()
    expect(row(top)!.find('[data-todo-count]').text()).toBe(`⚠${todo.countOf(top)}`)
    await wrapper.find('[data-side-filter]').trigger('click')
    await wrapper.find('[data-only-todo]').setValue(true)
    await flushPromises()
    const ids = wrapper
      .findAll('.row')
      .map(r => r.attributes('data-id'))
      .filter(Boolean) as string[]
    expect(ids.filter(id => id !== desk.index.value!.rootId).every(id => todo.countOf(id) > 0)).toBe(true)
    expect(wrapper.find('[data-filter-count]').text()).toBe('1')
  })
  it('审核 F6：按模块排时每条写自己是哪个模块（组名是层下一级，条目可能属于它的子模块）', async () => {
    const { wrapper, desk } = await mountTree('/', bad())
    await wrapper.find('[data-rail=todo]').trigger('click')
    for (const t of wrapper.findAll('[data-todo-top]')) await t.trigger('click')
    for (const c of wrapper.findAll('[data-todo-module] .caret')) await c.trigger('click')
    const items = wrapper.findAll('[data-todo-group=confirm] [data-todo-item], [data-todo-group=fix] [data-todo-item]')
    expect(items.length).toBe(desk.todo.project.value!.count)
    const byKey = new Map([...desk.todo.project.value!.confirm, ...desk.todo.project.value!.fix].map(it => [it.key, it]))
    for (const el of items) {
      const it = byKey.get(el.attributes('data-key')!)!
      const want = it.module ? desk.index.value!.modules.get(it.module)!.name : desk.index.value!.model.system.name
      expect(el.find('[data-todo-item-module]').text()).toBe(want)
    }
  })
  it('审核 M4：范围切到「当前层次」时页头读正在显示的范围（与列表同一个数），并写「本层」', async () => {
    const { wrapper, desk } = await mountTree('/', bad())
    const top = desk.index.value!.childrenOf.get(desk.index.value!.rootId)!.find(id => desk.todo.countOf(id) > 0)!
    desk.drillInto(top)
    await flushPromises()
    await wrapper.find('[data-rail=todo]').trigger('click')
    expect(wrapper.find('[data-todo-total]').text()).toBe(String(desk.todo.project.value!.count))
    expect(wrapper.find('[data-todo-level]').exists()).toBe(false)
    await wrapper.find('[data-side-filter]').trigger('click')
    const level = wrapper.findAll('[data-filter-pop] button').find(b => b.text() === '当前层次')!
    await level.trigger('click')
    await flushPromises()
    const shown = desk.todo.of(top)!
    expect(wrapper.find('[data-todo-total]').text()).toBe(String(shown.count))
    expect(wrapper.find('[data-todo-level]').text()).toContain('本层')
    const listed = wrapper.findAll('[data-todo-group=confirm] [data-todo-top], [data-todo-group=fix] [data-todo-top]')
    expect(listed.reduce((n, b) => n + Number(b.find('.cnt').text()), 0)).toBe(shown.count)
  })
  it('审核 S11：「筛选 · N」不计排序', async () => {
    const { wrapper, desk } = await mountTree('/', bad())
    await wrapper.find('[data-side-filter]').trigger('click')
    const heat = wrapper.findAll('[data-filter-pop] button').find(b => b.text() === '按热度')
    if (heat && desk.evolution.status.value === 'ready') await heat.trigger('click')
    expect(wrapper.find('[data-filter-count]').exists()).toBe(false)
  })
  it('Q10：「…」菜单「复制为 Markdown」复制整份返工清单', async () => {
    const { wrapper } = await mountTree('/', bad())
    await wrapper.find('[data-rail=todo]').trigger('click')
    let copied = ''
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: async (t: string) => void (copied = t) }, configurable: true })
    await wrapper.find('[data-todo-more]').trigger('click')
    await wrapper.find('[data-todo-copy]').trigger('click')
    await flushPromises()
    expect(copied).toContain('model/test/extra.yaml')
  })
})
