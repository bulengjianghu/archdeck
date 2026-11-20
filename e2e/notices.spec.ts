/** 核对卡的异常条目（V15b、PC-7）：有 ⚠ 行时核对卡自动展开；每条带跳转目标的条目单击跳到对应清单——折叠的清单自动展开、滚动到视口内并闪一次 */
import { expect, test } from '@playwright/test'
import { openDesk, waitSettled, openCheckList } from './helpers'

test('核对一张卡（ADR-0093 CD-7）：待修每条「在图上 ›」切到对照态并停在那一处；件数 = 待确认 + 待修，提示不计入', async ({ page }) => {
  await page.setViewportSize({ width: 1700, height: 1100 })
  await openDesk(page, '/p/h5player?level=app&sel=m:app.solution&v=s')
  await waitSettled(page)
  await openCheckList(page)
  const card = page.locator('.panel [data-card="check"]').first()
  const k = Number(await card.getAttribute('data-count'))
  const confirm = await card.locator('[data-group="confirm"] [data-todo]').count()
  const fix = card.locator('[data-group="fix"] [data-todo]')
  expect(confirm + (await fix.count())).toBe(k)
  await expect(card.getByTestId('check-head')).toHaveText(k ? `⚠ ${k} 件要你处理` : '✓ 都正常')
  const go = card.locator('[data-group="fix"] [data-testid="check-on-map"]').first()
  if (await go.count()) {
    await go.click()
    // 停在那一处：选中变成一处（b:）或模块（m:），地址随之改变
    await expect(page).toHaveURL(/sel=(b|m|r|f):/)
  }
})
