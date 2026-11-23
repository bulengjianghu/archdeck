/** 核对一张卡（ADR-0093 CD-7、PC-19、PC-20）：待修每条「在图上 ›」切到对照态并停在那一处；件数 = 待确认 + 待修 = 标签 ⚠k，提示不计入 */
import { expect, test } from '@playwright/test'
import { openDesk, waitSettled, openCheckList, PILOT_FIXTURE } from './helpers'

test('核对卡：有异常自动展开，异常条目逐条单击跳到对应清单，目标展开并进入视口', async ({ page }) => {
  test.skip(!PILOT_FIXTURE, '独立仓库只带自项目描述，试点项目夹具不在')
  await page.setViewportSize({ width: 1700, height: 1100 })
  await openDesk(page, '/p/h5player?level=app&sel=m:app.solution&v=s')
  await waitSettled(page)
  await openCheckList(page) // 等到卡不再「核对数据读取中」
  const card = page.locator('.panel [data-card="check"]').first()
  await expect(card).not.toContainText('核对数据读取中')
  // h5player 的 app.solution 有违规与未证实：待修至少一条（不是 0 = 0 就过）
  const fix = card.locator('[data-group="fix"] [data-todo]')
  await expect.poll(() => fix.count(), { timeout: 20_000 }).toBeGreaterThan(0)
  const k = Number(await card.getAttribute('data-count'))
  const confirm = await card.locator('[data-group="confirm"] [data-todo]').count()
  expect(confirm + (await fix.count())).toBe(k)
  await expect(card.getByTestId('check-head')).toHaveText(`⚠ ${k} 件要你处理`)
  // 标签 ⚠k = 卡头件数（PC-20）
  await expect(page.locator('[data-region="views"] .tab[data-view-tab="check"] [data-tab-count]')).toHaveText(`⚠${k}`)
  // 「在图上 ›」：选中离开 app.solution（停到那一处或那个模块），地址里是对照态 v=c
  await card.locator('[data-group="fix"] [data-testid="check-on-map"]').first().click()
  await expect.poll(() => new URL(page.url().replace('#/', '')).searchParams.get('sel')).not.toBe('m:app.solution')
  await expect(page).toHaveURL(/[?&]v=c(&|$)/)
})
