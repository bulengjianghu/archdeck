/**
 * 人确认层（§6.11，RV-1–RV-4；第二十八轮 W4-1、ADR-0098 决策 3：「确认」是认可类，留在界面）。
 * 往 reviewed.yaml 加一条指纹对不上的确认记录（模拟「确认后描述又改了」）→ 模块树挂 ⚠N、核对卡「待确认」多一条 →
 * 卡上就地「确认」：按当前描述写 reviewed.yaml，待确认消失；不出现 GIX。
 * 直接改本轮临时模型根目录的 h5p-arch-desk/（ADR-0077），结束时原样恢复。
 */
import { modelDir } from './modelRoot'
import fs from 'node:fs'
import path from 'node:path'
import { expect, test } from '@playwright/test'
import { openCheckList, openDesk, openSidebar } from './helpers'

const MODEL = modelDir('h5p-arch-desk')
const REVIEWED = path.join(MODEL, 'reviewed.yaml')
/** 第二级、子树里没有别的待办的模块（冻结快照 2026-11-20 上 countOf = 0、从未确认） */
const MODULE = 'access.lint'

test('需复核 → 核对卡「待确认」一条，就地「确认」后写 reviewed.yaml、待确认消失；不出现 GIX（W4-1，Z3）', async ({ page }) => {
  const reviewed0 = fs.existsSync(REVIEWED) ? fs.readFileSync(REVIEWED, 'utf8') : null
  try {
    await openDesk(page, `/p/h5p-arch-desk?sel=m:${MODULE}`)
    await openSidebar(page)
    const status = () => page.evaluate(`window.__desk.review.of('${MODULE}').status`) as Promise<string>
    const treeRow = page.locator(`[data-region="sidebar"] [data-id="${MODULE}"]`)
    await openCheckList(page)
    await expect.poll(status).toBe('unreviewed')
    const todo0 = (await page.evaluate('window.__desk.todo.project.value.count')) as number

    // 指纹对不上的确认记录 → 需复核
    const line = `  - { module: ${MODULE}, at: '2026-10-20', hash: e2e-stale, source: manual }\n`
    fs.writeFileSync(REVIEWED, reviewed0 ? reviewed0.trimEnd() + '\n' + line : `reviewed:\n${line}`)
    await expect.poll(status).toBe('stale')
    await expect(treeRow.locator('[data-todo-count]')).toHaveText(/^⚠\d+$/)
    await expect.poll(() => page.evaluate(`window.__desk.todo.project.value.confirm.some(i => i.module === '${MODULE}')`)).toBe(true)
    await expect.poll(async () => ((await page.evaluate('window.__desk.todo.project.value.count')) as number) > todo0).toBe(true)

    // 模块的核对卡：「待确认」一条，没有处理按钮，去向写「GIX 没接上」
    await openCheckList(page)
    const card = page.locator('.panel .scope-check')
    const row = card.locator('[data-group="confirm"] [data-todo]').first()
    await expect(row).toBeVisible()
    await expect(card.getByTestId('check-to-gix')).toHaveCount(0)
    await expect(card).not.toContainText('GIX')
    await row.getByTestId('check-confirm').click()
    await expect.poll(status).toBe('reviewed')
    expect(fs.readFileSync(REVIEWED, 'utf8')).toMatch(new RegExp(`module: ${MODULE.replace('.', '\\.')}`))
    await expect(card.locator('[data-group="confirm"] [data-todo]')).toHaveCount(0)
  } finally {
    if (reviewed0 === null) fs.rmSync(REVIEWED, { force: true })
    else fs.writeFileSync(REVIEWED, reviewed0)
  }
})
