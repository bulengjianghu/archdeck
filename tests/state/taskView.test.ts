/**
 * 任务视角的视图状态（TV-1、TV-2、TV-7、TV-10，契约 X5）：深链解析与参数保留、head 的代码事实（hasFacts）、打开即定位、信息条的摘要。
 */
import { describe, expect, it } from 'vitest'
import { nextTick } from 'vue'
import { createMemoryHistory, createRouter } from 'vue-router'
import { createDeskState, parseTaskLink, taskQuery, type SourceFetcher, type TaskFetcher } from '../../src/state/useDeskState'
import { createRouterSync } from '../../src/state/sync/router'
import { lensAvailability } from '../../src/state/transition'
import { sketchAnchorTarget, type TaskSourcePayload } from '../../src/model'
import { CODE, DEPS, SRC, files } from '../model/governance/helpers'

const flush = () => new Promise(r => setTimeout(r, 0))
const tick = () => new Promise(r => setTimeout(r, 0))

describe('TV-1 深链解析（X5）', () => {
  const q = { head: 'abc1234', base: 'origin/main', m: 'core.api, core.impl,', sel: 'm:core.api', v: 'c', from: 'gix', back: 'http://gix.local/t/1' }
  it('head 必填；涉及模块逗号分隔、去空；from=gix；back 只收 http(s)', () => {
    expect(parseTaskLink('gix#1', q)).toEqual({
      task: 'gix#1',
      head: 'abc1234',
      base: 'origin/main',
      baseFromHead: false,
      modules: ['core.api', 'core.impl'],
      sketch: null,
      fromGix: true,
      back: 'http://gix.local/t/1',
    })
    expect(parseTaskLink('gix#1', { ...q, head: undefined })).toBeNull()
    expect(parseTaskLink(undefined, q)).toBeNull()
    expect(parseTaskLink('gix#1', { ...q, back: 'javascript:alert(1)' })!.back).toBeNull()
  })
  it('X5「base 尽量给」（44 号裁决）：没带 base 时用 head 的父提交 <head>^，由开发服务器解析成提交号', () => {
    expect(parseTaskLink('gix#1', { ...q, base: undefined })).toMatchObject({ head: 'abc1234', base: 'abc1234^', baseFromHead: true })
    expect(parseTaskLink('gix#1', { ...q, base: '' })).toMatchObject({ base: 'abc1234^', baseFromHead: true })
  })
  it('提交引用不许以 - 开头、不许带 ..（不会被 git 当成选项或区间）', () => {
    expect(parseTaskLink('t', { ...q, head: '--output=/tmp/x' })).toBeNull()
    expect(parseTaskLink('t', { ...q, base: 'a..b' })).toBeNull()
    expect(parseTaskLink('t', { ...q, head: 'HEAD~1' })!.head).toBe('HEAD~1')
  })
  it('TV-9：草图来源按 sketch（GIX 引用）→ sketchFile → sketchYaml 取第一个；sketch 同时带 sketchYaml 时把它作退路（F-1）', () => {
    expect(parseTaskLink('t', { ...q, sketch: 'gix#1/plan/3', sketchYaml: 'sketch: {}' })!.sketch).toEqual({
      kind: 'gix',
      ref: 'gix#1/plan/3',
      fallback: 'sketch: {}',
    })
    expect(parseTaskLink('t', { ...q, sketch: 'gix#1/plan/3', sketchFile: 'a.yaml' })!.sketch).toEqual({ kind: 'gix', ref: 'gix#1/plan/3' })
    expect(parseTaskLink('t', { ...q, sketch: 'gix#1/plan/3' })!.sketch).toEqual({ kind: 'gix', ref: 'gix#1/plan/3' })
    expect(parseTaskLink('t', { ...q, sketchFile: 'a.yaml', sketchYaml: 'x' })!.sketch).toEqual({ kind: 'file', path: 'a.yaml' })
    expect(parseTaskLink('t', { ...q, sketchYaml: 'sketch: {}' })!.sketch).toEqual({ kind: 'inline', yaml: 'sketch: {}' })
  })
  it('要保留的参数只有任务视角自己的键（sel、v 归视图状态）', () => {
    expect(taskQuery({ ...q, level: 'core', sc: 'x' })).toEqual({
      head: 'abc1234',
      base: 'origin/main',
      m: 'core.api, core.impl,',
      from: 'gix',
      back: 'http://gix.local/t/1',
    })
  })
})

describe('TV-1 路由同步保留任务参数', () => {
  async function makeRouter(url: string) {
    const router = createRouter({
      history: createMemoryHistory(),
      routes: [
        { path: '/p/:project', component: { render: () => null } },
        { path: '/p/:project/t/:task', component: { render: () => null } },
      ],
    })
    await router.push(url)
    return router
  }
  it('写地址时带上 preserve，视图状态的整体替换不冲掉 head、base', async () => {
    const router = await makeRouter('/p/demo/t/gix%231?head=h1&base=b1&from=gix')
    const sync = createRouterSync(router, { project: 'demo', task: 'gix#1', preserve: { head: 'h1', base: 'b1', from: 'gix' } }, () => {})
    sync.write({ level: 'core', sel: 'm:core.api' }, 'replace')
    await tick()
    expect(router.currentRoute.value.query).toEqual({ head: 'h1', base: 'b1', from: 'gix', level: 'core', sel: 'm:core.api' })
  })
  it('只响应同一任务路由上的变化：同项目的当前版本路由、别的任务不回写', async () => {
    const router = await makeRouter('/p/demo/t/gix%231?head=h1&base=b1')
    const restored: unknown[] = []
    createRouterSync(router, { project: 'demo', task: 'gix#1', preserve: { head: 'h1', base: 'b1' } }, q => restored.push(q))
    await router.push('/p/demo/t/gix%231?head=h1&base=b1&level=ui')
    expect(restored).toHaveLength(1)
    await router.push('/p/demo?level=core')
    await router.push('/p/demo/t/gix%232?head=h1&base=b1&level=core')
    expect(restored).toHaveLength(1)
  })
})

describe('TV-11 只改 hash 参数（联调 48 A-2）', () => {
  it('同一任务路由上任务参数变了（加 sketchFile）不回写旧参数，由视图按新参数重建', async () => {
    const router = createRouter({ history: createMemoryHistory(), routes: [{ path: '/p/:project/t/:task', component: { render: () => null } }] })
    await router.push('/p/demo/t/gix%231?head=h1&base=b1')
    const restored: unknown[] = []
    const sync = createRouterSync(router, { project: 'demo', task: 'gix#1', preserve: { head: 'h1', base: 'b1' } }, q => restored.push(q))
    await router.push('/p/demo/t/gix%231?head=h1&base=b1&sketchFile=a.yaml&level=ui')
    expect(restored).toHaveLength(0)
    expect(router.currentRoute.value.query).toMatchObject({ sketchFile: 'a.yaml' })
    sync.stop()
    // 新参数解析出新的任务视角
    expect(parseTaskLink('gix#1', router.currentRoute.value.query)?.sketch).toEqual({ kind: 'file', path: 'a.yaml' })
    expect(taskQuery(router.currentRoute.value.query)).toEqual({ head: 'h1', base: 'b1', sketchFile: 'a.yaml' })
  })
})

describe('TV-1、TV-2、TV-7、TV-10 任务视角的 DeskState', () => {
  const tree: SourceFetcher = {
    tree: async () => ({ status: 'local', root: '/repo', files: SRC, packages: {} }),
    file: async () => null,
    exports: async () => [],
    facts: async () => ({ deps: CODE, baseline: null, ledger: [] }),
  }
  const baseDeps = DEPS.filter(d => !(d.from === 'src/core/impl/i.ts' && d.to === 'src/ui/view/a.ts'))
  const payload: TaskSourcePayload = {
    base: { ref: 'b1', commit: 'b'.repeat(40), files: SRC, packages: {}, deps: { ...CODE, deps: baseDeps } },
    head: { ref: 'h1', commit: 'h'.repeat(40) },
    changed: [{ file: 'src/core/impl/i.ts', added: 1, removed: 0 }],
  }
  const SKETCH = `
sketch:
  id: t
  mount: core
  modules:
    - { id: core.impl, name: Impl, designNote: 要改 }
    - { id: core.api, name: Api }
    - { id: core.util, name: Util }
  relations:
    - { id: rel.t.api-util, from: core.api, to: core.util, type: queries }
`
  const fetcher = (over: Partial<TaskFetcher> = {}): TaskFetcher => ({ source: async () => payload, sketch: async () => SKETCH, ...over })

  async function setup(url: string, f = fetcher()) {
    const router = createRouter({ history: createMemoryHistory(), routes: [{ path: '/p/:project/t/:task', component: { render: () => null } }] })
    await router.push(url)
    const query = router.currentRoute.value.query as Record<string, string>
    const link = parseTaskLink(router.currentRoute.value.params.task as string, query)!
    const desk = createDeskState(async () => ({ dir: 'model/t', files: files() }), {
      project: 't',
      task: link.task,
      preserve: taskQuery(query),
      taskView: { link, fetcher: f },
      source: tree,
    })
    desk.attachRouter(router)
    await desk.init()
    await flush()
    await flush()
    await nextTick()
    return { desk, router }
  }

  it('head 的代码事实就是本视图的事实：hasFacts 为真，对照、事实可用；三态缺省停在主张', async () => {
    const { desk } = await setup('/p/t/t/gix%231?head=h1&base=b1&sketchFile=s.yaml')
    expect(desk.facts.status.value).toBe('ready')
    expect(desk.facts.report.value).not.toBeNull()
    expect(desk.lens.value).toBe('claim')
    const avail = lensAvailability(desk.state.value, desk.facts.status.value !== 'design')
    expect(avail.contrast).toBeNull()
    expect(avail.fact).toBeNull()
  })

  it('TV-2：没指定层次时定位到涉及模块的公共父层，地址保留任务参数；指定了层次照地址', async () => {
    const { desk, router } = await setup('/p/t/t/gix%231?head=h1&base=b1&m=core.api,core.impl&from=gix')
    expect(desk.levelId.value).toBe('core')
    await tick()
    expect(router.currentRoute.value.query).toMatchObject({ head: 'h1', base: 'b1', m: 'core.api,core.impl', from: 'gix', level: 'core' })
    const pinned = await setup('/p/t/t/gix%231?head=h1&base=b1&m=core.api&level=ui')
    expect(pinned.desk.levelId.value).toBe('ui')
  })

  it('TV-7、TV-10：信息条摘要——约定 / 实际、偏离、架构检查；画布节点标记', async () => {
    const { desk } = await setup('/p/t/t/gix%231?head=h1&base=b1&m=core.impl&sketchFile=s.yaml&back=http://gix/x')
    const s = desk.task!.summary.value
    expect(s).toMatchObject({ task: 'gix#1', status: 'ready', hasSketch: true, verdict: 'red', back: 'http://gix/x', base: 'b'.repeat(40) })
    // 越层的那条同时是新增违规与新增的未描述依赖（X3 两类）
    // SK-6：越层的那条新依赖同时是约定外的连线
    expect(s.counts).toEqual({ agreed: 3, actual: 1, deviations: 2, violations: 2 })
    expect(desk.task!.nodeMarks.value.get('core.impl')).toMatchObject({ agreed: true, files: 1, tone: 'violation' })
    expect(desk.task!.nodeMarks.value.get('core.api')).toMatchObject({ tone: 'deviation' })
  })

  it('取不到源码或草图时说明原因；没有约定时不核偏离', async () => {
    const { desk } = await setup(
      '/p/t/t/gix%231?head=h1&base=b1&sketch=gix%231%2Fplan%2F2',
      fetcher({ sketch: async () => Promise.reject(new Error('GIX 草图接口（契约 X7）还没接通')) }),
    )
    const s = desk.task!.summary.value
    expect(s.hasSketch).toBe(false)
    expect(s.errors).toEqual(['GIX 草图接口（契约 X7）还没接通'])
    expect(s.status).toBe('ready')
    const broken = await setup('/p/t/t/gix%231?head=h1&base=b1', fetcher({ source: async () => Promise.reject(new Error('解析不到提交「b1」')) }))
    expect(broken.desk.task!.summary.value.status).toBe('error')
    expect(broken.desk.task!.summary.value.errors[0]).toContain('解析不到提交「b1」')
  })

  it('TV-9（F-1）：sketch 引用取不到（X7 没接通）时退回深链一并带来的 sketchYaml', async () => {
    const { desk } = await setup(
      `/p/t/t/gix%231?head=h1&base=b1&sketch=gix%231%2Fplan%2F2&sketchYaml=${encodeURIComponent(SKETCH)}`,
      fetcher({ sketch: async () => Promise.reject(new Error('GIX 草图接口（契约 X7）还没接通')) }),
    )
    const s = desk.task!.summary.value
    expect(s.hasSketch).toBe(true)
    expect(s.errors).toEqual([])
  })

  it('A-3（联调 54）：同一页只改 sel 成草图实体（不重建视图）也按 TV-12 认出来', async () => {
    const { desk, router } = await setup('/p/t/t/gix%231?head=h1&base=b1&sketchFile=s.yaml')
    expect(desk.state.value.selection).toBeNull()
    await router.push('/p/t/t/gix%231?head=h1&base=b1&sketchFile=s.yaml&sel=r:rel.t.api-util')
    await flush()
    await nextTick()
    const sketch = desk.task!.sketch.value!.sketch!
    const want = sketchAnchorTarget(desk.index.value!, sketch, 'r:rel.t.api-util')
    expect(want).not.toBeNull()
    expect(desk.state.value.selection).toEqual(want)
  })

  it('不是从深链进来时没有任务视角', async () => {
    const router = createRouter({ history: createMemoryHistory(), routes: [{ path: '/', component: { render: () => null } }] })
    await router.push('/')
    const desk = createDeskState(async () => ({ dir: 'model/t', files: files() }), { source: tree })
    desk.attachRouter(router)
    await desk.init()
    expect(desk.task).toBeNull()
  })
})
