/**
 * T6 N3（AP-39，规格 §8.2）：`design link` 的深链 `/p/<项目>/d/<设计>/sketch?level=<挂载点>&sel=m:<模块>` 打开后，
 * 画布落在 level 那一张、检视的主语落在 sel 上（视图区页头是选中模块的名字），地址里两个参数都留着（刷新照旧）。
 * 第一例只读（mp103 的副本，非主张的那一张）；第二例的临时设计建在本轮临时模型根目录的 h5p-arch-desk/designs/ 下（ADR-0077），结束后删掉。
 */
import { expect, test } from '@playwright/test'
import { agentAddsModules, LOAD_BUDGET, openDesk, sketchOn } from './helpers'

let cleanup: (() => Promise<void>) | undefined
test.afterEach(async () => {
  await cleanup?.()
  cleanup = undefined
})

const subject = (page: import('@playwright/test').Page) => page.locator('[data-head="views"] [data-testid="subject-name"]')

test('N3：多张草图的设计，深链指向非主张那一张上的模块——落在那一张、主语是它，地址留着 level 与 sel，刷新照旧', async ({ page }) => {
  const q = 'level=providers.stream-input&sel=m:providers.stream-input.input'
  await openDesk(page, `/p/media-web-player/d/mp103-session/sketch?${q}`)
  for (const pass of [1, 2]) {
    await expect(subject(page)).toHaveText('输入流本职', { timeout: LOAD_BUDGET })
    await expect.poll(() => decodeURIComponent(page.url().split('?')[1] ?? ''), { timeout: LOAD_BUDGET }).toBe(q)
    if (pass === 1) await page.reload()
  }
})

test('N3：设计草图的深链带 level 与 sel，打开后检视的主语是 sel 指的新模块', async ({ page }) => {
  test.setTimeout(120_000)
  const design = 'zz-e2e-n3-link'
  const mount = 'state.transition'
  const { restore } = await sketchOn(page, design, { mount })
  cleanup = restore
  agentAddsModules(design, mount, [{ id: 'linked', name: '深链目标' }])
  await expect(page.locator('.vue-flow__node', { hasText: '深链目标' })).toBeVisible({ timeout: LOAD_BUDGET })
  // 新开一次：只凭深链
  await page.goto('about:blank')
  await openDesk(page, `/p/h5p-arch-desk/d/${design}/sketch?level=${mount}&sel=m:${mount}.linked`)
  await expect(subject(page)).toHaveText('深链目标', { timeout: LOAD_BUDGET })
})
