/**
 * 第二十九轮 ui-principle：原则页（高保真 ① ② ③ ④ ⑤a ⑥ ⑦ ⑧ ⑮ ⑰ ⑱）的主路径，经真端点（vite/principlesRoutes.ts）读
 * 原则目录的冻结副本（tests/fixtures/principles/，e2e/modelRoot.ts 放进冻结的本项目）。
 * 设 R29_SHOTS=<目录> 时每张存一张 1440×900 截图对照画板；再设 R29_BASE=<地址>（如走查 / 开发服务）就在那份数据上拍。
 */
import path from 'node:path'
import { expect, test, type Page } from '@playwright/test'
import { openDesk, sidePage, views, waitSettled } from './helpers'

if (process.env.R29_BASE) test.use({ baseURL: process.env.R29_BASE })

const P = '/p/h5p-arch-desk'
const shot = async (page: Page, name: string) => {
  const dir = process.env.R29_SHOTS
  if (!dir) return
  await page.waitForTimeout(500)
  await page.screenshot({ path: path.join(dir, `${name}.png`) })
}
const tab = (page: Page, label: string) =>
  views(page)
    .locator('[role="tab"], .tab')
    .filter({ hasText: new RegExp(`^\\s*${label}`) })
    .first()

test('① 无选中：原则页 + 支撑 / 履历 / 核对，覆盖胶囊', async ({ page }) => {
  await openDesk(page, P)
  await sidePage(page, 'principles')
  const pp = page.getByTestId('principle-page')
  await expect(pp).toContainText('感知')
  await expect(pp).toContainText('意图·描述·代码分开')
  await expect(views(page)).toContainText('支撑')
  await expect(views(page)).toContainText('履历')
  await expect(page.getByTestId('principle-coverage')).toContainText('覆盖')
  await waitSettled(page)
  await shot(page, '01-main')
})

test('② 选中原则：透镜描边 + 支撑', async ({ page }) => {
  await openDesk(page, `${P}?sel=pr:SP2`)
  await expect(page.getByTestId('principle-page')).toBeVisible()
  await expect(page.getByTestId('principle-pill')).toContainText('按原则看')
  // 落点由模块的 conclusions 反推：冻结快照早于原则链，没有落点就没有描边；在活数据上（R29_BASE）才查描边
  if (process.env.R29_BASE) await expect(page.locator('.pnode.lens-in').first()).toBeVisible()
  await expect(views(page)).toContainText('意图·描述·代码分开')
  await waitSettled(page)
  await shot(page, '02-principle-sel')
})

test('③ 选中结论：版本与支撑路径', async ({ page }) => {
  await openDesk(page, `${P}?sel=cl:0080-7`)
  await expect(views(page)).toContainText('位置不归人')
  await expect(views(page)).toContainText('第 1 版')
  await waitSettled(page)
  await shot(page, '03-conclusion-sel')
})

test('④ 核对：原则类件分组', async ({ page }) => {
  await openDesk(page, P)
  await sidePage(page, 'principles')
  await tab(page, '核对').click()
  await expect(page.getByTestId('principle-check')).toBeVisible()
  await expect(page.getByTestId('principle-check-sub')).toContainText('原则类')
  await shot(page, '04-health')
})

test('⑤a 履历：主题筛选', async ({ page }) => {
  await openDesk(page, `${P}?sel=pr:SP2`)
  await tab(page, '履历').click()
  const ev = page.getByTestId('evolution-doc')
  await expect(ev.locator('.evr').first()).toBeVisible()
  await expect(ev.getByRole('group', { name: '主题筛选' })).toContainText('全部主题')
  await shot(page, '05a-evolution')
})

test('⑥ 对比：「…」菜单选基线，胶囊与支撑同一个基线', async ({ page }) => {
  await openDesk(page, `${P}?sel=pr:SP2`)
  await page.getByRole('button', { name: '更多' }).click()
  await page.getByTestId('compare-open').click()
  await page.locator('[data-base]').first().click()
  await expect(page).toHaveURL(/cmp=/)
  await expect(page.getByTestId('principle-pill')).toContainText('对比')
  await waitSettled(page)
  await shot(page, '06-compare')
})

test('⑧ ⌘K：目标 / 原则 / 结论分组，单击换主语', async ({ page }) => {
  await openDesk(page, P)
  await page.getByRole('button', { name: '搜索模块' }).click()
  await page.getByRole('textbox', { name: '搜索模块' }).fill('主张')
  const pal = page.getByRole('dialog', { name: '搜索模块' })
  await expect(pal).toContainText('原则')
  await expect(pal).toContainText('未确认只是主张')
  await shot(page, '08-search')
  await pal.locator('[data-hit="pr:SP3"]').click()
  await expect(page).toHaveURL(/sel=pr(:|%3A)SP3/)
})

test('⑮ 选中模块：描述里的「为什么」', async ({ page }) => {
  await openDesk(page, `${P}?sel=m:model.governance`)
  await tab(page, '描述').click()
  const why = page.getByTestId('module-why')
  // 冻结快照的模块没有 conclusions：写「无原则」；活数据上是结论 → 原则 → 目标
  if (process.env.R29_BASE) {
    await expect(why.locator('.why-step[data-kind="结论"]')).toBeVisible()
    await expect(why.locator('.why-step[data-kind="目标"]')).toBeVisible()
  } else await expect(why.getByTestId('module-unrooted')).toBeVisible()
  await why.scrollIntoViewIfNeeded()
  await shot(page, '15-map-why')
})

test('⑰ ⑱ 来源原文：按段看抽出的结论，占满阅读；已由结构取代', async ({ page }) => {
  await openDesk(page, P)
  await sidePage(page, 'files')
  const g = page.getByTestId('source-groups')
  await expect(g).toContainText('来源 · 只读')
  await g.getByTestId('replaced-toggle').click()
  await expect(g.locator('[data-replaced="docs/03-architecture.md"]')).toContainText('接替')
  await g.locator('[data-source]').first().click()
  const doc = page.getByTestId('source-doc')
  await expect(doc.locator('.para').first()).toBeVisible()
  await doc.locator('.para').first().hover()
  await shot(page, '17-source-doc')
  await page.getByTestId('source-wide').click()
  await shot(page, '18-source-wide')
  await page.keyboard.press('Escape')
  await expect(page.getByTestId('source-wide')).toHaveText(/占满阅读/)
})

test('⑦ 没有原则链：空态不写 0', async ({ page }) => {
  // 只这一条假装项目没有原则目录（端点 404）
  await page.route(/\/api\/principles\?/, route => route.fulfill({ status: 404, contentType: 'application/json', body: '{"error":{"code":"anchor"}}' }))
  await openDesk(page, P)
  await sidePage(page, 'principles')
  await expect(page.getByTestId('principle-page')).toContainText('未写')
  await shot(page, '07-empty')
})
