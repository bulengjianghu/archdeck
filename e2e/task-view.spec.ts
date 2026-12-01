/**
 * 第二十八轮（E14、PO-1）：任务视角的信息条（GIX 任务）入口撤掉；TV-8、TV-10 的用例随之删除，深链本身的处理留给 GIX 拆分线。
 * 任务视角（TV-1–TV-10，契约 X5，原型改动点 A3）：从 GIX 深链进来——定位到涉及模块的公共父层、地址保留任务参数、
 * 画布叠出约定与实际、信息条「◆ 任务视角 · 任务 · 约定 / 实际 · 偏离 · 架构检查 · 回到放行门 ↗」。
 * 用 gix3（源码在本地是前提，G1）的两个真实提交：base 9ad323f（W0 描述的基点）、head 61a88e8（W1「检查类别加架构」合入）；
 * 约定用内联草图（sketchYaml，X7 接通前的过渡）：判定、规则写了 designNote，规则 → 审核的查询在代码里没有（偏离）。
 * W2 按负责人约束只写不跑（报告里标「未运行」）。
 */
import { expect, test } from '@playwright/test'
import { graphNode, openDesk, query } from './helpers'

const SKETCH = `sketch:
  id: task-e2e
  mount: flow.proof
  modules:
    - { id: flow.proof.verdict, name: 判定, designNote: 认识检查类别「架构」 }
    - { id: flow.proof.rule, name: 规则, designNote: 规则匹配认识「架构」 }
    - { id: flow.proof.review, name: 审核 }
  relations:
    - { id: rel.e2e.rule-review, from: flow.proof.rule, to: flow.proof.review, type: queries, designNote: 代码里没有，应当标黄 }
`
const BACK = 'http://localhost:5440/tasks/10031'
const link = (extra = '') =>
  `/p/gix3/t/${encodeURIComponent('gix#10031')}?head=61a88e8&base=9ad323f&m=flow.proof.verdict,flow.proof.rule&from=gix` +
  `&back=${encodeURIComponent(BACK)}&sketchYaml=${encodeURIComponent(SKETCH)}${extra}`

test('从深链进来：定位到涉及模块的公共父层，地址保留任务参数，三态停在主张（TV-1、TV-2）', async ({ page }) => {
  await openDesk(page, link())
  await expect.poll(() => query(page).get('level')).toBe('flow.proof')
  const q = query(page)
  expect(q.get('head')).toBe('61a88e8')
  expect(q.get('base')).toBe('9ad323f')
  expect(q.get('from')).toBe('gix')
  expect(q.get('v')).toBeNull()
  await expect(graphNode(page, 'flow.proof.verdict')).toBeVisible()
  await expect(graphNode(page, 'flow.proof.rule')).toBeVisible()
  // 切到对照：任务参数不被视图状态的整体替换冲掉
  await page.locator('[data-head="canvas"] [data-lens="contrast"]').click()
  await expect.poll(() => query(page).get('v')).toBe('c')
  expect(query(page).get('head')).toBe('61a88e8')
  expect(query(page).get('sketchYaml')).toBe(SKETCH)
})

test('缺 head 或 base 时照常打开当前版本，没有任务视角', async ({ page }) => {
  await openDesk(page, `/p/gix3/t/${encodeURIComponent('gix#10031')}?base=9ad323f`)
  await expect(page.getByTestId('task-bar')).toHaveCount(0)
})
