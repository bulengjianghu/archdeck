// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { createMemoryHistory, createRouter } from 'vue-router'
import Panel from '../../src/components/panel/Panel.vue'
import RunSection from '../../src/components/panel/RunSection.vue'
import StepPanel from '../../src/components/panel/StepPanel.vue'
import ScenarioPanel from '../../src/components/panel/ScenarioPanel.vue'
import ModulePanel from '../../src/components/panel/ModulePanel.vue'
import { PANEL_PART } from '../../src/components/shared/panelPart'
import { createDeskState, type SourceFetcher } from '../../src/state/useDeskState'
import { DESK_STATE } from '../../src/state/inject'
import type { FileDep } from '../../src/model'
import { sampleFiles, scenarioFiles } from '../fixtures/sample'

/** 第二十轮读先方案：（第二十二轮 LY-13）理解卡住「描述」标签（ModulePanel 的描述部分），内容断言挂在这里 */
async function mountDoc(moduleId: string, url = '/', files = sampleFiles()) {
  const router = createRouter({ history: createMemoryHistory(), routes: [{ path: '/', component: { render: () => null } }] })
  await router.push(url)
  const desk = createDeskState(async () => ({ dir: 'model/test', files }))
  desk.attachRouter(router)
  await desk.init()
  const wrapper = mount(ModulePanel, {
    props: { id: moduleId },
    global: { provide: { [DESK_STATE as symbol]: desk, [PANEL_PART as symbol]: 'description' }, plugins: [router] },
  })
  await flushPromises()
  return { wrapper, desk }
}

async function mountPanel(url = '/', files = sampleFiles()) {
  const router = createRouter({ history: createMemoryHistory(), routes: [{ path: '/', component: { render: () => null } }] })
  await router.push(url)
  const desk = createDeskState(async () => ({ dir: 'model/test', files }))
  desk.attachRouter(router)
  await desk.init()
  const wrapper = mount(Panel, { global: { provide: { [DESK_STATE as symbol]: desk, panelUnfold: { value: true } }, plugins: [router] } })
  await flushPromises()
  return { wrapper, desk }
}

describe('属性面板', () => {
  it('根层无选中：显示系统、生成来源、规模（PC-14：系统的描述同模块四块，做什么是 system.description）', async () => {
    const { wrapper } = await mountPanel()
    const text = wrapper.text()
    expect(text).toContain('Demo')
    expect(text).toContain('abc123')
    expect(wrapper.find('[data-card="what"]').exists()).toBe(true)
    expect(wrapper.find('[data-card="split"]').exists()).toBe(true)
    expect(wrapper.find('[data-card="check"]').exists()).toBe(true)
  })

  it('描述 · 选中层模块：做什么一句话、怎么分（原文折叠）、在别处看的边界一行；没有「可依赖」「层的问题与包含」独立节（PC-14–PC-18）', async () => {
    const { wrapper } = await mountDoc('infra', '/?sel=m:infra')
    expect(wrapper.find('[data-testid="summary"]').exists()).toBe(true)
    const split = wrapper.find('[data-sec="split"]')
    expect(split.find('[data-testid="split-original"]').text()).toContain('机制与副作用')
    expect(wrapper.text()).not.toContain('抽象原则')
    expect(wrapper.find('[data-testid="layer-deps"]').exists()).toBe(false)
    expect(wrapper.find('[data-else="boundary"]').text()).toContain('可依赖 Application')
  })

  it('描述 · 选中模块：职责；名称不在描述里（只在主语条，LY-7、LY-13b）；对外表面与协作不在描述里（输入输出里看，PC-18）', async () => {
    const { wrapper } = await mountDoc('infra.framework.sm', '/?level=infra.framework&sel=m:infra.framework.sm')
    expect(wrapper.find('.id-card h2').exists()).toBe(false)
    expect(wrapper.text()).toContain('状态机')
    expect(wrapper.find('[data-sec="surface"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="collab-fold"]').exists()).toBe(false)
    expect(wrapper.find('[data-else="collab"]').text()).toMatch(/协作：入 \d+ · 出 \d+/)
  })

  it('选中关系：端点、类型、五个维度、经由接口、交换的数据结构', async () => {
    const { wrapper } = await mountPanel('/?level=infra.framework&sel=r:r6')
    const text = wrapper.text()
    expect(text).toContain('StateMachine')
    expect(text).toContain('Pipeline')
    expect(text).toContain('未分类')
    // ADR-0022：控制流、知识（没有代码事实时不判定）、语义、同步性、平面各一行
    expect(wrapper.findAll('.dims dt').map(d => d.text())).toEqual(['控制流', '知识', '语义', '同步性', '平面'])
    expect(text).toContain('StateMachine → Pipeline')
    expect(text).toContain('不判定：没有代码事实')
    expect(text).toContain('未分类：按三问定为查询或委托')
    expect(text).toContain('控制面')
    expect(text).toContain('未指定')
    expect(text).toContain('Command')
  })

  it('选中聚合边：列出原始关系，点击跳到关系所在层次', async () => {
    const { wrapper, desk } = await mountPanel('/?level=infra&sel=e:infra.framework->infra.mus:streams')
    expect(wrapper.text()).toContain('聚合边')
    expect(wrapper.text()).toContain('Pipeline → MUs')
    await wrapper.find('.rel-row .link').trigger('click')
    expect(desk.levelId.value).toBe('infra')
    expect(desk.selection.value).toEqual({ kind: 'relation', id: 'r4' })
  })

  it('V13：选中关系时头部之后第一节是「说明」，没写说明的显示「未写说明」；聚合边面板每条原始关系下显示说明首句', async () => {
    const long = `管线把媒体单元推给 MUs。${'长'.repeat(80)}`
    const files = sampleFiles({
      'z.yaml': `relations:\n  - { id: rd, from: infra.framework.sm, to: infra.mus, type: streams, description: '${long}' }\n  - { id: rl, from: infra.framework.pipeline, to: infra.mus, type: streams, description: '${'短'.repeat(70)}' }\n`,
    })
    const withDesc = (await mountPanel('/?level=infra.framework&sel=r:rd', files)).wrapper
    // PC-10：理解卡先给目的（没写 purpose 时为说明首句截断、标待提炼），其后第一节是「说明」
    const card = withDesc.find('[data-card="understand"] .card-body')
    expect(card.find('[data-testid="purpose"]').text()).toContain('待提炼')
    const first = card.find('.section')
    expect(first.classes()).toContain('summary')
    expect(first.text()).toContain('管线把媒体单元推给 MUs。')
    const without = (await mountPanel('/?level=infra.framework&sel=r:r6', files)).wrapper
    expect(without.find('.no-summary').text()).toBe('未写说明')
    // 聚合边：说明首句到第一个句号；没写说明的一条不显示；超过 60 字截断加「…」
    const agg = (await mountPanel('/?level=infra&sel=e:infra.framework->infra.mus:streams', files)).wrapper
    const rows = agg.findAll('.rel-row')
    const summaries = agg.findAll('.rel-row .summary')
    const summary = (id: string) => summaries.find(x => x.attributes('title')!.startsWith(id === 'rd' ? '管线' : '短'))
    expect(rows).toHaveLength(3)
    expect(summaries).toHaveLength(2)
    expect(summary('rd')!.text()).toBe('管线把媒体单元推给 MUs。')
    expect(summary('rd')!.attributes('title')).toBe(long)
    expect(summary('rl')!.text()).toBe(`${'短'.repeat(60)}…`)
  })
})

/** 第二十轮 §4：运行视角的步骤 / 场景面板住辅助栏步骤节（Panel 在运行视角不再渲染它们）——直接挂面板组件测 */
async function mountRun(comp: unknown, url: string, files = scenarioFiles()) {
  const router = createRouter({ history: createMemoryHistory(), routes: [{ path: '/', component: { render: () => null } }] })
  await router.push(url)
  const desk = createDeskState(async () => ({ dir: 'model/test', files }))
  desk.attachRouter(router)
  await desk.init()
  await flushPromises()
  const wrapper = mount(comp as never, { global: { provide: { [DESK_STATE as symbol]: desk, panelUnfold: { value: true } }, plugins: [router] } })
  await flushPromises()
  return { wrapper: wrapper as never, desk }
}

describe('属性面板 · 运行视角', () => {
  it('参与者：入口关系与由它触发的场景，可打开场景', async () => {
    const { wrapper, desk } = await mountPanel('/?sel=a:actor.biz', scenarioFiles())
    expect(wrapper.text()).toContain('入口关系')
    expect(wrapper.text()).toContain('→ Player')
    await wrapper.findAll('[data-testid="related"] [data-doc="scenario"]')[0].trigger('click')
    expect(desk.playback.value?.scenarioId).toBe('sc.play')
  })

  it('选中场景（停在开头）时显示场景（触发者、所在层次、引用；步骤目录在导航树），选中步骤时显示步骤', async () => {
    const { wrapper: stepW, desk } = (await mountRun(StepPanel, '/?sc=sc.play&step=sc.play%23update&alt=0')) as never as {
      wrapper: { text: () => string }
      desk: { closeScenario: () => void; openScenario: (id: string) => void }
    }
    const text = stepW.text()
    expect(text).toContain('选中的步骤')
    expect(text).toContain('StateMachine → Pipeline')
    expect(text).toContain('推断')
    expect(text).toContain('分支 [需要改图]')
    desk.closeScenario()
    desk.openScenario('sc.play')
    await flushPromises()
    const scW = (await mountRun(ScenarioPanel, '/?sc=sc.play')).wrapper as never as { text: () => string }
    const s = scW.text()
    expect(s).not.toContain('步骤目录')
    expect(s).toContain('业务方')
    expect(s).toContain('引用了')
  })

  it('运行视角选中模块：运行信息（V6）由 RunSection 呈现（新家 = 右栏步骤节，round20/01 §6）', async () => {
    const router = createRouter({ history: createMemoryHistory(), routes: [{ path: '/', component: { render: () => null } }] })
    await router.push('/?sc=sc.play&step=sc.play%23done&alt=0&sel=m:infra.framework.sm&level=infra.framework')
    const desk = createDeskState(async () => ({ dir: 'model/test', files: scenarioFiles() }))
    desk.attachRouter(router)
    await desk.init()
    await flushPromises()
    const wrapper = mount(RunSection, { global: { provide: { [DESK_STATE as symbol]: desk }, plugins: [router] } })
    await flushPromises()
    const text = wrapper.text()
    expect(text).toContain('在「播放」中')
    expect(text).toContain('离进度最近')
  })

  it('LY-6、LY-16（第二十二轮波 4）：回放中选中步骤 / 场景，同一个面板分派给出步骤 / 场景面板，没有运行视角的特化说明', async () => {
    for (const url of ['/?sc=sc.play&step=sc.play%23update&alt=0', '/?sc=sc.play']) {
      const router = createRouter({ history: createMemoryHistory(), routes: [{ path: '/', component: { render: () => null } }] })
      await router.push(url)
      const desk = createDeskState(async () => ({ dir: 'model/test', files: scenarioFiles() }))
      desk.attachRouter(router)
      await desk.init()
      await flushPromises()
      const wrapper = mount(Panel, { global: { provide: { [DESK_STATE as symbol]: desk }, plugins: [router] } })
      await flushPromises()
      expect(wrapper.find('[data-testid="props-run-note"]').exists()).toBe(false)
      expect(wrapper.find(url.includes('step=') ? '.step-panel' : '.scenario-panel').exists()).toBe(true)
    }
  })
})

describe('P15：经由上层关系', () => {
  it('步骤面板注明对应关系建在上层，「定位到这条关系」跳到该关系所在层次并选中它', async () => {
    const files = scenarioFiles({
      'upper.yaml': 'relations: [{ id: r9, from: app.solution, to: infra.framework, type: calls }]',
      'scenarios/x.yaml': 'scenario: { id: sc.v, name: V, steps: [{ call: { id: a, from: app.solution, to: infra.framework.pipeline, label: swap } }] }',
    })
    const { wrapper, desk } = (await mountRun(StepPanel, '/?level=infra.framework&sc=sc.v&step=sc.v%23a', files)) as never as Awaited<
      ReturnType<typeof mountPanel>
    >
    const text = wrapper.text()
    expect(text).toContain('（经由上层关系）')
    expect(text).toContain('对应关系建在上层：Solution → Framework')
    const btn = wrapper.findAll('button').find(b => b.text() === '定位到这条关系')!
    await btn.trigger('click')
    await flushPromises()
    expect(desk.selected.value).toEqual({ kind: 'relation', id: 'r9' })
    expect(desk.levelId.value).not.toBe('infra.framework')
  })

  it('未绑定关系的步骤仍为「交互中未建模」（附录 B 改名），不显示上层关系', async () => {
    const files = scenarioFiles({ 'scenarios/x.yaml': 'scenario: { id: sc.u, name: U, steps: [{ call: { id: a, from: infra.mus, to: app.fragments } }] }' })
    const { wrapper } = (await mountRun(StepPanel, '/?level=infra&sc=sc.u&step=sc.u%23a', files)) as never as Awaited<ReturnType<typeof mountPanel>>
    expect(wrapper.text()).toContain('（交互中未建模）')
    expect(wrapper.text()).not.toContain('结构中未建模')
    expect(wrapper.text()).not.toContain('对应关系建在上层')
  })
})

describe('D-5、F7：步骤的输出', () => {
  it('stepOutput：异步调用写了显式返回时为配对（同 call），没写时为异步', async () => {
    const { stepOutput } = await import('../../src/components/panel/runText')
    const f = (id: string, kind: 'call' | 'async' | 'return') => ({ id, kind, from: 'a', to: 'b' }) as never
    const frames = new Map([
      ['a1', f('a1', 'async')],
      ['r1', f('r1', 'return')],
      ['a2', f('a2', 'async')],
    ])
    const pairs = new Map([
      ['a1', 'r1'],
      ['r1', 'a1'],
    ])
    expect(stepOutput(frames.get('a1')!, pairs, frames)).toMatchObject({ kind: 'pair', frame: { id: 'r1' } })
    expect(stepOutput(frames.get('r1')!, pairs, frames)).toMatchObject({ kind: 'reply', frame: { id: 'a1' } })
    expect(stepOutput(frames.get('a2')!, pairs, frames)).toEqual({ kind: 'async' })
  })
})

describe('D-5：步骤的输入', () => {
  it('signatureLine：按标签开头的调用名在接口签名中找到对应的一行或一段', async () => {
    const { signatureLine } = await import('../../src/components/panel/runText')
    const sig = 'dispatch(action: ViewAction): void\nopenScenario(id: string): void · closeScenario(): void   // 场景\nseek(frameId: string | null): void'
    expect(signatureLine(sig, 'openScenario(id)')).toBe('openScenario(id: string): void')
    expect(signatureLine(sig, 'closeScenario：退出')).toBe('closeScenario(): void')
    expect(signatureLine(sig, 'seek')).toBe('seek(frameId: string | null): void')
    expect(signatureLine(sig, '点「运行」')).toBeNull()
    expect(signatureLine(sig, 'open(x)')).toBeNull()
  })

  it('S14：步骤没写的接口取自对应关系，面板标「取自关系」并给出签名行', async () => {
    const files = scenarioFiles({
      'scenarios/inh.yaml':
        'scenario: { id: sc.inh, name: I, steps: [{ call: { id: a, from: infra.framework.sm, to: app.solution, label: "sendCommand(cmd)" } }] }',
    })
    const { wrapper } = (await mountRun(StepPanel, '/?sc=sc.inh&step=sc.inh%23a', files)) as never as Awaited<ReturnType<typeof mountPanel>>
    expect(wrapper.find('.call').text()).toBe('sendCommand(cmd: Command): Result')
    expect(wrapper.text()).toContain('取自关系')
  })
})

describe('GV-9、Y5：本层环可解释', () => {
  const REFS = `
modules:
  - { id: app.solution.core, parent: app.solution, name: Core, responsibility: x, codeRefs: [src/app/**] }
  - { id: infra.framework.extra, parent: infra.framework, name: Extra, responsibility: x, codeRefs: [src/framework/**] }
`
  const dep = (from: string, to: string): FileDep => ({ from, to, via: to, kind: 'value', line: 7 })
  const source: SourceFetcher = {
    tree: async () => ({ status: 'local', root: '/repo', files: ['src/app/s.ts', 'src/framework/extra.ts'], packages: {} }),
    file: async () => null,
    exports: async () => [],
    facts: async () => ({
      deps: { deps: [dep('src/app/s.ts', 'src/framework/extra.ts'), dep('src/framework/extra.ts', 'src/app/s.ts')], external: {}, parsed: 2 },
      baseline: null,
      ledger: [],
    }),
  }

  it('选中带环编号的节点：架构治理列出环内节点与本层依赖，展开见模块依赖与文件证据，单击选中对应的边或代码依赖', async () => {
    const router = createRouter({ history: createMemoryHistory(), routes: [{ path: '/', component: { render: () => null } }] })
    await router.push('/?sel=m:app')
    const desk = createDeskState(async () => ({ dir: 'model/test', files: [...scenarioFiles(), { path: 'modules/zz-refs.yaml', text: REFS }] }), { source })
    desk.attachRouter(router)
    await desk.init()
    await flushPromises()
    desk.setLens('contrast')
    const wrapper = mount(Panel, { global: { provide: { [DESK_STATE as symbol]: desk, panelUnfold: { value: true } }, plugins: [router] } })
    await flushPromises()
    // PC-8：「架构治理」是核对卡的清单（panelUnfold 展开全部）
    const block = wrapper.find('.level-cycle')
    expect(block.text()).toMatch(/所在的本层环 ↻\d/)
    expect(block.text()).toContain('Application')
    expect(block.text()).toContain('Infrastructure')
    const rows = block.findAll('details')
    expect(rows).toHaveLength(2)
    // IA-20（W6）：文件:行不再行内展开，行内一行摘要 +「依据 ›」
    expect(block.find('[data-evidence^="d:"]').exists()).toBe(true)
    const back = rows.find(r => r.find('summary').text().startsWith('Infrastructure'))!
    const e = desk.facts.selectedCycle.value!.edges.find(x => x.fromModule === 'infra')!
    await back.find('summary button').trigger('click')
    await flushPromises()
    expect(desk.selection.value).toEqual(e.edgeId ? { kind: 'edge', id: e.edgeId } : { kind: 'dep', id: 'infra->app' })
  })

  it('ADR-0059 → ADR-0093：系统的核对一张卡——违规与环是「待修」条目（返工清单同一句，基线状态写在句首）；清单折叠带计数仍在「证据与清单」里', async () => {
    const open = async (baseline: { createdAt: string; violations: string[]; cyclicity: { modules: number; files: number } } | null) => {
      const router = createRouter({ history: createMemoryHistory(), routes: [{ path: '/', component: { render: () => null } }] })
      await router.push('/')
      const desk = createDeskState(async () => ({ dir: 'model/test', files: [...scenarioFiles(), { path: 'modules/zz-refs.yaml', text: REFS }] }), {
        source: { ...source, facts: async () => ({ ...(await source.facts!())!, baseline }) },
      })
      desk.attachRouter(router)
      await desk.init()
      await flushPromises()
      const wrapper = mount(Panel, { global: { provide: { [DESK_STATE as symbol]: desk, panelUnfold: { value: true } }, plugins: [router] } })
      await flushPromises()
      const fix = wrapper.findAll('[data-group="fix"] [data-todo]')
      return { wrapper, desk, fix }
    }
    const none = await open(null)
    const v = none.fix.filter(x => x.attributes('data-todo') === 'violation')
    expect(v).toHaveLength(1)
    // E4：人话结论
    expect(v[0].find('.title').text()).toMatch(/^违反规则：/)
    expect(none.wrapper.find('[data-testid="check-head"]').text()).toBe(`⚠ ${none.desk.todo.project.value!.count} 件未通过`)
    const based = await open({ createdAt: 't', violations: [], cyclicity: { modules: 9, files: 0 } })
    expect(
      based.fix
        .find(x => x.attributes('data-todo') === 'violation')!
        .find('.title')
        .text(),
    ).toMatch(/^违反规则（新增）：/)
    // 清单折叠带计数：违规、模块环各一节（panelUnfold 下全展开，标题仍带计数）
    expect(based.wrapper.find('[data-sec="governance.violations"] h3').text()).toMatch(/^违规\s*1$/)
    expect(based.wrapper.find('[data-sec="governance.cycles"] h3').text()).toMatch(/^模块环\s*1$/)
  })

  it('ADR-0059：系统核对卡没有「架构治理」摘要节与讲解段；库存数（文件依赖、模块依赖、端口、子类、组装、外部依赖）在「规模与来源」；拦截记录折叠带计数；确认只有一行', async () => {
    const router = createRouter({ history: createMemoryHistory(), routes: [{ path: '/', component: { render: () => null } }] })
    await router.push('/')
    const desk = createDeskState(async () => ({ dir: 'model/test', files: [...scenarioFiles(), { path: 'modules/zz-refs.yaml', text: REFS }] }), {
      source: {
        ...source,
        facts: async () => ({
          deps: {
            deps: [{ from: 'src/app/s.ts', to: 'src/framework/extra.ts', via: 'src/framework/extra.ts', kind: 'value', line: 7 }],
            external: { vue: 12, yaml: 3 },
            parsed: 2,
          },
          baseline: null,
          ledger: [
            { at: 't1', tool: 'check_dependency', client: 'cli', from: 'a', to: 'b', verdict: 'denied', rules: ['layer'], cycle: false },
            { at: 't2', tool: 'rescan', client: 'cli', violations: 1, newViolations: 0, cyclicity: { modules: 2, files: 0 } },
          ],
        }),
      },
    })
    desk.attachRouter(router)
    await desk.init()
    await flushPromises()
    const wrapper = mount(Panel, { global: { provide: { [DESK_STATE as symbol]: desk, panelUnfold: { value: true } }, plugins: [router] } })
    await flushPromises()
    const text = wrapper.text()
    for (const s of ['架构治理', '图上缺省叠加代码事实', '草图是架构师的意图', '见 npm run arch']) expect(text).not.toContain(s)
    expect(wrapper.find('.grp-head').exists()).toBe(false)
    // 库存数在「规模与来源」
    const scale = wrapper.find('[data-testid="facts-scale"]')
    const kv = Object.fromEntries(scale.findAll('dt').map((dt, i) => [dt.text(), scale.findAll('dd')[i]!.text()]))
    expect(kv['文件依赖']).toBe('1')
    expect(kv['模块依赖']).toBe('1')
    expect(kv['外部依赖']).toBe('vue 12yaml 3')
    expect(Object.keys(kv)).toEqual(['文件依赖', '模块依赖', '端口', '子类', '组装', '外部依赖'])
    // 拦截记录折叠带计数（写前判定次数）
    expect(wrapper.find('[data-sec="ledger"] h3').text()).toMatch(/拦截记录（agent 接口）\s*1/)
    // 确认至多一行（ADR-0093：确认行通过时折进「其余 n 项正常」，需复核的是待确认条目）
    expect((text.match(/核心模块已确认/g) ?? []).length).toBeLessThanOrEqual(1)
  })
})

describe('K6：关系面板的未证实分档', () => {
  const REFS = `
modules:
  - { id: infra.framework.sm.impl, parent: infra.framework.sm, name: SmImpl, responsibility: x, codeRefs: [src/sm/**] }
  - { id: infra.framework.pipeline.impl, parent: infra.framework.pipeline, name: PipeImpl, responsibility: x, codeRefs: [src/pipe/**] }
`
  async function relationPanel(deps: FileDep[], extra = '', rel = 'r6') {
    const source: SourceFetcher = {
      tree: async () => ({ status: 'local', root: '/repo', files: ['src/sm/a.ts', 'src/pipe/b.ts'], packages: {} }),
      file: async () => null,
      exports: async () => [],
      facts: async () => ({ deps: { deps, external: {}, parsed: 2 }, baseline: null, ledger: [] }),
    }
    const router = createRouter({ history: createMemoryHistory(), routes: [{ path: '/', component: { render: () => null } }] })
    await router.push(`/?level=infra.framework&sel=r:${rel}`)
    const desk = createDeskState(async () => ({ dir: 'model/test', files: [...sampleFiles(), { path: 'modules/zz-refs.yaml', text: REFS + extra }] }), {
      source,
    })
    desk.attachRouter(router)
    await desk.init()
    await flushPromises()
    const wrapper = mount(Panel, { global: { provide: { [DESK_STATE as symbol]: desk, panelUnfold: { value: true } }, plugins: [router] } })
    await flushPromises()
    return wrapper.text()
  }

  it('运行时关系两端之间没有任何依赖：标红，提示按代码修正描述', async () => {
    const text = await relationPanel([])
    expect(text).toContain('两端之间在代码里没有任何依赖')
  })

  it('K5b：写了 via 的关系：面板标「不判定：经 HTTP」，头部有「经 HTTP」标记', async () => {
    const text = await relationPanel([], 'relations:\n  - { id: r9, from: infra.framework.sm, to: infra.framework.pipeline, type: calls, via: http }\n', 'r9')
    expect(text).toContain('不判定：经 HTTP')
    expect(text).not.toContain('未证实')
  })

  it('运行时关系只有反向依赖：只标注「可能经端口或注入」', async () => {
    const text = await relationPanel([{ from: 'src/pipe/b.ts', to: 'src/sm/a.ts', via: 'src/sm/a.ts', kind: 'type', line: 1 }])
    expect(text).toContain('可能经端口或注入')
    expect(text).not.toContain('没有任何依赖')
  })
})
