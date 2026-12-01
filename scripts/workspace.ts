/**
 * O14（第二十八轮 1a，规则编号待登记）：在 git worktree 里推导工作区根目录。
 * G1 的缺省是本包往上三级；在 `work4/wt/<名>/packages/h5p-arch-desk` 里那是 `work4/wt/`，被描述项目的源码都找不到（CLAUDE.md §4）。
 * 能推出来的不让人写：本包在「链接的 worktree」里、又没设 ARCH_WORKSPACE_ROOT 时，取主检出所在的目录（`git rev-parse --git-common-dir` 的上两级）。
 * 自项目（G22）不受影响——它仍按本包目录（即这个 worktree）读。
 */
import { execFileSync } from 'node:child_process'
import path from 'node:path'

export type GitRun = (args: string[], cwd: string) => string

const gitRun: GitRun = (args, cwd) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim()

/** 推出的工作区根目录；已设环境变量、不在 git 里、不是链接的 worktree、或与缺省相同时为 null */
export function deriveWorkspaceRoot(packageRoot: string, env: NodeJS.ProcessEnv = process.env, git: GitRun = gitRun): string | null {
  if (env.ARCH_WORKSPACE_ROOT) return null
  try {
    const top = path.resolve(packageRoot, git(['rev-parse', '--show-toplevel'], packageRoot))
    const common = path.resolve(packageRoot, git(['rev-parse', '--git-common-dir'], packageRoot))
    const mainTop = path.dirname(common)
    if (mainTop === top) return null
    const derived = path.dirname(mainTop)
    return derived === path.resolve(packageRoot, '../../..') ? null : derived
  } catch {
    return null
  }
}
