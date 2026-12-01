/**
 * 视图区「履历」标签（第二十八轮 PO-1、IA-22，ADR-0095、ADR-0098：不再读 GIX）：选中模块后列出改过它的提交——
 * 来源是源码的提交记录（与模块面板「提交历史」同一份），不发任何 /api/gix 请求。读冻结快照（L54）。
 */
import { expect, test, type Page } from '@playwright/test'
import { LOAD_BUDGET, openDesk, views } from './helpers'

const historyTab = (page: Page) => views(page).locator('.tab[data-view-tab="history"]')
const history = (page: Page) => views(page).locator('[data-testid="history-doc"]')

test('PO-1：履历按提交记录列「最近改它的提交 N 次」，不问 GIX；没有选中模块时说明', async ({ page }) => {
  const gix: string[] = []
  await page.route('**/api/gix/**', route => (gix.push(route.request().url()), route.abort()))
  await openDesk(page, '/p/h5p-arch-desk')
  await historyTab(page).click()
  await expect(history(page)).toBeVisible()
  await expect(history(page).getByTestId('history-none')).toContainText('选中一个模块')
  await openDesk(page, '/p/h5p-arch-desk?sel=m:state')
  await historyTab(page).click()
  await expect(history(page).getByTestId('history-head')).toContainText('最近改它的提交', { timeout: LOAD_BUDGET })
  await expect(history(page)).not.toContainText('GIX')
  expect(gix).toEqual([])
})
