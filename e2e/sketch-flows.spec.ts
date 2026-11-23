/**
 * 草图的编辑流程在新画布上（X56，ADR-0089）：sketch-editor.spec.ts、stratum.spec.ts 删掉后仍然有效、要端到端守住的行为（Codex 审核 2026-11-19）：
 *   ①「在此设计」→ 加到已有设计；② 有未保存改动时切版本 / 浏览器后退的三选确认；③ 面板改 ID 的影响预览与前缀级联；
 *   ④ ADR 资料导航与草图表单写 adrs；⑤ 经端口的关系与实现者——保存后文件里在、重开后仍在；
 *   ⑥ AI 用 setStratum 给新框指定层、认可不被拦；⑦ 没指定层的新框落在「未归层」带、认可被拦 → 面板选层 / 拖进某条带 → 放行。
 * 临时设计建在本轮临时模型根目录（ADR-0077），结束后删掉并撤销指纹与拦截记录里的痕迹。
 */
import { modelDir } from './modelRoot'
import fs from 'node:fs'
import path from 'node:path'
import { expect, test, type Page } from '@playwright/test'
import { parse } from 'yaml'
import {
  clickName,
  graphNode,
  LOAD_BUDGET,
  openCheckList,
  openDesk,
  openProjectMenu,
  openSidebar,
  openSketchPanel,
  restoreOwned,
  DESK_TWO_BANDS,
  sketchOn,
  switchVersion,
} from './helpers'

const PROJECT = modelDir('h5p-arch-desk')
const OWNED = path.join(PROJECT, 'governance/owned.json')
const LEDGER = path.join(PROJECT, 'governance/ledger.jsonl')

/** 只撤销本设计留下的痕迹（同 sketch-editor 旧做法：别的 spec 并行写同一份指纹与拦截记录） */
function sandbox(design: string) {
  const dir = path.join(PROJECT, 'designs', design)
  const prefix = `designs/${design}/`
  const owned0 = fs.readFileSync(OWNED, 'utf8')
  return {
    dir,
    restore() {
      fs.rmSync(dir, { recursive: true, force: true })
      restoreOwned(OWNED, owned0, [prefix])
      if (fs.existsSync(LEDGER)) {
        const lines = fs.readFileSync(LEDGER, 'utf8').split('\n')
        const rest = lines.filter(l => !l.includes(`"design":"${design}"`) && !l.includes(`"file":"${prefix}`))
        if (rest.length !== lines.length) fs.writeFileSync(LEDGER, rest.join('\n'))
      }
    },
  }
}
/** 一份两个模块一条关系的设计草图（挂在 DeskState） */
function writeBar(dir: string, id: string, name: string) {
  fs.mkdirSync(path.join(dir, 'sketches'), { recursive: true })
  fs.writeFileSync(path.join(dir, 'design.yaml'), `design:\n  name: ${name}\n  status: draft\n`)
  fs.writeFileSync(
    path.join(dir, 'sketches/state.desk.yaml'),
    `sketch:\n  id: ${id}\n  mount: state.desk\n  lifetime: until-implemented\n  modules:\n    - { id: state.desk.alpha, name: Alpha }\n    - { id: state.desk.beta, name: Beta }\n  relations:\n    - { id: rel.zz-alpha-beta, from: state.desk.alpha, to: state.desk.beta, type: calls }\n`,
  )
}
const sketchFile = (dir: string, mount: string) => parse(fs.readFileSync(path.join(dir, `sketches/${mount}.yaml`), 'utf8')).sketch
const bar = (page: Page) => page.locator('.info-bar')
const saveButton = (page: Page) => bar(page).getByRole('button', { name: '保存', exact: true })
const canvasReady = (page: Page) => expect(page.locator('.canvas .edit-layer')).toBeAttached({ timeout: LOAD_BUDGET })
/** DV 开发态挂的 desk（DeskView 在开发服务器上放到 window.__desk）：选中一个可能在视口外的节点 */
const select = (page: Page, sel: { kind: string; id: string }) =>
  page.evaluate(s => (globalThis as unknown as { __desk: { select(x: unknown): void } }).__desk.select(s), sel)

async function designHere(page: Page, layer: string | string[], id: string) {
  await openSidebar(page)
  const tree = page.locator('.module-tree')
  const row = (x: string) => tree.locator(`.row[data-id="${x}"]`)
  // 第二十七轮：可以传一串祖先，逐级展开（同步适配器在 state › state.desk 之下）
  for (const l of Array.isArray(layer) ? layer : [layer]) if (!(await row(id).isVisible()) && (await row(l).isVisible())) await row(l).locator('.caret').click()
  await row(id).click({ button: 'right' })
  await page.getByRole('menuitem', { name: '在此设计' }).click()
}

test('①「在此设计」→ 加到已有设计：打开那个设计并切到挂在这个模块上的一张（按基线推出，未改动不写文件）', async ({ page }) => {
  const box = sandbox('zz-e2e-h-add')
  try {
    writeBar(box.dir, 'zz-e2e-h-add', 'E2E 加一张')
    await openDesk(page, '/p/h5p-arch-desk')
    await designHere(page, 'state', 'state.transition')
    const dialog = page.getByRole('dialog', { name: '新建设计' })
    await expect(dialog.getByRole('radio', { name: '新建设计' })).toBeChecked()
    await dialog.getByRole('radio', { name: /加到设计/ }).check()
    const target = dialog.locator('select[name="design-target"]')
    if (await target.count()) await target.selectOption('zz-e2e-h-add')
    await expect(dialog.locator('select[name="design-mount"]')).toHaveValue('state.transition')
    await dialog.getByRole('button', { name: '加到设计并打开草图' }).click()
    await expect(page).toHaveURL(/\/d\/zz-e2e-h-add\/sketch/)
    await canvasReady(page)
    await expect(page.locator('[data-testid="sketch-crumbs"] .here')).toHaveAttribute('data-crumb', 'state.transition')
    await expect(bar(page).locator('.name')).toHaveText('E2E 加一张')
    await expect(bar(page).locator('.dirty')).toHaveCount(0)
    expect(fs.existsSync(path.join(box.dir, 'sketches/state.transition.yaml'))).toBe(false)
  } finally {
    box.restore()
  }
})

test('② 有未保存改动时切换版本、浏览器后退都弹「保存 / 放弃 / 取消」——取消留下、保存后离开、后退放弃则丢掉改动', async ({ page }) => {
  test.setTimeout(90_000)
  const box = sandbox('zz-e2e-h-leave')
  try {
    writeBar(box.dir, 'zz-e2e-h-leave', 'E2E 离开')
    const file = path.join(box.dir, 'sketches/state.desk.yaml')
    await openDesk(page, '/p/h5p-arch-desk')
    const switcher = page.locator('select[aria-label="切换版本"]')
    await openProjectMenu(page)
    await switcher.selectOption('zz-e2e-h-leave/sketch')
    await canvasReady(page)
    const rename = async (text: string) => {
      await graphNode(page, 'state.desk.beta').locator('.name').click()
      await openSketchPanel(page)
      const name = page.locator('[data-testid="sketch-module-form"] [name="module-name"]')
      await name.fill(text)
      await name.press('Enter')
      await expect(bar(page).locator('.dirty')).toBeVisible()
    }
    const ask = page.getByRole('dialog', { name: /有未保存的改动/ })
    await rename('Beta 存')
    await openProjectMenu(page)
    await switcher.selectOption('')
    await expect(ask.getByRole('button')).toHaveText(['取消', '放弃', '保存'])
    await ask.getByRole('button', { name: '取消' }).click()
    await expect(page).toHaveURL(/zz-e2e-h-leave\/sketch/)
    await expect(bar(page).locator('.dirty')).toBeVisible()
    await expect(switcher).toHaveValue('zz-e2e-h-leave/sketch')
    await openProjectMenu(page)
    await switcher.selectOption('')
    await ask.getByRole('button', { name: '保存' }).click()
    await expect(page).not.toHaveURL(/zz-e2e-h-leave/)
    await expect.poll(() => fs.readFileSync(file, 'utf8')).toContain('Beta 存')
    await page.goBack()
    await expect(page).toHaveURL(/zz-e2e-h-leave\/sketch/)
    await canvasReady(page)
    await rename('Beta 弃')
    await page.goBack()
    await expect(ask).toBeVisible()
    await ask.getByRole('button', { name: '放弃' }).click()
    await expect(page).not.toHaveURL(/zz-e2e-h-leave/)
    expect(fs.readFileSync(file, 'utf8')).not.toContain('Beta 弃')
  } finally {
    box.restore()
  }
})

test('③ 面板改 ID：提交前预览影响，有影响二次确认——取消不改，确认后前缀级联（关系一端随之改写）', async ({ page }) => {
  const box = sandbox('zz-e2e-h-rename')
  try {
    writeBar(box.dir, 'zz-e2e-h-rename', 'E2E 改 ID')
    await openDesk(page, '/p/h5p-arch-desk')
    await switchVersion(page, 'zz-e2e-h-rename/sketch')
    await canvasReady(page)
    await graphNode(page, 'state.desk.alpha').locator('.name').click()
    await openSketchPanel(page)
    const form = page.locator('[data-testid="sketch-module-form"]')
    const id = form.locator('[name="module-id"]')
    await id.fill('alpha2')
    const impact = form.locator('[data-testid="rename-impact"]')
    await expect(impact).toContainText('受影响的关系：1 条')
    await id.press('Enter')
    const ask = page.getByRole('dialog', { name: /state\.desk\.alpha.*state\.desk\.alpha2/ })
    await expect(ask).toContainText('受影响的关系：1 条')
    await ask.getByRole('button', { name: '取消' }).click()
    await expect(id).toHaveValue('alpha')
    await expect(graphNode(page, 'state.desk.alpha')).toHaveCount(1)
    await id.fill('alpha2')
    await id.press('Enter')
    await ask.getByRole('button', { name: '改 ID' }).click()
    await expect(graphNode(page, 'state.desk.alpha2')).toHaveCount(1)
    await expect(graphNode(page, 'state.desk.alpha')).toHaveCount(0)
    await saveButton(page).click()
    await expect
      .poll(() => (sketchFile(box.dir, 'state.desk').relations as { id: string; from: string }[]).find(r => r.id === 'rel.zz-alpha-beta')?.from)
      .toBe('state.desk.alpha2')
  } finally {
    box.restore()
  }
})

test('④ ADR 资料导航：模块面板「相关决策」单击在资料区预览、子模块只给上级决策的折叠行；草图表单写 adrs 并存进草图文件', async ({ page }) => {
  await openDesk(page, '/p/h5p-arch-desk?level=present&sel=m:present.sketch')
  await openCheckList(page, 'evidence.decisions')
  const adrs = page.locator('[data-testid="module-adrs"]')
  await expect(adrs.locator('[data-adr="25"]')).toContainText('ADR-0025')
  await adrs.locator('[data-adr="25"] button').click()
  await expect(page.locator('.source-view')).toContainText('ADR-0025', { timeout: LOAD_BUDGET })
  // 第二十七轮描述重生成：草图编辑下的 canvas 子模块改成了 edit-layer（自带 ADR-0089）；换一个自己没写决策的子模块，上级（草图编辑）的决策是 25、80、89
  await openDesk(page, '/p/h5p-arch-desk?level=present.sketch&sel=m:present.sketch.contracts')
  const panel = page.locator('.module-panel')
  await openCheckList(page, 'evidence.decisions')
  await expect(panel.locator('[data-testid="module-adrs"]')).toHaveCount(0)
  await panel.getByRole('button', { name: /上级模块的决策 \d+ 条/ }).click()
  await panel.locator('[data-adr="80"] button').click()
  await expect(page.locator('.source-view')).toContainText('ADR-0080', { timeout: LOAD_BUDGET })

  const box = sandbox('zz-e2e-h-adrs')
  try {
    writeBar(box.dir, 'zz-e2e-h-adrs', 'E2E 决策')
    await openDesk(page, '/p/h5p-arch-desk')
    await switchVersion(page, 'zz-e2e-h-adrs/sketch')
    await canvasReady(page)
    await graphNode(page, 'state.desk.alpha').locator('.name').click()
    await openSketchPanel(page)
    const field = page.locator('[data-testid="sketch-module-form"] [name="module-adrs"]')
    await field.fill('ADR-0025, 27, 25')
    await field.press('Enter')
    await expect(page.locator('[data-chips="module-adrs"] [data-chip] code')).toHaveText(['ADR-0025', 'ADR-0027'])
    await saveButton(page).click()
    await expect
      .poll(() => (sketchFile(box.dir, 'state.desk').modules as { id: string; adrs?: number[] }[]).find(m => m.id === 'state.desk.alpha')?.adrs)
      .toEqual([25, 27])
  } finally {
    box.restore()
  }
})

test('⑤ 经端口的关系：面板声明端口与实现者、右键「加关系…」选机制「端口」——保存后文件含 type / via / implementedBy，重开后仍在（线上有插座）', async ({
  page,
}) => {
  test.setTimeout(90_000)
  const box = sandbox('zz-e2e-h-ports')
  try {
    writeBar(box.dir, 'zz-e2e-h-ports', 'E2E 端口')
    await openDesk(page, '/p/h5p-arch-desk')
    await switchVersion(page, 'zz-e2e-h-ports/sketch')
    await canvasReady(page)
    // 在定义模块（beta）上写接口；实现者从面板选（撤掉连线柄后的入口，X24）
    await graphNode(page, 'state.desk.beta').locator('.name').click()
    await openSketchPanel(page)
    const form = page.locator('[data-testid="sketch-module-form"]')
    await form.locator('input[name="interface-name"]').fill('save')
    await form.locator('input[name="interface-name"]').press('Enter')
    await form.getByRole('button', { name: '为 save 加实现者' }).click()
    await page.getByTestId('implementer-pick').getByRole('button', { name: /Alpha/ }).click()
    // 加关系：alpha → beta，机制选端口
    await graphNode(page, 'state.desk.alpha').locator('.name').click({ button: 'right' })
    await page.getByRole('menuitem', { name: '加关系…' }).click()
    await page.getByTestId('edit-pick').locator('[data-option="state.desk.beta"]').check()
    await page.getByTestId('edit-pick-ok').click()
    const connect = page.getByRole('dialog', { name: '新建关系' })
    await connect.locator('[data-name="rel-via-kind"] [data-value="port"]').click()
    const portBtn = connect.locator('[data-name="rel-via-port"] [data-value]').first()
    const portId = (await portBtn.getAttribute('data-value'))!
    await portBtn.click()
    await connect.locator('input[name="rel-description"]').fill('经端口保存')
    await connect.getByRole('button', { name: '连上' }).click()
    await expect(connect).toHaveCount(0)
    await saveButton(page).click()
    await expect.poll(() => (sketchFile(box.dir, 'state.desk').relations ?? []).length).toBe(2)
    const saved = sketchFile(box.dir, 'state.desk')
    expect(saved.relations).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ from: 'state.desk.alpha', to: 'state.desk.beta', type: 'commands', via: `port:${portId}`, description: '经端口保存' }),
      ]),
    )
    expect(saved.interfaces).toEqual([expect.objectContaining({ id: portId, name: 'save', owner: 'state.desk.beta', implementedBy: ['state.desk.alpha'] })])
    // 重开：关系与端口都还在，经端口的线在终点画插座（L12）
    await page.reload()
    await canvasReady(page)
    await expect(page.locator('.vue-flow__edge .edge-socket').first()).toBeAttached({ timeout: LOAD_BUDGET })
    const again = sketchFile(box.dir, 'state.desk')
    expect(again.interfaces[0].implementedBy).toEqual(['state.desk.alpha'])
  } finally {
    box.restore()
  }
})

// ⑥⑦ 原 stratum.spec.ts：DeskState 声明了分层
const views = (page: Page) => page.locator('[data-region="views"]')
const dialogue = (page: Page) => views(page).getByTestId('dialogue')
const input = (page: Page) => dialogue(page).getByRole('textbox', { name: '对话输入' })
const cards = (page: Page) => dialogue(page).getByTestId('proposal-card')
async function round(page: Page, text: string) {
  const n = await cards(page).count()
  await input(page).fill(text)
  await input(page).press('Enter')
  await expect(cards(page)).toHaveCount(n + 1, { timeout: LOAD_BUDGET })
  await expect(page.getByTestId('ai-editing')).toHaveCount(0)
}
async function save(page: Page) {
  await saveButton(page).click()
  await expect(bar(page).locator('.dirty')).toHaveCount(0, { timeout: LOAD_BUDGET })
}
const NEW = 'state.desk.run-derive'

// 第二十七轮 Q16（线 B 改写）：当前版本里 DeskState 撤了分层；用例改在草图里给 DeskState 声明两条多成员带（DESK_TWO_BANDS：同步适配器 / 会话）
test('⑥ AI 用 setStratum 给新框指定层：落在那条带里，保存后草图文件写进层的成员，认可总览打开', async ({ page }) => {
  test.setTimeout(90_000)
  const { restore, dir } = await sketchOn(page, 'zz-e2e-h-stratum-ai', { goal: 'DL-44', strata: DESK_TWO_BANDS })
  try {
    await round(page, '#stratum-add 加一个运行派生，放进会话层')
    await expect(graphNode(page, NEW)).toHaveCount(1)
    await expect(graphNode(page, 's:state.desk/__unstratified')).toHaveCount(0)
    await save(page)
    expect(fs.readFileSync(`${dir}/sketches/state.desk.yaml`, 'utf8')).toMatch(/- id: session[\s\S]*?- state\.desk\.run-derive/)
    await bar(page).getByRole('button', { name: '认可', exact: true }).click({ force: true })
    await expect(page.getByTestId('accept-dialog')).toBeVisible()
  } finally {
    await restore()
  }
})

// 第二十七轮 Q16（线 B 改写）：当前版本里 DeskState 撤了分层；用例改在草图里给 DeskState 声明两条多成员带（DESK_TWO_BANDS：同步适配器 / 会话）
test('⑦ 没指定层：新框落在「未归层」带（带名「未归层」，不以它自己命名）；认可被拦并提示 → 面板选层后放行', async ({ page }) => {
  test.setTimeout(90_000)
  const { restore } = await sketchOn(page, 'zz-e2e-h-stratum-bare', { goal: 'DL-44', strata: DESK_TWO_BANDS })
  try {
    await round(page, '#stratum-bare 加一个运行派生')
    // X60、需求 1-1：合成的「未归层」带永远按多成员的带画、带名「未归层」；新框是带里的模块
    const band = graphNode(page, 's:state.desk/__unstratified')
    await expect(band).toHaveCount(1)
    await expect(band).toContainText('未归层')
    await expect(graphNode(page, NEW)).toHaveCount(1)
    await save(page)
    await bar(page).getByRole('button', { name: '认可', exact: true }).click({ force: true })
    await expect(page.getByTestId('accept-dialog')).toHaveCount(0, { timeout: LOAD_BUDGET })
    await expect(bar(page).getByTestId('accept-why')).toContainText('不属于任何一层')
    await select(page, { kind: 'module', id: NEW })
    await openSketchPanel(page)
    const sel = page.locator('[data-name="module-stratum"]')
    await sel.locator('[data-value="session"]').click()
    await expect(sel).toHaveAttribute('data-value', 'session')
    await expect(graphNode(page, 's:state.desk/__unstratified')).toHaveCount(0)
    await save(page)
    await bar(page).getByRole('button', { name: '认可', exact: true }).click({ force: true })
    await expect(page.getByTestId('accept-dialog')).toBeVisible()
  } finally {
    await restore()
  }
})

// 第二十七轮 Q16（线 B 改写）：当前版本里 DeskState 撤了分层；用例改在草图里给 DeskState 声明两条多成员带（DESK_TWO_BANDS：同步适配器 / 会话）
test('⑦′ 从「未归层」带拖进某条带：一步归层，「未归层」带随之消失', async ({ page }) => {
  test.setTimeout(90_000)
  const { restore } = await sketchOn(page, 'zz-e2e-h-stratum-drag', { goal: 'X60', strata: DESK_TWO_BANDS })
  try {
    await round(page, '#stratum-bare 加一个运行派生')
    await page.getByRole('button', { name: '适应' }).click()
    await expect(graphNode(page, NEW)).toBeVisible()
    const a = (await graphNode(page, NEW).boundingBox())!
    const b = (await graphNode(page, 's:state.desk/session').boundingBox())!
    await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2)
    await page.mouse.down()
    await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 12 })
    await expect(page.locator('.canvas .edit-layer .edit-hint-main')).toHaveText('松手：换到「会话」带')
    await page.mouse.up()
    await expect(graphNode(page, 's:state.desk/__unstratified')).toHaveCount(0)
    const sb = (await graphNode(page, 's:state.desk/session').boundingBox())!
    const nb = (await graphNode(page, NEW).boundingBox())!
    expect(nb.y).toBeGreaterThan(sb.y)
    expect(nb.y).toBeLessThan(sb.y + sb.height)
  } finally {
    await restore()
  }
})

test('⑧ 主路径（原 SK-14–SK-19）：树上「在此设计」→ 新建设计 → 打开即同一张画布；右键「合并为新模块…」（勾同层其余模块）→ 保存——文件有 mount、合并结果的血缘 from、不写坐标', async ({
  page,
}) => {
  test.setTimeout(90_000)
  const box = sandbox('zz-e2e-h-main')
  try {
    await openDesk(page, '/p/h5p-arch-desk')
    // 第二十七轮（裁决 29）：五个同步适配器收在 state.desk.sync 之下——在它上面设计，合并其中两个
    await designHere(page, ['state', 'state.desk'], 'state.desk.sync')
    const dialog = page.getByRole('dialog', { name: '新建设计' })
    await expect(dialog.locator('select[name="design-mount"]')).toHaveValue('state.desk.sync')
    await dialog.locator('input[name="design-name"]').fill('E2E 主路径')
    await dialog.locator('input[name="design-goal"]').fill('合并两个同步')
    await dialog.locator('input[name="design-id"]').fill('zz-e2e-h-main')
    await dialog.getByRole('button', { name: '创建并打开草图' }).click()
    await expect(page).toHaveURL(/\/d\/zz-e2e-h-main\/sketch/)
    await canvasReady(page)
    // 合并：右键一个模块 → 选择框勾同层的另一个 → 名称与 ID
    await graphNode(page, 'state.desk.sync.layout-sync').locator('.name').click({ button: 'right' })
    await page.getByRole('menuitem', { name: '合并为新模块…' }).click()
    await page.getByTestId('edit-pick').locator('[data-option="state.desk.sync.url-sync"]').check()
    await page.getByTestId('edit-pick-ok').click()
    const parts = page.getByRole('dialog', { name: '合并为新模块' })
    await parts.locator('input').first().fill('视图同步')
    await parts.locator('input').nth(1).fill('view-sync')
    await parts.getByRole('button', { name: '合并' }).click()
    await expect(graphNode(page, 'state.desk.sync.view-sync')).toHaveCount(1)
    await expect(graphNode(page, 'state.desk.sync.url-sync')).toHaveCount(0)
    await saveButton(page).click()
    await expect(bar(page).locator('.dirty')).toHaveCount(0, { timeout: LOAD_BUDGET })
    const saved = sketchFile(box.dir, 'state.desk.sync')
    expect(saved.mount).toBe('state.desk.sync')
    expect(saved.layout).toBeUndefined()
    const merged = (saved.modules as { id: string; from?: string[] }[]).find(m => m.id === 'state.desk.sync.view-sync')!
    expect([...(merged.from ?? [])].sort()).toEqual(['state.desk.sync.layout-sync', 'state.desk.sync.url-sync'])
  } finally {
    box.restore()
  }
})

test('⑨ 根草图（原 X21 移入）：双击一层按层看（不换张）；右键「移入层…」选另一层——模块换了父（新 ID）、改动清单一条', async ({ page }) => {
  test.setTimeout(90_000)
  const { restore } = await sketchOn(page, 'zz-e2e-h-movein', { mount: 'root' })
  try {
    await clickName(page, 'state', { dbl: true })
    await expect(graphNode(page, 'state.layout')).toHaveCount(1)
    await expect(page.locator('[data-testid="sketch-crumbs"] .here')).toHaveAttribute('data-crumb', 'root')
    await graphNode(page, 'state.layout').locator('.name').click({ button: 'right' })
    await page.getByRole('menuitem', { name: '移入层…' }).click()
    await page.getByTestId('edit-pick').locator('[data-option="model"]').check()
    await page.getByTestId('edit-pick-ok').click()
    await expect(graphNode(page, 'state.layout')).toHaveCount(0)
    await expect
      .poll(() =>
        select(page, { kind: 'module', id: 'model.layout' }).then(() =>
          page.evaluate(
            () =>
              (globalThis as unknown as { __desk: { index: { value: { modules: Map<string, { parentId: string }> } } } }).__desk.index.value.modules.get(
                'model.layout',
              )?.parentId,
          ),
        ),
      )
      .toBe('model')
  } finally {
    await restore()
  }
})
