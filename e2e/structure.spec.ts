/**
 * 承载链与反查（ADR-0087 V23；修订 L22）：选中一条交互，承载链临时画出——中性深灰依赖虚线、段的标签写「① 角色 · 元素 · 齐全」、
 * 缺段是带文字的断口、第三个节点临时画在框边或框外，其余变淡；事实态选中一条束，按承载链命中（K20）亮出它撑着的交互，单击选中它（不切态）；
 * 束内同步与异步不一致标「混合」（L23，ADR-0041）。
 */
import { expect, test } from '@playwright/test'
import { PILOT_FIXTURE, openDesk, query } from './helpers'

test('V23：选中一条经端口的交互，承载链中性深灰虚线、段标签写角色，其余变淡；取消选中恢复（A4）', async ({ page }) => {
  test.skip(!PILOT_FIXTURE, '独立仓库只带自项目描述，试点项目夹具不在')
  await openDesk(page, '/p/h5player?level=app&sel=r:rel.solution.stage-swap-factory-base')
  const seg = page.locator('.vue-flow__edge-route[data-id^="carrier:rel.solution.stage-swap-factory-base:"]')
  await expect(seg.first()).toBeAttached()
  await expect(seg.first().locator('g[data-chain]')).toBeAttached()
  await expect(seg.first().locator('title')).toHaveText(/承载链第 \d 段（经端口/)
  for (const e of await seg.all()) {
    const p = e.locator('path.vue-flow__edge-path')
    await expect(p).toHaveCSS('stroke-dasharray', '6px, 4px')
    // 中性深灰，不借用种类色（裁决 35）
    await expect(p).toHaveCSS('stroke', 'rgb(77, 87, 103)')
  }
  await expect(seg.first().locator('.vue-flow__edge-text')).toHaveText(/^[①-⑩] \S+/)
  await expect(page.locator('.vue-flow__node .dim').first()).toBeAttached()
  await page.locator('.vue-flow__pane').click({ position: { x: 5, y: 5 } })
  expect(query(page).get('sel')).toBeNull()
  await expect(seg).toHaveCount(0)
})

test('L23（ADR-0041）：束内同步与异步不一致标「混合」，悬停列出各条', async ({ page }) => {
  test.skip(!PILOT_FIXTURE, '独立仓库只带自项目描述，试点项目夹具不在')
  await openDesk(page, '/p/media-web-player?level=kit')
  const mixed = page.locator('.vue-flow__edge-route g[data-mixed]').first()
  await expect(mixed).toBeAttached()
  await expect(mixed.locator('title')).toHaveText(/同步 \/ 异步不一致（L23）/)
  await expect(mixed.locator('.vue-flow__edge-text')).toHaveText(/混合/)
})

test('L22 修订：事实态选中束时按承载链命中亮出撑着的交互；单击选中它，不切态', async ({ page }) => {
  test.skip(!PILOT_FIXTURE, '独立仓库只带自项目描述，试点项目夹具不在')
  await openDesk(page, '/p/h5player?level=infra&v=f')
  const edges = page.locator('.vue-flow__edge-dep')
  await expect(edges.first()).toBeAttached()
  let found = false
  for (const e of (await edges.all()).slice(0, 12)) {
    await e.locator('path.vue-flow__edge-interaction').dispatchEvent('click')
    if ((await page.locator('.vue-flow__edge-route g[data-temp="carried"]').count()) > 0) {
      found = true
      break
    }
  }
  expect(found).toBe(true)
  const carried = page.locator('.vue-flow__edge-route g[data-temp="carried"]')
  await expect(carried.first().locator('title')).toHaveText(/承载链命中/)
  // 撑着的交互是交互——实线
  await expect(carried.first().locator('path.vue-flow__edge-path')).toHaveCSS('stroke-dasharray', 'none')
  await carried.first().locator('path.vue-flow__edge-interaction').dispatchEvent('click')
  await expect.poll(() => query(page).get('sel')).toMatch(/^r:/)
  expect(query(page).get('v')).toBe('f')
})
