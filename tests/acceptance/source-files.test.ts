// @vitest-environment jsdom
/**
 * 验收：docs/01-requirements.md §6.4 源代码，以真实的 model/ 描述与本机源码目录驱动协调者与界面组件。
 * 源码经接入层的读取函数直接提供（等同开发服务器端点）；源码在本地是前提（G1）；
 * 独立仓库只带自项目描述，试点项目夹具不在时跳过对应用例。
 */
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { PILOT_FIXTURE } from '../pilot-fixture'
import { flushPromises, mount } from '@vue/test-utils'
import { createMemoryHistory, createRouter } from 'vue-router'
import { nextTick } from 'vue'
import { readProject } from '../../vite/readModelDir'
import { readExports, readSourceFile, readSourceTree } from '../../vite/readSource'
import { createDeskState, type SourceFetcher } from '../../src/state/useDeskState'
import { DESK_STATE } from '../../src/state/inject'
import { SideHost as NavTree, sideTab } from '../components/sideHost'
import Panel from '../../src/components/panel/Panel.vue'
import SourceView from '../../src/components/source/SourceView.vue'
import DockGroup from '../../src/components/dock/DockGroup.vue'
import { assignFiles, sourceIssues, type RawFile, type SourcePayload } from '../../src/model'
import { FROZEN_MODEL_ROOT, SELF, frozenEnv, frozenSourceRoot } from '../fixtures/frozen'

const ROOT = path.resolve(import.meta.dirname, '../..')
const LIVE = path.join(ROOT, 'model')
// L54：本项目读冻结的描述与源码（被描述的自己改了架构，这里的断言不跟着变）；其他项目读 model/
const MODEL_OF = (project: string) => (project === SELF ? FROZEN_MODEL_ROOT : LIVE)
const ENV_OF = (project: string) => (project === SELF ? frozenEnv([SELF]) : process.env)

function nodeFetcher(project: string): SourceFetcher {
  const tree = () => readSourceTree(MODEL_OF(project), project, ROOT, ENV_OF(project)) as SourcePayload
  return {
    tree: async () => tree(),
    file: async p => {
      const t = tree()
      return t.status === 'local' ? readSourceFile(t.root, t.files, p) : null
    },
    exports: async p => {
      const t = tree()
      return t.status === 'local' ? readExports(t.root, t.files, p) : null
    },
  }
}

const settle = async () => {
  for (let i = 0; i < 3; i++) {
    await flushPromises()
    await new Promise(r => setTimeout(r, 0))
  }
  await nextTick()
}

/** G11（V15c）：⑤ 证据与细节缺省折叠——按标题展开面板里的折叠节 */
const expand = async (panel: ReturnType<typeof mount>, title: string) => {
  const btn = panel.findAll('button.fold').find(b => b.text().includes(title))
  if (btn) await btn.trigger('click')
  await settle()
}

async function open(project: string, url = `/p/${project}`, extra: RawFile[] = []) {
  const router = createRouter({ history: createMemoryHistory(), routes: [{ path: '/p/:project', component: { render: () => null } }] })
  await router.push(url)
  const p = readProject(MODEL_OF(project), project, ROOT)!
  const desk = createDeskState(async () => ({ ...p, files: [...p.files, ...extra] }), { project, source: nodeFetcher(project) })
  desk.attachRouter(router)
  await desk.init()
  await settle()
  const global = { provide: { [DESK_STATE as symbol]: desk, panelUnfold: { value: true } }, plugins: [router] }
  const nav = mount(NavTree, { global })
  const panel = mount(Panel, { global })
  await settle()
  /** LY-32：「文件」是侧栏独立的一页 */
  const tab = (name: string) => sideTab(nav, name)
  const fileRow = (f: string) => nav.findAll('.row.file').find(r => r.attributes('data-path') === f)
  return { desk, router, nav, panel, tab, fileRow, global }
}

describe('§6.4 源代码验收', () => {
  it('1. h5p-arch-desk 的文件页签列出本包源码，内部全部忽略的目录标为已忽略', async () => {
    const { nav, tab, fileRow } = await open('h5p-arch-desk')
    await tab('文件').trigger('click')
    await settle()
    // 文件页签写源码根目录（冻结的本包源码，L54）
    expect(nav.find('.file-tree [data-root]').attributes('title')).toContain(frozenSourceRoot(SELF))
    expect(nav.findAll('.row.dir').some(r => r.attributes('data-dir') === 'src')).toBe(true)
    expect(fileRow('package.json')).toBeTruthy()
    // G18：docs/、model/、tests/ 内部全部忽略，目录本身也标为已忽略；src/ 不是
    const dirRow = (d: string) => nav.findAll('.row.dir').find(r => r.attributes('data-dir') === d)!
    expect(['docs', 'model', 'tests'].map(d => dirRow(d).classes().includes('ignored'))).toEqual([true, true, true])
    expect(dirRow('src').classes()).not.toContain('ignored')
  })

  it('2. 选中「导航树」：面板列出它的文件，文件树高亮这些文件；选中「呈现层」：文件是子树的并集', async () => {
    const { desk, nav, panel, tab, fileRow } = await open('h5p-arch-desk')
    desk.revealModule('present.nav-tree')
    await tab('文件').trigger('click')
    await settle()
    const files = desk.files.filesOf('present.nav-tree')
    expect(files).toEqual(expect.arrayContaining(['src/components/tree/SideBar.vue', 'src/components/tree/FileTree.vue', 'src/components/tree/ModuleTree.vue']))
    expect(panel.text()).toContain('源代码文件')
    await expand(panel, '源代码文件')
    expect(panel.text()).toContain('src/components/tree/FileTree.vue')
    expect(fileRow('src/components/tree/SideBar.vue')!.classes()).toContain('hit')
    // LY-32：文件页高亮模块自己认领的文件（子模块的不高亮），页头写「N 个文件（含子模块 M）」
    const own = files.filter(f => desk.files.ownership.value!.owners.get(f)?.includes('present.nav-tree'))
    expect(own.length).toBeGreaterThan(0)
    expect(nav.findAll('.row.file.hit')).toHaveLength(own.length)
    expect(nav.find('[data-file-hint]').text()).toContain(`含子模块 ${files.length}`)

    desk.revealModule('present')
    await settle()
    const all = desk.files.filesOf('present')
    expect(all).toEqual(expect.arrayContaining([...files, 'src/components/GraphCanvas.vue', 'src/main.ts']))
    expect(all.every(f => !f.startsWith('src/model/'))).toBe(true)
  })

  it('3. 选中文件：URL 带 sel=f:，文件面板显示归属模块，画布上本层包含它的模块高亮，模块树展开到归属模块，副栏只读预览；刷新后仍选中', async () => {
    const file = 'src/components/tree/FileTree.vue'
    const { desk, router, panel, global } = await open('h5p-arch-desk')
    desk.selectFile(file)
    await settle()
    expect(router.currentRoute.value.query.sel).toBe(`f:${file}`)
    expect(desk.files.owners.value).toEqual(['present.nav-tree.files'])
    expect(panel.text()).toContain('归属模块')
    expect(panel.text()).toContain('文件树')
    // 根层是分层总览：高亮所在的带（呈现层）
    expect([...desk.files.hits.value!.nodes]).toContain('present')
    // 模块树展开到归属模块并标出
    const nav = mount(NavTree, { global })
    await settle()
    await nav.find('[data-rail=modules]').trigger('click')
    await settle()
    expect(
      nav
        .findAll('.row')
        .find(r => r.attributes('data-id') === 'present.nav-tree.files')!
        .classes(),
    ).toContain('owner')
    // 下钻到呈现层：第二十七轮 ADR-0090 呈现层不再分层（没有「区块」带），成员超七、导航树不是核心成员，折进「+N」——高亮「+N」；临时展开后高亮导航树
    desk.goTo('present', { kind: 'file', id: file })
    await settle()
    expect([...desk.files.hits.value!.nodes]).toEqual(['more:present'])
    desk.toggleBand('present')
    await settle()
    // G14：展开后「+N」不再画，只高亮露出的模块
    expect([...desk.files.hits.value!.nodes]).toEqual(['present.nav-tree'])
    // G15、LY-8a、LY-10a：选中文件即在视图区的资料组（自由情境只有一组，ADR-0083）打开它的源代码预览标签（资料标签不跟随主语）
    expect(desk.workspace.state.value.groups[0].tabs.filter(t => t.kind === 'doc')).toEqual([
      { id: `src:${file}`, kind: 'doc', doc: { kind: 'source', path: file }, preview: true },
    ])
    expect(desk.workspace.state.value.groups[0].active).toBe(`src:${file}`)
    const view = mount(SourceView, { props: { path: file }, global })
    await settle()
    expect(view.text()).toContain('只读')
    expect(view.text()).toContain('文件树')
    expect(view.find('.code-view').text()).toContain('<script setup lang="ts">')
    // 刷新：同一地址重新打开
    const again = await open('h5p-arch-desk', router.currentRoute.value.fullPath)
    expect(again.desk.selection.value).toEqual({ kind: 'file', id: file })
    expect(again.desk.levelId.value).toBe('present')
  })

  it('4. 选中「模型层」：面板显示入口与导出，loadModel 与描述的接口对上，对不上的分组列出（ADR-0052：入口归模型层自身）', async () => {
    const { desk, panel } = await open('h5p-arch-desk', '/p/h5p-arch-desk?sel=m:model')
    expect(desk.files.entryOf('model')).toEqual({ file: 'src/model/index.ts', via: 'entry' })
    await settle()
    // G11（V15c）：入口文件并入「源代码文件」节（fold），入口导出折叠，展开再断言
    await expand(panel, '源代码文件')
    await expand(panel, '入口导出')
    const text = panel.text()
    expect(text).toContain('入口文件')
    expect(text).toContain('src/model/index.ts')
    expect(text).toContain('已对应描述的接口')
    expect(text).toContain('if.model.loadModel')
    expect(text).toContain('导出了但描述里没有')
  })

  it('5. 两个互不包含的模块写同一文件、或有文件没有模块匹配：页面与 lint 报警告；加入忽略清单后未归属警告消失', async () => {
    const conflict: RawFile = {
      path: 'modules/zz-conflict.yaml',
      text: 'modules: [{ id: present.extra, parent: present, name: Extra, responsibility: x, codeRefs: [src/components/tree/FileTree.vue] }]',
    }
    const narrowed: RawFile = { path: 'zz-ignore.yaml', text: 'sourceIgnore: []' }
    const { desk } = await open('h5p-arch-desk', '/p/h5p-arch-desk', [conflict, narrowed])
    expect(desk.allIssues.value.filter(i => i.code === 'source.conflict').map(i => i.message)).toEqual([expect.stringContaining('FileTree.vue')])

    // 不写忽略清单时，文档等文件都是未归属（页面与 lint 用同一套 sourceIssues）
    const p = readProject(FROZEN_MODEL_ROOT, SELF, ROOT)!
    const files = p.files.filter(f => f.path !== 'source-ignore.yaml')
    const bare = await open('h5p-arch-desk', '/p/h5p-arch-desk')
    const { index } = (await import('../../src/model')).loadModel(files)
    const tree = readSourceTree(FROZEN_MODEL_ROOT, SELF, ROOT, frozenEnv([SELF]))
    if (tree?.status !== 'local') throw new Error('本包源码应在本地')
    const lintIssues = sourceIssues(index, assignFiles(index, tree.files, index.model.sourceIgnore), tree)
    expect(lintIssues.some(i => i.code === 'source.unowned' && i.message.includes('docs/README.md'))).toBe(true)
    // 有忽略清单的真实描述：文档等不再未归属
    expect(bare.desk.allIssues.value.filter(i => i.code === 'source.unowned')).toEqual([])
    expect(bare.desk.files.ownership.value!.ignored.has('docs/README.md')).toBe(true)
  })

  it('6. 视图区（LY-8、LY-11、G15）：打开场景换场景排布；选中文件开源代码预览；单步、选中模块不改排布；退出场景回自由排布', async () => {
    const { desk } = await open('h5p-arch-desk')
    const ws = desk.workspace
    const ids = () => ws.state.value.groups.flatMap(g => g.tabs.map(t => (t.kind === 'view' ? t.view : `${t.id}${t.preview ? '~' : ''}`)))
    expect(ids()).toEqual(['io', 'matrix', 'explainer', 'description', 'check'])
    desk.openScenario('sc.open-and-play')
    await settle()
    expect(ids()).toEqual(['sequence', 'io', 'matrix', 'explainer', 'description', 'check'])
    desk.selectFile('src/state/useDeskState.ts')
    await settle()
    expect(desk.selected.value).toEqual({ kind: 'file', id: 'src/state/useDeskState.ts' })
    expect(ids()).toEqual(['sequence', 'io', 'matrix', 'src:src/state/useDeskState.ts~', 'explainer', 'description', 'check'])
    expect(ws.state.value.groups[0].active).toBe('src:src/state/useDeskState.ts')
    const before = ws.state.value
    desk.next()
    await settle()
    expect(desk.selected.value!.kind).toBe('step')
    desk.select({ kind: 'module', id: 'state' })
    await settle()
    expect(ws.state.value).toBe(before)
    // 另一个文件：替换预览标签
    desk.selectFile('src/state/inject.ts')
    await settle()
    expect(ids()).toEqual(['sequence', 'io', 'matrix', 'src:src/state/inject.ts~', 'explainer', 'description', 'check'])
    // 关掉标签后再选同一个文件：选中没变，不重新打开（只有选中变为另一个文件才打开）
    ws.dispatch({ type: 'close', id: 'src:src/state/inject.ts' })
    desk.selectFile('src/state/inject.ts')
    await settle()
    expect(ids()).toEqual(['sequence', 'io', 'matrix', 'explainer', 'description', 'check'])
    // 退出场景：回到自由情境的排布，时序图移出（LY-9a）
    desk.closeScenario()
    await settle()
    expect(ids()).toEqual(['io', 'matrix', 'explainer', 'description', 'check'])
  })

  it('7. LY-32、Q9（ADR-0092）：文件页行右写所属模块；单击文件 = 选中所属模块并保持文件高亮；双击或「打开」= 选中文件', async () => {
    const file = 'src/components/tree/FileTree.vue'
    const { desk, nav, tab, fileRow } = await open('h5p-arch-desk')
    desk.revealModule('present.nav-tree')
    await tab('文件').trigger('click')
    await settle()
    // 选中模块后切到文件页：它的文件已高亮、展开到位
    expect(fileRow('src/components/tree/SideBar.vue')!.classes()).toContain('hit')
    expect(fileRow(file)!.find('[data-file-owner]').text()).toBe('文件树')
    // 审核 S7：人展开过的目录在单击文件（选中所属模块）后保留，不被重置成那个模块的目录
    const dirRow = (d: string) => nav.findAll('.row.dir').find(r => r.attributes('data-dir') === d)!
    await dirRow('scripts').trigger('click')
    await settle()
    expect(dirRow('scripts').element.parentElement!.getAttribute('aria-expanded')).toBe('true')
    await fileRow(file)!.trigger('click')
    await settle()
    expect(desk.selection.value).toEqual({ kind: 'module', id: 'present.nav-tree.files' })
    expect(fileRow(file)!.classes()).toContain('picked')
    expect(dirRow('scripts').element.parentElement!.getAttribute('aria-expanded')).toBe('true')
    expect(nav.find('[data-side-page-name]').text()).toBe('文件')
    await fileRow(file)!.find('[data-file-open]').trigger('click')
    await settle()
    expect(desk.selection.value).toEqual({ kind: 'file', id: file })
    desk.revealModule('present.nav-tree')
    await settle()
    await fileRow('src/components/tree/SideBar.vue')!.trigger('dblclick')
    await settle()
    expect(desk.selection.value).toEqual({ kind: 'file', id: 'src/components/tree/SideBar.vue' })
  })

  it('8. LY-39（ADR-0092）：「+」只开文档——菜单标题「打开文档」，源代码（入口在前）、设计说明、ADR；主语不是模块时灰显写原因', async () => {
    const { desk, global } = await open('h5p-arch-desk')
    const mountPlus = async () => {
      const g = mount(DockGroup, { props: { group: desk.workspace.state.value.groups[0], gi: 0, count: 1, docs: true }, global })
      await settle()
      await g.find('[data-plus]').trigger('click')
      return g
    }
    const sys = await mountPlus()
    expect(sys.find('[data-plus-menu] .mh').text()).toBe('打开文档')
    expect(sys.find('[data-plus-empty]').text()).toContain('当前主语不是模块')
    desk.revealModule('model.types')
    await settle()
    const g = await mountPlus()
    const kinds = g.findAll('[data-add-doc]').map(b => b.attributes('data-add-doc'))
    expect(kinds[0]).toBe('source')
    expect(new Set(kinds)).toEqual(new Set(['source', 'adr', ...(desk.index.value!.modules.get('model.types')!.docRefs?.length ? ['note'] : [])]))
    expect(g.text()).not.toContain('对话')
    expect(g.text()).not.toContain('问题')
    const adr = g.findAll('[data-add-doc=adr]')[0]
    await adr.trigger('click')
    expect(desk.workspace.state.value.groups[0].tabs.some(t => t.kind === 'doc' && t.doc.kind === 'source' && t.doc.path.startsWith('docs/adr/'))).toBe(true)
  })

  // 独立仓库只带自项目描述；试点项目夹具不在时跳过（用例保留，夹具恢复即可运行）
  it.skipIf(!PILOT_FIXTURE)('h5player：Framework 的入口导出与描述的接口对应，描述的真实归属问题报为警告', async () => {
    const { desk } = await open('h5player', '/p/h5player?level=infra&sel=m:infra.framework')
    expect(desk.files.entryOf('infra.framework')).toEqual({ file: 'packages/framework/src/index.ts', via: 'index' })
    const exports = desk.files.exports('packages/framework/src/index.ts')
    await settle()
    expect(exports.value.status).toBe('ok')
    const match = desk.files.exportMatch('infra.framework', exports.value.status === 'ok' ? exports.value.value : [])!
    expect(match.matched.map(m => m.symbol.name)).toEqual(expect.arrayContaining(['Framework', 'Context']))
    expect(desk.allIssues.value.some(i => i.code === 'source.conflict')).toBe(true)
  })
})
