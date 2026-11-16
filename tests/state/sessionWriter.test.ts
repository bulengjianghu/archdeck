/**
 * X45：编辑会话只在写入口赋值——编辑操作（state/desk/edit/commands/）是 EditSession 唯一的赋值处；
 * 草图写回同步只交还写入结果、不给会话赋值；写后的会话由编辑会话规则（afterSave、markStale）算出。
 */
import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { loadModel, seedFromBaseline, type SketchDef } from '../../src/model'
import { NO_WRITER } from '../../src/state/sync/writer'
import type { ModelWriter } from '../../src/state/desk/ports'
import { createSaveSync } from '../../src/state/desk/edit/save'
import { holdSession } from '../../src/state/desk/edit/commands/commands'
import { afterSave, apply, begin, isDirty, markStale, type ReadSketch } from '../../src/state/transition/session'

const SYSTEM = { path: 'system.yaml', text: 'system: { id: sys, name: S }' }
const BASE = {
  path: 'modules.yaml',
  text: `modules:
  - id: core
    name: Core
    kind: layer
    order: 1
    children:
      - id: core.a
        name: A
        children:
          - { id: core.a.x, name: X }
`,
}
const baseline = loadModel([SYSTEM, BASE]).index
const SEED = seedFromBaseline('core.a', baseline, { id: 'd' })
const ctx = { design: 'd', persistent: [], baseline }
const target = { kind: 'design' as const, design: 'd' }
const read = (def: SketchDef = SEED, hash = 'h0'): Record<string, ReadSketch> => ({ [def.mount]: { file: `sketches/${def.mount}.yaml`, hash, def } })
const edited = () => {
  const r = apply(begin(target, 'd', read()), { op: 'edit', sketch: 'core.a', edit: { op: 'updateModule', id: 'core.a.x', patch: { name: 'X2' } } }, ctx)
  if (!r.ok) throw new Error(r.reason)
  return r.session
}

/** src/ 下的 .ts / .vue（递归） */
function sources(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap(e => {
    const p = path.join(dir, e.name)
    return e.isDirectory() ? sources(p) : /\.(ts|vue)$/.test(e.name) ? [p] : []
  })
}

describe('X45：编辑会话只在写入口赋值', () => {
  const root = path.resolve(__dirname, '../../src')
  const commandsDir = path.join(root, 'state/desk/edit/commands') + path.sep

  it('给会话赋值（session.value = / held.ref.value =）只出现在编辑操作的文件里', () => {
    const assigns = /\b(session|ref)\.value\s*=(?!=)/
    const hits = sources(root).flatMap(f =>
      fs
        .readFileSync(f, 'utf8')
        .split('\n')
        .flatMap((line, i) => (assigns.test(line) && /session/.test(line) ? [`${path.relative(root, f)}:${i + 1}`] : [])),
    )
    expect(hits.length).toBeGreaterThan(0)
    expect(hits.filter(h => !path.join(root, h).startsWith(commandsDir))).toEqual([])
  })

  it('持有处只把可写的 ref 交给编辑操作：别处拿到的 view 与 ref 同一个值', () => {
    const held = holdSession()
    const s = begin(target, 'd', read())
    held.ref.value = s
    expect(held.view.value).toBe(s)
  })

  it('草图写回只交还结果，不改交给它的会话', async () => {
    const writer: ModelWriter = {
      ...NO_WRITER,
      saveDesignSketches: async input => ({
        ok: true,
        files: input.sketches.map(w => ({ mount: w.mount, file: `x/${w.mount}.yaml`, hash: 'h1' })),
        removed: [],
        dropped: [],
      }),
    }
    const sync = createSaveSync(writer, () => baseline)
    const s = edited()
    const snapshot = JSON.stringify(s)
    const r = await sync.save(s)
    expect(r.outcome.ok).toBe(true)
    expect(r.written?.hashes['core.a']).toEqual({ file: 'sketches/core.a.yaml', hash: 'h1' })
    expect(JSON.stringify(s)).toBe(snapshot)
    expect(sync.saving.value).toBe(false)
  })

  it('冲突时写回只报出冲突，会话由编辑会话规则 markStale 标为已过时', async () => {
    const writer: ModelWriter = { ...NO_WRITER, saveDesignSketches: async () => ({ ok: false, error: '指纹不符', conflict: true }) }
    const s = edited()
    const r = await createSaveSync(writer, () => baseline).save(s)
    expect(r.outcome).toMatchObject({ ok: false, conflict: true })
    expect(r.written).toBeUndefined()
    expect(s.stale).toBe(false)
    expect(markStale(s).stale).toBe(true)
  })

  it('afterSave：保存的就是此刻的会话 → 接上新指纹、不再脏；保存期间又改过 → 只接上新读取，之后的改动仍脏', () => {
    const s = edited()
    const sent = { 'core.a': s.doc.sketches['core.a'] }
    const hashes = { 'core.a': { file: 'sketches/core.a.yaml', hash: 'h1' } }
    const same = afterSave(s, s, sent, hashes)
    expect(same.read['core.a'].hash).toBe('h1')
    expect(isDirty(same, baseline)).toBe(false)
    const later = apply(s, { op: 'edit', sketch: 'core.a', edit: { op: 'updateModule', id: 'core.a.x', patch: { name: 'X3' } } }, ctx)
    if (!later.ok) throw new Error(later.reason)
    const merged = afterSave(later.session, s, sent, hashes)
    expect(merged.read['core.a'].hash).toBe('h1')
    expect(merged.doc.sketches).toBe(later.session.doc.sketches)
    expect(isDirty(merged, baseline)).toBe(true)
  })
})
