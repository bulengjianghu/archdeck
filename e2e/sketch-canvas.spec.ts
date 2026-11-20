/**
 * 草图 = 浏览的画布 + 编辑层（X56–X60，ADR-0089；验收 A1、A10，需求 1-1、1-3、2-5 的画布部分）。取代 sketch-editor.spec.ts、stratum.spec.ts。
 *   A1：同一层在浏览与刚复制的草图里节点位置逐个相同（声明了分层的 DeskState、h5player 一个依赖深度的层）。
 *   A10：拖动换带（色块、目标带提示）→ Esc 什么都不留；松手成一条「换带 · 你」→ 撤回只撤这一条 → 再拖 → 发一句话带着附件；
 *        AI 回合中拖动被拒并说明、清单只读、横幅可停止，结束后恢复；根层、依赖深度的行拖起即说明、不产生改动。
 *   Q1：撤掉连线柄后「加关系」两个入口（右键菜单、选中模块后的面板）都进同一个新建关系对话框。
 * 临时设计建在本轮临时模型根目录（ADR-0077），结束后删掉。
 */
import { expect, test, type Page } from '@playwright/test'
import { graphNode, LOAD_BUDGET, openChangesTab, openDesk, openSketchPanel, sketchOn } from './helpers'

const views = (page: Page) => page.locator('[data-region="views"]')
const dialogue = (page: Page) => views(page).getByTestId('dialogue')
const input = (page: Page) => dialogue(page).getByRole('textbox', { name: '对话输入' })
const rows = (page: Page) => page.getByTestId('change-row')
const layer = (page: Page) => page.locator('.canvas .edit-layer')

type Pos = Record<string, string>
/** 画布上全部节点的位置（Vue Flow 节点的 transform，画布内容坐标） */
const positions = (page: Page): Promise<Pos> =>
  page.evaluate(() => {
    type El = { dataset: { id?: string }; style: { transform: string } }
    const doc = (globalThis as unknown as { document: { querySelectorAll(q: string): ArrayLike<El> } }).document
    return Object.fromEntries(Array.from(doc.querySelectorAll('.vue-flow__node')).map(n => [n.dataset.id ?? '', n.style.transform]))
  })

async function centerOf(page: Page, id: string) {
  const b = (await graphNode(page, id).boundingBox())!
  return { x: b.x + b.width / 2, y: b.y + b.height / 2 }
}
/** 等画布排稳：代码事实（依赖深度的行）到了以后两次读到的位置相同 */
async function settled(page: Page): Promise<Pos> {
  let last = ''
  await expect
    .poll(
      async () => {
        const now = JSON.stringify(await positions(page))
        const same = now === last && now !== '{}'
        last = now
        return same
      },
      { timeout: LOAD_BUDGET, intervals: [800] },
    )
    .toBe(true)
  return JSON.parse(last) as Pos
}

/** 按下一个节点、拖到另一个节点（带）上，不松手 */
async function dragOver(page: Page, from: string, to: string) {
  await settled(page)
  const a = await centerOf(page, from)
  const b = await centerOf(page, to)
  await page.mouse.move(a.x, a.y)
  await page.mouse.down()
  await page.mouse.move(b.x, b.y, { steps: 12 })
}

test.describe('A1 浏览与刚复制的草图逐项一致', () => {
  for (const c of [
    // 1-1：位置、行、「+N 条未画」、预算提示逐项相同
    // 第二十七轮：DeskState 撤分层，声明了分层的非根层次换成视图状态层（DeskState / 状态规则 ∥ Layout）
    { name: '视图状态层（声明了分层）', project: 'h5p-arch-desk', level: 'state', design: 'zz-e2e-h-a1', ready: null },
    // 依赖深度的行要等代码事实（h5player 的源码解析较重）：第二十七轮 L66 不再画深度层带，浏览侧等画布的代码事实到齐（data-facts）
    {
      name: 'h5player app.plugins（依赖深度）',
      project: 'h5player',
      level: 'app.plugins',
      design: 'zz-e2e-h-a1-h5',
      ready: '.canvas[data-facts="ready"]',
    },
  ])
    test(c.name, async ({ page }) => {
      test.setTimeout(120_000)
      await openDesk(page, `/p/${c.project}?level=${c.level}`)
      await expect(page.locator('.vue-flow__node').first()).toBeVisible()
      // 代码事实到了（「对照」可用）才是最终的行（依赖深度，L28）
      await expect(page.locator('.canvas-head button[data-lens="contrast"]')).toBeEnabled({ timeout: LOAD_BUDGET })
      if (c.ready) await expect(page.locator(c.ready).first()).toBeAttached({ timeout: 60_000 })
      const browse = await settled(page)
      // 1-1、L61、L63：「+N 条未画」与画布下沿的预算提示两边逐字相同（草图里总画的被改动关系计入常显，Q9；刚复制时没有）
      const counts = () =>
        Promise.all(
          [page.getByTestId('undrawn-pill'), page.getByTestId('line-budget')].map(async l =>
            (await l.count()) ? (await l.first().textContent())?.trim() : null,
          ),
        )
      const browseCounts = await counts()
      expect(browseCounts[1]).toBeTruthy()
      const { restore } = await sketchOn(page, c.design, { project: c.project, mount: c.level })
      try {
        await expect
          .poll(async () => JSON.stringify(await positions(page)), { timeout: 60_000 })
          .toBe(JSON.stringify(browse))
          .catch(async e => {
            const now = await positions(page)
            const diff = Object.keys({ ...now, ...browse })
              .filter(k => now[k] !== browse[k])
              .map(k => [k, browse[k], now[k]])
            throw new Error(`${(e as Error).message.slice(0, 80)}\nDIFF ${JSON.stringify(diff)}`)
          })
        await expect.poll(counts, { timeout: LOAD_BUDGET }).toEqual(browseCounts)
      } finally {
        await restore()
      }
    })
})

// 第二十七轮 ADR-0090（线 A，Q16）：DeskState 撤分层、同步适配器收成 state.desk.sync，当前版本不再有多成员带；本用例的剧本（拖进「会话」带 / 假 agent 按 DeskState 两带改写）依赖旧结构，改写交线 B（拖动行，草图里的多成员层）与合并会话，先 fixme
test.fixme('A10 拖动换带：Esc 不留痕；松手一条「换带 · 你」、撤回只撤这一条；再拖后发一句话带着附件；AI 回合只读，停止后恢复', async ({ page }) => {
  test.setTimeout(120_000)
  const { restore } = await sketchOn(page, 'zz-e2e-h-a10')
  try {
    await openChangesTab(page)
    // 拖动中：色块、牵引线、目标带高亮与提示；清单顶上一行待定；Esc 什么都不留
    await dragOver(page, 'state.desk.sync.url-sync', 's:state.desk/session')
    await expect(layer(page)).toHaveAttribute('data-state', 'dragging')
    await expect(layer(page).locator('.edit-ghost')).toContainText('路由同步')
    await expect(layer(page).locator('.edit-tether')).toHaveCount(1)
    await expect(layer(page).locator('.edit-target')).toHaveCount(1)
    await expect(layer(page).locator('.edit-hint-main')).toHaveText('松手：换到「会话」带')
    await page.keyboard.press('Escape')
    await page.mouse.up()
    await expect(layer(page)).toHaveAttribute('data-state', 'idle')
    await expect(rows(page)).toHaveCount(0)
    await expect(page.locator('.info-bar .dirty')).toHaveCount(0)

    // 松手：一条换带项，来源「你」；图按新的带重排（路由同步进了会话带）
    await dragOver(page, 'state.desk.sync.url-sync', 's:state.desk/session')
    await expect(layer(page).locator('.edit-hint-main')).toHaveText('松手：换到「会话」带')
    await page.mouse.up()
    await expect(rows(page))
      .toHaveCount(1)
      .catch(async e => {
        const notice = await page.getByTestId('edit-notice').allTextContents()
        const st = await layer(page).getAttribute('data-state')
        throw new Error(`${(e as Error).message.slice(0, 60)} DIAG notice=${JSON.stringify(notice)} state=${st} rows=${await rows(page).count()}`)
      })
    await expect(rows(page).first()).toContainText('路由同步：同步适配器 → 会话')
    // 来源记最后修改人（清单写「你」/「AI」，需求 1-3「换带 · 你」，审核 G6）
    await expect(rows(page).first()).toContainText('· 你')
    await expect(graphNode(page, 'state.desk.sync.url-sync').getByTestId('edit-badge')).toHaveText('移')
    const sessionBand = (await graphNode(page, 's:state.desk/session').boundingBox())!
    const moved = await centerOf(page, 'state.desk.sync.url-sync')
    expect(moved.y).toBeGreaterThan(sessionBand.y)
    expect(moved.y).toBeLessThan(sessionBand.y + sessionBand.height)

    // 撤回只撤这一条：回到原带、清单空
    await rows(page).first().hover()
    await rows(page).first().getByTestId('withdraw-item').click()
    await expect(rows(page)).toHaveCount(0)
    await expect(graphNode(page, 'state.desk.sync.url-sync').getByTestId('edit-badge')).toHaveCount(0)

    // 再拖一次，发一句话：输入框上方的提示与随那句发出的附件
    await dragOver(page, 'state.desk.sync.url-sync', 's:state.desk/session')
    await expect(layer(page).locator('.edit-hint-main')).toHaveText('松手：换到「会话」带')
    await page.mouse.up()
    await expect(rows(page)).toHaveCount(1)
    await expect(dialogue(page).getByTestId('handoff-hint')).toContainText('你改了 1 处')
    // LY-38（ADR-0092，Q8）：「查看」切到侧栏「改动」页（对话条收着时提示也在）
    await page.locator('[data-region="rail"] [data-rail="modules"]').click()
    await dialogue(page).getByTestId('handoff-view').click()
    await expect(page.locator('[data-region="sidebar"] [data-side-page-name]')).toHaveText('改动')
    await input(page).fill('#timeout 帮我看看路由同步挪过来以后还有没有向上的流')
    await input(page).press('Enter')
    await expect(dialogue(page).getByTestId('msg-attachments').last()).toContainText('路由同步')

    // AI 回合：横幅、拖动被拒并说明、清单只读
    await expect(page.getByTestId('ai-banner')).toContainText('AI 正在改这份设计 · 画布和清单只读')
    await expect(page.getByTestId('sketch-add')).toBeDisabled()
    const w = await centerOf(page, 'state.desk.sync.writer')
    await page.mouse.move(w.x, w.y)
    await page.mouse.down()
    await expect(layer(page).locator('.edit-refused-why')).toHaveText('AI 回合中不能拖动')
    await page.mouse.up()
    await expect(layer(page)).toHaveAttribute('data-state', 'idle')
    await expect(page.getByTestId('change-readonly')).toHaveCount(1)
    await expect(rows(page)).toHaveCount(1)

    // 停止：恢复
    await page.getByTestId('ai-banner-stop').click()
    await expect(page.getByTestId('ai-banner')).toHaveCount(0, { timeout: LOAD_BUDGET })
    await expect(page.getByTestId('sketch-add')).toBeEnabled()
    await dragOver(page, 'state.desk.sync.writer', 's:state.desk/session')
    await expect(layer(page)).toHaveAttribute('data-state', 'dragging')
    await page.keyboard.press('Escape')
    await page.mouse.up()
  } finally {
    await restore()
  }
})

test('A10 禁区：根层的带拖起即说明（换带等于移入）、不产生改动', async ({ page }) => {
  const { restore } = await sketchOn(page, 'zz-e2e-h-root', { mount: 'root' })
  try {
    await openChangesTab(page)
    const a = await centerOf(page, 'state')
    await page.mouse.move(a.x, a.y)
    await page.mouse.down()
    await expect(layer(page).locator('.edit-refused-why')).toHaveText('根层的带就是层模块，换带等于移入，本轮不做')
    await page.mouse.move(a.x, a.y + 160, { steps: 8 })
    await page.mouse.up()
    await expect(layer(page)).toHaveAttribute('data-state', 'idle')
    await expect(rows(page)).toHaveCount(0)
  } finally {
    await restore()
  }
})

test('A10 禁区：依赖深度的行拖起即说明（行由代码依赖算出）、不产生改动', async ({ page }) => {
  const { restore } = await sketchOn(page, 'zz-e2e-h-depth', { project: 'h5player', mount: 'app.plugins' })
  try {
    const node = page.locator('.vue-flow__node-module').first()
    const b = (await node.boundingBox())!
    await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2)
    await page.mouse.down()
    await expect(layer(page).locator('.edit-refused-why')).toHaveText('行由代码依赖算出，不能拖进去')
    await page.mouse.up()
    await expect(page.locator('.info-bar .dirty')).toHaveCount(0)
  } finally {
    await restore()
  }
})

test('Q1 撤掉连线柄后「加关系」两个入口：右键菜单与选中模块后的面板，都进新建关系对话框', async ({ page }) => {
  const { restore } = await sketchOn(page, 'zz-e2e-h-connect', { mount: 'state.desk.sync' })
  try {
    await openChangesTab(page)
    // 入口一：节点右键「加关系…」→ 选目标 → 新建关系
    await graphNode(page, 'state.desk.sync.writer').locator('.name').click({ button: 'right' })
    await page.getByRole('menuitem', { name: '加关系…' }).click()
    await page.getByTestId('edit-pick').locator('[data-option="state.desk.sync.layout-sync"]').check()
    await page.getByTestId('edit-pick-ok').click()
    const pop = page.getByRole('dialog', { name: '新建关系' })
    await expect(pop).toBeVisible()
    await pop.getByRole('button', { name: '连上' }).click()
    await expect(pop).toHaveCount(0)
    await expect(rows(page)).toHaveCount(1)
    await expect(rows(page).first()).toContainText('新增')

    // 入口二：选中模块 → 面板「加关系…」→ 选目标 → 新建关系
    await graphNode(page, 'state.desk.sync.loading').locator('.name').click()
    await openSketchPanel(page)
    await page.getByTestId('panel-connect').click()
    await page.getByTestId('edit-pick').locator('[data-option="state.desk.sync.url-sync"]').check()
    await page.getByTestId('edit-pick-ok').click()
    await expect(pop).toBeVisible()
    await pop.getByRole('button', { name: '连上' }).click()
    await openChangesTab(page)
    await expect(rows(page)).toHaveCount(2)
  } finally {
    await restore()
  }
})
