/**
 * 草图里指定层（第二十一轮波 4 T4.R，DL-44，ADR-0063 修订节）：DeskState（state.desk）声明了分层——
 * AI 加一个框并用 setStratum 指定层，认可不再被「不属于任何一层」拦；人在选中面板的「层」字段指定同样解开。
 * 临时设计挂在本轮临时模型根目录的 h5p-arch-desk/（ADR-0077）designs/ 下，结束后删掉并撤销指纹与拦截记录里的痕迹。
 */
import fs from 'node:fs'
import { expect, test, type Page } from '@playwright/test'
import { graphNode, LOAD_BUDGET, openSketchPanel, sketchOn } from './helpers'

const dock = (page: Page) => page.locator('[data-region="views"]')
const dialogue = (page: Page) => dock(page).getByTestId('dialogue')
const input = (page: Page) => dialogue(page).getByRole('textbox', { name: '对话输入' })
const cards = (page: Page) => dialogue(page).getByTestId('proposal-card')
async function round(page: Page, text: string) {
  const n = await cards(page).count()
  await input(page).fill(text)
  await input(page).press('Enter')
  await expect(cards(page)).toHaveCount(n + 1, { timeout: LOAD_BUDGET })
  await expect(page.getByTestId('ai-editing')).toHaveCount(0)
}
const bar = (page: Page) => page.locator('.info-bar')
async function save(page: Page) {
  await bar(page).getByRole('button', { name: '保存' }).click()
  await expect(bar(page).locator('.dirty')).toHaveCount(0, { timeout: LOAD_BUDGET })
}
const NEW = 'state.desk.run-derive'

test('DL-44 AI 用 setStratum 给新框指定层：保存后草图文件写进层的成员，认可总览打开（不被「不属于任何一层」拦）', async ({ page }) => {
  test.setTimeout(90_000)
  const { restore, dir } = await sketchOn(page, 'zz-e2e-w4-stratum-ai', { goal: '波 4 T4.R' })
  try {
    await round(page, '#stratum-add 加一个运行派生，放进会话层')
    await expect(graphNode(page, NEW)).toBeVisible()
    await save(page)
    const text = fs.readFileSync(`${dir}/sketches/state.desk.yaml`, 'utf8')
    expect(text).toMatch(/- id: session[\s\S]*?- state\.desk\.run-derive/)
    await bar(page).getByRole('button', { name: '认可', exact: true }).click({ force: true }) // LY-21：被拦时只是 aria-disabled 的样子，仍可点（点了说原因）
    await expect(page.getByTestId('accept-dialog')).toBeVisible()
    // DL-86：给新框指定层同时是一节分层改动，自成一项（「修改 DeskState 的分层」）
    await expect(page.getByTestId('accept-dialog').getByTestId('accept-item').filter({ hasText: '运行派生' })).toHaveCount(1)
  } finally {
    await restore()
  }
})

test('DL-44 没指定层时认可被拦并提示去「层」里指定；人在选中面板的「层」字段选了之后认可放行', async ({ page }) => {
  test.setTimeout(90_000)
  const { restore } = await sketchOn(page, 'zz-e2e-w4-stratum-human', { goal: '波 4 T4.R' })
  try {
    await round(page, '#stratum-bare 加一个运行派生')
    await save(page)
    await bar(page).getByRole('button', { name: '认可', exact: true }).click({ force: true }) // LY-21：被拦时只是 aria-disabled 的样子，仍可点（点了说原因）
    await expect(page.getByTestId('accept-dialog')).toHaveCount(0, { timeout: LOAD_BUDGET })
    // LY-21：原因贴在「认可」按钮下（accept-why）
    await expect(bar(page).getByTestId('accept-why')).toContainText('不属于任何一层')
    // 人：选中新框 → 面板「层」字段
    await graphNode(page, NEW).locator('.name').click()
    await openSketchPanel(page)
    // X42（第二十四轮 R7）：层是分段按钮
    const sel = page.locator('[data-name="module-stratum"]')
    await expect(sel).toHaveAttribute('data-value', '')
    await sel.locator('[data-value="session"]').click()
    await expect(sel).toHaveAttribute('data-value', 'session')
    await save(page)
    await bar(page).getByRole('button', { name: '认可', exact: true }).click({ force: true }) // LY-21：被拦时只是 aria-disabled 的样子，仍可点（点了说原因）
    await expect(page.getByTestId('accept-dialog')).toBeVisible()
  } finally {
    await restore()
  }
})

test('X31（第二十三轮补丁 C24）：DeskState 的草图按分层画层带；没指定层的新框在「未归层」带；拖进「会话」带 = 换层（一步，未归层带随之消失）', async ({
  page,
}) => {
  test.setTimeout(90_000)
  const { restore } = await sketchOn(page, 'zz-e2e-c24-band', { goal: '补丁 C24' })
  try {
    const band = (id: string) => page.locator(`[data-testid="sketch-stratum"][data-stratum="${id}"]`)
    await expect(band('session')).toBeVisible({ timeout: LOAD_BUDGET })
    await round(page, '#stratum-bare 加一个运行派生')
    await expect(band('')).toContainText('未归层')
    await expect(band('')).toContainText('1 个')
    // 落点取会话带的带头一行（没有模块，不会落成降级）
    const t = (await band('session').boundingBox())!
    const b = (await graphNode(page, NEW).locator('.name').boundingBox())!
    await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2)
    await page.mouse.down()
    await page.mouse.move(t.x + t.width - 60, t.y + 8, { steps: 10 })
    await page.mouse.up()
    await expect(band('')).toHaveCount(0)
    await graphNode(page, NEW).locator('.name').click()
    await openSketchPanel(page)
    await expect(page.locator('[data-name="module-stratum"]')).toHaveAttribute('data-value', 'session')
  } finally {
    await restore()
  }
})
