/**
 * 对话里的机制图（第二十一轮波 4 T4.0，DA-6，DL-40–DL-43）：假 agent 替身按「#名字」挑剧本（diagram / diagram-ask / diagram-bad）。
 * 草图里：说「画一张图讲拆分后怎么运作」→ 卡上一张图，单击图里的框画布选中，存为设计说明后预览里有图；不合格的图只出文字与拒绝原因。
 * 当前版本上：图里单击模块，画布选中（与图解同一机制），资料区不动。
 * 草图用例在本轮临时模型根目录的 h5p-arch-desk/（ADR-0077）designs/ 下建临时设计，结束后删掉并撤销指纹与拦截记录里的痕迹（同 sketch-dialogue.spec）。
 */
import { modelDir } from './modelRoot'
import fs from 'node:fs'
import path from 'node:path'
import { expect, test, type Page } from '@playwright/test'
import { LOAD_BUDGET, activeTab, dialogueBar, graphNode, openDesk, query, sketchOn } from './helpers'

const PROJECT = modelDir('h5p-arch-desk')

const dock = (page: Page) => page.locator('[data-region="views"]')
const dialogue = (page: Page) => dock(page).getByTestId('dialogue')
const input = (page: Page) => dialogue(page).getByRole('textbox', { name: '对话输入' })
async function say(page: Page, text: string) {
  await input(page).fill(text)
  await input(page).press('Enter')
}

test('DL-40–DL-43 草图里：画一张图讲拆分后怎么运作——卡上可见、单击图里的框画布选中、存为设计说明后预览里有图', async ({ page }) => {
  const design = 'zz-e2e-w4-diagram'
  const { restore } = await sketchOn(page, design)
  try {
    await say(page, '#diagram 画一张图讲拆分后怎么运作')
    const msg = dialogue(page).getByTestId('msg-agent')
    await expect(msg.getByTestId('answer-card')).toBeVisible({ timeout: LOAD_BUDGET })
    const fig = msg.getByTestId('diagram')
    await expect(fig).toBeVisible()
    // 说明后面跟着图解线的「存为图解 ›」（DL-83），所以按开头比
    await expect(fig.getByTestId('diagram-caption')).toHaveText(/^\s*拆分后：左边受理、右边落下，只经一条命令往来/)
    // 没有改动块：不出提议卡，草图不变
    await expect(dialogue(page).getByTestId('proposal-card')).toHaveCount(0)
    const frame = fig.frameLocator('iframe')
    const boxes = frame.locator('svg g[data-arch]')
    await expect(boxes).toHaveCount(2)
    const id = (await boxes.nth(1).getAttribute('data-arch'))!
    expect(id).toMatch(/^state\.desk\./)
    // 单击图里的框：当前张上那个框被选中，锚点条带上它；资料区不动
    await boxes.nth(1).locator('rect').click()
    await expect(graphNode(page, id).locator('.selected').first()).toBeAttached()
    await expect(dialogue(page).getByTestId('anchor-chip')).toContainText('当前张 DeskState · ')
    // LY-36（ADR-0092）：资料区（上半标签）不动，对话条仍展开着
    await expect(activeTab(page, 0)).toHaveAttribute('data-view-tab', 'explainer')
    await expect(dialogueBar(page)).toHaveAttribute('data-open', '')

    // 存为设计说明：图随文字写进 notes/，预览里有图
    await msg.getByTestId('save-note').click()
    const note = dock(page).getByTestId('note-doc')
    // 存好后要等重新加载带回设计说明清单：多 worker 并行时开发服务器读草图版本一次就要 5–7 s，按 agent 一轮的预算等（同 sketch-dialogue）
    await expect(note).toBeVisible({ timeout: 25_000 })
    await expect(note.getByTestId('diagram-caption')).toHaveText('拆分后：左边受理、右边落下，只经一条命令往来')
    await expect(note.getByTestId('diagram').frameLocator('iframe').locator('svg g[data-arch]')).toHaveCount(2)
    const files = fs.readdirSync(path.join(PROJECT, 'designs', design, 'notes'))
    expect(files).toHaveLength(1)
    const text = fs.readFileSync(path.join(PROJECT, 'designs', design, 'notes', files[0]), 'utf8')
    expect(text).toContain('```arch-diagram 拆分后：左边受理、右边落下，只经一条命令往来\n<svg')
    // 图块不是描述：不落 explainers/
    expect(fs.existsSync(path.join(PROJECT, 'designs', design, 'explainers'))).toBe(false)
  } finally {
    await restore()
  }
})

test('DL-41 不合格的图（脚本、外链）：只拒这一块，卡上只有文字与拒绝原因，原文可展开（DA-12）', async ({ page }) => {
  const { restore } = await sketchOn(page, 'zz-e2e-w4-diagram-bad')
  try {
    await say(page, '#diagram-bad 画一张图')
    const msg = dialogue(page).getByTestId('msg-agent')
    // 等 agent 一轮：负载下按 LOAD_BUDGET（与其余对话用例同口径）
    await expect(msg.getByTestId('answer-card')).toContainText('文字照常显示', { timeout: LOAD_BUDGET })
    const rejected = msg.getByTestId('diagram-rejected')
    await expect(rejected).toContainText('这张图没画出来')
    await expect(rejected).toContainText('<script>')
    await expect(rejected).toContainText('https://example.com/x.png')
    // DA-12：对不上的模块不再是拒绝的原因；原文可展开看
    await expect(rejected.locator('ul')).not.toContainText('no.such.module')
    await rejected.getByTestId('diagram-raw').locator('summary').click()
    await expect(rejected.getByTestId('diagram-raw')).toContainText('no.such.module')
    await expect(msg.getByTestId('diagram')).toHaveCount(0)
    await expect(msg.locator('iframe')).toHaveCount(0)
  } finally {
    await restore()
  }
})

test('DL-42 当前版本上：图里单击模块，画布选中（与图解同一机制），资料区不动', async ({ page }) => {
  await openDesk(page, '/p/h5p-arch-desk?sel=m:state')
  // LY-36（ADR-0092）：对话常驻底部（「讨论 ›」已删）——直接在对话条里问，开始输入即展开
  await say(page, '#diagram-ask 画一张图讲它怎么运作')
  const fig = dialogue(page).getByTestId('diagram')
  await expect(fig).toBeVisible()
  const frame = fig.frameLocator('iframe')
  await expect(frame.locator('g[data-arch="state"]')).toHaveCount(1)
  const child = frame.locator('g[data-arch]').nth(1)
  const id = (await child.getAttribute('data-arch'))!
  expect(id).toMatch(/^state\./)
  await child.locator('rect').click()
  await expect.poll(() => query(page).get('sel')).toBe(`m:${id}`)
  // LY-36：资料区（上半标签）不动，对话条仍展开着
  await expect(activeTab(page, 0)).toHaveAttribute('data-view-tab', 'explainer')
  await expect(dialogueBar(page)).toHaveAttribute('data-open', '')
})
