/**
 * 服务端各阶段冷启动耗时（第二十九轮 r29-perf，O17）：新进程里按项目依次计时——读描述、描述加载与校验、源码清单、代码事实（依赖解析）、
 * 治理报告、git 历史、描述的提交列表、健康度、本地状态。用法：npx vite-node scripts/perf/phases.ts -- [项目…]。只读。
 */
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { readProject, resolveModelRoot } from '../../vite/readModelDir'
import { projectDirs, resolveProjectDir } from '../../vite/modelProjects'
import { readSourceTree } from '../../vite/readSource'
import { readCodeDeps } from '../../vite/readDeps'
import { historyOptions, readSourceHistory } from '../../vite/readHistory'
import { listModelCommits } from '../../vite/readGit'
import { governanceDir, readBaseline } from '../../vite/governanceStore'
import { assignFiles, governanceReport, loadModel } from '../../src/model'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const modelRoot = resolveModelRoot(root)
const ids = process.argv.slice(2).filter(a => a !== '--')
const projects = ids.length ? ids : [...projectDirs(modelRoot).keys()]
const t = <T>(label: string, f: () => T, row: Record<string, number>): T => {
  const s = performance.now()
  const v = f()
  row[label] = Math.round(performance.now() - s)
  return v
}
const out: Record<string, Record<string, number>> = {}
for (const p of projects) {
  const row: Record<string, number> = {}
  const payload = t('读描述文件', () => readProject(modelRoot, p, root)!, row)
  const { index } = t('描述加载与校验', () => loadModel(payload.files), row)
  const tree = t('源码清单', () => readSourceTree(modelRoot, p, root)!, row)
  if (tree.status !== 'local') {
    out[p] = row
    continue
  }
  const deps = t('代码事实（依赖解析，冷）', () => readCodeDeps(tree.root, tree.files, tree.packages), row)
  t('代码事实（依赖解析，热）', () => readCodeDeps(tree.root, tree.files, tree.packages), row)
  const own = t('源码归属', () => assignFiles(index, tree.files, index.model.sourceIgnore), row)
  t('治理报告', () => governanceReport(index, own, tree, deps, readBaseline(governanceDir(modelRoot, p))), row)
  t('git 历史（冷）', () => readSourceHistory(tree.root, tree.files, historyOptions(index.model.system)), row)
  t('git 历史（热）', () => readSourceHistory(tree.root, tree.files, historyOptions(index.model.system)), row)
  t('描述的提交列表', () => listModelCommits(resolveProjectDir(modelRoot, p) ?? path.join(modelRoot, p)), row)
  row['文件数'] = tree.files.length
  out[p] = row
}
console.table(out)

// 本地状态（项目列表 ?local=1）：经 agent 服务，依赖解析已热
const { createService } = await import('../agent/service')
const { withLocal } = await import('../../vite/readLocal')
const { listProjects } = await import('../../vite/readModelDir')
const { readHealth } = await import('../../vite/readHealth')
const svc = createService({ root, client: 'mcp' })
const row2: Record<string, Record<string, number>> = {}
const s0 = performance.now()
const list = listProjects(modelRoot, root, p => readHealth(modelRoot, p.project, p.files, root))
const listMs = Math.round(performance.now() - s0)
for (const p of list.filter(x => projects.includes(x.id))) {
  const r: Record<string, number> = {}
  t('服务 load', () => svc.load(p.id), r)
  t('withLocal', () => withLocal(svc, p), r)
  row2[p.id] = r
}
console.log(`listProjects（含健康度，依赖已热）${listMs} ms`)
console.table(row2)
