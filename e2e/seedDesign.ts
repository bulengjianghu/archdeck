/**
 * E2E 夹具（第二十八轮 PO-3）：页面不再有新建设计的写端点——在临时模型根目录里经写入层建一个设计（与智能体 design new 同一份播种：
 * 底稿与 base.commit 取描述目录所在仓库的 HEAD，headModel）。由 helpers.sketchOn 以 vite-node 子进程调用（Playwright 的加载器读不了模型层的 JSON 导入）。
 * 参数：<模型根> <项目> <JSON：{ id, name, goal?, mount }> <源码根>
 */
import { createDesign } from '../vite/write/sketch'
import { headModel } from '../vite/readGit'

const [modelRoot, project, req, root] = process.argv.slice(2).filter(x => x !== '--')
createDesign(modelRoot, project, JSON.parse(req), root, { base: headModel })
