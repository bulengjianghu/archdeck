/**
 * 矩阵（第二十六轮 · 线 D，ADR-0084；需求 2-3、1-7b）：挂在视图区「矩阵」标签；跟随画布三态；单击 = 选中那一束进地址栏（b:）、悬停提示在矩阵下方；
 * 根层按层汇总、呈现层按带汇总加本体行；从画布「+N 条未画」跳来是定位态。数字来自冻结快照（L54）。
 */
import { expect, test, type Page } from '@playwright/test'
import { openDesk, query, showView, views } from './helpers'

const matrix = (page: Page) => views(page).locator('[data-testid="matrix"]')
const cell = (page: Page, row: string, col: string) => matrix(page).locator(`td[data-cell="${row}|${col}"]`)

test('MX-2、MX-4：DeskState 的矩阵——呈现层 → 浏览 63 条；悬停提示在矩阵下方；单击 = 选中那一束（sel=b:），格上深色描边', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await openDesk(page, '/p/h5p-arch-desk?level=state.desk')
  await showView(page, 'matrix')
  await expect(matrix(page).locator('.follow')).toContainText('跟随画布：主张（交互条数）')
  const c = cell(page, 'boundary:present', 'state.desk.browse')
  await expect(c).toHaveText('63')
  await expect(matrix(page).locator('tr[data-row="boundary:present"] td.total')).toHaveText('81')
  await c.hover()
  await expect(matrix(page).locator('[data-testid="matrix-tip"]')).toContainText('呈现层 → 浏览 · 63 条')
  await c.click()
  await expect.poll(() => query(page).get('sel')).toBe('b:boundary:present=>state.desk.browse')
  await expect(c).toHaveCSS('outline-style', 'solid')
})

test('MX-3：矩阵跟随画布三态——切到事实态格里换成依赖条数，对照态加差异记号（读 facts.contrast）', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await openDesk(page, '/p/h5p-arch-desk?level=state.desk')
  await showView(page, 'matrix')
  await expect(cell(page, 'boundary:present', 'state.desk.browse')).toHaveText('63')
  await page.getByRole('group', { name: '线' }).getByRole('button', { name: /事实/ }).click()
  await expect.poll(() => query(page).get('v')).toBe('f')
  await expect(matrix(page).locator('.follow')).toContainText('事实（依赖条数）')
  await expect(cell(page, 'boundary:present', 'state.desk.browse')).not.toHaveText('63')
  await page.getByRole('group', { name: '线' }).getByRole('button', { name: /对照/ }).click()
  await expect(matrix(page).locator('.follow')).toContainText('对照')
  await expect(cell(page, 'boundary:present', 'state.desk.browse')).toContainText('63')
  await expect(matrix(page).locator('td.cell .mark.none').first()).toBeVisible()
})

test('MX-8、2-3d：根层按层汇总，单击层对层的格进地址栏（sel=b:）；呈现层按带汇总，有本体一行', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await openDesk(page, '/p/h5p-arch-desk')
  await showView(page, 'matrix')
  await expect(matrix(page).locator('.follow')).toContainText('按层汇总')
  await cell(page, 'present', 'state').click()
  await expect.poll(() => query(page).get('sel')).toBe('b:present=>state')
  await openDesk(page, '/p/h5p-arch-desk?level=present')
  await showView(page, 'matrix')
  await expect(matrix(page).locator('.follow')).toContainText('按带汇总')
  await expect(matrix(page).locator('tr[data-row="@body"] th')).toContainText('本体（呈现层自己）')
  await expect(matrix(page).getByRole('button', { name: /展开区块带/ })).toBeVisible()
})

test('MX-9、1-7d：从画布「+N 条未画」单击跳来——矩阵标签打开，定位条与整行淡紫底加「▸」', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await openDesk(page, '/p/h5p-arch-desk?level=state.desk')
  await page.locator('[data-testid="undrawn-pill"]').click()
  await expect(matrix(page).locator('[data-testid="matrix-locate"]')).toBeVisible()
  await expect(matrix(page).locator('tr[data-row="state.desk.browse"] th')).toHaveText(/^▸/)
})

test('审核 86 · I5：缺省宽度、对照态「下一处」——矩阵的格仍在，细节放到矩阵下方，标题写选中的那一束（带名 ⇒ 带名）', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await openDesk(page, '/p/h5p-arch-desk?level=state.desk&v=c')
  await showView(page, 'matrix')
  await page.locator('[data-testid="place-next"]:visible').first().click()
  await expect(matrix(page).locator('.body')).toHaveClass(/below/)
  await expect(cell(page, 'boundary:present', 'state.desk.browse')).toBeVisible()
  const title = matrix(page).locator('[data-testid="matrix-detail"] .d-title')
  await expect(title).toContainText('⇒')
  const [from, to] = decodeURIComponent(query(page).get('sel') ?? '')
    .replace(/^b:/, '')
    .split('=>')
  expect(from && to).toBeTruthy()
})
