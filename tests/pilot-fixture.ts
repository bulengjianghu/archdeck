import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { parse } from 'yaml'
import { FROZEN_DATE } from './fixtures/frozen'
import { projectDirs } from '../vite/modelProjects'

const PACKAGE_ROOT = path.resolve(import.meta.dirname, '..')
const LIVE_MODEL_ROOT = path.join(PACKAGE_ROOT, 'model')

/** 独立开源仓库只带自项目描述（model/archdeck）；试点项目夹具（h5player 等，描述随被描述仓库存放或 model/ 本地副本）不在时，涉及它的用例整体跳过（用例保留，夹具恢复即可运行） */
export const PILOT_FIXTURE = projectDirs(LIVE_MODEL_ROOT).has('h5player')

/**
 * 第二十八轮智能体接口的实战夹具（mp103 冻结快照，frozen/2026-12-01 的 media-web-player）：
 * 与试点项目一样只在本地保留、不进仓库（CLAUDE.md §4、.gitignore）；缺了跳过，夹具恢复即全量。
 */
export const MP103_FIXTURE = existsSync(path.join(PACKAGE_ROOT, 'tests', 'fixtures', 'frozen', '2026-12-01', 'media-web-player'))

/**
 * 冻结快照里一个试点项目的源码在本机能否解析（L54：快照带描述，源码按 system.source.commit 从活仓库克隆）。
 * 只查目录存在，不克隆；ARCH_WORKSPACE_ROOT 指向上游检出（或 ARCH_SOURCE_ROOT_<项目> 直接指定）时为真，
 * 没设时涉及冻结试点项目的用例逐条跳过（用例保留，环境配好即全量）。
 */
export function pilotFrozenSourceAvailable(project: string): boolean {
  try {
    const doc = parse(readFileSync(path.join(PACKAGE_ROOT, 'tests', 'fixtures', 'frozen', FROZEN_DATE, project, 'system.yaml'), 'utf8')) as {
      system?: { source?: { repo?: string } }
    }
    const repo = doc.system?.source?.repo
    if (!repo) return false
    const workspace = path.resolve(PACKAGE_ROOT, process.env.ARCH_WORKSPACE_ROOT ?? '../../..')
    return existsSync(path.resolve(workspace, repo))
  } catch {
    return false
  }
}

/** 冻结快照的试点项目源码是否全体可用（清晰度量具等「自项目 + 试点项目」一起量的一组用例用） */
export const PILOT_FROZEN = ['h5player', 'media-web-player'].every(p => pilotFrozenSourceAvailable(p))
