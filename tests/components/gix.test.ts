// @vitest-environment jsdom
/**
 * 第二十八轮（PO-1、PO-8，ADR-0098）：界面不再出现 GIX；核对卡上 own / baseline 是认可类，先预览、二次确认。
 * todoRoute、designLead 这两个纯函数仍在（GIX 拆分线删），这里留着它们的测试直到删除。
 */
import { afterEach, describe, expect, it } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { createMemoryHistory, createRouter } from 'vue-router'
import Panel from '../../src/components/panel/Panel.vue'
import CanvasTitle from '../../src/components/CanvasTitle.vue'
import GovernanceConfirm from '../../src/components/panel/GovernanceConfirm.vue'
import { NO_WRITER } from '../../src/state/sync/writer'
import type { ModelWriter } from '../../src/state/useDeskState'
import { createDeskState } from '../../src/state/useDeskState'
import { DESK_STATE } from '../../src/state/inject'
import { resetGixLinks } from '../../src/state/sync/gix'
import { todoRoute } from '../../src/state/desk/browse/todoRoutes'
import { sampleFiles } from '../fixtures/sample'
import type { FileDep } from '../../src/model'

const mounted: VueWrapper[] = []
afterEach(() => {
  for (const w of mounted.splice(0)) w.unmount()
  resetGixLinks()
})

const REFS = `
modules:
  - { id: app.solution.core, parent: app.solution, name: Core, responsibility: x, codeRefs: [src/app/**] }
  - { id: infra.framework.extra, parent: infra.framework, name: Extra, responsibility: x, codeRefs: [src/framework/**] }
`
const REVIEWED = `reviewed:\n  - { module: infra, at: '2026-10-20', hash: stale, source: manual }\n`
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

async function open(url: string, Comp: typeof Panel | typeof CanvasTitle = Panel) {
  const router = createRouter({ history: createMemoryHistory(), routes: [{ path: '/', component: { render: () => null } }] })
  await router.push(url)
  const desk = createDeskState(
    async () => ({ dir: 'model/test', files: [...sampleFiles({ 'modules/zz-refs.yaml': REFS }), { path: 'reviewed.yaml', text: REVIEWED }] }),
    { source, project: 'test' },
  )
  desk.attachRouter(router)
  await desk.init()
  await flushPromises()
  const wrapper = mount(Comp, { global: { provide: { [DESK_STATE as symbol]: desk }, plugins: [router] } })
  mounted.push(wrapper)
  await flushPromises()
  return { wrapper, desk }
}

describe('PO-1（第二十八轮）：画布与核对卡不出现 GIX', () => {
  it('画布左上角没有 GIX 角标；核对卡卡顶只写范围，条目没有「交给 GIX」与去向', async () => {
    const t = await open('/', CanvasTitle)
    expect(t.wrapper.find('[data-gix-pill]').exists()).toBe(false)
    const { wrapper } = await open('/?sel=m:infra')
    expect(wrapper.find('[data-testid="check-scope"]').text()).not.toContain('GIX')
    expect(wrapper.find('[data-testid="check-to-gix"]').exists()).toBe(false)
    expect(wrapper.text()).not.toContain('GIX')
  })
})

describe('PO-8（H20）：own / baseline 在核对卡上认可——先预览、确认带 expect、二次确认显示等价命令', () => {
  const ownedIssues = [
    { severity: 'error' as const, code: 'owned.changed', message: '人拥有的文件「intent/roles.yaml」和登记时不一样了', file: 'intent/roles.yaml' },
  ]
  async function openOwned(writer: Partial<ModelWriter>) {
    const router = createRouter({ history: createMemoryHistory(), routes: [{ path: '/', component: { render: () => null } }] })
    await router.push('/')
    const desk = createDeskState(async () => ({ dir: 'model/test', files: sampleFiles(), ownedIssues }), {
      source,
      project: 'test',
      writer: { ...NO_WRITER, ...writer },
    })
    desk.attachRouter(router)
    await desk.init()
    await flushPromises()
    const global = { provide: { [DESK_STATE as symbol]: desk }, plugins: [router] }
    const panel = mount(Panel, { global })
    const dialog = mount(GovernanceConfirm, { global })
    mounted.push(panel, dialog)
    await flushPromises()
    return { desk, panel, dialog }
  }

  it('「认可 own ›」打开确认：等价命令、登记的文件与指纹；确认带预览时的 expect 与理由；成功写「已写决定记录」', async () => {
    const calls: unknown[] = []
    const { panel, dialog } = await openOwned({
      ownPreview: async () => ({ ok: true, preview: { files: [{ path: 'intent/roles.yaml', sha1: 'abc12345ff' }] } }),
      own: async b => (calls.push(b), { ok: true, file: 'governance/owned.json', note: '登记 1 个文件的指纹', decision: 'D-1' }),
    })
    await panel.find('[data-testid="check-own"]').trigger('click')
    await flushPromises()
    expect(dialog.find('[data-testid="governance-command"]').text()).toBe('npm run arch -- own --files intent/roles.yaml')
    expect(dialog.find('[data-testid="governance-files"]').text()).toContain('intent/roles.yaml')
    await dialog.find('[data-testid="governance-reason"]').setValue('已核对，以此为准')
    await dialog.find('[data-testid="governance-ok"]').trigger('click')
    await flushPromises()
    expect(calls).toEqual([{ files: ['intent/roles.yaml'], expect: { 'intent/roles.yaml': 'abc12345ff' }, reason: '已核对，以此为准' }])
    expect(dialog.find('[data-testid="governance-result"]').text()).toContain('已写决定记录')
  })

  it('打开确认后文件又改过（fingerprint）：没执行，写原因并给「重新查看 ›」，重新取预览', async () => {
    let previews = 0
    const { panel, dialog } = await openOwned({
      ownPreview: async () => (previews++, { ok: true, preview: { files: [{ path: 'intent/roles.yaml', sha1: `v${previews}` }] } }),
      own: async () => ({
        ok: false,
        error: '文件在你打开确认后又改过，请重新查看再认可',
        rejected: [{ op: 0, kind: 'own', code: 'fingerprint', message: '文件在你打开确认后又改过，请重新查看再认可' }],
      }),
    })
    await panel.find('[data-testid="check-own"]').trigger('click')
    await flushPromises()
    await dialog.find('[data-testid="governance-ok"]').trigger('click')
    await flushPromises()
    expect(dialog.find('[data-testid="governance-result"]').text()).toContain('没执行：文件在你打开确认后又改过')
    await dialog.find('[data-testid="governance-reload"]').trigger('click')
    await flushPromises()
    expect(previews).toBe(2)
    expect(dialog.find('[data-testid="governance-result"]').exists()).toBe(false)
  })
})

describe('todoRoute（纯函数）', () => {
  it('人拥有文件的改动（owned.*）发 R1 并在同意后跑 arch own；同一条目同一个 request_id', async () => {
    const { desk } = await open('/')
    const idx = desk.index.value!
    const item = {
      key: 'owned:owned.changed:intent/strata.yaml::x',
      reworkId: 'owned:owned.changed:intent/strata.yaml::x',
      group: 'fix' as const,
      kind: 'other-fix' as const,
      module: null,
      top: null,
      target: null,
      text: '人拥有的文件改了',
    }
    const r = todoRoute('test', idx, item)!
    expect(r.via).toBe('decision')
    expect(r.via === 'decision' && r.body).toMatchObject({ type: 'confirm_owned', after: ['own'], files: [{ path: 'intent/strata.yaml' }] })
    expect(todoRoute('test', idx, item)!.request_id).toBe(r.request_id)
    expect(todoRoute('test', idx, { ...item, group: 'hint', kind: 'other-hint' })).toBeNull()
  })
  it('描述复核（confirm）只带 modules、不带 files：detail 是给人看的文字，不能当补丁交给执行机（联调 64 A-3）', async () => {
    const { desk } = await open('/')
    const idx = desk.index.value!
    const mod = [...idx.modules.keys()].find(id => id !== idx.rootId)!
    const r = todoRoute('test', idx, {
      key: `review:${mod}`,
      group: 'confirm' as const,
      kind: 'confirm-stale' as never,
      module: mod,
      top: null,
      target: null,
      text: '确认后职责变了',
      detail: '职责：−「旧」 +「新」',
    })!
    expect(r.via).toBe('decision')
    const body = r.via === 'decision' ? r.body : null
    expect(body).toMatchObject({ type: 'confirm_owned', after: ['review'], modules: [mod] })
    expect(body && 'files' in body).toBe(false)
    expect(body?.situation).toContain('职责：−「旧」 +「新」')
  })
})

describe('联调 64 A-2：人拥有文件的改动进核对卡', () => {
  it('开发服务器给的 ownedIssues（owned.changed）并进描述问题：项目核对卡有这一条，去向是 R1 after: [own] + files', async () => {
    const router = createRouter({ history: createMemoryHistory(), routes: [{ path: '/', component: { render: () => null } }] })
    await router.push('/')
    const ownedIssues = [
      { severity: 'error' as const, code: 'owned.changed', message: '人拥有的文件「intent/roles.yaml」和登记时不一样了', file: 'intent/roles.yaml' },
    ]
    const desk = createDeskState(async () => ({ dir: 'model/test', files: sampleFiles(), ownedIssues }), { source, project: 'test' })
    desk.attachRouter(router)
    await desk.init()
    await flushPromises()
    const idx = desk.index.value!
    const all = desk.todo.project.value!
    const item = [...all.confirm, ...all.fix].find(i => (i.reworkId ?? i.key).startsWith('owned:owned.changed:intent/roles.yaml'))
    expect(item).toBeTruthy()
    const r = todoRoute('test', idx, item!)!
    expect(r.via === 'decision' && r.body).toMatchObject({ type: 'confirm_owned', after: ['own'], files: [{ path: 'intent/roles.yaml', diff: '' }] })
  })
})

describe('A9 designLead（纯函数）', () => {
  it('设计：request_id 只看「设计 + 认可时刻」（任务单进度变了不重记），source.design 写 <设计>@sketch；持久草图按指令全文', async () => {
    const { designLead } = await import('../../src/state/desk/browse/todoRoutes')
    const a = designLead('test', { target: { kind: 'design', design: 'd1', approvedAt: '2026-11-24T01:00:00Z' }, name: 'D1', text: '任务单 v1' })
    const b = designLead('test', { target: { kind: 'design', design: 'd1', approvedAt: '2026-11-24T01:00:00Z' }, name: 'D1', text: '任务单 v2' })
    const c = designLead('test', { target: { kind: 'design', design: 'd1', approvedAt: '2026-11-25T01:00:00Z' }, name: 'D1', text: '任务单 v1' })
    expect(a.request_id).toBe(b.request_id)
    expect(a.request_id).not.toBe(c.request_id)
    expect(a.request_id).toMatch(/^test:design:[0-9a-f]{12}$/)
    expect(a.body).toMatchObject({ type: 'design', title: '按设计「D1」拆任务', text: '任务单 v1', source: { ref: 'current', design: 'd1@sketch' } })
    const p1 = designLead('test', { target: { kind: 'persistent', id: 'roles' }, name: 'roles', text: 'x' })
    const p2 = designLead('test', { target: { kind: 'persistent', id: 'roles' }, name: 'roles', text: 'y' })
    expect(p1.request_id).not.toBe(p2.request_id)
    expect(p1.body.source.design).toBe('intent:roles')
    // C-7：给了描述的 source.commit 就写它
    expect(designLead('test', { target: { kind: 'persistent', id: 'roles' }, name: 'roles', text: 'x', ref: 'abc123' }).body.source.ref).toBe('abc123')
    const { describedAt } = await import('../../src/state/desk/browse/todoRoutes')
    expect(describedAt({ model: { system: { id: 's', name: 'S', source: { repo: 'r', commit: 'c0ffee' } } } } as never)).toBe('c0ffee')
    expect(describedAt(null)).toBe('current')
  })
})
