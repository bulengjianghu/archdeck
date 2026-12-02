/**
 * 认可与任务单（第二十八轮 L-UI：界面只读加认可，IA-34、ADR-0098 决策 3；原用例 9 改写）：
 * 智能体写草图（这里直接写草图文件，代替 sketch write）→ 页面随文件推送刷新出改动 → 「改动」页底部「设计认可」（检查单之下，唯一认可门）
 * → 认可前总览带理由确认 → 已认可：信息条「已认可 · 只读」、改动页切任务单（状态列、复制与导出、页底只读说明），没有撤回、保存、回到起草、对话的「改」
 * → 当前版本重新生成后自动重算 ✓。回到起草、放弃归智能体（带人的原话），原用例 10 与「放弃」随界面写入撤掉。
 * 每个用例在本轮临时模型根目录的 h5p-arch-desk/（ADR-0077）designs/ 下建一个临时设计（挂在 state.transition），结束后删掉并撤销指纹与拦截记录里的痕迹。
 */
import { modelDir, transitionCodeRef, writeTransitionCode } from './modelRoot'
import fs from 'node:fs'
import path from 'node:path'
import { expect, test, type Page } from '@playwright/test'
import { agentAddsModules, LOAD_BUDGET, sketchOn, openChangesTab, waiveAll, sayThenAccept } from './helpers'

const PROJECT = modelDir('h5p-arch-desk')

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
/** 第二十八轮波 3 G：信息条并进画布页头 */
const bar = (page: Page) => page.locator('[data-head="canvas"]')

test('用例 9（IA-34）：智能体写草图后页面出改动；改动页底部「设计认可」带理由确认 → 已认可、任务单；界面没有任何编辑与回到起草；当前版本重新生成后自动重算', async ({
  page,
  context,
}) => {
  test.setTimeout(120_000)
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  const regenerated = path.join(PROJECT, 'modules/zz-e2e-w3-derived.yaml')
  const { restore, yaml } = await sketchOn(page, 'zz-e2e-w3-accept', { mount: 'state.transition', extra: [regenerated] })
  cleanup = restore
  // 信息条只读：没有保存、撤销、校验、回到起草；「…」里只有复制展开指令
  await expect(page.getByTestId('sketch-readonly')).toContainText('只读')
  for (const name of ['保存', '撤销', '重做', '放弃', '校验', '回到起草', '拆成任务'])
    await expect(bar(page).getByRole('button', { name, exact: true })).toHaveCount(0)
  await bar(page).getByRole('button', { name: '更多' }).click()
  await expect(page.getByTestId('copy-expand')).toBeVisible()
  await page.keyboard.press('Escape')

  agentAddsModules('zz-e2e-w3-accept', 'state.transition', [{ id: 'approval', name: '认可' }], { queries: [['approval', 'session']] })
  const tab = await openChangesTab(page)
  await expect(tab.getByTestId('change-row')).toHaveCount(1, { timeout: LOAD_BUDGET })
  // 改动行没有撤回；顶部两种比较
  await expect(tab.getByTestId('withdraw-item')).toHaveCount(0)
  await expect(tab.getByTestId('tab-withdraw-round')).toHaveCount(0)
  await expect(tab.getByTestId('compare-seg')).toContainText('我改了什么')
  // DL-109、W4-2：新增的核心模块没有调用方——检查单拦着，写理由放行后解除（认可类，写决定记录）
  await expect(tab.getByTestId('checklist')).toContainText('没有调用方')
  await expect(tab.getByTestId('accept-bar').getByTestId('accept-button')).toBeDisabled()
  await waiveAll(page, '认可框先落，调用方下一批接')
  // 唯一认可门在改动页底部
  const acceptBar = tab.getByTestId('accept-bar')
  await expect(acceptBar).toBeVisible({ timeout: LOAD_BUDGET })
  await expect(acceptBar.getByTestId('accept-button')).toBeEnabled({ timeout: LOAD_BUDGET })
  await acceptBar.getByTestId('accept-button').click()
  // G2（SY-41）：先说一说，三项都满足才「认可」；总览里的认可理由是最后一轮原话
  const dlg = await sayThenAccept(page, '草图与方案对齐')
  await expect(dlg.getByTestId('accept-item')).toHaveCount(1)
  await expect(dlg.getByTestId('accept-item')).toContainText(/#\d+ 新增 认可/)
  await expect(dlg.getByTestId('accept-impact')).toContainText('按当前描述估')
  await expect(dlg.getByTestId('accept-reason')).toHaveCount(0)
  await dlg.getByTestId('accept-confirm').click()
  await expect(dlg).toHaveCount(0, { timeout: LOAD_BUDGET })
  await expect(page.getByTestId('sketch-readonly')).toHaveText('已认可 · 只读', { timeout: LOAD_BUDGET })
  await expect(page.getByTestId('sketch-readonly')).toHaveText('已认可 · 只读')
  expect(yaml()).toMatch(/status: accepted/)
  expect(yaml()).toMatch(/approval:[\s\S]*sketches\/state\.transition\.yaml: [0-9a-f]{40}/)

  // 任务单：状态列、复制与导出、页底只读说明；没有撤回与提前生效
  await expect(tab.getByTestId('task-head')).toContainText('有效', { timeout: LOAD_BUDGET })
  await expect(tab.getByTestId('task-state')).toHaveText(['待做'])
  await expect(tab.getByTestId('accept-record')).toBeVisible()
  await expect(tab.getByTestId('tasks-readonly')).toContainText('由智能体执行')
  await expect(tab.getByTestId('early-open')).toHaveCount(0)
  await tab.getByTestId('copy-tasks').click()
  await expect(tab.getByTestId('copy-tasks')).toHaveText('已复制')
  const md = await page.evaluate(() => (globalThis as unknown as { navigator: { clipboard: { readText(): Promise<string> } } }).navigator.clipboard.readText())
  expect(md).toContain('# 任务单：设计「E2E zz-e2e-w3-accept」')
  const [download] = await Promise.all([page.waitForEvent('download'), tab.getByTestId('export-tasks').click()])
  expect(fs.readFileSync((await download.path())!, 'utf8')).toBe(md)
  await expect(page.locator('[data-region="rail"] [data-rail="changes"]')).toHaveAttribute('aria-label', '任务单')
  // 对话只问：没有模式切换
  await expect(dialogue(page).getByTestId('mode-pick')).toHaveCount(0)

  // 代码按草图改好、当前版本重新生成：不点任何按钮，做到的项打 ✓
  cleanCode = writeTransitionCode('approval')
  fs.writeFileSync(
    regenerated,
    `modules:\n  - { id: state.transition.approval, name: 认可, role: core, parent: state.transition, responsibility: E2E 临时, summary: E2E 临时, codeRefs: [${transitionCodeRef('approval')}] }\nrelations:\n  - { id: rel.e2e-w3-approval, from: state.transition.approval, to: state.transition.session, type: queries, description: 读编辑会话, purpose: E2E }\n`,
  )
  await expect(tab.getByTestId('task-state')).toHaveText(['✓'], { timeout: 20_000 })
  await expect(tab.getByTestId('task-counts')).toContainText('✓ 1')
})
