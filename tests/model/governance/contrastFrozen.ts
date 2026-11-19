/** L54：线 B 的冻结夹具——架构台自己（冻结快照 + 源码克隆）的真实判定：索引、文件归属、源码树、治理报告与基线 */
import path from 'node:path'
import { assignFiles, carriersOf, entryResolver, governanceReport, loadModel, type Baseline, type Carrier, type GovernanceReport, type ModelIndex, type SourceOwnership } from '@/model'
import { readModelDir } from '../../../vite/readModelDir'
import { readSourceTree } from '../../../vite/readSource'
import { readCodeDeps } from '../../../vite/readDeps'
import { governanceDir, readBaseline } from '../../../vite/governanceStore'
import { FROZEN_MODEL_ROOT, SELF, frozenEnv } from '../../fixtures/frozen'

const PACKAGE_ROOT = path.resolve(import.meta.dirname, '../../..')

export interface FrozenSelf {
  index: ModelIndex
  own: SourceOwnership
  report: GovernanceReport
  baseline: Baseline | null
  carriers: Map<string, Carrier>
  entryOf: (id: string) => string | null
}

let cached: FrozenSelf | null = null
export function frozenSelf(): FrozenSelf {
  if (cached) return cached
  const { files } = readModelDir(path.join(FROZEN_MODEL_ROOT, SELF), FROZEN_MODEL_ROOT)
  const { index } = loadModel(files)
  const tree = readSourceTree(FROZEN_MODEL_ROOT, SELF, PACKAGE_ROOT, frozenEnv([SELF]))
  if (!tree || tree.status !== 'local') throw new Error('冻结的架构台源码读不到（检查 ARCH_WORKSPACE_ROOT 与 ARCH_SOURCE_ROOT_H5P_ARCH_DESK）')
  const own = assignFiles(index, tree.files, index.model.sourceIgnore)
  const baseline = readBaseline(governanceDir(FROZEN_MODEL_ROOT, SELF))
  const report = governanceReport(index, own, tree, readCodeDeps(tree.root, tree.files, tree.packages), baseline)
  const entryOf = entryResolver(index, own, tree)
  cached = { index, own, report, baseline, carriers: carriersOf(index, report, { entryOf, own }), entryOf }
  return cached
}
