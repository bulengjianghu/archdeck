/**
 * 认可与任务单（第二十一轮波 3；验收草案 07 §12 用例 9、10，TK-1–TK-4、DL-32–DL-38）：
 * 认可前总览 → 已认可（草图锁定：拖框、对话的「改」都被拒并提示「回到起草」）→ 改动页签切任务模式（状态列、撤回灰、复制给 agent、导出 JSON，
 * 当前版本重新生成后自动重算）→ 回到起草（任务单标「认可已撤回」）→ 改一处再认可（指纹更新、任务单重算）；放弃后设计不在卡片上、草图与对话仍可开。
 * agent 是假 agent 替身；每个用例在本轮临时模型根目录的 h5p-arch-desk/（ADR-0077）designs/ 下建一个临时设计（挂在 DeskState 上），结束后删掉并撤销指纹与拦截记录里的痕迹。
 */
import { modelDir, transitionCodeRef, writeTransitionCode } from './modelRoot'
import fs from 'node:fs'
import path from 'node:path'
import { expect, test, type Page } from '@playwright/test'
import { graphNode, LOAD_BUDGET, openDesk, openSketchPanel, sketchOn, openChangesTab } from './helpers'

const PROJECT = modelDir('h5p-arch-desk')

// 收尾 S0：临时设计的清理放在 afterEach——用例超时或断言失败时 try/finally 可能被打断，afterEach 一定跑（sketchOn 自己没建成时已清过）
let cleanup: (() => Promise<void>) | undefined
let cleanCode = () => {}
test.afterEach(async () => {
  cleanCode()
  cleanCode = () => {}
  await cleanup?.()
  cleanup = undefined
})

const dock = (page: Page) => page.locator('[data-region="views"]')
const dialogue = (page: Page) => dock(page).getByTestId('dialogue')
const input = (page: Page) => dialogue(page).getByRole('textbox', { name: '对话输入' })
const cards = (page: Page) => dialogue(page).getByTestId('proposal-card')
async function round(page: Page, text: string) {
  const n = await cards(page).count()
  await input(page).fill(text)
  await input(page).press('Enter')
  // 一轮的等待按 agent 的超时预算（playwright.config 的 ARCH_AGENT_TIMEOUT_MS = 20s）留余量：机器负载高时服务端读描述就要好几秒
  await expect(cards(page)).toHaveCount(n + 1, { timeout: 25_000 })
  await expect(page.getByTestId('ai-editing')).toHaveCount(0)
}
const bar = (page: Page) => page.locator('.info-bar')
async function save(page: Page) {
  await bar(page).getByRole('button', { name: '保存' }).click()
  await expect(bar(page).locator('.dirty')).toHaveCount(0, { timeout: LOAD_BUDGET })
}
async function accept(page: Page) {
  await bar(page).getByRole('button', { name: '认可', exact: true }).click({ force: true }) // LY-21：被拦时只是 aria-disabled 的样子，仍可点（点了说原因）
  const dlg = page.getByTestId('accept-dialog')
  await expect(dlg).toBeVisible()
  return dlg
}
/** 认可、回到起草、放弃都是写请求：负载下服务端读描述、算估算要好几秒（冷启动时首轮实测 >10 s，收尾 S0），按 LOAD_BUDGET 等 */
async function confirmAccept(page: Page) {
  await page.getByTestId('accept-dialog').getByTestId('accept-confirm').click()
  await expect(page.getByTestId('accept-dialog')).toHaveCount(0, { timeout: LOAD_BUDGET })
  await expect(bar(page).locator('.chip.accepted')).toHaveText('已认可', { timeout: LOAD_BUDGET })
}
/** LY-17：「改动」在视图区下组（原侧栏「改动」页） */
const openChanges = (page: Page) => openChangesTab(page)
/** 画布上节点的位置（Vue Flow 节点的 transform；X56：草图就是浏览的画布，位置由引擎排） */
const shown = (page: Page): Promise<Record<string, string>> =>
  page.evaluate(() => {
    type El = { dataset: { id?: string }; style: { transform: string } }
    const doc = (globalThis as unknown as { document: { querySelectorAll(q: string): ArrayLike<El> } }).document
    return Object.fromEntries(Array.from(doc.querySelectorAll('.vue-flow__node')).map(n => [n.dataset.id ?? '', n.style.transform]))
  })

test('用例 9：认可——总览列出全设计改动与影响面，确认后「已认可」、草图锁定；页签切任务模式（状态列、撤回灰、复制与导出）；拖框与对话的「改」被拒并提示「回到起草」；当前版本重新生成后自动重算', async ({
  page,
  context,
}) => {
  test.setTimeout(120_000)
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  const regenerated = path.join(PROJECT, 'modules/zz-e2e-w3-derived.yaml')
  const { restore, yaml } = await sketchOn(page, 'zz-e2e-w3-accept', { mount: 'state.transition', extra: [regenerated] })
  cleanup = restore
  await round(page, '#approval-add 加一个认可')
  // 未保存时「认可」被拒并说明
  await bar(page).getByRole('button', { name: '认可', exact: true }).click({ force: true }) // LY-21：被拦时只是 aria-disabled 的样子，仍可点（点了说原因）
  await expect(page.getByTestId('accept-dialog')).toHaveCount(0)
  await expect(bar(page).getByRole('status')).toContainText('未保存')
  await save(page)
  // 认可 ▾ 的下拉保留「复制展开指令」
  await bar(page).getByRole('button', { name: '更多认可动作' }).click()
  await expect(page.getByRole('menuitem', { name: /复制展开指令/ })).toBeVisible()
  await page.keyboard.press('Escape')
  // 认可前总览：带号的改动、影响面（按当前描述估）
  const dlg = await accept(page)
  await expect(dlg.getByTestId('accept-item')).toHaveCount(1)
  await expect(dlg.getByTestId('accept-item')).toContainText(/#\d+ 新增 认可/)
  await expect(dlg.getByTestId('accept-impact')).toContainText('按当前描述估')
  await confirmAccept(page)
  await expect(page.getByTestId('design-locked')).toContainText('回到起草')
  await expect(bar(page).getByRole('button', { name: '回到起草' })).toBeVisible()
  await expect(bar(page).getByRole('button', { name: '保存' })).toHaveCount(0)
  expect(yaml()).toMatch(/status: accepted/)
  expect(yaml()).toMatch(/approval:[\s\S]*sketches\/state\.transition\.yaml: [0-9a-f]{40}/)

  // 任务模式：号不变、多状态列、撤回变灰；复制与导出
  const tab = await openChanges(page)
  // 认可后任务单要等核验算完才出：负载下按 LOAD_BUDGET 等
  await expect(tab.getByTestId('task-head')).toContainText('有效', { timeout: LOAD_BUDGET })
  await expect(tab.getByTestId('change-row')).toHaveCount(1)
  await expect(tab.getByTestId('task-state')).toHaveText(['待做'])
  for (const b of await tab.getByTestId('withdraw-item').all()) await expect(b).toBeDisabled()
  await expect(tab.getByTestId('tab-withdraw-round')).toBeDisabled()
  await tab.getByTestId('copy-tasks').click()
  await expect(tab.getByTestId('copy-tasks')).toHaveText('已复制')
  const md = await page.evaluate(() => (globalThis as unknown as { navigator: { clipboard: { readText(): Promise<string> } } }).navigator.clipboard.readText())
  expect(md).toContain('# 任务单：设计「E2E zz-e2e-w3-accept」')
  expect(md).toMatch(/## #\d+ 待做 · 新增/)
  // LY-20：导出 Markdown，与复制的那份（即 arch tasks 的输出）逐字相同
  const [download] = await Promise.all([page.waitForEvent('download'), tab.getByTestId('export-tasks').click()])
  expect(download.suggestedFilename()).toBe('tasks-zz-e2e-w3-accept.md')
  expect(fs.readFileSync((await download.path())!, 'utf8')).toBe(md)
  // LY-38（ADR-0092）：认可后侧栏「改动」页改叫「任务单」（竖栏图标的名字与页名）
  await expect(page.locator('[data-region="rail"] [data-rail="changes"]')).toHaveAttribute('aria-label', '任务单')
  await expect(page.locator('[data-region="sidebar"] [data-side-page-name]')).toHaveText('任务单')

  // 拖框被拒（X57，ADR-0089）：认可锁定后拖起即给出原因（「回到起草」）、不产生改动项、节点不动
  const before = await shown(page)
  const items = await page.getByTestId('change-row').count()
  const b = (await graphNode(page, 'state.transition.session').locator('.name').boundingBox())!
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2)
  await page.mouse.down()
  await expect(page.locator('.canvas .edit-layer .edit-refused-why')).toContainText('回到起草')
  await page.mouse.move(b.x + b.width / 2 + 60, b.y + b.height / 2 + 30, { steps: 8 })
  await page.mouse.up()
  await expect(page.locator('.canvas .edit-layer')).toHaveAttribute('data-state', 'idle')
  expect(await shown(page)).toEqual(before)
  await expect(page.getByTestId('change-row')).toHaveCount(items)
  await expect(bar(page).locator('.dirty')).toHaveCount(0)
  // 对话只问（草图里没有模式切换，DL-72），提示「回到起草」
  await expect(dialogue(page).getByTestId('mode-pick')).toHaveCount(0)
  await expect(dialogue(page).getByTestId('dialogue-lock')).toContainText('回到起草')

  // 代码按草图改好（DL-88：关系要有代码证据）、当前版本重新生成（这里直接写一份描述代替）：不点任何按钮，做到的项打 ✓
  cleanCode = writeTransitionCode('approval')
  fs.writeFileSync(
    regenerated,
    `modules:\n  - { id: state.transition.approval, name: 认可, parent: state.transition, responsibility: E2E 临时, summary: E2E 临时, codeRefs: [${transitionCodeRef('approval')}] }\nrelations:\n  - { id: rel.e2e-w3-approval, from: state.transition.approval, to: state.transition.session, type: queries, description: 读编辑会话, purpose: E2E }\n`,
  )
  await openChanges(page)
  await expect(tab.getByTestId('task-state')).toHaveText(['✓'], { timeout: 20_000 })
  await expect(tab.getByTestId('task-counts')).toContainText('✓ 1')
})

test('用例 10：回到起草——回「起草中」、任务单标「认可已撤回」；改一处再认可，指纹更新、任务单重算', async ({ page }) => {
  test.setTimeout(120_000)
  const { restore, yaml } = await sketchOn(page, 'zz-e2e-w3-withdraw', { mount: 'state.transition' })
  cleanup = restore
  await round(page, '#approval-add 加一个认可')
  await save(page)
  await accept(page)
  await confirmAccept(page)
  const first = /sketches\/state\.transition\.yaml: ([0-9a-f]{40})/.exec(yaml())![1]
  // 回到起草：二次确认
  await bar(page).getByRole('button', { name: '回到起草' }).click()
  await page.getByRole('dialog', { name: '回到起草？' }).getByRole('button', { name: '回到起草' }).click()
  await expect(bar(page).locator('.chip.draft')).toHaveText('起草中', { timeout: LOAD_BUDGET })
  await expect(page.getByTestId('design-locked')).toHaveCount(0)
  expect(yaml()).toMatch(/status: draft/)
  expect(yaml()).toMatch(/withdrawnAt:/)
  const tab = await openChanges(page)
  // 撤回认可后设计信息重读才出这一行：负载下按 LOAD_BUDGET 等（与合并会话 DL-41 同例）
  await expect(tab.getByTestId('task-withdrawn')).toContainText('认可已撤回', { timeout: LOAD_BUDGET })
  await expect(tab.getByTestId('task-state')).toHaveCount(0)
  await expect(dialogue(page).getByTestId('dialogue-lock')).toHaveCount(0)
  // 改一处（AI 再一轮）、保存、再认可
  await round(page, '#approval-rename url 改名')
  await save(page)
  await expect(tab.getByTestId('change-row')).toHaveCount(2)
  await accept(page)
  await confirmAccept(page)
  const second = /sketches\/state\.transition\.yaml: ([0-9a-f]{40})/.exec(yaml())![1]
  expect(second).not.toBe(first)
  expect(yaml()).not.toMatch(/withdrawnAt:/)
  await openChanges(page)
  // 认可后任务单要等核验算完才出：负载下按 LOAD_BUDGET 等
  await expect(tab.getByTestId('task-head')).toContainText('有效', { timeout: LOAD_BUDGET })
  await expect(tab.getByTestId('task-state')).toHaveCount(2)

  // 收尾 S1（DL-45）：当前版本的侧栏「待办」页里（LY-34，ADR-0092；原「问题」资料标签），这个已认可未归档设计的偏差在「待修」、
  // 尾标「任务单待做」（与 lint:model 同口径）。严重度（提醒 / 错误）待办页不分，只看口径：在待修的「草图偏差」种类下
  await openDesk(page, '/p/h5p-arch-desk')
  await page.locator('[data-todo-pill]').click()
  const todo = page.getByTestId('todo-page')
  await page.locator('[data-todo-sort="kind"]').click()
  const fix = todo.locator('[data-todo-group="fix"]')
  await expect(fix).toBeVisible({ timeout: LOAD_BUDGET })
  const more = fix.locator('li', { has: page.locator('[data-todo-kind]', { hasText: '草图偏差' }) }).locator('.row.more')
  if (await more.count()) await more.click()
  const mine = fix.locator('[data-todo-item]', { hasText: '设计「zz-e2e-w3-withdraw」' })
  await expect(mine.first()).toBeVisible()
  await expect(mine.first()).toContainText('（任务单待做）')
})

test('放弃：设计面板「放弃设计」二次确认后为「已放弃」、只看；项目卡片不再列出，草图与对话仍可开', async ({ page }) => {
  // 打开两次画布（负载下各可达 LOAD_BUDGET），60 s 不够
  test.setTimeout(120_000)
  const { restore, yaml } = await sketchOn(page, 'zz-e2e-w3-abandon', { mount: 'state.transition' })
  cleanup = restore
  await openSketchPanel(page)
  await page.getByTestId('abandon-design').click()
  await page
    .getByRole('dialog', { name: /放弃设计/ })
    .getByRole('button', { name: '放弃设计' })
    .click()
  await expect(bar(page).locator('.chip.abandoned')).toHaveText('已放弃', { timeout: LOAD_BUDGET })
  await expect(page.getByTestId('design-locked')).toHaveText('只看')
  expect(yaml()).toMatch(/status: abandoned/)
  await expect(bar(page).getByRole('button', { name: '认可', exact: true })).toHaveCount(0)
  // 草图与对话仍可开：真的重新加载（从磁盘读回已放弃的设计）
  // 收尾复跑：先开草图、最后才去项目卡片页——卡片页在任一描述变化时都重取 projects.json（全部项目的健康度，开发服务器上同步算），
  // 4 个 worker 一起写描述时这些请求排队把开发服务器堵住，紧接着开草图的模块与 sketch.json 都等不到
  await page.reload()
  await openDesk(page, `/p/h5p-arch-desk/d/zz-e2e-w3-abandon/sketch`)
  // X56（ADR-0089）：草图 = 浏览的画布 + 编辑层
  await expect(page.locator('.canvas .edit-layer')).toBeAttached()
  // LY-36：对话条常驻底部（收着时也有输入框与锁的说明）
  await expect(dialogue(page)).toBeVisible({ timeout: LOAD_BUDGET })
  await expect(dialogue(page).getByTestId('dialogue-lock')).toBeVisible()
  // 项目卡片不再列出（卡片页读 projects.json，负载下要好几秒）
  await page.goto('./')
  const card = page.locator('ul.grid > li', { has: page.locator('code.id', { hasText: /^h5p-arch-desk$/ }) })
  await expect(card).toBeVisible({ timeout: LOAD_BUDGET })
  await expect(card).not.toContainText('E2E zz-e2e-w3-abandon')
})
