/**
 * 系统 | 视图（第二十二轮 ADR-0064，验收 §6.44）：两区布局与三区页头（LY-1、LY-2，I6）、选中不改变任何区域的宽度（I3）、
 * 主语条（LY-7）、按情境固定排布与分隔（LY-10e、LY-10f，ADR-0067）。几何断言只认语义锚点（data-region、data-head、data-group）。
 */
import { expect, test, type Page } from '@playwright/test'
import { activeTab, collapseDisplay, openDesk, PILOT_FIXTURE, PILOT_MEDIA, query, rail, sidePage, viewTab, views, waitSettled } from './helpers'

const box = async (page: Page, sel: string) => {
  const b = await page.locator(sel).first().boundingBox()
  expect(b, sel).not.toBeNull()
  return { x: Math.round(b!.x), y: Math.round(b!.y), w: Math.round(b!.width), h: Math.round(b!.height) }
}
/** 侧栏、画布、视图区三块的 bbox */
const regions = async (page: Page) => ({
  sidebar: await box(page, '.side-area'),
  canvas: await box(page, '[data-region="canvas"]'),
  views: await box(page, '[data-region="views"]'),
})

test('I6、LY-1、LY-2：竖栏顶格与三区页头同高 44px（含 1px 底线）、底线对齐；没有全宽顶栏', async ({ page }) => {
  for (const width of [1280, 1440]) {
    await page.setViewportSize({ width, height: 900 })
    await openDesk(page, '/p/h5p-arch-desk')
    // 1280 侧栏缺省收起：展开它，三区都在
    const toggle = page.locator('[data-head="rail"]').getByRole('button', { name: '侧栏', exact: true })
    if ((await toggle.getAttribute('aria-pressed')) !== 'true') await toggle.click()
    await expect(page.getByRole('banner', { name: '工具栏' })).toHaveCount(0)
    const heads = await Promise.all(['rail', 'sidebar', 'canvas', 'views'].map(h => box(page, `[data-head="${h}"]`)))
    for (const h of heads) {
      expect(h.y).toBe(0)
      expect(h.h).toBe(44)
    }
    // 底线：1px 实线，在 y = 43 那一行
    const lines = (await page.evaluate(`['rail', 'sidebar', 'canvas', 'views'].map(h => {
      const s = getComputedStyle(document.querySelector('[data-head="' + h + '"]'))
      return s.borderBottomWidth + ' ' + s.borderBottomStyle
    })`)) as string[]
    expect(lines).toEqual(['1px solid', '1px solid', '1px solid', '1px solid'])
    // 从左到右：竖栏 | 侧栏 | 画布 | 视图区，铺满窗口宽
    const r = await regions(page)
    expect((await box(page, '[data-region="rail"]')).w).toBe(44)
    expect(r.sidebar.x).toBe(44)
    expect(r.canvas.x).toBe(44 + r.sidebar.w)
    expect(r.views.x + r.views.w).toBe(width)
  }
})

test('I3：选中任何对象前后，侧栏、画布、视图区的 bbox 都不变（模块、关系、参与者、步骤、取消选中）', async ({ page }) => {
  test.skip(!PILOT_FIXTURE, '独立仓库只带自项目描述，试点项目夹具不在')
  await openDesk(page, `/p/${PILOT_MEDIA}?level=kit`)
  await collapseDisplay(page)
  await waitSettled(page)
  const before = await regions(page)
  // 模块
  await page.locator('.vue-flow__node-module, .vue-flow__node-core').first().click()
  await expect(page.locator('[data-testid="subject-name"]')).not.toHaveText('播放器 Kit')
  expect(await regions(page)).toEqual(before)
  // 关系（单击边的标签）
  const edge = page.locator('.vue-flow__edge-route .vue-flow__edge-text').first()
  if (await edge.count()) {
    await edge.dispatchEvent('click')
    await expect(page.locator('[data-head="views"] .tag')).toHaveText(/关系|边/)
    expect(await regions(page)).toEqual(before)
  }
  // 取消选中：单击画布空白（主语回到当前层次的父模块，LY-7a）
  await page.keyboard.press('Escape')
  await expect(page.locator('[data-testid="subject-name"]')).toHaveText('播放器 Kit')
  expect(await regions(page)).toEqual(before)
  // 回放中单步、选中步骤：同样不变
  await openDesk(page, `/p/${PILOT_MEDIA}?level=kit&sc=sc.command`)
  await waitSettled(page)
  const run0 = await regions(page)
  await page.locator('.player button.next').click()
  await expect(page.locator('[data-head="views"] .tag')).toHaveText('步骤')
  expect(await regions(page)).toEqual(run0)
})

test('LY-7：主语条一行——所在路径（灰）› 名称 + ID + 角色徽标；无选中为当前层次的父模块，根层为系统', async ({ page }) => {
  await openDesk(page, '/p/h5p-arch-desk')
  const bar = page.locator('[data-head="views"]')
  await expect(bar.locator('[data-testid="subject-name"]')).toHaveText('h5p-arch-desk')
  await expect(bar.locator('.tag')).toHaveText('系统')
  await openDesk(page, '/p/h5p-arch-desk?level=state&sel=m:state.desk')
  await expect(bar.locator('[data-testid="subject-name"]')).toHaveText('DeskState')
  await expect(bar.locator('.id')).toHaveText('state.desk')
  await expect(bar.locator('.path')).toContainText('视图状态层 ›')
  // 主语条全页只一处
  await expect(page.locator('[data-head="views"]')).toHaveCount(1)
  // 下钻后无选中：主语是被下钻的模块
  await page.keyboard.press('Escape')
  await expect(bar.locator('[data-testid="subject-name"]')).toHaveText('视图状态层')
})

test('LY-10e、LY-26、LY-39（ADR-0067、ADR-0083、ADR-0092）：标签不可拖、位置由情境的排布表定；自由一组「输入输出 · 矩阵 │ 图解 · 描述 · 核对 … + ▾」，资料开在这一组；场景两组、分隔可拖', async ({
  page,
}) => {
  await openDesk(page, '/p/h5p-arch-desk')
  const groups = views(page).locator('.group')
  await expect(views(page).locator('.tab[data-view-tab] .x')).toHaveCount(0)
  await expect(views(page).locator('.tab[draggable="true"]')).toHaveCount(0)
  // 自由情境：只有一组，看（输入输出、矩阵）与读（图解、描述、核对）之间一条竖分隔，末尾「+ ▾」（打开文档）；没有下组
  await expect(views(page).locator('[data-group="0"] .tab')).toHaveCount(5)
  expect(
    await views(page)
      .locator('[data-group="0"] .tab')
      .evaluateAll(ts => ts.map(t => t.getAttribute('data-view-tab'))),
  ).toEqual(['io', 'matrix', 'explainer', 'description', 'check'])
  await expect(views(page).locator('[data-group="0"] .sep')).toHaveCount(1)
  await expect(views(page).locator('[data-group="0"] [data-plus]')).toHaveText(/^\s*\+\s*▾\s*$/)
  await expect(views(page).locator('[data-group="0"] [data-plus]')).toHaveAttribute('aria-label', '打开文档')
  await expect(views(page).locator('[data-group="1"]')).toHaveCount(0)
  await expect(views(page).locator('.gsplit')).toHaveCount(0)
  // 根层（主语是系统）：输入输出置灰，悬停写原因（原型 13 号⑦）
  const io = views(page).locator('.tab[data-view-tab="io"]')
  await expect(io).toHaveAttribute('data-unavailable', '')
  await expect(io.locator('.lbl')).toHaveAttribute('title', '根层不提供输入输出')
  // 「+」开文档：选中一个模块后打开它的源代码，开在这一组并激活（LY-39）
  await openDesk(page, '/p/h5p-arch-desk?sel=m:state')
  await views(page).locator('[data-group="0"] [data-plus]').click()
  await views(page).locator('[data-plus-menu] [data-add-doc="source"]').first().click()
  await expect(activeTab(page, 0)).toHaveAttribute('data-doc-tab', 'source')
  // 场景：上组〔时序图 输入输出 矩阵〕下组〔图解 描述 核对〕，分隔可拖
  await openDesk(page, '/p/h5p-arch-desk?sc=sc.open-and-play')
  expect(
    await views(page)
      .locator('[data-group="0"] .tab[data-view-tab]')
      .evaluateAll(ts => ts.map(t => t.getAttribute('data-view-tab'))),
  ).toEqual(['sequence', 'io', 'matrix'])
  expect(
    await views(page)
      .locator('[data-group="1"] .tab[data-view-tab]')
      .evaluateAll(ts => ts.map(t => t.getAttribute('data-view-tab'))),
  ).toEqual(['explainer', 'description', 'check'])
  const top0 = (await groups.nth(0).boundingBox())!.height
  const sep = (await views(page).locator('.gsplit').boundingBox())!
  await page.mouse.move(sep.x + sep.width / 2, sep.y + 2)
  await page.mouse.down()
  await page.mouse.move(sep.x + sep.width / 2, sep.y + 80, { steps: 5 })
  await page.mouse.up()
  await expect.poll(async () => (await groups.nth(0).boundingBox())!.height).toBeGreaterThan(top0 + 40)
})

test('LY-31、LY-34、LY-39（ADR-0092）：竖栏四页 模块、场景、文件、待办；画布「⚠ N 待办」切到侧栏待办页（三处同一个数）；「+」菜单只开文档', async ({
  page,
}) => {
  await openDesk(page, '/p/h5p-arch-desk')
  const side = page.locator('[data-region="sidebar"]')
  expect(
    await rail(page)
      .locator('[data-rail]')
      .evaluateAll(es => es.map(e => e.getAttribute('aria-label'))),
  ).toEqual(['模块', '场景', '文件', '待办'])
  await sidePage(page, 'scenes')
  await expect(side.locator('.scenario-list')).toBeVisible()
  await sidePage(page, 'files')
  await expect(side.locator('.file-tree')).toBeVisible()
  // ⚠ N 待办 → 侧栏待办页（不再是视图区资料标签）；胶囊、竖栏徽标、页头三处同一个数
  const pill = page.locator('[data-todo-pill]')
  const n = (/⚠ (\d+) 待办/.exec(await pill.innerText()) ?? [])[1]
  expect(n).toBeTruthy()
  await pill.click()
  await expect(side.getByTestId('todo-page')).toBeVisible()
  await expect(rail(page).locator('[data-rail="todo"] [data-rail-count]')).toHaveText(n!)
  await expect(side.locator('[data-todo-total]')).toHaveText(n!)
  await expect(views(page).locator('.tab[data-doc-tab]')).toHaveCount(0)
  // 单击一个模块、单击一条待办：待办页不动——不清空、展开状态与滚动位置都不变（审核 S8 收紧）
  const todoPage = side.getByTestId('todo-page')
  // 按种类：条目缺省列出；收起最后一个种类，造一个不是缺省的展开状态
  await side.locator('[data-todo-sort="kind"]').click()
  const kinds = todoPage.locator('[data-todo-kind]')
  await kinds.last().click()
  await expect(kinds.last()).toHaveAttribute('aria-expanded', 'false')
  const body = side.locator('.body')
  await body.evaluate(el => (el.scrollTop = 120))
  const snapshot = async () => ({
    expanded: await todoPage.locator('[aria-expanded]').evaluateAll(es => es.map(e => e.getAttribute('aria-expanded'))),
    items: await todoPage.locator('[data-todo-item]').count(),
    scroll: await body.evaluate(el => el.scrollTop),
  })
  const before = await snapshot()
  expect(before.items).toBeGreaterThan(0)
  await collapseDisplay(page)
  await page.locator('.vue-flow__node-module, .vue-flow__node-core').first().click()
  await expect(todoPage).toBeVisible()
  expect(await snapshot()).toEqual(before)
  // Esc 取消选中，再单击一条待办：选中它的目标（地址带 sel=），页面仍不动
  await page.keyboard.press('Escape')
  await expect.poll(() => page.url()).not.toContain('sel=')
  // dispatchEvent：不让 Playwright 先把条目滚进视野（那是测试自己的滚动，不是页面的）
  await todoPage.locator('[data-todo-item]').first().dispatchEvent('click')
  await expect.poll(() => page.url()).toContain('sel=')
  expect(await snapshot()).toEqual(before)
  // 「+」：菜单标题「打开文档」，只有源代码 / 设计说明 / ADR（没有对话、问题）
  await views(page).locator('[data-plus]').click()
  const menu = views(page).getByRole('menu', { name: '打开文档' })
  await expect(menu.locator('.mh')).toHaveText(['打开文档'])
  await expect(menu.locator('[data-add-view]')).toHaveCount(0)
  for (const k of await menu.locator('[data-add-doc]').evaluateAll(es => es.map(e => e.getAttribute('data-add-doc'))))
    expect(['source', 'note', 'adr']).toContain(k)
})

test('T3.5 下钻与直达的适应缩放：侧栏与视图区宽度定下后才适应——节点包围盒的中心落在画布中央的容差内；缩放不超过 1、四周留白不少于 24（1440、侧栏展开）', async ({
  page,
}) => {
  await openDesk(page, '/p/h5p-arch-desk')
  await waitSettled(page)
  const center = async () =>
    (await page.evaluate(`(() => {
      const c = document.querySelector('[data-region="canvas"] .vue-flow').getBoundingClientRect()
      const ns = [...document.querySelectorAll('.vue-flow__node')].map(n => n.getBoundingClientRect()).filter(r => r.width > 0)
      const l = Math.min(...ns.map(r => r.left)), t = Math.min(...ns.map(r => r.top)), r = Math.max(...ns.map(r => r.right)), b = Math.max(...ns.map(r => r.bottom))
      const t2 = getComputedStyle(document.querySelector('.vue-flow__transformationpane')).transform
      const zoom = Number((t2.match(/matrix\\(([^,]+)/) || [0, 1])[1])
      return {
        dx: (l + r) / 2 - (c.left + c.width / 2), dy: (t + b) / 2 - (c.top + c.height / 2), w: c.width, h: c.height, bw: r - l, bh: b - t, zoom,
        margin: Math.min(l - c.left, t - c.top, c.right - r, c.bottom - b),
      }
    })()`)) as { dx: number; dy: number; w: number; h: number; bw: number; bh: number; zoom: number; margin: number }
  // 第二十六轮「密度」：适应的缩放上限 1、四周留白 24 px——缩放不超过 1，节点四周离画布边不少于 24（适应按含框的内容外框算，节点只会更靠里）；
  // 只有内容比画布大（缩放小于 1）时才要求贴满一边，小层次按 1 倍居中、不铺满
  const fitted = (m: { w: number; h: number; bw: number; bh: number; zoom: number; margin: number }, what: string) => {
    expect(m.zoom, `${what} 缩放不超过 1`).toBeLessThanOrEqual(1.001)
    expect(m.margin, `${what} 四周留白`).toBeGreaterThanOrEqual(23)
    if (m.zoom < 0.999) expect(Math.max(m.bw / m.w, m.bh / m.h), `${what} 内容比画布大时贴满一边`).toBeGreaterThan(0.6)
  }
  for (const level of ['state', 'present']) {
    await page.locator(`[data-region="sidebar"] .row[data-id="${level}"]`).dblclick()
    await expect.poll(() => query(page).get('level')).toBe(level)
    await waitSettled(page)
    const m = await center()
    expect(Math.abs(m.dx), `${level} 水平居中`).toBeLessThan(m.w * 0.08)
    expect(Math.abs(m.dy), `${level} 垂直居中`).toBeLessThan(m.h * 0.08)
    fitted(m, level)
    await page.keyboard.press('Backspace')
    await expect.poll(() => query(page).get('level')).toBeNull()
    await waitSettled(page)
  }
  // 首次进入就在下一层、带选中（地址直达）：同样居中、按新口径适应
  await openDesk(page, '/p/h5p-arch-desk?level=state&sel=m:state.desk')
  await waitSettled(page)
  const m = await center()
  expect(Math.abs(m.dx), '直达 水平居中').toBeLessThan(m.w * 0.08)
  expect(Math.abs(m.dy), '直达 垂直居中').toBeLessThan(m.h * 0.08)
  fitted(m, '直达')
  // 地址栏里改层次（不重新加载，同一张画布）：同样
  await openDesk(page, '/p/h5p-arch-desk?v=s')
  await waitSettled(page)
  await page.evaluate("location.hash = '#/p/h5p-arch-desk?level=state&sel=m:state.desk'")
  await expect.poll(() => query(page).get('level')).toBe('state')
  await waitSettled(page)
  const n = await center()
  expect(Math.abs(n.dx), '改地址 水平居中').toBeLessThan(n.w * 0.08)
  expect(Math.abs(n.dy), '改地址 垂直居中').toBeLessThan(n.h * 0.08)
  fitted(n, '改地址')
})

test('LY-15、I1：视图里悬停模块引用，画布提示它的位置（悬停，不移动视口），离开即消失；单击引用 = 画布选中，视图跟随主语', async ({ page }) => {
  // 第二十七轮（ADR-0093）：模块的描述只留四块、不再列模块链接；改用关系的描述里两端的模块引用
  await openDesk(page, '/p/h5p-arch-desk?level=state.desk.edit&sel=r:rel.ed.save-writer')
  await collapseDisplay(page)
  await waitSettled(page)
  // V19：统一悬停（Selection | null）
  const hover = () => page.evaluate('window.__desk.hover.value?.id ?? null') as Promise<string | null>
  const viewport = () => page.evaluate(`getComputedStyle(document.querySelector('.vue-flow__transformationpane')).transform`)
  await page.locator('[data-region="views"] [data-view-tab="description"] .lbl').click()
  const ref = views(page).locator('[data-ref-module="state.desk.edit.save"]').first()
  await expect(ref).toBeVisible()
  const vp0 = await viewport()
  await ref.hover()
  await expect.poll(hover).toBe('state.desk.edit.save')
  await expect(page.locator('.vue-flow__node[data-id="state.desk.edit.save"]')).toHaveClass(/\bpeek\b/)
  expect(await viewport()).toBe(vp0)
  // 离开引用：提示消失
  await page.locator('[data-head="views"]').hover()
  await expect.poll(hover).toBeNull()
  await expect(page.locator('.vue-flow__node.peek')).toHaveCount(0)
  // 单击 = 选中，主语条跟随
  await ref.click()
  await expect.poll(() => query(page).get('sel')).toBe('m:state.desk.edit.save')
  await expect(page.locator('[data-testid="subject-name"]')).toHaveText('草图写回同步')
})

test('LY-13、ADR-0093：描述只留四块、没有核对卡（名称只在主语条）；核对是一张卡（范围行 + 卡头件数），系统与层不再另有汇总卡', async ({ page }) => {
  await openDesk(page, '/p/h5p-arch-desk?level=state&sel=m:state.transition')
  await page.locator('[data-region="views"] [data-view-tab="description"] .lbl').click()
  const desc = views(page).locator('.panel[data-part="description"]')
  await expect(desc.locator('[data-card="what"]')).toBeVisible()
  await expect(desc.locator('[data-card="check"]')).toHaveCount(0)
  await expect(desc.locator('.id-card')).toHaveCount(0)
  await expect(desc.getByRole('button', { name: '讨论 ›' })).toHaveCount(0)
  await page.locator('[data-region="views"] [data-view-tab="check"] .lbl').click()
  const check = views(page).locator('.panel[data-part="check"]')
  await expect(check.locator('[data-card="check"]')).toHaveCount(1)
  await expect(check.locator('[data-card="what"]')).toHaveCount(0)
  await expect(check.getByTestId('check-scope')).toHaveText(/^\s*范围：状态规则 及其子模块 · 全项目待办在侧栏 ›\s*$/)
  // 系统：范围是全项目；没有汇总卡
  await openDesk(page, '/p/h5p-arch-desk')
  await page.locator('[data-region="views"] [data-view-tab="check"] .lbl').click()
  await expect(views(page).getByTestId('check-scope')).toContainText('全项目')
  await expect(views(page).locator('[data-testid="scope-summary"]')).toHaveCount(0)
  await expect(views(page).locator('.panel[data-part="check"] [data-card="check"]')).toHaveCount(1)
})

test('LY-13、LY-14：图解只放讲解；主语没有讲解时给空态——相关模块的图解链接与「到描述看事实 ›」', async ({ page }) => {
  await openDesk(page, '/p/h5p-arch-desk?level=state&sel=m:state.desk')
  // DeskState 有图解：只有讲解（沙箱 iframe），没有事实卡
  await expect(views(page).locator('.explainer iframe')).toBeVisible()
  await expect(views(page).locator('[data-sec="understand"]')).toHaveCount(0)
  // Layout 没有图解：空态，链到所属的有图解模块，单击「到描述看事实 ›」换到描述
  await openDesk(page, '/p/h5p-arch-desk?level=state.desk.sync&sel=m:state.desk.sync.writer')
  const empty = views(page).getByTestId('explainer-empty')
  await expect(empty).toContainText('没有图解')
  await expect(empty.getByTestId('explainer-link').first()).toBeVisible()
  await empty.getByTestId('to-description').click()
  await expect(activeTab(page, 0)).toHaveAttribute('data-view-tab', 'description')
})

test('V17、LY-27、LY-28（ADR-0083）：画布页头三态「线：主张 ｜ 对照 ｜ 事实」写进地址（v=c / v=f，旧 v=s 即事实）；视图区占满时画布收成窄栏、三态挪到视图区页头，Esc 或单击窄栏还原，主语不丢', async ({
  page,
}) => {
  await openDesk(page, '/p/h5p-arch-desk?level=state&sel=m:state.desk')
  await waitSettled(page)
  const head = page.locator('[data-head="canvas"]')
  const lens = (l: string) => head.locator(`.seg.lens [data-lens="${l}"]`)
  await expect(lens('claim')).toHaveAttribute('aria-pressed', 'true')
  await lens('contrast').click()
  await expect.poll(() => query(page).get('v')).toBe('c')
  await lens('fact').click()
  await expect.poll(() => query(page).get('v')).toBe('f')
  await lens('claim').click()
  await expect.poll(() => query(page).get('v')).toBeNull()
  // 旧链接：v=s 解码成事实态，写回 v=f
  await openDesk(page, '/p/h5p-arch-desk?level=state&sel=m:state.desk&v=s')
  await expect(lens('fact')).toHaveAttribute('aria-pressed', 'true')
  await expect.poll(() => query(page).get('v')).toBe('f')
  // 视图区占满：画布收成左边窄栏，三态在视图区页头；侧栏不动
  const side0 = await page.locator('.side-area').boundingBox()
  await views(page).locator('[data-fill="view"]').click()
  await expect(page.locator('[data-region="canvas-rail"]')).toBeVisible()
  await expect(page.locator('[data-region="canvas-rail"]')).toContainText('已收起')
  await expect(page.locator('[data-head="views"] .seg.lens [data-lens="fact"]')).toHaveAttribute('aria-pressed', 'true')
  expect(await page.locator('.side-area').boundingBox()).toEqual(side0)
  // 在视图区页头切三态：画布的状态，写进地址
  await page.locator('[data-head="views"] .seg.lens [data-lens="contrast"]').click()
  await expect.poll(() => query(page).get('v')).toBe('c')
  // 原型 7 号②：画布收起时对照计数与逐处导航在视图区页头（同 facts.contrast）；画布上那一份不再出现
  const headBar = page.locator('[data-head="views"] [data-testid="contrast-bar"]')
  await expect(headBar).toBeVisible()
  await expect(headBar).toContainText(/本层\s*未证实/)
  await expect(page.locator('[data-testid="contrast-bar"]')).toHaveCount(1)
  // 走查 G2：对照态「核对」标签写本层差异处数「N 处」，与页头同源；占满前后一样
  const places = await headBar.getAttribute('data-places')
  await expect(views(page).locator('.tab[data-view-tab="check"] [data-tab-count]')).toHaveText(`${places} 处`)
  if (Number(await headBar.getAttribute('data-places')) > 0) {
    await headBar.getByTestId('place-next').click()
    await expect.poll(() => query(page).get('sel')).toMatch(/^b:/)
    await expect(headBar.getByTestId('place-where')).toHaveText(/^第 1 处/)
  }
  await page.evaluate("window.__desk.select({ kind: 'module', id: 'state.desk' })")
  // Esc 还原：主语不丢
  await page.keyboard.press('Escape')
  await expect(page.locator('[data-region="canvas-rail"]')).toHaveCount(0)
  await expect(page.locator('[data-region="canvas"]')).toBeVisible()
  expect(query(page).get('sel')).toBe('m:state.desk')
  await expect(page.locator('[data-testid="subject-name"]')).toHaveText('DeskState')
  // 再占满、单击窄栏还原
  await views(page).locator('[data-fill="view"]').click()
  await page.locator('[data-region="canvas-rail"] .rail-body').click()
  await expect(page.locator('[data-region="canvas-rail"]')).toHaveCount(0)
  // 画布占满 = 收起视图区：胶囊展开
  await views(page).locator('[data-fill="canvas"]').click()
  await expect(views(page)).toHaveCount(0)
  await page.locator('[data-views-pill]').click()
  await expect(views(page)).toBeVisible()
  expect(query(page).get('sel')).toBe('m:state.desk')
})

test('走查 G2、G4、G15（ADR-0083）：主张态「对照 · N 处」写出单位；选中模块时主语条名称完整、路径与 ID 让位；画布很窄时面包屑父级收成「…」、当前一级仍在', async ({
  page,
}) => {
  await openDesk(page, '/p/h5p-arch-desk?level=state.desk&sel=m:state.desk.browse')
  await waitSettled(page)
  const head = page.locator('[data-head="canvas"]')
  await expect(head.locator('.seg.lens [data-lens="contrast"]')).toHaveText(/^对照 · \d+ 处$/)
  // 主张态的核对标签仍是核对项数
  await expect(views(page).locator('.tab[data-view-tab="check"] [data-tab-count]')).not.toHaveText(/处/)
  // G4：名称「浏览」完整可见（不被路径与 ID 挤掉）
  const name = page.locator('[data-head="views"] [data-testid="subject-name"]')
  await expect(name).toHaveText('浏览')
  expect(await name.evaluate(e => e.scrollWidth <= e.clientWidth + 1)).toBe(true)
  // G15：视图区拉到很宽，画布页头的面包屑还在：当前一级完整，父级收缩
  await page.evaluate("window.__desk.workspace.dispatch({ type: 'setWidth', width: 0.62 })")
  const cur = head.locator('.crumbs .crumb.current')
  await expect(cur).toHaveText('DeskState')
  await expect.poll(() => cur.evaluate(e => e.scrollWidth <= e.clientWidth + 1 && e.getBoundingClientRect().width > 20)).toBe(true)
  const h = (await head.boundingBox())!
  const c = (await cur.boundingBox())!
  expect(c.x + c.width).toBeLessThanOrEqual(h.x + h.width)
})
