/** 入门页与分层总览（W-10、ADR-0029 三问四修饰、O6、O7、DV-6、DV-9）：「帮助」打开「怎么读这张图」；带内 +N 单击临时展开、不改层次；版本切换里已归档的设计单独一组；设计面板链到 ADR */
import { expect, test } from '@playwright/test'
import { openDesk, query, collapseDisplay, openPanel, showView } from './helpers'

test('「⋯ 更多 → 怎么读这张图」打开「怎么读这张图」：结构 / 交互 / 读一条线（三问四修饰）/ 运行 / 对照与治理，另有三视角共享一段（W-10、ADR-0031），Esc 关闭', async ({
  page,
}) => {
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
  await page.locator('.vue-flow__node-more:has(.more.expanded)').click()
  await expect.poll(() => cores.count()).toBe(before)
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

test('L58、L60、L61、L63（ADR-0086）：DeskState 的框外芯片写「上层 · 入 81」等，「+4 条未画」单击打开矩阵并列出 3 对，预算提示在画布下沿', async ({ page }) => {
  await openDesk(page, '/p/h5p-arch-desk?level=state.desk')
  const chip = (id: string) => page.locator(`.vue-flow__node[data-id="boundary:${id}"] [data-testid="chip-counts"]`)
  await expect(chip('present')).toHaveText(/上层\s*·\s*入 81/)
  await expect(chip('state.transition')).toHaveText(/同层\s*·\s*出 9/)
  await expect(chip('model')).toHaveText(/下层\s*·\s*出 35 \+ 本体出 2/)
  // 节点上不再有表面点阵、端口记号、入出与「共用 ×N」
  await expect(
    page.locator('.vue-flow__node .surface-marks, .vue-flow__node .port-mark, .vue-flow__node [data-testid="node-metrics"], .vue-flow__node .shared-mark'),
  ).toHaveCount(0)
  const pill = page.getByTestId('undrawn-pill')
  await expect(pill).toHaveText(/\+4 条未画/)
  await pill.click()
  await expect(page.getByTestId('undrawn-pair')).toHaveCount(3)
  await expect(page.locator('[data-view-tab="matrix"] [role="tab"]').first()).toHaveAttribute('aria-selected', 'true')
  // 审核 86 G1：弹层按 Esc、点画布空白、换选中都关
  await page.keyboard.press('Escape')
  await expect(page.getByTestId('undrawn-list')).toHaveCount(0)
  await pill.click()
  await expect(page.getByTestId('undrawn-list')).toBeVisible()
  await page.locator('.vue-flow__pane').click({ position: { x: 20, y: 300 } })
  await expect(page.getByTestId('undrawn-list')).toHaveCount(0)
  await pill.click()
  await expect(page.getByTestId('undrawn-list')).toBeVisible()
  await page.locator('.vue-flow__node[data-id="boundary:model"]').click()
  await expect(page.getByTestId('undrawn-list')).toHaveCount(0)
  // 审核 86 G3：预算数画面上静息画出的束——DeskState 带到带每个方向一束，共 2 束（不按种类数）
  await page.locator('.vue-flow__pane').click({ position: { x: 20, y: 300 } })
  const budget = page.getByTestId('line-budget')
  await expect(budget).toContainText(/常显关系束 2 \/ 15（含参与者）· 可在矩阵查到的未画 4 条/)
  await expect(budget).toHaveAttribute('data-shown', '2')
  // 根层：层内关系写在层带头「层内 N」= 矩阵按层汇总的对角（Codex 第 8 条），没有真正省掉的线，不显示「+N」
  await openDesk(page, '/p/h5p-arch-desk')
  await expect(page.getByTestId('undrawn-pill')).toHaveCount(0)
  const inner = page.locator('.vue-flow__node[data-id="state"] [data-testid="band-inner"]')
  await expect(inner).toHaveAttribute('data-count', /^\d+$/)
  const n = await inner.getAttribute('data-count')
  await showView(page, 'matrix')
  await expect(page.locator('td[data-cell="state|state"]')).toContainText(n!)
})
