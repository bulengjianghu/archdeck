// @vitest-environment jsdom
/**
 * 1-7「向上」记号的态（裁决 40，ADR-0087）：沿用 K22——线朝上、又不是控制反转的交互才加「向上」；主张态与对照态标，事实态不标；
 * 控制反转（通知、流或写了 via）的向上线照样朝上画、不加记号。架构台自己的描述里没有实例（26 新发现 5），用构造的夹具：
 * 内核层（下）对界面层（上）一条没写机制的查询（该标）、一条通知（不标）。
 */
import { describe, expect, it } from 'vitest'
import { MODEL, openDesk, sceneOf, settle } from './bundleDesk'

const UP = MODEL.replace(
  '  - { id: rel.gap, from: core.log, to: core.util, type: commands }',
  [
    '  - { id: rel.gap, from: core.log, to: core.util, type: commands }',
    '  - { id: rel.up, from: core.api, to: ui.store, type: queries, description: 没写机制的向上查询 }',
    '  - { id: rel.inv, from: core.impl, to: ui.view, type: notifies, description: 通知是控制反转 }',
  ].join('\n'),
)

const labelsOn = (s: Awaited<ReturnType<typeof sceneOf>>['scene'], rel: string) =>
  s.edges.filter(e => e.data.edge.relationIds.includes(rel) && !e.data.temp).map(e => e.data.label)

describe('「向上」记号的态（裁决 40）', () => {
  it('主张态与对照态：没写机制的向上查询标「向上」，通知（控制反转）不标；事实态不标', async () => {
    const desk = await openDesk('/', undefined, UP)
    const up = desk.facts.upward.value
    expect(up.find(u => u.relations.includes('rel.up'))?.inversion).toBe(false)
    expect(up.find(u => u.relations.includes('rel.inv'))?.inversion ?? true).toBe(true)
    const upward = new Map(up.filter(u => !u.inversion).map(u => [u.edge, u.relations] as const))
    const claim = (await sceneOf(desk, {}, { upward })).scene
    // 根层带到带每个方向一束（原型 1 号）：内核 → 界面合成一束，两条里只有没写机制的查询算向上——「向上 1」
    expect(labelsOn(claim, 'rel.up').join(' ')).toMatch(/向上 1\b/)
    expect(labelsOn(claim, 'rel.inv').join(' ')).not.toMatch(/向上 2|向上(?! 1)/)
    desk.setLens('contrast')
    await settle(desk)
    const contrast = (await sceneOf(desk, {}, { upward })).scene
    const tones = contrast.edges.filter(e => e.data.edge.relationIds.includes('rel.up')).flatMap(e => e.data.tones ?? [])
    expect(tones.some(t => t.tone === 'up' && t.text.startsWith('向上'))).toBe(true)
    desk.setLens('fact')
    await settle(desk)
    // 事实态只画依赖：没有交互线，也就没有「向上」记号（GraphCanvas 不给 upward）
    const fact = (await sceneOf(desk, {}, { upward: null })).scene
    expect(fact.edges.every(e => e.type !== 'route' || e.data.temp)).toBe(true)
    expect(fact.edges.some(e => (e.data.label ?? '').includes('向上') && e.type === 'route')).toBe(false)
  })
})
