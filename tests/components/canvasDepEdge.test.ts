// @vitest-environment jsdom
/**
 * 结构边的编码表（L16，ADR-0031 裁决 D、ADR-0035）：依赖一律虚线（L18），形态只靠端点记号——使用开口箭头、子类空心三角、端口实现空心菱形 ◇、
 * 组装者一端实心菱形 + 开口箭头；依赖三档用明度（不用透明度）；色相中性；线宽 = 聚合条数（共享通道 L18）；违规三档红晕（U15）；
 * 允许边（U16）浅一档的虚线、意图色。另含「只引类型」等结构视角显示偏好的本地记忆（useStructurePrefs）。
 */
import { beforeEach, describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import DepEdge from '../../src/components/edges/DepEdge.vue'
import {
  ALLOWED_COLOR,
  DEP_ARROW,
  DEP_WIDTH,
  DOTTED,
  EXCEPTION_COLOR,
  EXCEPTION_EXTRA,
  SKELETON_COLOR,
  depColor,
  depDash,
  depEnds,
  depStroke,
  umlDepth,
  umlPath,
} from '../../src/components/edges/depStyle'
import { DASHED, DOT_ARROW } from '../../src/components/edges/edgeStyle'
import { DEFAULT_STRUCTURE_PREFS, resetStructurePrefs, useStructurePrefs } from '../../src/components/display/useDisplayPrefs'
import { depWeight, violationLook, type DepEdgeLook, type RouteEdgeData } from '../../src/layout/canvas'

const look = (l: Partial<DepEdgeLook>): DepEdgeLook => ({ kind: 'use', tier: 'invokes', fromModule: 'a', toModule: 'b', deps: 1, title: 'a → b', ...l })

function render(l: Partial<DepEdgeLook>, extra: Partial<RouteEdgeData> = {}) {
  const data: RouteEdgeData = {
    route: {
      points: [
        { x: 0, y: 0 },
        { x: 0, y: 100 },
      ],
      label: { x: 0, y: 50 },
    },
    edge: { id: 'e', kind: 'direct', from: 'a', to: 'b', type: 'calls', relationIds: [], mode: 'sync' },
    label: '',
    factState: 'confirmed',
    arrow: 'open',
    weight: 1,
    selected: false,
    dim: false,
    dep: look(l),
    ...extra,
  }
  const w = mount({ components: { DepEdge }, template: '<svg><DepEdge id="dependency:a->b" :data="data" /></svg>', data: () => ({ data }) })
  return { w, main: w.find('path.vue-flow__edge-path') }
}

describe('L16 编码表', () => {
  it('线型（L18、ADR-0035）：依赖一律虚线——使用、子类、端口实现、组装与允许边同一种虚线', () => {
    for (const k of ['use', 'subclass', 'implements', 'assembly', 'allowed'] as const) expect(depDash(k)).toBe(DASHED)
    expect(depStroke({ kind: 'allowed' })).not.toHaveProperty('strokeLinecap')
  })

  it('端点：使用开口箭头；子类空心三角；端口实现空心菱形 ◇；组装起点实心菱形、终点开口箭头', () => {
    expect(depEnds('use')).toEqual({ end: 'open' })
    expect(depEnds('subclass')).toEqual({ end: 'triangle' })
    expect(depEnds('implements')).toEqual({ end: 'port' })
    expect(depEnds('assembly')).toEqual({ start: 'diamond', end: 'open' })
  })

  it('L16a ⑤：◇ 与实心菱形同尺寸、同形状，只差填充', () => {
    expect(umlDepth('port', 16)).toBe(umlDepth('diamond', 16))
    expect(umlPath('port', 16)).toBe(umlPath('diamond', 16))
  })

  it('U16：允许边意图色浅一档（不用透明度）', () => {
    expect(ALLOWED_COLOR).toBe('var(--dep-allowed-soft)')
    expect(depStroke({ kind: 'allowed' }).opacity).toBe(1)
  })

  it('L43（第十四轮 F11）：骨架一律安静中灰、例外深色加宽半档；档不用明度——只引类型点线；对比度只留给聚焦变淡', () => {
    for (const tier of ['invokes', 'value', 'type'] as const) expect(depColor({ kind: 'use', tier })).toBe(SKELETON_COLOR)
    expect(depColor({ kind: 'subclass' })).toBe(SKELETON_COLOR)
    expect(depColor({ kind: 'use', tier: 'value', exception: true })).toBe(EXCEPTION_COLOR)
    expect(depStroke({ kind: 'use', weight: 1, exception: true }).strokeWidth).toBe(DEP_WIDTH[0] + EXCEPTION_EXTRA)
    expect(depDash('use', 'type')).toBe(DOTTED)
    expect(depDash('use', 'value')).toBe(DASHED)
    expect(depColor({ kind: 'allowed' })).toBe(ALLOWED_COLOR)
    for (const tier of ['invokes', 'value', 'type'] as const) expect(depStroke({ kind: 'use', tier }).opacity).toBe(1)
    expect(depStroke({ kind: 'use', tier: 'type', dim: true }).opacity).toBeLessThan(1)
  })

  it('线宽 = 聚合的模块依赖条数三档（ADR-0087：照原型 11 号比交互线细一档，1.8 / 2 / 2.2；例外加 0.4，至多 2.6）', () => {
    expect([1, 2, 4, 5, 9].map(depWeight)).toEqual([1, 2, 2, 3, 3])
    expect(DEP_WIDTH).toEqual([1.8, 2, 2.2])
    expect(depStroke({ kind: 'use', weight: 3 }).strokeWidth).toBe(DEP_WIDTH[2])
    expect(depStroke({ kind: 'use', weight: 3, exception: true }).strokeWidth).toBeCloseTo(2.6)
  })

  it('违规状态投到三档红晕：新增与无基线、已知、已豁免', () => {
    expect([violationLook('new'), violationLook('open'), violationLook('known'), violationLook('allowed'), violationLook(undefined)]).toEqual([
      'new',
      'new',
      'known',
      'allowed',
      undefined,
    ])
  })
})

describe('L16、L21 第八轮：按形态与档', () => {
  it('形态：使用（第七轮的 dependency 同义）虚线 + 开口箭头；形态只靠端点记号，颜色不随形态与档（L43）', () => {
    expect(depDash('use')).toBe(DASHED)
    expect(depEnds('use')).toEqual({ end: 'open' })
    expect(new Set((['use', 'assembly', 'subclass', 'implements'] as const).map(kind => depColor({ kind, tier: 'invokes' }))).size).toBe(1)
  })

  it('线宽档按束内元素级边条数：1 / 2–4 / ≥5', () => {
    expect([1, 2, 3, 4, 5, 12].map(depWeight)).toEqual([1, 2, 2, 2, 3, 3])
  })

  it('束：「×N 元素」角标进 data-elements；元素级边带元素名；越过入口在终点画小叉', () => {
    const b = render({ kind: 'assembly', forms: ['assembly', 'implements'], elements: 3 }, { label: '×3 元素' })
    expect(b.w.find('g.dep-edge').attributes('data-elements')).toBe('3')
    expect(b.w.find('g.dep-edge').attributes('data-kind')).toBe('assembly')
    const el = render({ kind: 'use', element: { name: 'get', kind: 'port' } })
    expect(el.w.find('g.dep-edge').attributes('data-element')).toBe('get')
    expect(el.w.find('path.dep-bypass').exists()).toBe(false)
    const by = render({ kind: 'use', bypass: true })
    expect(by.w.find('g.dep-edge').attributes('data-bypass')).toBe('')
    expect(by.w.find('path.dep-bypass').exists()).toBe(true)
  })

  it('承载段（L22）带强调色晕', () => {
    const c = render({ kind: 'use', carrier: true }, { selected: true })
    expect(c.w.find('g.dep-edge').classes()).toContain('dep-carrier')
    expect(c.w.find('path.edge-selected-glow').exists()).toBe(true)
  })
})

describe('DepEdge', () => {
  it('使用：虚线、终点开口箭头，线在箭头处回缩；没有起点记号', () => {
    const { w, main } = render({})
    expect(main.attributes('style')).toContain('stroke-dasharray: 6 4')
    expect(main.attributes('marker-end')).toContain('dep-end-')
    expect(main.attributes('marker-start')).toBeUndefined()
    expect(main.attributes('d')!.endsWith(`L0,${100 - umlDepth('open', DEP_ARROW)}`)).toBe(true)
    expect(w.findAll('marker')).toHaveLength(1)
  })

  it('组装：虚线、起点实心菱形（auto-start-reverse）、终点开口箭头，两端都回缩', () => {
    const { w, main } = render({ kind: 'assembly', tier: undefined })
    expect(main.attributes('style')).toContain('stroke-dasharray: 6 4')
    const markers = w.findAll('marker')
    expect(markers).toHaveLength(2)
    expect(markers[1].attributes('orient')).toBe('auto-start-reverse')
    expect(markers[1].find('path').attributes('fill')).not.toBe('none')
    expect(main.attributes('d')!.startsWith(`M0,${umlDepth('diamond', DEP_ARROW)}`)).toBe(true)
  })

  it('子类：虚线、空心三角（填底色）；端口实现：虚线、空心菱形 ◇（填底色）——两者只靠端点记号区分', () => {
    const sub = render({ kind: 'subclass', tier: undefined })
    expect(sub.main.attributes('style')).toContain('stroke-dasharray: 6 4')
    expect(sub.w.find('marker path').attributes('fill')).toBe('var(--surface)')
    const imp = render({ kind: 'implements', tier: undefined })
    expect(imp.main.attributes('style')).toContain('stroke-dasharray: 6 4')
    expect(imp.w.find('marker path').attributes('fill')).toBe('var(--surface)')
    expect(imp.w.find('marker path').attributes('d')).toBe(umlPath('port', DEP_ARROW + 2))
    expect(imp.w.find('marker path').attributes('d')).not.toBe(sub.w.find('marker path').attributes('d'))
  })

  it('违规红晕按状态、选中为强调色窄晕；悬停说明写在 title 里', () => {
    expect(render({ violation: 'new' }).w.find('path.dep-violation.new').exists()).toBe(true)
    expect(render({ violation: 'known' }).w.find('path.dep-violation.known').exists()).toBe(true)
    expect(render({ violation: 'allowed' }).w.find('path.dep-violation.allowed').exists()).toBe(true)
    expect(render({}, { selected: true }).w.find('path.edge-selected-glow').exists()).toBe(true)
    expect(render({ title: '依赖（交互使用）：a → b' }).w.find('title').text()).toBe('依赖（交互使用）：a → b')
  })
})

describe('结构视角的显示偏好（useStructurePrefs）', () => {
  beforeEach(() => {
    localStorage.clear()
    resetStructurePrefs()
  })

  it('缺省：只引类型收起、不只看值依赖；同一项目共用一份，按项目记在本地；影响面方向不是偏好（K15b），本地旧值忽略', () => {
    const a = useStructurePrefs('p1')
    expect(a.prefs.value).toEqual(DEFAULT_STRUCTURE_PREFS)
    expect(DEFAULT_STRUCTURE_PREFS).toEqual({
      typeOnly: false,
      valuesOnly: false,
      invokesOnly: false,
      uncoveredOnly: false,
      stability: false,
      weakModule: false,
      weakExternal: false,
    })
    a.setTypeOnly(true)
    expect(useStructurePrefs('p1').prefs.value).toMatchObject({ typeOnly: true })
    expect(useStructurePrefs('p2').prefs.value.typeOnly).toBe(false)
    resetStructurePrefs()
    expect(useStructurePrefs('p1').prefs.value).toEqual({ ...DEFAULT_STRUCTURE_PREFS, typeOnly: true })
    // 第七轮记下的 impactMode 读回时忽略
    localStorage.setItem('h5p-arch-desk:structure-prefs:p3', JSON.stringify({ impactMode: 'both', valuesOnly: true }))
    expect(useStructurePrefs('p3').prefs.value).toEqual({ ...DEFAULT_STRUCTURE_PREFS, valuesOnly: true })
  })
})

describe('L20②（ADR-0036 返工）：接到端口点的元素级边', () => {
  it('终点照画 L16 记号、小一档（DOT_ARROW），线回缩一个记号深度、尖落在走线终点（点的边缘）；组装的起点菱形照常大小', () => {
    const dot = render({ kind: 'assembly', element: { name: 'get', kind: 'port' } })
    expect(dot.main.attributes('marker-end')).toContain('dep-end-')
    expect(dot.main.attributes('marker-start')).toContain('dep-start-')
    // 回缩：线没画到终点 y=100
    expect(dot.main.attributes('d')).not.toMatch(/100$/)
    // UmlMarker 的高 = 记号尺寸 + 6
    const sizes = dot.w.findAll('marker').map(m => Number(m.attributes('markerHeight') ?? m.attributes('markerheight')) - 6)
    expect(sizes).toContain(DOT_ARROW)
    expect(Math.max(...sizes)).toBeGreaterThan(DOT_ARROW)
    expect(render({ kind: 'use' }).main.attributes('marker-end')).toContain('dep-end-')
  })
})
