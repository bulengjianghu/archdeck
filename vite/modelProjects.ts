/**
 * 项目描述目录的发现（多根注册表）与模型定位的基础定义：项目 ID → 描述目录的绝对路径。
 *
 * 本模块是依赖叶子（只依赖 fs / path / yaml，不引读取层与源码层）——模型根、项目 ID、工作区根的定义放在这里，
 * readModelDir / readSource 反向引用并再导出，避免成环（文件的环度有棘轮基线，cycle.grew 为 error）。
 *
 * 描述原来只放在主模型根（ARCH_MODEL_ROOT 或 model/，ADR-0001）下，ID＝子目录名；现在描述随被描述仓库存放
 * （ADR-0106）：被描述项目把描述放进自己仓库根的 archdeck/ 目录，架构台按工作区扫描发现它们；自项目（与夹具、
 * E2E 临时根）仍在主模型根下。定位优先级（先到先得）：
 *   1. ARCH_PROJECT_DIR_<项目>（大写、非 [A-Z0-9] 转下划线，同 ARCH_SOURCE_ROOT_<项目>）——逐项目直接指定描述目录；
 *   2. 主模型根下的子目录（listProjectIds，ID＝子目录名）；
 *   3. 工作区扫描：工作区根目录（G1，ARCH_WORKSPACE_ROOT）每个子目录 D 下的 archdeck/system.yaml 是一个项目，
 *      ID 取 system.yaml 的 system.id（与目录名解耦）。只在 ARCH_MODEL_ROOT 未设时扫描——它整根接管模型目录，
 *      E2E/测试靠这一点与真工作区隔离。
 * 读取与写入一律经 resolveProjectDir / projectDirs 定位，不再假设描述都在主模型根下；主模型根压过工作区，
 * 工作区内按目录名排序先到先得。扫描结果缓存 1 秒：开发服务器逐请求列出项目，不必每次走目录。
 */
import fs from 'node:fs'
import path from 'node:path'
import { parse as parseYaml } from 'yaml'

/** 模型根目录：ARCH_MODEL_ROOT 优先，缺省为项目内 model/（ADR-0001） */
export function resolveModelRoot(projectRoot: string, env: NodeJS.ProcessEnv = process.env): string {
  return path.resolve(projectRoot, env.ARCH_MODEL_ROOT ?? 'model')
}

/** 项目 ID 只允许目录名安全字符，防止路径穿越 */
export function isProjectId(id: string): boolean {
  return /^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(id)
}

/** 列出主模型根目录下的项目 ID（有 system.yaml 的子目录），按名称排序 */
export function listProjectIds(modelRoot: string): string[] {
  if (!fs.existsSync(modelRoot)) return []
  return fs
    .readdirSync(modelRoot, { withFileTypes: true })
    .filter(e => e.isDirectory() && isProjectId(e.name) && fs.existsSync(path.join(modelRoot, e.name, 'system.yaml')))
    .map(e => e.name)
    .sort()
}

/** 工作区根目录（G1）：被描述项目的源码与描述所在的那一层，缺省为本包往上三级 */
export function workspaceRoot(projectRoot: string, env: NodeJS.ProcessEnv = process.env): string {
  return path.resolve(projectRoot, env.ARCH_WORKSPACE_ROOT ?? '../../..')
}

/** 描述在被描述项目仓库里的目录名（仓库根下） */
export const DESCRIPTOR_DIR = 'archdeck'

export const projectEnvKey = (project: string) => `ARCH_PROJECT_DIR_${project.toUpperCase().replace(/[^A-Z0-9]/g, '_')}`

/** 读描述目录里的项目 ID（system.yaml 的 system.id）；读不到或不合法为 null */
function systemIdOf(dir: string): string | null {
  try {
    const doc = parseYaml(fs.readFileSync(path.join(dir, 'system.yaml'), 'utf8')) as { system?: { id?: unknown } } | null
    const id = doc?.system?.id
    return typeof id === 'string' && isProjectId(id) ? id : null
  } catch {
    return null
  }
}

/** 工作区扫描的结果，按「模型根+工作区」缓存 1 秒 */
let scanCache: { key: string; at: number; dirs: Map<string, string> } | null = null
const SCAN_TTL_MS = 1000

/** 工作区扫描（ARCH_MODEL_ROOT 未设时）；返回 项目 ID → 描述目录 */
function workspaceScan(modelRoot: string, env: NodeJS.ProcessEnv): Map<string, string> {
  const dirs = new Map<string, string>()
  if (env.ARCH_MODEL_ROOT) return dirs
  const workspace = workspaceRoot(path.dirname(modelRoot), env)
  const key = `${modelRoot}\n${workspace}`
  const now = Date.now()
  if (scanCache && scanCache.key === key && now - scanCache.at < SCAN_TTL_MS) return scanCache.dirs
  const names = fs.existsSync(workspace)
    ? fs
        .readdirSync(workspace, { withFileTypes: true })
        .filter(e => e.isDirectory() && !e.name.startsWith('.'))
        .map(e => e.name)
        .sort()
    : []
  for (const name of names) {
    const dir = path.join(workspace, name, DESCRIPTOR_DIR)
    if (!fs.existsSync(path.join(dir, 'system.yaml'))) continue
    const id = systemIdOf(dir)
    if (id && !dirs.has(id)) dirs.set(id, dir)
  }
  scanCache = { key, at: now, dirs }
  return dirs
}

/** 全部项目：主模型根下的（先）+ 工作区扫描到的（后），项目 ID → 描述目录。ARCH_PROJECT_DIR_<项目> 只作用于逐项目定位，不在枚举里 */
export function projectDirs(modelRoot: string, env: NodeJS.ProcessEnv = process.env): Map<string, string> {
  const dirs = new Map<string, string>()
  for (const id of listProjectIds(modelRoot)) dirs.set(id, path.join(modelRoot, id))
  for (const [id, dir] of workspaceScan(modelRoot, env)) if (!dirs.has(id)) dirs.set(id, dir)
  return dirs
}

/** 一个项目的描述目录；不在主模型根也不在工作区（或 ARCH_PROJECT_DIR_<项目> 指的目录没有 system.yaml）为 null */
export function resolveProjectDir(modelRoot: string, project: string, env: NodeJS.ProcessEnv = process.env): string | null {
  if (!isProjectId(project)) return null
  const override = env[projectEnvKey(project)]
  if (override) {
    const dir = path.resolve(override)
    return fs.existsSync(path.join(dir, 'system.yaml')) ? dir : null
  }
  const primary = path.join(modelRoot, project)
  if (fs.existsSync(path.join(primary, 'system.yaml'))) return primary
  return workspaceScan(modelRoot, env).get(project) ?? null
}
