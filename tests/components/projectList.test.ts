// @vitest-environment jsdom
/** 项目列表（H-1、DV-6；第二十八轮 IA-26–IA-28）：一行一个项目、本地状态三态、待你认可、健康度明细在悬停 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { createMemoryHistory, createRouter } from 'vue-router'
import ProjectList from '../../src/components/ProjectList.vue'
import { awaitsApproval, isArchived, localCheckOf, type DesignStatus } from '../../src/model'

const design = (id: string, status: DesignStatus) => ({ id, name: id, status, revisions: [{ id: 'r1' }], problems: [] })
const project = {
  id: 'p',
  name: 'P',
  description: '',
  layered: false,
  top: [],
  counts: { modules: 1, relations: 0, interfaces: 0, dataStructures: 0, scenarios: 0 },
  errors: 0,
  warnings: 0,
  designs: [
    design('d-draft', 'draft'),
    design('d-review', 'reviewing'),
    design('d-accepted', 'accepted'),
    design('d-done', 'implemented'),
    design('d-drop', 'abandoned'),
  ],
}

afterEach(() => vi.unstubAllGlobals())

describe('项目列表', () => {
  it('DV-6：已实现、已放弃的设计归档', () => {
    expect((['draft', 'reviewing', 'accepted', 'implemented', 'abandoned'] as const).filter(isArchived)).toEqual(['implemented', 'abandoned'])
  })

  const mountList = async (list: unknown[]) => {
    vi.stubGlobal('fetch', async () => ({ ok: true, json: async () => list }))
    const router = createRouter({ history: createMemoryHistory(), routes: [{ path: '/:p(.*)', component: { render: () => null } }] })
    const wrapper = mount(ProjectList, { global: { plugins: [router] } })
    await flushPromises()
    return wrapper
  }

  it('DV-6、IA-26：一行一个项目，只列推进中的设计（已归档的不列，个数在悬停）', async () => {
    const wrapper = await mountList([project])
    expect(wrapper.findAll('.project-row')).toHaveLength(1)
    expect(wrapper.findAll('.dname').map(n => n.text())).toEqual(['d-draft', 'd-review', 'd-accepted'])
    expect(wrapper.find('.designs-cell').attributes('title')).toContain('已归档 2 个设计')
  })

  it('IA-27：本地状态三态——未检查写原因、件数「—」不写 0；无待办 0 件；有待办带「新增 k」', async () => {
    const wrapper = await mountList([
      { ...project, id: 'a', designs: [], local: { state: 'unchecked', reason: '缺基线' } },
      { ...project, id: 'b', designs: [], local: { state: 'clear' } },
      { ...project, id: 'c', designs: [], local: { state: 'todo', count: 7, added: 2 } },
      { ...project, id: 'd', designs: [], local: { state: 'todo', count: 3 } },
      { ...project, id: 'e', designs: [], health: { note: '源码目录不存在' } },
    ])
    const rows = wrapper.findAll('.project-row')
    const st = (i: number) => rows[i].find('[data-testid=project-state]').text()
    const n = (i: number) => rows[i].find('[data-testid=project-count]').text()
    expect([st(0), n(0)]).toEqual(['未检查：缺基线', '—'])
    expect([st(1), n(1)]).toEqual(['无待办', '0 件'])
    expect([st(2), n(2)]).toEqual(['有待办 · 新增 2', '7 件'])
    expect([st(3), n(3)]).toEqual(['有待办', '3 件'])
    // 没附本地状态时按未检查写原因
    expect([st(4), n(4)]).toEqual(['未检查：源码目录不存在', '—'])
  })

  it('IA-28：「待你认可 N」只计标了 awaiting 的设计，与核对件数分开写', async () => {
    const wrapper = await mountList([
      { ...project, designs: [{ ...design('d1', 'draft'), awaiting: true }, design('d2', 'accepted')], awaiting: 1, local: { state: 'todo', count: 7 } },
      { ...project, id: 'q', designs: [design('d3', 'draft')], awaiting: 0, local: { state: 'clear' } },
    ])
    const [a, b] = wrapper.findAll('.project-row')
    expect(a.find('[data-testid=project-awaiting]').text()).toBe('待你认可 1')
    expect(a.find('[data-testid=project-count]').text()).toBe('7 件')
    expect(b.find('[data-testid=project-awaiting]').exists()).toBe(false)
  })

  it('IA-26、Q10：健康度明细在悬停或点开——违规「新增 k · 存量 m」（无基线写绝对数），模块环、核心确认', async () => {
    const health = (delta: number | null) => ({
      unowned: 2,
      conflicts: 1,
      violations: { count: 5, new: 1, resolved: 3, allowed: 0, delta },
      cycles: { count: 2, maxSize: 7, cyclicity: 53, baseline: 60 },
      unconfirmed: 4,
      reviewed: { reviewed: 3, scope: 5, stale: 0 },
    })
    const wrapper = await mountList([
      { ...project, id: 'a', designs: [], health: health(-2) },
      { ...project, id: 'b', designs: [], health: health(null) },
    ])
    const [a, b] = wrapper.findAll('.project-row')
    expect(a.find('[data-testid=project-health]').exists()).toBe(false)
    await a.find('.state-cell').trigger('mouseenter')
    const tip = a.find('[data-testid=project-health]')
    expect(tip.find('.violations').text()).toContain('新增 1 · 存量 5')
    expect(tip.find('.violations').attributes('title')).toContain('新增 1，已消除 3')
    expect(tip.find('.cycles').text()).toContain('2 · 最大 7 ↓')
    expect(tip.text()).toContain('核心确认3 / 5')
    await a.find('.state-cell').trigger('mouseleave')
    await b.find('[data-testid=project-state]').trigger('click')
    expect(b.find('[data-testid=project-health] .violations').text()).toContain('5（无基线）')
  })

  it('Q13、Q15：共用件一行带上入度最高的共用件（扇入与占比在悬停中）', async () => {
    const shared = {
      modules: 1,
      reverse: 0,
      lineRatio: 0.1,
      changeRatio: null,
      limits: { lines: 0.2, changes: 0.3 },
      over: false,
      topFanIn: { module: 'model.types', ca: 12, ratio: 0.4 },
    }
    const health = {
      unowned: 0,
      conflicts: 0,
      violations: { count: 0, new: 0, resolved: 0, allowed: 0, delta: null },
      cycles: { count: 0, maxSize: 0, cyclicity: 0 },
      unconfirmed: 0,
      shared,
    }
    const wrapper = await mountList([{ ...project, id: 'a', designs: [], health }])
    await wrapper.find('[data-testid=project-state]').trigger('click')
    const row = wrapper.find('.shared')
    expect(row.text()).toContain('入度 12')
    expect(row.attributes('title')).toContain('入度最高的共用件 model.types：扇入 12，占系统模块 40%（Q15）')
  })
})

describe('IA-27、IA-28 判定（模型层）', () => {
  it('localCheckOf：读不出或缺基线为未检查；0 件无待办；新增只在 > 0 时写', () => {
    expect(localCheckOf({ reason: '读不到源码：x', baseline: true, count: 3, added: 1 })).toEqual({ state: 'unchecked', reason: '读不到源码：x' })
    expect(localCheckOf({ baseline: false, count: 3, added: 0 })).toEqual({ state: 'unchecked', reason: '缺基线' })
    expect(localCheckOf({ baseline: true, count: 0, added: 0 })).toEqual({ state: 'clear' })
    expect(localCheckOf({ baseline: true, count: 7, added: 2 })).toEqual({ state: 'todo', count: 7, added: 2 })
    expect(localCheckOf({ baseline: true, count: 7, added: 0 })).toEqual({ state: 'todo', count: 7 })
  })
  it('awaitsApproval：只有起草中、评审中且检查单无阻塞', () => {
    expect(awaitsApproval('draft', true)).toBe(true)
    expect(awaitsApproval('reviewing', true)).toBe(true)
    expect(awaitsApproval('draft', false)).toBe(false)
    expect(awaitsApproval('accepted', true)).toBe(false)
    expect(awaitsApproval('implemented', true)).toBe(false)
  })
})
