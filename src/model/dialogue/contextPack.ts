/**
 * 上下文包（DL-14，ADR-0063 §7.1「上下文包」）：每一轮交给 agent 的一份 JSON——锚点、题解、骨架字段、代码事实摘要、可用查询说明、
 * 贴的图片；重讲另带题解模板要点与已有的讲法要求（DL-8）。锚点跟着视图区的主语（第二十七轮审核 F4，ADR-0092 DL-102）：模块（含下钻后的父模块）/ 步骤 /
 * 系统 / 关系 / 束 / 场景 / 其他对象，只有真的没有主语时为无；每种都把名字与要紧的上下文（两端、成员关系、条数）带进包里。
 * 骨架字段只摘描述原文（AI 拿去理解，答案里要引用时写 {模块, 字段}，DL-13）；代码事实由接入层算好传进来（换一个前端照样要，所以在模型层）。
 */
import { invariantsOf, summaryOf } from '../contract'
import { explainerOf } from '../explainer/lookup'
import type { ModelIndex, SketchDef } from '../types'
import { SKETCH_PATCH_KEYS as PATCH_KEYS } from '../intent/types'
import { DIAGRAM_LIMITS } from './diagram'
import { CITE_FIELDS, MAX_ANSWER_OPTIONS } from './protocol'
import { explainSection, type ExplainContext, type ExplainSection } from './explainer'
import { SAY_OUTPUT, saySection, type SayPackInput, type SayPackSection } from './say'

/** 锚点（DA-2；第二十七轮 F4 扩到视图区的每种主语）：下一句话带着哪个主语；没有主语时为 none */
export type Anchor =
  /** sheet：草图里的锚点所在的那张草图（挂载点）；没有选中框时锚在这张草图的挂载点上（DA-2：草图里总有锚点） */
  | { kind: 'module'; module: string; sheet?: string }
  | { kind: 'step'; scenario: string; frame: string; from: string; to: string; label?: string }
  /** F4：根层无选中——整个系统 */
  | { kind: 'system' }
  /** F4：一条关系 */
  | { kind: 'relation'; relation: string }
  /** F4：一束（画布上两个视图节点之间同一方向的全部线，选中键 b:），level 是所在层次 */
  | { kind: 'pair'; from: string; to: string; level: string }
  /** F4：回放中的场景（没有选中步骤时） */
  | { kind: 'scenario'; scenario: string }
  /** F4：其他对象（文件、代码依赖、端口、参与者、耦合、环、视图边…）：ref = `<种类>:<ID>` */
  | { kind: 'object'; ref: string }
  | { kind: 'none' }

/** F4：锚点的种类（接入层校验请求用） */
export const ANCHOR_KINDS = ['module', 'step', 'system', 'relation', 'pair', 'scenario', 'object', 'none'] as const

/** 当前版本上的两种请求（DA-3、DA-4）与草图里的「改」（DA-6）；AP-74（ADR-0100）：说一说 say */
export type DialogueMode = 'ask' | 'renarrate' | 'edit' | 'say'

/**
 * DL-51：设计里落盘的一轮（designs/<设计>/dialogue/transcript.jsonl 的一行）——请求（模式、锚点、文字、贴图）与结果（说完 / 出错 / 停止）。
 * 接入层落盘时贴图写成设计目录里的路径，读回时换成 data URL（读不到的 dataUrl 为空串）。
 */
export interface TranscriptRecord {
  at?: string
  turn: string
  request: { mode: DialogueMode; anchor: Anchor; text: string; images: { name: string; type: string; dataUrl: string }[] }
  result:
    | {
        type: 'done'
        blocks: import('./protocol').AgentBlock[]
        agent?: import('./profile').AgentProfile
        /** DL-67：接入层收尾时写设计记录的结果（`{ record }`），随「说完」落盘 */
        outcome?: unknown
      }
    | { type: 'error'; message: string }
    | { type: 'stopped'; reason: 'stopped' | 'timeout' }
  /** DL-51（收尾 S3）：草图里「改」一轮的提议卡结果（页面应用改动块后补记一行，读回时按轮次并进来） */
  outcome?: TranscriptProposal
}

/**
 * DA-8、DL-51：提议卡的结果——这一轮动了哪几个号、牵动谁（按当前描述估）；没落时为原因。页面算出后随转录落盘
 */
export type TranscriptProposal =
  | {
      kind: 'proposal'
      applied: true
      round: number
      numbers: number[]
      /** DL-7（第二十五轮修订）：modules = 直接改动 + 一跳；direct、dependents 分开给（之前的转录没有这两项） */
      impact: { modules: number; direct?: number; dependents?: number; scenarios: number; fresh: boolean }
      /** DA-12：改动块里没收下的单条（「第 n 条：原因」），其余照常落了 */
      skipped?: string[]
      /** X29（第二十八轮 1a O4 修订为按操作计）：没落的操作——所在的张、原因、条数（旧转录按张计）、第几条；其余照常落了 */
      failed?: { sheet: string; reason: string; ops: number; op?: number }[]
      /** DL-67：这一轮写进设计记录的（接入层收尾时写的结果，页面并进来） */
      record?: TurnRecord
    }
  | { kind: 'proposal'; applied: false; reasons: string[]; record?: TurnRecord }

/** DL-67：一轮写设计记录的结果（与 design/notes 的 RecordOutcome 同形；对话的模型不依赖设计记录的模型，这里按形状写） */
export interface TurnRecord {
  written: string[]
  skipped: string[]
}

export const isTurnRecord = (x: unknown): x is TurnRecord => {
  const o = x as Record<string, unknown> | null
  return !!o && typeof o === 'object' && Array.isArray(o.written) && o.written.every(s => typeof s === 'string') && Array.isArray(o.skipped) && o.skipped.every(s => typeof s === 'string')
}

/** DL-51：转录里补记的提议卡结果是否合格（接入层落盘前、读回时各判一次） */
export function isTranscriptProposal(x: unknown): x is TranscriptProposal {
  if (!x || typeof x !== 'object') return false
  const o = x as Record<string, unknown>
  if (o.kind !== 'proposal') return false
  if (o.applied === false) return Array.isArray(o.reasons) && o.reasons.every(r => typeof r === 'string') && (o.record === undefined || isTurnRecord(o.record))
  if (o.applied !== true || typeof o.round !== 'number' || !Array.isArray(o.numbers) || !o.numbers.every(n => typeof n === 'number')) return false
  if (o.skipped !== undefined && !(Array.isArray(o.skipped) && o.skipped.every(r => typeof r === 'string'))) return false
  const sheetFail = (f: unknown) => {
    const x = f as Record<string, unknown> | null
    return !!x && typeof x.sheet === 'string' && typeof x.reason === 'string' && typeof x.ops === 'number'
  }
  if (o.failed !== undefined && !(Array.isArray(o.failed) && o.failed.every(sheetFail))) return false
  if (o.record !== undefined && !isTurnRecord(o.record)) return false
  const i = o.impact as Record<string, unknown> | undefined
  return !!i && typeof i.modules === 'number' && typeof i.scenarios === 'number' && typeof i.fresh === 'boolean'
}

/**
 * DL-14（波 2 补齐 07 §7.1）：草图里的上下文——设计、当前张（全文）、同设计的其他草图（挂载点与模块）、基线里同一层、带号的改动清单、
 * 父模块（挂载点）的原则。页面从编辑会话构造（AI 的改动停在未保存的会话里，07 §7.2），开发服务器原样放进包里。
 */
export interface SketchContext {
  design: string
  mount: string
  current: SketchDef
  /** DL-60（ADR-0066）：当前张有没保存的改动 */
  unsaved?: boolean
  /** 同设计的其他张；DL-60：sketch 为会话里那一张的当前内容（含没保存的），unsaved 标没保存 */
  others: { mount: string; modules: { id: string; name: string }[]; sketch?: SketchDef; unsaved?: boolean }[]
  baseline: { modules: { id: string; name: string; kind?: string }[]; relations: { id: string; from: string; to: string; type: string }[] }
  changes: { n: number; kind: string; summary: string; round: number; by: string }[]
  /** DL-98（第二十六轮，ADR-0088）：随这句交给 AI 的人的改动——上次发给 AI 之后人亲手做的（含撤回，withdrawn） */
  handoff?: { n: number; kind: string; summary: string; withdrawn?: true }[]
  principle: string | null
}

export interface PackImage {
  name: string
  /** 接入层落到磁盘的位置（agent 用只读工具读它） */
  path: string
  mediaType: string
}

/** 代码事实摘要（接入层从架构治理算好） */
export interface CodeFactsSummary {
  /** 扇入、扇出、不稳定度（K16） */
  ca?: number
  ce?: number
  instability?: number
  /** 传入闭包大小（改它牵动几个，K15） */
  impactIn?: number
  /** 涉及它的违规条数与所在环（U、K） */
  violations?: number
  cycles?: number
  files?: number
}

/** DL-69：最近一轮的摘要（问题与结论各一两句，页面从转录取） */
export interface RecentRound {
  question: string
  conclusion: string
  /** DL-69（O4，第二十八轮 1a）：这一轮改动没落、没收下的原因与改法（原样，不截断）；全落了时省略 */
  notLanded?: string[]
}

/** DL-69：设计里每轮带的记忆——设计记录全文（notes.yaml，接入层读盘）与最近 3 轮的摘要 */
export interface DesignMemory {
  record: string | null
  recent: RecentRound[]
}

/** DL-69：带几轮摘要、每句截到多少字 */
export const MEMORY_LIMITS = { rounds: 3, chars: 120 } as const

export interface ContextPackInput {
  project: string
  anchor: Anchor
  mode: DialogueMode
  text: string
  images?: PackImage[]
  facts?: CodeFactsSummary | null
  /** 重讲：已有的讲法要求（DL-8，累积） */
  notes?: string[]
  /** 改：草图里的上下文 */
  sketch?: SketchContext | null
  /** DL-69：设计里的记忆（当前版本上没有） */
  memory?: DesignMemory | null
  /** DL-82（R1）：设计里的图解材料（设计里每轮都带；接入层读） */
  explain?: ExplainContext | null
  /** AP-74：说一说的材料（say 模式才有；规格 §15.2） */
  say?: SayPackInput | null
}

interface ModuleSketch {
  id: string
  name: string
  kind?: string
  role?: string
  summary?: string
  responsibility?: string
  principle?: string
  invariants?: string[]
  parent?: string
  children?: { id: string; name: string; summary?: string }[]
  relations?: { id: string; from: string; to: string; type: string; description?: string }[]
  interfaces?: { id: string; name: string; signature?: string }[]
}

export interface ContextPack {
  protocol: 'arch-agent/1'
  project: { id: string; name: string }
  anchor: Anchor & {
    name?: string
    fromName?: string
    toName?: string
    scenarioName?: string
    /** F4：关系、束的成员关系（束至多 ANCHOR_RELATION_LIMIT 条，另给总数） */
    relations?: { id: string; from: string; to: string; type: string; description?: string }[]
    relationCount?: number
    /** F4：场景的一句说明 */
    description?: string
  }
  request: { mode: DialogueMode; text: string }
  skeleton: ModuleSketch[]
  explainer: { module: string; path: string; html: string } | null
  facts: CodeFactsSummary | null
  notes: string[]
  sketch: SketchContext | null
  /** DL-69：设计记录与最近几轮的摘要（只在设计里） */
  memory: DesignMemory | null
  writing: string[]
  images: PackImage[]
  queries: string[]
  output: string[]
  boundaries: string[]
  /** DL-82（R1）：图解段——设计里每轮都带；要图解时按它出图解块（explainer） */
  explain?: ExplainSection
  /** AP-74：说一说段（只在 say 模式） */
  say?: SayPackSection
}

/**
 * 「可用查询说明」：agent 能用的只读查询 = 架构台 MCP 服务器（npm run arch:mcp，Q6）里不写任何记录的那些工具
 * （rescan、check_dependency 写拦截记录，sketch_archive 归档，都不给）；接入层按同一张表放行。
 */
export const AGENT_QUERY_TOOLS = [
  'overview',
  'locate',
  'list_violations',
  'list_cycles',
  'issues',
  'hotspots',
  'coupling',
  'surface',
  'impact',
  'metrics',
  'tiers',
  'strata',
  'place',
  'sketch_check',
] as const

export const AGENT_QUERIES = [
  `MCP 服务器 arch 的只读工具：${AGENT_QUERY_TOOLS.join('、')}（参数 project 取上下文包的 project.id）`,
  'impact：改它牵动谁（传入闭包）/ 它要谁（传出闭包）；metrics：扇入、扇出、不稳定度；surface：模块表面；locate：文件归哪个模块',
  '源码与描述用 Read / Grep / Glob 读（工作目录限定在被描述项目与架构台目录）',
]

/** DL-40、DL-53：机制图块的约定（「问」与「改」都带；「重讲」不带——题解本身就是图）。SVG 不进 JSON：块后面紧跟原样 SVG 段，免得手工转义写错 */
const DIAGRAM_OUTPUT = [
  `机制图块：用户要图，或讲拆分 / 合并之后怎么运作时，在问答卡之外再给一块机制图——先一行 {"type":"block","block":{"kind":"diagram","caption":"一句说明"}}（不写 svg 字段），紧接着下一行起原样写 SVG（不转义、不加围栏，可以多行，以 <svg 开头、</svg> 结尾）。SVG 必须写 viewBox，宽不超过 ${DIAGRAM_LIMITS.width}（资料区一列），宽高比在 1:${DIAGRAM_LIMITS.ratio} 到 ${DIAGRAM_LIMITS.ratio}:1，不超过 ${DIAGRAM_LIMITS.bytes / 1024} KB；不许 <script>、on… 事件属性、javascript:、外部链接与 <foreignObject>；颜色用 currentColor 或写死的中性色。`,
  '图里的模块用 data-arch="<模块 ID>" 标出（单击在画布上选中），ID 取描述里的（草图里：当前张 sketch.current 里的或挂载点）；对不上的只当普通图形。不合格的图只丢这一块，文字照常显示。',
  '示例（两行）：{"type":"block","block":{"kind":"diagram","caption":"拆分后命令先进会话、再由施用者落盘"}}',
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 120"><g data-arch="<模块 ID>"><rect x="10" y="30" width="140" height="60" rx="8" fill="none" stroke="currentColor"/><text x="80" y="65" text-anchor="middle" fill="currentColor">会话</text></g></svg>',
]

/**
 * DL-55：问答卡的写法（「问」与「改」里的回答都带；「重讲」不带）——人的认知带宽是硬约束：先一句结论、最多 3 个要点或 2–3 个选项、
 * 正文约 500 字以内（第二十四轮由 300 改为 500）、术语首次出现给一句白话、细节留给追问；段落文字是 Markdown 的一个子集（页面渲染）
 */
export const ANSWER_STYLE = [
  '回答的写法（问答卡）：第一段只写一句结论；然后最多 3 个要点，或 2–3 个选项（正文里每个选项只一句话说清取舍）；每个要点或选项只写一句；所有段落合计约 500 字以内（大约 10–12 句话），宁短勿长——即使用户要求「逐个写清」也先给短答。',
  '术语第一次出现时跟一句白话解释（如「扇入：有多少模块依赖它」）；不逐条列依赖清单、不整段转述描述——要证据就写引用 {模块, 字段}，讲到一条关系就引 {"relation":"<关系 ID>"}，页面折叠成一行「模块 · 字段」，悬停在画布上描出、单击选中。',
  '细节留给追问：最后一段可以给 1–2 个建议的追问（「可以接着问：…」），不要一次讲完。',
  '段落的 text 可以用 Markdown：小标题（###）、列表（- 或 1.）、加粗、行内代码；不要表格、图片与 HTML。说不准的段整段写 inferred: true（页面在段首标「推断」）。',
]

/**
 * 第二十三轮 B 线（ADR-0066）：「改」的补充约定——一轮改全（跨张，X26、DL-61）、搬移优先（X27、DL-62）、分层操作（X25）、
 * 以会话为准（DL-60）、交给人的待办（DL-63；第二十三轮补丁 C25 收紧：只收做不了的设计改动与要拍板的取舍，DL-65）。
 */
const EDIT_ROUND23 = [
  '一轮改全：把这次需要的改动一次写全，不要只改当前张。每条操作带 sketch（挂载点），可以写到 sketch.others 里的任一张，也可以写到还没打开的张——挂载点是基线或设计里的模块就行（根写 root；根下的层如 state 的子模块与分层都画在根草图里，写层 ID 也会换算到 root），架构台按基线推出那一张再应用；某一张有一条做不成时只那一张不落，其他张照常；不要说「那一张要你打开后再改」。',
  '搬移优先：模块换父或换张一律用移动类操作——降进同层的另一个模块 demote {sketch, id, target}、升到上一层 promote {sketch, id}、搬到任意父模块下 move {sketch, id, parent, newId?}（跨张也行）；不要 remove 再 addModule：那样血缘断了、改动单上看不出搬移、关系也丢了。移动不改写关系：关系始终记到具体成员，父层显示时自动聚合到容器框上，不必把关系改指到容器。',
  '分层（层是父模块对子模块的分类，不是框，ADR-0052）：edit 里 addStratum {parent, name, id?, at?, asks?, admits?, abstraction?, members?}、updateStratum {parent, id, patch:{name?, asks?, admits?, abstraction?, singular?, newId?}}、removeStratum {parent, id, moveTo?}、reorderStratum {parent, id, to}、setStratumDeps {parent, id, mayDependOn:[层 ID]}；parent 是分层所属的父模块（非根草图通常就是挂载点，根写 root），层的改名、改判定问、删空层都用它们，不要让人手改 YAML。例 {"op":"edit","sketch":"<挂载点>","edit":{"op":"updateStratum","parent":"<挂载点>","id":"write","patch":{"name":"会话","newId":"session"}}}。',
  '以会话为准：sketch.current 与 sketch.others[].sketch 是会话里各张的当前内容（含没保存的改动，unsaved: true 表示还没保存）；判断「还差什么」以它们为准，不要以磁盘上的草图文件为准。',
  '交给人（收紧，C25）：handoff 只收两类——①改设计、但改动块确实做不了的（人拥有、又没有操作能改的内容）；②需要人拍板的取舍（一句话写清选项与你的推荐，同时用 noteOpen 记成待定）。给一块 {"kind":"handoff","items":[{"text":"要做什么、为什么（一句话）","file":"相对路径"?,"module":"模块 ID"?,"sheet":"挂载点"?,"command":"命令"?}]}，架构台把它列成待办、带「去做」。能用改动块做的直接做，不交给人。',
  '不要列进 handoff、也不要在回答里交代：流程动作（保存、校验 / sketch_check、出轮次交评审——页面上有按钮）；认可之后的实现工作（改文档、改代码、规则登记——这里只画设计，不谈实现步骤，认可后进任务单）。',
]

/**
 * 第二十四轮 A 线（ADR-0068）：草图里「改 / 问」合一的意图路由（DL-72）、设计记录的写入（DL-67、DL-71）、目标归人（DL-70）。
 * 「要图解」一支只路由到图解段（R1，图解线在上下文包里加的约定），这里不写图解的格式。
 */
const EDIT_INTENT = [
  '这一轮出什么由你按用户的话判断（草图里只有一个输入框，没有「改 / 问」之分）：命令句、或明确要你画 / 改 / 拆 / 合 / 搬 / 加 / 删的 → 出改动块（edit），可再附一张简短问答卡说明；要图解的（「给 X 生成图解」「讲讲这份设计」）→ 按上下文包的图解段（explain.guide）出图解块（kind: explainer，target 缺省取 explain.target）；其余（提问、比较、求解释、「为什么」「怎么样」「行不行」）→ 只回问答卡，不出改动块，回答里能画到草图上的方案写进 options，人点「画成设计稿」再画。拿不准是不是要你改时，按提问处理。',
]

const EDIT_RECORD = [
  '设计记录（memory.record，notes.yaml）：讨论里定下的事用改动块里的记录操作写进去，与草图操作放在同一个 ops 里（不带 sketch）——记决定 {"op":"noteDecision","question":"问题","choice":"选了什么","options":["选项"]?,"why":"理由"?,"closes":"q<N>"?,"supersedes":["d<N>"]?}（closes：这条决定了结哪条待定；supersedes：这条推翻或修正了哪几条已有决定——新决定和已有决定对同一个问题给出不同结论时必须填，被取代的那条在任务单和之后的上下文里只留一行）、记血缘 {"op":"noteLineage","from":["旧 ID"],"to":["新 ID"],"kind":"move|merge|split","note":"一句说明"?}、记待定 {"op":"noteOpen","question":"问题","options":["选项"],"recommend":"推荐"}、结项 {"op":"closeOpen","id":"q<N>","decision":"d<N>"?}。人在这一轮拍板了取舍就记决定；搬移、合并、拆分了模块就记血缘（说清为什么）；提出了要人定的问题就记待定。记录不进改动编号、不能按号撤回，已有的条目不要重复记。',
  '只写记录、不改草图时也用改动块：{"kind":"edit","summary":"记下决定","ops":[{"op":"noteDecision",…}]}。',
  '目标归人：设计目标（design.yaml 的 goal）只由人写，你不能改。认为目标要改时，在交给人块里给一条 {"text":"为什么要改目标（一句话）","goal":"改后的目标全文草稿"}，页面给人「采纳为目标」。',
  '能写进设计记录的（决定、血缘、待定）一律写进记录，不再列进交给人。',
]

/** DL-69：设计里每轮都带的记忆约定（当前版本上不带） */
const MEMORY_RULES = [
  '记忆：memory.record 是这份设计的设计记录全文（决定、血缘、待定），以它为准；memory.recent 是最近几轮的问题与结论。前面讨论过什么看这两处，不要去读 designs/<设计>/dialogue/transcript.jsonl 整份转录。',
]

const OUTPUT = {
  say: [...SAY_OUTPUT],
  ask: [
    '一行一个 JSON：{"type":"text","text":…} 文本片段、{"type":"block","block":…} 结构化块、{"type":"done"} 结束。',
    `问答卡：{"kind":"answer","parts":[{"text":…,"cites":[{"module":…,"field":…}],"inferred":true?}],"options":[{"label":…,"plan":…}]?}；field 取 ${CITE_FIELDS.filter(f => f !== 'relation').join(' / ')}；引一条关系写 {"relation":"<关系 ID>"}（ID 取描述与上下文包里的）；原文由架构台填，不要抄写；推断出来的段写 inferred: true。`,
    `可画的方案（options）：回答里给了方案或建议、而且能画到草图上（拆分、合并、改名、搬移、加减关系）时，每个方案写一条 {"label":"方案 A：一句短名","plan":"按这个方案要在草图上做什么，1–3 句，写清模块与关系"}，至多 ${MAX_ANSWER_OPTIONS} 条；页面给每条一个「画成设计稿」按钮，人点了就切到「改」照 plan 画（草图的每一轮都能撤回，所以宁可早画，不要长篇论证）。纯解释、没有可画改动的回答不写 options。`,
    '方案的细节（拆成哪几个模块、各管什么、关系怎么连）写进 options 的 plan，不写进段落；段落里每个方案只一句取舍。',
    '收到图片时回梳理卡：{"kind":"digest","groups":{"matched":[],"mismatched":[],"extra":[],"missing":[]}}，条目 {"label":…,"modules":[…]?,"note":…?,"uncertain":true?}——对上的 / 一个框对应代码里多个模块的 / 画了但代码里没有依赖的 / 系统有而没画的。',
    ...DIAGRAM_OUTPUT,
  ],
  renarrate: [
    '一行一个 JSON：{"type":"text"…}、{"type":"block"…}、{"type":"done"}。',
    '重讲块：{"kind":"renarrate","module":…,"notes":["这次的讲法要求，一条一行"],"html":"按要求重新生成的完整题解 HTML"}；不许出现其他键。',
    '只动讲法不动事实：职责、一句话、不变式、关系、接口都不改；summary 与不变式用 data-field 引用，不抄写（04 §3.11）。',
    '题解形态：一个自包含 HTML、内联 SVG、深浅色 CSS 变量、结论先行、不超过三屏；不要手写 arch-basis，架构台会盖。',
  ],
  edit: [
    '一行一个 JSON：{"type":"text","text":…} 文本片段、{"type":"block","block":…} 结构化块、{"type":"done"} 结束；结构化块必须包在 block 里，一个块一行。',
    '示例（一行）：{"type":"block","block":{"kind":"edit","summary":"合并 A 与 B 为编辑会话","ops":[{"op":"merge","sketch":"<sketch.mount>","ids":["<模块 ID>","<模块 ID>"],"name":"编辑会话","id":"session"}]}}',
    '改动块：{"kind":"edit","summary":"这一轮改了什么（一句话）","ops":[…],"withdraw":[号]?}；ops 是设计级编辑操作（与架构台编辑器同一族），一轮的全部操作在你说完时一次性应用为一步；不合法的单条不应用、列进提议卡，其余照常（DA-12）；互相依赖的操作（如先加框后连线）有一条做不成，这一块整块不落。',
    `可用操作：merge {sketch, ids, name, id}、split {sketch, id, parts:[{name,id}]}、demote {sketch, id, target}、promote {sketch, id}、rename {sketch, id, newId}、remove {sketch, id}、edit {sketch, edit}；edit 里：addModule {parent, name, id?, kind?}、updateModule {id, patch}（patch 只收 ${PATCH_KEYS.join(' / ')}；summary、principle、designNote 等草图不收，理由写进 summary 或回答）、connect {from, to, type, description?}、updateRelation {id, patch}、removeRelation {id}、addInterface {owner, name, signature?}、setAbstraction {text}、setStratum {id, stratum}。sketch 是挂载点（sketch.mount）。`,
    '当前张写了分层（sketch.strata 里以挂载点为键的层）时，每个新框都要用 setStratum 指定所在层（stratum 取层 ID），例 {"op":"edit","sketch":"<挂载点>","edit":{"op":"setStratum","id":"<挂载点>.approval","stratum":"<层 ID>"}}；不指定时认可会被「不属于任何一层」拦下。',
    '单张操作也要写 op，包在 edit 里：例 {"op":"edit","sketch":"<挂载点>","edit":{"op":"addModule","parent":"<挂载点>","name":"认可","id":"approval"}}；连线 {"op":"edit","sketch":"<挂载点>","edit":{"op":"connect","from":"<挂载点>.approval","to":"<挂载点>.session","type":"queries"}}（新框的完整 ID = 父 ID + . + id）。',
    '不许出位置类操作（moveNode、relabel、autoArrange）：位置由架构台的布局引擎排，草图不存坐标。撤回某一项写在 withdraw 里（号见 sketch.changes），不要自己拼逆向操作。',
    'sketch.handoff（有时）是人自上次发给你之后亲手做的改动（换带 restratified、新增、修改、撤回 withdrawn 等），随这句话一起交给你：先读它们，这一轮接着它们做；不要撤回或改回人的这些改动，除非这句话要你这么做。换带是把模块换到同一父模块下的另一条带（setStratum），改的是人拥有的分层，不要求改代码。',
    '只回答不改图时照常回问答卡（answer）；收到图片时先回梳理卡（digest）。',
    `问答卡：{"kind":"answer","parts":[{"text":…,"cites":[{"module":…,"field":…}],"inferred":true?}],"options":[{"label":…,"plan":…}]?}；段落写在 parts 里（不要写成 paragraphs 或 content）；field 取 ${CITE_FIELDS.filter(f => f !== 'relation').join(' / ')}；引一条关系写 {"relation":"<关系 ID>"}；原文由架构台填，不要抄写。`,
    `可画的方案（options）：只回答、没改图时，回答里能画到草图上的方案每个写一条 {"label":"方案 A：一句短名","plan":"按这个方案要在草图上做什么，1–3 句，写清模块与关系"}，至多 ${MAX_ANSWER_OPTIONS} 条；人点「画成设计稿」就照 plan 发出一轮改动。`,
    ...EDIT_INTENT,
    ...EDIT_RECORD,
    ...DIAGRAM_OUTPUT,
    ...EDIT_ROUND23,
  ],
} as const

/** 04 §5「按草图扩展」的写法要点（改的时候带上） */
const SKETCH_WRITING = [
  '一张草图只画一个模块的一层（挂载点的直接子模块与它们之间的关系），七个左右；往下再设计一层就在那个模块上再挂一张。',
  'ID = 父 ID + 短名（kebab-case）；合并、拆分、改 ID、移动时架构台自动记血缘（from 指向基线），不要自己写 from。',
  '关系四类：queries / commands / notifies / streams；关系只写本层，一端可以是本层之外的模块。',
  '职责写「它负责什么、不负责什么」；不写实现细节。',
]

/**
 * DL-127（O15，第二十八轮 1a）：回答语言跟随用户——用户这句话里有中文（汉字）就用中文，否则跟随那句话的语言；
 * 只有贴图、没有文字时按项目描述的语言（描述里有汉字即中文）。固定写进每一轮的输出约定（问、改、重讲都带），回答前自检。
 */
export type AnswerLanguage = 'zh' | 'same'
const HAN = /\p{Script=Han}/u
export function answerLanguage(text: string, project = ''): AnswerLanguage {
  const t = text.trim()
  return HAN.test(t) || (!t && HAN.test(project)) ? 'zh' : 'same'
}
export const LANGUAGE_RULE: Record<AnswerLanguage, string> = {
  zh: '输出语言：用中文。问答卡的每一段、选项、梳理卡、机制图与图解里的文字、改动块的 summary、设计记录的问题与理由都用中文；代码标识、模块与关系 ID、文件路径照原样。交出前自检一遍：哪一段写成了英文就改写成中文再交，不要整段换成英文。',
  same: '输出语言：跟用户这句话用同一种语言；代码标识、模块与关系 ID、文件路径照原样。交出前自检一遍语言是否一致。',
}

const BOUNDARIES = [
  '只读：不写任何文件，不改规则、确认记录、当前版本、草图文件（ADR-0063 §7.1）；草图里的改动只能以改动块交给架构台。',
  '答案引用描述原文时只写 {模块, 字段} 或 {relation: 关系 ID}；说不准的标推断。',
]

function sketchOf(index: ModelIndex, id: string, deep: boolean): ModuleSketch | null {
  const m = index.modules.get(id)
  const isRoot = id === index.rootId
  if (!m && !isRoot) return null
  const base: ModuleSketch = { id, name: m?.name ?? index.model.system.name }
  if (!m) return { ...base, summary: index.model.system.description, children: kids(index, id) }
  const s = summaryOf(m)?.text
  const inv = invariantsOf(m).map(i => i.text)
  const out: ModuleSketch = {
    ...base,
    ...(m.kind ? { kind: m.kind } : {}),
    ...(m.role ? { role: m.role } : {}),
    ...(s ? { summary: s } : {}),
  }
  if (!deep) return out
  const path = index.pathOf.get(id) ?? []
  const rels = [...(index.outRelations.get(id) ?? []), ...(index.inRelations.get(id) ?? [])]
    .map(r => index.relations.get(r))
    .filter(r => !!r)
    .map(r => ({ id: r.id, from: r.from, to: r.to, type: r.type, ...(r.description ? { description: r.description } : {}) }))
  const ifs = [...index.interfaces.values()].filter(i => i.owner === id).map(i => ({ id: i.id, name: i.name, ...(i.signature ? { signature: i.signature } : {}) }))
  return {
    ...out,
    ...(m.responsibility ? { responsibility: m.responsibility } : {}),
    ...(m.principle || m.abstraction ? { principle: m.principle ?? m.abstraction } : {}),
    ...(inv.length ? { invariants: inv } : {}),
    ...(path.length > 1 ? { parent: path[path.length - 2] } : {}),
    ...(kids(index, id).length ? { children: kids(index, id) } : {}),
    ...(rels.length ? { relations: rels } : {}),
    ...(ifs.length ? { interfaces: ifs } : {}),
  }
}

function kids(index: ModelIndex, id: string) {
  return (index.childrenOf.get(id) ?? []).map(c => {
    const m = index.modules.get(c)!
    const s = summaryOf(m)?.text
    return { id: c, name: m.name, ...(s ? { summary: s } : {}) }
  })
}

/** F4：束的成员关系最多带几条（另给总数） */
export const ANCHOR_RELATION_LIMIT = 40

/** F4：束的一端（视图节点 ID）→ 它代表的模块（模块本身，或 `s:`、`more:`、`chip:` 等前缀后面的模块 ID）；认不出为 null */
export function pairEndModule(index: ModelIndex, end: string): string | null {
  if (end === index.rootId || index.modules.has(end) || index.actors.has(end)) return end
  const tail = end.replace(/^[a-z]+:/, '')
  const last = tail.split('/').pop() ?? tail
  for (const c of [tail, last]) if (index.modules.has(c) || index.actors.has(c)) return c
  return null
}

const relView = (index: ModelIndex, id: string) => {
  const r = index.relations.get(id)
  return r ? { id, from: r.from, to: r.to, type: r.type, ...(r.description ? { description: r.description } : {}) } : null
}

/** F4：束的成员关系——起点在 from 端子树里、终点在 to 端子树里的关系（与画布一束同一方向） */
export function pairRelations(index: ModelIndex, from: string, to: string): string[] {
  const a = pairEndModule(index, from)
  const b = pairEndModule(index, to)
  if (!a || !b) return []
  const inTree = (root: string, id: string) => id === root || (index.pathOf.get(id) ?? []).includes(root)
  return [...index.relations.values()].filter(r => inTree(a, r.from) && inTree(b, r.to)).map(r => r.id)
}

/** DL-14：构造一轮的上下文包（纯函数；同一输入同一包，可快照） */
export function buildContextPack(index: ModelIndex, input: ContextPackInput): ContextPack {
  const name = (id: string) => index.modules.get(id)?.name ?? index.actors.get(id)?.name ?? (id === index.rootId ? index.model.system.name : id)
  const a = input.anchor
  let anchor: ContextPack['anchor'] = a
  let skeleton: ModuleSketch[] = []
  let explainerModule: string | null = null
  const sketches = (ids: (string | null | undefined)[]) => [...new Set(ids.filter((x): x is string => !!x))].map(id => sketchOf(index, id, false)).filter(x => !!x)
  if (a.kind === 'system') {
    anchor = { ...a, name: index.model.system.name }
    skeleton = [sketchOf(index, index.rootId, false)].filter(x => !!x)
    explainerModule = index.rootId
  } else if (a.kind === 'relation') {
    const r = relView(index, a.relation)
    anchor = { ...a, name: r ? `${name(r.from)} → ${name(r.to)}` : a.relation, ...(r ? { fromName: name(r.from), toName: name(r.to), relations: [r], relationCount: 1 } : {}) }
    skeleton = r ? sketches([r.from, r.to]) : []
  } else if (a.kind === 'pair') {
    const ids = pairRelations(index, a.from, a.to)
    const fm = pairEndModule(index, a.from)
    const tm = pairEndModule(index, a.to)
    const fromName = fm ? name(fm) : a.from
    const toName = tm ? name(tm) : a.to
    anchor = {
      ...a,
      name: `${fromName} ⇒ ${toName}`,
      fromName,
      toName,
      relations: ids.slice(0, ANCHOR_RELATION_LIMIT).flatMap(id => relView(index, id) ?? []),
      relationCount: ids.length,
    }
    skeleton = sketches([fm, tm])
  } else if (a.kind === 'scenario') {
    const sc = index.scenarios.get(a.scenario)
    anchor = { ...a, name: sc?.name ?? a.scenario, scenarioName: sc?.name ?? a.scenario, ...(sc?.description ? { description: sc.description } : {}) }
    skeleton = [sketchOf(index, index.rootId, false)].filter(x => !!x)
  } else if (a.kind === 'object') {
    anchor = { ...a, name: a.ref }
    skeleton = [sketchOf(index, index.rootId, false)].filter(x => !!x)
  } else if (a.kind === 'module') {
    anchor = { ...a, name: name(a.module) }
    skeleton = [sketchOf(index, a.module, true)].filter(x => !!x)
    explainerModule = a.module
  } else if (a.kind === 'step') {
    anchor = { ...a, fromName: name(a.from), toName: name(a.to), scenarioName: index.scenarios.get(a.scenario)?.name ?? a.scenario }
    skeleton = [a.from, a.to].map(id => sketchOf(index, id, true)).filter(x => !!x)
  } else {
    skeleton = [sketchOf(index, index.rootId, false)].filter(x => !!x)
  }
  const path = explainerModule ? explainerOf(index, explainerModule) : null
  const html = path ? index.model.explainers?.[path] : undefined
  return {
    protocol: 'arch-agent/1',
    project: { id: input.project, name: index.model.system.name },
    anchor,
    request: { mode: input.mode, text: input.text },
    skeleton,
    explainer: path && html !== undefined && explainerModule ? { module: explainerModule, path, html } : null,
    facts: input.facts ?? null,
    notes: input.mode === 'renarrate' ? [...(input.notes ?? [])] : [],
    sketch: input.mode === 'edit' ? (input.sketch ?? null) : null,
    // 规格 §15.2：说一说的上下文只有 say-context、这一轮与上一轮的回应——不带设计记录与最近几轮
    memory: input.memory && input.mode !== 'renarrate' && input.mode !== 'say' ? { record: input.memory.record, recent: input.memory.recent.slice(-MEMORY_LIMITS.rounds) } : null,
    writing: input.mode === 'edit' ? [...SKETCH_WRITING] : [],
    images: [...(input.images ?? [])],
    queries: [...AGENT_QUERIES],
    output: [
      // O15：语言放在最前面，每种请求都带
      LANGUAGE_RULE[answerLanguage(input.text, `${index.model.system.name} ${index.model.system.description ?? ''}`)],
      ...OUTPUT[input.mode],
      ...(input.mode === 'renarrate' || input.mode === 'say' ? [] : ANSWER_STYLE),
      ...(input.memory && input.mode !== 'renarrate' && input.mode !== 'say' ? MEMORY_RULES : []),
    ],
    boundaries: [...BOUNDARIES],
    ...(input.explain && input.mode !== 'say' ? { explain: explainSection(input.explain) } : {}),
    ...(input.mode === 'say' && input.say ? { say: saySection(input.say) } : {}),
  }
}

/** 给真实 claude 的提示文本：上下文包原样附在一段说明之后（假 agent 直接收 JSON） */
export function packPrompt(pack: ContextPack): string {
  return [
    '你是架构台（h5p-arch-desk）里的对话助手。下面是这一轮的上下文包（JSON）。',
    '按 output 里的薄协议作答：只输出 JSON 行，不要输出别的文字。可以用只读工具读源码与运行 queries 里的查询。',
    // O15：语言约定也放在包外的说明里（长上下文里最先读到）
    pack.output[0]?.startsWith('输出语言：') ? pack.output[0] : '',
    '',
    JSON.stringify(pack, null, 2),
  ].join('\n')
}

