/** 入门页与分层总览（W-10、ADR-0029 三问四修饰、O6、O7、DV-6、DV-9）：「帮助」打开「怎么读这张图」；带内 +N 单击临时展开、不改层次；版本切换里已归档的设计单独一组；设计面板链到 ADR */
import { expect, test } from '@playwright/test'
import { openDesk, query, collapseDisplay, openPanel, showView, PILOT_FIXTURE } from './helpers'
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
  await expect(dialog.locator('h3')).toHaveText(['结构', '交互', '读一条线：三问四修饰', '回放', '对照与治理', '层', '视角与回放共享', '快捷键'])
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

test('DV-6、DV-9：已归档的设计在版本切换里单独一组；设计面板的 ADR 链接在资料区预览', async ({ page }) => {
  await openDesk(page, '/p/h5p-arch-desk')
  await openPanel(page) // 抽屉缺省收起（第二十轮 §4）
  await expect(page.locator('select[aria-label="切换版本"] optgroup[label^="已归档"] option', { hasText: '二期 · 动态视角' })).not.toHaveCount(0)
  await openDesk(page, '/p/h5p-arch-desk/d/phase2-dynamic/r4')
  await openPanel(page) // 抽屉缺省收起（第二十轮 §4）
  await page.locator('.design-section .adr button').click()
  await expect(page.locator('.source-view')).toContainText('ADR-0003')
})

test('L58、L60、L61、L63（ADR-0086）：DeskState 的框外芯片写「上层 · 入 84」等；第二十七轮 DeskState 撤分层后没有多成员带，「+N 条未画」不出现，预算提示在画布下沿', async ({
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
  // L61 只计多成员带的带内直连：当前版本不再有多成员带（ADR-0090），没有「+N 条未画」；弹层的交互在草图里的多成员带上测（交线 B）
  await expect(page.getByTestId('undrawn-pill')).toHaveCount(0)
  // 预算提示（L63）：束数随线 B 的收束（ADR-0091）重定，这里只认格式
  const budget = page.getByTestId('line-budget')
  await expect(budget).toContainText(/常显关系束 \d+ \/ 15（含参与者）/)
  // 审核 S8：「+N 条未画」弹层的交互（第二十六轮 86 G1）与预算提示里「未画 N 条」——改在呈现层（撤了分层、16 个子模块折进「+N」，两端折进同一个「+N」的线计入）
  await openDesk(page, '/p/h5p-arch-desk?level=present')
  const pill = page.getByTestId('undrawn-pill')
  await expect(pill).toHaveText(/\+\d+ 条未画/)
  const undrawn = await pill.getAttribute('data-count')
  await pill.click()
  await expect(page.getByTestId('undrawn-pair').first()).toBeVisible()
  await expect(page.locator('[data-view-tab="matrix"] [role="tab"]').first()).toHaveAttribute('aria-selected', 'true')
  // 弹层按 Esc、点画布空白、换选中都关
  await page.keyboard.press('Escape')
  await expect(page.getByTestId('undrawn-list')).toHaveCount(0)
  await pill.click()
  await expect(page.getByTestId('undrawn-list')).toBeVisible()
  await page.locator('.vue-flow__pane').click({ position: { x: 20, y: 300 } })
  await expect(page.getByTestId('undrawn-list')).toHaveCount(0)
  await pill.click()
  await expect(page.getByTestId('undrawn-list')).toBeVisible()
  await page.locator('.vue-flow__node-core, .vue-flow__node-module').first().locator('.name').click()
  await expect(page.getByTestId('undrawn-list')).toHaveCount(0)
  await page.locator('.vue-flow__pane').click({ position: { x: 20, y: 300 } })
  await expect(page.getByTestId('line-budget')).toContainText(new RegExp(`可在矩阵查到的未画 ${undrawn} 条`))
  // 根层：层内关系写在层带头「层内 N」= 矩阵按层汇总的对角（Codex 第 8 条），没有真正省掉的线，不显示「+N」
  await openDesk(page, '/p/h5p-arch-desk')
  await expect(page.getByTestId('undrawn-pill')).toHaveCount(0)
  const inner = page.locator('.vue-flow__node[data-id="state"] [data-testid="band-inner"]')
  await expect(inner).toHaveAttribute('data-count', /^\d+$/)
  const n = await inner.getAttribute('data-count')
  await showView(page, 'matrix')
  await expect(page.locator('td[data-cell="state|state"]')).toContainText(n!)
})
