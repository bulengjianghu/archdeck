/**
 * 线 D（ADR-0093）待办同源测试的夹具：冻结快照（L54）上的整台 DeskState——描述、源码清单、代码事实与基线、git 历史，
 * 都经接入层的读取函数直接提供（等同开发服务器端点），所以返工清单、对照、演化与页面上看到的同一份。
 */
import path from 'node:path'
import { nextTick } from 'vue'
import { createMemoryHistory, createRouter } from 'vue-router'
import { readProject } from '../../vite/readModelDir'
import { readExports, readSourceFile, readSourceTree } from '../../vite/readSource'
import { readCodeDeps } from '../../vite/readDeps'
import { historyOptions, readSourceHistory } from '../../vite/readHistory'
import { governanceDir, readBaseline } from '../../vite/governanceStore'
import { createDeskState, type SourceFetcher } from '../../src/state/useDeskState'
import { loadModel, type Baseline, type SourcePayload } from '../../src/model'
import { FROZEN_MODEL_ROOT, frozenEnv } from '../fixtures/frozen'

const ROOT = path.resolve(import.meta.dirname, '../..')

export async function frozenDesk(project: string, url = `/p/${project}`, baseline?: Baseline | null) {
  const payload = readProject(FROZEN_MODEL_ROOT, project, ROOT)!
  const tree = readSourceTree(FROZEN_MODEL_ROOT, project, ROOT, frozenEnv([project])) as SourcePayload
  if (tree.status !== 'local') throw new Error(`冻结的 ${project} 源码读不到`)
  const system = loadModel(payload.files).index.model.system
  const fetcher: SourceFetcher = {
    tree: async () => tree,
    file: async p => readSourceFile(tree.root, tree.files, p),
    exports: async p => readExports(tree.root, tree.files, p),
    facts: async () => ({
      deps: readCodeDeps(tree.root, tree.files, tree.packages),
      baseline: baseline !== undefined ? baseline : readBaseline(governanceDir(FROZEN_MODEL_ROOT, project)),
      ledger: [],
    }),
    history: async () => readSourceHistory(tree.root, tree.files, historyOptions(system)),
  }
  const router = createRouter({ history: createMemoryHistory(), routes: [{ path: '/p/:project', component: { render: () => null } }] })
  await router.push(url)
  const desk = createDeskState(async () => payload, { project, source: fetcher })
  desk.attachRouter(router)
  await desk.init()
  for (let i = 0; i < 400; i++) {
    await new Promise(r => setTimeout(r, 2))
    await nextTick()
    if (desk.facts.status.value === 'ready' && desk.evolution.stats.value && desk.rework.value?.facts) break
  }
  return { desk, router }
}
