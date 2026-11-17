/** L54：L30 的量具读冻结的三个项目（描述与源码都冻结，tests/fixtures/frozen.ts）——计数只随布局代码变 */
import { FROZEN_MODEL_ROOT, frozenEnv } from '../../fixtures/frozen'
import { checkProject, loadProject, PROJECTS, type Project } from '../../../scripts/clarity/scenes'

export { PROJECTS }
export const frozenProject = (id: string): Project => loadProject(id, { modelRoot: FROZEN_MODEL_ROOT, env: frozenEnv([id]) })
export const checkFrozen = (id: string, opts: Parameters<typeof checkProject>[1] = {}) => checkProject(frozenProject(id), opts)
