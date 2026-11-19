/**
 * 线 D 的本地假实现与夹具（第二十六轮；03 第 2 节「使用者在拥有者合入前按签名写本地假实现」）。
 * - frozenDesk()：冻结快照里的架构台描述与代码事实（L54），矩阵与画布聚合数对账用；
 * - fakeContrast()：C5 LevelContrast 的假实现，只给矩阵读的 claims / deps / places。B 合入后接缝提交改用真实的 levelContrast。
 */
import path from 'node:path'
import { FROZEN_MODEL_ROOT, frozenEnv, SELF } from '../../fixtures/frozen'
import { readModelDir } from '../../../vite/readModelDir'
import { readSourceTree } from '../../../vite/readSource'
import { readCodeDeps } from '../../../vite/readDeps'
import { governanceDir, readBaseline } from '../../../vite/governanceStore'
import { assignFiles, governanceReport, loadModel, type GovernanceReport, type MatrixContrastInput, type ModelIndex } from '../../../src/model'

let cached: { index: ModelIndex; report: GovernanceReport } | null = null

export function frozenDesk(): { index: ModelIndex; report: GovernanceReport } {
  if (cached) return cached
  const env = frozenEnv([SELF])
  const { files } = readModelDir(path.join(FROZEN_MODEL_ROOT, SELF), FROZEN_MODEL_ROOT)
  const { index } = loadModel(files)
  const tree = readSourceTree(FROZEN_MODEL_ROOT, SELF, path.resolve(import.meta.dirname, '../../..'), env)
  if (!tree || tree.status !== 'local') throw new Error('冻结的架构台源码读不到（检查 ARCH_WORKSPACE_ROOT 与 ARCH_SOURCE_ROOT_H5P_ARCH_DESK）')
  const own = assignFiles(index, tree.files, index.model.sourceIgnore)
  const report = governanceReport(index, own, tree, readCodeDeps(tree.root, tree.files, tree.packages), readBaseline(governanceDir(FROZEN_MODEL_ROOT, SELF)))
  cached = { index, report }
  return cached
}

type Verdict = 'complete' | 'module-level' | 'external' | 'partial' | 'none' | 'unjudged'

/** C5 的假实现：只给列出的交互与依赖的判定（未列出的交互视同对得上） */
export function fakeContrast(
  claims: Record<string, Verdict> = {},
  deps: Record<string, { undescribed?: boolean; violation?: 'new' | 'known' | null }> = {},
  places: string[] = [],
): MatrixContrastInput {
  return {
    claims: new Map(Object.entries(claims).map(([k, verdict]) => [k, { verdict, weak: verdict === 'module-level' || verdict === 'external' }])),
    deps: new Map(Object.entries(deps).map(([k, v]) => [
        k,
        // 线 B 2026-11-19 补：K29 的违规条数（一条依赖一条违规；多条违规的用例改用真实 levelContrast）
        { undescribed: !!v.undescribed, violation: v.violation ?? null, violations: v.violation ? 1 : 0, knownViolations: v.violation === 'known' ? 1 : 0, carries: [], covers: [] },
      ])),
    places: places.map(key => ({ key })),
  }
}
