/**
 * 第十二轮 A（ADR-0038）：普通层次按本层值依赖分层（L28），层多时画层带与层号（L29），拆分信号（K21）与向上的线（K22）。
 * 以本项目与试点项目验收（01 §6.25）。
 */
import { expect, test } from '@playwright/test'
import { graphNode, openDesk, openPanel, PILOT_FIXTURE, waitSettled, openCheckList } from './helpers'

const top = async (page: Parameters<typeof graphNode>[0], id: string) => (await graphNode(page, id).boundingBox())!.y

test('ADR-0090：本项目「模型层」撤分层（裁决 24）——平铺不画带，契约是底座、上共用件架（O9），切到结构视角节点不动', async ({ page }) => {
  test.setTimeout(150_000)
  await openDesk(page, '/p/h5p-arch-desk?level=model')
  await openPanel(page) // 抽屉缺省收起（第二十轮 §4）
  // 第二十七轮：模型层不再有多成员层的带（s:model/*）；返工清单平铺，类型与 Schema 是底座（次序规则 base-types），在共用件架上
  await expect(page.locator('.vue-flow__node[data-id^="s:model/"]')).toHaveCount(0)
  for (const [id, name] of [
    ['model.rework', '返工清单'],
    ['model.types', '类型与 Schema'],
  ] as const)
    await expect(page.locator(`.vue-flow__node[data-id="${id}"]`)).toContainText(name)
  // 第二十二轮波 5：位置要在稳定态上读——代码事实读到后布局会重排一次（L15），首帧读到的是半途的几何
  await waitSettled(page)
  await expect(async () => {
    // 共用件架在本层框底部：底座在其余模块之下
    const types = await top(page, 'model.types')
    for (const id of ['model.rework', 'model.pipeline', 'model.governance', 'model.projector']) expect(await top(page, id)).toBeLessThan(types)
  }).toPass({ timeout: 30_000 })
  // 位置要跨两次加载逐字节相等：先等首帧后的整体平移（再适应）结束，两边都在稳定态上读。
  // 合并复跑（round21/integration）：全量并行时别的用例临时改写本项目描述（grading 的 roles.yaml、approval 的临时模块等，结束时恢复），
  // 落在两次加载之间布局就不同——两次读数成对重试，同一份描述上比
  let first = true
  await expect(async () => {
    if (!first) {
      await openDesk(page, '/p/h5p-arch-desk?level=model')
      await openPanel(page)
    }
    first = false
    await waitSettled(page)
    const before = await graphNode(page, 'model.governance').boundingBox()
    await openDesk(page, '/p/h5p-arch-desk?level=model&v=s')
    await openPanel(page) // 抽屉缺省收起（第二十轮 §4）
    await expect(page.locator('.vue-flow__node[data-id="model.types"]')).toBeAttached()
    await waitSettled(page)
    expect(await graphNode(page, 'model.governance').boundingBox()).toEqual(before)
  }).toPass({ timeout: 90_000 })
})

test('ST-9、K21：视图状态层声明 DeskState 在上、状态规则 ∥ Layout 并列在下（裁决 28）；DeskState 撤分层后平铺（同步适配器收成 state.desk.sync）；拆分信号列出不占文件的子模块', async ({
  page,
}) => {
  await openDesk(page, '/p/h5p-arch-desk?level=state')
  await openPanel(page) // 抽屉缺省收起（第二十轮 §4）
  await expect(page.getByTestId('tier-hint')).toHaveCount(0)
  await expect(page.locator('.vue-flow__node[data-id^="tier:"]')).toHaveCount(0)
  await waitSettled(page)
  await expect(async () => {
    // 单成员层：带即成员；并列的两层同一行（ST-9），都在 DeskState 之下
    const desk = await top(page, 'state.desk')
    const t = await top(page, 'state.transition')
    const l = await top(page, 'state.layout')
    expect(Math.abs(t - l)).toBeLessThan(4)
    expect(desk).toBeLessThan(t)
  }).toPass({ timeout: 30_000 })
  // DeskState 不再分层：没有 s:state.desk/* 带，同步适配器是一个模块
  await openDesk(page, '/p/h5p-arch-desk?level=state.desk')
  await expect(page.locator('.vue-flow__node[data-id^="s:state.desk/"]')).toHaveCount(0)
  for (const id of ['state.desk.sync', 'state.desk.browse', 'state.desk.edit', 'state.desk.dialogue']) await expect(graphNode(page, id)).toBeVisible()
  // sketch-editor2 之后 dispatch 与操作有了自己的文件，DeskState 下不再有不占文件的子模块；「不占文件」改看编辑规则（进入退出、跟随两个概念子模块）
  await openDesk(page, '/p/h5p-arch-desk?level=state.transition&sel=m:state.transition.edit')
  // LY-13：「拆分信号」是核对卡的清单（核对标签）；openCheckList 一并展开证据与清单
  await openCheckList(page)
  const split = page.getByTestId('split-signals')
  await expect(split).toBeVisible()
  await split.getByRole('button', { name: /^▸ 拆分信号/ }).click()
  await expect(split).toContainText('不占文件')
  // 声明了分层的层次只查向上的线（K22），不再报「有交互、没有值依赖」（K21③ 只对普通层次）
  await openDesk(page, '/p/h5p-arch-desk?level=state&sel=m:state.desk')
  await openCheckList(page)
  await expect(page.locator('[data-region="views"]')).not.toContainText('有交互、没有值依赖')
})

test('K22：h5player「MUs 媒体单元」缓冲 → 校正器向上，面板写明是控制反转', async ({ page }) => {
  test.skip(!PILOT_FIXTURE, '独立仓库只带自项目描述，试点项目夹具不在')
  await openDesk(page, '/p/h5player?level=infra.mus')
  await openPanel(page) // 抽屉缺省收起（第二十轮 §4）
  // L55（ADR-0081）：行由依赖深度给出，代码事实到了才分行（之前全部一行）——等到分行再比
  await expect.poll(async () => (await top(page, 'infra.mus.buffer')) - (await top(page, 'infra.mus.corrector'))).toBeGreaterThan(0)
  const edge = page.locator('.vue-flow__edge[data-id^="infra.mus.buffer->infra.mus.corrector"]').first()
  const id = await edge.getAttribute('data-id')
  await openDesk(page, `/p/h5player?level=infra.mus&sel=${encodeURIComponent(`e:${id}`)}`)
  await openPanel(page) // 抽屉缺省收起（第二十轮 §4）
  await expect(page.getByTestId('upward-note')).toContainText('控制反转')
})

test('1-5（ADR-0090、ADR-0091 L44 修订）：没分层、子模块多于七个的层次画布角「这一级还没分层 · 据此起草 ›」；节点右键「据此起草分层」只对没分层、至少两个子模块的模块可用', async ({
  page,
}) => {
  // 呈现层撤了分层（第五节）、16 个子模块
  await openDesk(page, '/p/h5p-arch-desk?level=present')
  await expect(page.getByTestId('draft-corner')).toHaveText('这一级还没分层 · 据此起草 ›')
  await expect(page.getByTestId('draft-corner')).toBeEnabled()
  // 面板（present.panel）有十几个子模块、没分层：右键可起草；项目列表主页没有子模块：灰
  await graphNode(page, 'present.panel').locator('.name').click({ button: 'right' })
  await expect(page.getByRole('menuitem', { name: '据此起草分层' })).toBeEnabled()
  await page.keyboard.press('Escape')
  await graphNode(page, 'present.project-list').locator('.name').click({ button: 'right' })
  await expect(page.getByRole('menuitem', { name: '据此起草分层' })).toBeDisabled()
  await page.keyboard.press('Escape')
  // 已分层的根层没有这条提示
  await openDesk(page, '/p/h5p-arch-desk')
  await expect(page.getByTestId('draft-corner')).toHaveCount(0)
})
