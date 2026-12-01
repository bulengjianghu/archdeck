/**
 * 草图里「改」（第二十一轮波 2；验收草案 07 §12 用例 1、2、3、5、6、7、8，DA-6–DA-10、CI-1–CI-7、DL-19–DL-31）：
 * 开发服务器的 agent 是假 agent 替身（playwright.config 的 ARCH_AGENT_COMMAND），剧本按输入里的「#名字」挑（scripts/agent/scripts/），
 * 「改」没有标签时用 edit.json。每个用例在本轮临时模型根目录的 h5p-arch-desk/（ADR-0077）designs/ 下建一个临时设计（挂在 DeskState 上），结束后删掉，
 * 指纹 owned.json 与拦截记录 ledger.jsonl 里它留下的痕迹一并撤销。
 */
import { modelDir } from './modelRoot'
import fs from 'node:fs'
import path from 'node:path'
import { expect, test, type Page } from '@playwright/test'
import {
  activeTab,
  dialogueBar,
  expandDialogue,
  graphNode,
  LOAD_BUDGET,
  openDesk,
  openSketchPanel,
  query,
  rail,
  sketchOn,
  views,
  openChangesTab,
  DESK_TWO_BANDS,
} from './helpers'

const PROJECT = modelDir('h5p-arch-desk')

const dock = (page: Page) => page.locator('[data-region="views"]')
const dialogue = (page: Page) => dock(page).getByTestId('dialogue')
const input = (page: Page) => dialogue(page).getByRole('textbox', { name: '对话输入' })
async function say(page: Page, text: string) {
  await input(page).fill(text)
  await input(page).press('Enter')
}
const cards = (page: Page) => dialogue(page).getByTestId('proposal-card')
/** 发一句「改」，等这一轮的提议卡出来 */
async function round(page: Page, text: string) {
  const n = await cards(page).count()
  await say(page, text)
  // 一轮的等待按 agent 的超时预算（playwright.config 的 ARCH_AGENT_TIMEOUT_MS = 20s）留余量：机器负载高时服务端读描述就要好几秒
  await expect(cards(page)).toHaveCount(n + 1, { timeout: 25_000 })
  await expect(page.getByTestId('ai-editing')).toHaveCount(0)
  return cards(page).nth(n)
}
/** LY-38（ADR-0092）：「改动」在侧栏「改动」页 */
const openChanges = (page: Page) => openChangesTab(page)
const rows = (page: Page) => page.getByTestId('change-row')
/** 画布上模块节点的位置（画布内容坐标，读 Vue Flow 节点的 transform；X56：草图就是浏览的画布，位置由引擎排） */
type Pos = Record<string, { x: number; y: number }>
const shown = (page: Page): Promise<Pos> =>
  page.evaluate(() => {
    type El = { dataset: { id?: string }; style: { transform: string } }
    const doc = (globalThis as unknown as { document: { querySelectorAll(q: string): ArrayLike<El> } }).document
    const out: Record<string, { x: number; y: number }> = {}
    for (const n of Array.from(doc.querySelectorAll('.vue-flow__node-module, .vue-flow__node-core, .vue-flow__node-band'))) {
      const id = n.dataset.id ?? ''
      const m = /translate\(([-\d.]+)px, ([-\d.]+)px\)/.exec(n.style.transform)
      if (!id.startsWith('s:') && m) out[id] = { x: Number(m[1]), y: Number(m[2]) }
    }
    return out
  })

test('用例 1、DL-20、LY-36：进入草图画布（挂在同步适配器，第二十七轮）——对话条在底部、不自动展开（Q7）、锚点「当前张 同步适配器」、缺省「改」；视图区一组，草图面板在「描述」，右键「编辑字段…」在那里出表单、画布宽度不变', async ({
  page,
}) => {
  const { restore } = await sketchOn(page, 'zz-e2e-w2-layout', { mount: 'state.desk.sync' })
  try {
    // Q7：进草图不自动展开对话条；占位写「让 AI 改这张草图…」
    await expect(dialogueBar(page)).toBeVisible()
    await expect(dialogueBar(page)).not.toHaveAttribute('data-open', '')
    await expect(dialogue(page).getByTestId('anchor-chip')).toContainText('当前张 同步适配器', { timeout: LOAD_BUDGET })
    await expect(input(page)).toHaveAttribute('placeholder', /让 AI 改这张草图/)
    // DL-72：草图里「改 / 问」合一，没有切换与徽标
    await expect(dialogue(page).getByTestId('mode-pick')).toHaveCount(0)
    // LY-26 修订（ADR-0092）：草图视图区一组〔图解 描述 核对 输入输出 矩阵〕，图解激活；「改动」在竖栏
    await expect(activeTab(page, 0)).toHaveAttribute('data-view-tab', 'explainer')
    await expect(views(page).locator('[data-group="1"] .tab')).toHaveCount(0)
    await expect(rail(page).locator('[data-rail="changes"]')).toBeVisible()
    await views(page).locator('[data-group="0"] .tab[data-view-tab="description"] .lbl').click()
    await expect(views(page).locator('[data-group="0"] .sk-panel')).toBeVisible()
    const canvas = (await page.locator('.canvas').boundingBox())!
    // 右键「编辑字段…」：在「描述」标签的草图面板里出表单，画布宽度不变
    await graphNode(page, 'state.desk.sync.writer').locator('.name').click({ button: 'right' })
    await page.getByRole('menuitem', { name: '编辑字段…' }).click()
    expect((await page.locator('.canvas').boundingBox())!.width).toBe(canvas.width)
    await expect(page.locator('[data-testid="sketch-module-form"]')).toBeVisible()
    // 选中框后锚点条带上框
    await expect(dialogue(page).getByTestId('anchor-chip')).toContainText('当前张 同步适配器 · ')
  } finally {
    await restore()
  }
})

// 第二十七轮 Q16（线 B 改写）：当前版本里 DeskState 撤了分层；改在草图里给 DeskState 声明两条多成员带（DESK_TWO_BANDS），合并、新增、改 ID、删除都在这张草图上；
// 新增与改 ID 的假 agent 剧本换成按新结构写的 desk-add（连同步适配器）、desk-rename（对话会话 → persist）
test('用例 2、5：合并一轮——改动晕与徽标、提议卡「按当前描述估」、撤回本轮复原、重做恢复；改动后页签各行，单击行居中、悬停行即统一悬停、撤回一项 ⌘Z 可反悔', async ({
  page,
}) => {
  // 四轮对话加一串页签操作：比单个用例的缺省 60s 长
  test.setTimeout(120_000)
  const { restore } = await sketchOn(page, 'zz-e2e-w2-merge', { strata: DESK_TWO_BANDS })
  try {
    const card = await round(page, '#merge 把 edit 与 browse 合并为编辑会话')
    await expect(graphNode(page, 'state.desk.session')).toBeVisible()
    await expect(graphNode(page, 'state.desk.edit')).toHaveCount(0)
    // DL-86：合并改了层的成员——当前版本里 DeskState 没有分层，夹具写进草图的两条带本身已是 #1「修改 DeskState：strata」，合并对分层的改动并进那一项；本轮提议卡只有合并（#2）
    await expect(card.getByTestId('proposal-number')).toHaveText([/^\s*#2\s*$/])
    await expect(card.getByTestId('proposal-impact')).toContainText('按当前描述估')
    await expect(card.getByTestId('proposal-impact')).toContainText(/直接改 \d+ 个模块/)
    // X56（ADR-0089）：画布上改动用晕与徽标（合并归「改」，原型 9 号）；号只在清单与提议卡里
    await expect(graphNode(page, 'state.desk.session').getByTestId('edit-badge')).toHaveText('改')
    // 撤回本轮 = 一步撤销；重做恢复
    await card.getByTestId('withdraw-round').click()
    await expect(graphNode(page, 'state.desk.edit')).toBeVisible()
    await expect(graphNode(page, 'state.desk.session')).toHaveCount(0)
    await expect(card.getByTestId('withdraw-round')).toHaveText('本轮已撤回')
    await page.locator('.info-bar').getByRole('button', { name: '重做' }).click()
    await expect(graphNode(page, 'state.desk.session')).toBeVisible()

    // 第二、三轮：新增运行派生、改 ID writer → persist；人再删一个（删除项）
    await round(page, '#desk-add 加一个运行派生')
    await round(page, '#desk-rename dialogue 改名')
    await graphNode(page, 'state.desk.sync').locator('.name').click({ button: 'right' })
    await page.getByRole('menuitem', { name: '删除' }).click()
    // 有连带删除的关系时二次确认（X7e）
    await page
      .getByRole('dialog', { name: /删除 state\.desk\.sync/ })
      .getByRole('button', { name: '删除' })
      .click()
    await expect(graphNode(page, 'state.desk.sync')).toHaveCount(0)
    const tab = await openChanges(page)
    // 合并、新增、改 ID、删除，加上分层一项（DL-86：改 ID 与删除也改了层的成员，与合并带来的同键并成一项）
    await expect(rows(page)).toHaveCount(5)
    // 重做得新号（#1 撤回后留空）：合并现在是 #2
    const merged = rows(page).filter({ hasText: '合并' })
    await expect(merged).toContainText('第 1 轮 · AI')
    await expect(tab.getByTestId('changes-six')).toContainText('合 1')
    // 单击行：画布选中并居中
    const added = rows(page).filter({ hasText: '新增' })
    await added.locator('.row').click()
    await expect.poll(() => query(page).get('sel')).toBe('m:state.desk.derived')
    // C3（ADR-0089）：悬停一行 = 统一悬停它的模块（画布上那个节点加悬停环），移开即消失；删除项本轮不上画布（2-5「不做」）
    await rows(page).filter({ hasText: '改 ID' }).hover()
    await expect(graphNode(page, 'state.desk.persist')).toHaveClass(/peek/)
    await input(page).hover()
    await expect(graphNode(page, 'state.desk.persist')).not.toHaveClass(/peek/)
    // 撤回一项（新增）：恢复到基线，别的项不动；⌘Z 反悔
    await added.getByTestId('withdraw-item').click()
    await expect(graphNode(page, 'state.desk.derived')).toHaveCount(0)
    await expect(graphNode(page, 'state.desk.session')).toBeVisible()
    await expect(graphNode(page, 'state.desk.persist')).toBeVisible()
    await expect(rows(page)).toHaveCount(4)
    await page.locator('.info-bar').getByRole('button', { name: '撤销' }).click()
    // X60：没指定层的新框在最下面的「未归层」带，可能在视口外（不为它重新适应，免得地图跳）——查在不在
    await expect(graphNode(page, 'state.desk.derived')).toHaveCount(1)
    // 页签的「撤回本轮」= 最近一轮（改 ID）——最近一步是人的删除与撤回，最近一轮的那一步不在栈顶，按快照恢复
    await tab.getByTestId('tab-withdraw-round').click()
    await expect(graphNode(page, 'state.desk.dialogue')).toBeVisible()
    await expect(graphNode(page, 'state.desk.persist')).toHaveCount(0)
  } finally {
    await restore()
  }
})

test('用例 3、DL-28：AI 回合中画布只读——信息条「AI 正在修改…」，拖框无效；说完后恢复', async ({ page }) => {
  // 第二十七轮：#slow-merge 合并的是挂载点下的 edit 与 browse——挂在 DeskState（缺省挂载点）；拖的是同步适配器那一个节点
  const { restore } = await sketchOn(page, 'zz-e2e-w2-busy')
  try {
    await expect(graphNode(page, 'state.desk.sync')).toBeVisible()
    const before = (await shown(page))['state.desk.sync']
    await say(page, '#slow-merge 慢慢合并')
    await expect(page.getByTestId('ai-editing')).toContainText('AI 正在修改')
    await expect(dialogue(page).getByTestId('msg-live')).toContainText('AI 正在处理')
    const b = (await graphNode(page, 'state.desk.sync').locator('.name').boundingBox())!
    await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2)
    await page.mouse.down()
    await page.mouse.move(b.x + b.width / 2 + 60, b.y + b.height / 2 + 30, { steps: 8 })
    await page.mouse.up()
    expect((await shown(page))['state.desk.sync']).toEqual(before)
    await expect(page.locator('.info-bar .dirty')).toHaveCount(0)
    // 说完：落成一轮，只读解除
    await expect(cards(page)).toHaveCount(1, { timeout: 20_000 })
    await expect(page.getByTestId('ai-editing')).toHaveCount(0)
    await expect(graphNode(page, 'state.desk.session')).toBeVisible()
  } finally {
    await restore()
  }
})

test('用例 6、DL-26：第 3 轮之后撤回第 1 轮——第 1 轮碰过的框回到开始前，第 2 轮的不动；第 3 轮也碰过同一个框时先列出并确认', async ({ page }) => {
  const { restore } = await sketchOn(page, 'zz-e2e-w2-earlier')
  try {
    const first = await round(page, '#merge 合并')
    // 第二十七轮：add 剧本连的是旧 ID（state.desk.loading），改用按新结构写的 desk-add（连同步适配器）
    await round(page, '#desk-add 加运行派生')
    await round(page, '#touch 写编辑会话的职责')
    await first.getByTestId('withdraw-round').click()
    const ask = page.getByRole('dialog', { name: /撤回第 1 轮/ })
    await expect(ask).toContainText('编辑会话')
    await ask.getByRole('button', { name: '取消' }).click()
    await expect(graphNode(page, 'state.desk.session')).toBeVisible()
    await first.getByTestId('withdraw-round').click()
    await page
      .getByRole('dialog', { name: /撤回第 1 轮/ })
      .getByRole('button', { name: '撤回' })
      .click()
    await expect(graphNode(page, 'state.desk.session')).toHaveCount(0)
    await expect(graphNode(page, 'state.desk.edit')).toBeVisible()
    await expect(graphNode(page, 'state.desk.browse')).toBeVisible()
    // X60：没指定层的新框在最下面的「未归层」带，可能在视口外（不为它重新适应，免得地图跳）——查在不在
    await expect(graphNode(page, 'state.desk.derived')).toHaveCount(1)
    await expect(first.getByTestId('withdraw-round')).toHaveText('本轮已撤回')
  } finally {
    await restore()
  }
})

test('用例 7：草图里贴白板照片——梳理卡旁「按这张图起草」一键变成一轮提议，可撤回', async ({ page }) => {
  const { restore } = await sketchOn(page, 'zz-e2e-w2-photo')
  try {
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64')
    await dialogue(page).getByTestId('dialogue-file').setInputFiles({ name: 'whiteboard.png', mimeType: 'image/png', buffer: png })
    await say(page, '#digest 这是白板')
    const digest = dialogue(page).getByTestId('digest')
    await expect(digest).toBeVisible({ timeout: 25_000 })
    await expect(digest.getByTestId('digest-photo')).toHaveCount(1)
    await digest.getByTestId('draft-from-digest').click()
    await expect(cards(page)).toHaveCount(1, { timeout: 25_000 })
    await expect(graphNode(page, 'state.desk.whiteboard')).toBeVisible()
    // 照片随设计落盘
    expect(fs.readdirSync(path.join(PROJECT, 'designs/zz-e2e-w2-photo/dialogue/photos')).length).toBeGreaterThan(0)
    await cards(page).first().getByTestId('withdraw-round').click()
    await expect(graphNode(page, 'state.desk.whiteboard')).toHaveCount(0)
  } finally {
    await restore()
  }
})

test('用例 8、X56、A11：刚复制的草图与浏览同一层位置逐个相同；AI 加一个没指定层的框——原有的框一个不动，新框在最下面的「未归层」', async ({ page }) => {
  // 两边都要等代码事实（草图的行借当前版本的依赖），再加一轮对话：比缺省 60s 长
  test.setTimeout(120_000)
  // 浏览：DeskState 那一层各节点的位置（画布内容坐标）
  await openDesk(page, '/p/h5p-arch-desk?level=state.desk')
  await expect(graphNode(page, 'state.desk.browse')).toBeVisible()
  // 浏览侧也要等代码事实到齐（data-facts="ready"）再取位置：到齐前按声明的交互排，之后按代码依赖重排（ADR-0090 §5）；再等两次读数一致
  await expect(page.locator('.canvas[data-facts="ready"]').first()).toBeAttached({ timeout: 60_000 })
  let model = await shown(page)
  await expect
    .poll(
      async () => {
        const now = await shown(page)
        const same = JSON.stringify(now) === JSON.stringify(model)
        model = now
        return same
      },
      { timeout: 30_000, intervals: [800] },
    )
    .toBe(true)
  const { restore } = await sketchOn(page, 'zz-e2e-w2-start')
  try {
    await expect.poll(async () => Object.keys(await shown(page)).length).toBe(Object.keys(model).length)
    // 草图的行借当前版本的代码依赖（Q3）：代码事实到齐前是一行，等到齐（同 sketch-canvas A1 的做法）
    await expect.poll(() => shown(page), { timeout: 60_000 }).toEqual(model)
    await round(page, '#desk-add 加运行派生（读描述）')
    await expect.poll(async () => (await shown(page))['state.desk.derived'] !== undefined, { timeout: 30_000 }).toBe(true)
    const after = await shown(page)
    // A11：未改动的模块带内次序不变——同一行的还在同一行、左右次序不变、行的上下次序不变（带间距可随新边变，ADR-0081 L28③）
    const rowsOf = (pos: Pos) => {
      const ys = [...new Set(Object.keys(model).map(id => pos[id].y))].sort((a, b) => a - b)
      return ys.map(y =>
        Object.keys(model)
          .filter(id => pos[id].y === y)
          .sort((a, b) => pos[a].x - pos[b].x),
      )
    }
    expect(rowsOf(after)).toEqual(rowsOf(model))
    // X60：没有代码的新框进「未归层」行，排在最下（第二十七轮 DeskState 撤了分层，行由依赖给出，新框没有代码依赖）
    expect(after['state.desk.derived']).toBeDefined()
    expect(after['state.desk.derived'].y).toBeGreaterThan(Math.max(...Object.values(model).map(p => p.y)))
  } finally {
    await restore()
  }
})

test('DL-72 改 / 问合一、DL-21：提问只回答不改图；AI 想挪已有的框——那一条不收、列进提议卡（DA-12），顶部标「未生效」；一张没落标「部分生效」（X29、X30）；存为设计说明——预览标签标「目标态 · 未实现」、设计面板有条目', async ({
  page,
}) => {
  const { restore } = await sketchOn(page, 'zz-e2e-w2-ask')
  try {
    // 草图里一律按「改」发、由 AI 按意图决定；假 agent 按 #normal 只回问答卡
    await say(page, '#normal 为什么这样分？')
    const answer = dialogue(page).getByTestId('answer-card')
    // 等 agent 一轮：与本文件其余各轮同口径（LOAD_BUDGET）
    await expect(answer).toBeVisible({ timeout: LOAD_BUDGET })
    await expect(cards(page)).toHaveCount(0)
    await expect(page.locator('.info-bar .dirty')).toHaveCount(0)
    // 存为设计说明
    await answer.getByTestId('save-note').click()
    // 存好后视图区上半打开预览标签（对话条仍在底部）
    await expect(dock(page).getByTestId('note-doc')).toBeVisible({ timeout: LOAD_BUDGET }) // 按需组件（NoteDoc）首次加载按负载预算
    await expect(dock(page).getByTestId('note-target')).toHaveText('目标态 · 未实现')
    const notes = fs.readdirSync(path.join(PROJECT, 'designs/zz-e2e-w2-ask/notes'))
    expect(notes).toHaveLength(1)
    expect(fs.readFileSync(path.join(PROJECT, 'designs/zz-e2e-w2-ask/notes', notes[0]), 'utf8')).toContain('目标态 · 未实现')
    await page.locator('.vue-flow__pane').click({ position: { x: 5, y: 5 } })
    await openSketchPanel(page)
    await expect(page.getByTestId('design-notes')).toContainText('为什么这样分')
    // 下指令：AI 想挪已有的框——那一条不收（这一块只有这一条，什么都不落），提议卡列出原因
    // LY-36：对话条常驻底部，不用切标签
    await say(page, '#move-boxes 挪一挪')
    await expect(cards(page)).toContainText('moveNode', { timeout: LOAD_BUDGET })
    await expect(dialogue(page).getByTestId('msg-error')).toHaveCount(0)
    await expect(page.locator('.info-bar .dirty')).toHaveCount(0)
    // X30、DA-24（第二十四轮 R9）：什么都没落——提议卡是「没落」卡，折叠行标「没落」
    const none = dialogue(page).getByTestId('msg-agent').last().getByTestId('proposal-card')
    await expect(none).toHaveAttribute('data-effect', 'none')
    await expect(none).toContainText('没落')
    await expect(dialogue(page).getByTestId('turn').last().getByTestId('turn-result')).toHaveText('没落')
    // X29（第二十八轮 1a O4 起按操作计）、DA-24：一条没落、其余照常——「部分生效」写进提议卡的类别行与「没落」分项，卡在回答之后；折叠行标「部分生效」
    const card = await round(page, '#sheet-fail 加一个框')
    const msg = dialogue(page).getByTestId('msg-agent').last()
    await expect(msg.getByTestId('proposal-card')).toHaveAttribute('data-effect', 'partial')
    await expect(msg.getByTestId('proposal-card')).toContainText('1 条没落')
    await expect(card.getByTestId('proposal-failed')).toContainText('「根」那张第')
    await expect(card.getByTestId('proposal-failed')).toContainText('rel.zz-not-there')
    await expect(dialogue(page).getByTestId('turn').last().getByTestId('turn-result')).toHaveText('部分生效')
    const order = await msg.evaluate(el => {
      const all = [...el.querySelectorAll('[data-testid="proposal-card"], [data-testid="answer-card"]')]
      return all.map(x => x.getAttribute('data-testid'))
    })
    expect(order).toEqual(['answer-card', 'proposal-card'])
    await expect(page.locator('.info-bar .dirty')).toHaveCount(1)
  } finally {
    await restore()
  }
})

test('收尾 S3（DL-51）：草图里 AI 改一轮、保存后真的重新加载——提议卡的结果随转录落盘，恢复后仍显示动了哪几号、牵动谁', async ({ page }) => {
  test.setTimeout(120_000)
  const design = 'zz-e2e-s3-reload'
  // sketch-editor2 之后编辑组声明了分层、会话降到状态规则：改挂未分层、带 session 的状态规则（#approval-add 连到 <挂载点>.session）
  const { restore, dir } = await sketchOn(page, design, { mount: 'state.transition' })
  try {
    const card = await round(page, '#approval-add 加一个认可')
    const numbers = await card.getByTestId('proposal-number').allInnerTexts()
    const impact = await card.getByTestId('proposal-impact').innerText()
    expect(numbers.length).toBeGreaterThan(0)
    await page.locator('.info-bar').getByRole('button', { name: '保存' }).click()
    await expect(page.locator('.info-bar .dirty')).toHaveCount(0, { timeout: LOAD_BUDGET })
    // 页面应用完改动块后补记的那一行已落盘
    const transcript = path.join(dir, 'dialogue/transcript.jsonl')
    await expect.poll(() => (fs.existsSync(transcript) ? fs.readFileSync(transcript, 'utf8') : ''), { timeout: LOAD_BUDGET }).toContain('"outcome"')
    await page.reload()
    await openDesk(page, `/p/h5p-arch-desk/d/${design}/sketch`)
    // LY-36：对话条收着时没有转录，展开看恢复的一轮
    await expandDialogue(page)
    const back = cards(page)
    await expect(back).toHaveCount(1, { timeout: LOAD_BUDGET })
    await expect(back.getByTestId('proposal-number')).toHaveText(numbers)
    await expect(back.getByTestId('proposal-impact')).toHaveText(impact)
    // 恢复的一轮只看：撤回看「改动」页签
    await expect(back.getByTestId('proposal-restored')).toBeVisible()
    await expect(back.getByTestId('withdraw-round')).toHaveCount(0)
    await expect(dialogue(page).getByTestId('restored-edit')).toHaveCount(0)
  } finally {
    await restore()
  }
})
