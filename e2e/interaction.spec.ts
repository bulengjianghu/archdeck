/** 交互视角（§6.1、§6.3，ADR-0031 之前称结构视角）：首页进入项目、分层总览、下钻与返回、单击选中 */
import { expect, test } from '@playwright/test'
import { LOAD_BUDGET, PILOT_FIXTURE, graphNode, openDesk, openPropsDrawer, query } from './helpers'

test('首页列出项目，进入 h5player 看到分层总览；双击层下钻，面包屑返回', async ({ page }) => {
  test.skip(!PILOT_FIXTURE, '独立仓库只带自项目描述，试点项目夹具不在')
  await page.goto('./')
  // 波 3 F（IA-26）：项目列表是表格，一行一个项目，行末「打开 →」
  const row = page.locator('.project-row[data-project="h5player"]')
  // 全新开发服务第一次读项目列表实测 3–14 s（冷启动），与 openDesk 的首次加载同一预算
  await expect(row).toBeVisible({ timeout: LOAD_BUDGET })
  // 冷启动时列表第二段（projects.json?local=1）要读全部项目的代码事实，开发服务器同步算、项目描述的请求排在它后面（83 §7）；
  // 等本地状态补齐（不再「检查中…」）再进，同人看到的顺序
  await expect(row).not.toContainText('检查中', { timeout: 2 * LOAD_BUDGET })
  await row.getByRole('link', { name: '打开 →' }).click()
  // 从列表进项目是这个项目的首次加载（h5player 全树解析），同 openDesk 的预算
  await expect(page.locator('.vue-flow__node-band')).toHaveCount(4, { timeout: LOAD_BUDGET })

  await graphNode(page, 'infra').locator('.name').dblclick()
  await expect(page.locator('.crumb.current')).toHaveText('Infrastructure')
  expect(query(page).get('level')).toBe('infra')
  await expect(page.locator('.vue-flow__node-band')).toHaveCount(0)

  await page.locator('.crumb', { hasText: '根层' }).click()
  await expect(page.locator('.vue-flow__node-band')).toHaveCount(4)
  // N8：返回上级时选中刚离开的模块
  expect(query(page).get('sel')).toBe('m:infra')
})

test('单击节点选中并在面板显示属性，单击空白取消选中', async ({ page }) => {
  test.skip(!PILOT_FIXTURE, '独立仓库只带自项目描述，试点项目夹具不在')
  await openDesk(page, '/p/h5player?level=infra')
  await openPropsDrawer(page) // 抽屉缺省收起（第二十轮 §4）
  const node = page.locator('.vue-flow__node-module').first()
  const id = await node.getAttribute('data-id')
  // 节点可能落在右上角的图例底下（取决于布局）：直接在节点上派发单击
  await node.dispatchEvent('click')
  expect(query(page).get('sel')).toBe(`m:${id}`)
  // LY-13b、ADR-0093：名称只在主语条（描述里没有身份卡）
  await expect(page.locator('[data-testid="subject-name"]')).not.toHaveText('')
  await page.locator('.vue-flow__pane').click({ position: { x: 5, y: 5 } })
  expect(query(page).get('sel')).toBeNull()
})

test('L11（ADR-0081 修订）：进边在入口一侧——自上而下的进目标顶边、自下而上的进底边、同一排的与出边同侧；同一侧的进点按对端横向位置次序排开、互不重叠', async ({
  page,
}) => {
  test.skip(!PILOT_FIXTURE, '独立仓库只带自项目描述，试点项目夹具不在')
  await openDesk(page, '/p/h5player?level=infra&sel=m:infra.framework')
  await expect(page.locator('.vue-flow__edge').first()).toBeAttached()
  const nodes = await page
    .locator('.vue-flow__node-module, .vue-flow__node-core')
    // 压在框线上的边界角色（port / adapter，L14）的线按框外方位走，不在本条检查之内
    .evaluateAll(els => els.filter(n => !n.querySelector('.rim-tag')).map(n => ({ id: n.getAttribute('data-id') ?? '', style: n.getAttribute('style') ?? '' })))
  const boxMap = new Map<string, { x: number; y: number; w: number; h: number }>()
  for (const n of nodes) {
    const m = /translate\((-?[\d.]+)px, (-?[\d.]+)px\)/.exec(n.style)
    const w = /width: ([\d.]+)px/.exec(n.style)
    const h = /height: ([\d.]+)px/.exec(n.style)
    if (m && w && h) boxMap.set(n.id, { x: Number(m[1]), y: Number(m[2]), w: Number(w[1]), h: Number(h[1]) })
  }
  const edgeAttrs = await page
    .locator('.vue-flow__edge')
    .evaluateAll(els => els.map(e => ({ id: e.getAttribute('data-id') ?? '', d: e.querySelector('path.vue-flow__edge-path')?.getAttribute('d') ?? '' })))
  type End = { from: string; to: string; x: number; y: number }
  const ends: End[] = []
  for (const e of edgeAttrs) {
    const m = /^(?:core:)?(.+)->(.+):(\w+)$/.exec(e.id)
    const last = /L(-?[\d.]+),(-?[\d.]+)\s*$/.exec(e.d)
    // 只看两端都是本层内部块的交互边（框外芯片、参与者的线另按方位走，L58）
    if (m && last && boxMap.has(m[1]) && boxMap.has(m[2])) ends.push({ from: m[1], to: m[2], x: Number(last[1]), y: Number(last[2]) })
  }
  expect(ends.length).toBeGreaterThan(0)
  // 线在箭头处回缩：终点离目标边不超过 20 px
  const sideOf = (e: End): 'top' | 'bottom' | 'other' => {
    const b = boxMap.get(e.to)!
    if (e.x < b.x - 1 || e.x > b.x + b.w + 1) return 'other'
    if (Math.abs(e.y - b.y) <= 20 && e.y <= b.y + 1) return 'top'
    if (Math.abs(e.y - (b.y + b.h)) <= 20 && e.y >= b.y + b.h - 1) return 'bottom'
    return 'other'
  }
  const cy = (id: string) => boxMap.get(id)!.y + boxMap.get(id)!.h / 2
  const cx = (id: string) => boxMap.get(id)!.x + boxMap.get(id)!.w / 2
  // 入口一侧：源在上 → 顶边；源在下 → 底边；同一排 → 顶边或底边都可（与出边同侧，取横段少的一侧）
  const wrongSide = ends.filter(e => {
    const s = sideOf(e)
    if (s === 'other') return true
    const dy = cy(e.from) - cy(e.to)
    return (dy < -1 && s !== 'top') || (dy > 1 && s !== 'bottom')
  })
  expect(wrongSide.map(e => ({ ...e, side: sideOf(e), box: boxMap.get(e.to) }))).toEqual([])
  // 同一侧的进点：按对端横向位置次序排开（对端更靠左的进点也更靠左），互不重叠（相距不小于 4 px）
  const groups = new Map<string, End[]>()
  for (const e of ends) groups.set(`${e.to}|${sideOf(e)}`, [...(groups.get(`${e.to}|${sideOf(e)}`) ?? []), e])
  const bad: string[] = []
  for (const [key, list] of groups) {
    const sorted = [...list].sort((p, q) => p.x - q.x)
    for (let i = 1; i < sorted.length; i++) {
      if (sorted[i].x - sorted[i - 1].x < 4) bad.push(`${key} 进点重叠：${sorted[i - 1].from} / ${sorted[i].from}`)
      if (cx(sorted[i].from) + 1 < cx(sorted[i - 1].from)) bad.push(`${key} 次序与对端不符：${sorted[i - 1].from} 在 ${sorted[i].from} 之后`)
    }
  }
  expect(bad).toEqual([])
})
