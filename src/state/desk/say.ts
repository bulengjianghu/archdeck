/**
 * 人的输出：说与猜（ADR-0100；02 §2.58 SY）——一次浏览会话里的「说一说 / 猜一猜 / 回忆 / 回到项目」是一个值 SayState，只经纯转移 sayTransition 改变。
 * 协调者 createSay 只做三件事：把动作翻译成请求（发一轮 say、存个人记录）、把推送来的 agent 事件翻译成转移、把读来的个人记录 / 履历翻译成转移。
 * - 说一说的回合与「问一问」的对话是两条线（对话条切换，R2）：说一说不进对话转录、不落设计目录（SY-9），前几轮只存本机个人记录。
 * - 猜一猜：作答期间点模块只切换「猜了」，主语不变（L1-2）；揭晓按「已记录的关联」（落点索引）对 ✓ / 漏 / 多（L1-4）。
 * - 回到项目：回忆卡不打断（G4），「稍后」留在侧栏页头「待回忆 N 题 ›」（R5）。
 * 这一层不判三项回应的对错（智能体判），也不算落点（模型层 / data 线的 trace down）：只排顺序与计数。
 */
import { computed, shallowRef, type ShallowRef } from 'vue'
import {
  approveSay,
  sayGaps,
  sayItems,
  sayOpenCount,
  sayOpenText,
  SAY_DIMENSIONS,
  SAY_TEXT_LIMIT,
  type AgentBlock,
  type Anchor,
  type ApproveSay,
  type SayGap,
  type SayPurpose,
  type SayResponse,
  type SketchContext,
} from '@/model'
import type { AgentTransport } from './dialogue/ports'
import type { AgentPush } from './dialogue/state'

// ───────────────────────── 值 ─────────────────────────

export interface SayRound {
  n: number
  turn: string
  text: string
  status: 'running' | 'done' | 'error'
  response: SayResponse | null
  error?: string
}

export interface SaySession {
  purpose: Exclude<SayPurpose, 'reason'>
  anchor: Anchor
  /** 主语的人话名（主语条与「关于：」芯片） */
  label: string
  design?: string
  rounds: SayRound[]
  /** ⑫：「存为我的理解」已存（只给本人） */
  saved?: boolean
  /** ⑩c：标记缺口并认可的一面（认可前说一说的第二步） */
  mark: MarkState | null
}

/** ⑩c：写理由 → 识别「设计未定」→ 两个按钮（推荐项在前） */
export interface MarkState {
  reason: string
  /** 写理由那一轮（purpose reason）的识别结果 */
  check: SayRound | null
  /** 标了「待定，先不实现」的改动项键（SY-7） */
  pending: string[]
}

export interface PredictState {
  /** 猜的是哪条原则（选中键 pr:<ID> 的 ID） */
  principle: string
  name: string
  /** 原文（作答时只留原文，L1-1） */
  text: string
  picked: string[]
  phase: 'answer' | 'revealed'
  /** 揭晓：按已记录的关联（落点索引）——落到的模块 */
  expected: string[]
  /** 已看过这条链：标「复习」，不计入校准（L1-1） */
  review: boolean
}

export interface RecallQuestion {
  kind: 'map' | 'text'
  prompt: string
  /** map：答案模块；text：参考答案 */
  answer: string[] | string
  /** 「为什么」链接的去处（设计 ID 等） */
  ref?: string
  /** N-03：题号——`<起>→<止>#<序号>`（序号是这一段全部题里的位置）；判断已答按它，不按题干 */
  id?: string
}

/** N-03：给一段（起 → 止）的题编号 */
export const withRecallIds = (from: string, to: string, qs: readonly RecallQuestion[]): RecallQuestion[] =>
  qs.map((q, k) => ({ ...q, id: `${from}→${to}#${k}` }))

export interface RecallAnswer {
  picked?: string[]
  text?: string
  revealed: boolean
  /** 不会，直接看 */
  skipped?: boolean
}
export interface RecallState {
  /** 回忆：起 → 止（日期，YYYY-MM-DD）；自测时 from 为空 */
  from: string
  to: string
  kind: 'recall' | 'selftest'
  questions: RecallQuestion[]
  answers: RecallAnswer[]
  /** 正在答的那一题 */
  at: number
}

/** ⑬：回到项目的浮卡 */
export interface ReEntryCard {
  from: string
  to: string
  days: number
  designs: number
  revised: number
  todoDelta: number
  questions: number
}

export interface SayState {
  /** R2：对话条的两种——问一问 / 说一说 */
  barMode: 'ask' | 'say'
  session: SaySession | null
  predict: PredictState | null
  recall: RecallState | null
  reentry: ReEntryCard | null
  /** R5：待回忆 N 题（稍后的回忆留在侧栏页头）；0 = 不显示 */
  pendingRecall: { from: string; to: string; questions: RecallQuestion[] } | null
  /** SY-43（Q2）：检查单里「标待定」的改动项键（按设计；认可时进 say.pending，任务单另列、不进待做） */
  pending: Readonly<Record<string, readonly string[]>>
  /** 验收 #21：认可时最后一轮「覆盖」没讲到的模块（按设计；只在这次浏览里——公开的认可记录只留缺口的话，DR-25） */
  notSaid: Readonly<Record<string, readonly string[]>>
}

/** 呈现层经这里取三项回应的维度与条目，不直接依赖模型层（SY-36） */
export const SAY_DIMS = SAY_DIMENSIONS
/** 一轮说一说的字数上限（SY-31） */
export const SAY_MAX_CHARS = SAY_TEXT_LIMIT
export type { SayResponse }
export const responseItems = (r: SayResponse, d: (typeof SAY_DIMENSIONS)[number]['key']) => sayItems(r, d)

export const EMPTY_SAY: SayState = { barMode: 'ask', session: null, predict: null, recall: null, reentry: null, pendingRecall: null, pending: {}, notSaid: {} }

export type SayAction =
  | { type: 'setBarMode'; mode: 'ask' | 'say' }
  | { type: 'start'; purpose: SaySession['purpose']; anchor: Anchor; label: string; design?: string }
  | { type: 'send'; turn: string; text: string }
  | { type: 'event'; event: AgentPush }
  | { type: 'close' }
  /** 验收 #21：认可写好了——记下这份设计没讲到的模块（地图贴「没讲」），收起说一说 */
  | { type: 'accepted'; notSaid: string[] }
  | { type: 'saved' }
  | { type: 'openMark' }
  | { type: 'closeMark' }
  | { type: 'setReason'; text: string }
  | { type: 'checkReason'; turn: string }
  | { type: 'markPending'; changes: string[] }
  | { type: 'togglePending'; design: string; key: string }
  | { type: 'startPredict'; principle: string; name: string; text: string; review: boolean }
  | { type: 'togglePick'; module: string }
  | { type: 'reveal'; expected: string[] }
  | { type: 'endPredict' }
  | { type: 'reentry'; card: ReEntryCard | null; questions?: RecallQuestion[] }
  | { type: 'later' }
  /** R-11：刷新或重建后从个人记录的 recall-later 恢复「待回忆」（不出卡：人已经点过「稍后」） */
  | { type: 'restoreRecall'; from: string; to: string; questions: RecallQuestion[] }
  | { type: 'startRecall'; kind: RecallState['kind']; from: string; to: string; questions: RecallQuestion[] }
  | { type: 'recallPick'; module: string }
  | { type: 'recallText'; text: string }
  | { type: 'recallReveal'; skipped?: boolean }
  | { type: 'recallGo'; at: number }
  | { type: 'pauseRecall' }

const toggle = (list: readonly string[], x: string) => (list.includes(x) ? list.filter(y => y !== x) : [...list, x])

/** 一轮的 agent 事件落到哪一轮（按轮次编号） */
function applyEvent(r: SayRound, e: AgentPush): SayRound {
  if (r.turn !== e.turn || r.status !== 'running') return r
  if (e.type === 'done') {
    const b = (e.blocks as readonly AgentBlock[]).find(x => x.kind === 'say')
    if (b?.kind === 'say') return { ...r, status: 'done', response: { ...b.response, round: r.n } }
    const bad = (e.blocks as readonly AgentBlock[]).find(x => x.kind === 'invalid')
    return { ...r, status: 'error', error: bad?.kind === 'invalid' ? `回应读不了：${bad.error}` : '智能体没有给三项回应' }
  }
  if (e.type === 'error') return { ...r, status: 'error', error: e.message }
  if (e.type === 'stopped') return { ...r, status: 'error', error: e.reason === 'timeout' ? '超时了' : '已停止' }
  return r
}

export function sayTransition(s: SayState, a: SayAction): SayState {
  switch (a.type) {
    case 'setBarMode':
      return s.barMode === a.mode ? s : { ...s, barMode: a.mode }
    case 'start': {
      const cur = s.session
      // 同一用途、同一主语（或同一设计）接着说；换了主语开新的一次
      const same =
        cur && cur.purpose === a.purpose && (a.purpose === 'approve' ? cur.design === a.design : JSON.stringify(cur.anchor) === JSON.stringify(a.anchor))
      if (same) return { ...s, barMode: 'say' }
      if (cur?.rounds.some(r => r.status === 'running')) return s
      return {
        ...s,
        barMode: 'say',
        session: { purpose: a.purpose, anchor: a.anchor, label: a.label, ...(a.design ? { design: a.design } : {}), rounds: [], mark: null },
      }
    }
    case 'send': {
      const cur = s.session
      const text = a.text.trim()
      if (!cur || !text || cur.rounds.some(r => r.status === 'running') || cur.mark) return s
      return {
        ...s,
        session: { ...cur, saved: false, rounds: [...cur.rounds, { n: cur.rounds.length + 1, turn: a.turn, text, status: 'running', response: null }] },
      }
    }
    case 'event': {
      const cur = s.session
      if (!cur) return s
      const rounds = cur.rounds.map(r => applyEvent(r, a.event))
      const check = cur.mark?.check ? applyEvent(cur.mark.check, a.event) : null
      const changed = rounds.some((r, i) => r !== cur.rounds[i]) || check !== (cur.mark?.check ?? null)
      if (!changed) return s
      return { ...s, session: { ...cur, rounds, ...(cur.mark ? { mark: { ...cur.mark, check } } : {}) } }
    }
    case 'close':
      return s.session?.rounds.some(r => r.status === 'running') || s.session?.mark?.check?.status === 'running' ? s : { ...s, session: null, barMode: 'ask' }
    case 'accepted': {
      const cur = s.session
      if (!cur?.design || cur.purpose !== 'approve') return s
      return { ...s, session: null, barMode: 'ask', notSaid: { ...s.notSaid, [cur.design]: [...new Set(a.notSaid)] } }
    }
    case 'saved':
      return s.session ? { ...s, session: { ...s.session, saved: true } } : s
    case 'openMark': {
      const cur = s.session
      if (!cur || cur.purpose !== 'approve' || cur.rounds.some(r => r.status === 'running')) return s
      return { ...s, session: { ...cur, mark: cur.mark ?? { reason: '', check: null, pending: [] } } }
    }
    case 'closeMark':
      return s.session?.mark && s.session.mark.check?.status !== 'running' ? { ...s, session: { ...s.session, mark: null } } : s
    case 'setReason':
      return s.session?.mark ? { ...s, session: { ...s.session, mark: { ...s.session.mark, reason: a.text, check: null, pending: [] } } } : s
    case 'checkReason': {
      const m = s.session?.mark
      if (!s.session || !m || !m.reason.trim() || m.check?.status === 'running') return s
      return {
        ...s,
        session: {
          ...s.session,
          mark: { ...m, check: { n: s.session.rounds.length + 1, turn: a.turn, text: m.reason.trim(), status: 'running', response: null } },
        },
      }
    }
    case 'markPending': {
      const m = s.session?.mark
      return s.session && m ? { ...s, session: { ...s.session, mark: { ...m, pending: [...new Set([...m.pending, ...a.changes])] } } } : s
    }
    // 视图区一次一个主语（SY-38，议）：猜一猜与回忆互相替换；说到一半（还有在跑的回合）时不开
    case 'togglePending': {
      const cur = s.pending[a.design] ?? []
      const next = cur.includes(a.key) ? cur.filter(k => k !== a.key) : [...cur, a.key]
      return { ...s, pending: { ...s.pending, [a.design]: next } }
    }
    case 'startPredict':
      if (s.session?.rounds.some(r => r.status === 'running')) return s
      return {
        ...s,
        recall: null,
        predict: { principle: a.principle, name: a.name, text: a.text, picked: [], phase: 'answer', expected: [], review: a.review },
      }
    case 'togglePick':
      return s.predict?.phase === 'answer' ? { ...s, predict: { ...s.predict, picked: toggle(s.predict.picked, a.module) } } : s
    case 'reveal':
      return s.predict?.phase === 'answer' ? { ...s, predict: { ...s.predict, phase: 'revealed', expected: [...new Set(a.expected)] } } : s
    case 'endPredict':
      return s.predict ? { ...s, predict: null } : s
    case 'reentry': {
      if (!a.card || !a.questions?.length) return { ...s, reentry: a.card }
      // N-03：恢复的「待回忆」还在时，新出的题接在后面（各题带自己那一段的题号）
      const p = s.pendingRecall
      return {
        ...s,
        reentry: a.card,
        pendingRecall: p
          ? { from: p.from < a.card.from ? p.from : a.card.from, to: p.to > a.card.to ? p.to : a.card.to, questions: [...p.questions, ...a.questions] }
          : { from: a.card.from, to: a.card.to, questions: a.questions },
      }
    }
    case 'later':
      return { ...s, reentry: null }
    case 'restoreRecall':
      return a.questions.length ? { ...s, pendingRecall: { from: a.from, to: a.to, questions: a.questions } } : s
    case 'startRecall':
      if (!a.questions.length) return s
      return {
        ...s,
        reentry: null,
        predict: null,
        recall: { kind: a.kind, from: a.from, to: a.to, questions: a.questions, answers: a.questions.map(() => ({ revealed: false })), at: 0 },
      }
    case 'recallPick': {
      const r = s.recall
      const q = r?.questions[r.at]
      if (!r || q?.kind !== 'map' || r.answers[r.at].revealed) return s
      const answers = r.answers.map((x, i) => (i === r.at ? { ...x, picked: toggle(x.picked ?? [], a.module) } : x))
      return { ...s, recall: { ...r, answers } }
    }
    case 'recallText': {
      const r = s.recall
      if (!r || r.questions[r.at]?.kind !== 'text' || r.answers[r.at].revealed) return s
      return { ...s, recall: { ...r, answers: r.answers.map((x, i) => (i === r.at ? { ...x, text: a.text } : x)) } }
    }
    case 'recallReveal': {
      const r = s.recall
      if (!r) return s
      const answers = r.answers.map((x, i) => (i === r.at ? { ...x, revealed: true, ...(a.skipped ? { skipped: true } : {}) } : x))
      const next = answers.findIndex(x => !x.revealed)
      // 全部揭晓：待回忆清零（这一段答完了）；揭晓后停在这题（地图上要看 ✓ / 漏 / 多），呈现层给「下一题 ›」（验收 #22）
      const done = next < 0
      return {
        ...s,
        recall: { ...r, answers, at: r.at },
        ...(done && r.kind === 'recall' ? { pendingRecall: null } : {}),
      }
    }
    case 'recallGo':
      return s.recall && a.at >= 0 && a.at < s.recall.questions.length ? { ...s, recall: { ...s.recall, at: a.at } } : s
    case 'pauseRecall': {
      const r = s.recall
      if (!r) return s
      // 先停在这里：没答完的留在「待回忆」（R5）
      const left = r.questions.filter((_, i) => !r.answers[i].revealed)
      return { ...s, recall: null, ...(r.kind === 'recall' ? { pendingRecall: left.length ? { from: r.from, to: r.to, questions: left } : null } : {}) }
    }
  }
}

// ───────────────────────── 派生 ─────────────────────────

/** 猜一猜的结果（✓ / 漏 / 多，贴身文字） */
export interface PredictResult {
  hit: string[]
  missed: string[]
  extra: string[]
}
export function predictResult(p: PredictState | null): PredictResult | null {
  if (!p || p.phase !== 'revealed') return null
  const exp = new Set(p.expected)
  const got = new Set(p.picked)
  return { hit: p.picked.filter(x => exp.has(x)), missed: p.expected.filter(x => !got.has(x)), extra: p.picked.filter(x => !exp.has(x)) }
}

/** 改动项键（`<op>:module:<ID>` / `<op>:relation:<ID>`）落在哪些模块：关系取两端（读不到为空） */
export function modulesOfChange(key: string, relationEnds: (id: string) => readonly string[] = () => []): string[] {
  const m = /^[a-z-]+:(module|relation):(.+)$/.exec(key)
  if (!m) return []
  return m[1] === 'module' ? [m[2]] : [...relationEnds(m[2])]
}

/** 验收 #21：认可时最后一轮「覆盖」还差的条目指到的模块（三项都说到了就没有） */
export function notSaidModules(ses: SaySession, relationEnds?: (id: string) => readonly string[]): string[] {
  const res = approveView(ses).latest?.response
  if (!res || res.done) return []
  return [...new Set(res.coverage.missing.flatMap(m => (m.module ? [m.module] : m.change ? modulesOfChange(m.change, relationEnds) : [])))]
}

/** 画布贴身记号（ui-principle 的 NodeMarks 画，这里只给数据）：模块 → 记号文字 */
export type SayMark = '猜了' | '✓' | '漏猜' | '多猜' | '待定' | '没讲'
export const SAY_MARK_TITLE: Record<SayMark, string> = {
  猜了: '猜一猜 / 回忆：你点了它',
  '✓': '猜中：已记录的关联里有它',
  漏猜: '漏猜：已记录的关联里有它，你没点',
  多猜: '多猜：已记录的关联里没有它',
  待定: '这项改动认可时标了「待定，先不实现」：任务单另列，不进待做',
  没讲: '认可时说一说没讲到这里（理解缺口，写在认可记录里）',
}

/**
 * 验收 #21（SPEC §2 通道表）：认可之后地图上的「待定 / 没讲」——待定来自认可记录的 say.pending（公开、跨刷新），
 * 没讲来自这次浏览里认可时的最后一轮（notSaid）。同一模块待定优先（设计未定不算人没讲）。
 */
export function acceptMarks(pending: readonly string[], notSaid: readonly string[], relationEnds?: (id: string) => readonly string[]): Record<string, SayMark> {
  const out: Record<string, SayMark> = {}
  for (const m of notSaid) out[m] = '没讲'
  for (const k of pending) for (const m of modulesOfChange(k, relationEnds)) out[m] = '待定'
  return out
}
export function sayMarks(s: SayState): Record<string, SayMark> {
  const out: Record<string, SayMark> = {}
  const p = s.predict
  if (p?.phase === 'answer') for (const m of p.picked) out[m] = '猜了'
  const res = predictResult(p)
  if (res) {
    for (const m of res.hit) out[m] = '✓'
    for (const m of res.missed) out[m] = '漏猜'
    for (const m of res.extra) out[m] = '多猜'
  }
  const r = s.recall
  const q = r?.questions[r.at]
  if (r && q?.kind === 'map') {
    const a = r.answers[r.at]
    const exp = new Set(q.answer as string[])
    if (!a.revealed) for (const m of a.picked ?? []) out[m] = '猜了'
    else {
      for (const m of a.picked ?? []) out[m] = exp.has(m) ? '✓' : '多猜'
      for (const m of exp) if (!(a.picked ?? []).includes(m)) out[m] = '漏猜'
    }
  }
  return out
}

/** 认可前说一说的结论：最新一轮、还差几项、能不能直接认可、缺口 */
export interface ApproveView {
  latest: SayRound | null
  /** 还差几条（条目数，不是三项里几项，验收 #15） */
  open: number
  /** 「还差 N 条：升维 2 条」；都满足或还没回应时为空串 */
  openText: string
  done: boolean
  gaps: SayGap[]
}
export function approveView(s: SaySession | null): ApproveView {
  const latest = [...(s?.rounds ?? [])].reverse().find(r => r.status === 'done') ?? null
  const res = latest?.response ?? null
  // ⑩c：写理由那一轮识别出的设计未定也算进缺口（同一改动只记一次）
  const gaps = sayGaps(res)
  for (const u of s?.mark?.check?.response?.undecided ?? [])
    if (!gaps.some(g => g.kind === 'undecided' && g.change === u.change)) gaps.push({ kind: 'undecided', note: u.note, change: u.change })
  return {
    latest,
    open: res ? sayOpenCount(res) : 0,
    openText: res ? sayOpenText(res) : '',
    done: !!res?.done,
    gaps: gaps.filter(g => !(g.kind === 'understanding' && g.change && gaps.some(x => x.kind === 'undecided' && x.change === g.change))),
  }
}

/**
 * 验收 #20：左侧检查单里「说一说」那一行，与右侧认可前说一说同一份（approveView）——
 * 还没对这份设计说过 / 还差 N 条 / 三项都说到了。认可按钮仍由右侧拦，这一行只让左右说法一致。
 */
export function sayChecklistLine(s: SayState, design: string): { state: 'none' | 'open' | 'done'; text: string } {
  const ses = s.session?.purpose === 'approve' && s.session.design === design ? s.session : null
  const v = approveView(ses)
  if (!v.latest) return { state: 'none', text: '说一说：还没说（点「设计认可」先用你的话说一遍）' }
  if (v.done) return { state: 'done', text: '说一说：三项都说到了' }
  return { state: 'open', text: `说一说：${v.openText}` }
}

/**
 * DR-25、SY-7：认可时交给写端点的 say——最终一轮复述（认可理由 = 最后一轮人说的话），轮数，理解缺口（公开），标待定的改动。
 * 还有设计未定、没标待定也没补决定时不给（呈现层先让人二选一）
 */
export function approvePayload(s: SaySession | null, marked: readonly string[] = []): ApproveSay | null {
  const v = approveView(s)
  if (!s || !v.latest) return null
  const final = s.mark?.reason.trim() ? `${v.latest.text}\n\n为什么先认可：${s.mark.reason.trim()}` : v.latest.text
  return approveSay(final, s.rounds.filter(r => r.status === 'done').length, v.done ? [] : v.gaps, [...(s.mark?.pending ?? []), ...marked])
}

/** SY-43（Q2）：没有决定说明、也没标待定的改动——认可端点会拒（409），呈现层先拦并说清楚 */
export const undecidedChanges = (noDecision: readonly string[], s: SaySession | null, marked: readonly string[] = []): string[] =>
  noDecision.filter(k => !marked.includes(k) && !(s?.mark?.pending ?? []).includes(k))

/** ⑩c：还没处理的设计未定（既没标待定、也没回去补决定）——有就不能「仍要认可」以外的路径放行 */
export const unresolvedUndecided = (s: SaySession | null): string[] =>
  approveView(s)
    .gaps.filter(g => g.kind === 'undecided' && g.change && !(s?.mark?.pending ?? []).includes(g.change))
    .map(g => g.change!)

/** ⑬：两个日期相差的天数 */
export const daysBetween = (from: string, to: string) => Math.max(0, Math.round((Date.parse(to.slice(0, 10)) - Date.parse(from.slice(0, 10))) / 86_400_000))
/** 显示用：MM-DD */
export const mmdd = (iso: string) => iso.slice(5, 10)

/** 履历事件（data 线 §3.1 HistoryEvent 的子集；页面只读） */
export interface SayHistoryEvent {
  kind: 'design' | 'commit' | 'tag'
  at: string
  design?: string
  title: string
  changes: { conclusion: string; op: 'add' | 'revise' | 'supersede' | 'retire'; from?: number; to?: number }[]
  map?: { added: string[]; changed: string[]; removed: string[] }
}

/**
 * SY-35（议）：回到项目的回忆题——离开期间（上次来 → 现在）的履历事件出题，至多 3 题：
 * ① 在地图上点选：这段时间被改过的模块（地图改动的并集）；② 用一句话说：哪条结论被修订 / 取代了、为什么；③ 用一句话说：核对多出来的件大概落在哪一层。
 * 没有事件就不出题（不出回忆卡）
 */
export function recallQuestions(events: readonly SayHistoryEvent[], todoDelta: number, conclusionText: (id: string) => string = id => id): RecallQuestion[] {
  const out: RecallQuestion[] = []
  const designs = events.filter(e => e.kind === 'design')
  const touched = [...new Set(designs.flatMap(e => [...(e.map?.added ?? []), ...(e.map?.changed ?? []), ...(e.map?.removed ?? [])]))]
  if (touched.length)
    out.push({ kind: 'map', prompt: '这段时间被改过的模块有哪些？', answer: touched, ...(designs[0]?.design ? { ref: designs[0].design } : {}) })
  const rev = designs.flatMap(e => e.changes.filter(c => c.op === 'revise' || c.op === 'supersede').map(c => ({ c, e })))
  if (rev.length) {
    const { c, e } = rev[0]
    out.push({
      kind: 'text',
      prompt: '哪条决策结论被修订了？为什么修订？',
      answer: `${conclusionText(c.conclusion)}——经设计「${e.title}」${c.op === 'revise' ? '修订' : '取代'}`,
      ...(e.design ? { ref: e.design } : {}),
    })
  }
  if (todoDelta > 0)
    out.push({ kind: 'text', prompt: `核对多出来的 ${todoDelta} 件，大概落在哪一层？`, answer: '打开「核对」按层看（侧栏模块树的 ⚠ 是同一批）' })
  return out
}

// ───────────────────────── 端口与协调者 ─────────────────────────

/** 个人记录端口（SY-9，/me/<项目>/*；同步适配器 state/sync/personal.ts 实现，测试注入假的） */
/** 一段推迟的回忆（N-03）：保存的起 → 止，与这一段里答过的题号 */
export interface LaterStretch {
  from: string
  to: string
  answered: string[]
}

/** N-03：题号所在的段（`<起>→<止>#<序号>` 的前半） */
export const stretchOfId = (id: string): { from: string; to: string } | null => {
  const m = /^(.*)→(.*)#\d+$/.exec(id)
  return m ? { from: m[1], to: m[2] } : null
}

/**
 * R-11、N-03（SY-42）：还欠着的「稍后」——每一段（recall-later 的起 → 止）各算各的，按起点排。
 * 已答的题按题号收，从这一段第一次「稍后」起都算（暂停前答的也算）；题号带着段，不用按时间截。
 * 这一段还剩几题由调用方按保存的起 → 止重出题后减去已答得出；剩 0 就是答完了。
 */
export async function pendingLater(personal: PersonalPort, project: string): Promise<LaterStretch[]> {
  const laters = await personal.read(project, 'recall-later').catch(() => [])
  const recalls = (await personal.read(project, 'recall').catch(() => [])).filter(r => r.mode !== 'selftest')
  const byKey = new Map<string, LaterStretch>()
  for (const l of laters) {
    if (typeof l.from !== 'string' || !l.from) continue
    const from = l.from.slice(0, 10)
    const to = String(l.to ?? '').slice(0, 10)
    const key = `${from}→${to}`
    if (byKey.has(key)) continue
    const answered = recalls.map(r => (typeof r.qid === 'string' ? r.qid : '')).filter(q => q.startsWith(`${key}#`))
    byKey.set(key, { from, to, answered })
  }
  return [...byKey.values()].sort((a, b) => a.from.localeCompare(b.from) || a.to.localeCompare(b.to))
}

/** 下一天（YYYY-MM-DD） */
const nextDay = (d: string) => new Date(Date.parse(`${d}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10)

export interface PersonalPort {
  append(project: string, rec: { kind: string; [k: string]: unknown }): Promise<void>
  read(project: string, kind?: string): Promise<{ at: string; kind: string; [k: string]: unknown }[]>
  /** 记一次来访，返回上一次来的时间 */
  visit(project: string): Promise<string | null>
}
export const NO_PERSONAL: PersonalPort = { append: async () => {}, read: async () => [], visit: async () => null }

export interface SayInputs {
  project: string | undefined
  transport: AgentTransport
  personal: PersonalPort
  /** 说一说的主语：对话的锚点与人话名（与「问一问」同一个主语） */
  anchor: () => Anchor
  anchorLabel: () => string
  /** 履历（data 线 /api/history；读不到为空） */
  history?: () => Promise<SayHistoryEvent[]>
  /** AP-71：往下追——锚点（pr:<ID>）落到的模块（data 线 /api/trace，读不到为空）：猜一猜揭晓的口径 */
  trace?: (anchor: string) => Promise<string[]>
  /** 核对件数（desk.todo）与结论文字（回忆题的参考答案） */
  todoCount?: () => number
  /** SY-43（Q2）：打开的设计里没有决定说明的改动项键（desk.edit.noDecision） */
  noDecision?: () => readonly string[]
  /** 验收 #21：打开的设计已认可时，认可记录里标待定的改动（say.pending）；没认可为 null */
  acceptedSay?: () => { design: string; pending: readonly string[] } | null
  /** 关系 → 两端模块（改动项键是关系时，贴身记号落在两端） */
  relationEnds?: (id: string) => readonly string[]
  /** 验收 B1：设计草图里的上下文（编辑会话构造；不在设计草图里为 null）——锚点是草图根或草图里新建的模块时，服务端凭它放行 */
  sketch?: () => SketchContext | null
  conclusionText?: (id: string) => string
  now?: () => string
}

export function createSay(i: SayInputs) {
  const session = Math.random().toString(36).slice(2, 10)
  const state: ShallowRef<SayState> = shallowRef(EMPTY_SAY)
  let seq = 0
  const nextTurn = () => `say-${session}-${++seq}`
  /** 当前说一说那份设计在检查单里标待定的改动 */
  const marked = () => {
    const d = state.value.session?.design
    return d ? (state.value.pending[d] ?? []) : []
  }
  const dispatch = (a: SayAction) => void (state.value = sayTransition(state.value, a))
  const marks = computed<Record<string, SayMark>>(() => {
    const acc = i.acceptedSay?.() ?? null
    const base = acc ? acceptMarks(acc.pending, state.value.notSaid[acc.design] ?? [], i.relationEnds) : {}
    return { ...base, ...sayMarks(state.value) }
  })
  // 推送只在第一次发出说一说时订阅（没说过就不占推送通道）
  let unsubscribe: (() => void) | null = null
  const listen = () => {
    if (unsubscribe || !i.project) return
    unsubscribe = i.transport.subscribe(i.project, e => {
      const before = state.value
      dispatch({ type: 'event', event: e })
      const s = state.value.session
      // SY-9：每一轮说完存进个人记录（只给本人）
      if (s && before.session && e.type === 'done' && i.project) {
        const r = s.rounds.find(x => x.turn === e.turn && x.status === 'done')
        if (r && before.session.rounds.find(x => x.turn === e.turn)?.status === 'running')
          void i.personal
            .append(i.project, {
              kind: 'say',
              purpose: s.purpose,
              subject: s.label,
              ...(s.design ? { design: s.design } : {}),
              round: r.n,
              text: r.text,
              response: r.response,
            })
            .catch(() => {})
      }
    })
  }

  function post(turn: string, text: string, purpose: SayPurpose) {
    const s = state.value.session
    if (!s || !i.project) return
    listen()
    const previous = [...s.rounds].reverse().find(r => r.status === 'done' && r.turn !== turn)?.response ?? null
    const round = purpose === 'reason' ? s.rounds.length + 1 : (s.rounds.find(r => r.turn === turn)?.n ?? 1)
    // B1：在设计草图里说，带上同设计的草图上下文（认可前说的是本设计；讲给自己听时也锚到所在的设计）
    const sk = i.sketch?.() ?? null
    const design = s.design ?? sk?.design
    const sketch = sk && sk.design === design ? sk : null
    void i.transport
      .turn(i.project, {
        session,
        turn,
        mode: 'say',
        anchor: s.anchor,
        text,
        images: [],
        ...(design ? { design } : {}),
        ...(sketch ? { sketch } : {}),
        say: { purpose, round, previous },
      })
      .then(r => {
        if (!r.ok) dispatch({ type: 'event', event: { turn, type: 'error', message: r.error } })
      })
  }

  function answering(): boolean {
    const s = state.value
    const r = s.recall
    return s.predict?.phase === 'answer' || (!!r && r.questions[r.at]?.kind === 'map' && !r.answers[r.at].revealed)
  }

  /** N-03：「待回忆」按段各记一条 recall-later（段取自题号；没有题号的按整批的起 → 止） */
  function recordLater() {
    const p = state.value.pendingRecall
    if (!p || !i.project) return
    const count = new Map<string, { from: string; to: string; n: number }>()
    for (const q of p.questions) {
      const st = (q.id && stretchOfId(q.id)) || { from: p.from, to: p.to }
      const k = `${st.from}→${st.to}`
      const c = count.get(k) ?? { ...st, n: 0 }
      c.n++
      count.set(k, c)
    }
    for (const c of count.values()) void i.personal.append(i.project, { kind: 'recall-later', from: c.from, to: c.to, count: c.n }).catch(() => {})
  }

  return {
    state,
    dispatch,
    setBarMode: (mode: 'ask' | 'say') => dispatch({ type: 'setBarMode', mode }),
    /** ⑫：讲给自己听——主语是当前主语 */
    startAny() {
      dispatch({ type: 'start', purpose: 'any', anchor: i.anchor(), label: i.anchorLabel() })
    },
    /** ⑩a：认可前说一说（对着一份设计） */
    startApprove(design: string, label: string) {
      dispatch({ type: 'start', purpose: 'approve', anchor: i.anchor(), label, design })
    },
    /** 对话条在「说一说」下发出：没有开着的说一说就按当前主语开一个 */
    send(text: string) {
      if (!state.value.session) dispatch({ type: 'start', purpose: 'any', anchor: i.anchor(), label: i.anchorLabel() })
      const turn = nextTurn()
      const before = state.value
      dispatch({ type: 'send', turn, text })
      if (state.value !== before) post(turn, text.trim(), state.value.session!.purpose)
    },
    stop() {
      const s = state.value.session
      const r = s?.rounds.find(x => x.status === 'running') ?? (s?.mark?.check?.status === 'running' ? s.mark.check : null)
      if (r && i.project) void i.transport.stop(i.project, r.turn)
    },
    close: () => dispatch({ type: 'close' }),
    /** ⑫：存为我的理解（只给本人） */
    async saveUnderstanding() {
      const s = state.value.session
      const r = [...(s?.rounds ?? [])].reverse().find(x => x.status === 'done')
      if (!s || !r || !i.project) return
      await i.personal.append(i.project, { kind: 'understanding', subject: s.label, anchor: s.anchor, text: r.text })
      dispatch({ type: 'saved' })
    },
    openMark: () => dispatch({ type: 'openMark' }),
    closeMark: () => dispatch({ type: 'closeMark' }),
    setReason: (text: string) => dispatch({ type: 'setReason', text }),
    /** ⑩c：理由交给智能体识别「设计未定」 */
    checkReason() {
      const turn = nextTurn()
      const before = state.value
      dispatch({ type: 'checkReason', turn })
      if (state.value !== before) post(turn, state.value.session!.mark!.reason.trim(), 'reason')
    },
    markPending: (changes: string[]) => dispatch({ type: 'markPending', changes }),
    approveView: () => approveView(state.value.session),
    approvePayload: () => approvePayload(state.value.session, marked()),
    unresolved: () => unresolvedUndecided(state.value.session),
    /** Q2：检查单里「标待定」/ 取消（按设计） */
    togglePending: (design: string, key: string) => dispatch({ type: 'togglePending', design, key }),
    pendingOf: (design: string): readonly string[] => state.value.pending[design] ?? [],
    /** Q2：没有决定说明、也没标待定的改动（有就不能确认认可） */
    undecidedChanges: () => undecidedChanges(i.noDecision?.() ?? [], state.value.session, marked()),
    // ── 猜一猜 ──
    startPredict: (p: { principle: string; name: string; text: string; review?: boolean }) =>
      dispatch({ type: 'startPredict', principle: p.principle, name: p.name, text: p.text, review: !!p.review }),
    togglePick: (module: string) => dispatch({ type: 'togglePick', module }),
    /** 提交并揭晓：expected 是这条原则落到的模块（已记录的关联）；结果存个人记录 */
    reveal(expected: string[]) {
      dispatch({ type: 'reveal', expected })
      const p = state.value.predict
      const res = predictResult(p)
      if (p && res && i.project)
        void i.personal
          .append(i.project, {
            kind: 'predict',
            principle: p.principle,
            picked: p.picked,
            hit: res.hit,
            missed: res.missed,
            extra: res.extra,
            review: p.review,
          })
          .catch(() => {})
    },
    /** 提交并揭晓：按已记录的关联（往下追的模块）对 */
    async submitPredict() {
      const p = state.value.predict
      if (!p || p.phase !== 'answer') return
      const expected = (await (i.trace?.(`pr:${p.principle}`) ?? Promise.resolve([])).catch(() => [])) as string[]
      if (state.value.predict?.principle !== p.principle) return
      this.reveal(expected)
    },
    endPredict: () => dispatch({ type: 'endPredict' }),
    /** 我的校准：近几次猜牵动的命中率（复习的不计；只给本人） */
    async calibration(): Promise<{ first: number; last: number; n: number } | null> {
      if (!i.project) return null
      const recs = (await i.personal.read(i.project, 'predict')).filter(r => !r.review)
      const rate = (r: Record<string, unknown>) => {
        const hit = (r.hit as unknown[] | undefined)?.length ?? 0
        const all = hit + ((r.missed as unknown[] | undefined)?.length ?? 0) + ((r.extra as unknown[] | undefined)?.length ?? 0)
        return all ? hit / all : 0
      }
      const last5 = recs.slice(-5)
      return last5.length ? { first: rate(last5[0]), last: rate(last5[last5.length - 1]), n: last5.length } : null
    },
    // ── 回到项目与回忆 ──
    /** ⑬：打开项目时记一次来访；离开期间有已实现的设计就给回忆卡（不打断） */
    async enter() {
      if (!i.project) return
      const prev = await i.personal.visit(i.project).catch(() => null)
      const now = i.now?.() ?? new Date().toISOString()
      // R-11（SY-42）：上次点过「稍后」、之后没回忆完的那段恢复成「待回忆」——起点取那条 recall-later 的 from，不受这次来访改写「上次来」影响
      const all = await (i.history?.() ?? Promise.resolve([])).catch(() => [])
      // N-03：每一段推迟的回忆严格按保存的起 → 止重出题，题号与当时相同，去掉这一段答过的（从第一次「稍后」起）
      let restoredTo = ''
      const restored: RecallQuestion[] = []
      for (const st of await pendingLater(i.personal, i.project)) {
        const to = st.to || now.slice(0, 10)
        const qs = withRecallIds(
          st.from,
          to,
          recallQuestions(
            all.filter(e => e.at.slice(0, 10) >= st.from && e.at.slice(0, 10) <= to),
            0,
            i.conclusionText,
          ),
        ).filter(q => !st.answered.includes(q.id!))
        if (!qs.length) continue
        restored.push(...qs)
        if (to > restoredTo) restoredTo = to
      }
      if (restored.length) {
        const from = stretchOfId(restored[0].id!)?.from ?? restoredTo
        dispatch({ type: 'restoreRecall', from, to: restoredTo, questions: restored })
      }
      if (!prev) return
      // N-03：恢复的段之后的新事件按正常路径另外出题——起点是恢复的最后一段的下一天（不看这次来访改写的「上次来」），
      // 但不早于已经整段答完的回忆的下一天
      const doneTo = (await i.personal.read(i.project, 'recall').catch(() => []))
        .filter(r => r.complete === true && r.mode !== 'selftest')
        .reduce((m, r) => (String(r.to ?? '') > m ? String(r.to ?? '') : m), '')
      const base = restoredTo ? nextDay(restoredTo) : prev.slice(0, 10)
      const start = doneTo && nextDay(doneTo) > base ? nextDay(doneTo) : base
      const events = all.filter(e => e.at.slice(0, 10) >= start)
      const designs = events.filter(e => e.kind === 'design')
      if (!designs.length) return
      const later = (await i.personal.read(i.project, 'recall').catch(() => [])).filter(r => String(r.to ?? '') >= now.slice(0, 10))
      if (later.length) return
      const questions = withRecallIds(start, now.slice(0, 10), recallQuestions(events, 0, i.conclusionText))
      dispatch({
        type: 'reentry',
        card: {
          from: start,
          to: now.slice(0, 10),
          days: daysBetween(prev, now),
          designs: designs.length,
          revised: designs.reduce((n, e) => n + e.changes.filter(c => c.op === 'revise' || c.op === 'supersede').length, 0),
          todoDelta: 0,
          questions: questions.length,
        },
        questions,
      })
    },
    later() {
      dispatch({ type: 'later' })
      recordLater()
    },
    /** 先回忆 / 侧栏「待回忆 N 题 ›」 */
    startRecall() {
      const p = state.value.pendingRecall
      if (p) dispatch({ type: 'startRecall', kind: 'recall', from: p.from, to: p.to, questions: p.questions })
    },
    /** 「…」菜单「自测」：按全部履历出题（没有履历时为空，不开） */
    async selfTest(): Promise<boolean> {
      const events = await (i.history?.() ?? Promise.resolve([])).catch(() => [])
      const qs = recallQuestions(events.slice(0, 3), i.todoCount?.() ?? 0, i.conclusionText)
      if (!qs.length) return false
      const now = (i.now?.() ?? new Date().toISOString()).slice(0, 10)
      dispatch({ type: 'startRecall', kind: 'selftest', from: '', to: now, questions: qs })
      return true
    },
    recallPick: (module: string) => dispatch({ type: 'recallPick', module }),
    recallText: (text: string) => dispatch({ type: 'recallText', text }),
    recallReveal(skipped?: boolean) {
      const r = state.value.recall
      dispatch({ type: 'recallReveal', ...(skipped ? { skipped } : {}) })
      const q = r?.questions[r.at]
      const a = state.value.recall?.answers[r?.at ?? 0]
      // 复核 R-11：这一题答完后整段都揭晓了，记 complete——「待回忆」只认它算答完
      const complete = !!state.value.recall?.answers.every(x => x.revealed)
      if (r && q && a && i.project)
        void i.personal
          .append(i.project, {
            kind: 'recall',
            mode: r.kind,
            from: r.from,
            to: r.to,
            prompt: q.prompt,
            picked: a.picked ?? [],
            text: a.text ?? '',
            skipped: !!skipped,
            ...(q.id ? { qid: q.id } : {}),
            ...(complete ? { complete: true } : {}),
          })
          .catch(() => {})
    },
    recallGo: (at: number) => dispatch({ type: 'recallGo', at }),
    pauseRecall() {
      const r = state.value.recall
      dispatch({ type: 'pauseRecall' })
      // R-11：先停在这里也留一条 recall-later，刷新后「待回忆」还在
      if (r?.kind === 'recall') recordLater()
    },
    /** 画布贴身记号的数据（ui-principle 的 NodeMarks 画） */
    /** 贴身记号（NodeMarks 画）：认可后的待定 / 没讲，叠上猜一猜、回忆的作答（作答的优先） */
    marks: () => marks.value,
    /** 验收 #21：认可写好之后——记下没讲到的模块，收起说一说 */
    accepted() {
      const ses = state.value.session
      if (ses?.purpose === 'approve') dispatch({ type: 'accepted', notSaid: notSaidModules(ses, i.relationEnds) })
      else dispatch({ type: 'close' })
    },
    /** 作答期间点模块只切换「猜了」、主语不变（L1-2）：呈现层单击模块先问这里；返回 true 表示已处理 */
    /** 在地图上作答中（猜一猜作答、回忆的地图题未揭晓）：点模块只切换「猜了」，悬停也不出一跳聚焦（验收 #23） */
    answering,
    pick(module: string | null): boolean {
      const s = state.value
      if (!answering()) return false
      // 作答期间点空白 / Esc 不清掉主语
      if (module === null) return true
      dispatch(s.predict?.phase === 'answer' ? { type: 'togglePick', module } : { type: 'recallPick', module })
      return true
    },
    dispose: () => unsubscribe?.(),
  }
}

export type Say = ReturnType<typeof createSay>
export type { ApproveSay }
