/**
 * agent 接口的 MCP 外壳（AG-2，规格 docs/architecture/agent-interface.md）：stdio 传输，stdout 只留给协议，日志写 stderr。
 *   npm run -s arch:mcp
 * 工具与命令行一一对应、同一个出口函数（AP-1）；只由人执行的 own、baseline、review 不进 MCP（AP-2）；check_dependency 与 rescan 写拦截记录（Q4）。
 */
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import { z } from 'zod'
import { REWORK_CATEGORIES, type ReworkCategory } from '../src/model'
import { ServiceError, createService, tasksOutput } from './agent/service'
import { docJson, errorOut as errorDoc, runWriteCommand, type CommandOut, type WriteCommand } from './agent/write'
import { designLinkOut, designStatusOut } from './agent/design'
import { evidenceOut } from './agent/evidence'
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
import { GateError, gateErrorDoc, runGate } from './agent/gate'
import { readExternalSketch, runDiff, runSlice, type SliceInput } from './agent/diff'
import { runSummary } from './agent/summary'
import { runTurnCheck } from './agent/turn'
import { runStale } from './agent/stale'
import { runSketchValidate } from './agent/sketchValidate'
import { deriveWorkspaceRoot } from './workspace'
import { runLintModel } from '../vite/lintModel'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
// O14 / G23：与命令行同一口径——在 git worktree 里没设 ARCH_WORKSPACE_ROOT 时推导到主检出所在目录（AP-50）
const derivedWorkspace = deriveWorkspaceRoot(root)
if (derivedWorkspace) process.env.ARCH_WORKSPACE_ROOT = derivedWorkspace
const svc = createService({ root, client: 'mcp' })
const server = new McpServer({ name: 'h5p-arch-desk', version: '0.1.0' })

const project = z.string().optional().describe('项目 ID；缺省为环境变量 ARCH_PROJECT 或唯一项目')

/** 统一把结果或错误包成 MCP 内容 */
function reply(fn: () => unknown) {
  try {
    return { content: [{ type: 'text' as const, text: JSON.stringify(fn(), null, 2) }] }
  } catch (e) {
    return { isError: true, content: [{ type: 'text' as const, text: e instanceof ServiceError ? e.message : String(e) }] }
  }
}

server.registerTool('list_projects', { title: '列出项目', description: '架构台中的项目及其源码是否在本地。', inputSchema: {} }, () =>
  reply(() => svc.projects()),
)

server.registerTool(
  'overview',
  {
    title: '架构治理概览',
    description: '规模、关系的证实情况、未解释的交互、违规（新增 / 已知）、环度与基线。开始一项改动前先看一眼。',
    inputSchema: { project },
  },
  ({ project }) => reply(() => svc.overview(project)),
)

server.registerTool(
  'locate',
  {
    title: '定位文件或模块',
    description:
      '给出文件或模块 ID 所属的模块、从顶层起每一级的职责、对它生效的架构规则（可依赖哪些模块、外部必须经由哪些文件访问它）、接口签名、出入关系与违规。写代码前用它了解「这里该做什么、能依赖谁」。也可以给模块的中文名：名称唯一对上时直接给模块，几个都沾边时返回 kind: candidates（ID 与名称）。',
    inputSchema: { target: z.string().describe('相对源码根目录的文件路径、模块 ID 或模块名称'), project },
  },
  ({ target, project }) => reply(() => svc.locate(target, project)),
)

server.registerTool(
  'locate_paths',
  {
    title: '批量定位一组路径',
    description:
      '开工前用（C1，契约 X9 §9.1）：给出打算改的一组文件路径（还不存在的文件按描述的归属规则预测），返回涉及哪些模块（各带所在的层、是否含入口、是否头一回有代码、改它牵动多少模块）、是否跨层、是否动对外接口、是否改分层、难撤回的改动。与命令 arch locate --batch 同一份结果。',
    inputSchema: { paths: z.array(z.string()).min(1).describe('相对源码根目录的文件路径（或源码根下的绝对路径）'), project },
  },
  ({ paths, project }) => reply(() => svc.locateBatch(paths, project)),
)

server.registerTool(
  'check_dependency',
  {
    title: '写前判定一条依赖',
    description:
      '在写下 import 之前询问是否允许：from 为源码文件或模块 ID，to 为模块 ID、源码文件，或从 from 文件出发的导入说明符（如 "../state/inject"、"../../vite/readModelDir"）；names 为命名导入的名称（用于穿透 barrel 找到真正的声明文件）。返回 allowed / denied / unconstrained、违反的规则与理由、是否会形成或扩大模块环、是否已有关系覆盖，以及目标模块的职责、访问面与接口签名。denied 时不要写这条依赖，按理由改走允许的模块或入口；确需例外请交给架构师。',
    inputSchema: {
      from: z.string(),
      to: z.string(),
      names: z.array(z.string()).optional(),
      project,
    },
  },
  ({ from, to, names, project }) => reply(() => svc.check(from, to, project, names ?? [])),
)

server.registerTool(
  'list_violations',
  {
    title: '列出违规',
    description: '违反架构规则的模块依赖，带基线状态（new 为新增、会让门禁失败；known 为基线内存量；allowed 为已豁免）与文件证据。',
    inputSchema: { onlyNew: z.boolean().optional().describe('只列新增违规'), project },
  },
  ({ onlyNew, project }) => reply(() => svc.violations(project, onlyNew ?? false)),
)

server.registerTool(
  'list_cycles',
  { title: '列出环', description: '模块环与文件环（强连通分量）、环度（各环规模平方和）及基线中的环度。', inputSchema: { project } },
  ({ project }) => reply(() => svc.cycles(project)),
)

server.registerTool(
  'rescan',
  {
    title: '重新扫描',
    description: '改完代码后重新提取依赖：返回相对基线、相对本会话上一次扫描新增与消除的违规，环度变化，以及门禁是否会失败。违规与环度只许不增加。',
    inputSchema: { project },
  },
  ({ project }) => reply(() => svc.rescan(project)),
)

server.registerTool(
  'issues',
  {
    title: '返工清单',
    description:
      '当前版本里需要人或 AI 修正的问题，按根因聚合（同一对 codeRefs 重叠的冲突文件、同一目录的未归属文件、同一对端点间未建模的步骤各为一条）：描述错误与提醒、违规（新增 / 已知 / 已豁免）、环度上升、源码归属、未证实的关系（编译期关系，以及两端之间没有任何依赖的运行时关系）、未解释的交互、结构中未建模的步骤。每条带文件行号、规则编号与建议动作（含可粘贴的 YAML 片段）。修正描述前先看它，改完用 rescan 或 lint:model 自检。',
    inputSchema: {
      format: z.enum(['markdown', 'json']).optional().describe('缺省 markdown（与命令行 npm run arch -- issues 相同）；json 为结构化结果（与 --json 相同）'),
      category: z
        .enum(REWORK_CATEGORIES as [ReworkCategory, ...ReworkCategory[]])
        .optional()
        .describe('只看一类'),
      project,
    },
  },
  ({ format, category, project }) => {
    try {
      const r = svc.issues(project, category)
      return { content: [{ type: 'text' as const, text: format === 'json' ? JSON.stringify(r.list, null, 2) : r.markdown }] }
    } catch (e) {
      return { isError: true, content: [{ type: 'text' as const, text: e instanceof ServiceError ? e.message : String(e) }] }
    }
  },
)

server.registerTool(
  'hotspots',
  {
    title: '修改 / 缺陷热度前 N 的模块',
    description:
      '按 git 历史（缺省近 180 天）统计模块的修改次数与缺陷修复次数，热度 = 次数 × √当前行数；只列有直接归属文件的模块。改一个热点模块前先看它的职责与接口。',
    inputSchema: {
      kind: z.enum(['changes', 'fixes']).optional().describe('修改热度（缺省）或缺陷热度'),
      limit: z.number().int().positive().optional(),
      project,
    },
  },
  ({ kind, limit, project }) => reply(() => svc.hotspots(project, kind ?? 'changes', limit ?? 10)),
)

server.registerTool(
  'coupling',
  {
    title: '时间耦合的模块对',
    description:
      '总在同一提交里一起改的模块对（同提交 ≥ 5 次且占两端修改次数 ≥ 30%），标注两端之间有没有模块依赖与描述关系；onlyIsolated 只列两者都没有的对——代码事实看不见的耦合，多半是未描述的运行时关系或该合并 / 拆分。',
    inputSchema: { onlyIsolated: z.boolean().optional(), project },
  },
  ({ onlyIsolated, project }) => reply(() => svc.coupling(project, onlyIsolated ?? false)),
)

server.registerTool(
  'surface',
  {
    title: '模块表面',
    description:
      '模块的表面：入口导出的符号与描述声明的接口，逐个给出种类（端口 / 操作 / 类型 / 数据）、声明状态（已声明且导出 / 导出未声明 / 声明未导出）、扇入（使用它的模块数）与使用它的模块；表面宽度 w、越过入口数 b、越过入口的文件依赖（依赖方文件:行 → 目标）与建议（提升到入口、声明接口、改经入口）。要用另一个模块的东西时先看它的表面：只从入口导入表面上的元素，不要深层导入它的内部文件。',
    inputSchema: { module: z.string().describe('模块 ID'), project },
  },
  ({ module, project }) => reply(() => svc.surface(module, project)),
)

server.registerTool(
  'impact',
  {
    title: '影响面',
    description:
      '改一个模块会牵动谁（传入闭包）、它要谁才能工作（传出闭包）：模块依赖（含只引类型——改类型也会传播）上的闭包，按距离分组、标出模块环成员；附该模块的扇入 Ca、扇出 Ce 与不稳定度 I。改一个模块的接口或数据类型之前先看它，按距离 1 的清单安排连带修改。',
    inputSchema: {
      module: z.string().describe('模块 ID'),
      direction: z.enum(['in', 'out']).optional().describe('只看一个方向：in 传入（牵动谁）/ out 传出（依赖谁）；缺省两个都给'),
      valuesOnly: z.boolean().optional().describe('只看值依赖（去掉只引类型）'),
      project,
    },
  },
  ({ module, direction, valuesOnly, project }) => reply(() => svc.impact(module, project, { direction, valuesOnly })),
)

server.registerTool(
  'metrics',
  {
    title: '扇入扇出与不稳定度',
    description:
      '模块的扇入 Ca（子树外依赖它的不同模块数）、扇出 Ce（它依赖的子树外不同模块数）与不稳定度 I = Ce ÷ (Ca + Ce)，按系统内模块计、与层次无关。I 高不等于坏（入口、组装根天然易变），I 低的模块被大量依赖、改动牵动广。有入口的模块另带表面宽度 w（被外部引用的不同入口导出数）与越过入口数 b（绕过入口的文件依赖条数）。给 module 为明细（含贡献最多的依赖方 / 被依赖方）；给 level 为该父模块的子模块；缺省全系统的叶子模块；top 按 Ca 取前 N。',
    inputSchema: {
      module: z.string().optional().describe('模块 ID：只看这个模块的明细'),
      level: z.string().optional().describe('父模块 ID：列它的子模块'),
      top: z.number().int().positive().optional().describe('按 Ca 降序取前 N'),
      valuesOnly: z.boolean().optional().describe('只看值依赖（去掉只引类型）'),
      project,
    },
  },
  ({ module, level, top, valuesOnly, project }) => reply(() => svc.metrics(project, { module, level, top, valuesOnly })),
)

server.registerTool(
  'tiers',
  {
    title: '依赖深度',
    description:
      '依赖深度是证据、不是分层（ADR-0052）；声明了分层的父模块用 strata。普通层次按本层值依赖算深度（L28）：被依赖的在下、本层没人依赖的（入口）在第 1 层、成环的合为一组同层、孤立的不占层。依赖全部朝下，向上的交互边只可能是控制反转（通知、流、经端口 / 总线 / 通道含回调，K22）；不是控制反转却向上的多半是没标的回调。另给有交互却没有值依赖的兄弟、不占文件的子模块、共用文件——模块拆分不沿文件边界的信号（K21）。分层总览不适用。',
    inputSchema: { level: z.string().describe('父模块 ID'), project },
  },
  ({ level, project }) => reply(() => svc.tiers(level, project)),
)

server.registerTool(
  'strata',
  {
    title: '声明的分层',
    description:
      '父模块声明的分层（ADR-0052）：层是父模块对子模块的分类、不占级。返回各层的回答的问题（asks）、归属判定问（admits）、原则、可依赖的层、成员、Ca / Ce / I、本层的向上依赖，与 ST-3 稳定性逆序、ST-4 单成员层、ST-5 底层只引类型的向上 import 提示。没声明分层的给出提示（子模块多于七个时按 ST-1 归纳）。',
    inputSchema: { parent: z.string().describe('父模块 ID，根写 root'), project },
  },
  ({ parent, project }) => reply(() => svc.strata(parent, project)),
)

server.registerTool(
  'place',
  {
    title: '新模块归属建议',
    description: '在已分层的父模块下新增模块前调用（ST-2）：给出各层的回答的问题与归属判定问，按职责文字的重合度排序；按 admits 选层，designNote 写一句理由。',
    inputSchema: { parent: z.string().describe('父模块 ID，根写 root'), responsibility: z.string().describe('新模块的职责'), project },
  },
  ({ parent, responsibility, project }) => reply(() => svc.place(parent, responsibility, project)),
)

server.registerTool(
  'sketch_check',
  {
    title: '草图核验',
    description:
      '架构师的草图是 AI 不能违背的约束（X4）：缺省核验活动草图（持久草图与已定稿设计的草图）对当前版本；给 design 时核验该设计的草图对当前版本，再给 revision 时对那一轮。返回每张草图的偏差（错误：缺模块、封闭子树多出子模块、父模块 / kind / core 不一致、分层（strata）与草图不一致；提醒：关系或接口没有对应）与是否一致。起草设计版本后先跑它，零错误才交评审；提醒确有理由时写进 design.yaml 的 questions 由架构师认可，不要自己改草图。',
    inputSchema: { design: z.string().optional().describe('设计 ID'), revision: z.string().optional().describe('轮次 ID，如 r1'), project },
  },
  ({ design, revision, project }) => reply(() => svc.sketchCheck(project, design, revision)),
)

server.registerTool(
  'tasks',
  {
    title: '任务单',
    description:
      '认可后的设计的任务单（TK-2–TK-4）：每一项是「代码现在是这样、草图要它变成那样」的一条差别，按落点分三组（改代码 / 改说明 / 人来做，DL-85），带改动项原号、怎样算做到（对应的核验条目）、代码证据（code 组的关系在代码事实里已证实是最低门槛）与状态（✓ / 待做 / 不核验）；Markdown 末尾自带「实施约定」（DL-89）。语义是「把代码改到位」，不是返工清单（issues）那种「描述有问题」：照「待做」的项改代码、重新生成当前描述后再查，✓ 由核验推出，不要手工勾，也不要改草图、规则与确认记录。任务单头写明是否有效（已认可 / 认可已撤回 / 预览 / 作废）。',
    inputSchema: {
      design: z.string().describe('设计 ID'),
      format: z.enum(['markdown', 'json']).optional().describe('缺省 markdown（与命令行 npm run arch -- tasks <设计> 相同）；json 与 --json 相同'),
      stage: z.number().int().positive().optional().describe('C9：只列这一阶段（1 先建下层 / 2 再搬关系 / 3 最后删旧）；同 --stage'),
      project,
    },
  },
  ({ design, format, stage, project }) => {
    try {
      return { content: [{ type: 'text' as const, text: tasksOutput(svc.tasks(project, design, stage ?? null), format) }] }
    } catch (e) {
      return { isError: true, content: [{ type: 'text' as const, text: e instanceof ServiceError ? e.message : String(e) }] }
    }
  },
)

server.registerTool(
  'prevention_report',
  { title: '拦截报告', description: '拦截记录的统计：判定次数与结果、按规则统计的拒绝、扫描中违规数与环度的首末值。', inputSchema: { project } },
  ({ project }) => reply(() => svc.report(project)),
)

// ── 第二十八轮 C1、C2、C4（agent-interface §7、§8、§6）：与命令行 --json 同一个出口（AP-1）；没跑成时 isError ──

const said = z.string().optional().describe('人的原话（关口动作必填，DR-5）：只能填人在对话里说的话，原样保存')
const by = z.string().optional().describe('执行者名，缺省 agent；只作记录')
const design = z.string().describe('设计 ID')

function out(o: CommandOut) {
  return { ...(o.exit === 2 ? { isError: true } : {}), content: [{ type: 'text' as const, text: docJson(o.doc) }] }
}
const write = (cmd: WriteCommand) => async (input: Record<string, unknown>) => out(await runWriteCommand(svc, cmd, input, 'mcp'))

server.registerTool(
  'design_new',
  {
    title: '新建设计',
    description:
      '建一份设计（C1）：design.yaml（起草中，基线 = 描述目录所在仓库的 HEAD）与挂载点的底稿草图。返回写入结果（outcome / applied / rejected / decision）与看图的链接。之后用 sketch_write 落图、design_note 记讨论定下的决定。',
    inputSchema: {
      project,
      id: z.string().describe('设计 ID（字母、数字、. _ -）'),
      name: z.string().describe('设计名称'),
      goal: z.string().optional(),
      mount: z.string().optional().describe('挂载点模块 ID，缺省 root'),
      lifetime: z.enum(['until-implemented', 'persistent']).optional(),
      supersedes: z.string().optional().describe('替换的持久草图 ID'),
      said,
      by,
    },
  },
  write('design.new'),
)

server.registerTool(
  'sketch_write',
  {
    title: '写草图',
    description:
      '写设计的草图（C1，AP-9）：yaml 整份写入一张（格式错拦整张），或 ops 按操作写入（DesignEditOp[]，坏的一条不落、依赖它的连带不落，其余照常落盘）；withdraw 撤回改动项号。expect 为读取时的指纹，不符整张不落。返回值逐条列出没落的与原因，hints.undescribed 是写入后「代码里有、草图里没有」的模块对。设计已认可时全部不落（先 design_withdraw）。',
    inputSchema: {
      project,
      design,
      sketch: z.string().optional().describe('整份写入时：挂载点'),
      yaml: z.string().optional().describe('整份写入时：草图全文（sketch: 顶层键）'),
      ops: z.array(z.record(z.string(), z.unknown())).optional().describe('按操作写入：DesignEditOp 数组'),
      withdraw: z.array(z.number().int()).optional().describe('要撤回的改动项号'),
      expect: z
        .union([z.string(), z.record(z.string(), z.string())])
        .optional()
        .describe('读取时的指纹（整份写入为 sha1；按挂载点为 { 挂载点: sha1 }）'),
      said,
      by,
    },
  },
  write('sketch.write'),
)

server.registerTool(
  'explainer_write',
  {
    title: '写图解',
    description:
      '写一个模块的图解（C1）：经同一判别（不进指纹、不改事实、不碰约束）与依据盖章，通过才替换旧图解；不通过 rejected / refused 并列原因。给 design 时写设计里的图解。stale 报出的过期模块逐个写。',
    inputSchema: {
      project,
      module: z.string().describe('模块 ID'),
      html: z.string().describe('图解 HTML 全文'),
      design: z.string().optional(),
      notes: z.string().optional().describe('讲法要求（每行一条）'),
      said,
      by,
    },
  },
  write('explainer.write'),
)

server.registerTool(
  'design_note',
  {
    title: '写设计记录',
    description:
      '写设计记录（AP-11）：ops 为 noteDecision（可带 closes、supersedes、keeps）、noteLineage、noteOpen、closeOpen、voidNote、setStage { task, stage, why? }、saveDoc { title, text, module? } 的数组，按条隔离。选项式讨论：给 2–3 个选项 → 人选定 → noteDecision 记 question / options / choice / why → sketch_write 落图。带 keeps 的决定与 voidNote 是人的表态，必须带 said。',
    inputSchema: { project, design, ops: z.array(z.record(z.string(), z.unknown())), said, by },
  },
  write('design.note'),
)

server.registerTool(
  'design_goal',
  {
    title: '改设计目标',
    description: '改起草中设计的目标（关口动作，必须带人的原话 said）。',
    inputSchema: { project, design, text: z.string().describe('目标'), said, by },
  },
  write('design.goal'),
)

server.registerTool(
  'design_withdraw',
  {
    title: '回到起草',
    description: '把已认可的设计退回起草：撤回认可带来的全部效果（DL-34），之后才能再写草图。关口动作，必须带人的原话 said。',
    inputSchema: { project, design, said, by },
  },
  write('design.withdraw'),
)

server.registerTool(
  'design_abandon',
  { title: '放弃设计', description: '放弃一份设计（关口动作，必须带人的原话 said）。', inputSchema: { project, design, said, by } },
  write('design.abandon'),
)

server.registerTool(
  'design_handoff',
  {
    title: '交接条目',
    description:
      '加或关一条「需要人做的事」（DL-110）：add 写一条开着的条目（拦认可；afterMerge 为合入后才改的延后项，不拦认可、进任务单 deferred），返回编号 h<N>；close 只收编号（design_status 的 handoffs 里拿），outcome done / dropped，关项必须带 said。',
    inputSchema: {
      project,
      design,
      add: z.string().optional().describe('要人做的事（原话）'),
      module: z.string().optional(),
      file: z.string().optional(),
      command: z.string().optional(),
      afterMerge: z.boolean().optional(),
      close: z.string().optional().describe('要关的条目编号 h<N>'),
      outcome: z.enum(['done', 'dropped']).optional(),
      said,
      by,
    },
  },
  write('design.handoff'),
)

server.registerTool(
  'role_set',
  {
    title: '设模块角色',
    description:
      '在 intent/roles.yaml 设一个模块的角色（core / shared / bus / port / adapter，none 去掉）；草图里写了 role 的以草图为准。必须带人的原话 said（G0-3）。',
    inputSchema: { project, module: z.string(), role: z.enum(['core', 'shared', 'bus', 'port', 'adapter', 'none']), said, by },
  },
  write('role.set'),
)

server.registerTool(
  'lint_model',
  {
    title: '校验描述（lint:model）',
    description:
      '校验一个项目的描述（T6 N9，AP-42，与命令行 `npm run lint:model -- --project <项目> --json` 同一个函数、同一份 JSON）：当前版本的格式、源码归属、架构治理（新增违规、环度上升为错误）、人拥有文件的指纹，设计各轮与草图逐张。ok 为 0 个错误；entries 逐个目录列出问题（错误、提醒）与摘要。改完描述（describe_write）后用它自检。',
    inputSchema: { project },
  },
  ({ project: p }) => {
    let id: string
    try {
      id = p ?? svc.projectFor(undefined)
    } catch (e) {
      return out(errorDoc('arch.lint.model', 'project', e instanceof Error ? e.message : String(e)))
    }
    const doc = runLintModel({ root, project: id })
    return { ...(doc.fatal ? { isError: true } : {}), content: [{ type: 'text' as const, text: JSON.stringify(doc, null, 2) }] }
  },
)

server.registerTool(
  'describe_write',
  {
    title: '写当前描述',
    description:
      '按代码更新当前描述（T6 B1，AP-37）：AI 拥有的 modules/、scenarios/ 下的 YAML 按整份文件写（delete 删一个文件），可同时把 system.yaml 的 source.commit 推进到描述对应的提交（stale 看它）。走写入层：先校验路径、人拥有（owned.json 里的不写）、读取指纹（expect）与格式（写后多出的描述错误整批不落，逐条列在 rejected），再写并记一条 describe.write 决定记录。写完用 tasks 看核验、stale 看过期、lint_model 自检。原话不强制；有设计时带上 design（只做关联）。',
    inputSchema: {
      project,
      design: z.string().optional().describe('关联的设计（可选）'),
      files: z
        .array(
          z.object({
            path: z.string().describe('相对项目描述目录，如 modules/pipeline.yaml'),
            yaml: z.string().optional().describe('文件全文'),
            delete: z.boolean().optional().describe('删掉这个文件'),
            expect: z.string().optional().describe('读取时的 sha1（文件原本没有写空串）'),
          }),
        )
        .optional(),
      sourceCommit: z.string().optional().describe('描述对应的源码提交（写进 system.yaml 的 source.commit）'),
      said,
      by,
    },
  },
  write('describe.write'),
)

server.registerTool(
  'sketch_early',
  {
    title: '提前生效',
    description: '已认可设计的意图提前写进意图文件（X50）：action preview 只列将写的；apply / revert 写或撤回，必须带人的原话 said。',
    inputSchema: { project, design, action: z.enum(['preview', 'apply', 'revert']).optional(), said, by },
  },
  write('sketch.early'),
)

server.registerTool(
  'sketch_archive',
  {
    title: '归档 / 晋升设计的草图',
    description:
      '设计实现、当前版本重新生成后，对当前版本核验一致时归档（X3、X8）：一次性草图把设计状态改为 implemented 并为草图覆盖的模块写确认记录；声明 supersedes 的草图晋升、整份替换对应的持久草图。三关不过即拒绝（state，message 写哪一关）。preview 只看不写；归档必须带人的原话 said。',
    inputSchema: { project, design, preview: z.boolean().optional(), said, by },
  },
  write('sketch.archive'),
)

server.registerTool(
  'design_status',
  {
    title: '设计状态',
    description:
      '一份设计的现状（C2）：状态与目标、各张草图与指纹、认可前检查单（与页面同一个函数：canAccept、blockedBy、逐项带锚点）、已认可后的任务计数与阶段、设计版本号与决定记录、开着的交接条目（编号 h<N>）、看图链接。认可是人在页面上做的：等 design.status 为 accepted 再按阶段取任务单。',
    inputSchema: { project, design },
  },
  ({ project, design }) => out(designStatusOut(svc, { project, design })),
)

server.registerTool(
  'design_link',
  {
    title: '设计的看图链接',
    description:
      '给人看图的深链（AP-8：ARCH_DESK_URL + hash 路由；没设时 url 为 null，只给 path）与离能认可还差什么（检查单）。sketch 定到那一张，select 选中一个模块或关系（m:… / r:…）。',
    inputSchema: { project, design: z.string().optional(), sketch: z.string().optional(), select: z.string().optional() },
  },
  ({ project, design, sketch, select }) => out(designLinkOut(svc, { project, design, sketch, select })),
)

server.registerTool(
  'evidence',
  {
    title: '依据',
    description:
      '一处结论的依据（C4，与页面「依据 ›」同一个函数）：锚点 <种类>:<键>[@<上下文>]——m 模块、r 关系、d 依赖（a->b）、b 本层模块对（a=>b）、t 待办、x 设计偏差（须 @design:<设计>）、f 文件[:行]、u 规则；上下文缺省当前版本。返回描述原文、代码事实（缺的标 missing）、规则原文、检查输出，以及可复制的引用 copyRef。',
    inputSchema: { project, anchor: z.string().describe('锚点，如 b:kit=>pipeline.provider、m:pipeline.provider.gate@design:split-pull') },
  },
  ({ project, anchor }) => out(evidenceOut(svc, { project, anchor })),
)

// ── C3（规格 §1）：补进 MCP 的只读命令，只包装命令行的出口函数，--json 与这里逐字相同（AP-1、AP-51） ──

/** 相对路径按调用方的工作目录解析（规格 §0.4；MCP 进程的 INIT_CWD / cwd） */
const callerPath = (p: string) => path.resolve(process.env.INIT_CWD ?? process.cwd(), p)
const schema = z.number().int().optional().describe('钉契约版本；只支持 1')
const sketchFile = z.string().optional().describe('约定草图文件（YAML，格式 04 §3.10）；相对路径按 MCP 进程的工作目录解析')

/**
 * 契约命令的回复（规格 §0.3）：文档原样；没跑成时返回同一份 `{ schemaVersion, kind, error }` 并标 isError（AP-52）。
 * `red` 为真（gate 判红、validate 有格式错）不是错误：文档照常返回，看文档里的 verdict / ok。
 */
function contractReply(kind: string, fn: () => unknown, errorDoc?: (e: GateError) => unknown) {
  try {
    return { content: [{ type: 'text' as const, text: JSON.stringify(fn(), null, 2) }] }
  } catch (e) {
    if (e instanceof GateError) {
      const doc = errorDoc ? errorDoc(e) : { schemaVersion: 1, kind, error: { code: e.code, message: e.message } }
      return { isError: true, content: [{ type: 'text' as const, text: JSON.stringify(doc) }] }
    }
    return {
      isError: true,
      content: [
        {
          type: 'text' as const,
          text: JSON.stringify({ schemaVersion: 1, kind, error: { code: 'internal', message: e instanceof Error ? e.message : String(e) } }),
        },
      ],
    }
  }
}

server.registerTool(
  'gate',
  {
    title: '架构检查（只对新增开火）',
    description:
      '同一份描述下在 base 与 head（缺省工作树）各取一次代码事实实算，只对新增开火：新增违规、环度上升、新增未描述依赖、人拥有文件未登记；每条附原则原文。verdict 为 red 时不要提交或合入，按条目改代码。给了约定草图时，草图关系覆盖的新依赖另列为「约定内的新连线，描述待跟上」、不判红。只读。与命令行 arch gate --json 同一份结果。',
    inputSchema: {
      base: z.string().describe('比较起点：分支、标签或提交'),
      head: z.string().optional().describe('缺省为源码根的工作树'),
      sketch: sketchFile,
      schema,
      project,
    },
  },
  ({ base, head, sketch, schema, project }) =>
    contractReply(
      'arch.gate',
      () => {
        const ext = sketch ? readExternalSketch(callerPath(sketch), sketch) : undefined
        return runGate({ root, project, base, head, schema, ...(ext ? { sketch: { entity: ext.entities[0], file: ext.file, sha1: ext.sha1 } } : {}) })
      },
      e => gateErrorDoc(e),
    ),
)

server.registerTool(
  'diff',
  {
    title: '结构差异',
    description:
      '两个提交（head 缺省工作树）的代码事实在同一份描述下比：动了哪些模块、新增 / 消失 / 变方向的模块依赖（跨层、违规、成环、没描述）、环度与未描述依赖的增减、涉及的场景与接口、难撤回的改动；给约定草图时附草图核验。只读、不判红绿。与 arch diff --json 同一份结果。',
    inputSchema: {
      base: z.string(),
      head: z.string().optional(),
      sketch: sketchFile,
      accepted: z.string().optional().describe('已认可偏差文件（accepted.yaml）'),
      schema,
      project,
    },
  },
  ({ base, head, sketch, accepted, schema, project }) =>
    contractReply('arch.diff', () =>
      runDiff({
        root,
        project,
        base,
        head,
        schema,
        ...(sketch ? { sketch: callerPath(sketch), sketchShown: sketch } : {}),
        accepted: accepted ? callerPath(accepted) : undefined,
      }),
    ),
)

server.registerTool(
  'slice',
  {
    title: '定位图',
    description:
      '把涉及的模块、一跳邻居与变化的线画成内联 SVG（锚点 m: / r: / d:），用来给人指「改在哪」。三选一：modules（模块 ID 列表）、sketch（约定草图）、diff（"<base>..<head>"，head 可省为工作树，可再给 sketch 叠约定）。只读。与 arch slice --json 同一份结果。',
    inputSchema: {
      modules: z.array(z.string()).optional(),
      sketch: sketchFile,
      diff: z.string().optional().describe('"<base>..<head>"'),
      title: z.string().optional(),
      accepted: z.string().optional(),
      hops: z.number().int().optional().describe('只支持 1'),
      schema,
      project,
    },
  },
  ({ modules, sketch, diff, title, accepted, hops, schema, project }) =>
    contractReply('arch.slice', () => {
      const given = (modules?.length ? 1 : 0) + (diff ? 1 : 0) + (sketch && !diff ? 1 : 0)
      if (given !== 1) throw new GateError('usage', 'modules、sketch、diff 三选一（diff 可再带 sketch）')
      let input: SliceInput
      if (modules?.length) input = { mode: 'modules', modules: modules.map(x => x.trim()).filter(Boolean) }
      else if (diff) {
        const [b, h] = diff.split('..')
        if (!b) throw new GateError('usage', 'diff 写成 <base>..<head>（head 可省，省了是工作树）')
        input = { mode: 'diff', base: b, ...(h ? { head: h } : {}), ...(sketch ? { sketch: callerPath(sketch), sketchShown: sketch } : {}) }
      } else input = { mode: 'sketch', sketch: callerPath(sketch!), sketchShown: sketch }
      return runSlice({ root, project, schema, input, title, accepted: accepted ? callerPath(accepted) : undefined, ...(hops !== undefined ? { hops } : {}) })
    }),
)

server.registerTool(
  'summary',
  {
    title: '模块摘要与深链',
    description:
      '每个模块的名字、一句话职责、所在的层、父模块与选中它的界面深链，另给项目首页；找不到的 ID 标 found: false；给约定草图时草图里的新模块按约定新建。向人说明「改的是哪几个模块」时用。只读。与 arch summary --json 同一份结果。',
    inputSchema: { ids: z.array(z.string()).min(1).describe('模块 ID'), sketch: sketchFile, schema, project },
  },
  ({ ids, sketch, schema, project }) =>
    contractReply('arch.summary', () => runSummary({ root, project, ids, schema, ...(sketch ? { sketch: callerPath(sketch), sketchShown: sketch } : {}) })),
)

server.registerTool(
  'turn_check',
  {
    title: '回合后判定',
    description:
      '一轮改完代码后调用：相对 base（缺省 HEAD，即工作树里还没提交的改动）提示新增违规、环度上升、没描述的依赖、约定外的连线（给了约定草图时）。只提示不拦；clean 为 false 时按 lines 逐条处理（改代码，或请人在界面上认可偏差）。与 arch turn-check --json 同一份结果；format: text 时只给提示行（干净时为空串，同 --text）。',
    inputSchema: {
      base: z.string().optional(),
      sketch: sketchFile,
      design: z.string().optional().describe('约定取自这个设计的草图（与 sketch 二选一）；auto = 唯一一个已认可的设计'),
      format: z.enum(['json', 'text']).optional().describe('缺省 json'),
      schema,
      project,
    },
  },
  ({ base, sketch, format, schema, project }) => {
    if (format !== 'text')
      return contractReply('arch.turn-check', () =>
        runTurnCheck({ root, project, base, schema, ...(sketch ? { sketch: callerPath(sketch), sketchShown: sketch } : {}) }),
      )
    const r = contractReply('arch.turn-check', () => {
      const doc = runTurnCheck({ root, project, base, schema, ...(sketch ? { sketch: callerPath(sketch), sketchShown: sketch } : {}) })
      return doc.clean ? '' : doc.lines.join('\n')
    })
    return r.isError ? r : { content: [{ type: 'text' as const, text: JSON.parse(r.content[0].text) as string }] }
  },
)

server.registerTool(
  'stale',
  {
    title: '合入后过期检查',
    description:
      'base..head 改到的源码让哪些模块的描述（改到的路径在 source.commit 之后也改过）或图解过期。合入后调用；有过期的图解按 explainer write 逐个重写，描述过期的按 04 重新生成。只读。与 arch stale --json 同一份结果。',
    inputSchema: { base: z.string(), head: z.string(), schema, project },
  },
  ({ base, head, schema, project }) => contractReply('arch.stale', () => runStale({ root, project, base, head, schema })),
)

server.registerTool(
  'sketch_validate',
  {
    title: '草图校验',
    description:
      '校验一份草图文件本身（与页面同一个 validateSketch）、它约定要改什么、哪些难撤回，可附落点图（svg: true）。ok 为 false 时 issues 点名格式错误。只读、不写设计。与 arch sketch validate --json 同一份结果。',
    inputSchema: {
      sketch: z.string().describe('草图文件（YAML）；相对路径按 MCP 进程的工作目录解析'),
      accepted: z.string().optional(),
      svg: z.boolean().optional(),
      title: z.string().optional(),
      schema,
      project,
    },
  },
  ({ sketch, accepted, svg, title, schema, project }) =>
    contractReply('arch.sketch-validate', () =>
      runSketchValidate({
        root,
        project,
        schema,
        sketch: callerPath(sketch),
        sketchShown: sketch,
        accepted: accepted ? callerPath(accepted) : undefined,
        svg: svg ?? false,
        title,
      }),
    ),
)

// ── 第二十九轮 §13–§16（ADR-0099–0101）：原则与结论、追溯、履历、说一说的材料、锚点；与命令行 --json 同一个出口（AP-1） ──

server.registerTool(
  'principles',
  {
    title: '原则与结论',
    description:
      '目标 → 原则 → 结论（AP-70）：目标带它的原则、主题带结论数、原则带被基于计数（现行 / 目标 / 已取代）与待办、结论带状态与现行版文字、无落点结论数（提示）。不给 design 时目标态由已认可未归档的设计算出（CL-10）；给 design 时按那份设计的目标态。',
    inputSchema: {
      project,
      theme: z.string().optional(),
      status: z.string().optional().describe('current、target、old-version、superseded，可逗号分隔'),
      design: z.string().optional(),
    },
  },
  ({ project, theme, status, design }) => out(principlesOut(svc, { project, theme, status, design })),
)

server.registerTool(
  'conclusion',
  {
    title: '一条结论',
    description:
      '一条结论的全部版本、状态、取代关系、落点（version 有值 = 引的是旧版本）、来源锚点（带状态）与相关待办（t: 锚点）。ID 写 0019-1 或 0019·1 都认。',
    inputSchema: { project, id: z.string(), version: z.number().int().optional(), design: z.string().optional() },
  },
  ({ project, id, version, design }) => out(conclusionOut(svc, { project, id, ...(version !== undefined ? { version: String(version) } : {}), design })),
)

for (const dir of ['up', 'down'] as const)
  server.registerTool(
    `trace_${dir}`,
    {
      title: dir === 'up' ? '往上追' : '往下追',
      description:
        dir === 'up'
          ? '从模块（m:）、不变式（m:<模块>#inv<k>）、规则（u:）、领域规则（sd:<文档>#rule:<编号>）、结论（cl:）往上追：逐条路径「本条 → 基于 → 为了」，没有依据时 unrooted（AP-71）。'
          : '从目标（go:）、原则（pr:）、结论（cl:）往下追：基于它的结论（现行与目标，已取代的不走）、落点与模块（透镜的范围，AP-71）。',
      inputSchema: { project, anchor: z.string() },
    },
    ({ project, anchor }) => out(traceOut(svc, { project, dir, anchor })),
  )

server.registerTool(
  'history',
  {
    title: '原则的履历',
    description: '设计（认可、实现）、动过 principles/ 的提交与 tag 的事件，最新在前；给锚点（cl: / pr: / go:）只留涉及它的（AP-72）。',
    inputSchema: { project, anchor: z.string().optional(), theme: z.string().optional(), since: z.string().optional().describe('提交或 tag') },
  },
  ({ project, anchor, theme, since }) => out(historyOut(svc, { project, anchor, theme, since })),
)

server.registerTool(
  'principles_diff',
  {
    title: '原则对比基线',
    description: '相对一个提交或 tag 的原则目录：目标、原则的增删改，结论的新增 / 修订 / 取代 / 删除（AP-73）。',
    inputSchema: { project, base: z.string() },
  },
  ({ project, base }) => out(principlesDiffOut(svc, { project, base })),
)

server.registerTool(
  'say_context',
  {
    title: '说一说的材料',
    description:
      '一份设计的改动项（带覆盖它的决定）、要揭示的模块（直接 + 一跳）、决定（依据、是否无根）、涉及的结论与原则、没有决定说明的改动（noDecision，SY-13）（AP-75）。',
    inputSchema: { project, design },
  },
  ({ project, design }) => out(sayContextOut(svc, { project, design })),
)

server.registerTool(
  'anchor_check',
  {
    title: '锚点核对',
    description:
      '结论 / 原则 / 目标的来源锚点逐个核对：ok、drift（文档那段改了）、doc-behind（结论修订了、活文档没跟；只读来源不报）、missing（找不到）（AN-7）。',
    inputSchema: { project, doc: z.string().optional().describe('只看这一篇（相对源码根）') },
  },
  ({ project, doc }) => out(anchorCheckOut(svc, { project, doc })),
)

server.registerTool(
  'anchor_locate',
  {
    title: '来源段落',
    description: "一段文档原文与从它抽出的结论：'<文档>#<标题路径>[/<段号>]' 或 '<文档>#rule:<编号>'（AN-7）。",
    inputSchema: { project, anchor: z.string() },
  },
  ({ project, anchor }) => out(anchorLocateOut(svc, { project, anchor })),
)

server.registerTool(
  'anchor_refresh',
  {
    title: '刷新锚点指纹',
    description: '人复核过「文档这段与结论现行版一致」后，把这条结论的锚点 fp 与 conclusionFp 同时刷成当前值（AN-8）；必须带人的原话。结论要改走设计，不用它。',
    inputSchema: { project, id: z.string(), said },
  },
  async ({ project, id, said }) => out(await anchorRefreshOut(svc, { project, id, said }, 'mcp')),
)

server.registerTool(
  'principles_write',
  {
    title: '首次回填原则目录',
    description:
      '只在 principles/ 为空时可用（AP-76）：text 是一个 YAML（goals、themes、sources、principles、conclusions），按文件拆开写入；必须带人的原话。之后原则与结论只经设计改。',
    inputSchema: { project, text: z.string(), said },
  },
  async ({ project, text, said }) => out(await principlesWriteOut(svc, { project, bootstrap: true, text, said }, 'mcp')),
)

await server.connect(new StdioServerTransport())
console.error('[h5p-arch-desk] MCP 服务器已就绪（stdio）')
