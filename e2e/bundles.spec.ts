/**
 * ADR-0091（第二十七轮 2-2、2-3；审核 S2）：选中按层收束在浏览器里——根层选中 DeskState 收成几根线、带里相关模块标 ×n；
 * 悬停一束只给成员描黄（bundle-peek）；单击一束选中 b: 并散成每个可见成员一根；刷新后 b: 还原、仍是散开的；点画布空白收回。
 */
import { expect, test, type Page } from '@playwright/test'
import { openDesk, query } from './helpers'

const UP = 'pair:present=>state.desk'
const edge = (page: Page, id: string) => page.locator(`.vue-flow__edge[data-id="${id}"]`)
const label = (page: Page, id: string) => edge(page, id).locator('.edge-pill')
// e2e 的 tsconfig 不带 DOM 类型：在浏览器里跑的回调用结构类型
type Rect = { x: number; y: number; width: number; height: number }
type El = { getBoundingClientRect(): Rect; closest(sel: string): { getAttribute(n: string): string | null } | null }
type Doc = { elementFromPoint(x: number, y: number): El | null }
type PathEl = {
  getTotalLength(): number
  getPointAtLength(l: number): { x: number; y: number }
  getScreenCTM(): { a: number; b: number; c: number; d: number; e: number; f: number } | null
}

/** 标签正中最上层的元素属于哪条画布边（审核 S17：别的线的点击区不能盖住束的标签） */
const topEdgeAtLabel = (page: Page, id: string) =>
  label(page, id).evaluate(el => {
    const r = (el as unknown as El).getBoundingClientRect()
    const doc = (globalThis as unknown as { document: Doc }).document
    return (
      doc
        .elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)
        ?.closest('.vue-flow__edge')
        ?.getAttribute('data-id') ?? null
    )
  })
/** 线上一点的屏幕坐标（路径中点） */
const pointOn = (page: Page, id: string) =>
  edge(page, id)
    .locator('path.vue-flow__edge-path')
    .evaluate(el => {
      const p = el as unknown as PathEl
      const q = p.getPointAtLength(p.getTotalLength() / 2)
      const m = p.getScreenCTM()!
      return { x: q.x * m.a + q.y * m.c + m.e, y: q.x * m.b + q.y * m.d + m.f }
    })
const spread = (page: Page) => page.locator('.vue-flow__edge[data-id^="pair:"][data-id$="=>state.desk"]:not([data-id="pair:present=>state.desk"])')

test('2-2、2-3：根层选中 DeskState——收束、悬停描黄成员、单击散开（b:）、刷新还原、点空白收回', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await openDesk(page, '/p/h5p-arch-desk?sel=m:state.desk')
  // 收束：往上一束写「×N · k 个模块」；带里相关模块标 ×n
  await expect(edge(page, UP)).toBeAttached()
  await expect(label(page, UP)).toContainText(/^×\d+ · \d+ 个模块$/)
  await expect(page.locator('.vue-flow__node[data-id="present.panel"] [data-testid="bundle-count"]')).toHaveText(/^×\d+$/)
  // 收束的线不再逐条画核心跨层边
  await expect(page.locator('.vue-flow__edge[data-id^="core:"][data-id*="state.desk"]')).toHaveCount(0)

  // 审核 S17：标签正中最上层是这一束自己（别的线的点击区不盖住）——悬停、单击标签都落在这一束上
  await expect.poll(() => topEdgeAtLabel(page, UP)).toBe(UP)
  // 悬停一束：只给成员描黄（不描整条带与选中节点）
  await label(page, UP).hover({ force: true })
  await expect(page.locator('.vue-flow__node.bundle-peek[data-id="present.panel"]')).toHaveCount(1)
  await expect(page.locator('.vue-flow__node.bundle-peek[data-id="present"]')).toHaveCount(0)
  await expect(page.locator('.vue-flow__node.bundle-peek[data-id="state.desk"]')).toHaveCount(0)

  // 单击标签（审核 S17：标签在最上层、能点）：选中 b:，这一束散成每个可见成员一根，第一根写「已散开」
  await label(page, UP).click({ force: true })
  await expect.poll(() => query(page).get('sel')).toBe('b:present=>state.desk')
  await expect(edge(page, UP)).toHaveCount(0)
  await expect.poll(() => spread(page).count()).toBeGreaterThanOrEqual(5)
  await expect(page.locator('.vue-flow__edge .edge-pill', { hasText: '已散开' })).toHaveCount(1)
  const n = await spread(page).count()

  // 刷新：b: 还原，仍是散开的同样根数
  await page.reload()
  await expect.poll(() => query(page).get('sel')).toBe('b:present=>state.desk')
  await expect.poll(() => spread(page).count()).toBe(n)

  // 点画布空白：清选中，收回（刷新后视口可能平移——固定坐标会落到带上；点画布右下角，那里没有节点也没有浮层）
  const pane = (await page.locator('.vue-flow__pane').boundingBox())!
  await page.locator('.vue-flow__pane').click({ position: { x: pane.width - 12, y: pane.height - 12 } })
  await expect.poll(() => query(page).get('sel')).toBeNull()
  await expect(spread(page)).toHaveCount(0)
})

test('单击一根单线（b:）：聚焦仍是选中的模块，它的其余束照画（进来的线的聚焦端由单测 M3 覆盖：根层 DeskState 没有进来的单根）', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await openDesk(page, '/p/h5p-arch-desk?sel=m:state.desk')
  await expect(edge(page, UP)).toBeAttached()
  // 同层的单根（DeskState → 状态规则）
  const same = edge(page, 'pair:state.desk=>state.transition')
  await expect(same).toBeAttached()
  const at = await pointOn(page, 'pair:state.desk=>state.transition')
  await page.mouse.click(at.x, at.y)
  await expect.poll(() => query(page).get('sel')).toBe('b:state.desk=>state.transition')
  // DeskState 的其余束还在（聚焦仍是 DeskState）
  await expect(edge(page, UP)).toBeAttached()
  await expect(edge(page, 'pair:state.desk=>model')).toBeAttached()
})
