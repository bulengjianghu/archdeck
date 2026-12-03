/**
 * 结构视角（ADR-0031、ADR-0032）：顶部三段切换与 URL v=s（V11）、节点位置与交互视角一致（V12）、结构边即束（L15、L16、L21：一对节点一条），
 * 只引类型收起与计数（L15）、只看交互使用 / 只看未解释（B1、B4）、跨界折叠与悬停画出（B2）、选中束（K10 sel=d:）与聚焦（B3）、
 * 表面展开（C6、L20）、影响面查询（K15、K15b）、分层总览（O13③）、退出场景回到进入前的视角（V11）。
 */
import { expect, test, type Page } from '@playwright/test'
import { PILOT_FIXTURE, collapseDisplay, graphNode, openCheckList, openDesk, openPanel, pickCode, codeMenu, query, waitSettled } from './helpers'

/** 本层模块节点的位置（Vue Flow 节点的 transform）与尺寸 */
async function boxes(page: Page) {
  return page
    .locator('.vue-flow__node-module, .vue-flow__node-core, .vue-flow__node-boundary, .vue-flow__node-band, .vue-flow__node-shared')
    .evaluateAll(els =>
      els
        .map(
          n => `${n.getAttribute('data-id')}@${n.getAttribute('style')?.match(/transform:[^;]+/)?.[0]}|${n.getAttribute('style')?.match(/width:[^;]+/)?.[0]}`,
        )
        .sort(),
    )
}

const depEdges = (page: Page) => page.locator('.vue-flow__edge-dep')
const routeEdges = (page: Page) => page.locator('.vue-flow__edge-route')

test('V17、V12、CV-1：页头「代码 ▾」选只看依赖，URL 写 v=f；节点一个不动，交互边换成结构边', async ({ page }) => {
  test.skip(!PILOT_FIXTURE, '独立仓库只带自项目描述，试点项目夹具不在')
  await openDesk(page, '/p/h5player?level=infra')
  await openPanel(page) // 抽屉缺省收起（第二十轮 §4）
  await expect(codeMenu(page)).toHaveAttribute('data-code', 'claim')
  // ADR-0096（CV-1）：「代码 ▾」菜单三行——关（只看描述）、对照、只看依赖（整图画代码依赖）
  await codeMenu(page).getByTestId('code-btn').click()
  await expect(codeMenu(page).locator('[data-code-item="fact"]')).toContainText('整图画代码依赖')
  await expect(codeMenu(page).locator('[data-code-item="claim"]')).toContainText('只看描述')
  await codeMenu(page).getByTestId('code-btn').click()
  await expect(routeEdges(page).first()).toBeAttached()
  await waitSettled(page)
  // 代码事实到达后按依赖重排一次（L55；ADR-0090 §5 到齐前按声明的交互排）：h5player 的源码解析较重，先等 data-facts="ready"，再读到连续两次相同的位置再比
  await expect(page.locator('.canvas[data-facts="ready"]').first()).toBeAttached({ timeout: 60_000 })
  let before = await boxes(page)
  await expect
    .poll(
      async () => {
        const now = await boxes(page)
        const same = JSON.stringify(now) === JSON.stringify(before)
        before = now
        return same
      },
      { intervals: [700] },
    )
    .toBe(true)

  await pickCode(page, 'fact')
  await expect.poll(() => query(page).get('v')).toBe('f')
  await expect(codeMenu(page)).toHaveAttribute('data-code', 'fact')
  await expect(depEdges(page).first()).toBeAttached()
  await expect(routeEdges(page)).toHaveCount(0)
  expect(await boxes(page)).toEqual(before)
  // L17 修订（ADR-0086）：节点上不再写「入 · 出」
  await expect(graphNode(page, 'infra.framework').getByTestId('node-metrics')).toHaveCount(0)

  await pickCode(page, 'claim')
  expect(query(page).get('v')).toBeNull()
  await expect(depEdges(page)).toHaveCount(0)
  expect(await boxes(page)).toEqual(before)
})

test('L21：一对节点一条束（同方向不重复），形态混合的束标「×N 元素」', async ({ page }) => {
  test.skip(!PILOT_FIXTURE, '独立仓库只带自项目描述，试点项目夹具不在')
  await openDesk(page, '/p/h5player?level=infra&v=s')
  await openPanel(page) // 抽屉缺省收起（第二十轮 §4）
  await expect(depEdges(page).first()).toBeAttached()
  const ids = await depEdges(page).evaluateAll(els => els.map(e => e.getAttribute('data-id')!))
  expect(ids.every(id => id.startsWith('bundle:'))).toBe(true)
  expect(new Set(ids).size).toBe(ids.length)
  expect(ids.length).toBeLessThan(48)
  await expect(page.locator('.dep-edge[data-elements]').first()).toBeAttached()
  await expect(
    page
      .locator('.vue-flow__edge-dep .vue-flow__edge-text')
      .filter({ hasText: /×\d+ 元素/ })
      .first(),
  ).toBeAttached()
})

test('B1、B4、IA-7②：只看交互使用、只看未解释两个开关按项目记本地，画布右上的筛选痕迹计数收起的束，「恢复」关掉开关', async ({ page }) => {
  test.skip(!PILOT_FIXTURE, '独立仓库只带自项目描述，试点项目夹具不在')
  await page.goto('./')
  await page.evaluate(() => localStorage.setItem('h5p-arch-desk:structure-prefs:h5player', JSON.stringify({ invokesOnly: true })))
  await openDesk(page, '/p/h5player?level=domain&v=s')
  await openPanel(page) // 抽屉缺省收起（第二十轮 §4）
  const value = page.getByTestId('filter-trace')
  await expect(value).toContainText(/收起值使用 \d+ 条/)
  // 违规、环上、逆稳定的值使用照画，其余收起
  const kept = await page.locator('.dep-edge[data-tier="value"]').count()
  await page.getByTestId('filter-restore').dispatchEvent('click')
  await expect(value).toHaveCount(0)
  await expect.poll(() => page.locator('.dep-edge[data-tier="value"]').count()).toBeGreaterThan(kept)

  await page.evaluate(() => localStorage.setItem('h5p-arch-desk:structure-prefs:h5player', JSON.stringify({ uncoveredOnly: true })))
  await page.reload()
  await expect(page.locator('.vue-flow__node').first()).toBeVisible({ timeout: 20_000 })
  const covered = page.getByTestId('filter-trace')
  await expect(covered).toContainText(/收起已解释 \d+ 条/)
  const fewer = await depEdges(page).count()
  await page.getByTestId('filter-restore').dispatchEvent('click')
  await expect(covered).toHaveCount(0)
  await expect.poll(() => depEdges(page).count()).toBeGreaterThan(fewer)
  await page.evaluate(() => localStorage.removeItem('h5p-arch-desk:structure-prefs:h5player'))
})

test('B2：一端是边界节点的束静息不画（「界外」记号随减负撤掉，量感在芯片的入 · 出，ADR-0086），悬停另一端（边界节点）时画出', async ({ page }) => {
  test.skip(!PILOT_FIXTURE, '独立仓库只带自项目描述，试点项目夹具不在')
  await openDesk(page, '/p/h5player?level=infra&v=s')
  await openPanel(page) // 抽屉缺省收起（第二十轮 §4）
  await expect(page.getByTestId('cross-fold')).toHaveCount(0)
  await expect(depEdges(page).first()).toBeAttached()
  const before = await depEdges(page).count()
  await graphNode(page, 'boundary:domain').hover({ force: true })
  await expect.poll(() => depEdges(page).count()).toBeGreaterThan(before)
  await expect(page.locator('.vue-flow__edge-dep[data-id*="boundary:domain"]').first()).toBeAttached()
})

test('K10、B3：单击束选中这对节点的代码依赖（sel=d:），它高亮、不相连的束变淡；被依赖方不展开（T2-7，元素在面板看）', async ({ page }) => {
  test.skip(!PILOT_FIXTURE, '独立仓库只带自项目描述，试点项目夹具不在')
  await openDesk(page, '/p/h5player?level=infra&v=s')
  await openPanel(page) // 抽屉缺省收起（第二十轮 §4）
  const edge = page.locator('.vue-flow__edge-dep[data-id="bundle:infra.mus->infra.framework"]')
  const id = (await edge.getAttribute('data-id'))!
  await edge.locator('path.vue-flow__edge-interaction').dispatchEvent('click')
  const [from, to] = id.slice('bundle:'.length).split('->')
  expect(query(page).get('sel')).toBe(`d:${from}->${to}`)
  await expect(page.locator('.vue-flow__edge-dep path.edge-selected-glow').first()).toBeAttached()
  // 聚焦：不与两端相连的束变淡
  await expect.poll(() => page.locator('.vue-flow__edge-dep path.vue-flow__edge-path[style*="opacity: 0.12"]').count()).toBeGreaterThan(0)
  // T2-7：选中束只聚焦与高亮，不展开被依赖方、不重排
  await expect(graphNode(page, to).getByTestId('surface-marks')).toHaveCount(0)
  await expect(page.locator('.vue-flow__edge-dep[data-id^="el:"]')).toHaveCount(0)
})

test('K15、K15b：结构视角选中模块后在面板查询影响面，按距离标在节点上，闭包外变淡', async ({ page }) => {
  test.skip(!PILOT_FIXTURE, '独立仓库只带自项目描述，试点项目夹具不在')
  await openDesk(page, '/p/h5player?level=infra.framework&v=s&sel=m:infra.framework.contracts')
  await openPanel(page) // 抽屉缺省收起（第二十轮 §4）
  const marks = page.getByTestId('impact-mark')
  // PC-8：影响面查询在核对卡的「结构指标」清单里
  await openCheckList(page, 'boundary.structure')
  await expect(page.locator('.module-structure .segmented button.on')).toHaveText('不看')
  await expect(marks).toHaveCount(0)
  await page.locator('.module-structure .segmented button[data-choice="in"]').click()
  await expect(marks.first()).toBeVisible()
  expect(await marks.count()).toBeGreaterThan(2)
  await expect(marks.first()).toHaveText(/牵动 (1|2|3\+)/)
  await expect(page.locator('.vue-flow__node .dim').first()).toBeAttached()
})

test('O13③：分层总览下的结构视角——带间画层间依赖，聚焦核心模块时画它的跨层依赖', async ({ page }) => {
  test.skip(!PILOT_FIXTURE, '独立仓库只带自项目描述，试点项目夹具不在')
  await openDesk(page, '/p/h5player?v=s')
  await expect(page.locator('.vue-flow__node-band')).toHaveCount(4)
  await expect(depEdges(page).first()).toBeAttached()
  expect(await page.locator('.vue-flow__edge-dep[data-id^="chip:"]').count()).toBe(0)
  // 本层环编号常显（Y4，不受代码事实开关影响）
  await expect(page.locator('.vue-flow__node-band .cycle-mark').first()).toBeAttached()
  // 展开的图例叠在画布右上（L48）：竖栏占去 44px 后 infra.framework 落在图例下面，先收起图例再悬停
  await collapseDisplay(page)
  // 合并复跑：拉开抽屉挤压画布后有一次再适应，悬停落在挪动中的节点上会落空——等画布静止，悬停与断言按 toPass 重试
  await waitSettled(page)
  await expect(async () => {
    await graphNode(page, 'infra.framework').hover({ force: true })
    await expect(page.locator('.vue-flow__edge-dep[data-id^="chip:"]').first()).toBeAttached({ timeout: 3_000 })
  }).toPass({ timeout: 20_000 })
})

test('V17、LY-6a 修订（ADR-0083）：旧地址 v=s + 场景打开为事实态 + 场景（写回 v=f）；回放中切三态不退出场景；退出场景三态不变', async ({ page }) => {
  test.skip(!PILOT_FIXTURE, '独立仓库只带自项目描述，试点项目夹具不在')
  await openDesk(page, '/p/h5player?v=s&sc=sc.command')
  await expect(page.locator('[data-scene-chip]')).toHaveClass(/\bon\b/)
  await expect(codeMenu(page)).toHaveAttribute('data-code', 'fact')
  await expect.poll(() => query(page).get('v')).toBe('f')
  expect(query(page).get('sc')).toBe('sc.command')
  await page.locator('[data-scene-chip]').getByRole('button', { name: '退出场景' }).click()
  await expect.poll(() => query(page).get('sc')).toBeNull()
  expect(query(page).get('v')).toBe('f')
  await expect(codeMenu(page)).toHaveAttribute('data-code', 'fact')

  await page.goto('./#/p/h5player?sc=sc.command')
  await expect(page.locator('[data-scene-chip]')).toHaveClass(/\bon\b/)
  await expect(codeMenu(page)).toHaveAttribute('data-code', 'claim')
  // 回放中单击「事实」：不退出场景（当前步仍是主语，裁决 26）
  await pickCode(page, 'fact')
  await expect.poll(() => query(page).get('v')).toBe('f')
  expect(query(page).get('sc')).toBe('sc.command')
  await expect(codeMenu(page)).toHaveAttribute('data-code', 'fact')
  await pickCode(page, 'claim')
  await expect.poll(() => query(page).get('v')).toBeNull()
  expect(query(page).get('sc')).toBe('sc.command')
})

test('§6.22、L16（ADR-0035）：结构视角的依赖全部虚线，形态只靠端点记号——端口实现在被依赖方一端为空心菱形 ◇，子类为空心三角', async ({ page }) => {
  test.skip(!PILOT_FIXTURE, '独立仓库只带自项目描述，试点项目夹具不在')
  await openDesk(page, '/p/h5player?level=infra.framework&v=s&sel=m:infra.framework.contracts')
  await openPanel(page) // 抽屉缺省收起（第二十轮 §4）
  await expect(depEdges(page).first()).toBeAttached()
  // 依赖一律断开的线：虚线；只引类型档为点线（L43，第十四轮 F11 档的新通道）
  for (const e of await depEdges(page).all()) {
    const dash = (await e.locator('.dep-edge').first().getAttribute('data-tier')) === 'type' ? '1.5px, 3.5px' : '6px, 4px'
    for (const p of await e.locator('path.vue-flow__edge-path').all()) await expect(p).toHaveCSS('stroke-dasharray', dash)
  }
  // 端口实现的终点记号是菱形（四个顶点、从原点画起），子类是三角（从尖端画起）；两者都填底色
  const endPath = (kind: string) => page.locator(`g.dep-edge[data-kind="${kind}"]`).first().locator('xpath=..').locator('marker.uml-marker path').first()
  const impl = page.locator('g.dep-edge[data-kind="implements"]')
  await expect(impl.first()).toBeAttached()
  await expect(endPath('implements')).toHaveAttribute('d', /^M0,0 L[\d.]+,-[\d.]+ L[\d.]+,0 L[\d.]+,[\d.]+ Z$/)
  await expect(endPath('implements')).toHaveAttribute('fill', 'var(--surface)')
  if (await page.locator('g.dep-edge[data-kind="subclass"]').count()) await expect(endPath('subclass')).toHaveAttribute('d', /^M[\d.]+,0 L0,/)
})
