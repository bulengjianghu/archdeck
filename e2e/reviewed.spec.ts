/**
 * 人确认层的核心路径（§6.11，RV-1–RV-4）：确认一个模块 → reviewed.yaml 多一条 → 改描述的职责一行（模拟内容被改动）→
 * 树与面板出现「需复核」且差异只有那一行、返工清单多一条 → 复核并确认后消失、记录仍是一条。
 * 直接改本轮临时模型根目录的 h5p-arch-desk/（ADR-0077），结束时原样恢复（其他 spec 只读这份描述，临时改一行职责不影响它们的断言）。
 * 第二级模块的职责写在骨架 intent/skeleton.yaml（X1）；页面写入会更新指纹 governance/owned.json（X6）、追加拦截记录 governance/ledger.jsonl（Z6），一并恢复。
 */
import { modelDir } from './modelRoot'
import fs from 'node:fs'
import path from 'node:path'
import { expect, test } from '@playwright/test'
import { openCheckList, openDesk, openFilters, openSidebar, restoreOwned } from './helpers'

const MODEL = modelDir('h5p-arch-desk')
const LAYERS = path.join(MODEL, 'intent/skeleton.yaml')
const OWNED = path.join(MODEL, 'governance/owned.json')
const REVIEWED = path.join(MODEL, 'reviewed.yaml')
/** 每次确认写入追加一行拦截记录（Z6），一并恢复 */
const LEDGER = path.join(MODEL, 'governance/ledger.jsonl')
/** 非核心的模块：不在自举样本（核心模块）里，确认后文件应多一条（第二十七轮改名为 access.store.writer） */
// 第二十七轮：access.store.writer 成了第三级，不在确认范围（核心与第二级）。审核 S8 要求确认后行尾回到 ✓，access.store 的子树里还有别的待办（子模块需复核），
// 改用第二级、子树里没有别的待办的 access.lint（冻结快照 2026-11-20 上 countOf = 0、从未确认）
const MODULE = 'access.lint'
const OLD_LINE = '有错误时非零退出，可接入 CI'
const NEW_LINE = '有错误时非零退出，可接入 CI（E2E 临时改的一行）'

test('确认 → 改职责一行 → 需复核（差异只有那一行）→ 复核并确认（Z1、Z3）', async ({ page }) => {
  const layers0 = fs.readFileSync(LAYERS, 'utf8')
  const reviewed0 = fs.existsSync(REVIEWED) ? fs.readFileSync(REVIEWED, 'utf8') : null
  const owned0 = fs.existsSync(OWNED) ? fs.readFileSync(OWNED, 'utf8') : null
  const ledger0 = fs.existsSync(LEDGER) ? fs.readFileSync(LEDGER, 'utf8') : null
  expect(layers0).toContain(OLD_LINE)
  const count = () => (fs.readFileSync(REVIEWED, 'utf8').match(/^ {2}- module: /gm) ?? []).length
  const entry = () => /module: access\.lint\n\s+at: [^\n]+\n\s+hash: (\S+)/.exec(fs.readFileSync(REVIEWED, 'utf8'))?.[1]
  try {
    await openDesk(page, `/p/h5p-arch-desk?sel=m:${MODULE}`)
    await openSidebar(page)
    const panel = page.locator('.panel')
    // ADR-0093：核对是一张卡，确认徽标撤掉了——确认状态从状态层读（同一份 review.of）
    const status = () => page.evaluate(`window.__desk.review.of('${MODULE}').status`) as Promise<string>
    const treeRow = page.locator(`[data-region="sidebar"] [data-id="${MODULE}"]`)
    await openCheckList(page)
    await expect.poll(status).toBe('unreviewed')
    const before = count()
    // 描述里可能已有别的待办（如合并后指纹变了的需复核），只断言本次多出一件（LY-34：待办数 = 待确认 + 待修）
    const todo0 = (await page.evaluate('window.__desk.todo.project.value.count')) as number

    // 确认：文件多一条，标题旁「已确认 <日期>」（PC-8：「确认」表单是核对卡的清单，展开再填）
    await panel.getByRole('button', { name: /^▸ 确认/ }).click()
    await panel.getByLabel('确认说明').fill('E2E 确认')
    // 面板里可能还有名为「确认」的模块链接（模型层「确认」子模块），按钮在确认表单里
    await panel.locator('form').getByRole('button', { name: '确认', exact: true }).click()
    await expect.poll(count).toBe(before + 1)
    await expect.poll(status).toBe('reviewed')
    const hash1 = entry()
    expect(hash1).toBeTruthy()
    // 确认写入记一行拦截记录，来源 page（Z6）；并行的草图用例也往同一份拦截记录里追加，取最后一条 reviewed
    const last = fs
      .readFileSync(LEDGER, 'utf8')
      .trim()
      .split('\n')
      .map(l => JSON.parse(l) as { tool?: string })
      .findLast(e => e.tool === 'reviewed')
    expect(last).toMatchObject({ tool: 'reviewed', origin: 'page', modules: 1 })
    expect(fs.readFileSync(REVIEWED, 'utf8')).toContain('note: E2E 确认')
    // T9（审核 S8 收紧）：确认后模块树行尾写 ✓；这个模块的子树没有别的待办，不挂 ⚠N（有待办时 ⚠N 另挂在 ✓ 后面）
    await expect(treeRow.locator('.tag.reviewed')).toHaveText('✓')
    await expect(treeRow.locator('[data-todo-count]')).toHaveCount(0)

    // 职责改一行 → 需复核，差异只有那一行
    fs.writeFileSync(LAYERS, layers0.replace(OLD_LINE, NEW_LINE))
    await expect.poll(status).toBe('stale')
    // T9（ADR-0092）：模块树行尾挂 ⚠N（原「需复核」标签删除）
    await expect(treeRow.locator('[data-todo-count]')).toHaveText(/^⚠\d+$/)
    // LY-33：「只看有待办」与计数（全项目待办数）在侧栏「筛选 ▾」弹层里
    const pop = await openFilters(page)
    await expect(pop.locator('.chk')).toContainText(`只看有待办 ${todo0 + 1}`)
    await page.locator('[data-region="sidebar"] [data-side-filter]').click()
    // PC-8：diff 明细是核对卡的清单，展开再断言
    await panel.getByRole('button', { name: /^▸ 自上次确认以来的改动/ }).click()
    const diff = panel.locator('.diff')
    await expect(diff.locator('dt')).toHaveText(['职责'])
    await expect(diff.locator('.change')).toHaveCount(2)
    await expect(diff.locator('.change.removed')).toContainText(OLD_LINE)
    await expect(diff.locator('.change.added')).toContainText(NEW_LINE)
    await expect(panel).toContainText('自上次确认以来的改动')

    // 侧栏「待办」页多一条需复核（LY-34：画布胶囊切过去）；画布胶囊的数 = 待办页页头
    await expect(page.locator('[data-todo-pill]')).toContainText(`⚠ ${todo0 + 1} 待办`)
    await page.locator('[data-todo-pill]').click()
    await expect(page.locator('[data-region="sidebar"] [data-todo-total]')).toHaveText(String(todo0 + 1))
    await expect(page.getByTestId('todo-page').locator('[data-todo-group="confirm"]')).toBeVisible()
    await expect.poll(() => page.evaluate(`window.__desk.todo.project.value.confirm.some(i => i.module === '${MODULE}')`)).toBe(true)
    // 待办页在侧栏，视图区的核对卡不重建——「确认」清单仍是展开的，收起时才展开
    await openCheckList(page)
    await expect(panel.getByRole('button', { name: /^[▸▾] 确认/ })).toBeVisible()
    if (await panel.getByRole('button', { name: /^▸ 确认/ }).count()) await panel.getByRole('button', { name: /^▸ 确认/ }).click()

    // 复核并确认：标记消失，记录仍是一条、hash 更新
    await panel.getByRole('button', { name: '复核并确认' }).click()
    // 切过标签后核对卡是重建的（没有人展开过），写入后全部正常时缺省收起：展开再看徽标
    await expect.poll(status, { timeout: 20_000 }).toBe('reviewed')
    await openCheckList(page)
    // 待办少回那一件（胶囊、竖栏同一个数）
    await expect(page.locator('[data-todo-pill]')).toContainText(`⚠ ${todo0} 待办`)
    await expect(panel).not.toContainText('自上次确认以来的改动')
    await expect.poll(count).toBe(before + 1)
    expect(entry()).not.toBe(hash1)
  } finally {
    fs.writeFileSync(LAYERS, layers0)
    if (reviewed0 === null) fs.rmSync(REVIEWED, { force: true })
    else fs.writeFileSync(REVIEWED, reviewed0)
    // 指纹与拦截记录只撤销本测试的写入（reviewed.yaml 的指纹、页面确认的那几行）：其他 spec 并行时也在写这两个文件，整份恢复会把对方的临时写入写回去
    if (owned0 === null) fs.rmSync(OWNED, { force: true })
    else restoreOwned(OWNED, owned0, ['reviewed.yaml'])
    if (ledger0 === null) fs.rmSync(LEDGER, { force: true })
    else {
      const old = new Set(ledger0.split('\n'))
      const lines = fs.readFileSync(LEDGER, 'utf8').split('\n')
      fs.writeFileSync(LEDGER, lines.filter(l => old.has(l) || !l.includes('"tool":"reviewed","origin":"page"')).join('\n'))
    }
  }
})
