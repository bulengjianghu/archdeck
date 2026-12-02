import { describe, expect, it } from 'vitest'
import { ARCHIVE_LINT_SCOPE, applyPromotion, archiveLintIssues, archivePreviewText, lintCount, lintDelta, lintLine, promotionPatch, type SketchDef } from '@/model'

const persistent: SketchDef = {
  id: 'skeleton',
  mount: 'root',
  lifetime: 'persistent',
  abstraction: '骨架的原则',
  modules: [
    {
      id: 'a',
      name: 'A',
      responsibility: 'A 的职责',
      codeRefs: ['src/a/**'],
      children: [{ id: 'a.x', name: 'X', responsibility: 'X 的职责', codeRefs: ['src/a/x.ts'] }],
    },
    { id: 'old', name: '旧名', responsibility: '旧的职责', includes: ['甲'] },
    { id: 'gone', name: '删掉的', responsibility: '不该留下' },
  ],
  relations: [{ id: 'r1', from: 'a', to: 'old', type: 'calls', description: '说明' } as never],
}

const design: SketchDef = {
  id: 'd',
  mount: 'root',
  lifetime: 'until-implemented',
  supersedes: 'skeleton',
  modules: [
    { id: 'a', name: 'A2', kind: 'subsystem' },
    { id: 'renamed', name: '新名', from: ['old'] } as never,
    { id: 'fresh', name: '新的' },
  ],
  relations: [{ id: 'r1', from: 'a', to: 'renamed', type: 'calls' } as never],
}

describe('X48 晋升合并', () => {
  const patch = promotionPatch(design, persistent, 'skeleton')
  const out = applyPromotion({ sketch: design }, patch).sketch
  const mod = (id: string) => out.modules!.find(m => m.id === id)!

  it('草图写了的覆盖，没写的按 ID 保留（职责、代码落点、子树）', () => {
    expect(mod('a').name).toBe('A2')
    expect(mod('a').kind).toBe('subsystem')
    expect(mod('a').responsibility).toBe('A 的职责')
    expect(mod('a').codeRefs).toEqual(['src/a/**'])
    expect(mod('a').children?.[0].codeRefs).toEqual(['src/a/x.ts'])
  })

  it('改 ID 的按血缘对上，血缘 from 去掉', () => {
    expect(mod('renamed').responsibility).toBe('旧的职责')
    expect(mod('renamed').includes).toEqual(['甲'])
    expect((mod('renamed') as unknown as { from?: unknown }).from).toBeUndefined()
    expect(patch.matched).toMatchObject({ a: 'a', renamed: 'old' })
  })

  it('持久草图有、草图结构里没有的模块不保留；新模块照草图', () => {
    expect(out.modules!.map(m => m.id)).toEqual(['a', 'renamed', 'fresh'])
    expect(mod('fresh').responsibility).toBeUndefined()
  })

  it('关系按 ID 补字段，张级字段保留，元数据改成持久草图', () => {
    expect((out.relations![0] as { description?: string }).description).toBe('说明')
    expect(out.abstraction).toBe('骨架的原则')
    expect(out.id).toBe('skeleton')
    expect(out.lifetime).toBe('persistent')
    expect(out.supersedes).toBeUndefined()
  })

  it('没有持久草图时只改元数据', () => {
    const p = promotionPatch(design, null, 'skeleton')
    expect(p.fill).toEqual([])
    expect(p.set.map(s => s.path.join('.'))).toEqual(['sketch.id', 'sketch.lifetime'])
  })
})

describe('X49 归档前后的 lint 对比', () => {
  const before = lintCount([
    { severity: 'warning', code: 'a' },
    { severity: 'info', code: 'b' },
  ])
  it('info 不计；提醒增加即 grew，列出增加的代码', () => {
    const after = lintCount([
      { severity: 'warning', code: 'a' },
      { severity: 'warning', code: 'source.unowned' },
      { severity: 'warning', code: 'source.unowned' },
    ])
    const d = lintDelta(before, after)
    expect(before).toEqual({ errors: 0, warnings: 1, byCode: { a: 1 } })
    expect(d.grew).toBe(true)
    expect(d.increased).toEqual([{ code: 'source.unowned', before: 0, after: 2 }])
    expect(lintLine(d)).toContain('source.unowned 0→2')
  })
  it('不变或减少不标', () => {
    expect(lintDelta(before, lintCount([])).grew).toBe(false)
  })
  it('验收 #3：口径写明「当前版本」，预览文字带与 lint_model 的差别；没有原则目录时原样计', () => {
    const issues = [{ severity: 'error' as const, code: 'x', message: '' }]
    expect(archiveLintIssues({ principles: undefined }, issues)).toEqual(issues)
    const d = lintDelta(before, before)
    expect(lintLine(d)).toMatch(/^lint:model（当前版本）归档前/)
    const text = archivePreviewText({ status: 'accepted', gates: { gates: [], first: undefined } as never, gap: { recorded: false } as never, covered: [], promotes: [], lint: d })
    expect(text).toContain(ARCHIVE_LINT_SCOPE)
    expect(ARCHIVE_LINT_SCOPE).toMatch(/lint_model 另含设计各轮、草图版本、人拥有文件指纹/)
  })
})
