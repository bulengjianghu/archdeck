// @vitest-environment jsdom
/** 节点注记的位置表（L37，ADR-0086 修订：只剩身份和状态）：环在名称行、热度在右上角内；L14 角色记号；O12「组装根」角标；L58、L60 框外芯片；L62 层内 N */
import { describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import DiffMark from '../../src/components/nodes/DiffMark.vue'
import RimTag from '../../src/components/nodes/RimTag.vue'
import CycleMark from '../../src/components/nodes/CycleMark.vue'
import StructMarks from '../../src/components/nodes/StructMarks.vue'
import type { NodeData } from '../../src/layout/canvas'

const base: NodeData = { moduleId: 'm', name: 'M', childCount: 0, selected: false, dim: false }

describe('节点角标的统一布局', () => {
  it('L37（ADR-0086 修订）：环编号在名称行；热度色块在右上角内；「共用 ×N」「另直连 N」不再画在节点上；收起的注记不画', () => {
    const heat = { tier: 2, value: 5, count: 3, kind: 'changes' } as never
    const w = mount(DiffMark, { props: { data: { ...base, cycle: 2, heat } } })
    expect(w.find('.cycle-mark').exists()).toBe(false)
    expect(w.find('[data-testid="unseen-marks"]').exists()).toBe(false)
    expect(w.find('.heat-badge').exists()).toBe(true)
    expect(mount(CycleMark, { props: { data: { ...base, cycle: 2 } } }).text()).toBe('↻ 2')
    expect(
      mount(CycleMark, { props: { data: { ...base, cycle: 2, restHidden: ['cycle'] } } })
        .find('.cycle-mark')
        .exists(),
    ).toBe(false)
    const hidden = mount(DiffMark, { props: { data: { ...base, change: 'added', restHidden: ['state'] } } })
    expect(hidden.find('.diff-mark').exists()).toBe(false)
  })

  it('L17 修订（ADR-0086）：节点上不写「入 · 出」「表面 W」「界外」；不稳定度色条只在给了 stability 时画', () => {
    const plain = mount(StructMarks, { props: { data: base } })
    expect(plain.text()).toBe('')
    expect(plain.find('[data-testid="node-stability"]').exists()).toBe(false)
    const bar = mount(StructMarks, { props: { data: { ...base, stability: { band: 'unstable' as const, instability: 0.8, ca: 1, ce: 4 } } } })
    expect(bar.find('[data-testid="node-stability"]').attributes('data-band')).toBe('unstable')
    expect(bar.text()).toBe('')
  })

  it('O12：组装根角标在上边框左侧（与变更角标同一组），含多个时标 ×N', () => {
    const w = mount(DiffMark, { props: { data: { ...base, change: 'added', assemblyRoot: 2 } } })
    expect(w.find('.diff-mark').text()).toContain('新增')
    expect(w.find('.assembly-root').text()).toBe('组装根 ×2')
    expect(
      mount(DiffMark, { props: { data: { ...base, assemblyRoot: 1 } } })
        .find('.assembly-root')
        .text(),
    ).toBe('组装根')
  })

  it('L14：边界角色记号「端口」/「适配器」（模块块、分层总览的块与草图节点共用，跟在名字后）', () => {
    expect(mount(RimTag, { props: { rim: 'port' } }).text()).toBe('端口')
    expect(mount(RimTag, { props: { rim: 'adapter' } }).attributes('data-rim')).toBe('adapter')
  })
})

describe('L36 分层总览的带写状态记号', () => {
  it('带标题旁写「已确认 / 待确认」；不给状态时不画', async () => {
    const BandNode = (await import('../../src/components/nodes/BandNode.vue')).default
    const band = { abstraction: 'a', mayDependOn: [], hiddenCount: 0 }
    const stubs = { global: { stubs: { Handles: true } } }
    const w = mount(BandNode, { props: { data: { ...base, band: { ...band, status: 'confirmed' as const } } }, ...stubs })
    expect(w.find('[data-testid="layer-status"]').text()).toBe('已确认')
    expect(
      mount(BandNode, { props: { data: { ...base, band } }, ...stubs })
        .find('[data-testid="layer-status"]')
        .exists(),
    ).toBe(false)
  })
})

describe('L62 层带头「层内 N」（ADR-0086）', () => {
  it('单成员带写「层内 N」，没有时不写；状态记号单独一行', async () => {
    const BandNode = (await import('../../src/components/nodes/BandNode.vue')).default
    const stubs = { global: { stubs: { Handles: true } } }
    const w = mount(BandNode, { props: { data: { ...base, band: { mayDependOn: [], hiddenCount: 0, inner: 18, status: 'pending' as const } } }, ...stubs })
    expect(w.find('[data-testid="band-inner"]').text().replace(/\s+/g, ' ')).toBe('层内 18')
    expect(w.find('.status [data-testid="layer-status"]').exists()).toBe(true)
    expect(
      mount(BandNode, { props: { data: { ...base, band: { mayDependOn: [], hiddenCount: 0 } } }, ...stubs })
        .find('[data-testid="band-inner"]')
        .exists(),
    ).toBe(false)
  })
})

describe('L58、L60 框外芯片（ADR-0086）', () => {
  const stubs = { global: { stubs: { Handles: true } } }
  it('写「上层 · 入 81」「同层 · 出 9」，以当前框为准；不再挂入出角标与端口记号', async () => {
    const BoundaryNode = (await import('../../src/components/nodes/BoundaryNode.vue')).default
    const up = mount(BoundaryNode, { props: { data: { ...base, name: '呈现层', path: 'p', chip: { side: 'above' as const, inbound: 81 } } }, ...stubs })
    expect(up.find('[data-testid="chip-counts"]').text().replace(/\s+/g, ' ')).toBe('上层 · 入 81')
    expect(up.attributes('data-side')).toBe('above')
    const same = mount(BoundaryNode, { props: { data: { ...base, chip: { side: 'same' as const, outbound: 9 } } }, ...stubs })
    expect(same.find('[data-testid="chip-counts"]').text().replace(/\s+/g, ' ')).toBe('同层 · 出 9')
    expect(same.find('[data-testid="node-metrics"]').exists()).toBe(false)
  })
  it('本体另写「出 6 + 本体出 2」；入出都有时以「 · 」相接；没有层序时写「外部」', async () => {
    const BoundaryNode = (await import('../../src/components/nodes/BoundaryNode.vue')).default
    const body = mount(BoundaryNode, { props: { data: { ...base, chip: { side: 'below' as const, outbound: 6, bodyOut: 2 } } }, ...stubs })
    expect(body.find('[data-testid="chip-counts"]').text().replace(/\s+/g, ' ')).toBe('下层 · 出 6 + 本体出 2')
    const both = mount(BoundaryNode, { props: { data: { ...base, chip: { inbound: 4, outbound: 6 } } }, ...stubs })
    expect(both.find('[data-testid="chip-counts"]').text().replace(/\s+/g, ' ')).toBe('外部 · 入 4 · 出 6')
  })
  it('参与者写「入 N」（原型 13、14 号「架构师 入 11」）', async () => {
    const ActorNode = (await import('../../src/components/nodes/ActorNode.vue')).default
    const a = mount(ActorNode, { props: { data: { ...base, actorKind: 'user' as const, chip: { inbound: 11 } } }, ...stubs })
    expect(a.find('[data-testid="actor-counts"]').text()).toBe('入 11')
  })
})

describe('L39②、L40② 「+N」写成员的层号跨度', () => {
  it('折叠 N · 第 X–Y 层；跨 ≥ 3 层时第二行提示；不分层时只写 +N', async () => {
    const MoreNode = (await import('../../src/components/nodes/MoreNode.vue')).default
    const w = mount(MoreNode, { props: { data: { ...base, hiddenCount: 8, foldTiers: { tiers: '深度 2–9', warn: '跨 8 个深度：该标核心或该拆' } } } })
    expect(w.find('[data-testid="fold-tiers"]').text()).toBe('折叠 8 · 深度 2–9')
    expect(w.find('[data-testid="fold-warn"]').text()).toBe('跨 8 个深度：该标核心或该拆')
    const plain = mount(MoreNode, { props: { data: { ...base, hiddenCount: 8 } } })
    expect(plain.find('[data-testid="fold-tiers"]').exists()).toBe(false)
    expect(plain.text()).toBe('+8 个其他模块')
  })
})
