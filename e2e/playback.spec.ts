/**
 * 回放主路径（LY-6、LY-11，第二十二轮波 4：运行视角并入交互）：回放 = 交互视角 + 一个场景，入口只有侧栏「场景」页（LY-37，ADR-0092：页头不再有「场景 ▾」）。
 * 从侧栏场景页选场景 → ← → 逐步 → 切到事实态不退出场景（LY-6a 第二十六轮修订，ADR-0083）→ ✕ 退出、从侧栏再进 → ✕ 退出；进出场景时视图区按情境的固定排布（ADR-0067、LY-26），退出回到进场景前选中的标签。
 */
import { expect, test } from '@playwright/test'
import { activeTab, openDesk, openFilters, query, sidebar, sidePage, viewTab, views, waitSettled } from './helpers'

const seg = (page: import('@playwright/test').Page, mode: 'structure' | 'interaction') =>
  page.locator(`[data-head="canvas"] [data-lens="${mode === 'structure' ? 'fact' : 'claim'}"]`)
const chip = (page: import('@playwright/test').Page) => page.locator('[data-scene-chip]')
const position = (page: import('@playwright/test').Page) => page.locator('[data-head="views"] .id')

test('回放主路径：侧栏场景页选场景 → ← → 逐步 → 切事实态仍在场景 → ✕ 退出 → 侧栏再进 → ✕ 退出；排布按情境固定（ADR-0067、LY-26）', async ({ page }) => {
  await openDesk(page, '/p/h5p-arch-desk')
  await waitSettled(page)
  // 自由排布：一组〔输入输出 矩阵 │ 图解 描述 核对〕，没有时序图、没有下组（LY-26）
  await expect(viewTab(page, 'sequence')).toHaveCount(0)
  await expect(views(page).locator('[data-group="1"]')).toHaveCount(0)

  // 1. 侧栏场景页选场景：进入回放（交互视角 + 场景），视图区换成场景排布；页头出「▶ 场景名 · 开头 ✕」（LY-37）
  await expect(chip(page)).toHaveCount(0)
  await sidePage(page, 'scenes')
  const pop0 = await openFilters(page)
  await pop0.getByRole('group', { name: '范围' }).getByRole('button', { name: /^全部/ }).click()
  await sidebar(page).locator('[data-side-filter]').click()
  await sidebar(page).locator('.scenario-list .item', { hasText: '打开场景并回放' }).click()
  await expect.poll(() => query(page).get('sc')).toBe('sc.open-and-play')
  await expect(chip(page)).toHaveClass(/\bon\b/)
  await expect(chip(page).locator('[data-scene-name]')).toHaveText(/^\s*▶ 打开场景并回放 · 开头\s*$/)
  await expect(seg(page, 'interaction')).toHaveClass(/\bon\b/)
  await expect(activeTab(page, 0)).toHaveAttribute('data-view-tab', 'sequence')
  // 场景排布（LY-26）：上组时序图 输入输出 矩阵，下组图解 描述 核对
  await expect(activeTab(page, 1)).toHaveAttribute('data-view-tab', 'explainer')
  await expect(views(page).locator('[data-group="0"] .tabs > .tab')).toHaveCount(3)
  await expect(page.locator('.player-bar')).toBeVisible()

  // 2. → → ←：逐步，主语条写进度，地址带 step
  await page.locator('[data-region="canvas"]').click({ position: { x: 20, y: 300 } })
  await page.keyboard.press('ArrowRight')
  await expect(position(page)).toHaveText(/^第 1 \//)
  await page.keyboard.press('ArrowRight')
  await expect(position(page)).toHaveText(/^第 2 \//)
  await page.keyboard.press('ArrowLeft')
  await expect(position(page)).toHaveText(/^第 1 \//)
  await expect(chip(page).locator('[data-scene-step]')).toHaveText('· 第 1 步')
  expect(query(page).get('step')).toBeTruthy()
  // 回放中单击「交互」无动作
  await seg(page, 'interaction').click()
  expect(query(page).get('sc')).toBe('sc.open-and-play')

  // 场景中人切到别的标签不被拉回（LY-9c）：下组切到核对，换步后仍是核对；时序图不可关
  await viewTab(page, 'check').click()
  await page.keyboard.press('ArrowRight')
  await expect(activeTab(page, 1)).toHaveAttribute('data-view-tab', 'check')
  await expect(viewTab(page, 'sequence').locator('.x')).toHaveCount(0)

  // 3. 切到事实态：不退出场景，当前步仍是主语（LY-6a 修订、裁决 26）；再回主张；✕ 退出回到自由排布、进场景前选中的图解（LY-11e）
  const stepBefore = query(page).get('step')
  await seg(page, 'structure').click()
  await expect.poll(() => query(page).get('v')).toBe('f')
  expect(query(page).get('sc')).toBe('sc.open-and-play')
  expect(query(page).get('step')).toBe(stepBefore)
  await expect(position(page)).toHaveText(/^第 2 \//)
  await expect(page.locator('.player-bar')).toBeVisible()
  await seg(page, 'interaction').click()
  await expect.poll(() => query(page).get('v')).toBeNull()
  await chip(page).getByRole('button', { name: '退出场景' }).click()
  await expect.poll(() => query(page).get('sc')).toBeNull()
  await expect(page.locator('.player-bar')).toHaveCount(0)
  await expect(viewTab(page, 'sequence')).toHaveCount(0)
  await expect(viewTab(page, 'check')).toHaveCount(1)
  await expect(activeTab(page, 0)).toHaveAttribute('data-view-tab', 'explainer')
  await expect(views(page).locator('[data-group="1"]')).toHaveCount(0)

  // 4. 侧栏「场景」页再进：同一个场景，上组又是时序图且选中（LY-9c），下组恢复上次离开时的核对（LY-11e）
  await sidePage(page, 'scenes')
  const pop = await openFilters(page)
  await pop.getByRole('group', { name: '范围' }).getByRole('button', { name: /^全部/ }).click()
  await sidebar(page).locator('[data-side-filter]').click()
  await sidebar(page).locator('.scenario-list .item', { hasText: '打开场景并回放' }).click()
  await expect.poll(() => query(page).get('sc')).toBe('sc.open-and-play')
  await expect(activeTab(page, 0)).toHaveAttribute('data-view-tab', 'sequence')
  await expect(activeTab(page, 1)).toHaveAttribute('data-view-tab', 'check')

  // 5. ✕ 退出：三态不变（主张），自由排布
  await chip(page).getByRole('button', { name: '退出场景' }).click()
  await expect.poll(() => query(page).get('sc')).toBeNull()
  await expect(seg(page, 'interaction')).toHaveClass(/\bon\b/)
  await expect(viewTab(page, 'sequence')).toHaveCount(0)
  await expect(views(page).locator('[data-group="1"]')).toHaveCount(0)
  await expect(page.locator('.player-bar')).toHaveCount(0)
})
