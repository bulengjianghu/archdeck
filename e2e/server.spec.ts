/**
 * DL-95（ADR-0077）：连不上架构台服务时 3 秒内出全局横条「架构台服务没有响应」，服务恢复后页面刷新、横条消失。
 * 不能真的停掉本轮的开发服务器（其他用例在用）：在这个页面里拦下推送通道（HMR WebSocket）与全部请求，等同服务停了。
 */
import type { WebSocketRoute } from '@playwright/test'
import { expect, test } from '@playwright/test'
import { openDesk, PILOT_FIXTURE } from './helpers'

test('服务停了 3 秒内出横条；恢复后页面自动刷新、横条消失', async ({ page }) => {
  test.skip(!PILOT_FIXTURE, '独立仓库只带自项目描述，试点项目夹具不在')
  let down = false
  const sockets: WebSocketRoute[] = []
  await page.routeWebSocket(/.*/, ws => {
    if (down) return void ws.close()
    sockets.push(ws)
    ws.connectToServer()
  })
  await openDesk(page, '/p/h5player')
  const banner = page.getByTestId('server-banner')
  await expect(banner).toHaveCount(0)

  // 「停服务」：推送通道断开，此后的请求与重连都失败
  down = true
  await page.route('**/*', route => route.abort('connectionrefused'))
  const t0 = Date.now()
  for (const ws of sockets) await ws.close()
  await expect(banner).toBeVisible({ timeout: 3000 })
  expect(Date.now() - t0).toBeLessThan(3000)
  await expect(banner).toHaveText(/架构台服务没有响应/)
  await expect(banner).toHaveAttribute('role', 'alert')

  // 「恢复」：Vite 客户端探测到服务后整页刷新，横条随之消失
  down = false
  await page.unroute('**/*')
  await expect(banner).toHaveCount(0, { timeout: 15_000 })
  await expect(page.locator('.vue-flow__node').first()).toBeVisible({ timeout: 30_000 })
})
