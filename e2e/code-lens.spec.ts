/**
 * 代码画法（ADR-0096，第二十八轮批 4；CV-1–CV-10）：页头「代码 ▾」三值关 / 对照 / 只看依赖，默认关；来源提交写在按钮上；
 * 静息差异提示点了打开对照并停在第 1 处（CV-9）；对照画布条「本层差异 N 处（成员 M 条）」（CV-7）；差异首层四类人话、本处的件（CV-6、CV-7）；
 * 「这对模块的全部代码联系 ›」切到只看依赖、按依赖类型分组（H5，W4-6、W4-7）；切回关时依赖落在交互边 / 模块对上，折进同一节点时清空并写原因（CV-5）。
 * 读 h5player 的 Application 层（违规与缺代码依据同在，T2 的样例条件）。
 */
import { expect, test } from '@playwright/test'
import { LOAD_BUDGET, codeMenu, openDesk, pickCode, query, showView, views } from './helpers'

test('CV-1、CV-9、CV-7：默认关、右上静息差异提示；点「对照 ›」打开对照并停在第 1 处，按钮写来源提交，画布条与提示同数', async ({ page }) => {
  await openDesk(page, '/p/h5player?level=app')
  await expect(codeMenu(page)).toHaveAttribute('data-code', 'claim')
  await expect(codeMenu(page).getByTestId('code-btn')).toBeEnabled({ timeout: LOAD_BUDGET })
  const quiet = page.getByTestId('quiet-diff')
  await expect(quiet).toHaveText(/本层与代码有 \d+ 处差异 · 对照 ›/, { timeout: LOAD_BUDGET })
  const n = await quiet.getAttribute('data-count')
  await quiet.click()
  await expect.poll(() => query(page).get('v')).toBe('c')
  await expect.poll(() => query(page).get('sel')).toMatch(/^b:.+=>.+$/)
  await expect(codeMenu(page).getByTestId('code-btn')).toHaveText(/代码 ▾ 对照 · [0-9a-f]{8}/)
  const bar = page.getByTestId('contrast-bar')
  await expect(bar).toHaveAttribute('data-places', n!)
  await expect(bar).toContainText(new RegExp(`本层差异\\s*${n}\\s*处（成员 \\d+ 条）`))
  await expect(page.getByTestId('place-where')).toHaveText(/^第 1 处/)
  await expect(quiet).toHaveCount(0)
})

test('CV-6、CV-7：核对里的处只用四类人话；当前一处写「暂时核不了」不计入、列出对应的件（件数与成员数各自成立）；「全部代码联系 ›」切到只看依赖并分组', async ({
  page,
}) => {
  await openDesk(page, '/p/h5player?level=app&v=c&sel=b:app.timeshift%3D%3Eboundary:infra')
  await showView(page, 'check')
  const places = views(page).getByTestId('contrast-places')
  await expect(places).toBeVisible({ timeout: LOAD_BUDGET })
  const tags = await places.locator('.place .tag').allInnerTexts()
  for (const t of tags) expect(t).toMatch(/^(缺代码依据|没写进描述|违反规则|暂时核不了) \d+$/)
  const cur = places.locator('li[data-place="app.timeshift=>boundary:infra"]')
  await expect(cur.getByTestId('place-unjudged')).toHaveText(/本处另有 \d+ 条暂时核不了/)
  const todos = cur.getByTestId('place-todos')
  await expect(todos).toHaveAttribute('data-count', /^[1-9]\d*$/)
  await todos.getByTestId('place-todos-open').click()
  await expect(todos.locator('li[data-todo-key]').first()).toBeVisible()
  await cur.getByTestId('place-all-deps').click()
  await expect.poll(() => query(page).get('v')).toBe('f')
  expect(query(page).get('sel')).toBe('b:app.timeshift=>boundary:infra')
  await showView(page, 'description')
  const code = views(page).getByTestId('pair-code')
  await expect(code).toContainText(/全部代码联系 \d+ 条/)
  const groups = await code.locator('[data-dep-group]').evaluateAll(els => els.map(e => e.getAttribute('data-dep-group')))
  const order = ['interaction', 'value', 'type', 'assembly', 'extends']
  expect(groups.map(g => order.indexOf(g!))).toEqual([...groups.map(g => order.indexOf(g!))].sort((a, b) => a - b))
})

test('CV-5：从只看依赖切回关——没有交互边的依赖落在模块对上；两端折进同一节点时清空并写原因', async ({ page }) => {
  await openDesk(page, '/p/h5player?level=app&v=f&sel=d:app.factories.base-%3Eapp.solution.ports')
  await expect(codeMenu(page)).toHaveAttribute('data-code', 'fact')
  await pickCode(page, 'claim')
  await expect.poll(() => query(page).get('sel')).toBe('b:app.factories=>app.solution')
  await expect(page.getByTestId('dropped-note')).toHaveCount(0)
  // 根层：两端都在 Application 层里（折进同一个节点）
  await openDesk(page, '/p/h5player?v=f&sel=d:app.factories.base-%3Eapp.solution.ports')
  await expect(codeMenu(page)).toHaveAttribute('data-code', 'fact')
  await pickCode(page, 'claim')
  await expect.poll(() => query(page).get('sel')).toBeNull()
  await showView(page, 'description')
  await expect(views(page).getByTestId('dropped-note')).toHaveAttribute('data-reason', 'same-node')
  await expect(views(page).getByTestId('dropped-note')).toContainText('折进了同一个节点')
})
