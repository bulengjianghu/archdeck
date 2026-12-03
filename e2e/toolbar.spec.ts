/**
 * 画布页头与画布左上角（LY-5，ADR-0064；TB-4–TB-9 的内容不变）：页头元素与图标统一；项目菜单（侧栏顶上）切版本、编辑骨架、新建设计、所有项目；
 * 面包屑在画布页头，⚠、源码胶囊与版本胶囊在画布左上角；⌘K 打开搜索、选中结果后画布定位；「⋯」里有帮助与快捷键。
 * 三区页头同高、底线对齐与选中不改宽度（LY-2、I3、I6）见 system-views.spec。
 */
import { expect, test, type Page } from '@playwright/test'
import { PILOT_FIXTURE, openDesignFromPage, openDesk, openFilters, openProjectMenu, query, sidebar, sidePage, codeMenu, LOAD_BUDGET } from './helpers'

const head = (page: Page) => page.locator('[data-head="canvas"]')
const title = (page: Page) => page.locator('.canvas-title')

test('验收 6.44（LY-5，取代 6.42 第 1 条；V17、LY-37 改写）：画布页头——面包屑、「代码 ▾」（ADR-0096）、显示 ▾、⌕、⋯、视图区开关；没有「场景 ▾」；回放中面包屑后「▶ 场景 · 第 k 步 ✕」；没有全宽顶栏（LY-1）', async ({
  page,
}) => {
  test.skip(!PILOT_FIXTURE, '独立仓库只带自项目描述，试点项目夹具不在')
  await openDesk(page, '/p/media-web-player?level=kit')
  await expect(page.getByRole('banner', { name: '工具栏' })).toHaveCount(0)
  // ADR-0096：代码事实到达的信号——「代码 ▾」可用（关）
  await expect(codeMenu(page).getByTestId('code-btn')).toBeEnabled({ timeout: LOAD_BUDGET })
  const names = await head(page)
    .getByRole('button')
    .evaluateAll(els => els.filter(e => !e.closest('.crumbs')).map(e => e.getAttribute('aria-label') ?? e.textContent!.trim()))
  // ADR-0096（CV-1）：「代码 ▾ 关」按需下拉取代三态「线：主张 ｜ 对照 ｜ 事实」
  // LY-37（ADR-0092）：场景只在侧栏选，页头没有「场景 ▾」
  expect(names.map(n => n.replace(/\s+/g, ' '))).toEqual(['代码 ▾ 关', '显示 ▾', '搜索模块', '更多', '视图区'])
  await expect(head(page).locator('[data-scene-chip]')).toHaveCount(0)
  await expect(head(page).locator('.crumbs')).toHaveText(/^根层\s*\/\s*播放器 Kit$/)
  for (const name of ['搜索模块', '更多', '视图区']) {
    const svg = head(page).getByRole('button', { name, exact: true }).locator('svg')
    await expect(svg).toHaveAttribute('width', '16')
    await expect(svg).toHaveAttribute('fill', 'none')
  }
  // 开着的浅色底：视图区开着；侧栏的开合按窗口（≥ 1440 缺省展开，LY-3），开关在竖栏顶格（负责人 2026-11-08 走查）
  await expect(head(page).getByRole('button', { name: '视图区', exact: true })).toHaveClass(/\bon\b/)
  await expect(page.locator('[data-head="rail"]').getByRole('button', { name: '侧栏', exact: true })).toHaveClass(/\bon\b/)

  // 回放中：面包屑后的场景胶囊「▶ 场景名 · 开头 / 第 k 步」（≤ 12 字、悬停看全名）带 ✕；三态不变（缺省主张为按下态）
  await openDesk(page, '/p/media-web-player?level=kit&sc=sc.command')
  const chip = page.locator('[data-scene-chip]')
  await expect(chip).toHaveClass(/\bon\b/)
  await expect(chip.locator('[data-scene-name]')).toHaveText(/^\s*▶ .+ · (开头|第 \d+ 步)\s*$/)
  // 紧跟面包屑（在三态左边）
  expect((await chip.boundingBox())!.x).toBeLessThan((await codeMenu(page).boundingBox())!.x)
  expect(await chip.getAttribute('title')).toContain('命令（play / pause / stop / seek')
  await expect(codeMenu(page)).toHaveAttribute('data-code', 'claim')
  await expect(chip.getByRole('button', { name: '退出场景' })).toBeVisible()
  // 页头放得下：视图区开关贴着画布列右沿，不被挤出
  const h = (await head(page).boundingBox())!
  const v = (await head(page).getByRole('button', { name: '视图区', exact: true }).boundingBox())!
  expect(v.x + v.width).toBeLessThanOrEqual(h.x + h.width)
})

test('LY-37（ADR-0092）：场景只在侧栏场景页选，选定即进入回放；页头胶囊点名字切回侧栏场景页；✕ 退出场景三态不变（LY-6a）', async ({ page }) => {
  await openDesk(page, '/p/h5p-arch-desk')
  await sidePage(page, 'scenes')
  const pop = await openFilters(page)
  await pop.getByRole('group', { name: '范围' }).getByRole('button', { name: /全部/ }).click()
  // 收起筛选弹层再点场景（弹层盖在列表上）
  await sidebar(page).locator('[data-side-filter]').click()
  await expect(pop).toBeHidden()
  await sidebar(page).locator('.scenario-list .item', { hasText: '打开场景并回放' }).click()
  await expect.poll(() => query(page).get('sc')).toBe('sc.open-and-play')
  // 胶囊点名字：侧栏切到场景页（回放中先列步骤）
  await sidePage(page, 'modules')
  await page.locator('[data-scene-chip] [data-scene-name]').click()
  await expect(sidebar(page).locator('[data-side-page-name]')).toHaveText('场景')
  await page.locator('[data-scene-chip]').getByRole('button', { name: '退出场景' }).click()
  await expect.poll(() => query(page).get('sc')).toBeNull()
  await expect(codeMenu(page)).toHaveAttribute('data-code', 'claim')
})

test('验收 6.42 第 2 条（波 3 G 改写，IA-14）：项目菜单只有「所有项目」、没有版本下拉；提交历史在页头「⋯」；设计从「设计」页打开，版本胶囊 × 回当前版本', async ({
  page,
}) => {
  await openDesk(page, '/p/h5p-arch-desk')
  await openProjectMenu(page)
  const menu = page.getByRole('menu', { name: '项目' })
  await expect(menu.getByRole('menuitem')).toHaveText(['所有项目'])
  await expect(page.locator('select[aria-label="切换版本"]')).toHaveCount(0)
  await expect(page.getByTestId('project-version')).toHaveText(/^当前版本/)
  await page.keyboard.press('Escape')

  // 提交历史在「⋯」：第一项是当前版本
  await head(page).getByRole('button', { name: '更多' }).click()
  await head(page).getByTestId('commit-history').click()
  const history = head(page).getByRole('group', { name: '提交历史' })
  await expect(history.getByRole('menuitem').first()).toContainText('当前版本')
  await page.keyboard.press('Escape')

  // 设计从「设计」页打开：侧栏页头灰字写设计名；草图的身份与「退出」在画布页头（H12），画布上不再有版本胶囊
  await openDesignFromPage(page, 'phase2-dynamic')
  await expect(page).toHaveURL(/\/d\/phase2-dynamic\/sketch/)
  await expect(page.getByTestId('project-version')).toHaveText('二期 · 动态视角')
  await expect(page.getByTestId('version-chip')).toHaveCount(0)
  await head(page).getByTestId('exit-sketch').click()
  await expect(page).toHaveURL(/#\/p\/h5p-arch-desk(\?|$)/)

  // 设计轮次（旧设计的轮次）：画布左上角版本胶囊，× 回到当前版本
  await openDesk(page, '/p/h5p-arch-desk/d/phase2-dynamic/r4')
  const chip = page.getByTestId('version-chip')
  await expect(chip).toContainText('二期 · 动态视角 · r4')
  await chip.getByRole('button', { name: '回到当前版本' }).click()
  await expect(page).toHaveURL(/#\/p\/h5p-arch-desk(\?|$)/)
  await expect(chip).toHaveCount(0)

  // 所有项目：回项目列表
  await openProjectMenu(page)
  await menu.getByRole('menuitem', { name: '所有项目' }).click()
  await expect(page).toHaveURL(/#\/$/)
})

test('验收 6.42 第 3 条（LY-5、PO-1 改写）：面包屑在画布页头，画布左上角是源码胶囊（没有 GIX 角标），不再有整行的源码提示条（TB-7、TB-8）', async ({
  page,
}) => {
  test.skip(!PILOT_FIXTURE, '独立仓库只带自项目描述，试点项目夹具不在')
  await openDesk(page, '/p/media-web-player?level=kit')
  const crumbs = head(page).locator('.crumbs')
  await expect(crumbs).toHaveText(/^根层\s*\/\s*播放器 Kit$/)
  await expect(crumbs.locator('.crumb').first()).toHaveAttribute('title', /media-platform Web 播放器/)
  await expect(title(page).locator('[data-todo-pill]')).toHaveCount(0)
  await expect(title(page).locator('[data-gix-pill]')).toHaveCount(0)
  // 源码胶囊贴着画布左上角
  const canvas = (await page.locator('.canvas-area').boundingBox())!
  const row = (await title(page).locator('.source-chip').boundingBox())!
  expect(row.x - canvas.x).toBeLessThan(20)
  expect(row.y - canvas.y).toBeLessThan(20)
  await expect(page.locator('.source-delta')).toHaveCount(0)
  // 源码胶囊：单击展开原文，再单击收起
  const chip = title(page).locator('.source-chip')
  await expect(chip).toHaveText(/^(描述落后 \d+ 个提交|描述的提交不在源码树中)$/)
  await chip.click()
  await expect(title(page).getByRole('status')).toContainText('描述基于')
  await chip.click()
  await expect(title(page).getByRole('status')).toHaveCount(0)
  // 面包屑返回根层
  await crumbs.locator('.crumb', { hasText: '根层' }).click()
  expect(query(page).get('level')).toBeNull()
  await expect(crumbs).toHaveText('根层')
})

test('验收 6.42 第 4 条：⌘K 打开搜索，选中结果后画布定位；Esc 关闭；「⋯」里有帮助与快捷键（TB-4、TB-5）', async ({ page }) => {
  test.skip(!PILOT_FIXTURE, '独立仓库只带自项目描述，试点项目夹具不在')
  await openDesk(page, '/p/media-web-player')
  await page.keyboard.press('ControlOrMeta+k')
  const palette = page.getByRole('dialog', { name: '搜索模块' })
  await expect(palette).toBeVisible()
  await expect(palette.getByRole('textbox', { name: '搜索模块' })).toBeFocused()
  // 面板在画布页头中央下拉
  const barBox = (await head(page).boundingBox())!
  const pBox = (await palette.boundingBox())!
  expect(Math.abs(pBox.x + pBox.width / 2 - (barBox.x + barBox.width / 2))).toBeLessThan(2)
  expect(pBox.y).toBeGreaterThanOrEqual(barBox.y + barBox.height)
  await page.keyboard.type('会话内核')
  await expect(palette.locator('li').first()).toContainText('播放器 Kit')
  await page.keyboard.press('Enter')
  await expect(palette).toHaveCount(0)
  await expect.poll(() => query(page).get('sel')).toBe('m:kit.kernel')
  expect(query(page).get('level')).toBe('kit')
  // ⌕ 打开，Esc 关闭；再按 ⌘K 也关闭
  await head(page).getByRole('button', { name: '搜索模块' }).click()
  await expect(palette).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(palette).toHaveCount(0)
  await page.keyboard.press('ControlOrMeta+k')
  await expect(palette).toBeVisible()
  await page.keyboard.press('ControlOrMeta+k')
  await expect(palette).toHaveCount(0)

  await head(page).getByRole('button', { name: '更多' }).click()
  const more = page.getByRole('menu', { name: '更多' })
  // 波 3 G（IA-14）：提交历史也在「⋯」；第二十九轮 ui-say 加「自测」
  await expect(more.getByRole('menuitem')).toHaveText([/提交历史/, '自测', /怎么读这张图/, '快捷键'])
  await more.getByRole('menuitem', { name: '快捷键' }).click()
  const guide = page.getByRole('dialog', { name: '怎么读这张图' })
  await expect(guide.locator('[data-section="keys"]')).toBeInViewport()
  await expect(guide.locator('[data-section="keys"]')).toContainText('⌘K / Ctrl+K')
})
