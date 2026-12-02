/**
 * 读锚点用到的来源文档（ADR-0101；AN-7、AN-9）：只读原则目录里锚过的文档，路径相对源码根；
 * 读不到（不存在、越出源码根）为 null，由 checkAnchors 报 source.missing。
 */
import fs from 'node:fs'
import path from 'node:path'
import type { ModelIndex } from '../src/model/types'

/** 原则目录里锚过的文档（去重，按出现次序） */
export function anchoredDocs(index: Pick<ModelIndex, 'principles'>): string[] {
  const p = index.principles
  if (!p) return []
  const out = new Set<string>()
  for (const x of [...p.goals.values(), ...p.principles.values(), ...p.conclusions.values()]) for (const a of x.source ?? []) out.add(a.doc)
  return [...out]
}

/** 一篇文档的原文；越出源码根或读不到为 null */
export function readDoc(root: string, doc: string): string | null {
  const abs = path.resolve(root, doc)
  const rel = path.relative(path.resolve(root), abs)
  if (rel.startsWith('..') || path.isAbsolute(rel)) return null
  try {
    return fs.readFileSync(abs, 'utf8')
  } catch {
    return null
  }
}

/** 锚过的全部文档（extra 另加要读的，例如 anchor locate 的那篇） */
export function readAnchoredDocs(root: string, index: Pick<ModelIndex, 'principles'>, extra: readonly string[] = []): Map<string, string | null> {
  return new Map([...new Set([...anchoredDocs(index), ...extra])].map(d => [d, readDoc(root, d)]))
}
