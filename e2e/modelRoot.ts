/**
 * ADR-0077（R9）：E2E 不写被服务的工作树——每次运行复制出一个临时模型根目录，开发服务器经 ARCH_MODEL_ROOT 读写它。
 *   - 本项目（archdeck）用冻结的快照（tests/fixtures/frozen，L54）：描述与源码都冻结，自己改架构不让用例跟着改；
 *     其余项目复制当前的描述（model/ 下的本地副本，或描述随被描述仓库存放的、从注册表发现）。
 *   - 临时目录是一个 git 仓库：借真仓库的对象库（alternates），目录层级与真仓库相同，快照提交接在真仓库 HEAD 之后——
 *     描述的提交列表（E5）、设计的基线提交（headModel、readModelAt）照常可读。
 * playwright.config.ts 在主进程里准备一次（E2E_MODEL_ROOT 传给各 worker），global-setup 在整轮结束后删掉。
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { SELF, copyFrozenProject, frozenSourceCopy } from '../tests/fixtures/frozen'
import { projectDirs } from '../vite/modelProjects'

const PACKAGE_ROOT = path.resolve(import.meta.dirname, '..')
const LIVE_MODEL = path.join(PACKAGE_ROOT, 'model')

const git = (cwd: string, args: string[], env: NodeJS.ProcessEnv = process.env) =>
  execFileSync('git', args, { cwd, env, maxBuffer: 64 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'] })
    .toString('utf8')
    .trim()

export interface E2eModelRoot {
  /** 临时 git 仓库的根（整轮结束后删掉） */
  root: string
  /** 开发服务器的 ARCH_MODEL_ROOT */
  modelRoot: string
  /** 本轮私有的冻结本项目源码（开发服务器的 ARCH_SOURCE_ROOT_ARCHDECK；用例可往里写代码，整轮结束随临时目录删掉） */
  selfSource: string
}

export function prepareE2eModelRoot(): E2eModelRoot {
  // 用真实路径：macOS 的临时目录 /var 是 /private/var 的符号链接，文件监视报的是真实路径，对不上就收不到描述变化的推送
  const root = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'archdeck-e2e-'))
  // 与真仓库同样的层级（packages/archdeck/model/），git 历史里的路径才对得上
  const prefix = git(LIVE_MODEL, ['rev-parse', '--show-prefix'])
  const modelRoot = path.join(root, prefix)
  fs.mkdirSync(modelRoot, { recursive: true })
  // 其余项目复制当前的描述：主模型根下的照旧；描述随被描述仓库存放的（ADR-0106）从注册表发现的描述目录复制，临时根里仍按项目 ID 摆放
  for (const [id, dir] of projectDirs(LIVE_MODEL)) {
    if (id === SELF) continue
    fs.cpSync(dir, path.join(modelRoot, id), { recursive: true })
  }
  copyFrozenProject(SELF, modelRoot)

  const commonDir = path.resolve(LIVE_MODEL, git(LIVE_MODEL, ['rev-parse', '--git-common-dir']))
  const head = git(LIVE_MODEL, ['rev-parse', 'HEAD'])
  git(root, ['init', '-q', '-b', 'e2e'])
  fs.writeFileSync(path.join(root, '.git', 'objects', 'info', 'alternates'), `${path.join(commonDir, 'objects')}\n`)
  git(root, ['add', '-A'])
  const tree = git(root, ['write-tree'])
  const who = { GIT_AUTHOR_NAME: 'e2e', GIT_AUTHOR_EMAIL: 'e2e@localhost', GIT_COMMITTER_NAME: 'e2e', GIT_COMMITTER_EMAIL: 'e2e@localhost' }
  const commit = git(root, ['commit-tree', tree, '-p', head, '-m', 'e2e: 临时模型根目录（冻结的 archdeck 与当前的其他项目）'], { ...process.env, ...who })
  git(root, ['update-ref', 'refs/heads/e2e', commit])
  // 本项目的源码：每轮一份私有副本（放在临时仓库旁边，不在它里面），用例模拟「代码已改到位」时往里写
  const selfSource = frozenSourceCopy(SELF, `${root}-src`)
  return { root, modelRoot, selfSource }
}

/** 用例里写本项目源码的地方：本轮私有的冻结源码 */
export function selfSourceDir(): string {
  const dir = process.env.E2E_SELF_SOURCE
  if (!dir) throw new Error('缺 E2E_SELF_SOURCE：E2E 要经 playwright.config.ts 启动')
  return dir
}

/**
 * DL-88：模拟「代码已改到位」——在本轮私有的本项目源码里给 state.transition.<id> 写一个调用编辑会话规则的文件，
 * 让「<id> → 编辑会话规则」这条关系在代码事实里有证据（只写描述不写代码，任务单按 DL-88 仍是待做）。返回清理函数
 */
export function writeTransitionCode(...ids: string[]): () => void {
  const files = ids.map(id => path.join(selfSourceDir(), transitionCodeRef(id)))
  for (const f of files)
    fs.writeFileSync(
      f,
      `import { primaryMount } from './session'\n\n// E2E 临时：模拟按草图实现（DL-88 的代码证据）\nexport const zzE2e = (read: Parameters<typeof primaryMount>[0]) => primaryMount(read)\n`,
    )
  return () => files.forEach(f => fs.rmSync(f, { force: true }))
}
export const transitionCodeRef = (id: string) => `src/state/transition/zz-e2e-${id}.ts`

/** 用例里读写某个项目的描述目录：一律在本轮的临时模型根目录里 */
export function modelDir(project: string): string {
  const root = process.env.E2E_MODEL_ROOT
  if (!root) throw new Error('缺 E2E_MODEL_ROOT：E2E 要经 playwright.config.ts 启动（它准备临时模型根目录）')
  return path.join(root, project)
}
