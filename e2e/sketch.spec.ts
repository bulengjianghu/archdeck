/**
 * 草图（§6.13）：打开设计的草图、对比当前版本、「交给 AI」；故意制造偏差后侧栏「待办」页（LY-34，ADR-0092；原问题页签）出现「草图偏差」，认可后消失。
 * 偏差用加文件的方式制造（往 r4 快照里塞一个挂在封闭子树下的模块），结束后删掉；认可写进真实的 design.yaml，结束后恢复。
 */
import { modelDir } from './modelRoot'
import fs from 'node:fs'
import path from 'node:path'
import { expect, test, type Page } from '@playwright/test'
import { openDesk, openSketchPanel, restoreOwned, switchVersion, openPanel } from './helpers'

/** LY-34：画布「⚠ N 待办」切到侧栏待办页，按种类排；返回「待修」组 */
async function todoFix(page: Page) {
  await page.locator('[data-todo-pill]').click()
  await page.locator('[data-todo-sort="kind"]').click()
  const fix = page.getByTestId('todo-page').locator('[data-todo-group="fix"]')
  // 每种先列 8 条：展开「另 N 个」
  for (const more of await fix.locator('.row.more').all()) await more.click()
  return fix
}

const DESIGN = path.join(modelDir('h5p-arch-desk'), 'designs/phase2-dynamic')
const EXTRA = path.join(DESIGN, 'r4/modules/zz-e2e-deviation.yaml')
const OWNED = path.join(modelDir('h5p-arch-desk'), 'governance/owned.json')
const designYaml = path.join(DESIGN, 'design.yaml')

test.describe.configure({ mode: 'serial' })

test('DV-10：版本切换里草图排在 r1 之前；打开草图即草图画布（ADR-0025）；已实现的设计只看（DL-34：信息条标「只看」，没有保存与认可）', async ({ page }) => {
  await openDesk(page, '/p/h5p-arch-desk/d/phase2-dynamic/r4')
  await openPanel(page) // 抽屉缺省收起（第二十轮 §4）
  const options = await page.locator('select[aria-label="切换版本"] option').allTextContents()
  const r1 = options.findIndex(o => o.includes('· r1'))
  expect(options[r1 + 1]).toContain('✎')
  await switchVersion(page, 'phase2-dynamic/sketch')
  const bar = page.locator('.info-bar')
  await expect(bar.locator('.kind')).toHaveText('草图')
  // X56（ADR-0089）：草图 = 浏览的画布 + 编辑层
  await expect(page.locator('.canvas .edit-layer')).toBeAttached()
  await expect(page.locator('.vue-flow__node-band')).toHaveCount(3)
  // 面包屑在画布页头（LY-5b，根草图只有一级）；对比区：六类计数，口径缺省相对基线
  await expect(page.locator('[data-head="canvas"] [data-testid="sketch-crumbs"] [data-crumb="root"]')).toHaveCount(1)
  await expect(bar.locator('.cmp-btn')).toContainText('对比 相对基线')
  await expect(page.getByTestId('design-locked')).toHaveText('只看')
  await expect(bar.getByRole('button', { name: '认可', exact: true })).toHaveCount(0)
  await expect(bar.getByRole('button', { name: '保存', exact: true })).toHaveCount(0)
  // LY-11：草图面板在下组「描述」（抽屉已删，LY-16）
  await openSketchPanel(page)
  await expect(page.locator('[data-testid="sketch-panel"]')).toBeVisible()
})

test('X4：r4 与草图一致；故意制造偏差（封闭子树多出子模块）后待办页「待修」出现「草图偏差」；认可提醒级偏差后它从待修消失', async ({ page }) => {
  const before = fs.readFileSync(designYaml, 'utf8')
  const owned = fs.readFileSync(OWNED, 'utf8')
  try {
    await openDesk(page, '/p/h5p-arch-desk/d/phase2-dynamic/r4')
    await openPanel(page) // 抽屉缺省收起（第二十轮 §4）
    await expect(page.locator('.panel')).toContainText('与草图一致')

    fs.writeFileSync(EXTRA, 'modules:\n  - { id: model.scenario.e2e, name: E2E 多出来的, parent: model.scenario, responsibility: 只为核验 }\n')
    const fix = await todoFix(page)
    const item = fix.locator('[data-todo-item]', { hasText: '封闭子树多出子模块' })
    await expect(item.first()).toBeVisible()
    fs.rmSync(EXTRA)
    await expect(fix.locator('[data-todo-item]', { hasText: '封闭子树多出子模块' })).toHaveCount(0)

    // 提醒级偏差：r1 缺草图的接口 if.state.transition；在 r1 上认可它
    await openDesk(page, '/p/h5p-arch-desk/d/phase2-dynamic/r1')
    await openPanel(page) // 抽屉缺省收起（第二十轮 §4）
    const fix1 = await todoFix(page)
    const warn = fix1.locator('[data-todo-item]', { hasText: 'if.state.transition' })
    await expect(warn).toHaveCount(1)
    // 待办页在侧栏、描述在视图区：两边同时可见，在描述里认可，再看待办页
    await openPanel(page)
    const form = page.locator('.panel .dev', { hasText: 'if.state.transition' })
    await form.getByRole('button', { name: '认可偏差（写理由）' }).click()
    await form.locator('textarea, input').fill('E2E：r1 还没有视图状态转移')
    await form.getByRole('button', { name: '写入' }).click()
    await expect(page.locator('.panel .dev', { hasText: 'if.state.transition' })).toContainText('已认可')
    // 认可后降为提示（不计入），从「待修」消失
    await expect(fix1.locator('[data-todo-item]', { hasText: 'if.state.transition' })).toHaveCount(0)
  } finally {
    if (fs.existsSync(EXTRA)) fs.rmSync(EXTRA)
    fs.writeFileSync(designYaml, before)
    restoreOwned(OWNED, owned, ['designs/phase2-dynamic/design.yaml'])
  }
})
