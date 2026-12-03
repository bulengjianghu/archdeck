/**
 * agent 接口的命令行外壳（AG-1，规格 docs/architecture/agent-interface.md）：每个命令另有同名 MCP 工具（空格与连字符换成下划线），--json 与之同一份结果（AP-1）：
 *   npm run arch -- <命令> [参数] [--project <项目>] [--json]
 *
 *   projects                      项目与源码状态
 *   overview                      规模、证实、违规、环度与基线；sourceRoot = 读的是哪份源码（ARCH_SOURCE_ROOT_<项目> 优先，自项目的描述在包外时必须设，AP-59）
 *   locate <文件或模块>           归属、各级职责、生效的规则、接口（Q1）
 *   check <from> <to> [--names a,b]  写前判定：to 为模块、文件或从 from 出发的导入说明符（Q2）
 *   violations [--new]            违规与基线状态
 *   cycles                        模块环、文件环与环度
 *   rescan                        重新扫描，与基线、上一次扫描比较（Q3）
 *   issues [--category <类别>]    返工清单：按根因聚合的问题、文件行号、规则编号与建议动作（Q7–Q9），默认 Markdown
 *   hotspots [--fixes] [--limit N] 热度前 N 的模块（J8；--fixes 为缺陷热度，缺省修改热度）
 *   coupling [--isolated]         时间耦合的模块对（J4）；--isolated 只列无依赖无关系的对（J6）
 *   impact <模块> [--direction in|out] [--values-only]
 *                                 影响面（K15、Q14）：传入闭包（改它牵动谁）与传出闭包（它要谁才能工作），按距离分组，附 Ca / Ce / I
 *   metrics [<模块> | --level <父模块>] [--top N] [--values-only]
 *                                 扇入 Ca、扇出 Ce 与不稳定度 I（K16、Q14）：给模块为明细，--level 为该层的子模块，缺省全系统的叶子模块；--top 按 Ca 取前 N；
 *                                 有入口的模块另带表面宽度 W 与越过入口数 B（K19）
 *   tiers <父模块>                依赖深度（L28、K21、K22；ADR-0052：证据，不是分层）：每一深度的子模块（深度 1 为入口）、环组、孤立的、向上的交互边与拆分信号；
 *                                 声明了分层的父模块改用 strata
 *   strata <父模块|root>          声明的分层与次序规则（ADR-0052、ADR-0090）：各层的问题、判定问、可依赖的层、成员、Ca / Ce / I、向上依赖、次序规则与检查状态、ST-10 / ST-5 提示
 *   place <父模块|root> "<职责>"  新模块归属的建议（ST-2、M33）：已分层的列各层的判定问，未分层的列子模块，按职责文字的重合度排序；否定边界命中给出去向
 *   surface <模块>                模块表面（Q16、K18、K19）：元素清单（种类 · 声明状态 · 扇入）、W / B、越过入口清单与建议
 *   gate --base <ref> [--head <ref>] [--sketch <文件>] [--schema 1] [--json] [--tap <文件>] [--preflight]
 *                                 架构检查（GT-1–GT-7，契约 X3）：同一份描述下 base 与 head 各自实算，只对新增开火——新增违规、环度上升、
 *                                 新增未描述依赖、人拥有文件未登记；每条附原则原文。只读（不写 ledger）；0 绿 / 1 红 / 2 没跑成；
 *                                 --sketch 给约定草图时，草图关系覆盖的新依赖另列为「约定内的新连线，描述待跟上」，不判红（GT-12）；
 *                                 --preflight 只做环境预检（放在 CI / 合入检查的准备步骤里）
 *   diff --base <ref> [--head <ref>] [--sketch <文件> [--accepted <文件>]] [--schema 1] [--json]
 *                                 结构差异（GD-1–GD-5，契约 X4）：两个提交的代码事实同一份描述下比——动了哪些模块、新增 / 消失 / 变方向的模块依赖
 *                                 （跨层、违规、成环、没描述）、环度与未描述依赖的增减、涉及的场景与接口、难撤回的改动；带 --sketch 时附草图核验。只读、不判红绿
 *   slice (--modules a,b | --sketch <文件> | --diff <base>..<head> [--sketch <文件>]) [--svg [<文件>] | --json] [--title <标题>]
 *                                 定位图（SL-1–SL-8，契约 X2）：涉及的模块、一跳邻居与变化的线画成内联 SVG（锚点 m: / r: / d:）；
 *                                 布局在 vite-node 子进程里（scripts/export/slice-cli.ts）。只读、不判红绿
 *   locate --batch <路径…> [--from <文件>|-] [--schema 1] [--json]
 *                                 批量定位（LB-1–LB-5，契约 X9 §9.1，C1）：一组路径（还不存在的按归属规则预测）落到哪些模块、是否跨层、是否动对外接口、
 *                                 是否改分层（恒否）、难撤回，每个模块附影响面摘要；多于一个位置参数时自动按批量。只读
 *   sketch validate --sketch <文件> [--svg [<文件>]] [--accepted <文件>] [--schema 1] [--json]
 *                                 草图校验（SV-1–SV-4，契约 X9 §9.2，C2）：草图本身（同页面的 validateSketch）、约定要改什么、难撤回，可附落点图；
 *                                 0 能用、1 有格式错误、2 没跑成。只读
 *   summary --ids <a,b,…> [--sketch <文件>] [--schema 1] [--json]
 *                                 模块摘要（MSU-1–MSU-5，契约「第三轮补充」S2）：每个模块的名字、一句话职责、所在的层、父模块与选中它的深链，
 *                                 另给项目首页；找不到的 ID 标 found: false；给了约定草图时草图里的新模块按约定新建（深链选中描述里最近的祖先）。只读、只加载描述
 *   turn-check [--base <ref>] [--sketch <文件> | --design <设计|auto>] [--text | --json]
 *                                 回合后判定（TC-1–TC-4，契约 X8）：缺省 base = HEAD（工作树里还没提交的改动），提示新增违规、环度上升、没描述的依赖、
 *                                 约定外的连线（给了约定草图时；--design 取设计的那张草图，auto = 唯一已认可的设计，AP-53）；只提示不拦——0 判完了、2 环境问题。只读；--text 在没有提示时 stdout 为空（TC-5）
 *   stale --base <ref> --head <ref> [--schema 1] [--json]
 *                                 合入后过期检查（MS-1–MS-4，契约 X10，C6）：base..head 改到的源码让哪些模块的描述（改到的路径在 source.commit 之后也改过）
 *                                 或图解（已过期，或本身 / 直接子模块的描述过期）过期；合入后跑，count > 0 时过期的图解按 explainer write 重写、描述按 04 重新生成。只读；0 判完、2 没判成
 *   install-hooks [--target claude|codex] [--dir <项目目录>] [--shared] [--dry-run] [--json]
 *                                 安装回合钩子（C6，AP-54–AP-58）：把 scripts/hooks/arch-turn.mjs 装进被描述项目的 Stop / UserPromptSubmit 钩子——
 *                                 回合结束跑 turn-check --design auto --text，下一回合开头交给智能体；Claude 缺省写 .claude/settings.local.json（--shared 写 settings.json），
 *                                 Codex 写 .codex/hooks.json；重复安装幂等，同名钩子比对后替换；只写本机配置，不进 MCP
 *                                 源码根同读命令：ARCH_SOURCE_ROOT_<项目> 优先；自项目的描述不在本包里（ARCH_MODEL_ROOT 指到外面）又没设它时退出 2 并写明该设的变量（AP-59）
 *   report                        拦截报告（Q4）
 *   explainer [<模块>] [--write] [--origin <任务号> [--origin-url <地址>] [--origin-via post_merge]]
 *                                 图解的依据状态（EX-9）：一致 / 基于旧描述 · N 处改动 / 未记录，附改动明细与来历（多项目时按模块推出项目）；
 *                                 --write 把现在的依据写进图解的 arch-basis（生成图解或按改动核对完之后执行）；
 *                                 --origin 把来历「沉淀自任务」写进 arch-origin（EX-22，须给模块，不进依据）
 *   baseline                      生成基线 governance/baseline.json（U7，由人执行并提交）
 *   review --modules <模块,…> [--note <说明>] [--json]
 *                                 描述复核落盘（RV-1，契约 X6 after: review）：按当前描述算 hash 写进 reviewed.yaml，口径同页面的确认；
 *                                 模块不存在退出 2。执行条件同 own（ADR-0094），MCP 不暴露
 *   own [--files <逗号分隔>] [--json] 登记人拥有文件的指纹 governance/owned.json（X6，人改完草图 / 规则 / 忽略清单后执行）；
 *                                 --files 只登记这些文件（路径相对描述目录，OW-1），其余条目不变；不是人拥有的文件、越出描述目录退出 2
 *   sketch-check [--design <设计>] [--revision <轮次>]   草图核验（X4、X17）：缺省为活动草图对当前版本；给了设计时逐张报告，
 *                                 并附两个对比（相对基线、相对当前版本 / 该轮），按血缘表述
 *   sketch-check --sketch <文件> [--base <ref>] [--accepted <文件>] [--against head|<ref>] [--schema 1] [--json]
 *                                 外部草图核验（SK-1–SK-6，契约 X4 §4.2，I5）：对 head（缺省工作树）的加载结果核，偏差带稳定键；给了 --base 另出「约定外」
 *                                 （base→head 新增、草图没覆盖的模块依赖，sketch.unplanned）；不判红绿（0 核完 / 2 没核成）
 *   tasks <设计>                  任务单（TK-2–TK-4、DL-36、DL-37、DL-85–DL-89）：按落点三组（改代码 / 改说明 / 人来做），每项「怎样算做到」、代码证据与状态
 *                                 （✓ / 待做 / 不核验，由核验与代码事实推出），对不上号的偏差单列并给原因，末尾「实施约定」；缺省 Markdown（复制给写代码的 agent），
 *                                 --json 导出给外部系统；与 MCP 工具 tasks、页面「任务单」同一份结果
 *
 *   凡是取设计的命令（tasks、sketch-check、sketch list|preview|archive、classify）都可写位置参数或 --design <设计>，没给 --project 时按设计推出项目。
 *   sketch list <设计>            设计的各张草图（挂载点、文件、是否需要初始布局）
 *   sketch preview <设计>         归档预览（DL-50）：三关、估与实际、晋升合并保留了什么（X48）、lint:model 前后（X49），不写
 *   sketch early <设计> [--apply|--revert] [--said "<原话>"]  提前生效（X50）：把认可草图里的分层、角色、骨架名称先写进人拥有的意图文件并登记；
 *                                 缺省只预览，--revert 按记录还原；重复执行是空操作；apply / revert 由智能体带人的原话执行（DR-5）
 *   sketch archive --design <设计> [--preview] [--said "<原话>"]  归档 / 晋升（X3、X48；位置参数 <设计> 照旧可用）：三关都过才执行；
 *                                 晋升与持久草图合并（草图写了的覆盖、没写的按 ID 保留）；非预览要人的原话
 *
 *   智能体的写入与查询（第二十八轮 C1、C2、C4、C9；参数、返回值 J 与退出码见 docs/architecture/agent-interface.md §3–§9）：
 *   design new --id <设计> --name <名称> [--mount <模块>] [--goal …] [--lifetime …] [--supersedes …]   新建设计
 *   sketch write --design <设计> (--ops <ops.json> | --file <草图.yaml> --sketch <挂载点>) [--expect <sha1> | --expect-json …]   写草图
 *   design note --design <设计> --ops <records.json>                写设计记录（带 keeps 的决定与 voidNote 要原话）
 *   explainer write --module <模块> --file <图解.html> [--design <设计>] [--notes <讲法.md>]   写图解
 *   design goal|withdraw|abandon --design <设计> [--text <目标>] --said "<原话>"
 *   design handoff --design <设计> (--add "<事>" [--module|--file|--command …] [--after-merge] | --close h<N> --outcome done|dropped --said "<原话>")
 *   role set --module <模块> --role core|shared|bus|port|adapter|none --said "<原话>"
 *   design status|link --design <设计> [--sketch <挂载点>] [--select <锚点>]   设计的状态、检查单、决定记录 / 界面深链
 *   evidence '<锚点>'                与界面「依据 ›」同一份的依据
 *   所有写命令：--said 只填人在对话里说的原话；退出 0 全落、1 有没落的（看 rejected[]）、2 没跑成（什么都没写）
 *   classify [--design <设计> [--revision <轮次|sketch>] | --all-designs] [--core-only] [--override <文件>] [--write]
 *                                 未分类（calls）关系的查询 / 委托建议（ADR-0029 §5）：关系、两端、建议类型、置信度与依据；
 *                                 --override 为人工核对后的覆盖（关系 ID → 类型）；--write 把类型写回描述文件、说明改为交互口吻（只改 type 与 description 两个值；草图只改 type）
 *
 * check 与 rescan 写拦截记录。出错时退出码为 2；check 为 denied、gate 为红时退出码为 1。
 */
import fs from 'node:fs'
import path from 'node:path'
import { parse as parseYaml } from 'yaml'
import { fileURLToPath } from 'node:url'
import {
  archivePreviewText,
  CHANGE_KINDS,
  CHANGE_KIND_LABELS,
  CLARITY_KINDS,
  CLARITY_KIND_LABELS,
  type ClarityTally,
  BASIS_CHANGE_LABELS,
  REWORK_CATEGORIES,
  RULE_LABELS,
  tierNoteText,
  type CheckResult,
  type ReworkCategory,
  type SketchCheck,
} from '../src/model'
import type { DesignComparison } from './agent/service'
import { ServiceError, createService, tasksOutput } from './agent/service'
import { printClassify, runClassify } from './agent/classify'
import { GateError, descriptionText, gateErrorDoc, gatePreflight, gateTap, gateText, runGate } from './agent/gate'
import { runDiff, runSketchCheck, runSlice, type DiffDoc, type SliceInput, readExternalSketch } from './agent/diff'
import { runTurnCheck } from './agent/turn'
import { runStale, staleText } from './agent/stale'
import { runSketchValidate } from './agent/sketchValidate'
import { runSummary, summaryText } from './agent/summary'
import { installHooks, installText, type HookTarget } from './agent/installHooks'
import { measureClarityProcess } from '../vite/governanceStore'
import { cliInput, docJson, errorOut, runWriteCommand, type CommandOut, type WriteCommand } from './agent/write'
import { designLinkOut, designStatusOut } from './agent/design'
import {
  anchorCheckOut,
  anchorLocateOut,
  anchorRefreshOut,
  conclusionOut,
  historyOut,
  principlesDiffOut,
  principlesOut,
  principlesWriteOut,
  sayContextOut,
  traceOut,
} from './agent/principles'
import { evidenceOut } from './agent/evidence'
import { resolveModelRoot } from '../vite/readModelDir'
import { deriveWorkspaceRoot } from './workspace'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const argv = process.argv.slice(2).filter(a => a !== '--')
const flags = new Map<string, string | true>()
const args: string[] = []
// 第二十八轮 C1、C2、C4、C9：这些命令的值参数（只在这些命令里取值：别的命令里 --text 等仍是开关）
const AGENT_CMDS = new Set([
  'design',
  'sketch',
  'explainer',
  'role',
  'evidence',
  'tasks',
  'describe',
  // 第二十九轮 §13–§16（ADR-0099–0101）
  'principles',
  'conclusion',
  'trace',
  'history',
  'say-context',
  'anchor',
])
const AGENT_VALUES = [
  '--path',
  '--files',
  '--source-commit',
  '--id',
  '--name',
  '--goal',
  '--mount',
  '--lifetime',
  '--supersedes',
  '--said',
  '--by',
  '--file',
  '--ops',
  '--expect',
  '--expect-json',
  '--module',
  '--text',
  '--add',
  '--command',
  '--close',
  '--outcome',
  '--role',
  '--select',
  '--notes',
  '--stage',
  '--format',
  // 第二十九轮：principles --theme / --status、conclusion --version、history --since、anchor check --doc
  '--theme',
  '--status',
  '--version',
  '--since',
  '--doc',
]
const agentCmd = AGENT_CMDS.has(argv.find((a, k) => !a.startsWith('--') && !(k > 0 && ['--project', '--design', '--schema'].includes(argv[k - 1]))) ?? '')
for (let i = 0; i < argv.length; i++) {
  const a = argv[i]
  if (!a.startsWith('--')) args.push(a)
  else if (agentCmd && AGENT_VALUES.includes(a)) flags.set(a.slice(2), argv[++i] ?? '')
  else if (
    [
      '--project',
      '--names',
      '--category',
      '--limit',
      '--design',
      '--revision',
      '--override',
      '--direction',
      '--level',
      '--top',
      '--base',
      '--head',
      '--tap',
      '--schema',
      '--sketch',
      '--accepted',
      '--against',
      '--modules',
      '--diff',
      '--title',
      '--hops',
      '--from',
      '--origin',
      '--origin-url',
      '--origin-via',
      // OW-1、RV-1：own --files、review --note 带值
      '--files',
      '--note',
      // MSU-1：summary --ids
      '--ids',
      // C6：install-hooks --target、--dir
      '--target',
      '--dir',
    ].includes(a)
  )
    flags.set(a.slice(2), argv[++i] ?? '')
  // slice 的 --svg 可带文件、也可不带（不带时写 stdout）
  else if (a === '--svg' && argv[i + 1] !== undefined && !argv[i + 1].startsWith('--')) flags.set('svg', argv[++i])
  else flags.set(a.slice(2), true)
}
const [cmd, ...rest] = args
const project = typeof flags.get('project') === 'string' ? (flags.get('project') as string) : undefined
const asJson = flags.has('json')
// G23（O14，第二十八轮 1a）：在 git worktree 里没设 ARCH_WORKSPACE_ROOT 时自动推导（主检出所在目录），免得被描述项目的源码找不到
const derivedWorkspace = deriveWorkspaceRoot(root)
if (derivedWorkspace) process.env.ARCH_WORKSPACE_ROOT = derivedWorkspace
const svc = createService({ root, client: 'cli' })
/** O14：人的命令（own、baseline）写到哪里、读的哪份源码，照实说——在 worktree 里写的是 worktree 的 model/，不是正在服务的那一份 */
const whereNote = () =>
  `模型目录 ${resolveModelRoot(root)}${derivedWorkspace ? `；工作区根目录按 worktree 推导为 ${derivedWorkspace}（没设 ARCH_WORKSPACE_ROOT）` : ''}`

const VERDICT: Record<string, string> = { allowed: '允许', denied: '拒绝', unconstrained: '无约束' }
const SEV: Record<string, string> = { error: '错误', warning: '提醒', info: '已认可' }
const str = (k: string) => (typeof flags.get(k) === 'string' ? (flags.get(k) as string) : undefined)

function printChecks(r: { target: string; checks: SketchCheck[]; compare?: { baseline?: DesignComparison; current: DesignComparison; base?: string } }) {
  console.log(`核验对象：${r.target}`)
  if (!r.checks.length) console.log('  没有活动草图')
  for (const c of r.checks) {
    const who = c.design ? `设计「${c.design}」挂在「${c.mount ?? '?'}」上的草图` : `持久草图「${c.sketch}」（挂在「${c.mount ?? '?'}」）`
    console.log(
      `\n${who}（${c.lifetime}${c.supersedes ? `，替换 ${c.supersedes}` : ''}）：${c.consistent ? '一致' : `偏差 ${c.counts.error + c.counts.warning}`}（错误 ${c.counts.error} · 提醒 ${c.counts.warning} · 已认可 ${c.counts.info}）`,
    )
    for (const d of c.deviations) console.log(`  ${SEV[d.severity]}  ${d.key}  ${d.message}${d.accepted ? `（已认可：${d.accepted.reason}）` : ''}`)
  }
  const show = (title: string, cmp: DesignComparison | undefined) => {
    if (!cmp) return
    const counts = CHANGE_KINDS.filter(k => cmp.counts[k]).map(k => `${CHANGE_KIND_LABELS[k]} ${cmp.counts[k]}`)
    console.log(`\n${title}（全设计）：${counts.length ? counts.join(' · ') : '没有变化'}${cmp.pending ? ` · 待重连 ${cmp.pending}` : ''}`)
    for (const s of cmp.sketches) {
      if (!s.changes.length && !s.pending.length) continue
      console.log(`  挂在「${s.mount}」上（本张）：`)
      for (const x of s.changes) console.log(`    ${x.message}`)
      for (const id of s.pending) console.log(`    待重连：关系「${id}」`)
    }
  }
  show(`相对基线${r.compare?.base ? ` ${r.compare.base.slice(0, 7)}` : ''}`, r.compare?.baseline)
  show(`相对${r.target}`, r.compare?.current)
}

function printCheck(r: CheckResult & { external?: string }) {
  console.log(`判定：${VERDICT[r.verdict]}（${r.verdict}）`)
  for (const n of r.notes) console.log(`  · ${n}`)
  for (const c of r.checks) {
    console.log(`\n  ${c.from} → ${c.to}${c.via && c.via !== c.to ? `（经由 ${c.via}）` : ''}：${VERDICT[c.verdict]}`)
    for (const h of c.hits)
      console.log(`    ${h.allowed ? '已豁免' : '违反'} ${RULE_LABELS[h.kind]}：${h.reason}${h.allowed ? `（例外理由：${h.allowed}）` : ''}`)
    if (c.cycle.createsOrGrows) console.log(`    会${c.cycle.before ? `把模块环从 ${c.cycle.before} 个扩大到` : '形成'} ${c.cycle.after} 个模块的环`)
    console.log(c.describedBy.length ? `    已有关系覆盖：${c.describedBy.join('、')}` : '    描述中没有覆盖它的关系：如确需新增依赖，请补关系')
  }
  for (const t of r.targets) {
    console.log(`\n  目标「${t.name}」（${t.id}）：${t.responsibility ?? '（无职责说明）'}`)
    if (t.entry) console.log(`    入口：${t.entry}`)
    for (const e of t.rules.exposes) console.log(`    访问面（${e.module}）：${e.exposes.map(x => (x === 'entry' ? `入口 ${e.entry ?? '无'}` : x)).join('、')}`)
    if (t.interfaces.length) console.log(`    接口：${t.interfaces.map(i => i.name).join('、')}`)
  }
}

const I_BAND: Record<string, string> = { stable: '稳定', balanced: '居中', unstable: '易变' }
type MetricsRow = { id: string; name: string; ca: number; ce: number; instability: number | null; band: string | null; w?: number; b?: number }
const metricsText = (m: MetricsRow) =>
  `Ca ${m.ca} · Ce ${m.ce} · I ${m.instability ?? '—'}${m.band ? `（${I_BAND[m.band]}）` : ''}${m.w !== undefined ? ` · W ${m.w} · B ${m.b}` : ''}`

const KIND_TEXT: Record<string, string> = { port: '端口', operation: '操作', type: '类型', data: '数据' }
const STATE_TEXT: Record<string, string> = {
  'declared-exported': '已声明',
  'exported-only': '未声明',
  'declared-only': '未导出',
  declared: '已声明（导出未知）',
}

function printSurface(r: ReturnType<typeof svc.surface>) {
  console.log(
    `表面：${r.name}（${r.module}）  入口 ${r.entry ?? '无'}${r.w !== null ? `  W ${r.w} · B ${r.b}${r.whole ? ` · 整模块导入 ${r.whole}` : ''}` : ''}`,
  )
  console.log(`\n元素（${r.elements.length}）：`)
  for (const e of r.elements)
    console.log(
      `  ${e.name}  ${KIND_TEXT[e.kind]} · ${STATE_TEXT[e.state]}${e.fanIn ? ` · 扇入 ${e.fanIn}：${e.modules.slice(0, 5).join('、')}${e.modules.length > 5 ? ' …' : ''}` : ''}`,
    )
  if (r.bypasses.length) {
    console.log(`\n越过入口（${r.bypasses.length}）：`)
    for (const b of r.bypasses.slice(0, 30)) console.log(`  ${b.at} → ${b.to}${b.names ? `（${b.names.join('、')}）` : ''}`)
    if (r.bypasses.length > 30) console.log(`  …另 ${r.bypasses.length - 30} 处`)
  }
  if (r.suggestions.length) {
    console.log('\n建议：')
    for (const s of r.suggestions) console.log(`  - ${s}`)
  }
}

function printImpact(r: ReturnType<typeof svc.impact>) {
  console.log(`影响面：${r.name}（${r.module}）${r.valuesOnly ? '，只看值依赖' : ''}${r.inCycle ? '，在模块环中' : ''}`)
  console.log(`  ${metricsText(r.metrics)}`)
  const side = (title: string, s: NonNullable<typeof r.incoming>) => {
    console.log(`\n${title}：${s.modules} 个模块 · ${s.files} 个文件`)
    for (const g of s.byDistance) console.log(`  距离 ${g.distance}（${g.modules.length}）：${g.modules.map(m => `${m.id}${m.inCycle ? '⟳' : ''}`).join('、')}`)
  }
  if (r.incoming) side('传入（改它会牵动）', r.incoming)
  if (r.outgoing) side('传出（它要这些才能工作）', r.outgoing)
}

function printMetrics(r: ReturnType<typeof svc.metrics>) {
  if (r.kind === 'module') {
    console.log(`${r.module.name}（${r.module.id}）：${metricsText(r.module)}${r.valuesOnly ? '（只看值依赖）' : ''}`)
    console.log(`  依赖它最多的：${r.topDependents.map(x => `${x.id} ×${x.files}`).join('、') || '无'}`)
    console.log(`  它依赖最多的：${r.topDependencies.map(x => `${x.id} ×${x.files}`).join('、') || '无'}`)
    return
  }
  console.log(`${r.scope}：${r.modules.length} / ${r.total}${r.valuesOnly ? '（只看值依赖）' : ''}`)
  for (const m of r.modules) console.log(`  ${m.id}（${m.name}）  ${metricsText(m)}`)
}

function printTiers(r: ReturnType<typeof svc.tiers>) {
  const n = (m: { id: string; name: string }) => `${m.name}（${m.id}）`
  console.log(`${r.name}（${r.level}）：${r.nodes} 个子模块、依赖深度 ${r.tiers.length}、本层依赖 ${r.deps}（依赖深度是证据，不是分层；ADR-0052）`)
  const group = new Map(r.groups.flatMap(g => g.modules.map(m => [m.id, g.id] as const)))
  for (const t of r.tiers) console.log(`  深度 ${t.tier}：${t.modules.map(m => n(m) + (group.has(m.id) ? ` [环 ${group.get(m.id)}]` : '')).join('、')}`)
  if (r.isolated.length) console.log(`  孤立（不计深度）：${r.isolated.map(n).join('、')}`)
  if (r.nodes > 7) console.log(`  本层未声明分层 · ${r.nodes} 个模块（ST-1：归纳 2–5 个有原则的层，或记拆分信号）`)
  for (const x of r.notes) console.log(`  提示：${tierNoteText(x)}`)
  for (const u of r.upward) console.log(`  向上：${n(u.from)} → ${n(u.to)}  ${u.inversion ? '控制反转' : `不是控制反转：${u.relations.join('、')}`}`)
  for (const u of r.undepended) console.log(`  有交互无依赖：${n(u.from)} — ${n(u.to)}`)
  if (r.split.noFiles.length) console.log(`  不占文件的子模块：${r.split.noFiles.map(n).join('、')}`)
  for (const s of r.split.shared) console.log(`  共用文件：${s.file}（${s.modules.join('、')}）`)
}

function printStrata(r: ReturnType<typeof svc.strata>) {
  console.log(`${r.name}（${r.parent}）：${r.children} 个子模块，${r.declared ? `${r.layers.length} 层` : '未声明分层'}`)
  if (r.hint) console.log(`  ${r.hint}`)
  for (const s of r.layers) {
    const i = s.instability === null ? '—' : s.instability.toFixed(2)
    console.log(
      `  ${s.order ?? '-'}. ${s.name}（${s.id}）  I ${i}（Ca ${s.ca} / Ce ${s.ce}）  可依赖：${s.mayDependOn === null ? '不约束' : s.mayDependOn.join('、') || '无'}`,
    )
    if (s.asks) console.log(`     问：${s.asks}`)
    if (s.admits) console.log(`     判定：${s.admits}`)
    console.log(`     成员：${s.members.map(m => m.name).join('、')}`)
    for (const u of s.upward) console.log(`     向上：${u.from.name} → ${u.to.name}（层 ${u.layer}${u.typeOnly ? '，只引类型' : ''}，${u.files} 处）`)
  }
  for (const o of r.orders) {
    const mark = o.state === 'ok' ? '✓' : o.state === 'violated' ? `⚠ ${o.violations} 处违规` : '—'
    console.log(`  次序规则 ${o.id}：${o.text}  ${mark}${o.base ? `（底座：${o.base.name}）` : ''}`)
  }
  for (const x of r.notes) console.log(`  提示：${x.message}`)
}

/** 契约 §0.3：相对路径按调用方的工作目录（npm 的 INIT_CWD）解析 */
const callerPath = (p: string) => path.resolve(process.env.INIT_CWD ?? process.cwd(), p)

/** X3：架构检查；没跑成为 2（--json 时仍输出带 error 的 JSON） */
function gate(): number {
  const schemaFlag = str('schema')
  const schema = schemaFlag === undefined ? undefined : Number(schemaFlag)
  const opts = { root, project, base: str('base') ?? '', head: str('head'), schema: schema === undefined || Number.isInteger(schema) ? schema : NaN }
  try {
    // GT-12（C-1(a)）：约定草图，读不到或解析不了是没跑成
    const sketchFile = str('sketch')
    const sketch = sketchFile ? readExternalSketch(callerPath(sketchFile), sketchFile) : undefined
    if (flags.has('preflight')) {
      const r = gatePreflight(opts)
      console.error(`架构检查预检通过：项目 ${r.project}，源码 ${r.liveRoot}，base ${opts.base} = ${r.baseCommit.slice(0, 8)}，${descriptionText(root)}`)
      return 0
    }
    console.error(`架构检查：在 base（${opts.base}）与 head（${opts.head ?? '工作树'}）上各取一次代码事实…`)
    const doc = runGate({ ...opts, ...(sketch ? { sketch: { entity: sketch.entities[0], file: sketch.file, sha1: sketch.sha1 } } : {}) })
    const tap = str('tap')
    if (tap) fs.writeFileSync(callerPath(tap), gateTap(doc))
    console.log(asJson ? JSON.stringify(doc, null, 2) : gateText(doc))
    return doc.verdict === 'red' ? 1 : 0
  } catch (e) {
    if (!(e instanceof GateError)) throw e
    console.error(`架构检查没跑成（${e.code}）：${e.message}（${descriptionText(root)}）`)
    if (asJson) console.log(JSON.stringify(gateErrorDoc(e)))
    return 2
  }
}

const schemaOpt = () => {
  const f = str('schema')
  const n = f === undefined ? undefined : Number(f)
  return n === undefined || Number.isInteger(n) ? n : NaN
}

/** X2、X4 的命令：没跑成为 2，--json 时仍输出带 error 的 JSON（契约 §0.3） */
function contract(kind: string, body: () => number): number {
  try {
    return body()
  } catch (e) {
    if (!(e instanceof GateError)) throw e
    console.error(`${kind} 没跑成（${e.code}）：${e.message}（${descriptionText(root)}）`)
    if (asJson) console.log(JSON.stringify({ schemaVersion: 1, kind, error: { code: e.code, message: e.message } }))
    return 2
  }
}

/** X4 §4.1：结构差异；不判红绿 */
function diff(): number {
  return contract('arch.diff', () => {
    const sketch = str('sketch')
    console.error(`结构差异：在 base（${str('base') ?? '?'}）与 head（${str('head') ?? '工作树'}）上各取一次代码事实…`)
    const doc = runDiff({
      root,
      project,
      base: str('base') ?? '',
      head: str('head'),
      schema: schemaOpt(),
      ...(sketch ? { sketch: callerPath(sketch), sketchShown: sketch } : {}),
      accepted: str('accepted') ? callerPath(str('accepted')!) : undefined,
    })
    console.log(asJson ? JSON.stringify(doc, null, 2) : diffText(doc))
    return 0
  })
}

function diffText(d: DiffDoc): string {
  const out = [
    `结构差异（${d.project}）：${d.summary}`,
    `  base ${d.base.ref} ${d.base.commit.slice(0, 8)} · head ${d.head.ref} ${d.head.commit?.slice(0, 8) ?? '—'}`,
  ]
  for (const t of d.modules.touched) out.push(`  动了 ${t.module.name}（${t.module.id}）：${t.files.length} 个文件 +${t.added} −${t.removed}`)
  if (d.modules.unowned.length) out.push(`  没有归属的文件：${d.modules.unowned.join('、')}`)
  const deps = (title: string, list: DiffDoc['deps']['added']) => {
    for (const x of list)
      out.push(
        `  ${title} ${x.from.name} → ${x.to.name}（${x.files} 处）${[x.crossesLayer && '跨层', x.violation && '违规', x.cycle && '成环', x.undescribed && '没描述'].filter(Boolean).join('、')}`,
      )
  }
  deps('新增', d.deps.added)
  deps('消失', d.deps.removed)
  deps('变方向', d.deps.reversed)
  out.push(
    `  环度 模块 ${d.cycles.base.modules} → ${d.cycles.head.modules}，文件 ${d.cycles.base.files} → ${d.cycles.head.files}；没描述的依赖 +${d.undescribed.added} −${d.undescribed.removed}`,
  )
  for (const h of d.structuralHard) out.push(`  难撤回：${h.text}`)
  if (d.sketch) out.push(`  草图「${d.sketch.sketch.id}」：偏差 ${d.sketch.counts.error + d.sketch.counts.warning}（已认可 / 只提示 ${d.sketch.counts.info}）`)
  return out.join('\n')
}

/** X4 §4.2：外部草图核验（I5）；不判红绿 */
function sketchCheckExternal(file: string): number {
  return contract('arch.sketch-check', () => {
    const r = runSketchCheck({
      root,
      project,
      // SK-6：给了 --base 才出「约定外」；调用方传合入目标分支
      base: str('base') ?? '',
      schema: schemaOpt(),
      sketch: callerPath(file),
      sketchShown: file,
      accepted: str('accepted') ? callerPath(str('accepted')!) : undefined,
      against: str('against'),
    })
    if (asJson) console.log(JSON.stringify(r, null, 2))
    else {
      console.log(
        `草图「${r.sketch.id}」（挂在「${r.sketch.mount ?? '?'}」）对 ${r.against.ref} ${r.against.commit?.slice(0, 8) ?? ''}${'base' in r && r.base ? `（约定外相对 ${r.base.ref}）` : ''}：${r.consistent ? '一致' : `偏差 ${r.counts.error + r.counts.warning}`}（已认可 / 只提示 ${r.counts.info}）`,
      )
      for (const x of r.parseIssues) console.log(`  草图本身：${x.message}（${x.at}）`)
      for (const d of r.deviations) console.log(`  ${SEV[d.severity]}  ${d.key}  ${d.title}`)
    }
    return 0
  })
}

/** X9 §9.1（C1）：批量定位；路径来自位置参数与 --from <文件>（一行一条，`-` 为 stdin）；0 算完、2 没算成 */
function locateBatch(): number {
  return contract('arch.locate', () => {
    const fromFile = str('from')
    const listed = fromFile ? (fromFile === '-' ? fs.readFileSync(0, 'utf8') : fs.readFileSync(callerPath(fromFile), 'utf8')).split('\n') : []
    const paths = [...rest, ...listed].map(x => x.trim()).filter(Boolean)
    if (!paths.length) throw new GateError('usage', '用法：arch locate --batch <路径…> [--from <文件>|-] --project <项目> [--schema 1] [--json]')
    const schema = schemaOpt()
    if (schema !== undefined && schema !== 1) throw new GateError('schema', `不支持 --schema ${schema}；支持的版本：1`)
    let r: ReturnType<typeof svc.locateBatch>
    try {
      r = svc.locateBatch(paths, project)
    } catch (e) {
      throw new GateError(e instanceof ServiceError && /不在源码根/.test(e.message) ? 'usage' : 'load', e instanceof Error ? e.message : String(e))
    }
    const doc = { schemaVersion: 1, kind: 'arch.locate', tool: 'arch 0094/1', generatedAt: new Date().toISOString(), ...r }
    if (asJson) console.log(JSON.stringify(doc, null, 2))
    else {
      console.log(`批量定位（${r.project}）：${r.summary}`)
      for (const m of r.modules)
        console.log(
          `  ${m.module.name}（${m.module.id}）：${m.paths.length} 条路径${m.entry ? '，含入口' : ''}${m.empty ? '，头一回有代码' : ''}；牵动 ${m.impact.dependents} 个模块${m.layers.length ? `；层 ${m.layers.map(l => l.layer.name).join(' / ')}` : ''}`,
        )
      for (const p of r.paths.filter(x => x.status !== 'owned'))
        console.log(`  ${p.path}：${p.status}${p.owners.length ? `（${p.owners.map(o => o.name).join('、')}）` : ''}`)
      for (const h of r.structuralHard) console.log(`  难撤回：${h.text}`)
    }
    return 0
  })
}

/** X9 §9.2（C2）：草图校验；0 能用、1 有格式错误、2 没跑成 */
function sketchValidate(): number {
  return contract('arch.sketch-validate', () => {
    const file = str('sketch')
    if (!file) throw new GateError('usage', '用法：arch sketch validate --sketch <文件> --project <项目> [--svg [<文件>]] [--json] [--schema 1]')
    const svgFlag = flags.get('svg')
    const doc = runSketchValidate({
      root,
      project,
      schema: schemaOpt(),
      sketch: callerPath(file),
      sketchShown: file,
      accepted: str('accepted') ? callerPath(str('accepted')!) : undefined,
      svg: svgFlag !== undefined,
      title: str('title'),
    })
    if (typeof svgFlag === 'string' && doc.slice) fs.writeFileSync(callerPath(svgFlag), `${doc.slice.svg}\n`)
    if (asJson) console.log(JSON.stringify(doc, null, 2))
    else if (svgFlag === true && doc.slice) console.log(doc.slice.svg)
    else {
      console.log(`草图「${doc.sketch.id}」（挂在「${doc.sketch.mount}」）：${doc.summary}`)
      for (const i of doc.issues) console.log(`  ${i.severity === 'error' ? '错误' : i.severity === 'warning' ? '提醒' : '提示'}  ${i.message}（${i.at}）`)
      for (const c of doc.changes) console.log(`  约定：${c.message}`)
      for (const h of doc.structuralHard) console.log(`  难撤回：${h.text}`)
    }
    return doc.ok ? 0 : 1
  })
}

/** 第三轮 S2（MSU-1–MSU-5）：模块摘要，给向人说明改动的图例；0 算完（含找不到的 ID）、2 没算成 */
function summary(): number {
  return contract('arch.summary', () => {
    const sketch = str('sketch')
    const ids = [...(str('ids') ?? '').split(','), ...rest]
    const doc = runSummary({ root, project, ids, schema: schemaOpt(), ...(sketch ? { sketch: callerPath(sketch), sketchShown: sketch } : {}) })
    console.log(asJson ? JSON.stringify(doc, null, 2) : summaryText(doc))
    return 0
  })
}

/** X8：回合后判定；只提示不拦——0 判完了、2 环境问题（钩子忽略）；--text（缺省）给几行中文、--json 给文档 */
function turnCheck(): number {
  return contract('arch.turn-check', () => {
    const sketch = str('sketch')
    const doc = runTurnCheck({
      root,
      project,
      base: str('base'),
      schema: schemaOpt(),
      ...(sketch ? { sketch: callerPath(sketch), sketchShown: sketch } : {}),
      // AP-53：约定取自设计的草图；auto = 唯一一个已认可的设计（回合钩子用）
      ...(str('design') ? { design: str('design') } : {}),
    })
    if (doc.design?.note) console.error(doc.design.note)
    // TC-5（联调 54 G-2）：--text 在干净时 stdout 为空（钩子把空输出当「不说话」）；--json 照旧给整份文档
    if (asJson) console.log(JSON.stringify(doc, null, 2))
    else if (!doc.clean) console.log(doc.lines.join('\n'))
    return 0
  })
}

/** X10（C6）：合入后过期检查；0 判完（count 可以为 0）、2 没判成 */
function stale(): number {
  return contract('arch.stale', () => {
    const base = str('base')
    const head = str('head')
    if (!base || !head) throw new GateError('usage', '用法：arch stale --project <项目> --base <ref> --head <ref> [--schema 1] [--json]')
    const doc = runStale({ root, project, base, head, schema: schemaOpt() })
    console.log(asJson ? JSON.stringify(doc, null, 2) : staleText(doc))
    return 0
  })
}

/** C6（AP-54–AP-58）：回合钩子装进被描述项目的本机配置；0 装好或已是最新、2 没装成（什么都没写） */
function installHooksCmd(): number {
  return contract('arch.install-hooks', () => {
    const dir = str('dir')
    const doc = installHooks({
      root,
      project,
      target: (str('target') ?? 'claude') as HookTarget,
      ...(dir ? { dir: callerPath(dir) } : {}),
      shared: flags.has('shared'),
      dryRun: flags.has('dry-run'),
    })
    console.log(asJson ? JSON.stringify(doc, null, 2) : installText(doc))
    return 0
  })
}

/** X2：定位图；0 出图、2 没出成 */
function slice(): number {
  return contract('arch.slice', () => {
    const modules = str('modules')
    const sketch = str('sketch')
    const range = str('diff')
    const given = [modules, range].filter(Boolean).length + (sketch && !range ? 1 : 0)
    if (given !== 1)
      throw new GateError(
        'usage',
        '用法：arch slice --project <项目> (--modules a,b | --sketch <文件> | --diff <base>..<head> [--sketch <文件>]) [--svg [<文件>] | --json] [--title <标题>]',
      )
    let input: SliceInput
    if (modules)
      input = {
        mode: 'modules',
        modules: modules
          .split(',')
          .map(x => x.trim())
          .filter(Boolean),
      }
    else if (range) {
      const [b, h] = range.split('..')
      if (!b) throw new GateError('usage', '--diff 写成 <base>..<head>（head 可省，省了是工作树）')
      input = { mode: 'diff', base: b, ...(h ? { head: h } : {}), ...(sketch ? { sketch: callerPath(sketch), sketchShown: sketch } : {}) }
    } else input = { mode: 'sketch', sketch: callerPath(sketch!), sketchShown: sketch }
    const hops = str('hops')
    const doc = runSlice({
      root,
      project,
      schema: schemaOpt(),
      input,
      title: str('title'),
      accepted: str('accepted') ? callerPath(str('accepted')!) : undefined,
      ...(hops ? { hops: Number(hops) } : {}),
    })
    const svgFile = str('svg')
    if (svgFile) fs.writeFileSync(callerPath(svgFile), `${doc.svg}\n`)
    if (asJson) console.log(JSON.stringify(doc, null, 2))
    else if (!svgFile) console.log(doc.svg)
    else console.error(`定位图已写入 ${svgFile}：${doc.anchors.length} 个锚点`)
    return 0
  })
}

/** 第二十八轮 C1、C2、C4：同一个出口（AP-1）；--json 只有一份 JSON，没跑成 2 时仍给 error（AP-4） */
function emit(o: CommandOut): number {
  if (asJson) console.log(docJson(o.doc))
  else if (o.exit === 2) console.error(o.text)
  else console.log(o.text)
  return o.exit
}

/** C1 写命令；--schema 只认 1（AP-3） */
async function agentWrite(c: WriteCommand, positional: readonly string[]): Promise<number> {
  const schema = str('schema')
  if (schema !== undefined && schema !== '1') return emit(errorOut(`arch.${c}`, 'schema', `不支持的 schemaVersion：${schema}（只有 1）`))
  try {
    return emit(await runWriteCommand(svc, c, cliInput(c, flags, positional, argv), 'cli'))
  } catch (e) {
    if (e instanceof Error && e.constructor.name === 'WriteFailure') return emit(errorOut(`arch.${c}`, (e as unknown as { code: 'usage' }).code, e.message))
    throw e
  }
}

const DESIGN_WRITES: Record<string, WriteCommand> = {
  new: 'design.new',
  note: 'design.note',
  goal: 'design.goal',
  withdraw: 'design.withdraw',
  abandon: 'design.abandon',
  handoff: 'design.handoff',
}

async function run(): Promise<number> {
  switch (cmd) {
    case 'design': {
      // C1、C2（agent-interface §7、§8）
      const sub = rest[0]
      if (sub && DESIGN_WRITES[sub]) return agentWrite(DESIGN_WRITES[sub], rest.slice(1))
      const input = { project, design: str('design') ?? rest[1], sketch: str('sketch'), select: str('select') }
      if (sub === 'status') return emit(designStatusOut(svc, input))
      if (sub === 'link') return emit(designLinkOut(svc, input))
      return emit(
        errorOut(
          'arch.design',
          'usage',
          '用法：npm run arch -- design new|note|goal|withdraw|abandon|handoff|status|link --project P --design D …（见 docs/architecture/agent-interface.md §7、§8）',
        ),
      )
    }
    case 'role':
      if (rest[0] === 'set') return agentWrite('role.set', rest.slice(1))
      return emit(errorOut('arch.role', 'usage', '用法：npm run arch -- role set --module <ID> --role core|shared|bus|port|adapter|none --said "<原话>"'))
    case 'describe':
      // T6 B1（AP-37）：写当前描述（AI 拥有的 modules/、scenarios/）
      if (rest[0] === 'write') return agentWrite('describe.write', rest.slice(1))
      return emit(
        errorOut(
          'arch.describe',
          'usage',
          '用法：npm run arch -- describe write --project P (--path modules/x.yaml (--file <本地文件> | --delete) [--expect <sha1>] | --files <JSON>) [--source-commit <提交>] [--design D]',
        ),
      )
    case 'evidence':
      return emit(evidenceOut(svc, { project, anchor: rest[0] }))
    // 第二十九轮 §13–§16（ADR-0099–0101）：原则与结论、往上 / 往下追、履历、对比、说一说的材料、锚点
    case 'principles':
      if (rest[0] === 'diff') return emit(principlesDiffOut(svc, { project, base: str('base') }))
      if (rest[0] === 'write')
        return emit(
          await principlesWriteOut(
            svc,
            { project, bootstrap: flags.has('bootstrap'), file: str('file') ? callerPath(str('file')!) : undefined, said: str('said') },
            'cli',
            argv,
          ),
        )
      return emit(principlesOut(svc, { project, theme: str('theme'), status: str('status'), design: str('design') }))
    case 'conclusion':
      return emit(conclusionOut(svc, { project, id: rest[0], version: str('version'), design: str('design') }))
    case 'trace':
      return emit(traceOut(svc, { project, dir: rest[0], anchor: rest[1] }))
    case 'history':
      return emit(historyOut(svc, { project, anchor: rest[0], theme: str('theme'), since: str('since') }))
    case 'say-context':
      return emit(sayContextOut(svc, { project, design: str('design') ?? rest[0] }))
    case 'anchor':
      if (rest[0] === 'check') return emit(anchorCheckOut(svc, { project, doc: str('doc') }))
      if (rest[0] === 'locate') return emit(anchorLocateOut(svc, { project, anchor: rest[1] }))
      if (rest[0] === 'refresh') return emit(await anchorRefreshOut(svc, { project, id: rest[1], said: str('said') }, 'cli', argv))
      return emit(
        errorOut(
          'arch.anchor',
          'usage',
          '用法：npm run arch -- anchor check [--doc 路径] | locate \'<文档>#<标题路径>[/<段号>]\' | refresh <结论 ID> --said "<原话>"',
        ),
      )
    case 'gate':
      return gate()
    case 'diff':
      return diff()
    case 'slice':
      return slice()
    case 'projects':
      return out(svc.projects())
    case 'overview':
      return out(svc.overview(project))
    case 'locate':
      // C1（X9 §9.1）：多条路径或 --batch / --from 为批量定位
      if (flags.has('batch') || flags.has('from') || rest.length > 1) return locateBatch()
      // 联调 54 A-6：用法行写上批量的写法
      need(1, '<文件或模块> | --batch <路径…> [--from <文件>|-] [--schema 1] [--json]')
      return out(svc.locate(rest[0], project))
    case 'summary':
      return summary()
    case 'turn-check':
      return turnCheck()
    case 'stale':
      return stale()
    case 'install-hooks':
      return installHooksCmd()
    case 'check': {
      need(2, '<from> <to>')
      const names = typeof flags.get('names') === 'string' ? (flags.get('names') as string).split(',').filter(Boolean) : []
      const r = svc.check(rest[0], rest[1], project, names)
      if (asJson) console.log(JSON.stringify(r, null, 2))
      else printCheck(r)
      return r.verdict === 'denied' ? 1 : 0
    }
    case 'violations':
      return out(svc.violations(project, flags.has('new')))
    case 'cycles':
      return out(svc.cycles(project))
    case 'rescan':
      return out(svc.rescan(project))
    case 'issues': {
      const c = flags.get('category')
      if (c !== undefined && !(REWORK_CATEGORIES as readonly unknown[]).includes(c)) throw new ServiceError(`类别只能是 ${REWORK_CATEGORIES.join(' / ')}`)
      const r = svc.issues(project, c as ReworkCategory | undefined)
      console.log(asJson ? JSON.stringify(r.list, null, 2) : r.markdown)
      return 0
    }
    case 'hotspots': {
      const limit = typeof flags.get('limit') === 'string' ? Number(flags.get('limit')) : 10
      return out(svc.hotspots(project, flags.has('fixes') ? 'fixes' : 'changes', Number.isFinite(limit) && limit > 0 ? limit : 10))
    }
    case 'coupling':
      return out(svc.coupling(project, flags.has('isolated')))
    case 'impact': {
      need(1, '<模块> [--direction in|out] [--values-only]')
      const d = str('direction')
      if (d !== undefined && d !== 'in' && d !== 'out') throw new ServiceError('--direction 只能是 in / out')
      const r = svc.impact(rest[0], project, { direction: d, valuesOnly: flags.has('values-only') })
      if (asJson) console.log(JSON.stringify(r, null, 2))
      else printImpact(r)
      return 0
    }
    case 'metrics': {
      const top = str('top') !== undefined ? Number(str('top')) : undefined
      if (top !== undefined && !(Number.isInteger(top) && top > 0)) throw new ServiceError('--top 须为正整数')
      const r = svc.metrics(project, { module: rest[0], level: str('level'), top, valuesOnly: flags.has('values-only') })
      if (asJson) console.log(JSON.stringify(r, null, 2))
      else printMetrics(r)
      return 0
    }
    case 'tiers': {
      need(1, '<父模块>')
      const r = svc.tiers(rest[0], project)
      if (asJson) console.log(JSON.stringify(r, null, 2))
      else printTiers(r)
      return 0
    }
    case 'strata': {
      need(1, '<父模块|root>')
      const r = svc.strata(rest[0], project)
      if (asJson) console.log(JSON.stringify(r, null, 2))
      else printStrata(r)
      return 0
    }
    case 'place':
      need(2, '<父模块|root> "<职责>"')
      return out(svc.place(rest[0], rest.slice(1).join(' '), project))
    case 'surface': {
      need(1, '<模块>')
      const r = svc.surface(rest[0], project)
      if (asJson) console.log(JSON.stringify(r, null, 2))
      else printSurface(r)
      return 0
    }
    case 'report':
      return out(svc.report(project))
    case 'sketch-check': {
      // I5：外部草图（任务的约定），不判红绿；不带 --sketch 的旧行为不变
      if (str('sketch')) return sketchCheckExternal(str('sketch')!)
      const r = svc.sketchCheck(project, str('design') ?? rest[0], str('revision'))
      if (asJson) console.log(JSON.stringify(r, null, 2))
      else printChecks(r)
      return r.checks.some(c => c.counts.error) ? 1 : 0
    }
    case 'tasks': {
      const design = str('design') ?? rest[0]
      if (!design) throw new ServiceError('用法：npm run arch -- tasks <设计> [--json]（或 --design <设计>；项目按设计推出）')
      // C9：--stage n 只列那一阶段（TS-1–TS-4）；--format md|json
      const stage = str('stage') ? Number(str('stage')) : null
      if (stage !== null && !(Number.isInteger(stage) && stage > 0)) throw new ServiceError('--stage 要是正整数')
      const format = asJson || str('format') === 'json' ? 'json' : 'markdown'
      console.log(tasksOutput(svc.tasks(project, design, stage), format === 'json' ? 'json' : 'markdown'))
      return 0
    }
    case 'sketch': {
      // DL-89：设计一律可写成位置参数或 --design，项目按设计推出
      // C2（X9 §9.2）：草图校验，不按设计
      if (rest[0] === 'validate') return sketchValidate()
      const design = str('design') ?? rest[1]
      if (rest[0] === 'list' && design) return out(svc.designSketches(project, design))
      if (rest[0] === 'preview' && design) {
        // DL-50、X49：只读的归档预览（三关、晋升合并保留了什么、lint 前后对比）
        const { preview: pv } = svc.sketchArchivePreview(project, design)
        if (asJson) console.log(JSON.stringify(pv, null, 2))
        else console.log(archivePreviewText(pv))
        return 0
      }
      // C1：写草图、提前生效、归档都经写入层（early apply / revert、archive 要 --said）
      if (rest[0] === 'early') return agentWrite('sketch.early', rest.slice(1))
      if (rest[0] === 'archive') return agentWrite('sketch.archive', rest.slice(1))
      if (rest[0] === 'write') return agentWrite('sketch.write', rest.slice(1))
      throw new ServiceError(
        '用法：npm run arch -- sketch write|archive|preview|list|early <设计> [--apply|--revert] [--said "<原话>"]（或 --design <设计>）｜sketch validate --sketch <文件>',
      )
    }
    case 'classify': {
      const design = str('design') ?? rest[0]
      const proj = project ?? (design ? svc.projectFor(undefined, design) : undefined)
      if (!proj)
        throw new ServiceError(
          '用法：npm run arch -- classify [<设计> | --design <设计> [--revision <轮次>] | --all-designs] [--project <项目>] [--core-only] [--write]',
        )
      const r = runClassify({
        root,
        project: proj,
        design,
        revision: str('revision'),
        allDesigns: flags.has('all-designs'),
        write: flags.has('write'),
        coreOnly: flags.has('core-only'),
        overrides: readOverrides(str('override')),
      })
      if (asJson) console.log(JSON.stringify(r, null, 2))
      else printClassify(r)
      return 0
    }
    case 'own': {
      // OW-1（X6 §6.5，56 §6-1）：--files <逗号分隔>，路径相对描述目录，只登记这些
      const only = flags.has('files') ? (str('files') ?? '').split(',') : undefined
      const r = svc.own(project, only)
      if (asJson) {
        console.log(JSON.stringify({ schemaVersion: 1, kind: 'arch.own', ...r }, null, 2))
        return 0
      }
      console.log(
        r.partial
          ? `已写入 ${r.file}：只登记了 ${r.files.length} 个文件（${r.files.join('、') || '无'}）${r.removed.length ? `，去掉已删的 ${r.removed.join('、')}` : ''}；其余条目不变`
          : `已写入 ${r.file}：${r.files.length} 个人拥有的文件（${r.files.join('、')}）`,
      )
      console.log('此后 lint:model 对这些文件的改动报错 owned.changed；人改完再运行一次本命令。')
      console.log(whereNote())
      return 0
    }
    case 'review': {
      // RV-1（57 C-1）：描述复核落盘，口径同页面的 desk.review.confirm；MCP 不暴露
      const r = svc.review(project, (str('modules') ?? rest.join(',')).split(','), str('note'))
      if (asJson) console.log(JSON.stringify({ schemaVersion: 1, kind: 'arch.review', ...r }, null, 2))
      else console.log(`已写入 ${r.file}：${r.modules.length} 个模块的复核记录（新增 ${r.added.length}、更新 ${r.updated.length}）：${r.modules.join('、')}`)
      return 0
    }
    case 'explainer': {
      // C1：智能体写图解（判别通过才替换）
      if (rest[0] === 'write') return agentWrite('explainer.write', rest.slice(1))
      const task = str('origin')
      const r = svc.explainers(
        project,
        rest[0],
        flags.has('write'),
        task
          ? {
              task,
              ...(str('origin-url') ? { url: str('origin-url') } : {}),
              at: new Date().toISOString().slice(0, 10),
              // E-8：任务是合入后自建的（created_via: post_merge）时写上来路
              ...(str('origin-via') ? { via: str('origin-via') } : {}),
            }
          : undefined,
      )
      if (asJson) console.log(JSON.stringify(r, null, 2))
      else {
        if (!r.explainers.length) console.log(`${r.project}：没有图解`)
        for (const x of r.explainers) {
          const state = !x.recorded ? '未记录依据' : x.stale ? `基于旧描述 · ${x.changes.length} 处改动` : '依据一致'
          console.log(
            `${x.name}（${x.module}）  ${x.file}  ${state}${x.written ? ' → 已写入现在的依据' : ''}${x.origin ? `  来历：沉淀自任务 ${x.origin.task}${x.origin.via === 'post_merge' ? '（合入后自建）' : ''}` : ''}`,
          )
          for (const c of x.changes) console.log(`  ${BASIS_CHANGE_LABELS[c.kind]}  ${c.label}`)
        }
      }
      return 0
    }
    case 'baseline': {
      const b = await svc.baseline(project, async ({ id }) => measureClarityProcess(root, resolveModelRoot(root), id))
      const tally = (c: ClarityTally | null) => (c ? CLARITY_KINDS.map(k => `${CLARITY_KIND_LABELS[k]} ${c[k]}`).join('、') : '—')
      console.log(
        `已写入 ${b.file}：${b.violations} 条违规，环度 模块 ${b.cyclicity.modules} / 文件 ${b.cyclicity.files}${b.commit ? `，源码提交 ${b.commit.slice(0, 8)}` : ''}`,
      )
      if (b.clarity)
        console.log(`线的清晰度（L53）：有代码事实 ${tally(b.clarity.facts)}；无代码事实 ${tally(b.clarity.bare)}；结构视角 ${tally(b.clarity.structure)}`)
      console.log('请评审后提交这个文件；此后 lint:model 只允许违规与环度不增加，清晰度比它变差时提醒。')
      console.log(whereNote())
      return 0
    }
    default:
      console.error(
        '用法：npm run arch -- <projects|overview|gate|diff|slice|turn-check|locate|check|violations|cycles|rescan|issues|hotspots|coupling|impact|metrics|tiers|strata|place|surface|report|baseline|own|review|explainer|sketch-check|sketch|tasks|classify|principles|conclusion|trace|history|say-context|anchor> [参数] [--project <项目>] [--json]',
      )
      return 2
  }
}

/** classify --override <文件>：YAML 映射「关系 ID: queries | commands」或「关系 ID: { type, why }」 */
function readOverrides(file: string | undefined) {
  if (!file) return undefined
  const raw = (parseYaml(fs.readFileSync(path.resolve(process.cwd(), file), 'utf8')) ?? {}) as Record<string, string | { type: string; why?: string }>
  const out = new Map<string, { type: 'queries' | 'commands'; why?: string }>()
  for (const [id, v] of Object.entries(raw)) {
    const o = typeof v === 'string' ? { type: v } : v
    if (o.type !== 'queries' && o.type !== 'commands') throw new ServiceError(`覆盖文件里「${id}」的类型只能是 queries / commands`)
    out.set(id, { type: o.type, ...(o.why ? { why: o.why } : {}) })
  }
  return out
}

function need(n: number, usage: string) {
  if (rest.length < n) throw new ServiceError(`用法：npm run arch -- ${cmd} ${usage}`)
}

function out(value: unknown): number {
  console.log(JSON.stringify(value, null, 2))
  return 0
}

// 用 exitCode 而不是 exit()：输出接管道时 exit() 会截断还没写完的 stdout
try {
  process.exitCode = await run()
} catch (e) {
  console.error(e instanceof ServiceError ? e.message : e)
  process.exitCode = 2
}
