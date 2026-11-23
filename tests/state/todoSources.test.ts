// @vitest-environment jsdom
/**
 * 4-3 验收「一件事一个数」（ADR-0093 TD-9、TD-10；沿用第二十六轮「四处同源」的做法）：在冻结快照的本项目与 h5player 上，
 * 画布胶囊、竖栏徽标、待办页卡头读 todo.project.count；模块树 ⚠N、核对标签 ⚠k、核对卡卡头读 todo.of(m).count——逐项相等；
 * 对照态的数单位是「处」，不与待办相等（Q6），只断言违规条数：待办里违规与次序条目所含的违规 = levelContrast 的违规（含已登记）。
 */
import { describe, expect, it } from 'vitest'
import { frozenH5player } from '../model/governance/contrastFrozen'
import { frozenDesk } from './todoDesk'
import { SELF } from '../fixtures/frozen'
import { pilotFrozenSourceAvailable } from '../pilot-fixture'
import { flushPromises } from '@vue/test-utils'
import { checkWarnCount } from '../../src/components/panel/checkRows'
import { mount } from '@vue/test-utils'
import CanvasTitle from '../../src/components/CanvasTitle.vue'
import { DESK_STATE } from '../../src/state/inject'
import { SideHost } from '../components/sideHost'

/** 冻结的试点项目源码不在本机（缺 ARCH_WORKSPACE_ROOT 指向上游检出）时退出名单，用例保留、环境配好即全量 */
const PROJECTS: readonly (typeof SELF | 'h5player')[] = [SELF, ...(pilotFrozenSourceAvailable('h5player') ? (['h5player'] as const) : [])]

async function open(project: (typeof PROJECTS)[number]) {
  // h5player 的快照目录没有治理基线，用第二十六轮对照态测试同一份（contrastFrozen）
  return frozenDesk(project, `/p/${project}`, project === 'h5player' ? frozenH5player().baseline : undefined)
}

/** 一条违规返工项按「被依赖方 + 若干依赖方」聚合（U6）：所含违规条数 = 依赖方个数 */
const violationsIn = (modules: readonly string[] | undefined) => Math.max(0, (modules?.length ?? 0) - 1)

describe('TD-9 待办同源（本项目、h5player）', () => {
  for (const project of PROJECTS)
    it(`${project}：全项目件数 = 返工清单 error + warning；每个模块 countOf = of(m).count`, async () => {
      const { desk } = await open(project)
      const p = desk.todo.project.value!
      const c = desk.rework.value!.counts
      expect(p.count).toBe(c.error + c.warning)
      expect(p.count).toBe(p.confirm.length + p.fix.length)
      expect(p.hint.filter(h => h.reworkId).length).toBe(c.info)
      const idx = desk.index.value!
      for (const id of idx.modules.keys()) expect(desk.todo.countOf(id), id).toBe(desk.todo.of(id)!.count)
      expect(desk.todo.countOf(idx.rootId)).toBe(p.count)
    }, 120_000)

  for (const project of PROJECTS)
    it(`${project}：待办里违规与次序条目所含的违规 = 对照态（根层）的违规条数，已登记同数（Q6）`, async () => {
      const { desk } = await open(project)
      const c = desk.facts.contrast.value!
      const list = desk.rework.value!
      const byId = new Map(list.items.map(i => [i.id, i]))
      const vs = desk.todo.project.value!.fix.filter(i => i.kind === 'violation' || i.kind === 'order').map(i => byId.get(i.reworkId!)!)
      expect(vs.reduce((n, i) => n + violationsIn(i.target.modules), 0)).toBe(c.counts.violations)
      expect(vs.filter(i => i.status === 'known').reduce((n, i) => n + violationsIn(i.target.modules), 0)).toBe(c.counts.knownViolations)
    }, 120_000)

  for (const project of PROJECTS)
    it(`${project}：核对标签 ⚠k（checkWarnCount）= desk.todo.of(主语).count——系统与每个顶层模块`, async () => {
      const { desk } = await open(project)
      const idx = desk.index.value!
      expect(checkWarnCount(desk)).toBe(desk.todo.project.value!.count)
      for (const id of idx.childrenOf.get(idx.rootId) ?? []) {
        desk.select({ kind: 'module', id })
        await flushPromises()
        expect(checkWarnCount(desk), id).toBe(desk.todo.of(id)!.count)
      }
    }, 120_000)

  for (const project of PROJECTS)
    it(`${project}（审核 S9，挂载）：画布胶囊 [data-todo-pill] = 竖栏徽标 [data-rail-count] = 待办页页头 [data-todo-total] = todo.project.count`, async () => {
      const { desk, router } = await open(project)
      const global = { provide: { [DESK_STATE as symbol]: desk }, plugins: [router] }
      const title = mount(CanvasTitle, { global })
      const side = mount(SideHost, { global })
      await flushPromises()
      const n = desk.todo.project.value!.count
      expect(n).toBeGreaterThan(0)
      expect(title.find('[data-todo-pill]').text()).toBe(`⚠ ${n} 待办`)
      expect(side.find('[data-rail=todo] [data-rail-count]').text()).toBe(String(n))
      await side.find('[data-rail=todo]').trigger('click')
      expect(side.find('[data-todo-total]').text()).toBe(String(n))
      title.unmount()
      side.unmount()
    }, 120_000)
})
