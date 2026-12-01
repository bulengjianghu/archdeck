/**
 * 矩阵（第二十六轮 · 线 D，ADR-0084；需求 2-3、1-7b）：挂在视图区「矩阵」标签；跟随画布三态；单击 = 选中那一束进地址栏（b:）、悬停提示在矩阵下方；
 * 根层按层汇总、呈现层按带汇总加本体行；从画布「+N 条未画」跳来是定位态。数字来自冻结快照（L54）。
 */
import { expect, test, type Page } from '@playwright/test'
import { DESK_TWO_BANDS, openDesk, query, showView, sketchOn, views } from './helpers'

const matrix = (page: Page) => views(page).locator('[data-testid="matrix"]')
const cell = (page: Page, row: string, col: string) => matrix(page).locator(`td[data-cell="${row}|${col}"]`)

test('MX-2、MX-4：DeskState 的矩阵——呈现层 → 浏览 64 条（第二十七轮快照 2026-11-20）；悬停提示在矩阵下方；单击 = 选中那一束（sel=b:），格上深色描边', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await openDesk(page, '/p/h5p-arch-desk?level=state.desk')
  await showView(page, 'matrix')
  await expect(matrix(page).locator('.follow')).toContainText('跟随画布：主张（交互条数）')
  const c = cell(page, 'boundary:present', 'state.desk.browse')
  await expect(c).toHaveText('64')
  await expect(matrix(page).locator('tr[data-row="boundary:present"] td.total')).toHaveText('85')
  await c.hover()
  await expect(matrix(page).locator('[data-testid="matrix-tip"]')).toContainText('呈现层 → 浏览 · 64 条')
  await c.click()
  await expect.poll(() => query(page).get('sel')).toBe('b:boundary:present=>state.desk.browse')
  await expect(c).toHaveCSS('outline-style', 'solid')
})

test('MX-3：矩阵跟随画布三态——切到事实态格里换成依赖条数，对照态加差异记号（读 facts.contrast）', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await openDesk(page, '/p/h5p-arch-desk?level=state.desk')
  await showView(page, 'matrix')
  await expect(cell(page, 'boundary:present', 'state.desk.browse')).toHaveText('64')
  await page.getByRole('group', { name: '线' }).getByRole('button', { name: /事实/ }).click()
  await expect.poll(() => query(page).get('v')).toBe('f')
  await expect(matrix(page).locator('.follow')).toContainText('事实（依赖条数）')
  await expect(cell(page, 'boundary:present', 'state.desk.browse')).not.toHaveText('64')
  await page.getByRole('group', { name: '线' }).getByRole('button', { name: /对照/ }).click()
  await expect(matrix(page).locator('.follow')).toContainText('对照')
  await expect(cell(page, 'boundary:present', 'state.desk.browse')).toContainText('64')
  await expect(matrix(page).locator('td.cell .mark.none').first()).toBeVisible()
})

test('MX-8、2-3d：根层按层汇总，单击层对层的格进地址栏（sel=b:）；呈现层撤分层后仍有本体一行；接入层按带汇总、可展开存取件带（第二十七轮）', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await openDesk(page, '/p/h5p-arch-desk')
  await showView(page, 'matrix')
  await expect(matrix(page).locator('.follow')).toContainText('按层汇总')
  await cell(page, 'present', 'state').click()
  await expect.poll(() => query(page).get('sel')).toBe('b:present=>state')
  await page.setViewportSize({ width: 1600, height: 900 })
  await openDesk(page, '/p/h5p-arch-desk?level=present')
  await showView(page, 'matrix')
  await expect(matrix(page).locator('tr[data-row="@body"] th')).toHaveAttribute('title', '本体（呈现层自己）')
  // 第二十七轮：呈现层撤分层（裁决 25），按带汇总改在接入层看——存取件（access.store）一条带有 6 个子模块
  await openDesk(page, '/p/h5p-arch-desk?level=access')
  await showView(page, 'matrix')
  await expect(matrix(page).locator('.follow')).toContainText('按带汇总')
  await expect(matrix(page).getByRole('button', { name: /展开存取件带/ })).toBeVisible()
})

// IA-7①（ADR-0095，W1）：「+N 条折叠中」不是关系总览的入口——多成员带的带内直连两端都画着时不算折叠，不出这个入口（DESK_TWO_BANDS 草图）
// IA-17（D 表，dock 线）：设计里视图区只有图解、检视，没有关系总览（浏览里的定位态见 io.spec IO-8）
test('IA-7①、IA-17：多成员带的带内直连两端都画着，不算「折叠中」，不出「+N 条折叠中」也不跳矩阵；设计里没有关系总览', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  const { restore } = await sketchOn(page, 'zz-e2e-b-mx9', { strata: DESK_TWO_BANDS })
  try {
    await expect(page.locator('.vue-flow__node-band').first()).toBeVisible()
    const pill = page.getByTestId('folded-pill')
    // 有一端折进「+N」时才计；点开是展开相关的层、不是矩阵
    if (await pill.count()) {
      await pill.click()
      await expect(pill).toHaveCount(0)
    }
    await expect(page.locator('[data-view-tab="matrix"] [role="tab"][aria-selected="true"]')).toHaveCount(0)
    await expect(views(page).locator('.tab[data-view-tab]')).toHaveCount(2)
    await expect(matrix(page)).toHaveCount(0)
  } finally {
    await restore()
  }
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
