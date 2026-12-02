/**
 * 原则与结论的读出口（第二十九轮 AP-70、AP-72、AP-73、AP-75；agent-interface §13、§15）：
 * 命令行、MCP 与页面端点（vite/principlesRoutes.ts）同一个纯函数出数，界面只排版（ADR-0098 决策 4）。
 * 取数（文件、git、文档）在接入层；这里只算。
 */
import { conclusionLabel, normalizeConclusionId, type ConclusionStatus, type HistoryEvent, type PrinciplesIndex } from '../contracts/principles'
import { decisionsOfChange, designConclusions, basisRefProblems } from './basis'
import { isRooted, liveDecisions, type DesignNotes } from '../design/notes'
import type { ModelIndex } from '../types'
import type { AnchorCheck } from './anchors'
import { principlesOf, type PrincipleFinding } from './check'
import { currentVersion, latestVersion, refId, supersededMap, targetVersion, versionStatus } from './index'
import type { ConclusionOp } from './target'

/** 本轮新命令的工具版本（文档头 tool，AP-3） */
export const PRINCIPLES_TOOL = 'arch 0099/1'

/** TD-29 分组：待修 / 待确认 / 提示 */
export const principleGroupOf = (kind: string): 'fix' | 'confirm' | 'hint' =>
  kind === 'principle.ref-old' || kind === 'principle.ref-superseded' ? 'fix' : kind === 'principle.no-landing' ? 'hint' : 'confirm'

const parseStatuses = (s?: string | readonly string[]): Set<ConclusionStatus> | null => {
  const list = (Array.isArray(s) ? s : typeof s === 'string' ? s.split(',') : []).map(x => String(x).trim()).filter(Boolean)
  return list.length ? new Set(list as ConclusionStatus[]) : null
}

/** 被谁取代（接替者要有现行版，CL-5） */
function supersededByOf(p: PrinciplesIndex): Map<string, string> {
  const out = new Map<string, string>()
  const sup = supersededMap([...p.conclusions.values()])
  for (const [id, by] of sup) out.set(id, by)
  return out
}

/** 一条结论展示用的那一版：现行 → 目标 → 最新 */
const shownVersion = (c: Parameters<typeof currentVersion>[0]) => currentVersion(c) ?? targetVersion(c) ?? latestVersion(c)

/** AP-70 `principles`：目标（带原则）、主题（带结论数）、原则（被基于计数、待办）、结论（按筛选）、无落点提示 */
export function principlesView(index: Pick<ModelIndex, 'principles'>, findings: readonly PrincipleFinding[], opts: { theme?: string; status?: string | readonly string[] } = {}) {
  const p = index.principles
  if (!p) return { goals: [], themes: [], principles: [], conclusions: [], sources: [], hints: { noLanding: 0 } }
  const statuses = parseStatuses(opts.status)
  const by = supersededByOf(p)
  const all = [...p.conclusions.values()]
  const live = (id: string) => p.statusOf(id) !== 'superseded'
  const landingCount = (id: string) => p.landings.filter(l => l.conclusion === id).length
  const conclusions = all
    .filter(c => (!opts.theme || c.theme === opts.theme) && (!statuses || statuses.has(p.statusOf(c.id)!)))
    .map(c => {
      const v = shownVersion(c)
      return {
        id: c.id,
        label: conclusionLabel(c.id),
        name: c.name,
        theme: c.theme,
        status: p.statusOf(c.id)!,
        version: v?.v ?? null,
        text: v?.text ?? '',
        basedOn: v?.basedOn ?? [],
        for: v?.for ?? [...new Set(principlesOf(p, c.id).flatMap(pr => p.principles.get(pr)?.for ?? []))],
        landings: landingCount(c.id),
        supersededBy: by.get(c.id) ?? null,
      }
    })
  const directBy = (pr: string) => all.filter(c => (shownVersion(c)?.basedOn ?? []).some(b => refId(b) === pr))
  return {
    goals: [...p.goals.values()].map(g => ({ ...g, principles: [...p.principles.values()].filter(x => x.for.includes(g.id)).map(x => x.id) })),
    themes: p.themes.map(t => ({ id: t.id, name: t.name, conclusions: all.filter(c => c.theme === t.id && live(c.id)).length })),
    principles: [...p.principles.values()].map(pr => {
      const based = directBy(pr.id)
      const mine = findings.filter(f => f.principles.includes(pr.id))
      return {
        ...pr,
        basedOnBy: {
          current: based.filter(c => p.statusOf(c.id) === 'current').length,
          target: based.filter(c => p.statusOf(c.id) === 'target').length,
          superseded: based.filter(c => p.statusOf(c.id) === 'superseded').length,
        },
        todo: { fix: mine.filter(f => principleGroupOf(f.kind) === 'fix').length, confirm: mine.filter(f => principleGroupOf(f.kind) === 'confirm').length },
      }
    }),
    conclusions,
    sources: p.sources,
    hints: { noLanding: findings.filter(f => f.kind === 'principle.no-landing').length },
  }
}

/** 落点的显示名：模块名、不变式、规则、领域规则编号 */
function landingName(index: Pick<ModelIndex, 'modules'>, ref: string): string {
  let m = /^m:([^#]+)#inv(\d+)$/.exec(ref)
  if (m) return `${index.modules.get(m[1])?.name ?? m[1]} 第 ${m[2]} 条不变式`
  m = /^m:(.+)$/.exec(ref)
  if (m) return index.modules.get(m[1])?.name ?? m[1]
  m = /#rule:(.+)$/.exec(ref)
  if (m) return m[1]
  return ref.replace(/^u:(module:|order:)?/, '')
}

/** AP-70 `conclusion <ID>`：全部版本、状态、取代关系、落点、来源锚点（带状态）、相关待办；不存在返回 null */
export function conclusionView(
  index: Pick<ModelIndex, 'modules' | 'principles'>,
  findings: readonly PrincipleFinding[],
  rawId: string,
  opts: { version?: number; anchors?: AnchorCheck | null } = {},
) {
  const p = index.principles
  const id = normalizeConclusionId(rawId)
  const c = p?.conclusions.get(id)
  if (!p || !c) return null
  const versions = opts.version !== undefined ? c.versions.filter(v => v.v === opts.version) : c.versions
  if (opts.version !== undefined && !versions.length) return null
  // R-01（CL-5、M4）：给了版本时是这一版的状态（现行 / 目标 / 旧版本；整条已取代时都是已取代）
  const status = opts.version !== undefined ? versionStatus(c, opts.version, supersededByOf(p))! : p.statusOf(id)!
  const mine = opts.anchors?.anchors.filter(a => a.owner === `cl:${id}`) ?? []
  const todo = [
    ...findings.filter(f => f.conclusion === id).map(f => `t:${f.key}`),
    ...mine.filter(a => a.todo).map(a => a.todo!),
  ]
  return {
    id,
    label: conclusionLabel(id),
    name: c.name,
    theme: c.theme,
    status,
    versions,
    supersedes: c.supersedes ?? [],
    supersededBy: supersededByOf(p).get(id) ?? null,
    landings: p.landings
      .filter(l => l.conclusion === id)
      .map(l => ({ kind: l.kind, ref: l.ref, name: landingName(index, l.ref), ...(l.version !== undefined ? { version: l.version } : {}) })),
    source: (c.source ?? []).map((a, k) => {
      const s = mine.find(x => x.k === k)
      return { ...a, ...(s ? { status: s.status } : {}) }
    }),
    todo: [...new Set(todo)],
  }
}

/** AP-73 `principles diff --base`：目标、原则、结论的增删改（结论另分修订与取代） */
export function principlesDiff(base: PrinciplesIndex | undefined, head: PrinciplesIndex | undefined) {
  const keys = <T>(m?: Map<string, T>) => new Set(m ? [...m.keys()] : [])
  const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)
  const diffMap = <T>(a?: Map<string, T>, b?: Map<string, T>) => {
    const ka = keys(a)
    const kb = keys(b)
    return {
      added: [...kb].filter(k => !ka.has(k)).sort(),
      changed: [...kb].filter(k => ka.has(k) && !same(a!.get(k), b!.get(k))).sort(),
      removed: [...ka].filter(k => !kb.has(k)).sort(),
    }
  }
  const ca = base?.conclusions
  const cb = head?.conclusions
  const revised: { id: string; from: number; to: number }[] = []
  for (const [id, c] of cb ?? []) {
    const old = ca?.get(id)
    if (!old) continue
    const from = shownVersion(old)?.v ?? 0
    const to = shownVersion(c)?.v ?? 0
    if (to > from) revised.push({ id, from, to })
  }
  const supA = new Set(base ? [...base.conclusions.keys()].filter(id => base.statusOf(id) === 'superseded') : [])
  return {
    goals: diffMap(base?.goals, head?.goals),
    principles: diffMap(base?.principles, head?.principles),
    conclusions: {
      added: [...keys(cb)].filter(k => !ca?.has(k)).sort(),
      revised: revised.sort((a, b) => a.id.localeCompare(b.id)),
      superseded: head ? [...head.conclusions.keys()].filter(id => head.statusOf(id) === 'superseded' && !supA.has(id)).sort() : [],
      removed: [...keys(ca)].filter(k => !cb?.has(k)).sort(),
    },
  }
}

/** AP-72 履历的一个提交：前后两份原则目录 → 结论的变化 */
export function conclusionChanges(before: PrinciplesIndex | undefined, after: PrinciplesIndex | undefined): HistoryEvent['changes'] {
  const d = principlesDiff(before, after)
  return [
    ...d.conclusions.added.map(id => ({ conclusion: id, op: 'add' as const })),
    ...d.conclusions.revised.map(r => ({ conclusion: r.id, op: 'revise' as const, from: r.from, to: r.to })),
    ...d.conclusions.superseded.map(id => ({ conclusion: id, op: 'supersede' as const })),
    ...d.conclusions.removed.map(id => ({ conclusion: id, op: 'retire' as const })),
  ]
}

export interface PrincipleHistoryCommit {
  commit: string
  at: string
  title: string
  before?: PrinciplesIndex
  after?: PrinciplesIndex
  /** 这次提交归档了哪个设计（design.yaml 转 implemented）：同一个提交只算一个设计事件 */
  design?: string
  tags?: string[]
}

export interface PrincipleHistoryDesign {
  id: string
  name: string
  status: string
  at: string
  commit?: string
  ops: readonly ConclusionOp[]
  map?: HistoryEvent['map']
}

/**
 * AP-72 履历（E2、R7）：动过 principles/ 的提交、设计（认可 / 实现 / 放弃）、tag；同一提交既是设计归档又动了 principles/ 时只算一个设计事件。
 * anchor 给了（cl:/pr:/go:）只留涉及它的事件；theme 只留涉及该主题的；最新在前。
 */
export function historyEvents(
  p: PrinciplesIndex | undefined,
  commits: readonly PrincipleHistoryCommit[],
  designs: readonly PrincipleHistoryDesign[],
  opts: { anchor?: string; theme?: string } = {},
): HistoryEvent[] {
  const themeOf = (id: string) => p?.conclusions.get(id)?.theme
  const themesOf = (changes: HistoryEvent['changes']) => [...new Set(changes.map(c => themeOf(c.conclusion)).filter((x): x is string => !!x))]
  const events: HistoryEvent[] = []
  const designCommits = new Set(designs.map(d => d.commit).filter(Boolean))
  for (const c of commits) {
    if (c.design || designCommits.has(c.commit)) continue
    const changes = conclusionChanges(c.before, c.after)
    if (changes.length) events.push({ kind: 'commit', at: c.at, commit: c.commit, title: c.title, themes: themesOf(changes), changes })
    for (const t of c.tags ?? []) events.push({ kind: 'tag', at: c.at, commit: c.commit, tag: t, title: t, themes: [], changes: [] })
  }
  for (const d of designs) {
    const changes: HistoryEvent['changes'] = d.ops.map(o =>
      o.kind === 'revise' ? { conclusion: o.conclusion, op: 'revise', from: (o.v ?? 1) - 1, to: o.v } : { conclusion: o.conclusion, op: o.kind === 'add' ? 'add' : 'supersede' },
    )
    events.push({ kind: 'design', at: d.at, ...(d.commit ? { commit: d.commit } : {}), design: d.id, title: d.name, themes: themesOf(changes), changes, ...(d.map ? { map: d.map } : {}) })
  }
  const a = opts.anchor
  const involves = (e: HistoryEvent): boolean => {
    if (!a) return true
    const m = /^(cl|pr|go):(.+?)(#v\d+)?$/.exec(a)
    if (!m) return false
    const id = m[1] === 'cl' ? normalizeConclusionId(m[2]) : m[2]
    return e.changes.some(ch => {
      if (m[1] === 'cl') return ch.conclusion === id
      if (!p) return false
      const prs = principlesOf(p, ch.conclusion)
      return m[1] === 'pr' ? prs.includes(id) : prs.some(pr => p.principles.get(pr)?.for.includes(id))
    })
  }
  return events
    .filter(e => involves(e) && (!opts.theme || e.themes.includes(opts.theme)))
    .sort((x, y) => y.at.localeCompare(x.at) || (y.commit ?? '').localeCompare(x.commit ?? ''))
}

/**
 * AP-75 `say-context`：说一说的材料——改动项（带覆盖它的决定）、要揭示的模块（直接 + 一跳）、决定（带依据与是否无根）、
 * 涉及的结论（现行 / 目标）与原则、没有决定说明的改动（SY-13）。
 */
export function sayContext(
  index: Pick<ModelIndex, 'modules' | 'relations' | 'principles'>,
  design: string,
  notes: DesignNotes,
  changes: readonly { key: string; summary: string; modules: readonly string[] }[],
) {
  const p = index.principles
  const decisions = liveDecisions(notes)
  const direct = [...new Set(changes.flatMap(c => c.modules))]
  const hop = new Set<string>()
  for (const r of index.relations.values()) {
    if (direct.includes(r.from) && !direct.includes(r.to)) hop.add(r.to)
    if (direct.includes(r.to) && !direct.includes(r.from)) hop.add(r.from)
  }
  const nameOf = (id: string) => index.modules.get(id)?.name ?? id
  const own = designConclusions(design, notes)
  const cited = new Set<string>()
  const prins = new Set<string>()
  for (const d of decisions) {
    const b = d.basis
    for (const x of [...(b?.basedOn ?? []), ...(b?.revises ? [b.revises] : []), ...(b?.supersedesConclusions ?? [])]) {
      const id = refId(x)
      if (p?.principles.has(id)) prins.add(id)
      else cited.add(id)
    }
  }
  for (const id of cited) for (const pr of p ? principlesOf(p, id) : []) prins.add(pr)
  return {
    design,
    changes: changes.map(c => ({ key: c.key, text: c.summary, decisions: decisionsOfChange(notes, c.key) })),
    reveal: [
      ...direct.filter(id => index.modules.has(id)).map(id => ({ id, name: nameOf(id), why: 'direct' as const })),
      ...[...hop].filter(id => index.modules.has(id)).map(id => ({ id, name: nameOf(id), why: 'one-hop' as const })),
    ],
    decisions: decisions.map(d => ({
      id: d.id,
      question: d.question,
      choice: d.choice,
      basis: d.basis ?? null,
      unrooted: !isRooted(d),
      ...(p && d.basis ? { problems: basisRefProblems(p, d, own, design, notes).map(x => ({ kind: x.kind, ref: x.ref })) } : {}),
    })),
    conclusions: [...cited]
      .filter(id => p?.conclusions.has(id))
      .map(id => {
        const c = p!.conclusions.get(id)!
        const v = shownVersion(c)
        return { id, status: p!.statusOf(id)!, version: v?.v ?? null, text: v?.text ?? '' }
      }),
    principles: [...prins].filter(id => p?.principles.has(id)).map(id => ({ id, name: p!.principles.get(id)!.name })),
    noDecision: changes.filter(c => !decisionsOfChange(notes, c.key).length).map(c => c.key),
  }
}
