/**
 * 工作区布局（第二十二轮 LY-8–LY-12，ADR-0064）：视图区常在（图解常驻）、按情境排布、可整体收起（画布右上角「视图 · 主语名 ›」）；
 * 资料标签预览替换与固定、进上组、不跟随主语；选中文件在视图区打开源代码（G15、§6.4）。选中抽屉、导航浮层已删（LY-16）。
 */
import { expect, test, type Page } from '@playwright/test'
import {
  activeTab,
  closeNav,
  collapseDisplay,
  docTab,
  docTabs,
  graphNode,
  openDesk,
  openFilters,
  query,
  sidebar,
  sidePage,
  viewTab,
  views,
  openSidebar,
  PILOT_FIXTURE,
  PILOT_MEDIA,
} from './helpers'

const dock = views
/** 标签的键（标签名里带核对结论与时序图进度，会随主语与进度变，比较排布只看键） */
const tabIds = (page: Page) => tabs(page).evaluateAll(ts => ts.map(t => t.getAttribute('data-doc')))
const tabs = (page: Page) => dock(page).locator('.tabs > .tab')
const viewsBtn = (page: Page) => page.locator('[data-head="canvas"]').getByRole('button', { name: '视图区', exact: true })

/**
 * 侧栏「文件」页（LY-32，ADR-0092）里点一个文件（目录未展开时先展开）：
 * open = 行尾「打开」（选中文件，Q9）；dbl = 双击行（同样选中文件）；owner = 单击行（选中它所属的模块，文件保持高亮）
 */
async function pickFile(page: Page, path: string, how: 'open' | 'dbl' | 'owner' = 'open') {
  await sidePage(page, 'files')
  const parts = path.split('/').slice(0, -1)
  for (let i = 1; i <= parts.length; i++) {
    const dir = page.locator(`.row.dir[data-dir="${parts.slice(0, i).join('/')}"]`)
    if ((await dir.locator('.caret').innerText()) === '▸') await dir.click()
  }
  const row = sidebar(page).locator(`.row.file[data-path="${path}"]`)
  if (how === 'dbl') await row.dblclick()
  else if (how === 'owner') await row.click()
  else {
    // 「打开」只在悬停时出现
    await row.hover()
    await row.locator('[data-file-open]').click()
  }
}

test('LY-9、LY-12：视图区常在（图解常驻）、可整体收起——收起时画布右上角「视图 · 主语名 ›」单击展开；收起按本机记住；回放中按场景排布', async ({ page }) => {
  test.skip(!PILOT_FIXTURE, '独立仓库只带自项目描述，试点项目夹具不在')
  await openDesk(page, `/p/${PILOT_MEDIA}?level=kit`)
  await expect(dock(page)).toBeVisible()
  await expect(activeTab(page)).toHaveAttribute('data-view-tab', 'explainer')
  await expect(page.locator('[data-views-pill]')).toHaveCount(0)
  // 收起视图区：画布右沿到窗口右沿；胶囊写主语（无选中 = 当前层次的父模块，LY-7a）
  await viewsBtn(page).click()
  await expect(dock(page)).toHaveCount(0)
  const pill = page.locator('[data-views-pill]')
  await expect(pill).toContainText('视图 · 播放器 Kit')
  const canvas = (await page.locator('.canvas-area').boundingBox())!
  expect(Math.round(canvas.x + canvas.width)).toBe(1440)
  // 胶囊在画布右上角
  const pb = (await pill.boundingBox())!
  expect(canvas.x + canvas.width - (pb.x + pb.width)).toBeLessThan(20)
  expect(pb.y - canvas.y).toBeLessThan(20)

  // 视图区收起按本机记住（LY-12a）：同一页面换地址仍收起；胶囊单击展开
  await openDesk(page, `/p/${PILOT_MEDIA}?level=kit&sc=sc.command`)
  await expect(dock(page)).toHaveCount(0)
  await page.locator('[data-views-pill]').click()
  await expect(dock(page)).toBeVisible()
  await expect(page.locator('[data-views-pill]')).toHaveCount(0)
  // 时序图标签（场景排布的上组激活）内容区顶部有「定位」「图例」（WS-10）
  await expect(activeTab(page, 0)).toHaveAttribute('data-view-tab', 'sequence')
  await expect(viewTab(page, 'sequence')).toContainText('时序图')
  await expect(dock(page).getByRole('button', { name: '定位' })).toBeVisible()
  await expect(dock(page).getByRole('button', { name: '时序图图例' })).toBeVisible()
  // 主语条右端也能收起；再按页头开关恢复，标签还在
  await dock(page).getByRole('button', { name: '收起视图区' }).click()
  await expect(dock(page)).toHaveCount(0)
  await viewsBtn(page).click()
  // 场景排布：上〔时序图 输入输出 矩阵〕下〔图解 描述 核对〕（LY-26）
  await expect(tabs(page)).toHaveCount(6)
})

test('LY-3：侧栏停靠——开关在竖栏顶格、挤压画布；宽度可拖（200–400）；开合与宽度按本机记住', async ({ page }) => {
  test.skip(!PILOT_FIXTURE, '独立仓库只带自项目描述，试点项目夹具不在')
  await openDesk(page, `/p/${PILOT_MEDIA}?level=kit`)
  // ≥ 1440 缺省展开
  await expect(sidebar(page)).toBeVisible()
  const side0 = (await page.locator('.side-area').boundingBox())!
  // 缺省宽 232（第二十六轮「密度」，原型）
  expect(Math.round(side0.width)).toBe(232)
  const canvas0 = (await page.locator('.canvas-area').boundingBox())!
  // 竖栏 44 + 侧栏 232
  expect(Math.round(canvas0.x)).toBe(276)
  // 拖宽：右沿往右 80
  const handle = (await sidebar(page).locator('.resize').boundingBox())!
  await page.mouse.move(handle.x + handle.width / 2, handle.y + 200)
  await page.mouse.down()
  await page.mouse.move(handle.x + handle.width / 2 + 80, handle.y + 200, { steps: 6 })
  await page.mouse.up()
  await expect.poll(async () => Math.abs(Math.round((await page.locator('.side-area').boundingBox())!.width) - 312)).toBeLessThanOrEqual(2)
  // 拖过头夹在 400
  const h2 = (await sidebar(page).locator('.resize').boundingBox())!
  await page.mouse.move(h2.x + h2.width / 2, h2.y + 200)
  await page.mouse.down()
  await page.mouse.move(h2.x + 300, h2.y + 200, { steps: 6 })
  await page.mouse.up()
  await expect.poll(async () => Math.round((await page.locator('.side-area').boundingBox())!.width)).toBe(400)
  // 收起：画布紧贴竖栏（竖栏还在）；重新打开页面仍收起（本机记住）
  await closeNav(page)
  expect(Math.round((await page.locator('.canvas-area').boundingBox())!.x)).toBe(44)
  await openDesk(page, `/p/${PILOT_MEDIA}?level=kit`)
  await expect(sidebar(page)).toHaveCount(0)
  await openSidebar(page)
  expect(Math.round((await page.locator('.side-area').boundingBox())!.width)).toBe(400)
})

test('G15、LY-8a、LY-32：侧栏「文件」页里「打开」文件——地址带 sel=f:，视图区资料组打开源代码预览标签；下一次打开替换它，双击标签固定；单击行 = 选中所属模块（Q9）', async ({
  page,
}) => {
  await openDesk(page, '/p/h5p-arch-desk')
  const pick = (path: string, how: 'open' | 'dbl' | 'owner' = 'open') => pickFile(page, path, how)
  await pick('src/main.ts')
  expect(query(page).get('sel')).toBe('f:src/main.ts')
  await expect(docTabs(page)).toHaveCount(1)
  await expect(activeTab(page, 0)).toContainText('main.ts')
  await expect(activeTab(page, 0)).toHaveClass(/preview/)
  await expect(dock(page).locator('.source-view')).toContainText('createApp')

  // 下一次单击：替换预览，不堆积
  await pick('src/App.vue')
  await expect(docTabs(page)).toHaveCount(1)
  await expect(activeTab(page, 0)).toContainText('App.vue')
  // 双击标签固定；再单击另一个文件：追加新的预览
  await activeTab(page, 0).dblclick()
  await expect(activeTab(page, 0)).not.toHaveClass(/preview/)
  await pick('src/main.ts')
  await expect(docTabs(page)).toHaveCount(2)
  await expect(docTabs(page).nth(0)).toContainText('App.vue')
  await expect(docTabs(page).nth(1)).toHaveClass(/preview/)
  // Q9：单击行 = 选中它所属的模块（主语是模块），文件页保持这个文件高亮；标签不动
  await pick('src/main.ts', 'owner')
  await expect.poll(() => query(page).get('sel')).toMatch(/^m:/)
  await expect(sidebar(page).locator('.row.file[data-path="src/main.ts"]')).toHaveClass(/\bpicked\b/)
  await expect(docTabs(page)).toHaveCount(2)
  // 双击行 = 选中文件（已开着的标签激活）
  await pick('src/App.vue', 'dbl')
  await expect.poll(() => query(page).get('sel')).toBe('f:src/App.vue')
  await expect(activeTab(page, 0)).toContainText('App.vue')
  // 单独关闭一个资料标签；图解常驻没有 ×（LY-9）
  await dock(page).getByRole('button', { name: '关闭源代码 · main.ts' }).click()
  await expect(docTabs(page)).toHaveCount(1)
  await expect(viewTab(page, 'explainer').locator('.x')).toHaveCount(0)
})

test('LY-10a、LY-11、LY-9、LY-39：场景排布上下两组，新资料进上组；视图标签常驻不可关，「+」只在资料所在的上组、只开文档', async ({ page }) => {
  await openDesk(page, '/p/h5p-arch-desk?sc=sc.open-and-play')
  const groups = dock(page).locator('.group')
  await expect(groups).toHaveCount(2)
  await expect(groups.nth(0).locator('.seq-doc')).toBeVisible()
  await expect(activeTab(page, 1)).toHaveAttribute('data-view-tab', 'explainer')
  await pickFile(page, 'src/main.ts')
  await expect(groups.nth(0).locator('.tabs > .tab[data-doc="src:src/main.ts"]')).toHaveCount(1)
  // 源代码与描述同时可见
  await expect(groups.nth(0).locator('.source-view')).toBeVisible()
  await expect(groups.nth(1)).toBeVisible()
  // 视图标签与时序图常驻：没有关闭按钮
  await expect(dock(page).getByRole('button', { name: '关闭核对' })).toHaveCount(0)
  await expect(dock(page).getByRole('button', { name: '关闭时序图' })).toHaveCount(0)
  // 「+」只在资料所在的组（场景 = 上组，LY-10a）；菜单「打开文档」只有源代码 / 设计说明 / ADR（LY-39，ADR-0092），没有对话、问题
  await expect(groups.nth(1).locator('[data-plus]')).toHaveCount(0)
  await groups.nth(0).locator('[data-plus]').click()
  const menu = groups.nth(0).locator('[data-plus-menu]')
  await expect(menu.locator('.mh')).toHaveText('打开文档')
  await expect(menu.locator('[data-add-doc="issues"], [data-add-doc="dialogue"]')).toHaveCount(0)
  // 主语是选中的文件（不是模块）：灰显写原因
  await expect(menu.locator('[data-plus-empty]')).toContainText('当前主语不是模块')
})

test('LY-8：选中与单步不改排布，视图标签内容随主语变；退出场景回到自由排布，资料标签留着', async ({ page }) => {
  await openDesk(page, '/p/h5p-arch-desk?sc=sc.open-and-play')
  await pickFile(page, 'src/main.ts')
  await expect(docTab(page, 'src:src/main.ts')).toHaveCount(1)
  const before = await tabIds(page)
  await page.getByRole('button', { name: /下一步/ }).click()
  // 图例展开时叠在画布右上，会盖住那里的节点（L48）
  await collapseDisplay(page)
  await clickName(page, 'state.desk')
  // 标签集合不跟随选中
  expect(await tabIds(page)).toEqual(before)
  // 退出场景：自由排布（输入输出 矩阵 │ 图解 描述 核对），时序图移出，源代码留着（LY-9a、LY-11b、LY-26）
  await page.locator('[data-scene-chip]').getByRole('button', { name: '退出场景' }).click()
  await expect(viewTab(page, 'sequence')).toHaveCount(0)
  await expect(tabs(page)).toHaveCount(6)
  await expect(docTab(page, 'src:src/main.ts')).toHaveCount(1)
})
