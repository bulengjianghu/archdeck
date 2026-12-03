/**
 * 第十一轮 S2（ADR-0037）：选中只聚焦一跳、悬停叠加（L27），影响面是面板里的一次性查询（K15b、K15c），传入闭包标可能波及（K15d）。
 * 以试点项目的分层总览验收（01 §6.24）。
 */
import { expect, test, type Page } from '@playwright/test'
import { graphNode, openDesk, openCheckList, PILOT_FIXTURE, PILOT_MEDIA, query, collapseDisplay, waitSettled, closeNav } from './helpers'

/** 结构边是否变淡：DepEdge 变淡时线的不透明度降到 0.12（同 structure-view.spec） */
const faded = async (page: Page, id: string) => (await page.locator(`.vue-flow__edge-dep[data-id="${id}"] path[style*="opacity: 0.12"]`).count()) > 0
const nodeFaded = (page: Page, id: string) => graphNode(page, id).locator('.dim').count()
const marks = (page: Page) => page.getByTestId('impact-mark')
const choice = (page: Page, c: 'none' | 'in' | 'out' | 'both') => page.locator(`.module-structure .segmented button[data-choice="${c}"]`)

test('L27：分层总览选中「元素族」——它自己的依赖边都亮，无关的边变淡，无关层的模块变淡，没有牵动 / 依赖标记', async ({ page }) => {
  test.skip(!PILOT_FIXTURE, '独立仓库只带自项目描述，试点项目夹具不在')
  await openDesk(page, `/p/${PILOT_MEDIA}?v=s&sel=m:providers.element`)
  await waitSettled(page)
  // 第二十八轮收尾：边从当前描述与代码事实画出来的那一份取（不写死 ID，描述重生成后边会变）——id 里带「providers.element」的是它自己的一跳
  // （事实态按层收束 F3：到同一带有 ≥ 2 个相关模块时收成 chip:bundle:<模块>-><带>）
  await expect(page.locator('.canvas[data-facts="ready"]').first()).toBeAttached({ timeout: 60_000 })
  const depIds = () => page.locator('.vue-flow__edge-dep').evaluateAll(els => els.map(e => e.getAttribute('data-id')!))
  await expect.poll(async () => (await depIds()).some(id => id.includes('providers.element'))).toBe(true)
  const ids = await depIds()
  const own = ids.filter(id => /(^|[:>])providers\.element(->|$)/.test(id) || id.endsWith('->providers.element'))
  const rest = ids.filter(id => !own.includes(id))
  expect(own.length).toBeGreaterThan(0)
  expect(rest.length).toBeGreaterThan(0)
  for (const id of own) expect(await faded(page, id)).toBe(false)
  for (const id of rest) expect(await faded(page, id)).toBe(true)
  // 一跳够不着的层（这里是播放器 Kit）里的模块变淡；一跳到达的层（数据管线）不淡
  const touched = (band: string) => own.some(id => id.includes(`->${band}`) || id.includes(`${band}->`) || id.includes(`->${band}.`))
  expect(touched('kit')).toBe(false)
  expect(await nodeFaded(page, 'kit.kernel')).toBeGreaterThan(0)
  expect(touched('pipeline')).toBe(true)
  expect(await nodeFaded(page, 'pipeline.latency')).toBe(0)
  await expect(marks(page)).toHaveCount(0)
})

test('L27：选中状态下悬停另一个模块，画面有响应——它的一跳边画出、邻居不变淡；移开收回', async ({ page }) => {
  test.skip(!PILOT_FIXTURE, '独立仓库只带自项目描述，试点项目夹具不在')
  await openDesk(page, `/p/${PILOT_MEDIA}?v=s&sel=m:providers.element`)
  await collapseDisplay(page)
  // 事实态按层收束（F3）：悬停 kit.session 的一跳到「数据管线」也是一束
  const chip = page.locator('.vue-flow__edge-dep[data-id="chip:bundle:kit.session->pipeline"]')
  await expect(chip).toHaveCount(0)
  expect(await nodeFaded(page, 'kit.session')).toBeGreaterThan(0)
  // 画布首帧后还会再适应一次（节点平移，代码事实到达后的并集重排）：先等画布静止；悬停落空或节点在悬停后又挪开时整段重来
  // （第二十二轮波 1 复跑：悬停后节点平移、光标落到别处，邻居的淡化回来了——同 structure-view O13③ 的做法）
  await waitSettled(page)
  await expect(async () => {
    await graphNode(page, 'kit.session').hover({ force: true })
    await expect(chip).toBeAttached({ timeout: 1000 })
    await expect(graphNode(page, 'kit.session').locator('.dim')).toHaveCount(0, { timeout: 1000 })
  }).toPass()
  expect(await faded(page, 'chip:bundle:kit.session->pipeline')).toBe(false)
  // 选中的一跳仍在
  expect(await faded(page, 'chip:bundle:providers.element->pipeline')).toBe(false)
  await page.mouse.move(5, 500)
  await expect(chip).toHaveCount(0)
})

test('K15b：面板点「影响面」出现距离标记；换选中后标记消失、按钮回到「不看」；刷新后不保留', async ({ page }) => {
  test.skip(!PILOT_FIXTURE, '独立仓库只带自项目描述，试点项目夹具不在')
  await openDesk(page, `/p/${PILOT_MEDIA}?v=s&sel=m:pipeline.latency`)
  // 侧栏挤压画布：收起它，图例收起，画布上要单击的节点不被盖住；选中不改变任何区域的宽度（I3）
  await closeNav(page)
  await collapseDisplay(page)
  // PC-8：影响面查询在核对卡的「结构指标」清单里
  await openCheckList(page, 'boundary.structure')
  await expect(choice(page, 'none')).toHaveClass(/on/)
  await expect(marks(page)).toHaveCount(0)
  await choice(page, 'in').click()
  await expect(marks(page).first()).toBeVisible()
  await expect(choice(page, 'in')).toHaveClass(/on/)
  // 刷新：查询不进 URL、不记在本地
  expect(query(page).toString()).not.toContain('impact')
  await page.reload()
  await expect(page.locator('.vue-flow__node').first()).toBeVisible({ timeout: 20_000 })
  await waitSettled(page)
  await openCheckList(page, 'boundary.structure')
  await expect(choice(page, 'none')).toHaveClass(/on/)
  await expect(marks(page)).toHaveCount(0)
  // 换选中
  await choice(page, 'in').click()
  await expect(marks(page).first()).toBeVisible()
  await graphNode(page, 'kit.session').click({ force: true })
  await expect.poll(() => query(page).get('sel')).toBe('m:kit.session')
  await expect(marks(page)).toHaveCount(0)
  await openCheckList(page, 'boundary.structure')
  await expect(choice(page, 'none')).toHaveClass(/on/)
})

test('K15d：「延迟决策律」的影响面查询——只经可截断处（具名接口或只再导出）到达的标为可能波及；画布按带投影、面板按模块列，都与影响面查询同一份', async ({
  page,
}) => {
  test.skip(!PILOT_FIXTURE, '独立仓库只带自项目描述，试点项目夹具不在')
  await openDesk(page, `/p/${PILOT_MEDIA}?v=s&sel=m:pipeline.latency`)
  await openCheckList(page, 'boundary.structure')
  await choice(page, 'in').click()
  // 第二十八轮收尾：期望从同一份影响面查询取（K15b、K15d），不写死哪个带、哪个模块——描述重生成后谁波及谁会变
  // 读面板与画布共用的那一份查询结果（desk.facts.queried）
  await expect(page.locator('.module-structure .side[data-dir="in"]')).toBeVisible()
  const imp = await page.evaluate(() => {
    type Q = {
      impact: { incoming: { module: string; distance: number; possible?: boolean }[] }
      level: Map<string, { direction: string; possible?: boolean }> | null
    }
    const r = (globalThis as unknown as { __desk: { facts: { queried: { value: Q | null } } } }).__desk.facts.queried.value!
    return {
      incoming: r.impact.incoming,
      level: [...(r.level ?? new Map())].filter(([, x]) => x.direction === 'in' || x.direction === 'both').map(([id, x]) => ({ id, possible: !!x.possible })),
    }
  })
  // 本例要同时有「可能波及」与「必然波及」，K15d 才有区分可看
  expect(imp.incoming.some(e => e.possible)).toBe(true)
  expect(imp.incoming.some(e => !e.possible)).toBe(true)
  // 画布：按带投影（K15b③），每个往里波及的带都有标记，「可能」与查询一致
  expect(imp.level.length).toBeGreaterThan(0)
  for (const b of imp.level) {
    const mark = graphNode(page, b.id).getByTestId('impact-mark').first()
    await expect(mark).toBeAttached()
    if (b.possible) await expect(mark).toHaveAttribute('data-possible', '')
    else await expect(mark).not.toHaveAttribute('data-possible', '')
  }
  // 面板：距离 1 的清单按模块列，「可能」标记逐个与查询一致
  const side = page.locator('.module-structure .side[data-dir="in"]')
  await expect(side).toContainText('其中可能波及')
  const near = imp.incoming.filter(e => e.distance === 1)
  const rows = side.locator('details.dist').first().locator('li:has([data-ref-module])')
  await expect(rows.first()).toBeVisible()
  for (const li of await rows.all()) {
    const id = await li.locator('[data-ref-module]').getAttribute('data-ref-module')
    const e = near.find(x => x.module === id)
    expect(e, `距离 1 清单里的 ${id} 在影响面查询里`).toBeTruthy()
    await expect(li.getByTestId('impact-possible')).toHaveCount(e!.possible ? 1 : 0)
  }
})
