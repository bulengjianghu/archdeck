/**
 * 架构检查 `arch gate`（契约 X3，ADR-0094 I1、I2）：在 base 与 head 两个提交上各取一次代码事实，
 * 用同一份描述（架构台检出里的 model/<项目>/，I1）各自实算治理报告，交给模型层 compareGate 比较。
 *
 * - base 按 I1 在系统临时目录检出（scripts/checkout.ts，借对象库、按提交缓存）；head 缺省是源码根的工作树，给了 --head 也按 I1 检出。
 * - 用 ARCH_SOURCE_ROOT_<项目> 把源码根指到检出目录，各建一个 service（service 按项目 ID 缓存，两边不能共用一个）。
 * - 只读：load(p, true) 不写 ledger、基线与指纹；不改任何工作树。
 * - 退出码：0 绿、1 红、2 没跑成（GateError）。预检（--preflight）单独可跑，放在 CI / 合入检查的准备步骤里（P3）。
 */
import path from 'node:path'
import { compareGate, loadModel, plannedCover, plannedNewModules, type GateResult, type PlannedNewModule, type SketchEntity } from '../../src/model'
import { readProject, resolveModelRoot } from '../../vite/readModelDir'
import { projectDirs, resolveProjectDir } from '../../vite/modelProjects'
import { readSourceTree, sourceRootEnvKey } from '../../vite/readSource'
import { CheckoutError, cachedCheckout, checkoutCacheDir, headCommit, isWorkTree, pruneCheckouts, resolveCommit } from '../checkout'
import { ServiceError, createService, type Loaded } from './service'

/** 本实现支持的契约版本（契约 §0.1） */
export const GATE_SCHEMAS: readonly number[] = [1]
export const GATE_TOOL = 'arch 0094/1'

/** 没跑成（退出码 2）；code 进 JSON 的 error.code */
export class GateError extends Error {
  constructor(
    readonly code: 'usage' | 'schema' | 'project' | 'source' | 'base' | 'head' | 'checkout' | 'model' | 'language' | 'load' | 'sketch' | 'slice' | 'render',
    message: string,
  ) {
    super(message)
  }
}

export interface GateOptions {
  /** 架构台包根目录 */
  root: string
  env?: NodeJS.ProcessEnv
  project?: string
  base: string
  /** 缺省为源码根的工作树 */
  head?: string
  /** 只给 1；缺省为最新 */
  schema?: number
  /** 测试注入的产出时间 */
  now?: () => Date
}

/** GT-12（C-1(a)）：gate 的约定草图（命令行已读好） */
export interface GateRunOptions extends GateOptions {
  sketch?: { entity: SketchEntity; file: string; sha1: string }
}

export interface GateDoc extends GateResult {
  schemaVersion: number
  kind: 'arch.gate'
  tool: string
  project: string
  generatedAt: string
  base: { ref: string; commit: string }
  head: { ref: string; commit: string | null }
  description: { source: 'archdeck'; commit: string | null }
  /** 给了 --sketch 时：约定草图（plannedUndescribed 按它判） */
  sketch?: { id: string; file: string; sha1: string }
}

/** 支持的源码语言（架构台只提取 TS / JS 的代码事实，ADR-0094 后果） */
const SUPPORTED = /\.(ts|tsx|mts|cts|js|jsx|mjs|cjs|vue)$/

export interface Ready {
  project: string
  liveRoot: string
  baseCommit: string
  /** 用的哪一份描述：架构台检出的提交（A-2：预检也打出来，环境异常时证据里也查得到） */
  description: string | null
}

/** 预检与没跑成时给人看的「描述 archdeck@<提交>」（A-2） */
export const descriptionText = (root: string) => `描述 archdeck@${headCommit(root)?.slice(0, 12) ?? '未知'}`

/** 预检（契约 §3.5）：项目在、源码根是 git 工作树、base 能解析、描述能加载、语言受支持；不过抛 GateError */
export function gatePreflight(opts: GateOptions, needBase = true): Ready {
  const env = opts.env ?? process.env
  if (opts.schema !== undefined && !GATE_SCHEMAS.includes(opts.schema))
    throw new GateError('schema', `不支持 --schema ${opts.schema}；支持的版本：${GATE_SCHEMAS.join('、')}`)
  if (needBase && !opts.base) throw new GateError('usage', '缺 --base <ref>（目标分支，如 origin/main）')
  const modelRoot = resolveModelRoot(opts.root, env)
  const ids = [...projectDirs(modelRoot, env).keys()]
  const project = opts.project ?? env.ARCH_PROJECT ?? (ids.length === 1 ? ids[0] : undefined)
  if (!project) throw new GateError('project', `请用 --project 指定项目：${ids.join('、')}`)
  if (!ids.includes(project)) throw new GateError('project', `项目不存在：${project}（可选：${ids.join('、')}）`)
  const payload = readProject(modelRoot, project, opts.root)
  if (!payload) throw new GateError('project', `项目不存在：${project}`)
  const bad = loadModel(payload.files).issues.filter(i => i.severity === 'error' && (i.code === 'yaml-syntax' || i.code === 'schema'))
  if (bad.length) throw new GateError('model', `项目 ${project} 的描述加载失败：${bad[0].message}${bad.length > 1 ? `（另 ${bad.length - 1} 处）` : ''}`)
  const tree = readSourceTree(modelRoot, project, opts.root, env)
  if (!tree || tree.status !== 'local')
    throw new GateError('source', `项目 ${project} 读不到源码：${tree?.reason ?? '项目不存在'}（检查 ${sourceRootEnvKey(project)}）`)
  if (!isWorkTree(tree.root)) throw new GateError('source', `${sourceRootEnvKey(project)} 指向的 ${tree.root} 不是 git 工作树`)
  if (!tree.files.some(f => SUPPORTED.test(f))) throw new GateError('language', `项目 ${project} 的源码里没有架构台支持的语言（TS / JS）`)
  let baseCommit = ''
  if (needBase)
    try {
      baseCommit = resolveCommit(tree.root, opts.base)
    } catch (e) {
      throw new GateError('base', (e as Error).message)
    }
  return { project, liveRoot: tree.root, baseCommit, description: headCommit(opts.root) }
}

/** 两次只读加载的结果（I1）：base 与 head 各一份，同一份描述；arch gate / diff / slice 共用 */
export interface Sides {
  ready: Ready
  base: Loaded
  head: Loaded
  headRef: string
  headCommit: string | null
  /** 出处前缀：描述目录在架构台包内时为相对路径，否则为模型根目录名/项目 */
  modelDir: string
  /** head 是否就是源码根的工作树（没给 --head） */
  worktree: boolean
}

/** 一边的加载结果 */
export interface Side {
  loaded: Loaded
  ref: string
  commit: string | null
}

/** I1：按提交检出（缓存在 ARCH_CHECKOUT_CACHE 或系统临时目录）并只读加载一边；ref 缺省为源码根的工作树 */
function sideLoader(opts: GateOptions, ready: Ready) {
  const env = opts.env ?? process.env
  const { project, liveRoot } = ready
  const cacheDir = checkoutCacheDir(env)
  const checkout = (commit: string) => {
    try {
      return cachedCheckout({ liveRoot, commit, name: project, cacheDir })
    } catch (e) {
      throw new GateError('checkout', e instanceof CheckoutError ? e.message : String(e))
    }
  }
  const key = sourceRootEnvKey(project)
  // service 按项目 ID 缓存：每边各一个，源码根各指一份
  const loadAt = (dir: string) => {
    try {
      return createService({ root: opts.root, client: 'cli', env: { ...env, [key]: dir } }).load(project, true)
    } catch (e) {
      throw new GateError('load', e instanceof ServiceError || e instanceof Error ? e.message : String(e))
    }
  }
  /** 先把要用的检出都备好（清理在加载前做，用过的刚更新了使用时间，不会被清掉） */
  const dirOf = (ref: string | undefined, code: 'base' | 'head', commit?: string) => {
    if (!ref) return { dir: liveRoot, ref: 'worktree' }
    let c = commit
    if (!c)
      try {
        c = resolveCommit(liveRoot, ref)
      } catch (e) {
        throw new GateError(code, (e as Error).message)
      }
    return { dir: checkout(c), ref }
  }
  const load = (at: { dir: string; ref: string }): Side => ({ loaded: loadAt(at.dir), ref: at.ref, commit: headCommit(at.dir) })
  return { dirOf, load, prune: () => pruneCheckouts(cacheDir) }
}

/** 出处前缀：描述目录在架构台包内（缺省 model/）时为相对路径，否则（ARCH_MODEL_ROOT 指到别处）为模型根目录名/项目 */
function modelDirOf(opts: GateOptions, project: string): string {
  const env = opts.env ?? process.env
  const modelRoot = resolveModelRoot(opts.root, env)
  // 描述目录在架构台包内（缺省 model/）时为相对路径；在工作区别的仓库里（ADR-0106）或 ARCH_MODEL_ROOT 指到别处时，取「所在目录/描述目录」
  const dir = resolveProjectDir(modelRoot, project, env) ?? path.join(modelRoot, project)
  const rel = path.relative(opts.root, dir)
  return (rel.startsWith('..') || path.isAbsolute(rel) ? `${path.basename(path.dirname(dir))}/${path.basename(dir)}` : rel).split(path.sep).join('/')
}

/** I1：预检、按提交检出（缓存在 ARCH_CHECKOUT_CACHE 或系统临时目录，顺手按 LRU / 7 天清理，A-1）、两次只读加载 */
export function loadSides(opts: GateOptions): Sides {
  const ready = gatePreflight(opts)
  const l = sideLoader(opts, ready)
  const b = l.dirOf(opts.base, 'base', ready.baseCommit)
  const h = l.dirOf(opts.head, 'head')
  l.prune()
  const base = l.load(b)
  const head = l.load(h)
  return {
    ready,
    base: base.loaded,
    head: head.loaded,
    headRef: head.ref,
    headCommit: head.commit,
    modelDir: modelDirOf(opts, ready.project),
    worktree: !opts.head,
  }
}

/** I5：只加载一边（sketch-check --sketch 的 --against）；ref 缺省为源码根的工作树 */
export function loadOne(opts: GateOptions, ref?: string): { ready: Ready; side: Side; modelDir: string } {
  const ready = gatePreflight(opts, false)
  const l = sideLoader(opts, ready)
  const at = l.dirOf(ref, 'head')
  l.prune()
  return { ready, side: l.load(at), modelDir: modelDirOf(opts, ready.project) }
}

/**
 * R3（L-89）：约定新建的模块——草图里写了、描述里没有，base→head 新加的源码文件（head 的清单有、base 的没有，不在忽略清单里）
 * 落在它的父模块下的（模型层 plannedNewModules）；gate / diff / sketch-check / turn-check 共用
 */
export function plannedNewOf(s: Pick<Sides, 'base' | 'head'>, def: SketchEntity['def']): PlannedNewModule[] {
  const added = [...s.head.files].filter(f => !s.base.files.has(f) && !s.head.own.ignored.has(f))
  return plannedNewModules(s.head.index, def, { owners: s.head.own.owners, added })
}

/** 契约共用的文档头（§0.2） */
export const docHead = <K extends string>(kind: K, opts: GateOptions, project: string) => ({
  schemaVersion: opts.schema ?? GATE_SCHEMAS[GATE_SCHEMAS.length - 1],
  kind,
  tool: GATE_TOOL,
  project,
  generatedAt: (opts.now?.() ?? new Date()).toISOString(),
})

/** 架构检查：两次只读加载、比较，给出契约 §3.6 的文档 */
export function runGate(opts: GateRunOptions): GateDoc {
  const s = loadSides(opts)
  const planned = opts.sketch ? plannedCover(s.head.index, opts.sketch.entity.def) : undefined
  const plannedNew = opts.sketch ? plannedNewOf(s, opts.sketch.entity.def) : undefined
  const result = compareGate({
    index: s.head.index,
    base: s.base.report,
    head: s.head.report,
    headIssues: s.head.issues,
    modelDir: s.modelDir,
    planned,
    plannedNew,
  })
  return {
    ...docHead('arch.gate', opts, s.ready.project),
    base: { ref: opts.base, commit: s.ready.baseCommit },
    head: { ref: s.headRef, commit: s.headCommit },
    description: { source: 'archdeck', commit: s.ready.description },
    ...(opts.sketch ? { sketch: { id: opts.sketch.entity.def.id, file: opts.sketch.file, sha1: opts.sketch.sha1 } } : {}),
    ...result,
  }
}

/** 退出码 2 时 --json 的输出（契约 §0.3） */
export const gateErrorDoc = (e: GateError, schema = 1) => ({ schemaVersion: schema, kind: 'arch.gate', error: { code: e.code, message: e.message } })

// ── TAP 13（契约 §3.7）：每类一条套件、每个条目一个用例；没有条目的类给一条通过的用例 ──

/** 用例名一行、不带 TAP 指令符 # */
const caseName = (s: string) =>
  s
    .replace(/[\r\n]+/g, ' ')
    .replace(/#/g, '＃')
    .trim()
/** YAML 单引号串 */
const yamlQuote = (s: string) => `'${s.replace(/[\r\n]+/g, ' ').replace(/'/g, "''")}'`

interface TapCase {
  ok: boolean
  name: string
  message?: string
}

export function gateTap(
  doc: Pick<GateDoc, 'violations' | 'cycles' | 'undescribed' | 'owned'> &
    Partial<Pick<GateDoc, 'violationsRemoved' | 'plannedUndescribed' | 'plannedNewModules'>>,
): string {
  const planned = doc.plannedUndescribed?.length ?? 0
  const fresh = doc.plannedNewModules ?? []
  const firstPrinciple = (ps: readonly { text: string; source: string }[], label: string) => (ps[0] ? `${label}：${ps[0].text}` : undefined)
  const removed = doc.violationsRemoved ?? 0
  const suites: { name: string; cases: TapCase[]; pass: string; extra?: TapCase[] }[] = [
    {
      name: '违反架构规矩',
      pass: '没有新增',
      cases: doc.violations.map(v => ({ ok: false, name: `${v.from.name} → ${v.to.name}：${v.rule}`, message: firstPrinciple(v.principles, '原则') })),
      // A-3：消掉的违规另起一条通过的用例，放行门据此说「这次消掉了 N 处」
      extra: removed ? [{ ok: true, name: `消掉 ${removed} 处（目标分支上有、这次没有了）` }] : [],
    },
    {
      name: '环',
      pass: '没有新增的环',
      cases: doc.cycles.grew
        ? [
            ...doc.cycles.added.map(c => ({
              ok: false,
              name: `新出现的环：${c.members
                .slice(0, 6)
                .map(m => m.name)
                .join('、')}${c.members.length > 6 ? ` 等 ${c.members.length} 个模块` : ''}`,
              message: firstPrinciple(c.principles, '背景（父模块的原则）'),
            })),
            {
              ok: false,
              name: `环度上升：模块 ${doc.cycles.base.modules} → ${doc.cycles.head.modules}，文件 ${doc.cycles.base.files} → ${doc.cycles.head.files}`,
            },
          ]
        : [],
    },
    {
      name: '没描述的依赖',
      pass: '没有新增',
      cases: doc.undescribed.map(u => ({ ok: false, name: `${u.from.name} → ${u.to.name}`, message: firstPrinciple(u.principles, '背景（父模块的原则）') })),
      // GT-12（C-1(a)）：约定内的新连线另起一条通过的用例，放行门据此出一条提示
      extra: [
        ...(planned
          ? [
              {
                ok: true,
                name: `约定内的新连线，描述待跟上 ${planned} 条`,
                message: doc.plannedUndescribed!.map(u => `${u.from.name} → ${u.to.name}`).join('；'),
              },
            ]
          : []),
        // R3（L-89）：约定新建的模块另起一条通过的用例，合入后说明书补上
        ...(fresh.length
          ? [{ ok: true, name: `约定新建的模块 ${fresh.length} 个，合入后说明书补上`, message: fresh.map(m => `${m.name}（${m.id}）`).join('；') }]
          : []),
      ],
    },
    { name: '人拥有的文件', pass: '都已登记', cases: doc.owned.map(o => ({ ok: false, name: `${o.file} 改了没登记` })) },
  ]
  const lines = ['TAP version 13', `1..${suites.length}`]
  suites.forEach((s, i) => {
    const cases = [...(s.cases.length ? s.cases : [{ ok: true, name: s.pass }]), ...(s.extra ?? [])]
    lines.push(`# Subtest: ${s.name}`)
    cases.forEach((c, j) => {
      lines.push(`    ${c.ok ? 'ok' : 'not ok'} ${j + 1} - ${caseName(c.name)}`)
      if (c.message) lines.push('      ---', `      message: ${yamlQuote(c.message)}`, '      ...')
    })
    lines.push(`    1..${cases.length}`)
    lines.push(`${cases.every(c => c.ok) ? 'ok' : 'not ok'} ${i + 1} - ${s.name}`)
  })
  return `${lines.join('\n')}\n`
}

/** 终端里给人看的文本 */
export function gateText(doc: GateDoc): string {
  const out = [
    `架构检查（${doc.project}）：${doc.verdict === 'green' ? '绿' : '红'}——${doc.summary}`,
    `  base ${doc.base.ref} ${doc.base.commit.slice(0, 8)} · head ${doc.head.ref} ${doc.head.commit?.slice(0, 8) ?? '—'}`,
    `  已有违规 ${doc.violationsKnown} 条（不拦）${doc.violationsRemoved ? `，消掉 ${doc.violationsRemoved} 处` : ''}；环度 模块 ${doc.cycles.base.modules} → ${doc.cycles.head.modules}，文件 ${doc.cycles.base.files} → ${doc.cycles.head.files}`,
  ]
  for (const v of doc.violations) {
    out.push(`\n  违反 ${v.from.name}（${v.from.id}）→ ${v.to.name}（${v.to.id}）：${v.rule}`)
    for (const p of v.principles) out.push(`    原则（${p.source}）：${p.text}${p.adr ? `（${p.adr}）` : ''}  ${p.at}`)
    for (const e of v.evidence) out.push(`    ${e.from}:${e.line} → ${e.via ? `${e.via} ⇒ ` : ''}${e.to}`)
    if (v.more) out.push(`    …另 ${v.more} 处`)
  }
  if (doc.cycles.grew)
    for (const c of doc.cycles.added)
      out.push(`\n  新出现的环：${c.members.map(m => m.name).join('、')}${c.principles[0] ? `\n    背景：${c.principles[0].text}` : ''}`)
  for (const u of doc.undescribed) {
    out.push(`\n  没描述的依赖 ${u.from.name}（${u.from.id}）→ ${u.to.name}（${u.to.id}）${u.principles[0] ? `\n    背景：${u.principles[0].text}` : ''}`)
    for (const e of u.evidence) out.push(`    ${e.from}:${e.line} → ${e.to}`)
  }
  if (doc.plannedUndescribed.length) {
    out.push(`\n  约定内的新连线，描述待跟上 ${doc.plannedUndescribed.length} 条（不拦；合入后由 arch stale 判描述过期）：`)
    for (const u of doc.plannedUndescribed) out.push(`    ${u.from.name}（${u.from.id}）→ ${u.to.name}（${u.to.id}）`)
  }
  if (doc.plannedNewModules.length) {
    out.push(`\n  约定新建的模块 ${doc.plannedNewModules.length} 个（不拦；合入后说明书补上）：`)
    for (const m of doc.plannedNewModules) out.push(`    ${m.name}（${m.id}），在「${m.parent}」下：${m.files.join('、')}`)
  }
  for (const o of doc.owned) out.push(`\n  人拥有的文件改了没登记：${o.file}`)
  return out.join('\n')
}
