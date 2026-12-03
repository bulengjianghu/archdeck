/**
 * 依据（C4，EV-1–EV-7，agent-interface §6）：`arch evidence <锚点>`、MCP evidence 与界面「依据 ›」同一个函数 evidenceOf，界面不加工（ADR-0098 决策 4）。
 * 锚点 `<种类>:<键>[@<上下文>]`：m 模块、r 关系、d 依赖、b 本层模块对、t 待办、x 设计偏差（须 @design:）、f 文件[:行]、u 规则。
 * 第一层原样：items 只有 model（路径:行 + 原文）、fact（文件:行、形态、承载；缺的 missing）、rule（编号 + 原文）、check（工具 + 原始输出）四种，次序固定（EV-3）。
 * 取数（读描述、代码事实、lint）在接入层，这里只按锚点挑、排、写结论。
 */
import type { EvidenceContext, EvidenceDoc, EvidenceItem, EvidenceSubject, ModuleRef } from '../contracts/agentInterface'
import { EVIDENCE_ITEM_ORDER } from '../contracts/agentInterface'
import type { Carrier, GovernanceReport, FileDep } from '../governance/types'
import { carrierNote } from '../governance'
import type { Issue, ModelIndex, RawFile } from '../types'

export type EvidenceAnchorKind = 'm' | 'r' | 'd' | 'b' | 't' | 'x' | 'f' | 'u'
export const EVIDENCE_ANCHOR_KINDS: readonly EvidenceAnchorKind[] = ['m', 'r', 'd', 'b', 't', 'x', 'f', 'u']

export type AnchorContext = { kind: 'current' } | { kind: 'commit'; commit: string } | { kind: 'design'; design: string }

export interface EvidenceAnchor {
  kind: EvidenceAnchorKind
  key: string
  context: AnchorContext
  /** 原样（command、copyRef 用） */
  raw: string
}

/** EV-1：解析锚点；解析不了给原因（退出 2、anchor） */
export function parseAnchor(s: string): EvidenceAnchor | { error: string } {
  const raw = s.trim()
  const m = /^([a-z]):(.+)$/s.exec(raw)
  if (!m) return { error: `锚点要写成 <种类>:<键>[@<上下文>]，种类是 ${EVIDENCE_ANCHOR_KINDS.join(' / ')}` }
  const kind = m[1] as EvidenceAnchorKind
  if (!EVIDENCE_ANCHOR_KINDS.includes(kind)) return { error: `不认识的锚点种类「${m[1]}」（可用：${EVIDENCE_ANCHOR_KINDS.join(' / ')}）` }
  const at = m[2].lastIndexOf('@')
  const key = (at >= 0 ? m[2].slice(0, at) : m[2]).trim()
  const ctxRaw = at >= 0 ? m[2].slice(at + 1).trim() : 'current'
  if (!key) return { error: '锚点缺少键' }
  let context: AnchorContext
  if (ctxRaw === 'current' || ctxRaw === '') context = { kind: 'current' }
  else if (ctxRaw.startsWith('design:') && ctxRaw.length > 7) context = { kind: 'design', design: ctxRaw.slice(7) }
  else if (/^[0-9a-f]{4,40}$/i.test(ctxRaw)) context = { kind: 'commit', commit: ctxRaw }
  else return { error: `锚点的上下文「${ctxRaw}」要是提交号、design:<设计 ID> 或 current` }
  if (kind === 'x' && context.kind !== 'design') return { error: 'x 锚点（设计偏差）要带 @design:<设计 ID>' }
  if ((kind === 'd' && !key.includes('->')) || (kind === 'b' && !key.includes('=>'))) return { error: kind === 'd' ? 'd 锚点的键写成 <依赖方>-><被依赖方>' : 'b 锚点的键写成 <节点>=><节点>' }
  return { kind, key, context, raw }
}

/** 取数的结果（接入层给）：同一份描述、代码事实、lint 输出 */
export interface EvidenceCore {
  project: string
  /** 描述目录相对仓库的前缀，如 model/media-web-player（items[].path 用） */
  modelPrefix: string
  index: ModelIndex
  /** 描述文件原文（含设计草图，路径相对描述目录） */
  files: readonly RawFile[]
  /** 代码事实；不可得时 null，并在 factsNote 写原因 */
  report: GovernanceReport | null
  factsNote?: string
  /** lint:model 的问题（原始） */
  issues: readonly Issue[]
  /** 上下文的提交号（当前版本的源码提交） */
  commit?: string | null
  /** x 锚点：设计偏差的原始核验条目 */
  deviations?: readonly { key: string; code: string; message: string }[]
  /**
   * K5d：交互的承载判定（与对照态同一份 carriersOf）；给了时交互按承载分类——无承载、缺段算缺代码依据，不在其中的算暂时核不了（与对照态 K26–K29 一致）。
   * 不给时按交互的证实状态（K5、K6）分类
   */
  carriers?: ReadonlyMap<string, Carrier>
}

const within = (x: string, m: string) => x === m || x.startsWith(`${m}.`)

/** 描述文件里一个 ID 所在的那几行（`id: <ID>` 起，到同一缩进的下一条为止，最多 12 行） */
function modelItems(core: EvidenceCore, id: string): EvidenceItem[] {
  const out: EvidenceItem[] = []
  const re = new RegExp(`(^|[\\s{,])id:\\s*['"]?${id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}['"]?(\\s*[,}]|\\s*$)`)
  for (const f of core.files) {
    const lines = f.text.split('\n')
    const k = lines.findIndex(l => re.test(l))
    if (k < 0) continue
    const indent = (lines[k].match(/^\s*/)?.[0].length ?? 0) + (lines[k].trimStart().startsWith('- ') ? 0 : -2)
    let end = k
    for (let j = k + 1; j < lines.length && j < k + 12; j++) {
      const l = lines[j]
      if (!l.trim()) break
      const ind = l.match(/^\s*/)?.[0].length ?? 0
      if (ind <= Math.max(indent, 0) && (l.trimStart().startsWith('- ') || ind < Math.max(indent, 0))) break
      end = j
    }
    out.push({ kind: 'model', path: `${core.modelPrefix}/${f.path}`, line: k + 1, endLine: end + 1, text: lines.slice(k, end + 1).join('\n') })
  }
  return out
}

const factOf = (d: FileDep, carriedBy: string | null = null): EvidenceItem => ({ kind: 'fact', file: d.from, line: d.line, form: d.kind, carriedBy, missing: false })

/** 两组模块之间的代码依赖（模块级）的文件证据 */
function depsBetween(core: EvidenceCore, from: string, to: string): FileDep[] {
  if (!core.report) return []
  const out: FileDep[] = []
  for (const d of core.report.moduleDeps.values()) if (within(d.from, from) && within(d.to, to)) out.push(...d.files)
  return out
}

/** EV-14（第二十八轮波 3，议）：结论按差异分类计条——缺代码依据（交互未证实）、没写进描述（代码依赖没有关系解释）、违反规则、暂时核不了（不判定） */
interface Tally {
  missing: number
  undescribed: number
  violation: number
  unjudged: number
}
const newTally = (): Tally => ({ missing: 0, undescribed: 0, violation: 0, unjudged: 0 })

function relationEvidence(core: EvidenceCore, rid: string, tally?: Tally): EvidenceItem[] {
  const out: EvidenceItem[] = [...modelItems(core, rid)]
  const rel = core.index.relations.get(rid)
  if (!core.report || !rel) return out
  const c = core.report.relations.get(rid)
  if (core.carriers) {
    // 与对照态同一套分类：无承载、缺段 = 缺代码依据（缺的段原样写出来）；不在承载里 = 暂时核不了
    const k = core.carriers.get(rid)
    if (!k) {
      if (tally) tally.unjudged++
    } else if (k.verdict === 'none' || k.verdict === 'partial') {
      if (tally) tally.missing++
      if (c?.status === 'confirmed') {
        for (const key of c.deps) for (const f of core.report.moduleDeps.get(key)?.files ?? []) out.push(factOf(f, `r:${rid}`))
      }
      out.push({ kind: 'fact', file: null, line: null, form: null, carriedBy: `r:${rid}`, missing: true, expected: carrierNote(core.index, k) })
      return out
    }
  } else if (tally && c && c.status !== 'confirmed') tally[c.status === 'skipped' ? 'unjudged' : 'missing']++
  if (c?.status === 'confirmed') {
    for (const key of c.deps) for (const f of core.report.moduleDeps.get(key)?.files ?? []) out.push(factOf(f, `r:${rid}`))
  } else
    out.push({
      kind: 'fact',
      file: null,
      line: null,
      form: null,
      carriedBy: `r:${rid}`,
      missing: true,
      expected: c?.via ? `经 ${c.via} 的承载（不判定）` : `${rel.from} → ${rel.to} 的代码依赖`,
    })
  return out
}

function ruleItems(core: EvidenceCore, ids: Iterable<string>): EvidenceItem[] {
  const src = core.files.find(f => /(^|\/)rules\.ya?ml$/.test(f.path))
  const out: EvidenceItem[] = []
  for (const id of new Set(ids)) {
    const lines = src?.text.split('\n') ?? []
    const k = lines.findIndex(l => new RegExp(`\\b${id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`).test(l))
    out.push({ kind: 'rule', id, title: id, raw: k >= 0 ? lines.slice(k, Math.min(lines.length, k + 4)).join('\n') : '' })
  }
  return out
}

const checkItems = (core: EvidenceCore, needles: readonly string[]): EvidenceItem[] =>
  core.issues
    .filter(i => needles.some(n => i.message.includes(n) || i.path?.includes(n)))
    .map(i => ({ kind: 'check' as const, tool: 'lint:model', code: i.code, raw: `${i.severity} ${i.code} ${i.message}` }))

const ref = (core: EvidenceCore, id: string): ModuleRef => ({ id, name: core.index.modules.get(id)?.name ?? id })

/** EV-2：一个锚点的依据 */
export function evidenceOf(core: EvidenceCore, a: EvidenceAnchor): EvidenceDoc {
  const items: EvidenceItem[] = []
  const todo: string[] = []
  const tally = newTally()
  let subject: EvidenceSubject
  let human: string
  const violationsOf = (from: string, to: string) => core.report?.violations.filter(v => v.status !== 'allowed' && within(v.from, from) && within(v.to, to)) ?? []
  const depsCase = (from: string, to: string, pair: boolean) => {
    // 描述里两端之间的关系
    const rels = [...core.index.relations.values()].filter(r => within(r.from, from) && within(r.to, to))
    for (const r of rels) items.push(...relationEvidence(core, r.id, tally))
    const deps = depsBetween(core, from, to)
    tally.undescribed += core.report?.undescribed.filter(d => within(d.from, from) && within(d.to, to)).length ?? 0
    const carried = new Set(items.filter(i => i.kind === 'fact' && !i.missing).map(i => `${(i as { file: string }).file}:${(i as { line: number }).line}`))
    for (const d of deps) if (!carried.has(`${d.from}:${d.line}`)) items.push(factOf(d))
    const vs = violationsOf(from, to)
    tally.violation += vs.length
    items.push(...ruleItems(core, vs.map(v => v.kind)))
    for (const v of vs) todo.push(`t:violation:${v.from}->${v.to}`)
    if (deps.length && !rels.length) todo.push(`t:undescribed:${from}->${to}`)
    for (const r of rels) if (core.report?.relations.get(r.id)?.status === 'unconfirmed') todo.push(`t:fact.unconfirmed:${r.id}`)
    items.push(...checkItems(core, [...rels.map(r => r.id), `${from}->${to}`]))
    subject = { kind: pair ? 'pair' : 'dependency', from: ref(core, from), to: ref(core, to) }
    human = `${ref(core, from).name} ${pair ? '⇄' : '→'} ${ref(core, to).name}`
  }
  switch (a.kind) {
    case 'm': {
      subject = { kind: 'module', module: ref(core, a.key) }
      human = ref(core, a.key).name
      items.push(...modelItems(core, a.key))
      items.push(...checkItems(core, [a.key]))
      break
    }
    case 'r': {
      const rel = core.index.relations.get(a.key)
      subject = { kind: 'relation', id: a.key, from: ref(core, rel?.from ?? '?'), to: ref(core, rel?.to ?? '?') }
      human = rel ? `${ref(core, rel.from).name} → ${ref(core, rel.to).name}` : a.key
      items.push(...relationEvidence(core, a.key, tally))
      if (core.report?.relations.get(a.key)?.status === 'unconfirmed') todo.push(`t:fact.unconfirmed:${a.key}`)
      items.push(...checkItems(core, [a.key]))
      break
    }
    case 'd': {
      const [from, to] = a.key.split('->').map(x => x.trim())
      depsCase(from, to, false)
      break
    }
    case 'b': {
      // 批 4（CV-7）：处的键是视图节点对，框外一端写成 `boundary:<模块>`——依据按模块认（同 CLI 手写的 b:<模块>=><模块>）
      const [from, to] = a.key.split('=>').map(x => x.trim().replace(/^boundary:/, ''))
      depsCase(from, to, true)
      break
    }
    case 't': {
      // 待办稳定键（0093 desk.todo 的 key = 返工项 id `<类别>:<根因键>`）；旧写法 violation:a->b、fact.unconfirmed:<关系> 照认
      const k = a.key
      const cat = k.slice(0, k.indexOf(':'))
      const rest = k.slice(k.indexOf(':') + 1)
      const pair = /^([^:]+)->([^:]+)$/.exec(rest)
      const grouped = /^[^:]+:([^:]+):(.*):\*->(.+)$/.exec(rest)
      if ((cat === 'unconfirmed' || cat === 'fact.unconfirmed') && core.index.relations.has(rest)) items.push(...relationEvidence(core, rest, tally))
      else if ((cat === 'violation' || cat === 'undescribed') && pair) depsCase(pair[1], pair[2], false)
      else if (cat === 'violation' && grouped && core.report) {
        // U6 合并后的一条违规：同一规则、同一被依赖方的全部依赖方
        const vs = core.report.violations.filter(v => v.status !== 'allowed' && v.kind === grouped[1] && v.at === grouped[2] && v.to === grouped[3])
        tally.violation += vs.length
        for (const v of vs) for (const f of v.files) items.push(factOf(f))
        items.push(...ruleItems(core, vs.map(v => v.kind)))
      } else if (core.index.modules.has(rest)) items.push(...modelItems(core, rest))
      items.push(...checkItems(core, [rest]))
      subject = { kind: 'todo', key: k }
      human = k
      todo.push(`t:${k}`)
      break
    }
    case 'x': {
      const design = (a.context as { design: string }).design
      const i = a.key.indexOf(':')
      const entity = i >= 0 ? a.key.slice(i + 1) : a.key
      subject = { kind: 'deviation', deviation: a.key, entity, design }
      human = `设计 ${design} 的偏差 ${a.key}`
      items.push(...modelItems({ ...core, files: core.files.filter(f => f.path.startsWith(`designs/${design}/`)) }, entity))
      for (const d of core.deviations ?? []) if (d.key === a.key) items.push({ kind: 'check', tool: 'sketch-check', code: d.code, raw: d.message })
      break
    }
    case 'f': {
      const mm = /^(.*?)(?::(\d+))?$/.exec(a.key)!
      const file = mm[1]
      const line = mm[2] ? Number(mm[2]) : undefined
      subject = { kind: 'file', file, ...(line ? { line } : {}) }
      human = a.key
      if (core.report) for (const d of core.report.moduleDeps.values()) for (const f of d.files) if (f.from === file && (!line || f.line === line)) items.push(factOf(f))
      items.push(...checkItems(core, [file]))
      break
    }
    case 'u': {
      subject = { kind: 'rule', id: a.key }
      human = `规则 ${a.key}`
      items.push(...ruleItems(core, [a.key]))
      for (const v of core.report?.violations.filter(v => v.kind === a.key && v.status !== 'allowed') ?? []) {
        for (const f of v.files.slice(0, 3)) items.push(factOf(f))
        todo.push(`t:violation:${v.from}->${v.to}`)
      }
      break
    }
  }
  // 同一条依据只列一次（多条关系、多个依赖键可能落到同一行）
  const seen = new Set<string>()
  const unique = items.filter(x => {
    const k = JSON.stringify(x)
    return seen.has(k) ? false : (seen.add(k), true)
  })
  items.length = 0
  items.push(...unique)
  items.sort((x, y) => EVIDENCE_ITEM_ORDER.indexOf(x.kind) - EVIDENCE_ITEM_ORDER.indexOf(y.kind))
  const context: EvidenceContext =
    a.context.kind === 'design' ? a.context : a.context.kind === 'commit' ? a.context : { kind: 'current', commit: core.commit ?? null }
  return {
    anchor: a.raw,
    context,
    subject: subject!,
    conclusion: conclusionOf(items, core, tally),
    items,
    todo: [...new Set(todo)],
    command: `npm run arch -- evidence '${a.raw}' --project ${core.project} --json`,
    copyRef: `架构台 ${core.project} · ${human!}（${a.raw}）· arch evidence '${a.raw}'`,
  }
}

/**
 * 结论先行（EV-4、EV-14）：有差异时先写差异分类——「本处差异 N 条：缺代码依据 a、没写进描述 b、违反规则 c；另 k 条暂时核不了」（与对照态同一套分类）；
 * 再写依据的构成「依据：描述 N 处；代码事实 M 条；规则…；检查…」；没有依据时写原因。
 */
function conclusionOf(items: readonly EvidenceItem[], core: EvidenceCore, t: Tally = newTally()): string {
  if (!items.length) return `没有找到依据：${core.report ? '描述、代码事实与检查里都没有这一处' : (core.factsNote ?? '代码事实不可得，描述与检查里也没有这一处')}`
  const n = (k: EvidenceItem['kind']) => items.filter(i => i.kind === k).length
  const missing = items.filter(i => i.kind === 'fact' && i.missing).length
  const diffs = [
    t.missing ? `缺代码依据 ${t.missing}` : '',
    t.undescribed ? `没写进描述 ${t.undescribed}` : '',
    t.violation ? `违反规则 ${t.violation}` : '',
  ].filter(Boolean)
  const total = t.missing + t.undescribed + t.violation
  const head = total ? `本处差异 ${total} 条：${diffs.join('、')}${t.unjudged ? `；另 ${t.unjudged} 条暂时核不了` : ''}` : t.unjudged ? `${t.unjudged} 条暂时核不了` : ''
  const parts = [
    n('model') ? `描述 ${n('model')} 处` : '',
    n('fact') ? `代码事实 ${n('fact') - missing} 条${missing && !t.missing ? `、缺代码依据 ${missing}` : ''}` : '',
    n('rule') ? `规则 ${n('rule')} 条` : '',
    n('check') ? `检查 ${n('check')} 条` : '',
  ].filter(Boolean)
  const basis = `依据：${parts.join('；')}${core.report ? '' : `；${core.factsNote ?? '代码事实不可得'}`}`
  return head ? `${head} · ${basis}` : basis
}
