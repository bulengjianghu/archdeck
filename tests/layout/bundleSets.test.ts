// @vitest-environment jsdom
/**
 * 审核 F2（Codex 85，ADR-0091）：束面板列出的成员与画布那一束是同一个集合——同一个函数、同一份 relationIds（比 ID 集合，不只比条数）。
 * 审核 F3：事实态按层收束（01 2-2「对照、事实态同一套收束」），束的样子取成员里最重的结论；面板的「依赖」与画布同一份。
 */
import { describe, expect, it } from 'vitest'
import { computed, ref, shallowRef } from 'vue'
import { mount } from '@vue/test-utils'
import { chipDeps, projectLevel, type ChipDep } from '../../src/model'
import { layoutView } from '../../src/layout/layout'
import { bundleDepKeys, bundleRelations, canvasScene } from '../../src/layout/canvas'
import { groupFactBundles } from '../../src/layout/canvas/structure'
import { DESK_STATE } from '../../src/state/inject'
import PairPanel from '../../src/components/panel/PairPanel.vue'
import { frozenProject } from './clarity/frozen'

const project = frozenProject('h5p-arch-desk')
const { index, report } = project
const root = index.rootId
const view = projectLevel(index, root)
const LAYOUT = { bandColumns: 7, area: { w: 700, h: 660 } }

const sceneOf = async (selection: { kind: 'module' | 'pair'; id: string }, bundleFocus: string | null = null) =>
  canvasScene({
    positioned: await layoutView(view, LAYOUT),
    index,
    stage: null,
    scenarioView: null,
    emphasis: null,
    participants: new Map(),
    mode: 'show',
    reveal: [],
    diff: null,
    fileHits: null,
    branchPointId: null,
    hover: null,
    selection,
    bundleFocus,
  })

describe('F2：束面板与画布同一个集合（冻结快照，根层 DeskState）', () => {
  it('每一束（含散开后的每一根）：bundleRelations 的 ID 集合 = 画布那条边的 relationIds', async () => {
    const sc = await sceneOf({ kind: 'module', id: 'state.desk' })
    const bundles = sc.edges.filter(e => e.data.bundleMembers)
    expect(bundles.length).toBe(5)
    for (const e of bundles) {
      const pair = e.id.slice('pair:'.length)
      expect(new Set(bundleRelations(index, view, pair, 'state.desk')), pair).toEqual(new Set(e.data.edge.relationIds))
    }
    const up = bundles.find(e => e.id === 'pair:present=>state.desk')!
    expect(up.data.edge.relationIds).toHaveLength(85)
    // 散开以后的每一根
    const spread = await sceneOf({ kind: 'pair', id: 'present=>state.desk' }, 'state.desk')
    const lines = spread.edges.filter(e => e.data.bundleMembers && e.target === 'state.desk' && e.id !== 'pair:present=>state.desk')
    expect(lines.length).toBeGreaterThanOrEqual(5)
    for (const e of lines) expect(new Set(bundleRelations(index, view, e.id.slice('pair:'.length), 'state.desk'))).toEqual(new Set(e.data.edge.relationIds))
    // 散开的各根并起来 = 收着时那一束
    expect(new Set(lines.flatMap(e => e.data.edge.relationIds))).toEqual(new Set(up.data.edge.relationIds))
  })

  it('束面板挂上真实数据：「交互」一节列出的条数、ID 与画布那一束相同（不再只列带对带的投影边）', () => {
    const pair = 'present=>state.desk'
    const desk = {
      index: shallowRef(index),
      view: shallowRef(view),
      selection: ref(null),
      select: () => {},
      lens: ref('claim'),
      lensAvailable: ref({ claim: null, contrast: null, fact: null }),
      code: { todosAt: () => [], open: () => {} },
      facts: {
        contrast: computed(() => null),
        report: computed(() => null),
        pairDeps: () => [],
        pairRelations: (p: string) => bundleRelations(index, view, p),
      },
    }
    const w = mount(PairPanel, { props: { id: pair }, global: { provide: { [DESK_STATE as symbol]: desk } } })
    const ids = bundleRelations(index, view, pair)!
    expect(w.findAll('[data-sec="pair.relations"] li')).toHaveLength(ids.length)
    // IA-20：每条交互旁带「依据 ›」（r: 锚点）
    expect(w.find('.badges .muted').text()).toContain(`交互 ${ids.length}`)
    const texts = w.findAll('[data-sec="pair.relations"] li > button').map(b => b.text())
    const want = ids.map(id => index.relations.get(id)?.description?.slice(0, 48) ?? id)
    expect(texts.map(t => t.replace(/^\S+\s+/, '').trim())).toEqual(want.map(t => t.trim()))
  })
})

describe('F3：事实态按层收束（冻结快照，根层 DeskState）', () => {
  const focus = new Set(['state.desk'])
  const raw = chipDeps(index, view, report!, focus)

  it('到呈现层、模型层的跨层依赖各收成一束（≥ 2 个模块），写「×N · k 个模块」；只到一个模块的、同带的照旧逐对；×n 按模块依赖条数', () => {
    const g = groupFactBundles(index, view, report!, raw, focus, null)
    const peers = g.merged.map(m => m.peer).sort()
    expect(peers).toEqual(expect.arrayContaining(['model']))
    for (const m of g.merged) {
      expect(m.item.look.bundle!.modules).toBeGreaterThanOrEqual(2)
      expect(m.item.look.bundle!.count).toBe(m.depKeys.length)
      expect(m.item.chip).toBe(true)
      // 收进去的逐对依赖不再单独画
      for (const node of m.item.look.bundle!.members)
        expect(g.keep.some(c => (c.from === node || c.to === node) && (c.from === 'state.desk' || c.to === 'state.desk'))).toBe(false)
    }
    // 保留下来的都是单个模块、同带或框外
    const mergedKeys = new Set(g.merged.flatMap(m => m.depKeys))
    expect(raw.flatMap(c => c.deps).every(k => mergedKeys.has(k) || g.keep.some(c => c.deps.includes(k)))).toBe(true)
    // ×n：和 DeskState 之间的模块依赖条数
    for (const [n, c] of g.counts) expect(c).toBe(raw.filter(x => x.from === n || x.to === n).reduce((s, x) => s + x.deps.length, 0))
  })

  it('选中这一束（b:）时不收（散开成逐对）；面板的「依赖」（bundleDepKeys）与画布那一束同一份', () => {
    const g = groupFactBundles(index, view, report!, raw, focus, null)
    const m = g.merged[0]
    const pair = m.item.look.bundle!.pair
    const open = groupFactBundles(index, view, report!, raw, focus, pair)
    expect(open.merged.some(x => x.item.look.bundle!.pair === pair)).toBe(false)
    expect(new Set(bundleDepKeys(index, view, report!, pair, 'state.desk'))).toEqual(new Set(m.depKeys))
  })

  it('束的样子取成员里最重的结论：成员里有新增违规 → 违规；只有已登记 → 已登记', () => {
    const g0 = groupFactBundles(index, view, report!, raw, focus, null)
    const pair = g0.merged[0].item.look.bundle!.pair
    const members = (c: ChipDep) => g0.merged[0].item.look.bundle!.members.includes(c.from === 'state.desk' ? c.to : c.from)
    const mark = (s: ChipDep['violation'], only: number) => raw.map((c, i) => (members(c) && i === raw.findIndex(members) + only ? { ...c, violation: s } : c))
    const known = groupFactBundles(index, view, report!, mark('known', 0), focus, null).merged.find(x => x.item.look.bundle!.pair === pair)!
    expect(known.item.look.violation).toBe('known')
    const both = mark('known', 0).map((c, i, a) => (members(c) && i > a.findIndex(members) && !c.violation ? { ...c, violation: 'new' as const } : c))
    expect(groupFactBundles(index, view, report!, both, focus, null).merged.find(x => x.item.look.bundle!.pair === pair)!.item.look.violation).toBe('new')
  })
})
