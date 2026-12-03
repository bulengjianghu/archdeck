/**
 * 架构治理在画布上的三态（ADR-0087，V20–V25；取代 K9 的「代码事实」开关）：主张态不写「未证实」等事实标签、页头给「对照 · N 处」；
 * 对照态画差异（无承载空心、缺段断口、违规徽标与光晕、未解释粗虚线），页头计数与「‹ 第 k 处 · 成员 m / n ›」逐处定位（停在一处 = b:）；
 * 三态切换节点不动、视口不动（A2）；依赖差异线单击选中依赖、面板写反查（承载链命中、覆盖关系、未解释结论）。
 * 用 h5player（源码在本地是前提，G1）；违规全在基线内时拦截事实端点去掉基线，让违规成为新的画出来。
 */
import { expect, test, type Page } from '@playwright/test'
import { PILOT_FIXTURE, openDesk, openPanel, pickCode, codeMenu, query } from './helpers'

/** 节点位置与视口：Vue Flow 的变换与各节点的 transform */
const geometry = async (page: Page) => ({
  pane: (await page.locator('.vue-flow__transformationpane').getAttribute('style')) ?? '',
  nodes: (
    await page
      .locator('.vue-flow__node')
      .evaluateAll(els => els.map(n => `${n.getAttribute('data-id')}@${n.getAttribute('style')?.match(/transform:[^;]+/)?.[0]}`))
  ).sort(),
})

test('主张态不写「未证实」，页头给「对照 · N 处」；对照态页头计数、逐处定位停在一处（b:）、差异线有对照样子（V20、V21、V24）', async ({ page }) => {
  test.skip(!PILOT_FIXTURE, '独立仓库只带自项目描述，试点项目夹具不在')
  await openDesk(page, '/p/h5player?level=infra')
  await expect(page.locator('.vue-flow__edge-text', { hasText: '未证实' })).toHaveCount(0)
  // CV-9（ADR-0096）：代码 ▾ 关时右上的静息差异提示；N 与对照画布条同源
  const quiet = page.getByTestId('quiet-diff')
  await expect(quiet).toHaveText(/本层与代码有 \d+ 处差异 · 对照 ›/)
  const n = await quiet.getAttribute('data-count')
  await pickCode(page, 'contrast')
  await expect.poll(() => query(page).get('v')).toBe('c')
  const bar = page.getByTestId('contrast-bar')
  // CV-7：画布条「本层差异 N 处（成员 M 条）」，N 与静息提示同数；技术细分在悬停
  await expect(bar).toContainText(new RegExp(`本层差异\\s*${n}\\s*处（成员 \\d+ 条）`))
  await expect(bar).toHaveAttribute('title', /缺代码依据 \d+（无承载 \d+ · 缺段 \d+）/)
  await expect(quiet).toHaveCount(0)
  // 对照态的线：每条交互线带样子（安静 / 空心 / 断口 / 差异 / 灰显）
  await expect(page.locator('.vue-flow__edge-route g[data-look]').first()).toBeAttached()
  await expect(page.locator('.vue-flow__edge-route g[data-look="quiet"]').first()).toBeAttached()
  // 逐处定位：下一处停在第 1 处（b:），成员走 r: / d:
  await page.getByTestId('place-next').click()
  await expect.poll(() => query(page).get('sel')).toMatch(/^b:.+=>.+$/)
  await expect(page.getByTestId('place-where')).toHaveText(/第 1 处/)
  await openPanel(page)
  await expect(page.getByTestId('pair-panel').first()).toBeAttached()
  await page.getByTestId('place-member').click()
  await expect.poll(() => query(page).get('sel')).toMatch(/^[rd]:/)
  await expect(page.getByTestId('place-member')).toHaveText(/成员 1 \/ \d+/)
})

test('A2：主张 → 对照 → 事实，节点位置、缩放与视口焦点不变', async ({ page }) => {
  await openDesk(page, '/p/h5p-arch-desk?level=state.desk')
  await expect(page.locator('.vue-flow__node').first()).toBeVisible()
  // 等首次适应完、几何静止（WS-3：适应之前画布不显示）
  await expect(page.locator('.canvas.unrevealed')).toHaveCount(0)
  let before = await geometry(page)
  await expect
    .poll(
      async () => {
        const now = await geometry(page)
        const same = JSON.stringify(now) === JSON.stringify(before)
        before = now
        return same && !now.pane.includes('translate(0px, 0px) scale(1)')
      },
      { intervals: [500] },
    )
    .toBe(true)
  await pickCode(page, 'contrast')
  await expect(page.getByTestId('contrast-bar')).toBeVisible()
  await page.waitForTimeout(600)
  expect(await geometry(page)).toEqual(before)
  await pickCode(page, 'fact')
  await expect(codeMenu(page)).toHaveAttribute('data-code', 'fact')
  await page.waitForTimeout(600)
  expect(await geometry(page)).toEqual(before)
})

test('K5a：Projector 文件内概念子模块之间的关系，面板标「概念拆分，同文件」', async ({ page }) => {
  await openDesk(page, '/p/h5p-arch-desk?level=model.projector&sel=r:rel.ad.overview-endpoints')
  await openPanel(page) // 抽屉缺省收起（第二十轮 §4）
  await expect(page.locator('.panel')).toContainText('不判定：概念拆分，同文件')
})

test('h5player 没有基线：违规是线外红色光晕加徽标、线色不变（V21）；依赖差异线单击选中依赖，面板写反查（V22、V23）', async ({ page }) => {
  test.skip(!PILOT_FIXTURE, '独立仓库只带自项目描述，试点项目夹具不在')
  await page.route('**/source/h5player/facts.json', async route => {
    const res = await route.fetch()
    await route.fulfill({ response: res, json: { ...(await res.json()), baseline: null } })
  })
  await openDesk(page, '/p/h5player?level=infra&v=c')
  const halo = page.locator('.vue-flow__edge-route g[data-violation="new"]')
  await expect(page.locator('.vue-flow__edge-route .edge-violation-halo').first()).toBeAttached()
  // 依赖差异线：同方向没有交互的违规 / 未解释依赖，虚线、中性深灰
  const depLine = page.locator('.vue-flow__edge-route[data-id^="cdep:"]').first()
  if ((await depLine.count()) > 0) {
    await expect(depLine.locator('path.vue-flow__edge-path')).toHaveCSS('stroke-dasharray', '6px, 4px')
    await depLine.locator('path.vue-flow__edge-interaction').dispatchEvent('click')
    await expect.poll(() => query(page).get('sel')).toMatch(/^d:.+->.+$/)
    await openPanel(page)
    await expect(page.getByTestId('dep-reverse')).toContainText('承载链命中')
    await expect(page.getByTestId('dep-reverse')).toContainText('覆盖关系')
  } else {
    await expect(halo.first()).toBeAttached()
  }
})

test('回放中图例与「显示 ▾」都不出现「代码事实」开关（L9）', async ({ page }) => {
  await openDesk(page, '/p/h5p-arch-desk?sc=sc.open-and-play')
  await openPanel(page) // 抽屉缺省收起（第二十轮 §4）
  await page.getByRole('button', { name: /^显示 ▾/ }).click()
  await expect(page.getByRole('menu', { name: '显示' })).toContainText('场景中显示全部节点与关系类型')
  await expect(page.getByRole('switch', { name: '代码事实' })).toHaveCount(0)
})
