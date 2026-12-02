/**
 * 第二十九轮 ui-principle：原则端点的路由桩（临时——data 线的端点接上后改读冻结夹具里的 principles/）。
 * 只拦 `api/principles`、`api/conclusion`、`api/trace`、`api/history`、`api/principles/diff`、`api/anchors`、`api/anchors/locate`。
 */
import fs from 'node:fs'
import path from 'node:path'
import type { Page, Route } from '@playwright/test'

const FIX = path.resolve(import.meta.dirname, '../tests/fixtures/principles/h5p-arch-desk.json')

export async function stubPrinciples(page: Page) {
  const s = JSON.parse(fs.readFileSync(FIX, 'utf8'))
  const json = (route: Route, body: unknown) =>
    body == null
      ? route.fulfill({ status: 404, contentType: 'application/json', body: '{"error":"not found"}' })
      : route.fulfill({ contentType: 'application/json', body: JSON.stringify(body) })
  await page.route(/\/api\/(principles|conclusion|trace|history|anchors)(\/[a-z]+)?\?/, route => {
    const u = new URL(route.request().url())
    const q = u.searchParams
    const p = u.pathname.replace(/^.*\/api\//, '')
    if (p === 'principles') return json(route, s.principles)
    if (p === 'principles/diff') return json(route, s.diff[q.get('base') ?? ''] ?? Object.values(s.diff)[0])
    if (p === 'conclusion') return json(route, s.conclusion[q.get('id') ?? ''])
    if (p === 'trace')
      return json(
        route,
        s.trace[`${q.get('dir')}:${q.get('anchor')}`] ??
          (q.get('dir') === 'up'
            ? { anchor: q.get('anchor'), paths: [], unrooted: true }
            : { anchor: q.get('anchor'), conclusions: [], landings: [], modules: [] }),
      )
    if (p === 'history') {
      const theme = q.get('theme')
      const evs = s.history['*'].events.filter((e: { themes: string[] }) => !theme || e.themes.includes(theme))
      return json(route, { events: evs })
    }
    if (p === 'anchors') {
      const doc = q.get('doc')
      return json(route, { ...s.anchors, anchors: s.anchors.anchors.filter((a: { anchor: string }) => !doc || a.anchor.startsWith(`sd:${doc}`)) })
    }
    if (p === 'anchors/locate') return json(route, s.locate[q.get('anchor') ?? ''])
    return route.continue()
  })
}
