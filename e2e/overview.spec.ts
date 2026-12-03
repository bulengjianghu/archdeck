/** 入门页与分层总览（W-10、ADR-0029 三问四修饰、O6、O7、DV-6、DV-9）：「帮助」打开「怎么读这张图」；带内 +N 单击临时展开、不改层次；版本切换里已归档的设计单独一组；设计面板链到 ADR */
import { expect, test } from '@playwright/test'
import { openDesk, query, collapseDisplay, openPanel, showView, sidePage, PILOT_FIXTURE } from './helpers'
test('「⋯ 更多 → 怎么读这张图」打开「怎么读这张图」：结构 / 交互 / 读一条线（三问四修饰）/ 运行 / 对照与治理，另有三视角共享一段（W-10、ADR-0031），Esc 关闭', async ({
  page,
}) => {
  test.skip(!PILOT_FIXTURE, '独立仓库只带自项目描述，试点项目夹具不在')
  await openDesk(page, '/p/h5player')
  await openPanel(page) // 抽屉缺省收起（第二十轮 §4）
  // TB-5：帮助在「⋯ 更多」菜单里
  await page.getByRole('button', { name: '更多' }).click()
  await page.getByRole('menuitem', { name: /怎么读这张图/ }).click()
  const dialog = page.getByRole('dialog', { name: '怎么读这张图' })
  await expect(dialog.locator('h3')).toHaveText([
    '事实（依赖）',
    '主张（交互）',
    '读一条线：三问四修饰',
    '回放',
    '对照与治理',
    '层',
    '三态与回放共享',
    '快捷键',
  ])
  await expect(dialog).toContainText('交互图变成舞台')
  // ADR-0029 §3：三个判断题，第四步读修饰
  const questions = dialog.locator('ol.questions li')
  await expect(questions).toHaveCount(3)
  await expect(questions.first()).toContainText('被调方拥有后果吗？否 → 查询')
  await expect(dialog).toContainText('插座记号')
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
  // Esc 只关掉入门页，不返回上级
  await expect(page).toHaveURL(/#\/p\/h5player/)
})

test('O6：单击带内 +N 临时展开非核心模块，层次与地址不变；再单击收起', async ({ page }) => {
  test.skip(!PILOT_FIXTURE, '独立仓库只带自项目描述，试点项目夹具不在')
  await openDesk(page, '/p/h5player')
  await openPanel(page) // 抽屉缺省收起（第二十轮 §4）
  await collapseDisplay(page)
  const cores = page.locator('.vue-flow__node-core')
  const before = await cores.count()
  const more = page.locator('.vue-flow__node-more').first()
  await more.click()
  await expect.poll(() => cores.count()).toBeGreaterThan(before)
  expect(query(page).get('level')).toBeNull()
  await expect(page.locator('.vue-flow__node-more .more.expanded')).toHaveCount(1)
  // 审核 S4③（O6、O7 修订）：展开后带内按可见画布宽度换排、那条带平移进视口——「收起」在画布可见区里，照常单击（不再派发事件绕开）
  const collapse = page.locator('.vue-flow__node-more:has(.more.expanded)')
  // 审核 F7（Codex 85）：先断言在视口里，再在画布可见区内（不在视图区底下），正常单击
  await expect(collapse).toBeInViewport()
  const canvas = (await page.locator('.canvas').boundingBox())!
  await expect
    .poll(async () => {
      const b = await collapse.boundingBox()
      return !!b && b.x >= canvas.x && b.x + b.width <= canvas.x + canvas.width && b.y >= canvas.y && b.y + b.height <= canvas.y + canvas.height
    })
    .toBe(true)
  await collapse.click()
  await expect.poll(() => cores.count()).toBe(before)
})

test('O6、O7 修订（验收 75 第四节第 2 条）：1440×900、三栏全开，h5player 根层展开 Infrastructure——「收起」换到下一排、在画布可见区里，不被视图区盖住', async ({
  page,
}) => {
  test.skip(!PILOT_FIXTURE, '独立仓库只带自项目描述，试点项目夹具不在')
  await page.setViewportSize({ width: 1440, height: 900 })
  await openDesk(page, '/p/h5player')
  await page.locator('.vue-flow__node[data-id="more:infra"]').click()
  const collapse = page.locator('.vue-flow__node[data-id="more:infra"]:has(.more.expanded)')
  await expect(collapse).toBeVisible()
  await expect(collapse).toBeInViewport()
  const canvas = (await page.locator('.canvas').boundingBox())!
  await expect
    .poll(async () => {
      const b = await collapse.boundingBox()
      return !!b && b.x + b.width <= canvas.x + canvas.width && b.x >= canvas.x
    })
    .toBe(true)
  // 正常单击（会被别的元素拦住就说明落到视图区底下了）
  await collapse.click()
  await expect(page.locator('.vue-flow__node[data-id="more:infra"] .more.expanded')).toHaveCount(0)
})

test('DV-6、DV-9（波 3 G 改写）：已归档的设计在「设计」页折成一组；设计面板的 ADR 链接在资料区预览', async ({ page }) => {
  await openDesk(page, '/p/h5p-arch-desk')
  await sidePage(page, 'design')
  await page.locator('[data-testid="design-page"] .fold', { hasText: '已归档' }).click()
  await expect(page.locator('[data-testid="design-page"] [data-design="phase2-dynamic"]')).toContainText('二期 · 动态视角')
  await openDesk(page, '/p/h5p-arch-desk/d/phase2-dynamic/r4')
  await openPanel(page) // 抽屉缺省收起（第二十轮 §4）
  await page.locator('.design-section .adr button').click()
  await expect(page.locator('.source-view')).toContainText('ADR-0003')
})

test('L58、L60、IA-7①、IA-8（ADR-0086、ADR-0095）：DeskState 的框外芯片写「上层 · 入 84」等；「+N 条折叠中」只在有线因折叠没画时出现，点开展开；预算提示在画布左下', async ({
  page,
}) => {
  await openDesk(page, '/p/h5p-arch-desk?level=state.desk')
  const chip = (id: string) => page.locator(`.vue-flow__node[data-id="boundary:${id}"] [data-testid="chip-counts"]`)
  // 第二十七轮快照 2026-11-20（线 A 换快照）的数
  await expect(chip('present')).toHaveText(/上层\s*·\s*入 84/)
  await expect(chip('state.transition')).toHaveText(/同层\s*·\s*出 12/)
  await expect(chip('model')).toHaveText(/下层\s*·\s*出 37 \+ 本体出 2/)
  // 节点上不再有表面点阵、端口记号、入出与「共用 ×N」
  await expect(
    page.locator('.vue-flow__node .surface-marks, .vue-flow__node .port-mark, .vue-flow__node [data-testid="node-metrics"], .vue-flow__node .shared-mark'),
  ).toHaveCount(0)
  // DeskState 没有折叠（子模块不多于七个）：没有「+N 条折叠中」
  await expect(page.getByTestId('folded-pill')).toHaveCount(0)
  // IA-7①、IA-8：呈现层撤了分层、子模块折进「+N」——两端都在图里、因折叠没画的线计入「+N 条折叠中 ›」，预算提示另起一行同数；点开展开那一层，计数归零即撤
  await openDesk(page, '/p/h5p-arch-desk?level=present')
  const pill = page.getByTestId('folded-pill')
  await expect(pill).toHaveText(/\+\d+ 条折叠中 ›/)
  const n0 = await pill.getAttribute('data-count')
  const budget = page.getByTestId('line-budget')
  await expect(budget).toContainText('这一层关系较多 · 关系总览 ›')
  await expect(page.getByTestId('budget-folded')).toHaveText(`另有 ${n0} 条折叠中 ›`)
  // 预算提示、筛选痕迹都在视口层：缩放不改变它们的屏幕位置（W3）
  const at = (await budget.boundingBox())!
  await page.getByRole('button', { name: '缩小' }).click()
  expect((await budget.boundingBox())!.y).toBeCloseTo(at.y, 0)
  // 「关系总览 ›」只负责打开关系总览
  await page.getByTestId('budget-overview').click()
  await expect(page.locator('[data-view-tab="matrix"] [role="tab"]').first()).toHaveAttribute('aria-selected', 'true')
  const before = await page.locator('.vue-flow__node').count()
  await pill.click()
  await expect(pill).toHaveCount(0)
  await expect(page.getByTestId('budget-folded')).toHaveCount(0)
  await expect.poll(() => page.locator('.vue-flow__node').count()).toBeGreaterThan(before)
  // 根层：层内关系写在层带头「层内 N」= 矩阵按层汇总的对角（Codex 第 8 条），没有因折叠没画的线，不显示「+N」
  await openDesk(page, '/p/h5p-arch-desk')
  await expect(page.getByTestId('folded-pill')).toHaveCount(0)
  const inner = page.locator('.vue-flow__node[data-id="state"] [data-testid="band-inner"]')
  await expect(inner).toHaveAttribute('data-count', /^\d+$/)
  const n = await inner.getAttribute('data-count')
  await showView(page, 'matrix')
  await expect(page.locator('td[data-cell="state|state"]')).toContainText(n!)
})
