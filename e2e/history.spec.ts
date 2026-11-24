/**
 * 融合 W4 A6：视图区「履历」标签（契约 X7 §7.4）——选中模块后，把模块子树的文件交给 GIX 查改过它们的任务，
 * 每条列任务号、标题、状态、当时的约定摘要、偏离数，链到 GIX；没设 GIX_URL 时只写「GIX 没接上」。
 * 不起 GIX：接通的情形用 page.route 拦下同源的 /api/gix/*（开发服务器的转发口），给固定的回执。读冻结快照（L54）。
 */
import { expect, test, type Page } from '@playwright/test'
import { openDesk, views } from './helpers'

const historyTab = (page: Page) => views(page).locator('.tab[data-view-tab="history"]')
const history = (page: Page) => views(page).locator('[data-testid="history-doc"]')

async function openHistory(page: Page) {
  await historyTab(page).click()
  await expect(history(page)).toBeVisible()
}

const TASKS = {
  schemaVersion: 1,
  kind: 'arch.history',
  truncated: false,
  tasks: [
    {
      task: 'arch#104',
      title: '浏览加上履历',
      state: 'merged',
      mergedAt: '2026-11-24T08:00:00Z',
      matched: ['src/state/desk/browse/files.ts'],
      contract: { goal: '选中模块能看到改过它的任务', done: ['履历标签列出任务', '没接上时说清楚'], items: 4 },
      deviations: { count: 2, structural: 1 },
      url: 'http://gix.test/t/arch%23104',
    },
    {
      task: 'arch#99',
      title: '对照态的线',
      state: 'open',
      updatedAt: '2026-11-20T08:00:00Z',
      matched: ['src/state/desk/browse/projection.ts'],
      contract: null,
      deviations: { count: 0, structural: 0 },
      url: 'http://gix.test/t/arch%2399',
      created_via: 'post_merge',
    },
  ],
}

test('A6 没设 GIX_URL：履历标签写「GIX 没接上」，不发履历请求', async ({ page }) => {
  const asked: string[] = []
  page.on('request', r => {
    if (r.url().includes('/api/gix/history')) asked.push(r.url())
  })
  await openDesk(page, '/p/h5p-arch-desk?level=state.desk&sel=m:state.desk.browse')
  await openHistory(page)
  await expect(history(page).locator('[data-testid="history-unconnected"]')).toContainText('GIX 没接上')
  expect(asked).toEqual([])
})

test('A6 接通：选中模块 → 按它的文件查（项目换成 GIX 项目 key）→ 列任务、约定摘要、偏离数，链到 GIX', async ({ page }) => {
  let query: URLSearchParams | null = null
  await page.route('**/api/gix/status', r =>
    r.fulfill({ json: { schemaVersion: 1, connected: true, url: 'http://gix.test', projects: { 'h5p-arch-desk': 'arch' } } }),
  )
  await page.route('**/api/gix/history?**', r => {
    query = new URL(r.request().url()).searchParams
    return r.fulfill({ json: TASKS })
  })
  await openDesk(page, '/p/h5p-arch-desk?level=state.desk&sel=m:state.desk.browse')
  await openHistory(page)
  const tasks = history(page).locator('[data-testid="history-task"]')
  await expect(tasks).toHaveCount(2)
  expect(query!.get('project')).toBe('arch')
  // 路径是「浏览」子树的文件（源码根相对）
  expect(query!.get('paths')!.split(',')).toContain('src/state/desk/browse/files.ts')
  expect(query!.get('limit')).toBe('50')
  const first = tasks.first()
  await expect(first.locator('.id')).toHaveText('arch#104')
  await expect(first.locator('.id')).toHaveAttribute('href', 'http://gix.test/t/arch%23104')
  await expect(first.locator('.id')).toHaveAttribute('target', '_blank')
  await expect(first.locator('[data-testid="history-contract"]')).toContainText('约定：选中模块能看到改过它的任务')
  await expect(first.locator('[data-testid="history-deviations"]')).toHaveText('偏离 2 处（结构 1）')
  await expect(tasks.nth(1).locator('[data-testid="history-deviations"]')).toHaveText('无偏离')
  // E-8：合入后自建的任务带标签，其余没有
  await expect(tasks.nth(1).locator('[data-testid="history-via"]')).toHaveText('合入后自建')
  await expect(first.locator('[data-testid="history-via"]')).toHaveCount(0)
  await expect(history(page).locator('[data-testid="history-head"]')).toContainText('改过这个模块的任务 2 件')
})

test('A6 主语跟着选中走：换选另一个模块重新查；GIX 回错时写「取不到履历」', async ({ page }) => {
  const asked: string[] = []
  await page.route('**/api/gix/status', r => r.fulfill({ json: { schemaVersion: 1, connected: true, url: 'http://gix.test', projects: {} } }))
  await page.route('**/api/gix/history?**', r => {
    asked.push(new URL(r.request().url()).searchParams.get('paths') ?? '')
    return asked.length === 1 ? r.fulfill({ json: TASKS }) : r.fulfill({ status: 502, json: { error: { code: 'gix', message: 'GIX 不可达' } } })
  })
  await openDesk(page, '/p/h5p-arch-desk?level=state.desk&sel=m:state.desk.browse')
  await openHistory(page)
  await expect(history(page).locator('[data-testid="history-task"]')).toHaveCount(2)
  await openDesk(page, '/p/h5p-arch-desk?level=state.desk&sel=m:state.desk.sync')
  await openHistory(page)
  await expect(history(page).locator('[data-testid="history-error"]')).toContainText('取不到履历：GIX 不可达')
  expect(asked).toHaveLength(2)
  expect(asked[0]).not.toEqual(asked[1])
})
