/**
 * 任意层次的模块分级（ADR-0027，C-16、C-17、GV-12）：下钻 DeskState 默认主体不超过七个、单击「+N」临时展开再收起；
 * 疑似共用件只给依据与「复制给智能体」（第二十八轮 PO-7、PO-22：页面不再写角色，定角色归智能体 role set 带原话）；智能体写进 intent/roles.yaml 后它收进本层框底部的共用件架、
 * 悬停时才画线（「共用 ×N」角标第二十六轮撤掉）、本层框常驻计数。用例模拟智能体落盘（直接改本轮临时模型根目录的 intent/roles.yaml，ADR-0077），结束时原样恢复。
 */
import { modelDir } from './modelRoot'
import fs from 'node:fs'
import path from 'node:path'
import { expect, test } from '@playwright/test'
import { LOAD_BUDGET, collapseDisplay, graphNode, openCheckList, openDesk, restoreOwned } from './helpers'

const MODEL = modelDir('h5p-arch-desk')
const ROLES = path.join(MODEL, 'intent/roles.yaml')
const OWNED = path.join(MODEL, 'governance/owned.json')
const LEDGER = path.join(MODEL, 'governance/ledger.jsonl')

test('下钻呈现层：撤分层后 16 个子模块平铺（裁决 25），超七、有核心，普通模块折叠为「+N」；单击展开、再单击收起（O8、O6，ADR-0090）', async ({ page }) => {
  await openDesk(page, '/p/h5p-arch-desk?level=present')
  // 先收起右上角的图例，免得它盖住框底的「+N」
  await collapseDisplay(page)
  // 第二十七轮：没有「区块」带了，「+N」是本层的占位 more:<父模块>（O8）
  const chip = graphNode(page, 'more:present')
  await expect(chip).toBeVisible()
  await expect(page.locator('.vue-flow__node[data-id^="s:present/"]')).toHaveCount(0)
  // 只数模块与占位节点：环组框（tier-group:，Y4）在「+N」聚着时可能画、展开后成员不相邻就不画，不算节点
  const nodes = page.locator('.vue-flow__node:not([data-id^="tier-group:"])')
  const n = await nodes.count()
  // 核心常显（项目视图、项目列表）
  for (const id of ['present.project-list', 'present.desk-view']) await expect(graphNode(page, id)).toBeVisible()
  // 第二十六轮「密度」：占位块写成两行「+N 个 / 其他模块」
  const folded = Number(/\+(\d+) 个\s*其他模块/.exec(await chip.innerText())![1])
  expect(folded).toBeGreaterThan(0)
  await chip.click()
  await expect(chip).toContainText(`收起 ${folded} 个`)
  await expect.poll(() => nodes.count()).toBe(n + folded)
  await chip.click()
  await expect(chip).toContainText(`+${folded} 个其他模块`)
  await expect.poll(() => nodes.count()).toBe(n)
})

test('疑似共用件只给依据与「复制给智能体」（PO-7、PO-22）；智能体写进 intent/roles.yaml 后收进共用件架，悬停才画线（U11、O9–O11；「共用 ×N」角标撤掉，ADR-0086）', async ({
  page,
}) => {
  const roles0 = fs.existsSync(ROLES) ? fs.readFileSync(ROLES, 'utf8') : null
  const owned0 = fs.readFileSync(OWNED, 'utf8')
  const ledger0 = fs.existsSync(LEDGER) ? fs.readFileSync(LEDGER, 'utf8') : null
  try {
    await openDesk(page, '/p/h5p-arch-desk')
    // ADR-0059：疑似共用件在系统核对卡折叠的「共用件」清单里
    await openCheckList(page, 'governance.shared')
    const list = page.getByTestId('shared-suggestions')
    const item = list.locator('[data-module="present.shared"]')
    await expect(item).toContainText('入度广')
    await expect(item).toContainText('不在任何场景路径上')
    // PO-7：页面不再一键认可，只给「复制给智能体」（PO-22）
    await expect(item.getByRole('button', { name: '认可为共用件' })).toHaveCount(0)
    await expect(item.getByRole('button', { name: '复制给智能体' })).toBeVisible()
    // 模拟智能体 role set 落盘（WR-16）：写进 intent/roles.yaml
    fs.writeFileSync(ROLES, roles0 === null ? 'roles:\n  present.shared: shared\n' : `${roles0.replace(/\n*$/, '\n')}  present.shared: shared\n`)
    // 文件变化推送后重新加载：建议消失（推送 + 整个项目重读代码事实与核对，同首次加载的预算，全量并发时 10 s 不够）
    await expect(list.locator('[data-module="present.shared"]')).toHaveCount(0, { timeout: LOAD_BUDGET })

    // ADR-0052：呈现层声明了分层，呈现共用件自成「共用件」层（单成员层的带即成员）；在根层看它在呈现层带底的共用件架上
    await openDesk(page, '/p/h5p-arch-desk')
    const shelf = page.locator('.vue-flow__node-shared[data-id="present.shared"]')
    await expect(shelf).toBeVisible()
    await expect(graphNode(page, 'present').getByTestId('band-counts')).toContainText('共用件 1')
    // ADR-0086（O10 修订）：使用者节点上不再写「共用 ×N」，数量在矩阵
    await expect(page.locator('.vue-flow__node .shared-mark')).toHaveCount(0)
    // 共用件的边默认不画，悬停共用件时画出它与使用者之间的线
    const shelfEdges = page.locator('.vue-flow__edge[data-id*="present.shared"]')
    await expect(shelfEdges).toHaveCount(0)
    await shelf.hover()
    await expect.poll(() => shelfEdges.count()).toBeGreaterThan(0)
  } finally {
    if (roles0 === null) fs.rmSync(ROLES, { force: true })
    else fs.writeFileSync(ROLES, roles0)
    restoreOwned(OWNED, owned0, ['intent/roles.yaml'])
    if (ledger0 === null) fs.rmSync(LEDGER, { force: true })
    else fs.writeFileSync(LEDGER, ledger0)
  }
})
