/**
 * 机制标签（ADR-0041，01 §6.28）：交互的机制写在标签位（L35），标签位至多两段——异常段（警示色）在前、修饰段（中性）在后，
 * 标签至多两个、其余「+k」并在悬停列出（L26②）；经端口的线插座与「端口」并存（L12）；分层总览照写（L26③）；「混合」只表同步 / 异步（L23）。
 */
import { expect, test, type Locator, type Page } from '@playwright/test'
import { PILOT_FIXTURE, collapseDisplay, openDesk } from './helpers'

const pills = (page: Page) => page.locator('.vue-flow__edge-route .edge-pill')
const textOf = async (l: Locator) => ((await l.locator('.vue-flow__edge-text').textContent()) ?? '').replace(/\s+/g, ' ').trim()

test('§6.28-1：media-web-player「播放器 Kit」——经端口、总线、平台事件、回调的线带中性标签，经端口的线入口有插座', async ({ page }) => {
  test.skip(!PILOT_FIXTURE, '独立仓库只带自项目描述，试点项目夹具不在')
  await openDesk(page, '/p/media-web-player?level=kit')
  await collapseDisplay(page)
  const texts = await Promise.all((await pills(page).all()).map(textOf))
  const all = texts.join(' | ')
  for (const tag of ['端口', '总线', '事件', '回调']) expect(all).toContain(tag)
  // 机制是修饰：写在中性段（plain）
  await expect(page.locator('.edge-pill .pill-text.plain', { hasText: '端口' }).first()).toBeAttached()
  // L12：带「端口」标签的边同时画插座
  const port = page.locator('.vue-flow__edge-route').filter({ has: page.locator('.pill-text', { hasText: '端口' }) })
  await expect(port.first().locator('.edge-socket')).toBeAttached()
})

test('§6.28-2：media-web-player 根层分层总览——层间边照写机制标签', async ({ page }) => {
  test.skip(!PILOT_FIXTURE, '独立仓库只带自项目描述，试点项目夹具不在')
  await openDesk(page, '/p/media-web-player')
  await collapseDisplay(page)
  const all = (await Promise.all((await pills(page).all()).map(textOf))).join(' | ')
  expect(all).toMatch(/端口|总线|注入|回调/)
})

test('§6.28-3（ADR-0087 V20、V21 迁移）：h5player「Application」——主张态不写「未证实」，机制只在中性段；对照态同一条线差异段在前、机制在最后的中性段', async ({
  page,
}) => {
  test.skip(!PILOT_FIXTURE, '独立仓库只带自项目描述，试点项目夹具不在')
  await openDesk(page, '/p/h5player?level=app')
  await collapseDisplay(page)
  // 主张态（缺省）：没有「未证实」等事实标签（裁决 34）；机制字样（端口、回调、注入……）写在中性段
  await expect(page.locator('.edge-pill .pill-text', { hasText: '未证实' })).toHaveCount(0)
  const mech = /端口|回调|注入|总线|事件|通道/
  await expect(page.locator('.edge-pill .pill-text.plain', { hasText: mech }).first()).toBeAttached()
  await expect(page.locator('.edge-pill .pill-text.warn', { hasText: mech })).toHaveCount(0)
  // 对照态：线标签按色调分段——差异段（无承载 / 缺段 / 违规 / 未解释，带色调）在前，最后一段中性写 ×N 与机制
  await page.locator('[data-head="canvas"] [data-lens="contrast"]').click()
  await expect(page.getByTestId('contrast-bar')).toBeVisible()
  const both = pills(page)
    .filter({ has: page.locator('.pill-text[data-tone="none"], .pill-text[data-tone="gap"]') })
    .filter({ has: page.locator('.pill-text[data-tone="plain"]', { hasText: mech }) })
  await expect(both.first()).toBeAttached()
  const tones = await both
    .first()
    .locator('.pill-text')
    .evaluateAll(ts => ts.map(t => t.getAttribute('data-tone')))
  expect(tones[tones.length - 1]).toBe('plain')
  expect(tones.slice(0, -1).every(t => t !== 'plain')).toBe(true)
  await expect(both.first().locator('.pill-text[data-tone="none"], .pill-text[data-tone="gap"]').first()).toHaveText(/^(无承载|缺段)/)
  await expect(both.first().locator('.pill-text[data-tone="plain"]')).toHaveText(mech)
})

test('§6.28-3：标签超过两个写「+k」接在最后一段末尾，悬停逐条列出（h5player 根层：向上、注入、混合）', async ({ page }) => {
  test.skip(!PILOT_FIXTURE, '独立仓库只带自项目描述，试点项目夹具不在')
  await openDesk(page, '/p/h5player')
  await collapseDisplay(page)
  const more = page.locator('.vue-flow__edge-route').filter({ has: page.locator('.pill-text', { hasText: /\+\d/ }) })
  await expect(more.first()).toBeAttached()
  await expect(more.first().locator('.pill-text').last()).toHaveText(/\+\d+$/)
  await expect(more.first().locator('title').first()).toHaveText(/另 \d+ 个标签/)
  // 「向上」是异常：在警示段
  await expect(page.locator('.pill-text.warn', { hasText: '向上' }).first()).toBeAttached()
})

test('§6.28-4：「混合」只出现在同步 / 异步不一致的束上', async ({ page }) => {
  test.skip(!PILOT_FIXTURE, '独立仓库只带自项目描述，试点项目夹具不在')
  await openDesk(page, '/p/h5player?level=app')
  for (const t of await page.locator('.vue-flow__edge-route g[data-mixed] > title').allTextContents()) expect(t).toContain('同步 / 异步不一致')
})

test('L26（ADR-0041）、ADR-0058：机制词写在线上、不进图例；悬停线上的标签附机制释义（L50）', async ({ page }) => {
  test.skip(!PILOT_FIXTURE, '独立仓库只带自项目描述，试点项目夹具不在')
  await openDesk(page, '/p/media-web-player?level=kit')
  // ADR-0058 准入第一问：机制词与两段标签位是画布 pill 自己会说的字，图例不再列「标签」「两段」两行
  const legend = page.getByRole('region', { name: '图例' })
  await expect(legend.getByTestId('legend-mechanisms')).toHaveCount(0)
  await expect(legend.getByTestId('legend-pill')).toHaveCount(0)
  // kit 层有总线 / 端口机制的边：词在标签位，悬停提示末尾附「图例 · 总线：…」或「图例 · 端口：…」
  const tips = await page.locator('.vue-flow__edges g > title').allTextContents()
  expect(tips.some(t => /图例 · (总线|端口)：/.test(t))).toBe(true)
})
