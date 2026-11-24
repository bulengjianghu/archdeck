// @vitest-environment jsdom
/**
 * 属性栏三卡（ADR-0053）：V15 头部 + 理解 · 核对 · 相关资料、V15a 头部徽标槽位表、V15b 核对卡的分项、V15c 核对卡的清单；
 * PC-1–PC-10（三卡骨架、展开、五问、协作、悬停、六行、异常平铺、清单、相关资料、其他对象）。
 */
import { afterEach, describe, expect, it } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { createMemoryHistory, createRouter } from 'vue-router'
import Panel from '../../src/components/panel/Panel.vue'
import ScenarioPanel from '../../src/components/panel/ScenarioPanel.vue'
import ModulePanel from '../../src/components/panel/ModulePanel.vue'
import { PANEL_PART } from '../../src/components/shared/panelPart'
import { createDeskState } from '../../src/state/useDeskState'
import { DESK_STATE } from '../../src/state/inject'
import { orderNotices, splitSignalCount, type PanelNotice } from '../../src/components/panel/panelNotices'
import { checkSummary, moduleCheckRows, rowsFromNotices, type CheckRow } from '../../src/components/panel/panelCheck'
import { checkWarnCount, cycleEdgeCount, stratumTodoCount } from '../../src/components/panel/checkRows'
import { sampleFiles, scenarioFiles } from '../fixtures/sample'
import type { FileDep } from '../../src/model'

/** 跳转目标是模块级的单值：测试里每个用例结束卸载面板，免得早先面板的监听先消费掉目标 */
const mounted: VueWrapper[] = []

/** 第二十轮读先方案：（第二十二轮 LY-13）理解卡住「描述」标签（ModulePanel 的描述部分）；理解叙述的断言挂这里 */
async function mountDoc(moduleId: string, url: string, files = sampleFiles(), provide: Record<string | symbol, unknown> = {}) {
  const router = createRouter({ history: createMemoryHistory(), routes: [{ path: '/', component: { render: () => null } }] })
  await router.push(url)
  const desk = createDeskState(async () => ({ dir: 'model/test', files }))
  desk.attachRouter(router)
  await desk.init()
  const wrapper = mount(ModulePanel, {
    props: { id: moduleId },
    global: { provide: { [DESK_STATE as symbol]: desk, [PANEL_PART as symbol]: 'description', ...provide }, plugins: [router] },
  })
  mounted.push(wrapper)
  await flushPromises()
  return { wrapper, desk }
}

async function mountPanel(url: string, files = sampleFiles(), provide: Record<string | symbol, unknown> = {}) {
  const router = createRouter({ history: createMemoryHistory(), routes: [{ path: '/', component: { render: () => null } }] })
  await router.push(url)
  const desk = createDeskState(async () => ({ dir: 'model/test', files }))
  desk.attachRouter(router)
  await desk.init()
  const wrapper = mount(Panel, { global: { provide: { [DESK_STATE as symbol]: desk, ...provide }, plugins: [router] } })
  mounted.push(wrapper)
  await flushPromises()
  return { wrapper, desk }
}

/** 卡片次序（data-card） */
const cardsOf = (wrapper: VueWrapper) => wrapper.findAll('.card').map(c => c.attributes('data-card'))
/** 展开核对卡（已展开时不动；ADR-0093 的一张卡没有收起态，只有旧卡要点开） */
async function openCheck(wrapper: VueWrapper) {
  const t = wrapper.find('[data-card="check"] .card-toggle')
  if (t.exists() && t.attributes('aria-expanded') === 'false') await t.trigger('click')
}
/** 核对卡清单的标题（折叠节含 ▸ 与计数）：一张卡（ScopeCheckCard）的清单在卡下的「证据与清单」里，旧卡在卡内 */
const listsOf = (wrapper: VueWrapper) => wrapper.findAll('.lists .section h3').map(h => h.text())

/** 带代码事实源的面板挂载（G11 波 2 铺开的 ③/⑤ 断言需要 facts） */
async function mountWithSource(
  url: string,
  source: Record<string, unknown>,
  files = sampleFiles(),
): Promise<{ wrapper: VueWrapper; desk: ReturnType<typeof createDeskState> }> {
  const router = createRouter({ history: createMemoryHistory(), routes: [{ path: '/', component: { render: () => null } }] })
  await router.push(url)
  const desk = createDeskState(async () => ({ dir: 'model/test', files }), { source: source as never })
  desk.attachRouter(router)
  await desk.init()
  const wrapper = mount(Panel, { global: { provide: { [DESK_STATE as symbol]: desk }, plugins: [router] } })
  mounted.push(wrapper)
  await flushPromises()
  return { wrapper, desk }
}

afterEach(() => {
  while (mounted.length) mounted.pop()!.unmount()
})

describe('V15、PC-1：头部 + 三卡', () => {
  it('模块（单独挂面板）：头部在最前，其后描述四块（PC-14–PC-18）、核对一张卡（CD-6）；没有汇总卡（ADR-0093）', async () => {
    const { wrapper } = await mountPanel('/?sel=m:infra')
    const kids = [...wrapper.find('.module-panel').element.children]
    expect(kids[0].tagName).toBe('HEADER')
    expect(cardsOf(wrapper)).toEqual(['what', 'split', 'elsewhere', 'check'])
    // 出处在描述底部，与「让 AI 改描述」一行
    expect(wrapper.find('.dfoot').text()).toMatch(/出处 .+让 AI 改描述/)
  })

  it('PC-9 已删（第二十轮读先方案）：抽屉没有相关资料卡——场景归运行视角，图解入口在理解页与画布 ▣', async () => {
    const { wrapper } = await mountPanel('/?level=infra.framework&sel=m:infra.framework.sm', scenarioFiles())
    expect(wrapper.find('[data-card="related"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="related"]').exists()).toBe(false)
  })
})

describe('CD-6、CD-7：核对一张卡', () => {
  it('卡顶写范围与去 GIX「等你」的入口（W4 A1：GIX 没接上时写「GIX 没接上」）；卡头件数 = desk.todo.of(主语).count，为 0 时写「都正常」', async () => {
    const { wrapper, desk } = await mountPanel('/?sel=m:infra')
    expect(wrapper.find('[data-testid="check-scope"]').text()).toMatch(/^范围：Infrastructure 及其子模块 · GIX 没接上$/)
    const k = desk.todo.of('infra')!.count
    expect(wrapper.find('[data-card="check"]').attributes('data-count')).toBe(String(k))
    expect(wrapper.find('[data-testid="check-head"]').text()).toBe(k ? `⚠ ${k} 件要处理` : '✓ 都正常')
    // 系统：范围是全项目
    const sys = await mountPanel('/')
    expect(sys.wrapper.find('[data-testid="check-scope"]').text()).toContain('全项目')
  })
})

describe('V15a：头部徽标槽位表', () => {
  it('槽位次序 ID → 类别 → 状态 → 核心 → 标签 → 变更；标签超过 2 个收「+N」；确认徽标不在头部（在核对卡的「确认」行）', async () => {
    const files = sampleFiles({
      'modules/zz-tags.yaml':
        'modules:\n  - { id: app.tagged, parent: app, kind: subsystem, name: Tagged, role: core, status: target, responsibility: x, tags: [核心链路, 高频, 易变] }',
    })
    const { wrapper } = await mountPanel('/?sel=m:app.tagged', files)
    const badges = wrapper.findAll('.module-panel .head .badges > *')
    expect(badges.map(b => b.text())).toEqual(['app.tagged', 'subsystem', '目标态', '核心', '核心链路', '高频', '+1'])
    expect(badges[6].attributes('title')).toBe('易变')
    await badges[6].trigger('click')
    expect(wrapper.findAll('.module-panel .head .badges > *').map(b => b.text())).toEqual(expect.arrayContaining(['易变', '收起']))
    // ADR-0093：确认状态不在头部；没有确认过的模块不是待办（待确认只收需复核）
    expect(wrapper.find('[data-group="confirm"]').exists()).toBe(false)
  })

  it('变更槽在标签槽之后（评审轮 1 B3）：设计版本相对基线改了职责时「修改」徽标在 +N 之后', async () => {
    const TAGS =
      'modules:\n  - { id: app.tagged, parent: app, kind: subsystem, name: Tagged, role: core, status: target, responsibility: x, tags: [核心链路, 高频, 易变] }'
    const base = sampleFiles({ 'modules/zz-tags.yaml': TAGS })
    const design = sampleFiles({ 'modules/zz-tags.yaml': TAGS.replace('responsibility: x', 'responsibility: y') })
    const router = createRouter({ history: createMemoryHistory(), routes: [{ path: '/', component: { render: () => null } }] })
    await router.push('/?sel=m:app.tagged')
    const desk = createDeskState(
      async () => ({
        dir: 'model/test',
        files: design,
        designs: [{ id: 'd', name: 'D', status: 'reviewing', revisions: [{ id: 'r1' }], problems: [] }],
        version: { design: 'd', revision: 'r1' },
        compare: { current: { label: '当前版本', dir: 'model/base', files: base } },
      }),
      { project: 'test', version: { design: 'd', revision: 'r1' } },
    )
    desk.attachRouter(router)
    await desk.init()
    const wrapper = mount(Panel, { global: { provide: { [DESK_STATE as symbol]: desk }, plugins: [router] } })
    mounted.push(wrapper)
    await flushPromises()
    const texts = wrapper.findAll('.module-panel .head .badges > *').map(b => b.text())
    expect(texts.indexOf('修改')).toBeGreaterThan(texts.indexOf('+1'))
    expect(texts).not.toContain('未确认')
  })
})

const STRATA =
  'strata:\n  app:\n    - { id: top, name: 入口层, order: 1, asks: 从哪进来？, members: [app.solution], mayDependOn: [base] }\n    - { id: base, name: 基础层, order: 2, asks: 靠什么？, members: [app.fragments] }\n'

describe('PC-3：模块的理解卡按五问', () => {
  const BIG =
    'modules:\n' +
    '  - id: app.big\n' +
    '    parent: app\n' +
    '    name: Big\n' +
    '    responsibility: 编排一切。其余是细节\n' +
    '    summary: 编排方案的执行\n' +
    '    abstraction: 按阶段切分\n' +
    '    invariants: [{ text: 只经队列改状态, adr: 12 }, 不碰浏览器]\n' +
    '    provides: [if.f1, if.f2, if.f3, if.f4, if.f5, if.f6]\n' +
    '    children:\n' +
    ['一', '二', '三', '四', '五', '六', '七', '八'].map((n, i) => `      - { id: app.big.c${i + 1}, name: ${n}号, responsibility: 第${n}件事 }\n`).join('') +
    'interfaces:\n' +
    [1, 2, 3, 4, 5, 6].map(i => `  - { id: if.f${i}, name: F${i}, owner: app.big, signature: 'f${i}()', description: 第 ${i} 个能力。细节 }\n`).join('')
  const files = () => sampleFiles({ 'modules/zz-big.yaml': BIG })

  it('① 一句话职责粗体（写了 summary 不标待提炼），职责全文折叠在下；没写 summary 的标「待提炼」', async () => {
    const { wrapper } = await mountDoc('app.big', '/?sel=m:app.big', files())
    const one = wrapper.find('[data-testid="summary"]')
    expect(one.text()).toMatch(/^编排方案的执行\s*全文 ▸$/)
    expect(one.text()).not.toContain('待提炼')
    expect(wrapper.find('.full-text').exists()).toBe(false)
    await wrapper.find('.describe .full').trigger('click')
    expect(wrapper.find('.full-text').text()).toContain('编排一切')
    const other = await mountDoc('app.solution', '/?sel=m:app.solution')
    expect(other.wrapper.find('[data-testid="summary"]').text()).toContain('待提炼')
  })

  it('PC-15 怎么分：没分层写「没有分层 · n 个子模块」（列本级次序规则），原文折叠成「为什么这样分（原文）」；描述只有四块（没有对外表面、协作、不负责的独立节）', async () => {
    const { wrapper } = await mountDoc('app.big', '/?sel=m:app.big', files())
    const split = wrapper.find('[data-sec="split"]')
    expect(split.find('[data-testid="split-nostrata"]').text()).toContain('没有分层 · 8 个子模块')
    const orig = split.find('[data-testid="split-original"]')
    expect(orig.find('summary').text()).toBe('为什么这样分（原文）')
    expect(orig.text()).toContain('按阶段切分')
    expect(orig.attributes('open')).toBeUndefined()
    expect(wrapper.findAll('.describe > .card').map(c => c.attributes('data-card'))).toEqual(['what', 'split', 'guard', 'elsewhere'])
    for (const sec of ['surface', 'collab', 'excludes']) expect(wrapper.find(`[data-sec="${sec}"]`).exists()).toBe(false)
  })

  it('⑤ 守住什么：不变式逐条，带 adr 的附 ADR 编号（文件不在源码清单里时不可点）', async () => {
    const { wrapper } = await mountDoc('app.big', '/?sel=m:app.big', files())
    const inv = wrapper.find('[data-testid="invariants"]')
    expect(inv.findAll('li')).toHaveLength(2)
    expect(inv.text()).toContain('只经队列改状态')
    expect(inv.find('.adr').text()).toBe('ADR-0012')
    const plain = await mountDoc('app.solution', '/?sel=m:app.solution')
    expect(plain.wrapper.find('[data-sec="invariants"]').exists()).toBe(false)
  })

  it('PC-15 怎么分：声明了分层的父模块每层一行（层名 · 成员数 · 归属判据），「在图上 ›」下钻到父模块；PC-18 层模块的「不负责 n 项 · 可依赖 …」只在「在别处看」一行', async () => {
    const S = STRATA.replace('asks: 从哪进来？,', 'asks: 从哪进来？, admits: 用户从这里进来,')
    const { wrapper, desk } = await mountDoc('app', '/?sel=m:app', sampleFiles({ 'intent/strata.yaml': S }))
    const rows = wrapper.findAll('[data-testid="split-layers"] .layer')
    expect(rows).toHaveLength(2)
    expect(rows[0].find('.l-name').text()).toMatch(/^入口层\s*· \d+ 个$/)
    expect(rows[0].find('.l-admits').text()).toBe('用户从这里进来')
    await rows[0].find('[data-testid="split-on-map"]').trigger('click')
    expect(desk.levelId.value).toBe('app')
    const EXT = 'modules:\n  - { id: ext, name: Ext, kind: layer, order: 4, responsibility: x, includes: [适配器], excludes: [规则, 状态 → app] }\n'
    const layer = await mountDoc('ext', '/?sel=m:ext', sampleFiles({ 'modules/zz-ext.yaml': EXT }))
    expect(layer.wrapper.find('[data-else="boundary"]').text()).toMatch(/^边界：不负责 2 项.*矩阵 ›$/)
    expect(layer.wrapper.find('[data-testid="excludes"]').exists()).toBe(false)
    expect(layer.wrapper.find('[data-testid="layer-deps"]').exists()).toBe(false)
  })
})

describe('PC-18：在别处看', () => {
  const files = () =>
    sampleFiles({
      'zz-rel.yaml':
        'relations:\n  - { id: rq, from: infra.framework.sm, to: infra.mus, type: queries, purpose: 取媒体单元 }\n  - { id: rq2, from: infra.framework.pipeline, to: infra.mus, type: streams }',
    })

  it('协作一行「入 a · 出 b」（数取 desk.facts.collaborations），单击「输入输出 ›」激活输入输出标签；场景一行单击切侧栏场景页', async () => {
    const { wrapper, desk } = await mountDoc('infra.framework', '/?level=infra&sel=m:infra.framework', files())
    const rows = desk.facts.collaborations('infra.framework')
    const co = wrapper.find('[data-else="collab"]')
    expect(co.text()).toContain(`协作：入 ${rows.filter(r => r.dir === 'in').length} · 出 ${rows.filter(r => r.dir === 'out').length}`)
    await co.find('button').trigger('click')
    expect(desk.workspace.state.value.groups.some(g => g.active === 'view:io')).toBe(true)
    expect(wrapper.find('[data-else="scenes"]').exists()).toBe(true)
  })
})

describe('V15b、PC-6、PC-7：核对卡的六行', () => {
  const REFS = `
modules:
  - { id: app.solution.core, parent: app.solution, name: Core, responsibility: x, codeRefs: [src/app/**] }
  - { id: infra.framework.extra, parent: infra.framework, name: Extra, responsibility: x, codeRefs: [src/framework/**] }
`
  const dep = (from: string, to: string): FileDep => ({ from, to, via: to, kind: 'value', line: 7 })
  const source = {
    tree: async () => ({ status: 'local', root: '/repo', files: ['src/app/s.ts', 'src/framework/extra.ts'], packages: {} }),
    file: async () => null,
    exports: async () => [],
    facts: async () => ({
      deps: { deps: [dep('src/app/s.ts', 'src/framework/extra.ts'), dep('src/framework/extra.ts', 'src/app/s.ts')], external: {}, parsed: 2 },
      baseline: null,
      ledger: [],
    }),
  } as never

  async function openWithFacts(url: string, extra: Record<string, string> = {}) {
    const router = createRouter({ history: createMemoryHistory(), routes: [{ path: '/', component: { render: () => null } }] })
    await router.push(url)
    const desk = createDeskState(
      async () => ({
        dir: 'model/test',
        files: [...sampleFiles({ 'modules/zz-refs.yaml': REFS }), ...Object.entries(extra).map(([path, text]) => ({ path, text }))],
      }),
      { source },
    )
    desk.attachRouter(router)
    await desk.init()
    await flushPromises()
    const wrapper = mount(Panel, { global: { provide: { [DESK_STATE as symbol]: desk }, plugins: [router] } })
    mounted.push(wrapper)
    await flushPromises()
    return { wrapper, desk }
  }

  it('CD-7、W4 A5：待确认（需复核）每条一个模块写「确认后 … 变了」，右侧「看改动」，没有「确认」与「全部确认」（处理在 GIX）；待修里有违规；件数 = 待确认 + 待修', async () => {
    const REVIEWED = `reviewed:\n  - { module: infra, at: '2026-10-20', hash: stale, source: manual }\n`
    const { wrapper, desk } = await openWithFacts('/?v=s&sel=m:infra', { 'reviewed.yaml': REVIEWED })
    const t = desk.todo.of('infra')!
    expect(t.confirm.map(i => i.module)).toEqual(['infra'])
    expect(t.fix.some(i => i.kind === 'violation')).toBe(true)
    expect(wrapper.find('[data-testid="check-head"]').text()).toBe(`⚠ ${t.confirm.length + t.fix.length} 件要处理`)
    const c = wrapper.find('[data-group="confirm"]')
    expect(c.find('h4').text()).toBe('待确认 · 1')
    expect(c.find('[data-todo] .title').text()).toBe('Infrastructure')
    expect(c.find('[data-todo] .sub').text()).toMatch(/^确认后/)
    expect(c.find('[data-testid="check-confirm"]').exists()).toBe(false)
    expect(wrapper.text()).not.toContain('全部确认')
    expect(wrapper.findAll('button').some(b => b.text() === '确认' || b.text() === '复核并确认')).toBe(false)
    await c.find('[data-testid="check-see-diff"]').trigger('click')
    expect(c.find('[data-testid="check-diff"]').exists()).toBe(true)
    expect(wrapper.find('[data-group="fix"] h4').text()).toBe(`待修 · ${t.fix.length}`)
  })

  it('CD-7：待修每条「在图上 ›」——停到目标（模块：定位并选中；一处：切对照态并选中那一处）；提示按种类合成一行', async () => {
    const REVIEWED = `reviewed:\n  - { module: infra, at: '2026-10-20', hash: stale, source: manual }\n`
    const { wrapper, desk } = await openWithFacts('/?v=s&sel=m:infra', { 'reviewed.yaml': REVIEWED })
    const fix = desk.todo.of('infra')!.fix
    // 提示按种类合成一行：行数 ≤ 提示条数（不计入件数）
    expect(wrapper.findAll('[data-group="hint"] [data-todo]').length).toBeLessThanOrEqual(desk.todo.of('infra')!.hint.length)
    const i = fix.findIndex(x => x.target)
    expect(i).toBeGreaterThanOrEqual(0)
    const items = wrapper.findAll('[data-group="fix"] [data-todo]')
    await items[i].find('[data-testid="check-on-map"]').trigger('click')
    await flushPromises()
    const t = fix[i].target!
    if (t.kind === 'module') expect(desk.selection.value).toEqual({ kind: 'module', id: t.id })
    else if (t.kind === 'place') {
      expect(desk.lens.value).toBe('contrast')
      expect(desk.selection.value).toEqual({ kind: 'pair', id: t.place })
    }
  })

  it('CD-8：全部通过的检查折成一行「其余 n 项正常：…」，点开看每项；没有代码事实时没有通过的项，这一行不出现', async () => {
    const { wrapper } = await mountPanel('/?sel=m:infra')
    expect(wrapper.find('[data-testid="check-ok"]').exists()).toBe(false)
    const f = await openWithFacts('/?v=s&sel=m:app.solution.core')
    const ok = f.wrapper.find('[data-testid="check-ok"]')
    if (ok.exists()) {
      expect(ok.text()).toMatch(/^▸ 其余 \d+ 项正常：/)
      await ok.find('button').trigger('click')
      expect(ok.findAll('.ok-list li').length).toBeGreaterThan(0)
    }
  })

  it('审核 M5：卡头「m 条提示」写条数（与待办页同一个数），合成成行只用于排版', async () => {
    const { wrapper, desk } = await openWithFacts('/?v=s&sel=m:infra')
    const t = desk.todo.of('infra')!
    expect(wrapper.find('[data-testid="check-hints"]').text()).toBe(`${t.hint.length} 条提示`)
    expect(wrapper.findAll('[data-group="hint"] [data-todo]').length).toBeLessThanOrEqual(t.hint.length)
  })

  it('审核 M7：环主语的标签 ⚠k = 环面板卡头「⚠ 环内 N 条依赖」的 N', async () => {
    const { wrapper, desk } = await openWithFacts('/?v=s')
    const c = desk.facts.level.value!.levelCycles[0]
    expect(c).toBeDefined()
    desk.select({ kind: 'cycle', id: String(c.id) })
    await flushPromises()
    expect(cycleEdgeCount(desk, String(c.id))).toBe(c.edges.length)
    expect(checkWarnCount(desk)).toBe(c.edges.length)
    expect(wrapper.find('[data-card="check"] .card-sum').text()).toBe(`⚠ 环内 ${c.edges.length} 条依赖`)
  })

  it('G12（V16）：清单「架构治理」内「生效的规则」仍折叠带计数', async () => {
    const { wrapper } = await openWithFacts('/?v=s&sel=m:infra')
    await wrapper.find('[data-sec="evidence.governance"] .fold').trigger('click')
    const rules = wrapper.find('.rules-fold')
    expect(rules.find('summary').text()).toMatch(/生效的规则\s*·\s*1/)
    expect(rules.attributes('open')).toBeUndefined()
  })
})

describe('V15c、PC-8：核对卡的清单', () => {
  it('清单折叠带计数、计数为 0 的不出现；次序从交互证据开始；没有「确认」清单（W4 A5：确认在 GIX）', async () => {
    const { wrapper } = await mountPanel('/?sel=m:infra')
    expect(wrapper.find('[data-testid="check-lists-fold"]').text()).toMatch(/^证据与清单 · \d+$/)
    const lists = listsOf(wrapper)
    expect(lists[0]).toMatch(/交互证据\s*\d+/)
    expect(lists.some(l => /^[▸▾]?\s*确认/.test(l))).toBe(false)
    expect(lists.join('|')).not.toContain('核心数据结构')
    expect(wrapper.find('[data-testid="split-signals"]').exists()).toBe(false)
    expect(wrapper.find('.lists button.fold[aria-expanded="true"]').exists()).toBe(false)
  })

  it('「结构指标」清单三态都有（27 U，ADR-0087）；「表面元素」只在事实态（④ 视角敏感，ADR-0031）', async () => {
    const files = sampleFiles({
      'modules/zz-facts.yaml':
        'modules:\n  - { id: infra.framework.extra, parent: infra.framework, name: Extra, responsibility: x, codeRefs: [src/framework/**] }\n  - { id: app.solution.core, parent: app.solution, name: Core, responsibility: x, codeRefs: [src/app/**] }',
    })
    const dep = (from: string, to: string): FileDep => ({ from, to, via: to, kind: 'value', line: 1, uses: true, invokes: true })
    const source = {
      tree: async () => ({ status: 'local', root: '/repo', files: ['src/app/s.ts', 'src/framework/e.ts'], packages: {} }),
      file: async () => null,
      exports: async () => [],
      facts: async () => ({ deps: { deps: [dep('src/framework/e.ts', 'src/app/s.ts')], external: {}, parsed: 2 }, baseline: null, ledger: [] }),
    }
    const { wrapper, desk } = await mountWithSource('/?v=s&sel=m:app.solution', source, files)
    await openCheck(wrapper)
    expect(listsOf(wrapper).some(t => t.includes('结构指标'))).toBe(true)
    // 27 U（ADR-0087）：「结构」一节三态都给（影响面三态都可设）；「表面元素」仍只在事实态
    desk.setLens('claim')
    await flushPromises()
    expect(listsOf(wrapper).some(t => t.includes('结构指标'))).toBe(true)
  })
})

describe('PC-10：其他对象的三卡', () => {
  const REFS = `
modules:
  - { id: infra.framework.sm.impl, parent: infra.framework.sm, name: SmImpl, responsibility: x, codeRefs: [src/sm/**] }
  - { id: infra.framework.pipeline.impl, parent: infra.framework.pipeline, name: PipeImpl, responsibility: x, codeRefs: [src/pipe/**] }
`
  const dep = (from: string, to: string): FileDep => ({ from, to, via: to, kind: 'value', line: 7 })
  const sourceWith = (deps: FileDep[], files = ['src/sm/a.ts', 'src/pipe/b.ts']) =>
    ({
      tree: async () => ({ status: 'local', root: '/repo', files, packages: {} }),
      file: async () => null,
      exports: async () => [],
      facts: async () => ({ deps: { deps, external: {}, parsed: files.length }, baseline: null, ledger: [] }),
    }) as never

  it('关系：理解卡先目的、再说明与维度；核对卡「证实」未证实为 ⚠，条目单击跳到代码事实；出处 footer 最底', async () => {
    const { wrapper } = await mountWithSource('/?level=infra.framework&sel=r:r6', sourceWith([]), [
      ...sampleFiles(),
      { path: 'modules/zz-refs.yaml', text: REFS },
    ])
    expect(cardsOf(wrapper)).toEqual(['understand', 'check'])
    expect(wrapper.find('[data-card="understand"] .no-summary').text()).toBe('未写说明')
    expect(wrapper.find('[data-card="understand"] .dims').exists()).toBe(true)
    expect(wrapper.find('[data-check="verify"]').classes()).toContain('bad')
    expect(wrapper.find('[data-sec="evidence.fact"]').text()).toContain('两端之间在代码里没有任何依赖')
    await wrapper.find('[data-check-item="verify"]').trigger('click')
    await flushPromises()
    await flushPromises()
    expect(wrapper.find('[data-sec="evidence.fact"]').classes()).toContain('jump-flash')
    expect(wrapper.find('.relation-panel > .src').exists()).toBe(true)
  })

  it('关系：已证实且有文件证据时「证实」为 ✓、核对卡收起，代码事实清单折叠带计数', async () => {
    const { wrapper } = await mountWithSource('/?level=infra.framework&sel=r:r6', sourceWith([dep('src/sm/a.ts', 'src/pipe/b.ts')]), [
      ...sampleFiles(),
      { path: 'modules/zz-refs.yaml', text: REFS },
    ])
    expect(wrapper.find('[data-card="check"] .card-toggle').attributes('aria-expanded')).toBe('false')
    await wrapper.find('[data-card="check"] .card-toggle').trigger('click')
    expect(wrapper.find('[data-check="verify"]').classes()).toContain('ok')
    const fold = wrapper.find('[data-sec="evidence.fact"] .fold')
    expect(fold.text()).toMatch(/代码事实\s*1/)
    await fold.trigger('click')
    expect(wrapper.find('[data-sec="evidence.fact"]').text()).toContain('已证实')
  })

  it('聚合边：「方向」行——向上却不是控制反转为 ⚠，条目跳到原始关系（K22）；控制反转只在头部注记', async () => {
    const up = sampleFiles({ 'zz-up.yaml': 'relations:\n  - { id: r8, from: app.solution, to: infra.player, type: queries }' })
    const { wrapper } = await mountPanel('/?sel=e:app.solution->infra.player:queries', up)
    expect(wrapper.find('[data-check="direction"]').classes()).toContain('bad')
    await wrapper.find('[data-check-item="direction"]').trigger('click')
    await flushPromises()
    await flushPromises()
    expect(wrapper.find('[data-sec="boundary.relations"]').classes()).toContain('jump-flash')
    const inv = sampleFiles({
      'zz-up.yaml': 'relations:\n  - { id: r8b, from: app.solution, to: infra.player, type: notifies, via: "channel:cb@app.solution" }',
    })
    const ok = await mountPanel('/?sel=e:app.solution->infra.player:notifies', inv)
    expect(ok.wrapper.find('[data-testid="upward-note"]').text()).toContain('控制反转')
    expect(ok.wrapper.find('[data-check="direction"]').exists()).toBe(false)
  })

  it('端口：理解卡先一句用途、说明在端口结构详情之前；出处最底', async () => {
    const files = sampleFiles({
      'zz-if.yaml':
        'interfaces:\n  - { id: if.io, name: IO, owner: app.solution, description: 对外入口。细节, signature: "io(): void", implementedBy: [infra.player] }',
    })
    const { wrapper } = await mountPanel('/?sel=p:if.io', files)
    const body = [...wrapper.find('[data-card="understand"] .card-body').element.children]
    expect(body[0].textContent).toBe('对外入口')
    const purpose = body.findIndex(x => x.getAttribute?.('data-sec') === 'purpose')
    expect(body.findIndex(x => x.getAttribute?.('data-sec') === 'boundary.port')).toBeGreaterThan(purpose)
    const kids = [...wrapper.find('.port-panel').element.children]
    expect(kids[kids.length - 1].classList.contains('src')).toBe(true)
  })

  it('层：理解卡按五问（问题 → 说明 → 成员 · 一句话 → 可依赖的层）；核对一张卡、卡头 = 标签（M7）', async () => {
    // 第二十七轮线 A（ADR-0090 ST-8、03 第六节）：单成员层的旧键 s:<父>/<层> 迁移成 m:<层模块>，不再开层面板
    const single = await mountPanel('/?sel=s:app/top', sampleFiles({ 'intent/strata.yaml': STRATA }))
    expect(single.desk.state.value.selection).toEqual({ kind: 'module', id: 'app.solution' })
    // 层面板只给多成员层（当前版本里报错 stratum.multi-member、声明照旧生效；草图版本里只提醒）
    const MULTI = 'strata:\n  app:\n    - { id: top, name: 入口层, order: 1, asks: 从哪进来？, members: [app.solution, app.fragments] }\n'
    const { wrapper } = await mountPanel('/?sel=s:app/top', sampleFiles({ 'intent/strata.yaml': MULTI }))
    // ADR-0093：汇总卡并入核对卡（多成员层本轮起只在草图里出现）
    expect(cardsOf(wrapper)).toEqual(['understand', 'check'])
    expect(wrapper.find('[data-testid="stratum-members"]').text()).toContain('Solution')
    // 审核 M7：多成员层的核对也是一张卡——范围是成员子树，卡头 = 标签 ⚠k（成员子树的待办按 key 去重）
    const { desk } = await mountPanel('/?sel=s:app/top', sampleFiles({ 'intent/strata.yaml': MULTI }))
    expect(wrapper.find('[data-testid="check-scope"]').text()).toContain('入口层 的成员及其子模块')
    expect(wrapper.find('[data-card="check"]').attributes('data-count')).toBe(String(stratumTodoCount(desk, 'app/top')))
    expect(checkWarnCount(desk)).toBe(stratumTodoCount(desk, 'app/top'))
  })

  it('参与者：理解卡为说明与入口关系，相关资料卡列由它触发的场景；场景：核对卡「证据」一行与「引用」清单，相关资料卡为时序图', async () => {
    const a = await mountPanel('/?sel=a:actor.biz', scenarioFiles())
    expect(cardsOf(a.wrapper)).toEqual(['understand', 'related'])
    expect(a.wrapper.find('[data-card="understand"] [data-sec="boundary.relations"]').exists()).toBe(true)
    // 第二十轮 §6：场景面板住辅助栏步骤节（抽屉在运行视角不渲染）——直接挂场景面板
    const router = createRouter({ history: createMemoryHistory(), routes: [{ path: '/', component: { render: () => null } }] })
    await router.push('/?sc=sc.play')
    const sd = createDeskState(async () => ({ dir: 'model/test', files: scenarioFiles() }))
    sd.attachRouter(router)
    await sd.init()
    const sw = mount(ScenarioPanel, { global: { provide: { [DESK_STATE as symbol]: sd }, plugins: [router] } })
    mounted.push(sw)
    await flushPromises()
    const s = { wrapper: sw }
    // 第二十轮读先方案：场景面板的相关资料卡删除（时序图在辅助栏按场景自动打开）
    expect(cardsOf(s.wrapper)).toEqual(['understand', 'check'])
    await openCheck(s.wrapper)
    expect(s.wrapper.find('[data-check="evidence"]').exists()).toBe(true)
    expect(s.wrapper.find('[data-sec="evidence.refs"] h3').text()).toMatch(/引用\s*\d/)
  })

  it('依赖边：理解卡为文件依赖（结构视角）；核对卡「治理」一行', async () => {
    const source = sourceWith(
      [dep('src/app/s.ts', 'src/framework/extra.ts'), dep('src/framework/extra.ts', 'src/app/s.ts')],
      ['src/app/s.ts', 'src/framework/extra.ts'],
    )
    const { wrapper } = await mountWithSource('/?v=s&sel=d:app->infra', source, [
      ...sampleFiles(),
      {
        path: 'modules/zz-refs.yaml',
        text: `
modules:
  - { id: app.solution.core, parent: app.solution, name: Core, responsibility: x, codeRefs: [src/app/**] }
  - { id: infra.framework.extra, parent: infra.framework, name: Extra, responsibility: x, codeRefs: [src/framework/**] }
`,
      },
    ])
    expect(wrapper.find('[data-card="understand"] [data-sec="boundary.deps"]').exists()).toBe(true)
    await openCheck(wrapper)
    expect(wrapper.find('[data-check="governance"]').exists()).toBe(true)
  })
})

describe('V15b 的纯函数', () => {
  it('orderNotices 过滤零计数并按严重度排序；关系级与边级信号（缺段、向上）归入对应档（波 2 铺开）', () => {
    const n = (key: PanelNotice['key'], count: number): PanelNotice => ({ key, label: key, count, target: 'x', to: 'y' })
    expect(
      orderNotices([n('stale', 2), n('surface', 0), n('violations', 1), n('against', 3), n('undescribed', 1), n('levelCycles', 1), n('cycles', 1)]).map(
        x => x.key,
      ),
    ).toEqual(['violations', 'cycles', 'levelCycles', 'undescribed', 'stale', 'against'])
    // 向上却不是控制反转（K22）与违规同档（违背分层）；缺段（K20）与未证实同档，同档按 label 次序
    expect(orderNotices([n('unconfirmed', 1), n('carrierGap', 2), n('upward', 1), n('stale', 1)]).map(x => x.key)).toEqual([
      'upward',
      'carrierGap',
      'unconfirmed',
      'stale',
    ])
  })

  it('splitSignalCount 与「拆分信号」清单同一口径', () => {
    const s = {
      noFiles: true,
      shared: [{ file: 'a', modules: ['x', 'y'] }],
      children: { noFiles: ['c1'], shared: [{ file: 'b', modules: ['c1', 'c2'] }] },
      noDeps: false,
      undepended: [
        { from: 'a', to: 'b' },
        { from: 'c', to: 'd' },
      ],
    }
    expect(splitSignalCount(s, 3)).toBe(7)
    expect(splitSignalCount(s, 0)).toBe(6)
    expect(splitSignalCount(null, 3)).toBe(0)
  })
})

describe('PC-2、PC-6、PC-10 的纯函数', () => {
  const none = {
    facts: false,
    relations: 0,
    unconfirmed: [],
    undescribed: [],
    violations: [],
    cycles: [],
    against: [],
    surfaceWidth: null,
    surface: [],
    split: [],
  }
  const review = { status: 'unreviewed' as const, inScope: true }

  it('checkSummary：⚠ 与 ✓ 计数，为 0 的一半不写，— 行不计', () => {
    const r = (state: CheckRow['state']): CheckRow => ({ key: state, label: state, state, text: '', items: [] })
    expect(checkSummary([r('bad'), r('hint'), r('ok'), r('none')]).text).toBe('⚠ 2 项要看 · ✓ 1 项正常')
    expect(checkSummary([r('ok'), r('ok')]).text).toBe('✓ 2 项正常')
    expect(checkSummary([r('bad')]).text).toBe('⚠ 1 项要看')
    expect(checkSummary([r('none')]).text).toBe('暂无核对结果')
  })

  it('moduleCheckRows：固定六行；没有代码事实前四行为 —；演化只陈述不判 ⚠；未确认为 —、需复核为 ⚠', () => {
    const rows = moduleCheckRows({ ...none, noFactsReason: '代码事实读取中', evolution: { changes: 5, fixes: 1, heat: 3, days: 180 }, review })
    expect(rows.map(r => r.key)).toEqual(['verify', 'governance', 'surface', 'split', 'evolution', 'review'])
    expect(rows.slice(0, 4).map(r => [r.state, r.text])).toEqual(Array(4).fill(['none', '代码事实读取中']))
    expect(rows[4]).toMatchObject({ state: 'ok', text: '近 180 天修改 5 次 · 缺陷 1 · 热度 3' })
    expect(rows[5]).toMatchObject({ state: 'none', text: '从未确认' })
    const stale = moduleCheckRows({ ...none, evolution: null, review: { status: 'stale', changes: 2, inScope: true } })
    expect(stale[4].state).toBe('none')
    expect(stale[5]).toMatchObject({ state: 'bad', text: '确认已过期 · 2 处改动' })
    expect(stale[5].items[0].target).toBe('review.diff')
  })

  it('moduleCheckRows：有代码事实时按信号归行——证实（未证实 + 未解释）、治理（违规、环为问题级，逆稳定为提示级）、表面与拆分为提示级', () => {
    const item = (text: string) => ({ text })
    const rows = moduleCheckRows({
      ...none,
      facts: true,
      relations: 4,
      unconfirmed: [item('a'), item('b')],
      against: [item('c')],
      surfaceWidth: 3,
      surface: [item('d')],
      evolution: null,
      review: { status: 'reviewed', date: '2026-10-20', inScope: true },
    })
    expect(rows[0]).toMatchObject({ state: 'bad', text: '4 条交互中 2 条未证实' })
    expect(rows[1]).toMatchObject({ state: 'hint', text: '违规 0 · 环 0 · 逆稳定 1' })
    expect(rows[2]).toMatchObject({ state: 'hint', text: 'W 3 · 1 处提示' })
    expect(rows[3]).toMatchObject({ state: 'ok', text: '无' })
    expect(rows[5]).toMatchObject({ state: 'ok', text: '2026-10-20 已确认' })
    const clean = moduleCheckRows({ ...none, facts: true, relations: 3, evolution: null, review })
    expect(clean[0].text).toBe('3 条交互全部被代码证实')
    expect(clean[1]).toMatchObject({ state: 'ok', text: '违规 0 · 环 0' })
  })

  it('rowsFromNotices：信号按行归位，行内按严重度排序；没有信号为 ✓ 或 —', () => {
    const n = (key: PanelNotice['key'], count: number, hint = false): PanelNotice => ({ key, label: key, count, target: `t.${key}`, to: 'x', hint })
    const rows = rowsFromNotices(
      [n('cycles', 1), n('violations', 2), n('stale', 0)],
      [
        { key: 'governance', label: '治理', notices: ['violations', 'cycles'], ok: '没有违规' },
        { key: 'review', label: '确认', notices: ['stale'], none: '未确认' },
        { key: 'split', label: '拆分', notices: ['split'], ok: '无' },
      ],
    )
    expect(rows[0]).toMatchObject({ state: 'bad', text: 'violations 2 · cycles 1' })
    expect(rows[0].items.map(i => i.target)).toEqual(['t.violations', 't.cycles'])
    expect(rows[1]).toMatchObject({ state: 'none', text: '未确认' })
    expect(rows[2]).toMatchObject({ state: 'ok', text: '无' })
    expect(rowsFromNotices([n('split', 1, true)], [{ key: 'split', label: '拆分', notices: ['split'], ok: '无' }])[0].state).toBe('hint')
  })
})
