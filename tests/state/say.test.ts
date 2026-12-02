/**
 * 说与猜的会话值（ADR-0100；SY-32、SY-35、SY-39–SY-42、L1-2、R5、R9）：纯转移 sayTransition 与协调者 createSay（假的传输与个人记录）。
 */
import { describe, expect, it, vi } from 'vitest'
import {
  acceptMarks,
  approvePayload,
  approveView,
  createSay,
  EMPTY_SAY,
  modulesOfChange,
  NO_PERSONAL,
  predictResult,
  recallQuestions,
  sayMarks,
  sayTransition,
  undecidedChanges,
  unresolvedUndecided,
  type PersonalPort,
  type SayHistoryEvent,
  type SayState,
} from '../../src/state/desk/say'
import type { AgentPush, AgentTransport } from '../../src/state/desk/dialogue'
import type { SayResponse, SketchContext } from '../../src/model'

const resp = (over: Partial<SayResponse> = {}): SayResponse => ({
  round: 1,
  coverage: { ok: false, missing: [{ change: 'k2', note: '还差②' }] },
  consistency: { ok: true, conflicts: [] },
  elevation: { ok: true, suggest: [] },
  focus: [],
  undecided: [],
  done: false,
  ...over,
})
const done = (turn: string, r: SayResponse): AgentPush => ({ turn, type: 'done', blocks: [{ kind: 'say', response: r }] })
const start = (s: SayState = EMPTY_SAY) => sayTransition(s, { type: 'start', purpose: 'approve', anchor: { kind: 'system' }, label: '复述留痕', design: 'd' })

describe('说一说的轮次', () => {
  it('发一轮 → 运行中；只认本轮的事件；说完带回应（轮号以页面为准）；运行中不能再发', () => {
    let s = start()
    expect(s.barMode).toBe('say')
    s = sayTransition(s, { type: 'send', turn: 't1', text: ' 我说 ' })
    expect(s.session!.rounds).toMatchObject([{ n: 1, text: '我说', status: 'running' }])
    expect(sayTransition(s, { type: 'send', turn: 't2', text: '再说' })).toBe(s)
    expect(sayTransition(s, { type: 'event', event: done('other', resp()) })).toBe(s)
    s = sayTransition(s, { type: 'event', event: done('t1', resp({ round: 9 })) })
    expect(s.session!.rounds[0]).toMatchObject({ status: 'done', response: { round: 1 } })
  })
  it('没有说一说块 → 出错写原因；出错 / 停止 / 超时都结束这一轮', () => {
    let s = sayTransition(start(), { type: 'send', turn: 't1', text: 'x' })
    s = sayTransition(s, { type: 'event', event: { turn: 't1', type: 'done', blocks: [] } })
    expect(s.session!.rounds[0]).toMatchObject({ status: 'error', error: '智能体没有给三项回应' })
    let t = sayTransition(start(), { type: 'send', turn: 't1', text: 'x' })
    t = sayTransition(t, { type: 'event', event: { turn: 't1', type: 'stopped', reason: 'timeout' } })
    expect(t.session!.rounds[0].error).toBe('超时了')
  })
  it('同一设计接着说；换设计开新的；运行中不收起', () => {
    let s = sayTransition(start(), { type: 'send', turn: 't1', text: 'x' })
    expect(start(s).session!.rounds).toHaveLength(1)
    expect(sayTransition(s, { type: 'close' })).toBe(s)
    s = sayTransition(s, { type: 'event', event: done('t1', resp()) })
    expect(sayTransition(s, { type: 'close' }).session).toBeNull()
  })
})

describe('认可前说一说的结论（SY-32、SY-41）', () => {
  it('还差几项、能不能认可；写理由识别出的设计未定并进缺口；同一改动不再算理解缺口', () => {
    let s = sayTransition(start(), { type: 'send', turn: 't1', text: '第一轮' })
    s = sayTransition(s, { type: 'event', event: done('t1', resp()) })
    expect(approveView(s.session)).toMatchObject({ open: 1, done: false })
    s = sayTransition(s, { type: 'openMark' })
    s = sayTransition(s, { type: 'setReason', text: '先认可' })
    s = sayTransition(s, { type: 'checkReason', turn: 'r1' })
    expect(s.session!.mark!.check!.status).toBe('running')
    s = sayTransition(s, { type: 'event', event: done('r1', resp({ coverage: { ok: true, missing: [] }, undecided: [{ change: 'k2', note: '没定' }] })) })
    const v = approveView(s.session)
    expect(v.gaps).toEqual([{ kind: 'undecided', note: '没定', change: 'k2' }])
    expect(unresolvedUndecided(s.session)).toEqual(['k2'])
    s = sayTransition(s, { type: 'markPending', changes: ['k2'] })
    expect(unresolvedUndecided(s.session)).toEqual([])
    expect(approvePayload(s.session)).toEqual({ final: '第一轮\n\n为什么先认可：先认可', rounds: 1, gaps: [], pending: ['k2'] })
  })
  it('改理由清掉上次的识别与待定', () => {
    let s = sayTransition(sayTransition(start(), { type: 'send', turn: 't1', text: 'x' }), { type: 'event', event: done('t1', resp()) })
    s = sayTransition(sayTransition(s, { type: 'openMark' }), { type: 'markPending', changes: ['k2'] })
    s = sayTransition(s, { type: 'setReason', text: 'y' })
    expect(s.session!.mark).toEqual({ reason: 'y', check: null, pending: [] })
  })
})

describe('猜一猜（L1-1、L1-2、L1-4、SY-39、SY-40）', () => {
  it('作答只切换「猜了」；揭晓按已记录的关联对 ✓ / 漏 / 多；记号给 NodeMarks', () => {
    let s = sayTransition(EMPTY_SAY, { type: 'startPredict', principle: 'SP2', name: '分开', text: '原文', review: false })
    s = sayTransition(s, { type: 'togglePick', module: 'a' })
    s = sayTransition(s, { type: 'togglePick', module: 'b' })
    s = sayTransition(s, { type: 'togglePick', module: 'b' })
    s = sayTransition(s, { type: 'togglePick', module: 'c' })
    expect(sayMarks(s)).toEqual({ a: '猜了', c: '猜了' })
    s = sayTransition(s, { type: 'reveal', expected: ['a', 'd'] })
    expect(predictResult(s.predict)).toEqual({ hit: ['a'], missed: ['d'], extra: ['c'] })
    expect(sayMarks(s)).toEqual({ a: '✓', d: '漏猜', c: '多猜' })
    expect(sayTransition(s, { type: 'togglePick', module: 'x' })).toBe(s)
  })
})

describe('回到项目与回忆（G4、R5、SY-35、SY-42）', () => {
  const events = [
    {
      kind: 'design' as const,
      at: '2026-12-01',
      design: 'd1',
      title: '定位脱钩',
      changes: [{ conclusion: '0019-1', op: 'revise' as const }],
      map: { added: ['a'], changed: ['b'], removed: [] },
    },
    { kind: 'commit' as const, at: '2026-11-30', title: 'c', changes: [] },
  ]
  it('出题：地图题（改过的模块）、修订题、核对题；没有事件不出题', () => {
    const qs = recallQuestions(events, 3, id => `结论${id}`)
    expect(qs.map(q => q.kind)).toEqual(['map', 'text', 'text'])
    expect(qs[0].answer).toEqual(['a', 'b'])
    expect(qs[1].answer).toContain('结论0019-1')
    expect(recallQuestions([], 0)).toEqual([])
  })
  it('SY-38 视图区一次一个主语：开回忆收掉猜一猜、开猜一猜收掉回忆；说到一半不开猜一猜', () => {
    const qs = recallQuestions(events, 0)
    let s = sayTransition(EMPTY_SAY, { type: 'startPredict', principle: 'P', name: 'n', text: 't', review: false })
    s = sayTransition(s, { type: 'startRecall', kind: 'selftest', from: '', to: '', questions: qs })
    expect(s.predict).toBeNull()
    expect(s.recall).not.toBeNull()
    s = sayTransition(s, { type: 'startPredict', principle: 'P', name: 'n', text: 't', review: false })
    expect(s.recall).toBeNull()
    const running = sayTransition(start(), { type: 'send', text: 'x', turn: 't1' })
    expect(sayTransition(running, { type: 'startPredict', principle: 'P', name: 'n', text: 't', review: false })).toBe(running)
  })
  it('稍后：留在待回忆；先停在这里：没答完的留下；全部揭晓清零', () => {
    const qs = recallQuestions(events, 0)
    let s = sayTransition(EMPTY_SAY, {
      type: 'reentry',
      card: { from: '2026-11-22', to: '2026-12-01', days: 9, designs: 1, revised: 1, todoDelta: 0, questions: 2 },
      questions: qs,
    })
    s = sayTransition(s, { type: 'later' })
    expect(s.reentry).toBeNull()
    expect(s.pendingRecall!.questions).toHaveLength(2)
    s = sayTransition(s, { type: 'startRecall', kind: 'recall', from: '2026-11-22', to: '2026-12-01', questions: qs })
    s = sayTransition(s, { type: 'recallPick', module: 'a' })
    expect(sayMarks(s)).toEqual({ a: '猜了' })
    s = sayTransition(s, { type: 'recallReveal' })
    expect(sayMarks(s)).toEqual({ a: '✓', b: '漏猜' })
    const paused = sayTransition(s, { type: 'pauseRecall' })
    expect(paused.pendingRecall!.questions).toHaveLength(1)
    s = sayTransition(sayTransition(s, { type: 'recallGo', at: 1 }), { type: 'recallReveal', skipped: true })
    expect(s.pendingRecall).toBeNull()
  })
})

describe('协调者 createSay', () => {
  function rig(
    prev: string | null = '2026-11-22T00:00:00Z',
    records: Record<string, unknown>[] = [],
    history: SayHistoryEvent[] = [{ kind: 'design', at: '2026-11-30', design: 'd', title: 'D', changes: [], map: { added: ['m'], changed: [], removed: [] } }],
  ) {
    let push: (e: AgentPush) => void = () => {}
    const transport: AgentTransport = {
      turn: vi.fn(async () => ({ ok: true as const })),
      stop: vi.fn(async () => {}),
      subscribe: (_p, cb) => ((push = cb), () => {}),
    }
    const personal: PersonalPort = {
      append: vi.fn(
        async (_p: string, r: Record<string, unknown>) => void records.push({ at: `2026-12-01T10:00:${String(records.length).padStart(2, '0')}Z`, ...r }),
      ),
      read: vi.fn(async (_p: string, kind?: string) => records.filter(r => !kind || r.kind === kind) as { at: string; kind: string }[]),
      visit: vi.fn(async () => prev),
    }
    const say = createSay({
      project: 'p',
      transport,
      personal,
      anchor: () => ({ kind: 'module', module: 'm' }),
      anchorLabel: () => '模块 M',
      history: async () => history,
      trace: async () => ['m', 'n'],
      now: () => '2026-12-01T10:00:00Z',
    })
    return { say, transport, personal, records, push: (e: AgentPush) => push(e) }
  }
  it('对话条在说一说下发出：按当前主语开「讲给自己听」，请求带 mode say 与 say 段；说完存进个人记录（SY-9）', async () => {
    const r = rig()
    r.say.send('我的理解')
    const body = (r.transport.turn as ReturnType<typeof vi.fn>).mock.calls[0][1]
    expect(body).toMatchObject({ mode: 'say', anchor: { kind: 'module', module: 'm' }, text: '我的理解', say: { purpose: 'any', round: 1, previous: null } })
    expect(r.say.state.value.session!.label).toBe('模块 M')
    r.push(done(body.turn, resp()))
    expect(r.records).toMatchObject([{ kind: 'say', purpose: 'any', round: 1, text: '我的理解' }])
    await r.say.saveUnderstanding()
    expect(r.records[1]).toMatchObject({ kind: 'understanding', text: '我的理解' })
    expect(r.say.state.value.session!.saved).toBe(true)
  })
  it('第二轮带上一轮的回应（只这一轮，规格 §15.2）', () => {
    const r = rig()
    r.say.send('一')
    const t1 = (r.transport.turn as ReturnType<typeof vi.fn>).mock.calls[0][1].turn
    r.push(done(t1, resp()))
    r.say.send('二')
    expect((r.transport.turn as ReturnType<typeof vi.fn>).mock.calls[1][1].say).toMatchObject({ round: 2, previous: { coverage: { ok: false } } })
  })
  it('验收 B1：在设计草图里说，请求带同设计的草图上下文（服务端凭它放行草图根与新建模块）；讲给自己听也带所在设计', () => {
    const ctx = {
      design: 'd',
      mount: 'root',
      current: { id: 'd', mount: 'root' },
      others: [],
      baseline: { modules: [], relations: [] },
      changes: [],
    } as unknown as SketchContext
    const mk = () => {
      const turn = vi.fn(async () => ({ ok: true as const }))
      const say = createSay({
        project: 'p',
        transport: { turn, stop: vi.fn(async () => {}), subscribe: () => () => {} },
        personal: NO_PERSONAL,
        anchor: () => ({ kind: 'module', module: 'root' }),
        anchorLabel: () => '草图',
        sketch: () => ctx,
      })
      return { say, body: () => (turn.mock.calls.at(-1) as unknown[])[1] as Record<string, unknown> }
    }
    const a = mk()
    a.say.startApprove('d', 'D')
    a.say.send('一')
    expect(a.body()).toMatchObject({ design: 'd', sketch: { design: 'd' }, anchor: { module: 'root' } })
    const b = mk()
    b.say.send('二')
    expect(b.body()).toMatchObject({ design: 'd', sketch: { design: 'd' }, say: { purpose: 'any' } })
    // 别的设计的草图上下文不带
    const c = mk()
    c.say.startApprove('e', 'E')
    c.say.send('三')
    expect(c.body()).toMatchObject({ design: 'e' })
    expect(c.body().sketch).toBeUndefined()
  })
  it('验收 #21：认可后地图上的「待定 / 没讲」——待定读认可记录的 say.pending，没讲是认可时最后一轮覆盖没讲到的模块；作答的记号优先', () => {
    expect(modulesOfChange('added:module:a.b')).toEqual(['a.b'])
    expect(modulesOfChange('changed:relation:r1', id => (id === 'r1' ? ['x', 'y'] : []))).toEqual(['x', 'y'])
    expect(modulesOfChange('weird')).toEqual([])
    expect(acceptMarks(['added:module:a'], ['a', 'b'])).toEqual({ a: '待定', b: '没讲' })
    let acc: { design: string; pending: readonly string[] } | null = null
    const turn = vi.fn(async () => ({ ok: true as const }))
    let push: (e: AgentPush) => void = () => {}
    const say = createSay({
      project: 'p',
      transport: { turn, stop: vi.fn(async () => {}), subscribe: (_p, cb) => ((push = cb), () => {}) },
      personal: NO_PERSONAL,
      anchor: () => ({ kind: 'system' }),
      anchorLabel: () => '系统',
      acceptedSay: () => acc,
      relationEnds: id => (id === 'r1' ? ['x', 'y'] : []),
    })
    say.startApprove('d', 'D')
    say.send('一')
    const t = (turn.mock.calls[0] as unknown[])[1] as { turn: string }
    push(
      done(
        t.turn,
        resp({
          coverage: {
            ok: false,
            missing: [
              { module: 'm1', note: '没讲 m1' },
              { change: 'changed:relation:r1', note: '没讲 r1' },
            ],
          },
          consistency: { ok: true, conflicts: [] },
          elevation: { ok: true, suggest: [] },
          done: false,
        }),
      ),
    )
    say.accepted()
    expect(say.state.value.session).toBeNull()
    expect(say.state.value.notSaid).toEqual({ d: ['m1', 'x', 'y'] })
    // 认可记录还没读到（或打开的不是这份设计）：不贴
    expect(say.marks()).toEqual({})
    acc = { design: 'd', pending: ['added:module:m1', 'added:module:z'] }
    // computed 依赖 acceptedSay 之外的值才会重算：换一下 state 触发
    say.setBarMode('say')
    expect(say.marks()).toEqual({ m1: '待定', z: '待定', x: '没讲', y: '没讲' })
    say.startPredict({ principle: 'SP1', name: 'n', text: '' })
    say.pick('z')
    expect(say.marks().z).toBe('猜了')
  })
  it('作答期间 pick 吞掉模块与空白（主语不变）；揭晓按往下追的模块；结果进个人记录', async () => {
    const r = rig()
    expect(r.say.pick('m')).toBe(false)
    expect(r.say.answering()).toBe(false)
    r.say.startPredict({ principle: 'SP2', name: '分开', text: '' })
    // 验收 #23：作答期间悬停也不出一跳聚焦（desk.setHover 凭 answering 吞掉模块悬停）
    expect(r.say.answering()).toBe(true)
    expect(r.say.pick('m')).toBe(true)
    expect(r.say.pick(null)).toBe(true)
    await r.say.submitPredict()
    expect(r.say.answering()).toBe(false)
    expect(predictResult(r.say.state.value.predict)).toEqual({ hit: ['m'], missed: ['n'], extra: [] })
    expect(r.records.at(-1)).toMatchObject({ kind: 'predict', principle: 'SP2', hit: ['m'], missed: ['n'] })
  })
  it('回到项目：有上次来访、离开期间有设计 → 回忆卡；第一次来不出', async () => {
    const r = rig()
    await r.say.enter()
    expect(r.say.state.value.reentry).toMatchObject({ from: '2026-11-22', to: '2026-12-01', days: 9, designs: 1, questions: 1 })
    const first = rig(null)
    await first.say.enter()
    expect(first.say.state.value.reentry).toBeNull()
  })
  it('R-11：「稍后」刷新后还在——recall-later 读回成「待回忆」（不再出卡）；回忆完这一段就不再恢复', async () => {
    const shared: Record<string, unknown>[] = []
    const a = rig('2026-11-22T00:00:00Z', shared)
    await a.say.enter()
    a.say.later()
    await Promise.resolve()
    expect(shared.at(-1)).toMatchObject({ kind: 'recall-later', from: '2026-11-22', to: '2026-12-01', count: 1 })
    // 重建：这次来访的「上次来」是几分钟前，按日期过滤会滤掉设计；仍从 recall-later 恢复
    const b = rig('2026-12-01T09:58:00Z', shared)
    await b.say.enter()
    expect(b.say.state.value.reentry).toBeNull()
    expect(b.say.state.value.pendingRecall).toMatchObject({ from: '2026-11-22', to: '2026-12-01' })
    b.say.startRecall()
    b.say.recallReveal(true)
    await Promise.resolve()
    const c = rig('2026-12-01T09:59:00Z', shared)
    await c.say.enter()
    expect(c.say.state.value.pendingRecall).toBeNull()
  })
  it('复核 R-11：答了一部分就刷新，剩下的题还在；全部答完（complete）才算这一段答完', async () => {
    const shared: Record<string, unknown>[] = []
    const two: SayHistoryEvent[] = [
      {
        kind: 'design',
        at: '2026-11-30',
        design: 'd',
        title: 'D',
        changes: [{ conclusion: 'C-1', op: 'revise', from: 1, to: 2 }],
        map: { added: ['m'], changed: [], removed: [] },
      },
    ]
    const a = rig('2026-11-22T00:00:00Z', shared, two)
    await a.say.enter()
    expect(a.say.state.value.pendingRecall?.questions).toHaveLength(2)
    a.say.later()
    a.say.startRecall()
    a.say.recallReveal(true)
    await Promise.resolve()
    expect(shared.at(-1)).not.toHaveProperty('complete')
    // 不点「先停在这里」直接刷新：只剩没答的那一题
    const b = rig('2026-12-01T09:58:00Z', shared, two)
    await b.say.enter()
    expect(b.say.state.value.pendingRecall?.questions.map(q => q.kind)).toEqual(['text'])
    b.say.startRecall()
    b.say.recallReveal(true)
    await Promise.resolve()
    expect(shared.at(-1)).toMatchObject({ kind: 'recall', complete: true })
    const c = rig('2026-12-01T09:59:00Z', shared, two)
    await c.say.enter()
    expect(c.say.state.value.pendingRecall).toBeNull()
  })
})

describe('N-03：回忆恢复按题号判断已答，不按题干', () => {
  const two: SayHistoryEvent[] = [
    {
      kind: 'design',
      at: '2026-11-30',
      design: 'd',
      title: 'D',
      changes: [{ conclusion: 'C-1', op: 'revise', from: 1, to: 2 }],
      map: { added: ['m'], changed: [], removed: [] },
    },
  ]
  function rig2(prev: string | null, records: Record<string, unknown>[], history: SayHistoryEvent[]) {
    const personal: PersonalPort = {
      append: vi.fn(
        async (_p: string, r: Record<string, unknown>) => void records.push({ at: `2026-12-01T10:00:${String(records.length).padStart(2, '0')}Z`, ...r }),
      ),
      read: vi.fn(async (_p: string, kind?: string) => records.filter(r => !kind || r.kind === kind) as { at: string; kind: string }[]),
      visit: vi.fn(async () => prev),
    }
    const transport: AgentTransport = { turn: vi.fn(async () => ({ ok: true as const })), stop: vi.fn(async () => {}), subscribe: () => () => {} }
    return createSay({
      project: 'p',
      transport,
      personal,
      anchor: () => ({ kind: 'system' }),
      anchorLabel: () => '系统',
      history: async () => history,
      now: () => '2026-12-01T10:00:00Z',
    })
  }
  function createSayAt(prev: string, now: string, records: Record<string, unknown>[], history: SayHistoryEvent[]) {
    const personal: PersonalPort = {
      append: vi.fn(
        async (_p: string, r: Record<string, unknown>) => void records.push({ at: `${now.slice(0, 17)}${String(records.length).padStart(2, '0')}Z`, ...r }),
      ),
      read: vi.fn(async (_p: string, kind?: string) => records.filter(r => !kind || r.kind === kind) as { at: string; kind: string }[]),
      visit: vi.fn(async () => prev),
    }
    const transport: AgentTransport = { turn: vi.fn(async () => ({ ok: true as const })), stop: vi.fn(async () => {}), subscribe: () => () => {} }
    return createSay({
      project: 'p',
      transport,
      personal,
      anchor: () => ({ kind: 'system' }),
      anchorLabel: () => '系统',
      history: async () => history,
      now: () => now,
    })
  }
  it('别的段里题干相同的已答题不吞掉这一段的题；题号带段与序号，答题记录带 qid', async () => {
    const shared: Record<string, unknown>[] = []
    const a = rig2('2026-11-22T00:00:00Z', shared, two)
    await a.enter()
    expect(a.state.value.pendingRecall?.questions.map(q => q.id)).toEqual(['2026-11-22→2026-12-01#0', '2026-11-22→2026-12-01#1'])
    a.later()
    // 另一段（早先的自测或回忆）答过一道题干相同的地图题
    shared.push({
      at: '2026-12-01T10:00:50Z',
      kind: 'recall',
      mode: 'recall',
      from: '2026-11-01',
      to: '2026-11-10',
      prompt: a.state.value.pendingRecall!.questions[0].prompt,
      qid: '2026-11-01→2026-11-10#0',
    })
    const b = rig2('2026-12-01T09:58:00Z', shared, two)
    await b.enter()
    expect(b.state.value.pendingRecall?.questions).toHaveLength(2)
    b.startRecall()
    b.recallReveal(true)
    await Promise.resolve()
    expect(shared.at(-1)).toMatchObject({ kind: 'recall', qid: '2026-11-22→2026-12-01#0' })
  })
  it('85 §6.2 (a)：恢复严格用保存的起 → 止；to 之后实现的设计另外出题，不被当成已答，答完旧段也不算把它答了', async () => {
    const shared: Record<string, unknown>[] = []
    const a = rig2('2026-11-22T00:00:00Z', shared, two)
    await a.enter()
    a.later()
    a.startRecall()
    a.recallReveal(true) // 揭晓地图题（#0），不点「先停在这里」
    await Promise.resolve()
    // 之后又实现了一个设计，新加模块 n；两天后再来（上次来访是 12-01）
    const more: SayHistoryEvent[] = [
      ...two,
      { kind: 'design', at: '2026-12-02', design: 'e', title: 'E', changes: [], map: { added: ['n'], changed: [], removed: [] } },
    ]
    const b = createSayAt('2026-12-01T10:00:00Z', '2026-12-03T10:00:00Z', shared, more)
    await b.enter()
    const ids = b.state.value.pendingRecall?.questions.map(q => q.id)
    expect(ids).toEqual(['2026-11-22→2026-12-01#1', '2026-12-02→2026-12-03#0'])
    const newMap = b.state.value.pendingRecall!.questions[1]
    expect(newMap).toMatchObject({ kind: 'map', answer: ['n'] })
    expect(b.state.value.reentry).toMatchObject({ from: '2026-12-02', to: '2026-12-03', questions: 1 })
  })
  it('85 §6.2 (b)：暂停前答的题也算已答——稍后 → 答第 1 题 → 先停在这里 → 刷新，只剩没答的', async () => {
    const shared: Record<string, unknown>[] = []
    const a = rig2('2026-11-22T00:00:00Z', shared, two)
    await a.enter()
    a.later()
    a.startRecall()
    a.recallReveal(true)
    a.pauseRecall()
    await Promise.resolve()
    expect(shared.filter(r => r.kind === 'recall-later')).toHaveLength(2)
    const b = rig2('2026-12-01T09:58:00Z', shared, two)
    await b.enter()
    expect(b.state.value.pendingRecall?.questions.map(q => q.id)).toEqual(['2026-11-22→2026-12-01#1'])
  })
  it('恢复只按推迟的那一段出题：之后的新事件不混进来，题号不变', async () => {
    const shared: Record<string, unknown>[] = []
    const a = rig2('2026-11-22T00:00:00Z', shared, two)
    await a.enter()
    a.later()
    a.startRecall()
    a.recallReveal(true)
    await Promise.resolve()
    const more: SayHistoryEvent[] = [
      ...two,
      { kind: 'design', at: '2026-12-02', design: 'e', title: 'E', changes: [], map: { added: ['k'], changed: [], removed: [] } },
    ]
    const b = rig2('2026-12-01T09:58:00Z', shared, more)
    await b.enter()
    expect(b.state.value.pendingRecall).toMatchObject({ from: '2026-11-22', to: '2026-12-01' })
    expect(b.state.value.pendingRecall?.questions.map(q => q.id)).toEqual(['2026-11-22→2026-12-01#1'])
  })
})

describe('改动的决定说明：检查单标待定（SY-43、Q2）', () => {
  it('标待定按设计记、再点取消；没决定说明又没标待定的才挡认可；认可带的 pending 合并界面标的', () => {
    let s = sayTransition(EMPTY_SAY, { type: 'togglePending', design: 'd', key: 'k1' })
    expect(s.pending).toEqual({ d: ['k1'] })
    s = sayTransition(s, { type: 'togglePending', design: 'd', key: 'k3' })
    expect(undecidedChanges(['k1', 'k2', 'k3'], s.session, s.pending.d)).toEqual(['k2'])
    s = sayTransition(s, { type: 'togglePending', design: 'd', key: 'k3' })
    expect(s.pending.d).toEqual(['k1'])
    s = start(s)
    s = sayTransition(s, { type: 'send', turn: 't1', text: '第一轮' })
    s = sayTransition(s, { type: 'event', event: done('t1', resp({ coverage: { ok: true, missing: [] } })) })
    expect(approvePayload(s.session, s.pending.d)?.pending).toEqual(['k1'])
  })
})
