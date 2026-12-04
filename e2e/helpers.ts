/** E2E 公共步骤：打开项目视图并等画布布局完成（布局在 Worker 中异步完成） */
import { modelDir } from './modelRoot'
import fs from 'node:fs'
import { parse as parseYaml, stringify as stringifyYaml } from 'yaml'
import path from 'node:path'
import { projectDirs } from '../vite/modelProjects'
import { expect, type Locator, type Page } from '@playwright/test'
import { execFileSync } from 'node:child_process'

/**
 * 负载预算（第二十一轮收尾 S0）：多会话并行时开发服务器读描述、现编译组件要好几秒；与 agent 一轮的等待同口径（ARCH_AGENT_TIMEOUT_MS = 20s 留余量）
 */
export const LOAD_BUDGET = 25_000

/** 独立开源仓库只带自项目描述（model/archdeck）；试点项目（描述随被描述仓库存放，或 model/ 本地副本）不在时，涉及它的用例逐条跳过（用例保留，夹具恢复即可运行） */
const LIVE_PROJECT_DIRS = projectDirs(path.join(path.resolve(import.meta.dirname, '..'), 'model'))
export const PILOT_FIXTURE = LIVE_PROJECT_DIRS.has('h5player')

/**
 * 试点项目的媒体播放器夹具：目录名是内部项目名，不写入本仓库文本——夹具在时按前缀从注册表发现，不在时为 undefined（先经 PILOT_FIXTURE 跳过）。
 * 只在「打开试点项目的用例」里拼进 openDesk 的地址，正文断言用的是模块 ID 与页面文字，不依赖目录名。
 */
export const PILOT_MEDIA = PILOT_FIXTURE ? [...LIVE_PROJECT_DIRS.keys()].find(d => d.startsWith('media')) : undefined

/**
 * 打开 `#/p/...`（hash 路由），等画布出现节点。负载下（第二十二轮 T3.6 定位）慢的是布局（Worker 里算，草图整张更重），不是服务端：
 * 草图的框节点在布局完成前是 0×0，所以先按 LOAD_BUDGET 整段等它，等不到才重新加载一次再等一个 LOAD_BUDGET——重新加载会让布局从头再算，不能早于预算
 */
export async function openDesk(page: Page, hashPath: string) {
  const node = page.locator('.vue-flow__node').first()
  await page.goto(`./#${hashPath}`)
  let tries = 0
  await expect(async () => {
    if (tries++ > 0) await page.reload()
    await expect(node).toBeVisible({ timeout: LOAD_BUDGET })
  }).toPass({ timeout: 2 * LOAD_BUDGET + 10_000, intervals: [0] })
}

/** TB-6、LY-2：打开侧栏顶上的项目菜单（版本、编辑骨架、新建设计、所有项目）；已打开时不动 */
export async function openProjectMenu(page: Page) {
  const btn = page.getByRole('button', { name: '项目菜单' })
  // 项目标题区在侧栏顶上，侧栏收起时先展开（LY-3）
  await openSidebar(page)
  if ((await btn.getAttribute('aria-expanded')) !== 'true') await btn.click()
  await expect(page.getByRole('menu', { name: '项目' })).toBeVisible()
}

/** 第二十八轮波 3 G（IA-14）：版本下拉取消——设计从侧栏「设计」页打开（已归档的先展开那一组）；有草图的进草图，没有的进最新一轮 */
export async function openDesignFromPage(page: Page, design: string) {
  await openSidebar(page)
  await sidePage(page, 'design')
  const row = sidebar(page).locator(`[data-testid="design-page"] [data-design="${design}"]`)
  if (!(await row.count())) await sidebar(page).locator('[data-testid="design-page"] .fold', { hasText: '已归档' }).click()
  await row.click()
}

/** 等画布布局稳定：节点位置连续三次（约 0.75 s）不变才算稳定（首次适应只一次，WS-3；之后的展开、聚焦等仍可能挪动节点） */
export async function waitSettled(page: Page) {
  const node = page.locator('.vue-flow__node').first()
  let last = ''
  let same = 0
  await expect
    .poll(
      async () => {
        const now = JSON.stringify(await node.boundingBox())
        same = now === last ? same + 1 : 0
        last = now
        return same >= 3
      },
      { intervals: [250] },
    )
    .toBe(true)
}

/**
 * 代码事实到齐：画布根上的 data-facts="ready"（事实已读到、按需取的导出清单都已到，GraphCanvas factsSettled）。
 * 图例、显示菜单的计数（如「只引类型 · N 条」）在这之前还会随导出清单变——读计数前等它，不加固定等待
 */
export async function waitFacts(page: Page) {
  await expect(page.locator('.canvas[data-facts="ready"]')).toHaveCount(1, { timeout: LOAD_BUDGET })
}

/** L45：把图例的开关行设成开或关（开关行是 role=switch 的按钮，aria-checked 表状态） */
export async function setSwitch(toggle: Locator, on: boolean) {
  if ((await toggle.getAttribute('aria-checked')) !== String(on)) await toggle.click()
  await expect(toggle).toHaveAttribute('aria-checked', String(on))
}

/** 展开图例（L48 第二十六轮修订：第一次进入项目缺省收起，要读图例正文的用例先展开；人展开后按项目记在本机） */
export async function expandLegend(page: Page) {
  const btn = page.locator('.display .head-btn')
  await expect(btn).toBeVisible()
  if ((await btn.getAttribute('aria-expanded')) !== 'true') await btn.click()
  await expect(btn).toHaveAttribute('aria-expanded', 'true')
}

/** 收起图例（展开时叠在画布右上，会挡住那里的节点，L48），随后等布局稳定，悬停 / 点击才落在节点上 */
export async function collapseDisplay(page: Page) {
  const btn = page.locator('.display .head-btn')
  if ((await btn.getAttribute('aria-expanded')) === 'true') await btn.click()
  await waitSettled(page)
}

/** 当前地址的查询参数（hash 路由，参数在 # 之后） */
export function query(page: Page): URLSearchParams {
  const hash = new URL(page.url()).hash
  return new URLSearchParams(hash.slice(hash.indexOf('?') + 1))
}

/**
 * 第二十二轮语义锚点（ADR-0064）：视图区 `data-region="views"`、视图标签 `data-view-tab="<类型>"`、资料标签 `data-doc-tab="<种类>"` 与键 `data-doc`、
 * 组 `data-group`。E2E 只认这些锚点，不认版式（波 2 换版式时选择器不动）。
 */
export const views = (page: Page) => page.locator('[data-region="views"]')
export const viewTab = (page: Page, kind: 'io' | 'matrix' | 'explainer' | 'description' | 'check' | 'history' | 'sequence') =>
  views(page).locator(`.tab[data-view-tab="${kind}"]`)
export const docTab = (page: Page, id: string) => views(page).locator(`.tab[data-doc="${id}"]`)
/** 资料标签（不跟随主语的那一类） */
export const docTabs = (page: Page) => views(page).locator('.tab[data-doc-tab]')
/** 第 group 组激活的标签 */
export const activeTab = (page: Page, group = 0) => views(page).locator(`[data-group="${group}"] .tab.on`)
/** 激活某个视图标签 */
export async function showView(page: Page, kind: 'io' | 'matrix' | 'explainer' | 'description' | 'check' | 'history' | 'sequence') {
  // 视图区收起时先展开（LY-12）
  if (!(await views(page).count())) await page.locator('[data-head="canvas"]').getByRole('button', { name: '视图区', exact: true }).click()
  // IA-17、IA-19（第二十八轮 W6）：看接口来去、关系总览、履历不常驻——从描述「在别处看」/ 底部入口开在预览位
  if ((kind === 'io' || kind === 'matrix' || kind === 'history') && !(await viewTab(page, kind).count())) {
    await viewTab(page, 'description').locator('.lbl').click()
    await views(page).getByTestId(`open-${kind}`).first().click()
  } else await viewTab(page, kind).locator('.lbl').click()
  await expect(viewTab(page, kind)).toHaveClass(/\bon\b/)
}

/** LY-38（ADR-0092）：侧栏「改动」页（原草图情境视图区的「改动」标签）——切过去，返回正文 */
export async function openChangesTab(page: Page) {
  // LY-38（ADR-0092，Q8）：「改动」（含认可后的任务单）整体在侧栏「改动」页，不再是视图区标签
  await sidePage(page, 'changes')
  return sidebar(page).getByTestId('changes-tab')
}

/** 结构图上的视图节点 */
export const graphNode = (page: Page, id: string) => page.locator(`.vue-flow__node[data-id="${id}"]`)
/**
 * 点节点的名字（名字开头一点，避开名字后面的 ▣）：带 / 层节点的几何中心常落在带内的块或 ▣ 上，布局一动就点到别处。
 * 选中、下钻带与层一律用它，不点 graphNode(...) 的中心。
 */
export const clickName = (page: Page, id: string, opts: { dbl?: boolean } = {}) => {
  const name = graphNode(page, id).locator('.name').first()
  return opts.dbl ? name.dblclick({ position: { x: 6, y: 6 } }) : name.click({ position: { x: 6, y: 6 } })
}

/**
 * 指纹门禁 governance/owned.json 的局部恢复：只把给出的路径（相对项目描述目录）恢复成快照里的指纹（快照里没有的删掉；
 * 给出的是前缀 `<目录>/` 时整组按快照处理），updatedAt 回到快照。各 spec 并行时都在写这个文件，整份恢复会把别的 spec 的临时写入写回去。
 */
export function restoreOwned(file: string, snapshot: string, paths: readonly string[]) {
  const was = JSON.parse(snapshot) as { updatedAt: string; files: Record<string, string> }
  const now = JSON.parse(fs.readFileSync(file, 'utf8')) as typeof was
  const hit = (f: string) => paths.some(p => (p.endsWith('/') ? f.startsWith(p) : f === p))
  const files = Object.fromEntries(Object.entries(now.files).filter(([f]) => !hit(f)))
  for (const [f, h] of Object.entries(was.files)) if (hit(f)) files[f] = h
  const sorted = Object.fromEntries(Object.entries(files).sort(([a], [b]) => a.localeCompare(b)))
  fs.writeFileSync(file, `${JSON.stringify({ ...now, updatedAt: was.updatedAt, files: sorted }, null, 2)}\n`)
}

/** 侧栏（LY-3、LY-4）：停靠在画布左边，开关在最左竖栏的顶格（负责人 2026-11-08 走查） */
export const sidebar = (page: Page) => page.locator('[data-region="sidebar"]')
export const rail = (page: Page) => page.locator('[data-region="rail"]')
const sidebarToggle = (page: Page) => page.locator('[data-head="rail"]').getByRole('button', { name: '侧栏', exact: true })
export async function openSidebar(page: Page) {
  const t = sidebarToggle(page)
  if ((await t.getAttribute('aria-pressed')) !== 'true') await t.click()
  await expect(page.locator('[data-head="sidebar"]')).toBeVisible()
}
/** 侧栏挤压画布：要画布宽一些（或测画布上的几何）时先收起 */
export async function closeNav(page: Page) {
  const t = sidebarToggle(page)
  if ((await t.getAttribute('aria-pressed')) === 'true') await t.click()
  await expect(page.locator('[data-head="sidebar"]')).toHaveCount(0)
}
/** 切到侧栏的某一页：竖栏图标——侧栏收起时展开并切页；已在这一页时不动（再点会收起） */
export async function sidePage(page: Page, name: 'modules' | 'scenes' | 'principles' | 'design' | 'files' | 'changes') {
  const icon = rail(page).locator(`[data-rail="${name}"]`)
  if ((await icon.getAttribute('aria-pressed')) !== 'true') await icon.click()
  await expect(icon).toHaveAttribute('aria-pressed', 'true')
}
/** LY-36（ADR-0092）：视图区底部的对话条；展开它（已展开不动） */
export const dialogueBar = (page: Page) => views(page).locator('[data-dialogue-bar]')
export async function expandDialogue(page: Page) {
  const bar = dialogueBar(page)
  if ((await bar.getAttribute('data-open')) === null) await bar.getByTestId('dialogue-expand').click()
  await expect(bar).toHaveAttribute('data-open', '')
}
/** W4 A2：画布左上的 GIX 角标（「n 件在 GIX 处理 ↗」；E2E 不设 GIX_URL 时为「GIX 没接上」，data-gix-pill="off"） */
export const gixPill = (page: Page) => page.locator('[data-gix-pill]')

/** 侧栏这一页的「筛选 ▾」弹层（LY-4d）：打开并返回它 */
export async function openFilters(page: Page) {
  const pop = sidebar(page).locator('[data-filter-pop]')
  if (!(await pop.count())) await sidebar(page).locator('[data-side-filter]').click()
  await expect(pop).toBeVisible()
  return pop
}

/** 第二十二轮：抽屉已删，原选中面板除核对卡以外的内容在「描述」标签（LY-13），核对卡在「核对」标签 */
export const openPanel = openPropsDrawer

export async function openPropsDrawer(page: Page) {
  // 描述加载完成前点击会与就绪渲染竞态：先等加载态结束
  await expect(page.locator('.canvas-area .state')).toHaveCount(0, { timeout: 30_000 })
  await showView(page, 'description')
  await expect(views(page).locator('.panel[data-part="description"], [data-testid="dock-step-side"]').first()).toBeVisible()
}

/** 核对卡（PC-2）收起时展开它（ADR-0093 的一张卡不收起）；给了 data-sec 时再展开那个折叠的清单（PC-8）。核对卡住「核对」标签（LY-13） */
export async function openCheckList(page: Page, sec?: string) {
  await expect(page.locator('.canvas-area .state')).toHaveCount(0, { timeout: 30_000 })
  await showView(page, 'check')
  // 回放中：步骤 / 场景面板的核对卡在核对标签的步骤节
  const side = page.getByTestId('check-step-side')
  if ((await side.count()) && (await side.locator('[data-card="check"]').count())) {
    const t = side.locator('[data-card="check"] .card-toggle').first()
    await expect(side.locator('[data-card="check"] .card-sum').first()).not.toHaveText(/读取中/, { timeout: 20_000 })
    await expect(async () => {
      if ((await t.getAttribute('aria-expanded')) === 'false') await t.click()
      await expect(t).toHaveAttribute('aria-expanded', 'true', { timeout: 1_000 })
    }).toPass({ timeout: 15_000 })
    const fs = side.locator('[data-testid="check-lists-fold"]').first()
    if (await fs.count()) {
      const d = fs.locator('xpath=..')
      if ((await d.evaluate(el => (el as unknown as { open: boolean }).open)) !== true) await fs.click()
    }
    if (!sec) return
    const fold = side.locator(`[data-sec="${sec}"] .fold`).first()
    if ((await fold.count()) && (await fold.getAttribute('aria-expanded')) === 'false') await fold.click()
    return
  }
  // ADR-0093：模块、层模块、系统的核对是一张卡（ScopeCheckCard），没有收起态——等卡出现，打开「证据与清单」即可
  const scopeCard = page.locator('.panel .scope-check [data-card="check"]').first()
  await expect(page.locator('.panel [data-card="check"]').first()).toBeVisible()
  if (await scopeCard.count()) {
    await expect(scopeCard).not.toContainText('核对数据读取中', { timeout: 20_000 })
    await openPanelLists(page)
    if (!sec) return
    const f = page.locator(`.panel [data-sec="${sec}"] .fold`).first()
    await expect(f).toBeVisible()
    if ((await f.getAttribute('aria-expanded')) === 'false') await f.click()
    return
  }
  const toggle = page.locator('.panel [data-card="check"] .card-toggle').first()
  await expect(toggle).toBeVisible()
  // 代码事实晚到时核对卡会自己展开（PC-2）：先等结论定下来（不再「读取中」），再按需单击并确认已展开；
  // 单击仍可能撞上自动展开把它收起（用户单击后以用户的为准），收起了就再点一次
  await expect(page.locator('.panel [data-card="check"] .card-sum').first()).not.toHaveText(/读取中/, { timeout: 20_000 })
  await expect(async () => {
    if ((await toggle.getAttribute('aria-expanded')) === 'false') await toggle.click()
    await expect(toggle).toHaveAttribute('aria-expanded', 'true', { timeout: 1_000 })
  }).toPass({ timeout: 15_000 })
  // ADR-0060：证据与清单整块缺省折叠（details），里面的清单与表单要点开才在
  await openPanelLists(page)
  if (!sec) return
  const fold = page.locator(`.panel [data-sec="${sec}"] .fold`).first()
  await expect(fold).toBeVisible()
  if ((await fold.getAttribute('aria-expanded')) === 'false') await fold.click()
}

/** ADR-0060：打开核对卡底部的「证据与清单」折叠块（缺省关闭）；没有这块（没有清单）时不动 */
export async function openPanelLists(page: Page) {
  const summary = page.locator('.panel [data-testid="check-lists-fold"]').first()
  if (!(await summary.count())) return
  const details = summary.locator('xpath=..')
  if ((await details.evaluate(el => (el as unknown as { open: boolean }).open)) !== true) await summary.click()
  await expect(details).toHaveJSProperty('open', true)
}

/** ADR-0060：相关资料卡条目多于 3 份时缺省收起；需要点里面的条目时先展开 */
export async function openRelated(page: Page) {
  const toggle = page.locator('.panel [data-card="related"] .card-toggle').first()
  await expect(toggle).toBeVisible()
  if ((await toggle.getAttribute('aria-expanded')) === 'false') await toggle.click()
  await expect(toggle).toHaveAttribute('aria-expanded', 'true')
}

/**
 * LY-26 修订（ADR-0092）：进入草图画布时视图区只有一组（图解激活），对话条在底部（不自动展开，Q7），竖栏多「改动」
 */
export async function expectSketchLayout(page: Page) {
  await expect(activeTab(page, 0)).toHaveAttribute('data-view-tab', 'explainer')
  await expect(views(page).locator('[data-group="1"] .tab')).toHaveCount(0)
  await expect(dialogueBar(page)).toBeVisible()
  await expect(dialogueBar(page)).not.toHaveAttribute('data-open', '')
  await expect(rail(page).locator('[data-rail="changes"]')).toBeVisible()
}

/** DL-20（第二十二轮波 2）：草图面板（表单）在下组的「描述」标签 */
export async function openSketchPanel(page: Page) {
  await showView(page, 'description')
  await expect(views(page).locator('.sk-panel')).toBeVisible()
}

/** 草图面板在视图区，不挡画布；保留这个步骤以便旧用例照常调用 */
export async function closeSketchPanel(_page: Page) {}

const SELF_PROJECT = modelDir('archdeck')
const PACKAGE_ROOT = path.resolve(import.meta.dirname, '..')

/**
 * 在架构台自身（archdeck）上新建一个临时设计并打开它的草图；返回清理函数与读 design.yaml。
 * 清理：还在跑的一轮先停下，删目录（停止前子进程可能已说完、随后追加转录会把目录又建出来——等一下再删一次），
 * 删 `extra` 里的文件，撤销指纹与拦截记录里这个设计的痕迹。
 */
export { DESK_TWO_BANDS } from './deskBands'

export async function sketchOn(
  page: Page,
  design: string,
  opts: { mount?: string; extra?: readonly string[]; goal?: string; project?: string; strata?: Record<string, unknown[]> } = {},
) {
  const { mount = 'state.desk', extra = [], goal = 'E2E', project = 'archdeck' } = opts
  const root = project === 'archdeck' ? SELF_PROJECT : modelDir(project)
  const dir = path.join(root, 'designs', design)
  const OWNED = path.join(root, 'governance/owned.json')
  const LEDGER = path.join(root, 'governance/ledger.jsonl')
  const owned0 = fs.existsSync(OWNED) ? fs.readFileSync(OWNED, 'utf8') : null
  const restore = async () => {
    const stop = page.getByTestId('dialogue-stop')
    if (await stop.isVisible().catch(() => false)) await stop.click().catch(() => {})
    await new Promise(r => setTimeout(r, 300))
    fs.rmSync(dir, { recursive: true, force: true })
    await new Promise(r => setTimeout(r, 1500))
    fs.rmSync(dir, { recursive: true, force: true })
    for (const f of extra) fs.rmSync(f, { force: true })
    if (owned0 !== null) restoreOwned(OWNED, owned0, [`designs/${design}/`])
    else fs.rmSync(OWNED, { force: true })
    if (fs.existsSync(LEDGER)) {
      const lines = fs.readFileSync(LEDGER, 'utf8').split('\n')
      const rest = lines.filter(l => !l.includes(`"design":"${design}"`) && !l.includes(`"file":"designs/${design}/`))
      if (rest.length !== lines.length) fs.writeFileSync(LEDGER, rest.join('\n'))
    }
  }
  // 上一次没清干净（中途被杀）的同名设计先删掉
  fs.rmSync(dir, { recursive: true, force: true })
  for (const f of extra) fs.rmSync(f, { force: true })
  // 建好设计之后的任何一步失败都先清理再抛（收尾 S0：负载下打开画布超时曾留下临时设计）
  try {
    // 第二十八轮（PO-3）：页面不再有新建设计的写端点——夹具直接经写入层在临时模型根目录里建（与智能体 design new 同一份播种）
    execFileSync(
      path.join(PACKAGE_ROOT, 'node_modules/.bin/vite-node'),
      ['e2e/seedDesign.ts', '--', path.dirname(root), project, JSON.stringify({ id: design, name: `E2E ${design}`, goal, mount }), PACKAGE_ROOT],
      { cwd: PACKAGE_ROOT, stdio: 'pipe' },
    )
    // 夹具：在刚建出的草图文件里写进分层声明（服务端建设计时按当前版本播种草图，这里只加 strata 一段）
    if (opts.strata) {
      const file = path.join(dir, 'sketches', `${mount}.yaml`)
      const doc = parseYaml(fs.readFileSync(file, 'utf8')) as { sketch: Record<string, unknown> }
      doc.sketch.strata = opts.strata
      fs.writeFileSync(file, stringifyYaml(doc))
    }
    await openDesk(page, `/p/${project}/d/${design}/sketch`)
    // 第二十八轮（IA-32）：草图 = 浏览的画布（只读），画布带 data-sketch
    await expect(page.locator('.canvas[data-sketch]')).toBeAttached({ timeout: LOAD_BUDGET })
    await expect(page.locator('.vue-flow__node').first()).toBeVisible({ timeout: LOAD_BUDGET })
  } catch (e) {
    await restore()
    throw e
  }
  return { restore, dir, yaml: () => fs.readFileSync(path.join(dir, 'design.yaml'), 'utf8') }
}

/**
 * W4 A1：侧栏待办页删除——全项目的待确认 / 待修在系统的核对卡里看（主语为系统时范围是全项目，ADR-0093 CD-6）。
 * 调用前主语要是系统（地址里没有 sel）；返回卡里的「待修」组，条目是 [data-todo]（data-todo 的值是种类）。
 */
export async function projectFix(page: Page) {
  await openCheckList(page)
  return page.locator('.panel .scope-check [data-group="fix"]')
}

/**
 * 第二十八轮（PO-2）：智能体写草图的替身——往设计的某张草图里加模块（与 sketch write 落盘后的文件同形），页面随文件推送刷新。
 * E2E 不在页面上改草图（界面只读），要有改动时用它。
 */
export function agentAddsModules(
  design: string,
  mount: string,
  mods: readonly { id: string; name: string }[],
  opts: { project?: string; queries?: readonly [string, string][] } = {},
) {
  const file = path.join(modelDir(opts.project ?? 'archdeck'), 'designs', design, 'sketches', `${mount}.yaml`)
  const doc = parseYaml(fs.readFileSync(file, 'utf8')) as { sketch: { modules?: unknown[]; relations?: unknown[] } }
  // 新框标核心（DL-109：新增模块没有调用方时只有核心可以写理由放行；E2E 借此走一遍「写理由放行」）
  doc.sketch.modules = [...(doc.sketch.modules ?? []), ...mods.map(m => ({ id: `${mount}.${m.id}`, name: m.name, role: 'core' }))]
  // 关系（短 ID 对：from → to，queries）：与 sketch write 的 connect 落盘同形
  const rels = (opts.queries ?? []).map(([from, to]) => ({
    id: `rel.e2e-${from}`,
    from: `${mount}.${from}`,
    to: `${mount}.${to}`,
    type: 'queries',
    description: '读编辑会话',
  }))
  if (rels.length) doc.sketch.relations = [...(doc.sketch.relations ?? []), ...rels]
  fs.writeFileSync(file, stringifyYaml(doc))
}

/**
 * G2（ADR-0100，SY-41）：「设计认可」先开认可前说一说——说一轮（假智能体剧本 #say-done：三项都满足），点「认可」，
 * 出认可前总览（认可理由是最后一轮原话）；返回总览
 */
export async function sayThenAccept(page: Page, text: string) {
  const box = page.getByTestId('say-text')
  await expect(box).toBeVisible({ timeout: LOAD_BUDGET })
  await box.fill(`${text} #say-done`)
  await box.press('Enter')
  const ok = page.getByTestId('say-accept')
  await expect(ok).toBeEnabled({ timeout: LOAD_BUDGET })
  await ok.click()
  const dlg = page.getByTestId('accept-dialog')
  await expect(dlg.getByTestId('accept-say')).toContainText(text)
  return dlg
}

/** IA-34：在「改动」页底部「设计认可」（先说一说，SY-41），等到「已认可」 */
export async function acceptDesign(page: Page, reason = '', rows = 1) {
  const tab = await openChangesTab(page)
  // 等页面读到智能体刚写的草图（文件推送 → 重新加载），再认可：认可带的是页面读到的那一份指纹
  await expect(tab.getByTestId('change-row')).toHaveCount(rows, { timeout: LOAD_BUDGET })
  await waiveAll(page)
  const btn = tab.getByTestId('accept-bar').getByTestId('accept-button')
  await expect(btn).toBeEnabled({ timeout: LOAD_BUDGET })
  await btn.click()
  const dlg = await sayThenAccept(page, reason || '草图与方案对齐')
  await dlg.getByTestId('accept-confirm').click()
  await expect(dlg).toHaveCount(0, { timeout: LOAD_BUDGET })
  await expect(page.getByTestId('sketch-readonly')).toHaveText('已认可 · 只读', { timeout: LOAD_BUDGET })
  return tab
}

/** W4-2：检查单上核心模块没有调用方的每一项「放行」写理由（认可类，写决定记录）；放行后这一项消失 */
export async function waiveAll(page: Page, reason = 'E2E：调用方下一批接') {
  const tab = sidebar(page).getByTestId('changes-tab')
  for (let k = 0; k < 5; k++) {
    const box = tab.getByTestId('check-waive').first()
    if (!(await box.isVisible().catch(() => false))) return
    const n = await tab.getByTestId('check-waive').count()
    await box.getByRole('button', { name: '放行' }).click()
    await box.getByRole('textbox').fill(reason)
    await box.getByRole('button', { name: '写入' }).click()
    await expect(tab.getByTestId('check-waive')).toHaveCount(n - 1, { timeout: LOAD_BUDGET })
  }
}

/** ADR-0096（批 4）：「代码 ▾」——画布页头（canvas）或视图区占满时的页头（views）；data-code 是当前画法（不可用时 off） */
export const codeMenu = (page: Page, head: 'canvas' | 'views' = 'canvas') => page.locator(`[data-head="${head}"] [data-testid="code-menu"]`)
/** 打开「代码 ▾」选一个画法：claim = 关、contrast = 对照、fact = 只看依赖 */
export async function pickCode(page: Page, lens: 'claim' | 'contrast' | 'fact', head: 'canvas' | 'views' = 'canvas') {
  const m = codeMenu(page, head)
  await m.getByTestId('code-btn').click()
  await m.locator(`[data-code-item="${lens}"]`).click()
}
