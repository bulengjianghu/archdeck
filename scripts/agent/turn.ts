/**
 * 回合后判定 `arch turn-check`（TC-1–TC-4，契约 X8，ADR-0094 T3.2 hook）：架构台自己安装的回合钩子（`arch install-hooks`，scripts/hooks/arch-turn.mjs，C6）在智能体一个回合结束时调它，
 * 对本回合还没提交的改动（缺省 base = HEAD，head = 源码根的工作树）跑一次只读判定，把几行中文提示回灌给智能体。
 * - 判什么：与 `arch gate` 同一份 compareGate（新增违规、环度上升、新增没描述的依赖），给了约定草图时另加 SK-6 的约定外新连线
 *   （与 `arch diff --sketch`、`sketch-check --sketch --base` 同一份）；人拥有文件未登记不提示（那是描述仓库的事，不是写代码的回合）。
 * - 约定外只在挂载点以下判（SK-6）：挂载点之外的新依赖只补一句「不在约定范围：N 条」（TC-6，联调 64 C-2），不进偏离、不算约定外。
 * - 任何时候都不拦：退出码 0 = 判完了（有没有提示都是 0），2 = 环境问题（钩子忽略）。
 * - 只读：不写 ledger、基线、指纹，不改工作树（检出走 I1 的缓存）。
 */
import fs from 'node:fs'
import path from 'node:path'
import { addedDepsOf, computeDiff, type DiffOptions } from './diff'
import { GateError, docHead, type GateOptions } from './gate'
import { designSketches, listDesigns, resolveModelRoot } from '../../vite/readModelDir'
import { projectDirs } from '../../vite/modelProjects'
import { outOfScopeDeps, plannedCover, type GateCycle, type GateUndescribed, type GateViolation, type PlannedNewModule } from '../../src/model'

export interface TurnOptions extends Omit<GateOptions, 'base' | 'head'> {
  /** 缺省 HEAD：看工作树里还没提交的改动 */
  base?: string
  /** 约定草图（已按调用方的工作目录解析） */
  sketch?: string
  sketchShown?: string
  /**
   * AP-53：约定取自设计的草图（--design <设计>），`auto` = 项目里唯一一个已认可（accepted）的设计；与 --sketch 二选一。
   * 回合钩子（C6）不知道人在做哪个设计，所以传 auto。
   */
  design?: string
}

/** AP-53：--design 解析到哪张草图；解析不出时 sketch 为 null、note 写原因（auto 时只提示，不算没跑成） */
export interface TurnDesign {
  id: string | null
  sketch: string | null
  note?: string
}

/** AP-53：设计 → 那一张草图的绝对路径。显式设计不存在或不止一张草图是没跑成（2）；auto 找不到唯一的已认可设计时不带约定 */
export function turnDesignSketch(opts: Pick<TurnOptions, 'root' | 'env' | 'project' | 'design'>): TurnDesign & { file?: string } {
  const env = opts.env ?? process.env
  const modelRoot = resolveModelRoot(opts.root, env)
  const registry = projectDirs(modelRoot, env)
  const ids = [...registry.keys()]
  const project = opts.project ?? env.ARCH_PROJECT ?? (ids.length === 1 ? ids[0] : undefined)
  if (!project || !ids.includes(project)) throw new GateError('project', project ? `项目不存在：${project}` : `请指定项目：${ids.join('、')}`)
  const dir = registry.get(project)!
  const auto = opts.design === 'auto'
  let id = opts.design!
  if (auto) {
    const accepted = listDesigns(dir).filter(d => d.status === 'accepted')
    if (accepted.length !== 1)
      return {
        id: null,
        sketch: null,
        note: accepted.length ? `已认可的设计不止一个（${accepted.map(d => d.id).join('、')}），这次不带约定草图` : '没有已认可的设计，这次不带约定草图',
      }
    id = accepted[0].id
  } else if (!fs.existsSync(path.join(dir, 'designs', id, 'design.yaml'))) throw new GateError('usage', `设计不存在：${id}`)
  const sketches = designSketches(dir, id)
  if (sketches.length === 1) return { id, sketch: sketches[0].file.path, file: path.join(dir, sketches[0].file.path) }
  const note = sketches.length ? `设计「${id}」有 ${sketches.length} 张草图，回合检查一次只核一张，用 --sketch 指定` : `设计「${id}」没有草图`
  if (!auto) throw new GateError('sketch', note)
  return { id, sketch: null, note: `${note}；这次不带约定草图` }
}

export interface TurnUnplanned {
  key: string
  from: { id: string; name: string }
  to: { id: string; name: string }
  anchor: string
}

export interface TurnDoc extends ReturnType<typeof docHead<'arch.turn-check'>> {
  base: { ref: string; commit: string }
  head: { ref: string; commit: string | null }
  description: { source: 'archdeck'; commit: string | null }
  violations: GateViolation[]
  undescribed: GateUndescribed[]
  cycles: { grew: boolean; base: { modules: number; files: number }; head: { modules: number; files: number }; added: GateCycle[] }
  /** 约定外的新连线（只在给了 --sketch 时有；没给为 null） */
  unplanned: TurnUnplanned[] | null
  /** TC-6：挂载点之外新加的模块依赖（不在约定范围，只提示；没给 --sketch 为 null，根挂载为空数组） */
  outOfScope: TurnUnplanned[] | null
  /** R3（L-89）：约定新建、代码已落在父模块下的模块（只带着走，不出提示行、不影响 clean）；没给 --sketch 为 null */
  plannedNewModules: PlannedNewModule[] | null
  counts: { violations: number; undescribed: number; cyclesAdded: number; unplanned: number; outOfScope: number; plannedNewModules: number }
  /** 给智能体看的几行（TC-3）；第一行是结论 */
  lines: string[]
  /** TC-5（联调 54 G-2）：没有任何提示；`--text` 时 stdout 为空，钩子不说话 */
  clean: boolean
  /** AP-53：给了 --design 时，约定取自哪个设计的哪张草图（没给 --design 时没有这个字段） */
  design?: TurnDesign
}

const EXAMPLE = (e: { from: string; line: number }[]) => (e[0] ? `（例：${e[0].from}:${e[0].line}）` : '')

export function runTurnCheck(input: TurnOptions): TurnDoc {
  if (input.design && input.sketch) throw new GateError('usage', '--design 与 --sketch 二选一')
  const picked = input.design ? turnDesignSketch(input) : null
  const opts: TurnOptions = picked?.file ? { ...input, sketch: picked.file, sketchShown: picked.sketch! } : input
  const base = opts.base || 'HEAD'
  const dopts: DiffOptions = { ...opts, base, ...(opts.sketch ? { sketch: opts.sketch, sketchShown: opts.sketchShown } : {}) }
  const { doc, gate: raw, index, ext } = computeDiff(dopts)
  // GT-12（C-1(a)）同口径：约定草图覆盖的新依赖不当「没描述」提示（合入前的 gate --sketch 不会因它变红）
  const planned = ext ? plannedCover(index, ext.def) : null
  const gate = planned ? { ...raw, undescribed: raw.undescribed.filter(u => !planned(u.from.id, u.to.id)) } : raw
  const unplanned = doc.sketch
    ? doc.sketch.deviations
        .filter(d => d.code === 'sketch.unplanned' && d.severity !== 'info')
        .map(d => ({ key: d.key, from: d.target.modules![0], to: d.target.modules![1], anchor: d.anchor ?? '' }))
    : null
  const name = (id: string) => ({ id, name: index.modules.get(id)?.name ?? id })
  const outOfScope = ext?.entities[0]
    ? outOfScopeDeps(index, ext.entities[0], addedDepsOf(doc)).map(d => ({ key: d.key, from: name(d.from), to: name(d.to), anchor: `d:${d.from}->${d.to}` }))
    : null
  const grew = gate.cycles.grew
  const counts = {
    violations: gate.violations.length,
    undescribed: gate.undescribed.length,
    cyclesAdded: grew ? Math.max(1, gate.cycles.added.length) : 0,
    unplanned: unplanned?.length ?? 0,
    outOfScope: outOfScope?.length ?? 0,
    plannedNewModules: doc.sketch?.plannedNewModules.length ?? 0,
  }
  const scope = base === 'HEAD' ? '本回合还没提交的改动' : `相对 ${base} 的改动`
  const lines: string[] = []
  const found = [
    counts.violations && `${counts.violations} 处违反架构规矩`,
    grew && '环度上升',
    counts.undescribed && `${counts.undescribed} 条没描述的依赖`,
    counts.unplanned && `${counts.unplanned} 条约定外的连线`,
  ].filter(Boolean)
  if (!found.length) {
    lines.push(`架构台回合检查（${doc.project}，${scope}）：没有新增违反架构规矩、没描述的依赖${unplanned ? '或约定外的连线' : ''}。`)
  } else {
    lines.push(`架构台回合检查（${doc.project}，${scope}）：新增了 ${found.join('、')}。只是提示、不拦；合入前的架构检查（gate）会相对目标分支再判一次。`)
    for (const v of gate.violations)
      lines.push(
        `- 违反架构规矩：「${v.from.name}」→「${v.to.name}」——${v.rule}${v.principles[0] ? `。原则：${v.principles[0].text}` : ''}${EXAMPLE(v.evidence)}。请撤掉这条依赖或改走允许的方向`,
      )
    if (grew)
      lines.push(
        `- 环度上升：模块 ${gate.cycles.base.modules} → ${gate.cycles.head.modules}，文件 ${gate.cycles.base.files} → ${gate.cycles.head.files}${gate.cycles.added[0] ? `（新环：${gate.cycles.added[0].members.map(m => `「${m.name}」`).join('、')}）` : ''}。请拆掉回头的那条依赖`,
      )
    for (const u of gate.undescribed)
      lines.push(
        `- 没描述的依赖：「${u.from.name}」→「${u.to.name}」${EXAMPLE(u.evidence)}。要么撤掉，要么请人在架构描述里补一条交互（合入前的 gate 会因它变红）`,
      )
    for (const x of unplanned ?? [])
      lines.push(`- 约定外的连线：「${x.from.name}」→「${x.to.name}」，设计的草图里没有。要么撤掉，要么请人说一句、回到起草（design withdraw）改草图`)
  }
  // TC-6：只提示一句，不进偏离卡、不算约定外；它们若违规或没描述，上面照常各有一行
  if (outOfScope?.length) {
    const shown = outOfScope.slice(0, 5).map(x => `「${x.from.name}」→「${x.to.name}」`)
    lines.push(
      `- 不在约定范围：${outOfScope.length} 条（${shown.join('、')}${outOfScope.length > shown.length ? ' 等' : ''}）。约定草图挂在「${name(ext!.def.mount).name}」，挂载点之外的新连线不判约定外；如果是这次任务要做的，请人说一句、回到起草，把草图挂到它们的公共父模块上`,
    )
  }
  return {
    ...docHead('arch.turn-check', { ...opts, base }, doc.project),
    base: doc.base,
    head: doc.head,
    description: doc.description,
    violations: gate.violations,
    undescribed: gate.undescribed,
    cycles: gate.cycles,
    unplanned,
    outOfScope,
    plannedNewModules: doc.sketch ? doc.sketch.plannedNewModules : null,
    counts,
    lines,
    clean: !found.length && !outOfScope?.length,
    ...(picked ? { design: { id: picked.id, sketch: picked.sketch, ...(picked.note ? { note: picked.note } : {}) } } : {}),
  }
}
