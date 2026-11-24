/**
 * 归档闭环（第二十一轮波 4 T4.1，07 §12 用例 11、12，DL-46–DL-50）：挂在 state.transition 上的临时设计（sketch-editor2 之后编辑组声明了分层，改挂未分层的状态规则），假 agent 加框、认可，
 * 用直接写一份描述代替「重新生成当前版本」；结束后删掉设计、临时描述，撤销确认记录、指纹与拦截记录里的痕迹。
 * W4 A9：信息条没有「归档」按钮与归档预览对话框——归档条件（三关）不变，由合入事件触发（GIX 执行机跑 `arch sketch archive`）；
 * 这里用同一个写端点（/write/<项目>/archive，与命令行同一份判定）代替合入事件，信息条只写「全部合入且核对一致后自动归档」。
 */
import { modelDir, transitionCodeRef, writeTransitionCode } from './modelRoot'
import fs from 'node:fs'
import path from 'node:path'
import { expect, test, type Page } from '@playwright/test'
import { expandDialogue, LOAD_BUDGET, openDesk, restoreOwned, sketchOn, openChangesTab } from './helpers'

const PROJECT = modelDir('h5p-arch-desk')
let cleanCode = () => {}
const OWNED = path.join(PROJECT, 'governance/owned.json')
const REVIEWED = path.join(PROJECT, 'reviewed.yaml')
const dock = (page: Page) => page.locator('[data-region="views"]')
const dialogue = (page: Page) => dock(page).getByTestId('dialogue')
const input = (page: Page) => dialogue(page).getByRole('textbox', { name: '对话输入' })
const cards = (page: Page) => dialogue(page).getByTestId('proposal-card')
async function say(page: Page, text: string) {
  await input(page).fill(text)
  await input(page).press('Enter')
}
async function round(page: Page, text: string) {
  const n = await cards(page).count()
  await say(page, text)
  await expect(cards(page)).toHaveCount(n + 1, { timeout: LOAD_BUDGET })
  await expect(page.getByTestId('ai-editing')).toHaveCount(0)
}
const bar = (page: Page) => page.locator('.info-bar')
async function save(page: Page) {
  await bar(page).getByRole('button', { name: '保存' }).click()
  await expect(bar(page).locator('.dirty')).toHaveCount(0, { timeout: LOAD_BUDGET })
}
async function accept(page: Page) {
  await bar(page).getByRole('button', { name: '认可', exact: true }).click({ force: true }) // LY-21：被拦时只是 aria-disabled 的样子，仍可点（点了说原因）
  await page.getByTestId('accept-dialog').getByTestId('accept-confirm').click()
  await expect(bar(page).locator('.chip.accepted')).toHaveText('已认可', { timeout: LOAD_BUDGET })
}
/** LY-17：「改动」在视图区下组（原侧栏「改动」页） */
const openChanges = (page: Page) => openChangesTab(page)
/** W4 A9：归档状态说明（悬停写第一道没过的关，三关全绿时写「三关全绿」） */
const archiveNote = (page: Page) => bar(page).getByTestId('archive-note')
/** 合入事件的代替：直接请求归档（与命令行 arch sketch archive 同一份三关判定） */
const archiveNow = (page: Page, design: string) => page.request.post('./write/h5p-arch-desk/archive', { data: { design } })
// 模块带 codeRefs，与 writeTransitionCode 写的文件对上（DL-88：代码事实里关系已证实才算做到）
const MOD = (id: string, name: string) =>
  `  - { id: state.transition.${id}, name: ${name}, parent: state.transition, responsibility: E2E 临时, summary: E2E 临时, codeRefs: [${transitionCodeRef(id)}] }\n`
const REL = (id: string) =>
  `relations:\n  - { id: rel.e2e-${id}, from: state.transition.${id}, to: state.transition.session, type: queries, description: 读编辑会话, purpose: E2E }\n`

test('用例 11：认可后在文件里手改草图——三关提示「草图自认可后已改动」，没有「归档」按钮，请求归档（合入事件的入口）被拒', async ({ page }) => {
  test.setTimeout(120_000)
  const design = 'zz-e2e-w4-drift'
  const regenerated = path.join(PROJECT, 'modules/zz-e2e-w4-drift.yaml')
  const { restore, dir } = await sketchOn(page, design, { mount: 'state.transition', extra: [regenerated], goal: '波 4 用例 11' })
  try {
    await round(page, '#archive-one 加一个核对')
    await save(page)
    await accept(page)
    const tab = await openChanges(page)
    // 代码已经改到位（写一份代码，再直接写一份描述代替重新生成）：只剩指纹这一关会变
    cleanCode = writeTransitionCode('w4-drift')
    fs.writeFileSync(regenerated, `modules:\n${MOD('w4-drift', '核对')}${REL('w4-drift')}`)
    await expect(tab.getByTestId('task-state')).toHaveText(['✓'], { timeout: 20_000 })
    // 手改草图文件（认可之后、在架构台之外）
    const file = path.join(dir, 'sketches/state.transition.yaml')
    fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace('name: 核对', 'name: 核对（手改）'))
    await expect(tab.getByTestId('task-gate-why')).toContainText('草图自认可后已改动', { timeout: 20_000 })
    await expect(tab.locator('[data-gate="drift"]')).toHaveClass(/bad/)
    // W4 A9：没有「归档」按钮（动作区或是归档说明，或整个换成「文件已变」的横幅）
    await expect(bar(page).getByRole('button', { name: '归档', exact: true })).toHaveCount(0)
    const r = await archiveNow(page, design)
    expect(r.status()).toBe(400)
    expect(((await r.json()) as { error: string }).error).toContain('草图自认可后已改动')
    expect(fs.readFileSync(path.join(dir, 'design.yaml'), 'utf8')).toMatch(/status: accepted/)
  } finally {
    cleanCode()
    await restore()
  }
})

test('用例 12：改一半——不点按钮 ✓ 与待做、待做在前、归档说明写还差哪一关；全做完——三关全绿、请求归档（合入事件的入口）后已确认，对话与设计说明仍可开', async ({
  page,
}) => {
  test.setTimeout(150_000)
  const design = 'zz-e2e-w4-archive'
  const regenerated = path.join(PROJECT, 'modules/zz-e2e-w4-archive.yaml')
  const owned0 = fs.readFileSync(OWNED, 'utf8')
  const reviewed0 = fs.existsSync(REVIEWED) ? fs.readFileSync(REVIEWED, 'utf8') : null
  const { restore, dir, yaml } = await sketchOn(page, design, { mount: 'state.transition', extra: [regenerated], goal: '波 4 用例 12' })
  try {
    // 先问一句、存为设计说明（归档后要还能开）；草图里「改 / 问」合一（DL-72），假 agent 按 #normal 回问答卡
    await say(page, '#normal 这一层为什么这样分？')
    await expect(dialogue(page).getByTestId('answer-card')).toBeVisible({ timeout: LOAD_BUDGET })
    await dialogue(page).getByTestId('answer-card').getByTestId('save-note').click()
    await expect(dock(page).getByTestId('note-doc')).toBeVisible({ timeout: LOAD_BUDGET })
    // LY-36：设计说明开在上半的标签里，对话条仍在底部（不用切回对话标签）
    await expect(dialogue(page).getByTestId('answer-card')).toBeVisible()
    await round(page, '#archive-two 加认可与归档')
    await save(page)
    await accept(page)
    expect(fs.existsSync(path.join(dir, 'estimate.json'))).toBe(true)
    const tab = await openChanges(page)
    await expect(tab.getByTestId('task-state')).toHaveText(['待做', '待做'])
    await expect(bar(page).getByRole('button', { name: '归档', exact: true })).toHaveCount(0)
    await expect(archiveNote(page)).toHaveText('全部合入且核对一致后自动归档')
    await expect(archiveNote(page)).toHaveAttribute('title', /^还差：/)

    // 改一半：代码与重新生成的描述只有「认可」与它的关系——不点按钮，做到的打 ✓，待做排在前
    cleanCode = writeTransitionCode('w4-accept')
    fs.writeFileSync(regenerated, `modules:\n${MOD('w4-accept', '认可')}${REL('w4-accept')}`)
    await expect(tab.getByTestId('task-state')).toHaveText(['待做', '✓'], { timeout: 20_000 })
    await expect(tab.getByTestId('change-row').first()).toContainText('归档')
    await expect(tab.locator('[data-gate="consistent"]')).toHaveClass(/bad/, { timeout: 20_000 })
    await expect(archiveNote(page)).toHaveAttribute('title', /^还差：/)
    expect((await archiveNow(page, design)).status()).toBe(400)

    // 全做完：三关全绿，合入事件（这里直接请求归档）后设计进「已实现」
    cleanCode = writeTransitionCode('w4-accept', 'w4-archive')
    fs.writeFileSync(regenerated, `modules:\n${MOD('w4-accept', '认可')}${MOD('w4-archive', '归档')}${REL('w4-accept')}`)
    await expect(tab.getByTestId('task-state')).toHaveText(['✓', '✓'], { timeout: 20_000 })
    await expect(tab.getByTestId('task-gates')).toContainText('三关全绿', { timeout: 30_000 })
    await expect(archiveNote(page)).toHaveAttribute('title', /三关全绿/, { timeout: 30_000 })
    const done = await archiveNow(page, design)
    expect(done.status()).toBe(200)
    await expect(bar(page).locator('.chip.implemented')).toBeVisible({ timeout: 20_000 })
    expect(yaml()).toMatch(/status: implemented/)
    // 确认层：草图覆盖的模块「已确认」，来源 sketch:<设计>
    const rec = fs.readFileSync(REVIEWED, 'utf8')
    expect(rec).toMatch(new RegExp(`module: state\\.transition\\.w4-accept[\\s\\S]*?source: sketch:${design}`))
    // 归档后的设计里：真的重新加载页面（内存里的会话没了），对话从设计目录恢复（DL-51：只问、两轮都在、「改」的一轮恢复成提议卡）与设计说明仍可开
    await page.reload()
    await openDesk(page, `/p/h5p-arch-desk/d/${design}/sketch`)
    await expect(dialogue(page)).toBeVisible()
    await expect(dialogue(page).getByTestId('dialogue-lock')).toBeVisible()
    // LY-36（ADR-0092）：对话条收着时没有转录，展开看恢复的各轮
    await expandDialogue(page)
    await expect(dialogue(page).getByTestId('msg-user')).toHaveCount(2)
    await expect(dialogue(page).getByTestId('answer-card')).toHaveCount(1)
    // 收尾 S3：「改」的一轮恢复成提议卡（号与牵动随转录落盘），不再只给一句话
    await expect(dialogue(page).getByTestId('proposal-card')).toHaveCount(1)
    await expect(dialogue(page).getByTestId('proposal-card').getByTestId('proposal-restored')).toBeVisible()
    await expect(dialogue(page).getByTestId('restored-edit')).toHaveCount(0)
    // 设计说明：与设计面板那一行同一个意图（desk.notes.open）
    const note = fs.readdirSync(path.join(dir, 'notes'))[0]
    await page.evaluate(f => (globalThis as unknown as { __desk: { notes: { open(f: string): void } } }).__desk.notes.open(f), note)
    await expect(dock(page).getByTestId('note-doc')).toBeVisible()
  } finally {
    // 文件先同步还原（测试超时被中断时，等页面的那几步可能来不及跑）
    if (reviewed0 === null) fs.rmSync(REVIEWED, { force: true })
    else fs.writeFileSync(REVIEWED, reviewed0)
    restoreOwned(OWNED, owned0, ['reviewed.yaml'])
    await restore()
  }
})
