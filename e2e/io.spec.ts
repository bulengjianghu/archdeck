/**
 * IO-1–IO-8（ADR-0085，需求 2-2）：视图区「输入输出」——端口行挂进视图区、单击端口 = 选中（地址栏 p:）、悬停走统一通道、
 * 一层只画边界并「层内 N 条」定位矩阵、下钻同模块、根层置灰。读冻结快照（L54）。
 */
import { expect, test, type Page } from '@playwright/test'
import { activeTab, openDesk, query, showView, views } from './helpers'

const ioTab = (page: Page) => views(page).locator('.tab[data-view-tab="io"]')
const io = (page: Page) => views(page).locator('[data-testid="io-doc"]')

/** IA-17、IA-19：输入输出不常驻——从描述「在别处看 · 看接口来去 ›」开在预览位 */
async function openIo(page: Page) {
  await showView(page, 'io')
  await expect(io(page)).toBeVisible()
}

test('IO-1、IO-5 选中「浏览」：端口行；单击端口 = 选中 p:，只亮来去方；悬停端口写统一悬停', async ({ page }) => {
  await openDesk(page, '/p/h5p-arch-desk?level=state.desk&sel=m:state.desk.browse')
  await openIo(page)
  const ports = io(page).locator('[data-port]')
  await expect(ports.first()).toBeVisible()
  const keys = await ports.evaluateAll(bs => bs.map(b => b.getAttribute('data-port')!))
  // 伪端口（本体 · 表面未描述）在最后
  expect(keys.at(-1)).toBe('state.desk.browse#body')
  await expect(io(page).locator('[data-port="state.desk.browse#body"]')).toContainText('表面未描述')
  // 端口一端不画箭头：端口行里没有 svg 连线
  await expect(io(page).locator('svg')).toHaveCount(0)

  // 悬停走统一通道：写进状态再亮回到这一行
  const first = ports.first()
  await first.hover()
  await expect(first).toHaveClass(/hov/)

  // 单击 = 选中：地址栏 p:，那一行高亮、其他行淡显，一行说明
  await first.click()
  await expect.poll(() => query(page).get('sel')).toBe(`p:${keys[0]}`)
  await expect(first).toHaveClass(/\bon\b/)
  await expect(ports.nth(keys.length - 1)).toHaveClass(/dim/)
  await expect(io(page).locator('.io-summary')).toContainText('选中端口')
  // 端口选中时输入输出仍是「浏览」的端口行（IO-5）
  expect(await ports.evaluateAll(bs => bs.map(b => b.getAttribute('data-port')!))).toEqual(keys)
})

test('IO-3、IO-8 DeskState 一层：只画边界、分组、没有边界交互一行；「层内 N 条」打开矩阵定位', async ({ page }) => {
  await openDesk(page, '/p/h5p-arch-desk?level=state.desk')
  await openIo(page)
  // 第二十七轮（ADR-0090 裁决 29）：五个同步适配器收成 state.desk.sync 一个节点、有外部入口——这一级四个子模块全在「有外部入口」一组，没有「只有外部出口」组与「没有边界交互」行
  await expect(io(page).locator('.io-sec')).toHaveText(['有外部入口'])
  await expect(io(page).locator('.io-idle')).toHaveCount(0)
  // Codex F8：冻结快照 2026-11-20 上断言确定数（不是「任何数字都行」）
  await expect(io(page).locator('[data-member="state.desk.sync"] .io-member .num')).toHaveText('入 7 · 出 3')
  await expect(io(page).locator('[data-member="state.desk.browse"] .io-member .num')).toHaveText('入 64 · 出 34')
  await expect(io(page).locator('.io-inner')).toHaveText(/^层内 8 条\s*关系总览 ›$/)
  await io(page).locator('.io-inner').click()
  await expect(activeTab(page, 0)).toHaveAttribute('data-view-tab', 'matrix')
  // C7 定位态（原 MX-9 在设计里测，设计里已没有关系总览）：定位条与表头「▸」
  await expect(views(page).locator('[data-testid="matrix-locate"]')).toBeVisible()
  await expect(views(page).locator('tr[data-row] th').filter({ hasText: /^▸/ }).first()).toBeVisible()
  // 定位不是选中：地址栏不变
  expect(query(page).get('sel')).toBeNull()
})

test('IO-1 下钻进「浏览」：同模块的端口行；根层 IO-6 置灰', async ({ page }) => {
  await openDesk(page, '/p/h5p-arch-desk?level=state.desk.browse')
  await openIo(page)
  await expect(io(page).locator('[data-port="state.desk.browse#body"]')).toBeVisible()
  await expect(io(page).locator('.io-head')).toContainText('框外调入')

  // 根层（主语是系统）没有「看接口来去」入口；预览位里的输入输出回到根层时写不可用的原因
  await openDesk(page, '/p/h5p-arch-desk')
  // 预览位里开着的输入输出随到根层，写不可用的原因
  await expect(ioTab(page)).toHaveClass(/\bon\b/)
  await expect(views(page).getByTestId('view-unavailable')).toHaveText('根层不提供输入输出')
  await views(page).locator('.tab[data-view-tab="description"] .lbl').click()
  await expect(views(page).getByTestId('open-io')).toHaveCount(0)
})

test('E4（88 N2）根层选中一个模块：「看接口来去 ›」跟着选中走，打开那个模块的接口', async ({ page }) => {
  await openDesk(page, '/p/h5p-arch-desk?sel=m:present')
  await views(page).locator('.tab[data-view-tab="description"] .lbl').click()
  await views(page).getByTestId('open-io').click()
  await expect(io(page)).toBeVisible()
  await expect(views(page).getByTestId('view-unavailable')).toHaveCount(0)
  await expect(io(page).locator('[data-port], [data-member]').first()).toBeVisible()
})
