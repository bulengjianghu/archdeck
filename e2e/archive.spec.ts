/**
 * 归档前的三关（第二十一轮波 4 T4.1，07 §12 用例 11、12，DL-46–DL-50；第二十八轮 ADR-0098 决策 3 改写）：归档归智能体（design archive，带人的原话），
 * 页面不再有归档按钮、归档写端点与归档预览；任务单页只显示本地算得出的两关（核验一致、草图指纹），棘轮在智能体执行归档时判。
 * 挂在 state.transition 上的临时设计：智能体写草图的替身加框（agentAddsModules）、页面认可，用直接写一份描述代替「重新生成当前版本」；
 * 结束后删掉设计、临时描述，撤销指纹与拦截记录里的痕迹。
 */
import { modelDir, transitionCodeRef, writeTransitionCode } from './modelRoot'
import fs from 'node:fs'
import path from 'node:path'
import { expect, test, type Page } from '@playwright/test'
import { acceptDesign, agentAddsModules, sketchOn } from './helpers'

const PROJECT = modelDir('h5p-arch-desk')
let cleanCode = () => {}
/** 第二十八轮波 3 G：信息条并进画布页头 */
const bar = (page: Page) => page.locator('[data-head="canvas"]')
// 模块带 codeRefs，与 writeTransitionCode 写的文件对上（DL-88：代码事实里关系已证实才算做到）
const MOD = (id: string, name: string) =>
  `  - { id: state.transition.${id}, name: ${name}, role: core, parent: state.transition, responsibility: E2E 临时, summary: E2E 临时, codeRefs: [${transitionCodeRef(id)}] }\n`
const REL = (id: string) =>
  `relations:\n  - { id: rel.e2e-${id}, from: state.transition.${id}, to: state.transition.session, type: queries, description: 读编辑会话, purpose: E2E }\n`

test('用例 11：认可后在文件里手改草图——三关提示「草图自认可后已改动」；页面没有归档按钮，归档写端点不在（PO-3）', async ({ page }) => {
  test.setTimeout(120_000)
  const design = 'zz-e2e-w4-drift'
  const regenerated = path.join(PROJECT, 'modules/zz-e2e-w4-drift.yaml')
  const { restore, dir } = await sketchOn(page, design, { mount: 'state.transition', extra: [regenerated], goal: '波 4 用例 11' })
  try {
    agentAddsModules(design, 'state.transition', [{ id: 'w4-drift', name: '核对' }], { queries: [['w4-drift', 'session']] })
    const tab = await acceptDesign(page)
    cleanCode = writeTransitionCode('w4-drift')
    fs.writeFileSync(regenerated, `modules:\n${MOD('w4-drift', '核对')}${REL('w4-drift')}`)
    await expect(tab.getByTestId('task-state')).toHaveText(['✓'], { timeout: 20_000 })
    // 手改草图文件（认可之后、在架构台之外）
    const file = path.join(dir, 'sketches/state.transition.yaml')
    fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace('name: 核对', 'name: 核对（手改）'))
    await expect(tab.getByTestId('task-gate-why')).toContainText('草图自认可后已改动', { timeout: 20_000 })
    await expect(tab.locator('[data-gate="drift"]')).toHaveClass(/bad/)
    await expect(bar(page).getByRole('button', { name: '归档', exact: true })).toHaveCount(0)
    const r = await page.request.post('./write/h5p-arch-desk/archive', { data: { design } })
    expect(r.status()).toBe(404)
    expect(fs.readFileSync(path.join(dir, 'design.yaml'), 'utf8')).toMatch(/status: accepted/)
  } finally {
    cleanCode()
    await restore()
  }
})

test('用例 12：改一半——✓ 与待做、待做在前、第一道没过的关；全做完——两关全绿、棘轮写「在智能体执行归档时判」，页面不归档', async ({ page }) => {
  test.setTimeout(150_000)
  const design = 'zz-e2e-w4-archive'
  const regenerated = path.join(PROJECT, 'modules/zz-e2e-w4-archive.yaml')
  const { restore, yaml } = await sketchOn(page, design, { mount: 'state.transition', extra: [regenerated], goal: '波 4 用例 12' })
  try {
    agentAddsModules(
      design,
      'state.transition',
      [
        { id: 'w4-accept', name: '认可' },
        { id: 'w4-archive', name: '归档' },
      ],
      { queries: [['w4-accept', 'session']] },
    )
    const tab = await acceptDesign(page, '两个框都要', 2)
    await expect(tab.getByTestId('task-state')).toHaveText(['待做', '待做'])
    await expect(bar(page).getByRole('button', { name: '归档', exact: true })).toHaveCount(0)

    cleanCode = writeTransitionCode('w4-accept')
    fs.writeFileSync(regenerated, `modules:\n${MOD('w4-accept', '认可')}${REL('w4-accept')}`)
    await expect(tab.getByTestId('task-state')).toHaveText(['待做', '✓'], { timeout: 20_000 })
    await expect(tab.getByTestId('change-row').first()).toContainText('归档')
    await expect(tab.locator('[data-gate="consistent"]')).toHaveClass(/bad/, { timeout: 20_000 })

    cleanCode = writeTransitionCode('w4-accept', 'w4-archive')
    fs.writeFileSync(regenerated, `modules:\n${MOD('w4-accept', '认可')}${MOD('w4-archive', '归档')}${REL('w4-accept')}`)
    await expect(tab.getByTestId('task-state')).toHaveText(['✓', '✓'], { timeout: 20_000 })
    await expect(tab.locator('[data-gate="consistent"]')).toHaveClass(/ok/, { timeout: 30_000 })
    await expect(tab.locator('[data-gate="drift"]')).toHaveClass(/ok/)
    await expect(tab.getByTestId('task-gate-why')).toHaveText('另两关已过；棘轮在智能体执行归档时判')
    expect(yaml()).toMatch(/status: accepted/)
  } finally {
    cleanCode()
    await restore()
  }
})
