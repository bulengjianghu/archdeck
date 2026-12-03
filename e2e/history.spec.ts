/**
 * 视图区「履历」标签（第二十八轮 PO-1、IA-22，ADR-0095、ADR-0098：不再读 GIX）：选中模块后列出改过它的提交——
 * 来源是源码的提交记录（与模块面板「提交历史」同一份），不发任何 /api/gix 请求。读冻结快照（L54）。
 */
import { expect, test, type Page } from '@playwright/test'
import { LOAD_BUDGET, openDesk, viewTab, views } from './helpers'

const history = (page: Page) => views(page).locator('[data-testid="history-doc"]')

test('PO-1、IA-19：履历从描述底部「最近改它的提交 N 次 ›」开在预览位，按提交记录列，不问 GIX；系统没有入口', async ({ page }) => {
  const gix: string[] = []
  await page.route('**/api/gix/**', route => (gix.push(route.request().url()), route.abort()))
  await openDesk(page, '/p/h5p-arch-desk')
  await viewTab(page, 'description').locator('.lbl').click()
  await expect(views(page).getByTestId('open-history')).toHaveCount(0)
  await openDesk(page, '/p/h5p-arch-desk?sel=m:state')
  await viewTab(page, 'description').locator('.lbl').click()
  const entry = views(page).getByTestId('open-history')
  await expect(entry).toContainText(/最近改它的提交 \d+ 次 ›/, { timeout: LOAD_BUDGET })
  await entry.click()
  await expect(viewTab(page, 'history')).toHaveClass(/\bpreview\b/)
  await expect(history(page).getByTestId('history-head')).toContainText('最近改它的提交', { timeout: LOAD_BUDGET })
  await expect(history(page)).not.toContainText('GIX')
  expect(gix).toEqual([])
})
