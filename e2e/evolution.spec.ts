/**
 * 演化事实（§6.12，HS-4、J5–J7）：图例「演化」组的开关行缺省关闭（L45）；「显示 ▾」选口径「缺陷」、图例打开热度后节点出现热度角标并记在本地（L49）；系统面板列出热度前 10；
 * 开「时间耦合」后本层出现波浪线，单击选中它看面板。以 h5p-arch-desk 自身验收（源码在本地、是 git 仓库）。
 */
import { expect, test } from '@playwright/test'
import { expandLegend, openCheckList, openDesk, openPanel, openFilters, openSidebar } from './helpers'

test('缺省关闭：没有角标与耦合线；开启「缺陷」热度后出现角标，刷新后仍开启；回放不叠加', async ({ page }) => {
  await openDesk(page, '/p/h5p-arch-desk?level=present')
  await openPanel(page) // 抽屉缺省收起（第二十轮 §4）
  await expandLegend(page)
  const panel = page.getByRole('region', { name: '图例' })
  // IA-11：热度在「分析叠加」组（缺省收起）
  await panel.getByTestId('legend-analysis-toggle').click()
  const heat = panel.getByRole('switch', { name: '演化热度' })
  await expect(heat).toHaveAttribute('aria-checked', 'false')
  await expect(page.locator('.heat-badge')).toHaveCount(0)
  await expect(page.locator('.edge-couple')).toHaveCount(0)
  // IA-12：口径在图例热度行下面——热度关着时只记下、不打开
  await panel.getByRole('group', { name: '热度口径' }).getByRole('button', { name: '缺陷' }).click()
  await expect(page.locator('.heat-badge')).toHaveCount(0)
  // L45：图例的热度行即开关，打开为记住的口径
  await heat.click()
  await expect(heat).toHaveAttribute('aria-checked', 'true')
  await expect(panel.getByRole('group', { name: '热度口径' }).getByRole('button', { name: '缺陷' })).toHaveAttribute('aria-pressed', 'true')
  await expect(page.locator('.heat-badge').first()).toBeVisible()
  await expect(panel).toContainText('高（本层分档）')
  await expect(panel.getByTestId('legend-analysis-on')).toContainText('开着 1 项')
  // 记在本地：刷新后仍开启
  await page.reload()
  await expect(page.locator('.vue-flow__node').first()).toBeVisible({ timeout: 20_000 })
  await expect(page.locator('.heat-badge').first()).toBeVisible()
  // 回放不叠加
  await openDesk(page, '/p/h5p-arch-desk?sc=sc.open-and-play')
  await openPanel(page) // 抽屉缺省收起（第二十轮 §4）
  await expect(page.locator('.heat-badge')).toHaveCount(0)
  await expect(page.getByRole('region', { name: '图例' }).getByRole('switch', { name: '演化热度' })).toHaveCount(0)
})

test('系统面板「演化」列出热度前 10；模块树可按热度排序', async ({ page }) => {
  await openDesk(page, '/p/h5p-arch-desk')
  // LY-13：演化清单在核对卡（核对标签）；ADR-0060：证据与清单整块缺省折叠，openCheckList 一并展开
  await openCheckList(page)
  const panel = page.locator('.panel')
  await expect(panel).toContainText('演化（git 历史）')
  await panel.getByRole('button', { name: /^▸ 演化（git 历史）/ }).click()
  await expect(panel).toContainText(/修改热度前 10/)
  await expect(panel.locator('.top li')).toHaveCount(10)
  // 两种口径分开写（J4）：总数含上级并集，清单只列最具体的对
  await expect(panel).toContainText(/时间耦合 \d+ 对（含上级并集）/)
  await expect(panel).toContainText('无依赖无关系的时间耦合（只列最具体的对）')
  // 第二十轮 §4：模块树在导航浮层抽屉里，先展开
  await openSidebar(page)
  // LY-4d：排序收在侧栏「筛选 ▾」弹层里
  const sort = (await openFilters(page)).getByRole('group', { name: '模块排序' })
  await sort.getByRole('button', { name: '按热度' }).click()
  await expect(sort.getByRole('button', { name: '按热度' })).toHaveAttribute('aria-pressed', 'true')
  await expect(page.locator('.tree .heat').first()).toBeVisible()
})

test('时间耦合波浪线撤到矩阵「共变」（ADR-0086）：图例没有「时间耦合」开关，选中一端也不画；模块的提交历史仍在核对卡', async ({ page }) => {
  await openDesk(page, '/p/h5p-arch-desk?level=present.canvas&sel=m:present.canvas.flow')
  await openPanel(page) // 抽屉缺省收起（第二十轮 §4）
  const panel = page.getByRole('region', { name: '图例' })
  await expect(panel.getByRole('switch', { name: '时间耦合' })).toHaveCount(0)
  await expect(page.getByTestId('couple-corner')).toHaveCount(0)
  await expect(page.locator('.edge-couple')).toHaveCount(0)
  // 模块的提交历史是核对卡的清单（PC-8），展开后列出提交（先收起右上角的图例，免得它盖住节点）
  const head = panel.locator('.head-btn')
  if ((await head.getAttribute('aria-expanded')) === 'true') await head.click()
  await page.locator('.vue-flow__node[data-id="present.canvas.flow"]').click()
  await openCheckList(page, 'evidence.evolution')
  await expect(page.locator('.panel')).toContainText('最近 10 次提交')
})
