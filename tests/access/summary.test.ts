/** 命令 `arch summary`（MSU-5，契约「第三轮补充」S2）：只加载描述；没给 ID、项目不对、版本不支持是没算成；草图按约定新建 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { runSummary, summaryText } from '../../scripts/agent/summary'
import { GateError } from '../../scripts/agent/gate'
import { PILOT_FIXTURE } from '../pilot-fixture'

const pkg = path.resolve(import.meta.dirname, '../..')
const code = (f: () => unknown) => {
  try {
    f()
  } catch (e) {
    return e instanceof GateError ? e.code : String(e)
  }
  return null
}

describe('arch summary', () => {
  it('MSU-5：没给 ID、项目不存在、不支持的 --schema 都是没算成（2）', () => {
    expect(code(() => runSummary({ root: pkg, project: 'gix3', ids: [' ', ''] }))).toBe('usage')
    expect(code(() => runSummary({ root: pkg, project: 'no-such', ids: ['a'] }))).toBe('project')
    expect(code(() => runSummary({ root: pkg, project: 'gix3', ids: ['a'], schema: 2 }))).toBe('schema')
  })

  it.skipIf(!PILOT_FIXTURE)('MSU-5：文档头、描述提交、首页与逐模块摘要；找不到的列进 unknown（不算没算成）', () => {
    const doc = runSummary({ root: pkg, project: 'gix3', ids: ['flow', 'nope.module'], now: () => new Date('2026-11-25T00:00:00Z') })
    expect(doc).toMatchObject({ schemaVersion: 1, kind: 'arch.summary', project: 'gix3', generatedAt: '2026-11-25T00:00:00.000Z', home: '/#/p/gix3' })
    expect(doc.description.source).toBe('archdeck')
    expect(doc.modules[0]).toMatchObject({ id: 'flow', found: true, deepLink: '/#/p/gix3?sel=m:flow' })
    expect(doc.modules[0].name).toBeTruthy()
    expect(doc.unknown).toEqual(['nope.module'])
    expect(summaryText(doc)).toContain('nope.module：描述里没有')
  })

  it.skipIf(!PILOT_FIXTURE)('MSU-3：--sketch 读草图；读不到是没算成（sketch）', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'arch-summary-'))
    const file = path.join(dir, 's.yaml')
    fs.writeFileSync(file, 'sketch:\n  id: t-1\n  mount: flow\n  modules:\n    - { id: flow.zz-new, name: 新模块, summary: 做新的事 }\n')
    const doc = runSummary({ root: pkg, project: 'gix3', ids: ['flow.zz-new'], sketch: file, sketchShown: 's.yaml' })
    expect(doc.sketch?.id).toBe('t-1')
    expect(doc.modules[0]).toMatchObject({ planned: true, name: '新模块', summary: '做新的事', anchor: { id: 'flow' }, deepLink: '/#/p/gix3?sel=m:flow' })
    expect(code(() => runSummary({ root: pkg, project: 'gix3', ids: ['a'], sketch: path.join(dir, 'missing.yaml') }))).toBe('sketch')
    fs.rmSync(dir, { recursive: true, force: true })
  })
})
