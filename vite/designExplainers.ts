/**
 * 设计里的图解的读写（R1，ADR-0069）：都在设计目录 designs/<设计>/explainers/ 下、AI 拥有、不登记指纹（人拥有指纹门禁不含它们，04 §1）。
 * - 写（DL-81）：页面判别图解块、按设计的索引盖好依据（EX-15）后 POST 过来，这里只校验目标名与大小、写文件——依据由页面盖，
 *   因为设计的索引（会话里含没保存的改动）只在页面上。
 * - 上下文包的图解材料（DL-82）：已有的目标、锚点目标的原文、设计记录 notes.yaml 全文。
 * 归档复制（EX-16）在 writeModel 的 archiveDesign 里（copyDesignExplainers）。
 * 读进载荷在 readModelDir（readDesignExplainers）。
 */
import fs from 'node:fs'
import path from 'node:path'
import { EXPLAINER_BLOCK_LIMIT, designExplainerFile, explainTargetOf, isDesignExplainerTarget, type Anchor, type ExplainContext } from '../src/model'
import { DESIGNS_DIR, isProjectId, readDesignExplainers } from './readModelDir'
import { WriteError, projectDir } from './writeModel'

/** 设计记录（R5，03 §2.1；A 线定义，这里只读原文） */
export const DESIGN_RECORD_FILE = 'notes.yaml'

const designDirOf = (modelRoot: string, project: string, design: string) => {
  if (!isProjectId(design)) throw new WriteError(`设计名不合法：${design}`)
  const dir = path.join(projectDir(modelRoot, project), DESIGNS_DIR, design)
  if (!fs.existsSync(path.join(dir, 'design.yaml'))) throw new WriteError(`设计不存在：${design}`)
  return dir
}

/** DL-81：写一份设计里的图解（页面已判别并盖好依据） */
export function saveDesignExplainer(
  modelRoot: string,
  project: string,
  design: string,
  input: { target?: unknown; html?: unknown },
): { ok: true; file: string } {
  const dir = designDirOf(modelRoot, project, design)
  if (!isDesignExplainerTarget(input.target)) throw new WriteError(`图解的目标不合法：${String(input.target)}`)
  const html = typeof input.html === 'string' ? input.html : ''
  if (!/<(html|body)[\s>]/i.test(html)) throw new WriteError('图解 HTML 不完整（没有 <html> 或 <body>）')
  if (html.length > EXPLAINER_BLOCK_LIMIT) throw new WriteError(`图解 HTML 超过 ${EXPLAINER_BLOCK_LIMIT / 1024} KB`)
  const rel = designExplainerFile(input.target)
  fs.mkdirSync(path.join(dir, path.dirname(rel)), { recursive: true })
  fs.writeFileSync(path.join(dir, rel), html.endsWith('\n') ? html : `${html}\n`)
  return { ok: true, file: rel }
}

/** DL-82：一轮对话的图解材料（设计里每轮都带） */
export function readExplainContext(designDir: string, design: string, anchor: Anchor, rootId: string): ExplainContext {
  const files = readDesignExplainers(designDir)
  const target = explainTargetOf(anchor, rootId)
  const notesFile = path.join(designDir, DESIGN_RECORD_FILE)
  const notes = fs.existsSync(notesFile) ? fs.readFileSync(notesFile, 'utf8') : ''
  return {
    design,
    target,
    existing: Object.keys(files),
    ...(files[target] !== undefined ? { html: files[target] } : {}),
    ...(notes.trim() ? { notes } : {}),
  }
}
