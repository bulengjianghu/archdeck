/**
 * 原则目录的 YAML 文本（第二十九轮 CL-10、AP-76）：归档晋升与首次回填要写成的文本，纯计算、不落盘。
 * 单独成文件，让归档（model.ts）与原则写入（principles.ts）都依赖它而不互相依赖。
 */
import fs from 'node:fs'
import path from 'node:path'
import { isMap, isSeq, parseDocument, stringify, type Document, type YAMLMap } from 'yaml'
import {
  basisRefProblems,
  designConclusions,
  emptyNotes,
  liveDecisions,
  loadModel,
  normalizeConclusionId,
  parseDesignNotes,
  THEME_ID,
  withTargets,
  type ConclusionVersion,
} from '../../src/model'
import { DESIGNS_DIR, readModelDir } from '../readModelDir'
import { WriteError, WriteFailure } from './atomic'

export const PRINCIPLES_DIR = 'principles'
export const GOALS_FILE = `${PRINCIPLES_DIR}/goals.yaml`
export const PRINCIPLES_FILE = `${PRINCIPLES_DIR}/principles.yaml`
export const conclusionsFile = (theme: string) => {
  // R-03：主题名拼进路径，先校验形状（不许 ../ 之类越出 principles/conclusions/）
  if (!THEME_ID.test(theme)) throw new WriteError(`主题「${theme}」不是合法的主题 ID（字母数字开头，只含字母数字 . _ -）`)
  return `${PRINCIPLES_DIR}/conclusions/${theme}.yaml`
}

export const HEAD = '# 原则目录（人拥有，M34）：只经设计改（ADR-0099 E3）；归档时由写入层写进（CL-10）\n'

export const versionNode = (v: ConclusionVersion) => ({
  v: v.v,
  text: v.text,
  basedOn: v.basedOn,
  ...(v.for?.length ? { for: v.for } : {}),
  ...(v.rules?.length ? { rules: v.rules } : {}),
  state: v.state,
  at: v.at,
  ...(v.commit ? { commit: v.commit } : {}),
  ...(v.design ? { design: v.design } : {}),
  ...(v.decision ? { decision: v.decision } : {}),
})

export const openText = (text: string, file: string): Document => {
  const doc = parseDocument(text)
  if (doc.errors.length) throw new WriteError(`${file} 解析失败：${doc.errors[0].message.split('\n')[0]}，请先修好再写`)
  return doc
}

/** 文件里 conclusions 序列中 id 为 id 的那一项 */
export function conclusionNode(doc: Document, id: string): YAMLMap | null {
  const seq = doc.get('conclusions')
  if (!isSeq(seq)) return null
  for (const it of seq.items) if (isMap(it) && normalizeConclusionId(String(it.get('id'))) === id) return it as YAMLMap
  return null
}

/**
 * CL-10：归档时这份设计的结论变化转现行，给出要写的根目录文件全文（相对项目描述目录 → 全文）；没有变化时为空。
 * 新版本 current（写 commit、design、decision），原现行版转 old；新立的结论追加到 `principles/conclusions/<主题>.yaml`。
 * 锚点指纹不动（AN-8：doc-behind 靠它发现）。
 */
export function principlePromotionTexts(dir: string, root: string, design: string, at: string, commit?: string): Map<string, string> {
  const out = new Map<string, string>()
  const notesFile = path.join(dir, DESIGNS_DIR, design, 'notes.yaml')
  const notes = fs.existsSync(notesFile) ? parseDesignNotes(fs.readFileSync(notesFile, 'utf8')).notes : emptyNotes()
  if (!notes.decisions.some(d => d.basis)) return out
  const files = readModelDir(dir, root).files
  const loaded = loadModel(files).index
  const prin = loaded.model.principles
  if (!prin) return out
  // R-02：算不出、引用失效或已取代的写法不归档（否则人认可的结论变化会悄悄丢掉）；旧版本引用由检查单在认可前拦
  const own = designConclusions(design, notes)
  const bad = loaded.principles
    ? liveDecisions(notes)
        .flatMap(d => basisRefProblems(loaded.principles, d, own, design, notes))
        .filter(x => x.kind !== 'old')
    : []
  if (bad.length) throw new WriteError(`归档写结论：设计记录里的决定写法不对，先改再归档——${bad.map(x => x.text).join('；')}`)
  const { principles, ops } = withTargets(prin, [{ design, notes, at }], 'promote', commit)
  if (!ops.some(o => o.kind !== 'supersede' || o.by)) return out
  const text = (rel: string) => out.get(rel) ?? files.find(f => f.path === rel)?.text ?? null
  const byId = new Map(principles.conclusions.map(c => [c.id, c]))
  for (const op of ops) {
    if (op.kind === 'revise') {
      const before = prin.conclusions.find(c => c.id === op.conclusion)!
      const rel = before.src.file
      const doc = openText(text(rel) ?? '', rel)
      const node = conclusionNode(doc, op.conclusion)
      if (!node) throw new WriteError(`归档写结论：${rel} 里找不到 ${op.conclusion}`)
      const after = byId.get(op.conclusion)!
      node.set('name', after.name)
      if (after.supersedes?.length) node.set('supersedes', doc.createNode(after.supersedes))
      node.set('versions', doc.createNode(after.versions.map(versionNode)))
      out.set(rel, doc.toString({ lineWidth: 0 }))
    } else if (op.kind === 'add') {
      const c = byId.get(op.conclusion)!
      const rel = conclusionsFile(c.theme)
      const prev = text(rel)
      const doc = openText(prev ?? `${HEAD}conclusions: []\n`, rel)
      if (!isSeq(doc.get('conclusions'))) doc.set('conclusions', doc.createNode([]))
      const seq = doc.get('conclusions') as { add: (x: unknown) => void }
      seq.add(
        doc.createNode({
          id: c.id,
          name: c.name,
          theme: c.theme,
          ...(c.supersedes?.length ? { supersedes: c.supersedes } : {}),
          versions: c.versions.map(versionNode),
        }),
      )
      out.set(rel, doc.toString({ lineWidth: 0 }))
    }
  }
  return out
}

/** AP-76：principles/ 是否还是空的（不存在，或各文件没有任何条目） */
export function principlesEmpty(dir: string, root: string): boolean {
  if (!fs.existsSync(path.join(dir, PRINCIPLES_DIR))) return true
  const p = loadModel(readModelDir(dir, root).files).index.model.principles
  return !p || (!p.goals.length && !p.themes.length && !p.principles.length && !p.conclusions.length)
}

/** AP-76：bootstrap 的输入（一个 YAML：goals、themes、sources、principles、conclusions）按文件拆开 */
export function bootstrapTexts(input: string): Map<string, string> {
  const doc = openText(input, '--file')
  const raw = doc.toJS() as Record<string, unknown> | null
  if (!raw || typeof raw !== 'object') throw new WriteFailure('usage', '--file 要是一个 YAML 映射（goals、themes、sources、principles、conclusions）')
  const unknown = Object.keys(raw).filter(k => !['goals', 'themes', 'sources', 'principles', 'conclusions'].includes(k))
  if (unknown.length) throw new WriteFailure('usage', `--file 里有不认识的键：${unknown.join('、')}`)
  const out = new Map<string, string>()
  const yaml = (o: object) => `${HEAD}${stringify(o, { lineWidth: 0 })}`
  if (raw.goals) out.set(GOALS_FILE, yaml({ goals: raw.goals }))
  if (raw.themes || raw.sources || raw.principles)
    out.set(
      PRINCIPLES_FILE,
      yaml({
        ...(raw.themes ? { themes: raw.themes } : {}),
        ...(raw.sources ? { sources: raw.sources } : {}),
        ...(raw.principles ? { principles: raw.principles } : {}),
      }),
    )
  const conclusions = Array.isArray(raw.conclusions) ? (raw.conclusions as { theme?: unknown }[]) : []
  const byTheme = new Map<string, unknown[]>()
  for (const c of conclusions) {
    const t = typeof c?.theme === 'string' && THEME_ID.test(c.theme) ? c.theme : 'misc'
    byTheme.set(t, [...(byTheme.get(t) ?? []), c])
  }
  for (const [t, list] of byTheme) out.set(conclusionsFile(t), yaml({ conclusions: list }))
  return out
}
