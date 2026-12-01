/**
 * 第二十八轮 L-UI 新规则的视图状态层（议）：决定记录的人话行（DR-20–DR-22）、own / baseline 认可的等价命令与 expect（PO-21、PO-8）、
 * 重讲一个模块的四态（EX-30）、重讲用对话框里写的话作讲法要求（EX-31）。
 */
import { describe, expect, it } from 'vitest'
import { createDecisions, decisionRow, sortDecisions, whenOf, DECISION_ACTION_LABEL } from '../../src/state/desk/browse/decisions'
import { equivalentCommand, ownExpect, createGovernanceConfirm } from '../../src/state/desk/browse/governanceConfirm'
import { answerCopyRef, renarrateView, createDialogue, NO_AGENT, type DialogueEntry } from '../../src/state/desk/dialogue'
import { NO_WRITER } from '../../src/state/sync/writer'
import type { DecisionRecord } from '../../src/state/useDeskState'
import { shallowRef } from 'vue'

const rec = (over: Partial<DecisionRecord>): DecisionRecord => ({
  id: 'D-1',
  at: '2026-12-01T07:27:00Z',
  actor: { kind: 'human', via: 'ui' },
  action: 'design.accept',
  result: { outcome: 'applied', summary: '状态 起草中 → 已认可' },
  ...over,
})

describe('DR-20–DR-22（议）：决定记录的一行', () => {
  it('动作写人话（不认识的原样）；人在界面写「你」，智能体写名字或「智能体」；新的在前', () => {
    expect(decisionRow(rec({ reason: '草图与方案对齐' }))).toMatchObject({ label: '设计认可', who: '你', reason: '草图与方案对齐', byHuman: true })
    expect(decisionRow(rec({ action: 'design.withdraw', actor: { kind: 'agent', via: 'cli', name: 'claude' }, said: '改一下' }))).toMatchObject({
      label: '回到起草',
      who: 'claude',
      said: '改一下',
      byHuman: false,
    })
    expect(decisionRow(rec({ action: 'x.future' })).label).toBe('x.future')
    expect(Object.keys(DECISION_ACTION_LABEL)).toHaveLength(22)
    expect(whenOf('坏的')).toBe('坏的')
    expect(whenOf('2026-12-01T07:27:00Z')).toMatch(/^12-01 \d\d:27$/)
    const a = rec({ id: 'D-a', at: '2026-12-01T01:00:00Z' })
    const b = rec({ id: 'D-b', at: '2026-12-01T02:00:00Z' })
    expect(sortDecisions([a, b]).map(r => r.id)).toEqual(['D-b', 'D-a'])
  })
  it('「设计认可」那一条取最近一次；之后回到起草（落了）就没有', async () => {
    const records = [rec({ id: 'D-1', at: '2026-12-01T01:00:00Z' })]
    const d = createDecisions({ writer: { ...NO_WRITER, decisions: async () => ({ ok: true, records, warnings: [] }) }, design: 'x' })
    await d.refresh()
    expect(d.accepted.value?.id).toBe('D-1')
    records.push(rec({ id: 'D-2', at: '2026-12-01T02:00:00Z', action: 'design.withdraw', actor: { kind: 'agent', via: 'mcp' } }))
    await d.refresh()
    expect(d.accepted.value).toBeNull()
  })
})

describe('PO-21（议）、PO-8：own / baseline 的认可', () => {
  it('等价命令与人在终端跑的同一条；own 的 expect 是预览时的指纹（已删为 null）', () => {
    expect(equivalentCommand('own', ['rules.yaml', 'intent/skeleton.yaml'])).toBe('npm run arch -- own --files rules.yaml intent/skeleton.yaml')
    expect(equivalentCommand('own', [])).toBe('npm run arch -- own')
    expect(equivalentCommand('baseline', [])).toBe('npm run arch -- baseline')
    expect(
      ownExpect({
        files: [
          { path: 'a', sha1: 'h' },
          { path: 'b', sha1: null },
        ],
      }),
    ).toEqual({ a: 'h', b: null })
  })
  it('只在当前版本（PO-20，议）：不是当前版本时 open 什么都不做', async () => {
    const g = createGovernanceConfirm({ writer: NO_WRITER, enabled: false })
    await g.open('own')
    expect(g.state.value).toBeNull()
  })
  it('baseline：确认带预览时的 token；没落（fingerprint）写「重新查看」的原因', async () => {
    const sent: unknown[] = []
    const g = createGovernanceConfirm({
      enabled: true,
      writer: {
        ...NO_WRITER,
        baselinePreview: async () => ({ ok: true, preview: { violations: 3, cycles: { modules: 1, files: 2 }, token: 'tok' } }),
        baseline: async b => (sent.push(b), { ok: false, error: 'x', rejected: [{ op: 0, kind: 'baseline', code: 'fingerprint', message: 'x' }] }),
      },
    })
    await g.open('baseline')
    await g.confirm('  ')
    expect(sent).toEqual([{ expect: { token: 'tok' } }])
    expect(g.state.value?.result).toEqual({ ok: false, stale: true, text: '文件在你打开确认后又改过，请重新查看再认可' })
  })
})

describe('EX-30、EX-31（议）：单个模块的重讲', () => {
  const user = (module: string, mode: 'ask' | 'renarrate'): DialogueEntry => ({
    id: 'u',
    role: 'user',
    anchor: { kind: 'module', module },
    input: { text: 't', mode, images: [] },
  })
  const agent = (outcome: unknown): DialogueEntry =>
    ({ id: 'a', role: 'agent', anchor: { kind: 'none' }, turn: 't', text: '', blocks: [], outcome }) as unknown as DialogueEntry
  it('四态：讲解中、已更新、没通过检查（带原因）、平时', () => {
    expect(renarrateView([user('m', 'renarrate')], { status: 'running', turn: 't', mode: 'renarrate' }, 'm')).toEqual({ state: 'running' })
    expect(renarrateView([user('m', 'renarrate'), agent({ applied: true, path: 'p', notes: [] })], { status: 'idle' }, 'm')).toEqual({ state: 'applied' })
    expect(renarrateView([user('m', 'renarrate'), agent({ applied: false, reasons: ['缺为什么'] })], { status: 'idle' }, 'm')).toEqual({
      state: 'rejected',
      reasons: ['缺为什么'],
    })
    // 别的模块、问答、出错都不算
    expect(renarrateView([user('n', 'renarrate'), agent({ applied: true, path: 'p', notes: [] })], { status: 'idle' }, 'm')).toEqual({ state: 'idle' })
    expect(renarrateView([user('m', 'ask')], { status: 'running', turn: 't', mode: 'ask' }, 'm')).toEqual({ state: 'idle' })
  })
  it('「重新讲 ›」锚到这个模块、按重讲发；对话框里写了话就用它作讲法要求，发出即清空', async () => {
    const sent: { mode: string; text: string; anchor: unknown }[] = []
    const d = createDialogue({
      project: 'p',
      index: shallowRef(null),
      selection: shallowRef(null),
      step: shallowRef(null),
      perspective: shallowRef('sketch'),
      transport: { ...NO_AGENT, turn: async (_p: string, b: unknown) => (sent.push(b as never), { ok: true }) },
      openTab: () => {},
    } as never)
    d.dispatch({ type: 'setDraft', text: '把箭头方向改过来' })
    d.renarrate('m')
    await Promise.resolve()
    await Promise.resolve()
    expect(sent[0]).toMatchObject({ mode: 'renarrate', text: '把箭头方向改过来', anchor: { kind: 'module', module: 'm' } })
    expect(d.state.value.draft).toBe('')
  })
})

describe('PO-25（议）：问答的复制引用', () => {
  const nameOf = (kind: 'm' | 'r', id: string) => (kind === 'm' ? `模块${id}` : `关系${id}`)
  it('设计里锚点带 @design:（EV-7）；引用去重、关系用 r:；没有引用时用这一问的主语', () => {
    const text = answerCopyRef({
      project: 'mwp',
      context: { kind: 'design', design: 'mp103' },
      question: '  门控 放哪层？ ',
      parts: [
        {
          text: '放管线层。因为…',
          cites: [
            { module: 'a', field: 'responsibility' },
            { module: 'a', field: 'summary' },
            { module: 'a', field: 'relation', relation: 'rel.x' },
          ],
        },
      ],
      anchor: { kind: 'none' },
      nameOf,
    })
    expect(text.split('\n')).toEqual([
      '架构台 mwp · 问一问：「门控 放哪层？」 → 放管线层。',
      '依据：',
      "- 模块a（m:a@design:mp103）· arch evidence 'm:a@design:mp103'",
      "- 关系rel.x（r:rel.x@design:mp103）· arch evidence 'r:rel.x@design:mp103'",
    ])
    const bare = answerCopyRef({ project: 'p', context: null, question: 'q', parts: [{ text: '答' }], anchor: { kind: 'module', module: 'm' }, nameOf })
    expect(bare.split('\n').at(-1)).toBe("- 模块m（m:m）· arch evidence 'm:m'")
  })
})
