import { describe, expect, it } from 'vitest'
import { taskLanding, type ChangeItem } from '@/model'
import type { SketchChange } from '@/model/intent/check'

const item = (parts: SketchChange[]): ChangeItem => ({
  key: `${parts[0].kind}:${parts[0].entity}:${parts[0].id}`,
  kind: parts[0].kind,
  entity: parts[0].entity,
  id: parts[0].id,
  mount: 'm',
  summary: parts[0].message,
  modules: [],
  relations: [],
  removed: [],
  parts,
})

describe('DL-85 任务单行的落点', () => {
  it('结构差别（移动模块、新关系）落在 code，并带关系的代码证据', () => {
    const facts = { relations: new Map([['r1', 'confirmed' as const]]) }
    const l = taskLanding(
      item([
        { kind: 'moved', entity: 'module', id: 'a.b', name: 'B', from: ['b'], message: '移动 B' },
        { kind: 'added', entity: 'relation', id: 'r1', name: 'A → B', message: '新增关系' },
      ]),
      { sketches: { m: { id: 'd', mount: 'm', relations: [{ id: 'r1', from: 'a', to: 'a.b', type: 'calls' }] } }, facts },
    )
    expect(l.landing).toBe('code')
    expect(l.evidence.map(e => e.relation)).toEqual(['r1'])
    expect(l.manual.some(m => m.includes('需要人看或测试证明') || m.includes('人看'))).toBe(true)
  })

  it('只改文字字段落在 describe', () => {
    const l = taskLanding(item([{ kind: 'changed', entity: 'module', id: 'a', name: 'A', fields: ['responsibility', 'abstraction'], message: '修改 A' }]), { sketches: {} })
    expect(l.landing).toBe('describe')
    expect(l.evidence).toEqual([])
  })

  it('分层与角色落在 owner，写明人拥有的文件', () => {
    const l = taskLanding(item([{ kind: 'changed', entity: 'module', id: 'a', name: 'A', fields: ['strata', 'role'], message: '修改 A 的分层' }]), { sketches: {} })
    expect(l.landing).toBe('owner')
    expect(l.owner.map(o => o.file).sort()).toEqual(['intent/roles.yaml', 'intent/strata.yaml'])
  })
})
