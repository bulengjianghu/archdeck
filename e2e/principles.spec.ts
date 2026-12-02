/**
 * 第二十九轮 ui-principle：原则页（高保真 ① ② ③ ④ ⑤a ⑤b ⑥ ⑦ ⑧ ⑮ ⑰ ⑱）的主路径。
 * 端点用路由桩（e2e/principlesStub.ts，临时）；设 R29_SHOTS=<目录> 时每张存一张 1440×900 截图对照画板。
 */
import path from 'node:path'
import { expect, test, type Page } from '@playwright/test'
import { openDesk, sidePage, views, waitSettled } from './helpers'
import { stubPrinciples } from './principlesStub'

const P = '/p/h5p-arch-desk'
const shot = async (page: Page, name: string) => {
  const dir = process.env.R29_SHOTS
  if (!dir) return
  await page.waitForTimeout(400)
  await page.screenshot({ path: path.join(dir, `${name}.png`) })
}
const tab = (page: Page, label: string) =>
  views(page)
    .locator('[role="tab"], .tab')
    .filter({ hasText: new RegExp(`^\\s*${label}`) })
    .first()

test.describe('原则页（桩数据）', () => {
  test.beforeEach(async ({ page }) => stubPrinciples(page))

  test('① 无选中：原则页 + 支撑 / 履历 / 核对，覆盖胶囊', async ({ page }) => {
    await openDesk(page, P)
    await sidePage(page, 'principles')
    const pp = page.getByTestId('principle-page')
    await expect(pp).toContainText('感知')
    await expect(pp).toContainText('意图·描述·代码分开')
    await expect(views(page)).toContainText('支撑')
    await expect(views(page)).toContainText('履历')
    await waitSettled(page)
    await shot(page, '01-main')
  })

  test('② 选中原则：透镜描边 + 支撑', async ({ page }) => {
    await openDesk(page, `${P}?sel=pr:SP2`)
    await expect(page.getByTestId('principle-page')).toBeVisible()
    await expect(page.locator('.pnode.lens-in').first()).toBeVisible()
    await expect(views(page)).toContainText('意图·描述·代码分开')
    await waitSettled(page)
    await shot(page, '02-principle-sel')
  })

  test('③ 选中结论：版本、为了、落点', async ({ page }) => {
    await openDesk(page, `${P}?sel=cl:0019-1`)
    await expect(views(page)).toContainText('界面只看、问、说、认可')
    await expect(views(page)).toContainText('页面只追加人拥有的文件')
    await waitSettled(page)
    await shot(page, '03-conclusion-sel')
  })

  test('④ 核对：原则类件与提示', async ({ page }) => {
    await openDesk(page, P)
    await sidePage(page, 'principles')
    await tab(page, '核对').click()
    await expect(page.getByTestId('principle-check')).toContainText('29 条结论还没有落到')
    await shot(page, '04-health')
  })

  test('⑤a 履历：主题筛选与悬停光晕', async ({ page }) => {
    await openDesk(page, `${P}?sel=pr:SP2`)
    await tab(page, '履历').click()
    const ev = page.getByTestId('evolution-doc')
    await expect(ev).toContainText('定位脱钩')
    await ev.locator('[data-event="dethrone"]').hover()
    await expect(page.locator('.pnode.p-hov').first()).toBeVisible()
    await shot(page, '05a-evolution')
  })

  test('⑤b 设计事件：改了什么 + 地图差异', async ({ page }) => {
    await openDesk(page, `${P}?sel=ds:dethrone`)
    await expect(page.getByTestId('event-doc')).toContainText('被接替')
    await expect(page.locator('.pnode.pdiff-add, .pnode.pdiff-mod').first()).toBeVisible()
    await waitSettled(page)
    await shot(page, '05b-event-sel')
  })

  test('⑥ 对比基线：变 N 与胶囊', async ({ page }) => {
    await openDesk(page, `${P}?sel=pr:SP2&cmp=2026-11-27`)
    await expect(page.getByTestId('principle-page')).toContainText('变')
    await expect(page.locator('.pnode.pdiff-mod').first()).toBeVisible()
    await waitSettled(page)
    await shot(page, '06-compare')
  })

  test('⑧ ⌘K：目标 / 原则 / 结论分组', async ({ page }) => {
    await openDesk(page, P)
    await page.getByRole('button', { name: '搜索模块' }).click()
    await page.getByRole('textbox', { name: '搜索模块' }).fill('确认')
    const pal = page.getByRole('dialog', { name: '搜索模块' })
    await expect(pal).toContainText('原则')
    await expect(pal).toContainText('未确认即主张')
    await expect(pal).toContainText('确认层记录人认可的描述')
    await shot(page, '08-search')
    await pal.locator('[data-hit="pr:SP3"]').click()
    await expect(page).toHaveURL(/sel=pr(:|%3A)SP3/)
  })

  test('⑮ 选中模块：描述里的「为什么」', async ({ page }) => {
    await openDesk(page, `${P}?sel=m:model.governance`)
    await tab(page, '描述').click()
    const why = page.getByTestId('module-why')
    await expect(why).toContainText('确认层记录人认可的描述')
    await expect(why).toContainText('未确认即主张')
    await why.scrollIntoViewIfNeeded()
    await shot(page, '15-map-why')
  })

  test('⑰ ⑱ 来源原文：按段看抽出的结论，占满阅读', async ({ page }) => {
    await openDesk(page, P)
    await sidePage(page, 'files')
    const g = page.getByTestId('source-groups')
    await expect(g).toContainText('来源 · 只读')
    await g.locator('[data-source="docs/adr/0019-human-owned-writes.md"]').click()
    const doc = page.getByTestId('source-doc')
    await expect(doc).toContainText('写入只有一个出口')
    await expect(doc).toContainText('来源改过')
    await doc.locator('.para').nth(1).hover()
    await shot(page, '17-source-doc')
    await page.getByTestId('source-wide').click()
    await shot(page, '18-source-wide')
    await page.keyboard.press('Escape')
    await expect(page.getByTestId('source-wide')).toHaveText(/占满阅读/)
  })
})

test('⑦ 没有原则链：空态不写 0', async ({ page }) => {
  await openDesk(page, P)
  await sidePage(page, 'principles')
  await expect(page.getByTestId('principle-page')).toContainText('未写')
  await shot(page, '07-empty')
})
