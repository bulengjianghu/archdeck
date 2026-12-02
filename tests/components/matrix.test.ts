// @vitest-environment jsdom
/**
 * MX-3–MX-9 的呈现（第二十六轮 · 线 D，ADR-0084）：MatrixDoc 只读 props、只发意图——单击 = select，悬停 = hover；
 * 定位态、悬停态、选中态各自可辨；窄时短名、悬停全名；根层按层汇总、呈现层按带汇总加本体行；对照态细节区；共变开关。
 * 数据读冻结快照（L54）；对照结果用线 D 的假实现（B 合入后接缝换真的）。
 */
import { afterEach, describe, expect, it } from 'vitest'
import { mount, type VueWrapper } from '@vue/test-utils'
import { defineComponent, h, ref } from 'vue'
import MatrixDoc from '../../src/components/views/MatrixDoc.vue'
import { diffText, fitNarrow, shadeOf, tipText, widthMode } from '../../src/components/views/matrixCell'
import { matrixProjection, projectLevel, type LevelView, type MatrixGrain, type MatrixLens, type ModelIndex } from '../../src/model'
import { fakeContrast, frozenDesk } from '../model/__fakes__/matrix'

const { index, report } = frozenDesk()
const mounted: VueWrapper[] = []
afterEach(() => {
  while (mounted.length) mounted.pop()!.unmount()
})

/**
 * 测试用的外壳：替代 MatrixView——持有本地读法（粒度、展开的带、共变），用 matrixProjection 算投影交给 MatrixDoc（产品里由 desk.facts.matrix 给），
 * 事件原样转出；props 同旧的 MatrixDoc（lens、report、couples、relationTypes、currentOnly 等）
 */
const Harness = defineComponent({
  inheritAttrs: false,
  props: {
    index: { type: Object, required: true },
    view: { type: Object, required: true },
    lens: { type: String, default: 'claim' },
    report: { type: Object, default: null },
    contrast: { type: Object, default: null },
    couples: { type: Array, default: null },
    relationTypes: { type: Array, default: () => [] },
    currentOnly: { type: Boolean, default: false },
    // 原样交给 MatrixDoc 的
    selection: { type: Object, default: null },
    hover: { type: Object, default: null },
    locate: { type: Object, default: null },
    cursor: { type: Object, default: null },
    carrierOf: { type: Function, default: null },
    canvasCollapsed: { type: Boolean, default: false },
    width: { type: Number, default: undefined },
  },
  emits: ['select', 'hover', 'showIo', 'expandCanvas'],
  setup(p, { attrs, emit }) {
    const grain = ref<MatrixGrain>('auto')
    const expand = ref<string[]>([])
    const couple = ref(false)
    return () => {
      const projection = matrixProjection(
        p.index as ModelIndex,
        p.view as LevelView,
        p.lens as MatrixLens,
        grain.value,
        p.contrast as never,
        p.report as never,
        p.couples as never,
        {
          expand: expand.value,
          relationTypes: p.relationTypes as never,
          currentOnly: p.currentOnly,
          couple: couple.value,
        },
      )
      return h(MatrixDoc, {
        ...attrs,
        selection: p.selection as never,
        hover: p.hover as never,
        locate: p.locate as never,
        cursor: p.cursor as never,
        carrierOf: p.carrierOf as never,
        canvasCollapsed: p.canvasCollapsed,
        width: p.width,
        index: p.index as ModelIndex,
        view: p.view as LevelView,
        projection,
        contrast: p.contrast as never,
        grain: grain.value,
        expand: expand.value,
        onSelect: (x: unknown) => emit('select', x),
        onHover: (x: unknown) => emit('hover', x),
        onShowIo: () => emit('showIo'),
        onExpandCanvas: () => emit('expandCanvas'),
        'onUpdate:grain': (g: MatrixGrain) => (grain.value = g),
        'onUpdate:expand': (e: string[]) => (expand.value = e),
        'onUpdate:couple': (c: boolean) => (couple.value = c),
      })
    }
  },
})

function mountMatrix(level: string, props: Record<string, unknown> = {}) {
  const view = projectLevel(index, level)
  const w = mount(Harness, { props: { index, view, lens: 'claim', report, width: 560, ...props } })
  mounted.push(w)
  return w
}
const td = (w: VueWrapper, row: string, col: string) => w.find(`td[data-cell="${row}|${col}"]`)
const styleOf = (w: VueWrapper, row: string, col: string) => (td(w, row, col).element as HTMLElement).style

describe('MX-3 跟随画布三态，只有「共变」一个开关', () => {
  it('主张：交互条数；页头写「代码关 · 交互条数」（CV-8）', () => {
    const w = mountMatrix('state.desk')
    expect(w.find('.follow').text()).toContain('代码关 · 交互条数')
    expect(w.findAll('input[type=checkbox]')).toHaveLength(1)
    expect(td(w, 'boundary:present', 'state.desk.browse').text()).toBe('64')
    expect(w.find('tr[data-row="state.desk.browse"] td.total').text()).toBe('38')
  })

  it('换成只看依赖：依赖条数，图例写只引类型未计入；矩阵跟着变', async () => {
    const w = mountMatrix('state.desk')
    await w.setProps({ lens: 'fact' })
    expect(w.find('.follow').text()).toContain('只看依赖 · 依赖条数')
    const m = matrixProjection(index, projectLevel(index, 'state.desk'), 'fact', 'auto', null, report)
    expect(w.find('td.grand').text()).toBe(String(m.total))
    expect(w.find('.lg').text()).not.toContain('向上')
  })

  it('对照态：对得上的格淡显，差异标在格里；单击差异格后右侧细节写差异与按钮', async () => {
    const browse = 'state.desk.browse'
    const claim = matrixProjection(index, projectLevel(index, 'state.desk'), 'claim', 'auto', null, report)
    const rel = claim.cells.get(`${browse}|state.desk.sync`)!.relations[0]
    const contrast = fakeContrast({ [rel]: 'partial' }, {}, [`${browse}=>state.desk.sync`])
    const w = mountMatrix('state.desk', { lens: 'contrast', contrast, width: 1100 })
    expect(td(w, browse, 'state.desk.sync').find('.mark.partial').text()).toBe('缺1') // 这一格 2 条，1 条缺段
    expect(styleOf(w, browse, 'state.desk.sync').outline).toContain('dashed')
    expect(styleOf(w, 'boundary:present', browse).color).toBe('rgb(138, 147, 160)') // 淡显
    expect(w.find('[data-testid=matrix-detail]').exists()).toBe(false)
    await w.setProps({ selection: { kind: 'pair', id: `${browse}=>state.desk.sync` } })
    const d = w.find('[data-testid=matrix-detail]')
    expect(d.text()).toContain('第 1 处（共 1 处）')
    // CV-26 裁决（不采纳首层括号）：细节区首层只写四类人话与条数，技术细分（缺段）只在悬停与「依据 ›」
    expect(d.find('.d-sum').text()).toBe('缺代码依据 1')
    expect(d.find('.d-sum').text()).not.toContain('缺段')
    expect(d.text()).toContain('看接口来去 ›')
    expect(d.text()).not.toContain('展开画布')
    await w.setProps({ canvasCollapsed: true })
    await w.find('[data-testid=matrix-detail] .btn').trigger('click')
    expect(w.emitted('expandCanvas')).toHaveLength(1)
    expect(w.find('.lg').text()).toContain('模块级、外部：算对得上')
  })

  it('共变：开关打开后格内改画同提交次数；没有演化数据时说明', async () => {
    const w = mountMatrix('state.desk')
    await w.find('[data-testid=matrix-couple]').setValue(true)
    expect(w.find('.follow').text()).toContain('共变')
    expect(w.text()).toContain('没有演化数据')
    const couples = [
      {
        id: 'state.desk.browse~state.desk.edit',
        a: 'state.desk.browse',
        b: 'state.desk.edit',
        shared: 7,
        ratioA: 0.4,
        ratioB: 0.5,
        dependency: true,
        relation: true,
        commits: ['a', 'b', 'c', 'd', 'e', 'f', 'g'],
      },
    ]
    await w.setProps({ couples })
    expect(td(w, 'state.desk.browse', 'state.desk.edit').text()).toBe('7')
    await td(w, 'state.desk.browse', 'state.desk.edit').trigger('click')
    expect(w.emitted('select')!.at(-1)).toEqual([{ kind: 'couple', id: 'state.desk.browse~state.desk.edit' }])
  })
})

describe('MX-4 联动：单击 = 选中，悬停 = 统一悬停；三种指示状态各自可辨', () => {
  it('悬停一格：发 hover（同一选中对象），黄色虚框画在格外沿（不盖数字），提示放在矩阵下方；移出发 null', async () => {
    const w = mountMatrix('state.desk')
    const cell = td(w, 'boundary:present', 'state.desk.browse')
    await cell.trigger('mouseenter')
    expect(w.emitted('hover')!.at(-1)).toEqual([{ kind: 'pair', id: 'boundary:present=>state.desk.browse' }])
    const s = styleOf(w, 'boundary:present', 'state.desk.browse')
    expect(s.outline).toBe('2.5px dashed #b58a00')
    expect(s.outlineOffset).toBe('1px')
    expect(cell.text()).toBe('64')
    const tip = w.find('[data-testid=matrix-tip]')
    expect(tip.text()).toContain('呈现层 → 浏览 · 64 条')
    expect(tip.text()).toContain('单击 = 选中这一束')
    await w.find('table').trigger('mouseleave')
    expect(w.emitted('hover')!.at(-1)).toEqual([null])
  })

  it('单击 = 直接发出选中（没有「回到画布并选中」按钮）；表头单击选中模块', async () => {
    const w = mountMatrix('state.desk')
    await td(w, 'boundary:present', 'state.desk.browse').trigger('click')
    expect(w.emitted('select')).toEqual([[{ kind: 'pair', id: 'boundary:present=>state.desk.browse' }]])
    await w.find('tr[data-row="state.desk.browse"] th').trigger('click')
    expect(w.emitted('select')!.at(-1)).toEqual([{ kind: 'module', id: 'state.desk.browse' }])
    expect(w.text()).not.toContain('回到画布')
  })

  it('选中 = 深色描边加光晕；画布上悬停同一束 = 矩阵格黄色虚框；定位 = 整行淡紫底加「▸」与一行说明；三者样式不同', async () => {
    const w = mountMatrix('state.desk', {
      selection: { kind: 'pair', id: 'state.desk.browse=>state.desk.edit' },
      hover: { kind: 'pair', id: 'boundary:present=>state.desk.browse' },
      locate: { rows: ['state.desk.browse'], note: '已定位到「浏览」行：浏览 → 编辑中的草图 2 条（带内直连，画布上没画）。' },
    })
    const sel = styleOf(w, 'state.desk.browse', 'state.desk.edit')
    expect(sel.outline).toBe('2.5px solid #1c2330')
    expect(sel.boxShadow.replace(/\s/g, '')).toMatch(/rgba\(28,35,48,0?\.14\)/)
    expect(styleOf(w, 'boundary:present', 'state.desk.browse').outline).toBe('2.5px dashed #b58a00')
    const head = w.find('tr[data-row="state.desk.browse"] th')
    expect(head.text().startsWith('▸')).toBe(true)
    expect((head.element as HTMLElement).style.background).toBe('rgb(241, 238, 251)')
    expect(w.find('[data-testid=matrix-locate]').text()).toContain('已定位到「浏览」行')
    const plain = styleOf(w, 'state.desk.browse', 'state.desk.dialogue')
    expect(plain.background).toBe('rgb(247, 245, 253)')
    expect(plain.outline).toBe('')
  })
})

// 第二十七轮：模型源同步等改名为 state.desk.sync.*，与「模型层」撞名的列在「同步适配器」这一层次（state.desk.sync）
describe('MX-7 窄时短名、悬停全名', () => {
  it('窄：列头两字短名，title 是全名；宽：列头全名', async () => {
    const w = mountMatrix('state.desk.sync', { width: 560 })
    const heads = w.findAll('th.col')
    const loading = heads.find(h => h.attributes('title') === '模型源同步')!
    expect(loading.text()).toBe('模源') // 与「模型层」撞名，取首尾（原型 6 号同）
    expect(w.classes()).toContain('narrow')
    await w.setProps({ width: 1400 })
    expect(w.classes()).toContain('wide')
    expect(
      w
        .findAll('th.col')
        .find(h => h.attributes('title') === '模型源同步')!
        .text(),
    ).toBe('模型源同步')
  })

  it('宽且列名放得下：列头横写、格随列名加宽（原型 13、14 号）；放不下才竖写（原型 7 号）', () => {
    const root = mountMatrix(index.rootId, { width: 900 })
    expect(root.findAll('th.col.flat')).toHaveLength(4)
    expect(root.findAll('th.col')[1].text()).toBe('视图状态层')
    const desk = mountMatrix('state.desk', { width: 760 })
    expect(desk.classes()).toContain('wide')
    expect(desk.findAll('th.col.flat')).toHaveLength(0)
  })

  it('再窄：行头也用短名', () => {
    const w = mountMatrix('state.desk.sync', { width: 300 })
    expect(w.classes()).toContain('tight')
    expect(w.find('tr[data-row="state.desk.sync.loading"] th').text()).toBe('模源')
    expect(w.find('tr[data-row="state.desk.sync.loading"] th').attributes('title')).toBe('模型源同步')
  })

  it('宽窄判定与深浅档', () => {
    expect(widthMode(1000, 14, false)).toBe('wide')
    expect(widthMode(560, 14, false)).toBe('narrow')
    expect(widthMode(300, 14, false)).toBe('tight')
    expect([1, 2, 10, 63].map(n => shadeOf(n, 63))).toEqual([0, 1, 2, 3])
    expect(shadeOf(0, 63)).toBe(-1)
    // 窄版格宽：行头用全名每格还有 24 px 就用全名；否则行头改短名、格宽夹在 20–27（视图区缺省 0.29 时 DeskState 走这一档，不横向滚动）
    expect(fitNarrow(560, 14, 110, 50)).toEqual({ mode: 'narrow', cell: Math.min(27, Math.floor((560 - 110 - 34) / 14)) })
    expect(fitNarrow(377, 14, 110, 50)).toEqual({ mode: 'tight', cell: 20 })
    expect(fitNarrow(900, 4, 110, 50)).toEqual({ mode: 'narrow', cell: 27 })
  })
})

describe('MX-8 汇总粒度与本体行', () => {
  it('根层按层汇总：层内条数在对角格、标「层内」', () => {
    const w = mountMatrix(index.rootId)
    expect(w.find('.follow').text()).toContain('按层汇总')
    expect(td(w, 'present', 'present').find('.mark.inner').text()).toBe('层内')
    expect(w.find('[data-testid=matrix-grain]').text()).toBe('切到模块粒度')
  })

  // 第二十七轮 ADR-0090：呈现层不再分层（模块粒度、仍有本体一行）；按带汇总改看接入层的「存取件」带
  it('接入层按带汇总、呈现层本体一行；「展开存取件带」「切到模块粒度」', async () => {
    const p = mountMatrix('present', { width: 1400 }) // 不分层后呈现层是 16 个模块的模块粒度，窄时行头是短名
    expect(p.find('tr[data-row="@body"] th').text()).toContain('本体（呈现层自己）')
    const w = mountMatrix('access')
    expect(w.find('.follow').text()).toContain('按带汇总')
    const expand = w.findAll('.grain .btn').find(b => b.text().startsWith('展开存取件带'))!
    expect(expand.text()).toMatch(/展开存取件带（\d+ 个模块）/)
    await expand.trigger('click')
    expect(w.findAll('.grain .btn').some(b => b.text() === '收起存取件带')).toBe(true)
    await w.find('[data-testid=matrix-grain]').trigger('click')
    expect(w.find('.follow').text()).toContain('模块粒度')
    expect(w.find('[data-testid=matrix-grain]').text()).toBe('回到按带汇总')
    expect(w.findAll('tbody tr').length).toBeGreaterThan(10)
  })

  it('提示文字：层内格说明它在画布上的去处；事实态写只引类型', () => {
    const view = projectLevel(index, index.rootId)
    const m = matrixProjection(index, view, 'claim', 'auto', null, report)
    const p = m.rows.find(r => r.id === 'present')!
    expect(tipText(m, p, p, m.cells.get('present|present'))).toContain('层内')
    const f = matrixProjection(index, view, 'fact', 'auto', null, report)
    const c = [...f.cells.values()].find(x => x.typeOnly > 0 && !x.inner)
    if (c)
      expect(
        tipText(
          f,
          f.rows.find(r => r.id === c.row)!,
          f.cols.find(x => x.id === c.col)!,
          c,
        ),
      ).toContain('只引类型')
  })
})

describe('接缝：MatrixView 接到 DeskState（C3 选中 / 统一悬停、C7 定位、registry）', () => {
  async function setupDesk() {
    const { createMemoryHistory, createRouter } = await import('vue-router')
    const { flushPromises } = await import('@vue/test-utils')
    const { createDeskState } = await import('../../src/state/useDeskState')
    const { DESK_STATE } = await import('../../src/state/inject')
    const { sampleFiles } = await import('../fixtures/sample')
    const router = createRouter({ history: createMemoryHistory(), routes: [{ path: '/', component: { render: () => null } }] })
    await router.push('/')
    const desk = createDeskState(async () => ({ dir: 'model/test', files: sampleFiles() }))
    desk.attachRouter(router)
    await desk.init()
    await flushPromises()
    return { desk, global: { provide: { [DESK_STATE as symbol]: desk }, plugins: [router] }, flushPromises }
  }

  it('registry 登记了矩阵；单击一格 = desk 的选中（同一个对象），悬停 = desk.hover，定位态读工作区的 locate', async () => {
    const { VIEW_COMPONENTS } = await import('../../src/components/views/registry')
    expect(VIEW_COMPONENTS.matrix).toBeTruthy()
    const MatrixView = (await import('../../src/components/views/MatrixView.vue')).default
    const { desk, global, flushPromises } = await setupDesk()
    const w = mount(MatrixView, { global })
    mounted.push(w)
    await flushPromises()
    const cells = w.findAll('td.cell').filter(c => c.text() !== '')
    expect(cells.length).toBeGreaterThan(0)
    const first = cells.find(c => (c.element as HTMLElement).style.cursor === 'pointer')!
    await first.trigger('mouseenter')
    expect(desk.hover.value).not.toBeNull()
    await w.find('table').trigger('mouseleave')
    expect(desk.hover.value).toBeNull()
    await first.trigger('click')
    const sel = desk.selection.value!
    expect(['pair', 'edge']).toContain(sel.kind)
    await flushPromises()
    expect((w.find(`td[data-cell="${first.attributes('data-cell')}"]`).element as HTMLElement).style.outline).toBe('2.5px solid #1c2330')
    const row = first.attributes('data-cell')!.split('|')[0]
    desk.workspace.locate({ view: 'matrix', rows: [row], note: '定位说明' })
    await flushPromises()
    expect(w.find('[data-testid=matrix-locate]').text()).toBe('定位说明')
    expect(w.find(`tr[data-row="${row}"] th`).text().startsWith('▸')).toBe(true)
  })
})

describe('复核：逐处导航停在一处时（G 的 facts.place）', () => {
  it('细节区写「第 k 处（共 N 处）· 成员 m / n」，列出这一处的成员、当前成员加粗；单击成员 = 选中它（r: / d:）', async () => {
    const browse = 'state.desk.browse'
    const claim = matrixProjection(index, projectLevel(index, 'state.desk'), 'claim', 'auto', null, report)
    const rels = claim.cells.get(`${browse}|state.desk.sync`)!.relations
    const contrast = {
      ...fakeContrast({ [rels[0]]: 'none' }),
      places: [
        { key: 'x=>y', members: [], known: false },
        {
          key: `${browse}=>state.desk.sync`,
          members: [
            { kind: 'relation' as const, id: rels[0], diff: 'none' as const, known: false },
            { kind: 'dep' as const, id: 'a->b', diff: 'undescribed' as const, known: false },
          ],
          known: false,
        },
      ],
    }
    const w = mountMatrix('state.desk', {
      lens: 'contrast',
      contrast,
      width: 1100,
      selection: { kind: 'relation', id: rels[0] },
      cursor: { place: 1, member: 0, total: 2 },
    })
    const d = w.find('[data-testid=matrix-detail]')
    expect(d.find('.d-head span').text()).toBe('选中的格 · 第 2 处（共 2 处）· 成员 1 / 2')
    const ms = d.findAll('.d-mem')
    expect(ms).toHaveLength(2)
    expect(ms[0].classes()).toContain('on')
    expect(ms[1].text()).toContain('没写进描述')
    await ms[1].trigger('click')
    expect(w.emitted('select')!.at(-1)).toEqual([{ kind: 'dep', id: 'a->b' }])
    expect(styleOf(w, browse, 'state.desk.sync').outline).toBe('2.5px solid #1c2330')
  })
})

// 第二十七轮 ADR-0090：DeskState 不再分层，没有带对带的一束；改选「浏览 ⇒ 同步适配器」这一对模块
describe('审核 86 · I5：窄视图区里选中一处，矩阵本体始终可见；细节标题写选中的那一束', () => {
  const browse = 'state.desk.browse'
  const claim = () => matrixProjection(index, projectLevel(index, 'state.desk'), 'claim', 'auto', null, report)
  const contrastFor = () => {
    const rel = claim().cells.get(`${browse}|state.desk.sync`)!.relations[0]
    const key = `${browse}=>state.desk.sync`
    return {
      key,
      rel,
      contrast: {
        ...fakeContrast({ [rel]: 'none' }),
        places: [{ key, members: [{ kind: 'relation' as const, id: rel, diff: 'none' as const, known: false }], known: false }],
      },
    }
  }

  it('缺省宽度（约 405 px）：细节放到矩阵下方，格子都还在；标题是「浏览 ⇒ 同步适配器」与这一束的条数；可收起', async () => {
    const { key, contrast } = contrastFor()
    const w = mountMatrix('state.desk', {
      lens: 'contrast',
      contrast,
      width: 405,
      selection: { kind: 'pair', id: key },
      cursor: { place: 0, member: null, total: 1 },
    })
    expect(w.find('.body').classes()).toContain('below')
    expect(w.findAll('td.cell').length).toBe(claim().rows.length * claim().cols.length)
    const d = w.find('[data-testid=matrix-detail]')
    const m = claim()
    const n = [...m.cells.values()].filter(c => c.row === browse && c.col === 'state.desk.sync').reduce((s, c) => s + c.relations.length, 0)
    expect(n).toBe(2)
    expect(d.find('.d-title').text()).toBe(`浏览 ⇒ 同步适配器 ${n}`)
    expect(d.find('.d-head').text()).toContain('第 1 处（共 1 处）· 成员 – / 1')
    await d.find('[data-testid=matrix-detail-fold]').trigger('click')
    expect(w.find('[data-testid=matrix-detail] .d-title').exists()).toBe(false)
  })

  it('够宽（占满）：细节与矩阵并排（原型 7 号）', () => {
    const { key, contrast } = contrastFor()
    const w = mountMatrix('state.desk', {
      lens: 'contrast',
      contrast,
      width: 1400,
      selection: { kind: 'pair', id: key },
      cursor: { place: 0, member: null, total: 1 },
    })
    expect(w.find('.body').classes()).not.toContain('below')
    expect(w.find('[data-testid=matrix-detail-fold]').exists()).toBe(false)
  })
})

describe('CV-6、CV-26 关系总览的差异文字：首层四类人话，技术细分只在悬停', () => {
  const cell = (diff: Record<string, number>) => ({ relations: [], deps: [], types: {}, count: 0, diff }) as unknown as Parameters<typeof diffText>[0]
  const all = { none: 2, partial: 1, undescribed: 3, violation: 1, known: 2, unjudged: 4 }
  it('首层：「缺代码依据 n · 没写进描述 n · 违反规则 n · 暂时核不了 n」，不带括号（无承载 / 缺段、已登记）', () => {
    const t = diffText(cell(all))
    expect(t).toBe('缺代码依据 3 · 没写进描述 3 · 违反规则 3 · 暂时核不了 4')
    expect(t).not.toMatch(/[（(]|无承载|缺段|已登记/)
  })
  it('悬停（tech）：缺代码依据与违反规则后括号写技术细分', () => {
    expect(diffText(cell(all), true)).toBe('缺代码依据 3（无承载 2、缺段 1） · 没写进描述 3 · 违反规则 3（已登记 2） · 暂时核不了 4')
  })
  it('为 0 的类不列；没有差异为空串', () => {
    expect(diffText(cell({ partial: 1 }))).toBe('缺代码依据 1')
    expect(diffText(cell({}))).toBe('')
  })
})
