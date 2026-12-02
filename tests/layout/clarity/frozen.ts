/** L54：L30 的量具读冻结的三个项目（描述与源码都冻结，tests/fixtures/frozen.ts）——计数只随布局代码变 */
import { FROZEN_MODEL_ROOT, R28_MODEL_ROOT, frozenEnv } from '../../fixtures/frozen'
import { checkProject, loadProject, PROJECTS, type Project } from './scenes'

export { PROJECTS }
export const frozenProject = (id: string): Project => loadProject(id, { modelRoot: FROZEN_MODEL_ROOT, env: frozenEnv([id]) })
export const checkFrozen = (id: string, opts: Parameters<typeof checkProject>[1] = {}) => checkProject(frozenProject(id), opts)
/** 第二十九轮 F7：第二十八轮收尾（cae63871）的自描述，另一份 L54 夹具 */
export const r28Project = (): Project =>
  loadProject('h5p-arch-desk', { modelRoot: R28_MODEL_ROOT, env: frozenEnv(['h5p-arch-desk'], process.env, R28_MODEL_ROOT) })
export const checkR28 = (opts: Parameters<typeof checkProject>[1] = {}) => checkProject(r28Project(), opts)
