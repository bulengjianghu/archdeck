/** L54：线 B 的冻结夹具——架构台自己（冻结快照 + 源码克隆）的真实判定：索引、文件归属、源码树、治理报告与基线 */
import fs from 'node:fs'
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

const cached = new Map<string, FrozenSelf>()

/** 冻结快照里的一个项目；baseline 不给时读快照自己的治理基线（h5player 的快照没有，用 frozenH5player） */
export function frozenProject(project: string, baselineOverride?: Baseline | null): FrozenSelf {
  const key = `${project}|${baselineOverride === undefined ? '' : JSON.stringify(baselineOverride?.violations.length ?? null)}`
  const hit = cached.get(key)
  if (hit) return hit
  const { files } = readModelDir(path.join(FROZEN_MODEL_ROOT, project), FROZEN_MODEL_ROOT)
  const { index } = loadModel(files)
  const tree = readSourceTree(FROZEN_MODEL_ROOT, project, PACKAGE_ROOT, frozenEnv([project]))
  if (!tree || tree.status !== 'local') throw new Error(`冻结的 ${project} 源码读不到（检查 ARCH_WORKSPACE_ROOT 与 ${project === SELF ? 'ARCH_SOURCE_ROOT_H5P_ARCH_DESK' : '源码仓库'}）`)
  const own = assignFiles(index, tree.files, index.model.sourceIgnore)
  const baseline = baselineOverride === undefined ? readBaseline(governanceDir(FROZEN_MODEL_ROOT, project)) : baselineOverride
  const report = governanceReport(index, own, tree, readCodeDeps(tree.root, tree.files, tree.packages), baseline)
  const entryOf = entryResolver(index, own, tree)
  const out = { index, own, report, baseline, carriers: carriersOf(index, report, { entryOf, own }), entryOf }
  cached.set(key, out)
  return out
}

export const frozenSelf = (): FrozenSelf => frozenProject(SELF)

/**
 * h5player 的冻结快照（描述与源码都在 d7f40860）配上 2026-11-17 当时登记的治理基线（快照目录里没有基线文件，
 * 这里另存一份 fixtures/h5player-baseline.json，取自同一提交的 model/h5player/governance/baseline.json）——对照态的「已登记」要用它
 */
export const frozenH5player = (): FrozenSelf =>
  frozenProject('h5player', JSON.parse(fs.readFileSync(path.join(import.meta.dirname, 'fixtures', 'h5player-baseline.json'), 'utf8')) as Baseline)
