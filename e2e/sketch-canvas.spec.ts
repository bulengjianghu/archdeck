/**
 * 草图 = 浏览的画布（X56，ADR-0089；第二十八轮 IA-32：只读，编辑层撤掉）。验收 A1：同一层在浏览与刚复制的草图里节点位置逐个相同
 * （声明了分层的 DeskState、试点项目一个依赖深度的层）。A10 拖动换带、Q1「加关系」随界面编辑撤掉（ADR-0098 取代 0070 决策 7、0089 决策 3、7）。
 * 临时设计建在本轮临时模型根目录（ADR-0077），结束后删掉。
 */
import { expect, test, type Page } from '@playwright/test'
import { LOAD_BUDGET, openDesk, PILOT_FIXTURE, sketchOn } from './helpers'

type Pos = Record<string, string>
/** 画布上全部节点的位置（Vue Flow 节点的 transform，画布内容坐标） */
const positions = (page: Page): Promise<Pos> =>
  page.evaluate(() => {
    type El = { dataset: { id?: string }; style: { transform: string } }
    const doc = (globalThis as unknown as { document: { querySelectorAll(q: string): ArrayLike<El> } }).document
    return Object.fromEntries(Array.from(doc.querySelectorAll('.vue-flow__node')).map(n => [n.dataset.id ?? '', n.style.transform]))
  })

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

test.describe('A1 浏览与刚复制的草图逐项一致', () => {
  for (const c of [
    // 1-1：位置、行、「+N 条未画」、预算提示逐项相同
    // 第二十七轮：DeskState 撤分层；本项目声明了分层的层次只剩根、视图状态层、接入层，后两者是根的子模块、画在根草图里（X9，不能单独挂载）——
    // 换成根层（视图状态层 ∥ 接入层并列，1-4 验收「把根层复制成草图，位置与浏览逐个相同」）
    { name: '根层（声明了分层，视图状态层 ∥ 接入层）', project: 'h5p-arch-desk', level: 'root', design: 'zz-e2e-h-a1', ready: null },
    // 依赖深度的行要等代码事实（试点项目的源码解析较重）：第二十七轮 L66 不再画深度层带，浏览侧等画布的代码事实到齐（data-facts）；
    // 独立仓库只带自项目描述，试点项目夹具不在时跳过这条（用例保留，夹具恢复即可运行）
    ...(PILOT_FIXTURE
      ? [
          {
            name: 'h5player app.plugins（依赖深度）',
            project: 'h5player',
            level: 'app.plugins',
            design: 'zz-e2e-h-a1-h5',
            ready: '.canvas[data-facts="ready"]',
          },
        ]
      : []),
  ])
    test(c.name, async ({ page }) => {
      test.setTimeout(120_000)
      await openDesk(page, c.level === 'root' ? `/p/${c.project}` : `/p/${c.project}?level=${c.level}`)
      await expect(page.locator('.vue-flow__node').first()).toBeVisible()
      // 代码事实到了（「代码 ▾」可用）才是最终的行（依赖深度，L28）
      await expect(page.locator('.canvas-head [data-testid="code-btn"]')).toBeEnabled({ timeout: LOAD_BUDGET })
      if (c.ready) await expect(page.locator(c.ready).first()).toBeAttached({ timeout: 60_000 })
      const browse = await settled(page)
      // 1-1、IA-7①、IA-8：「+N 条折叠中」与左下的预算提示（含常显束数）两边相同（草图里总画的被改动关系计入常显，Q9；刚复制时没有）
      const counts = () =>
        Promise.all([
          page
            .getByTestId('folded-pill')
            .count()
            .then(async n => (n ? page.getByTestId('folded-pill').first().getAttribute('data-count') : null)),
          page
            .getByTestId('line-budget')
            .count()
            .then(async n => (n ? page.getByTestId('line-budget').first().getAttribute('data-shown') : null)),
        ])
      const browseCounts = await counts()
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
