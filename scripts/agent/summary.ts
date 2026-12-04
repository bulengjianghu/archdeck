/**
 * 模块摘要 `arch summary --project <项目> --ids a,b [--sketch <文件>]`（MSU-1–MSU-5，契约「第三轮补充」S2）：向人说明改动时落点图的图例——
 * 每个模块的名字、一句话职责、所在的层、父模块与打开架构台选中它的深链。只加载描述（不读源码、不算代码事实），只读。
 * 退出码：0 算完（含找不到的 ID）、2 没算成。
 */
import { loadModel, locateAll, moduleSummaries, ROOT_MOUNT, type ModuleSummaries } from '../../src/model'
import { readProject, resolveModelRoot } from '../../vite/readModelDir'
import { projectDirs } from '../../vite/modelProjects'
import { headCommit } from '../checkout'
import { readExternalSketch } from './diff'
import { GATE_SCHEMAS, GateError, docHead } from './gate'

export interface SummaryOptions {
  /** 架构台包根目录 */
  root: string
  env?: NodeJS.ProcessEnv
  project?: string
  ids: readonly string[]
  /** 约定草图的绝对路径（可选，MSU-3） */
  sketch?: string
  sketchShown?: string
  schema?: number
  now?: () => Date
}

export interface SummaryDoc extends ModuleSummaries {
  schemaVersion: number
  kind: 'arch.summary'
  tool: string
  project: string
  generatedAt: string
  /** 用的哪一份描述：架构台检出的提交；sourceCommit = 描述的 system.source.commit */
  description: { source: 'archdeck'; commit: string | null; sourceCommit: string | null }
  sketch?: { id: string; file: string; sha1: string }
}

export function runSummary(opts: SummaryOptions): SummaryDoc {
  const env = opts.env ?? process.env
  if (opts.schema !== undefined && !GATE_SCHEMAS.includes(opts.schema))
    throw new GateError('schema', `不支持 --schema ${opts.schema}；支持的版本：${GATE_SCHEMAS.join('、')}`)
  const ids = [...new Set(opts.ids.map(x => x.trim()).filter(Boolean))]
  if (!ids.length) throw new GateError('usage', '用法：arch summary --project <项目> --ids <a,b,…> [--sketch <文件>] [--schema 1] [--json]')
  const modelRoot = resolveModelRoot(opts.root, env)
  const all = [...projectDirs(modelRoot, env).keys()]
  const project = opts.project ?? env.ARCH_PROJECT ?? (all.length === 1 ? all[0] : undefined)
  if (!project) throw new GateError('project', `请用 --project 指定项目：${all.join('、')}`)
  if (!all.includes(project)) throw new GateError('project', `项目不存在：${project}（可选：${all.join('、')}）`)
  const payload = readProject(modelRoot, project, opts.root)
  if (!payload) throw new GateError('project', `项目不存在：${project}`)
  const { index, issues } = loadModel(payload.files)
  const bad = issues.filter(i => i.severity === 'error' && (i.code === 'yaml-syntax' || i.code === 'schema'))
  if (bad.length) throw new GateError('model', `项目 ${project} 的描述加载失败：${bad[0].message}`)
  const ext = opts.sketch ? readExternalSketch(opts.sketch, opts.sketchShown) : undefined
  // MSU-3：按草图父链平铺（挂在根上的父模块是系统根）
  const planned = ext ? locateAll(ext.def).map(m => ({ id: m.id, parentId: m.parentId === ROOT_MOUNT ? undefined : m.parentId, node: m.node })) : []
  const r = moduleSummaries(index, project, ids, planned)
  return {
    ...docHead('arch.summary', { root: opts.root, base: '', schema: opts.schema, now: opts.now }, project),
    description: { source: 'archdeck', commit: headCommit(opts.root), sourceCommit: index.model.system.source?.commit?.trim() || null },
    ...(ext ? { sketch: { id: ext.def.id, file: ext.file, sha1: ext.sha1 } } : {}),
    ...r,
  }
}

/** 终端里给人看的几行 */
export function summaryText(d: SummaryDoc): string {
  const out = [`模块摘要（${d.project}）：项目首页 ${d.home}`]
  for (const m of d.modules) {
    if (!m.found) {
      out.push(`  ${m.id}：描述里没有`)
      continue
    }
    out.push(
      `  ${m.name}（${m.id}）${m.planned ? '〔约定新建〕' : ''}${m.stratum ? ` · ${m.stratum.name}` : ''} · 在「${m.parent?.name}」下：${m.summary ?? '（没有职责说明）'}`,
    )
    out.push(`    ${m.deepLink}${m.anchor ? `（选中「${m.anchor.name}」）` : ''}`)
  }
  return out.join('\n')
}
