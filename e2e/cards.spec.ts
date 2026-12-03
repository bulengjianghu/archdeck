/**
 * 卡片与回放胶囊（第十八轮 Y2、Y3，ADR-0057；走查 4 修订，ADR-0061；验收 6.43）：
 * 第二十二轮波 2：抽屉删除（LY-16），原面板的卡住在视图区的描述 / 核对标签；CD-3 身份卡粘顶（CD-4 名称胶囊已作废）；
 * CD-7 回放胶囊居中、避让缩放胶囊；CD-9 走到 alt 分支时「选路线」。
 */
import { expect, test, type Page } from '@playwright/test'
import { openDesk, PILOT_FIXTURE, PILOT_MEDIA, showView, waitSettled } from './helpers'

async function rect(page: Page, sel: string) {
  const b = await page.locator(sel).first().boundingBox()
  expect(b, sel).not.toBeNull()
  return b!
}

test('CD-1、CD-2（第二十二轮 LY-13 改写）：抽屉删了（LY-16），原面板的卡住在视图区——描述标签里四块（ADR-0093）、核对标签里只有核对卡；没有面板头', async ({
  page,
}) => {
  test.skip(!PILOT_FIXTURE, '独立仓库只带自项目描述，试点项目夹具不在')
  await openDesk(page, `/p/${PILOT_MEDIA}?sel=m:kit`)
  await waitSettled(page)
  await expect(page.locator('aside.props')).toHaveCount(0)
  const looks = async () =>
    (await page.evaluate(`[...document.querySelectorAll('[data-region="views"] .panel [data-card]')].map(el => {
      const s = getComputedStyle(el)
      return { radius: s.borderTopLeftRadius, shadow: s.boxShadow !== 'none' }
    })`)) as { radius: string; shadow: boolean }[]
  await showView(page, 'description')
  // ADR-0093：描述只留四块（做什么、怎么分、守住什么、在别处看），没有面板头那一行操作
  await expect(page.locator('[data-region="views"] .panel[data-part="description"] [data-card="what"]')).toBeVisible()
  await expect(page.locator('[data-region="views"] .panel[data-part="description"] .id-card')).toHaveCount(0)
  const d = await looks()
  expect(d.length).toBeGreaterThanOrEqual(1)
  for (const l of d) expect(l).toMatchObject({ radius: '12px', shadow: true })
  await showView(page, 'check')
  await expect(page.locator('[data-region="views"] .panel[data-part="check"] [data-card="check"]')).toBeVisible()
  // 核对标签只留核对卡：没有面板头
  await expect(page.locator('[data-region="views"] .panel[data-part="check"] .id-card')).toHaveCount(0)
  for (const l of await looks()) expect(l).toMatchObject({ radius: '12px', shadow: true })
})

test('PC-14（ADR-0093）：名称只在主语条；描述顶上不再有「图解 › 讨论 › 进入 ⌄ 在此设计」，底部是出处与「让 AI 改描述」；图解跟随选中', async ({ page }) => {
  await openDesk(page, '/p/h5p-arch-desk?sel=m:state.desk')
  await waitSettled(page)
  await expect(page.locator('[data-region="views"] .explainer')).toHaveAttribute('data-explainer', 'state.desk')
  await showView(page, 'description')
  const desc = page.locator('[data-region="views"] .panel[data-part="description"]')
  await expect(desc.locator('.id-card')).toHaveCount(0)
  for (const name of ['讨论 ›', '图解 ›', '进入 ⌄', '在此设计']) await expect(desc.getByRole('button', { name })).toHaveCount(0)
  await expect(desc.getByTestId('ask-rewrite')).toBeVisible()
  // 4-1 验收：DeskState 的描述里没有「不负责」「可依赖」「协作」「层的问题与包含」这些独立节
  for (const sec of ['excludes', 'collab', 'surface']) await expect(desc.locator(`[data-sec="${sec}"]`)).toHaveCount(0)
  await expect(desc.locator('.describe > .card')).toHaveCount(4)
  await expect(page.locator('[data-head="views"] [data-testid="subject-name"]')).toHaveText('DeskState')
  await expect(page.getByTestId('props-mini')).toHaveCount(0)
})

/** 回放胶囊、缩放胶囊、画布（相对视口） */
async function capsules(page: Page) {
  const [player, zoom, canvas] = await Promise.all([rect(page, '.player-bar'), rect(page, '.zoom-pill'), rect(page, 'main.canvas-area')])
  return { player, zoom, canvas }
}

test('CD-7 回放胶囊：浮在画布底部、与缩放胶囊同一行不相碰（悬浮卡片避让 CD-8 随抽屉删除，LY-16）', async ({ page }) => {
  test.skip(!PILOT_FIXTURE, '独立仓库只带自项目描述，试点项目夹具不在')
  await openDesk(page, `/p/${PILOT_MEDIA}?sc=sc.command`)
  await waitSettled(page)
  await expect(page.locator('.player-bar')).toBeVisible()
  const { player, zoom, canvas } = await capsules(page)
  expect(Math.round(canvas.y + canvas.height - (player.y + player.height))).toBe(12)
  expect(Math.round(canvas.y + canvas.height - (zoom.y + zoom.height))).toBe(12)
  // 回放时缩放胶囊在左下（浏览在右下，IA-5），回放胶囊在它右边
  expect(player.x).toBeGreaterThanOrEqual(zoom.x + zoom.width + 12 - 0.5)
  // 放得下：胶囊右沿不出画布
  expect(player.x + player.width).toBeLessThanOrEqual(canvas.x + canvas.width)
})

test('CD-7 回放胶囊：视图区收起后居中于更宽的画布', async ({ page }) => {
  test.skip(!PILOT_FIXTURE, '独立仓库只带自项目描述，试点项目夹具不在')
  await openDesk(page, `/p/${PILOT_MEDIA}?sc=sc.command`)
  await waitSettled(page)
  await page.locator('[data-head="canvas"] .views-toggle').click()
  await expect(page.locator('.views-area')).toHaveCount(0)
  await expect
    .poll(async () => {
      const { player, canvas } = await capsules(page)
      return Math.round(player.x + player.width / 2 - (canvas.x + canvas.width / 2))
    })
    .toBe(0)
})

test('CD-9 走到 alt 未选的分支：胶囊上是警示色的「选路线 ▾」，浮层自动展开分支选择；选一支后回到编号', async ({ page }) => {
  test.skip(!PILOT_FIXTURE, '独立仓库只带自项目描述，试点项目夹具不在')
  await openDesk(page, `/p/${PILOT_MEDIA}?sc=sc.command`)
  await waitSettled(page)
  const btn = page.getByTestId('route-btn')
  const next = page.locator('.player button.next')
  for (let i = 0; i < 15 && !((await btn.count()) && (await btn.innerText()).startsWith('选路线')); i++) await next.click()
  await expect(btn).toHaveText('选路线 ▾')
  await expect(btn).toHaveClass(/need/)
  const pop = page.getByTestId('route-pop')
  await expect(pop).toBeVisible()
  await expect(pop.locator('.branches .opt').first()).toBeVisible()
  await pop.locator('.branches .opt').nth(1).click()
  await expect(btn).not.toHaveText('选路线 ▾')
  await expect(btn).toHaveText(/^路线 2/)
})
