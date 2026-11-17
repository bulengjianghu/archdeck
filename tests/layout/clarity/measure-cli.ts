/**
 * L53（ADR-0077）：量具的进程入口——`lint:model` 与 `arch baseline` 经治理存储（vite/governanceStore.ts measureClarityProcess）起一个进程调用它，
 * 不把布局代码引进接入层（量具属测试工具，不在被描述的系统里）。
 *   npx vite-node tests/layout/clarity/measure-cli.ts -- <模型根目录> <项目>
 * 输出最后一行：CLARITY_JSON <ClarityCounts 的 JSON>
 */
import { CLARITY_MARK } from '../../../vite/governanceStore'
import { loadProject, measureClarity } from './scenes'

const [modelRoot, project] = process.argv.slice(2).filter(a => a !== '--')
const counts = await measureClarity(loadProject(project, { modelRoot, env: process.env }))
process.stdout.write(`\n${CLARITY_MARK} ${JSON.stringify(counts)}\n`)
