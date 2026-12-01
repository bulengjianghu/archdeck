/**
 * 源码读取（docs/02-domain.md G1、G2、G11、G17）：在临时目录里搭工作区与被描述项目验证。
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import {
  MAX_PREVIEW_BYTES,
  adrTitle,
  readAdrTitles,
  countLines,
  langOf,
  listSourceFiles,
  readExports,
  exportsResolver,
  readHeadCommit,
  readSourceFile,
  readSourceTree,
  resolveSourceRoot,
  sourceCommitDelta,
  sourceRootEnvKey,
  workspaceRoot,
} from '../../vite/readSource'
import { sourceDeltaNote } from '../../src/model'

let ws: string
let projectRoot: string
let modelRoot: string
let repo: string

function write(base: string, rel: string, text: string | Buffer) {
  const full = path.join(base, rel)
  fs.mkdirSync(path.dirname(full), { recursive: true })
  fs.writeFileSync(full, text)
}

beforeAll(() => {
  ws = fs.mkdtempSync(path.join(os.tmpdir(), 'arch-ws-'))
  projectRoot = path.join(ws, 'demo', 'packages', 'desk')
  modelRoot = path.join(projectRoot, 'model')
  write(modelRoot, 'app/system.yaml', 'system: { id: app, name: App, source: { repo: app-repo } }')
  write(modelRoot, 'gone/system.yaml', 'system: { id: gone, name: Gone, source: { repo: elsewhere/gone } }')
  write(modelRoot, 'norepo/system.yaml', 'system: { id: norepo, name: NoRepo }')
  repo = path.join(ws, 'app-repo')
  write(
    repo,
    'src/index.ts',
    `
export * from './a'
export { b as renamed, type B } from './b'
export * as ns from './c'
export { ext } from 'some-package'
export default function main(x: number): string {
  return String(x)
}
const local = 1
export { local as exposed }
`,
  )
  write(
    repo,
    'src/a.ts',
    `
/** 注释 */
export function alpha(a: string, b?: number): Promise<void> {
  console.log(a, b)
  return Promise.resolve()
}
export const beta = (n: number): number => n * 2
export const gamma: Map<string, number> = new Map()
export interface Shape { w: number; h: number }
export type Id = string
export enum Color { Red, Green }
export class Store<T> extends Base {
  private secret = 1
  readonly size: number = 0
  get(id: string): T | undefined {
    return undefined
  }
}
export default 42
`,
  )
  write(repo, 'src/b.ts', 'export function b(): void {}\nexport type B = { b: 1 }\n')
  write(repo, 'src/c.ts', 'export const c = 1\n')
  write(repo, 'big.txt', 'x'.repeat(MAX_PREVIEW_BYTES + 1))
  write(repo, 'logo.png', Buffer.from([0x89, 0x50, 0x00, 0x01]))
  write(repo, 'node_modules/dep/index.js', 'module.exports = 1')
  write(repo, 'dist/out.js', '')
  write(repo, 'package.json', JSON.stringify({ main: 'dist/out.js', exports: { '.': { import: './src/index.ts' } } }))
})

afterAll(() => fs.rmSync(ws, { recursive: true, force: true }))

describe('G1 源码根目录', () => {
  it('工作区根目录默认为本包往上三级，ARCH_WORKSPACE_ROOT 可覆盖', () => {
    expect(workspaceRoot(projectRoot, {})).toBe(ws)
    expect(workspaceRoot(projectRoot, { ARCH_WORKSPACE_ROOT: '/tmp/x' })).toBe('/tmp/x')
  })
  it('工作区根目录 + source.repo', () => {
    expect(resolveSourceRoot('app', { id: 'app', name: 'App', source: { repo: 'app-repo' } }, ws, {})).toEqual({ status: 'local', root: repo })
  })
  it('ARCH_SOURCE_ROOT_<项目> 单独覆盖（项目 ID 大写，非字母数字换成 _）', () => {
    expect(sourceRootEnvKey('h5p-arch-desk')).toBe('ARCH_SOURCE_ROOT_H5P_ARCH_DESK')
    const r = resolveSourceRoot('norepo', { id: 'norepo', name: 'N' }, '/nowhere', { ARCH_SOURCE_ROOT_NOREPO: repo })
    expect(r).toEqual({ status: 'local', root: repo })
  })
  it('G1：源码在本地是前提，目录不存在或未写 repo 是配置错误，给出原因与尝试的路径，不抛异常', () => {
    expect(readSourceTree(modelRoot, 'gone', projectRoot, {})).toMatchObject({
      status: 'error',
      tried: path.join(ws, 'elsewhere/gone'),
      reason: expect.stringContaining('源码根目录不存在'),
    })
    expect(readSourceTree(modelRoot, 'norepo', projectRoot, {})).toMatchObject({ status: 'error', reason: expect.stringContaining('ARCH_SOURCE_ROOT_NOREPO') })
    expect(readSourceTree(modelRoot, 'nope', projectRoot, {})).toBeNull()
  })
})

describe('G2 文件清单', () => {
  it('不在 git 仓库内：遍历并排除 node_modules、dist 等目录', () => {
    const files = listSourceFiles(repo)
    expect(files).toContain('src/index.ts')
    expect(files.some(f => f.startsWith('node_modules/') || f.startsWith('dist/'))).toBe(false)
  })
  it('在 git 仓库内：按 git 的忽略规则（已跟踪 + 未跟踪且未忽略）', () => {
    const g = fs.mkdtempSync(path.join(os.tmpdir(), 'arch-git-'))
    try {
      execFileSync('git', ['init', '-q'], { cwd: g })
      write(g, '.gitignore', 'secret/\n')
      write(g, 'a.ts', '')
      write(g, 'secret/key.ts', '')
      write(g, 'dist/kept.js', '')
      expect(listSourceFiles(g)).toEqual(['.gitignore', 'a.ts', 'dist/kept.js'])
    } finally {
      fs.rmSync(g, { recursive: true, force: true })
    }
  })
  it('readSourceTree 附带每个 package.json 的入口字段', () => {
    const tree = readSourceTree(modelRoot, 'app', projectRoot, {})
    expect(tree).toMatchObject({ status: 'local', root: repo, packages: { '': { main: 'dist/out.js', exports: { '.': { import: './src/index.ts' } } } } })
  })
})

describe('G17 读单个文件', () => {
  const files = () => listSourceFiles(repo)
  it('文本文件带语言', () => {
    expect(readSourceFile(repo, files(), 'src/b.ts')).toMatchObject({ path: 'src/b.ts', lang: 'typescript', text: expect.stringContaining('function b') })
    expect(langOf('x.vue')).toBe('vue')
    expect(langOf('Makefile')).toBe('text')
  })
  it('过大、二进制只给提示', () => {
    expect(readSourceFile(repo, files(), 'big.txt')).toEqual({ path: 'big.txt', tooLarge: MAX_PREVIEW_BYTES + 1 })
    expect(readSourceFile(repo, files(), 'logo.png')).toEqual({ path: 'logo.png', binary: true })
  })
  it('路径必须在清单中（防穿越）', () => {
    expect(readSourceFile(repo, files(), '../demo/packages/desk/model/app/system.yaml')).toBeNull()
    expect(readSourceFile(repo, files(), 'node_modules/dep/index.js')).toBeNull()
  })
})

describe('E9 ADR 标题', () => {
  it('标题取文件首个 # 行之后的文字（前面可有 front matter 或说明），去掉「ADR-0025：」前缀；## 不算', () => {
    expect(adrTitle('# ADR-0025：草图是思考的介质\n\n正文')).toBe('草图是思考的介质')
    expect(adrTitle('\n# 模块分级')).toBe('模块分级')
    expect(adrTitle('---\nstatus: accepted\n---\n\n## 小节\n# ADR-0028：定位与原则\n')).toBe('定位与原则')
    expect(adrTitle('正文没有标题')).toBeUndefined()
  })
  it('只读文件名以四位编号开头的 .md，读不出标题的不列', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'adr-'))
    write(dir, 'docs/adr/0025-sketch.md', '# ADR-0025：草图\n')
    write(dir, 'docs/adr/0026-blank.md', '没有标题\n')
    write(dir, 'docs/adr/README.md', '# 索引\n')
    expect(readAdrTitles(dir, ['docs/adr/0025-sketch.md', 'docs/adr/0026-blank.md', 'docs/adr/README.md', 'docs/adr/0027-gone.md'])).toEqual({
      'docs/adr/0025-sketch.md': '草图',
    })
    fs.rmSync(dir, { recursive: true, force: true })
  })
})

describe('G11 导出解析', () => {
  const exportsOf = (f: string) => readExports(repo, listSourceFiles(repo), f)!
  it('各类声明：名称、类别、签名去掉函数体', () => {
    const a = exportsOf('src/a.ts')
    const by = (n: string) => a.find(s => s.name === n)!
    expect(by('alpha')).toMatchObject({ kind: 'function', signature: 'function alpha(a: string, b?: number): Promise<void>', line: 3 })
    expect(by('beta')).toMatchObject({ kind: 'const', signature: 'const beta = (n: number): number => …' })
    expect(by('gamma').signature).toBe('const gamma: Map<string, number>')
    expect(by('Shape')).toMatchObject({ kind: 'interface', signature: 'interface Shape { w: number; h: number }' })
    expect(by('Id').kind).toBe('type')
    expect(by('Color').kind).toBe('enum')
    expect(by('Store')).toMatchObject({ kind: 'class' })
    expect(by('Store').signature).toContain('get(id: string): T | undefined')
    expect(by('Store').signature).toContain('readonly size: number')
    expect(by('Store').signature).not.toContain('secret')
    expect(by('default')).toMatchObject({ kind: 'default' })
  })
  it('顺着相对路径的再导出：export *（不含默认导出）、export { a as b } from、export * as、本地 export { x as y }', () => {
    const e = exportsOf('src/index.ts')
    const names = e.map(s => s.name)
    expect(names).toEqual(expect.arrayContaining(['alpha', 'beta', 'Store', 'renamed', 'B', 'ns', 'ext', 'default', 'exposed']))
    expect(e.filter(s => s.name === 'default')).toHaveLength(1)
    expect(e.find(s => s.name === 'alpha')).toMatchObject({ from: 'src/a.ts', kind: 'function' })
    expect(e.find(s => s.name === 'renamed')).toMatchObject({ from: 'src/b.ts', signature: 'function b(): void' })
    expect(e.find(s => s.name === 'ns')).toMatchObject({ kind: 'namespace', from: 'src/c.ts' })
    expect(e.find(s => s.name === 'ext')).toMatchObject({ kind: 'reexport' })
    expect(e.find(s => s.name === 'exposed')).toMatchObject({ kind: 'const', signature: 'const local' })
    expect(e.find(s => s.name === 'default')).toMatchObject({ kind: 'default', signature: expect.stringContaining('function main(x: number): string') })
  })
  it('再导出的路径按 K2 补全（如 /index.mts、.mjs）；补全到 Vue 等非 TS / JS 文件时不追', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'arch-reexport-'))
    write(dir, 'index.ts', "export * from './sub'\nexport { m } from './m.mjs'\nexport * from './View.vue'\nexport { default as V } from './View.vue'\n")
    write(dir, 'sub/index.mts', 'export const s = 1\n')
    write(dir, 'm.mjs', 'export function m() {}\n')
    write(dir, 'View.vue', '<script setup lang="ts">\nexport const notParsed = 1\n</script>\n')
    const e = readExports(dir, listSourceFiles(dir), 'index.ts')!
    expect(e.map(s => `${s.name}<${s.from ?? ''}:${s.kind}`)).toEqual(['s<sub/index.mts:const', 'm<m.mjs:function', 'V<View.vue:reexport'])
    fs.rmSync(dir, { recursive: true, force: true })
  })
  it('先导入再本地导出（import { X } from …; export { X }、import D from …; export { D }）按再导出追到声明文件；裸说明符由调用方给的解析追（K3）；成环时不缓存截断的结果', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'arch-import-export-'))
    write(dir, 'shim.ts', "import { Key } from '@dom'\nimport Base from './base'\nimport { local } from './loop'\nexport { Key }\nexport { Base, local }\n")
    write(dir, 'dom/index.ts', 'export enum Key { A }\n')
    write(
      dir,
      'base.ts',
      "export default class Base {}\nexport const make = () => new Base()\nexport const LIST = ['a', 'b'] as const\nexport const KEY = Symbol('k')\nexport const api = { save() {} }\n",
    )
    write(dir, 'loop.ts', "export { Key } from './shim'\nexport const local = 1\n")
    const files = listSourceFiles(dir)
    const resolve = (_from: string, spec: string) => (spec === '@dom' ? 'dom/index.ts' : null)
    const of = exportsResolver(dir, files, resolve)
    // 先从成环的一侧进来：loop.ts 的结果因成环被截断，不缓存
    expect(of('loop.ts').find(s => s.name === 'Key')).toMatchObject({ kind: 'enum', from: 'dom/index.ts' })
    const e = of('shim.ts')
    expect(e.map(s => `${s.name}<${s.from ?? ''}:${s.kind}`)).toEqual(['Key<dom/index.ts:enum', 'Base<base.ts:default', 'local<loop.ts:const'])
    // 不给裸说明符的解析时，按名字记为再导出
    expect(readExports(dir, files, 'shim.ts')!.find(s => s.name === 'Key')).toMatchObject({ kind: 'reexport' })
    // 初始值是函数或类的变量记 callable（K1 的交互使用）
    expect(of('base.ts').find(s => s.name === 'make')).toMatchObject({ kind: 'const', callable: true })
    // 初始值是纯数据的常量记 data（字面量、数组、Symbol）；含方法的对象不算
    expect(
      of('base.ts')
        .filter(s => s.data)
        .map(s => s.name),
    ).toEqual(['LIST', 'KEY'])
    fs.rmSync(dir, { recursive: true, force: true })
  })
  it('非 TS / JS 文件为空数组，不在清单中为 null', () => {
    expect(exportsOf('package.json')).toEqual([])
    expect(readExports(repo, listSourceFiles(repo), 'nope.ts')).toBeNull()
  })
})

describe('G19 行数', () => {
  it('只统计 TS / JS / Vue 等；按物理行数，末行无换行另计 1，空文件为 0；文件变化后重新统计', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'arch-lines-'))
    write(dir, 'a.ts', 'a\nb\nc\n')
    write(dir, 'b.vue', 'x\ny')
    write(dir, 'c.ts', '')
    write(dir, 'd.md', '1\n2\n')
    expect(countLines(dir, ['a.ts', 'b.vue', 'c.ts', 'd.md', 'missing.ts'])).toEqual({ 'a.ts': 3, 'b.vue': 2, 'c.ts': 0 })
    write(dir, 'a.ts', 'a\nb\nc\nd\ne\n')
    expect(countLines(dir, ['a.ts'])['a.ts']).toBe(5)
  })
})

describe('G22 自项目源码根与描述版本', () => {
  const git = (cwd: string, ...args: string[]) => execFileSync('git', args, { cwd }).toString('utf8').trim()
  let gws: string
  let gitRepo: string
  let first: string
  let second: string
  beforeAll(() => {
    // 同名的自项目：repo 的基名与所在包目录（demo/packages/desk）相同
    gws = fs.mkdtempSync(path.join(os.tmpdir(), 'arch-self-'))
    gitRepo = path.join(gws, 'repo')
    fs.mkdirSync(gitRepo)
    git(gitRepo, 'init', '-q')
    git(gitRepo, 'config', 'user.email', 't@example.com')
    git(gitRepo, 'config', 'user.name', 't')
    write(gitRepo, 'src/a.ts', 'export const a = 1\n')
    git(gitRepo, 'add', '-A')
    git(gitRepo, 'commit', '-qm', 'first')
    first = git(gitRepo, 'rev-parse', 'HEAD')
    write(gitRepo, 'src/b.ts', 'export const b = 2\n')
    git(gitRepo, 'add', '-A')
    git(gitRepo, 'commit', '-qm', 'second')
    second = git(gitRepo, 'rev-parse', 'HEAD')
    write(modelRoot, 'ver/system.yaml', `system: { id: ver, name: V, source: { repo: '${gitRepo}', commit: '${first}' } }`)
    write(modelRoot, 'nocommit/system.yaml', `system: { id: nocommit, name: N, source: { repo: '${gitRepo}' } }`)
    // 自项目：repo 基名与所在包同名，指向哪里都解析回本包
    write(modelRoot, 'selfp/system.yaml', 'system: { id: selfp, name: S, source: { repo: elsewhere/desk } }')
  })
  afterAll(() => fs.rmSync(gws, { recursive: true, force: true }))

  it('解析：自项目缺省为所在包目录，不外推到工作区；ARCH_SOURCE_ROOT_<项目> 仍然优先；不同名的项目照旧走工作区', () => {
    expect(resolveSourceRoot('selfp', { id: 'selfp', name: 'S', source: { repo: 'elsewhere/desk' } }, gws, {}, projectRoot)).toEqual({
      status: 'local',
      root: projectRoot,
    })
    expect(
      resolveSourceRoot('selfp', { id: 'selfp', name: 'S', source: { repo: 'elsewhere/desk' } }, gws, { ARCH_SOURCE_ROOT_SELFP: gitRepo }, projectRoot),
    ).toEqual({ status: 'local', root: gitRepo })
    expect(resolveSourceRoot('app', { id: 'app', name: 'A', source: { repo: 'app-repo' } }, ws, {}, projectRoot)).toEqual({ status: 'local', root: repo })
    // 缺省只在描述在本包之内时成立：本包的 model/ 照旧缺省为本包
    expect(
      resolveSourceRoot('selfp', { id: 'selfp', name: 'S', source: { repo: 'elsewhere/desk' } }, gws, {}, projectRoot, path.join(projectRoot, 'model')),
    ).toEqual({
      status: 'local',
      root: projectRoot,
    })
    // AP-59（T6 N12①）：描述在包外（ARCH_MODEL_ROOT 指到别处）时不悄悄读本包，报错并写明该设的变量；设了变量照旧
    const outer = path.join(gws, 'outer-model')
    write(outer, 'selfp/system.yaml', 'system: { id: selfp, name: S, source: { repo: elsewhere/desk } }')
    const outside = resolveSourceRoot('selfp', { id: 'selfp', name: 'S', source: { repo: 'elsewhere/desk' } }, gws, {}, projectRoot, outer)
    expect(outside).toMatchObject({ status: 'error' })
    expect((outside as { reason: string }).reason).toContain('ARCH_SOURCE_ROOT_SELFP')
    expect(readSourceTree(outer, 'selfp', projectRoot, {})).toMatchObject({ status: 'error' })
    expect(readSourceTree(outer, 'selfp', projectRoot, { ARCH_SOURCE_ROOT_SELFP: gitRepo })).toMatchObject({ status: 'local', root: gitRepo })
    // 包内的描述（本包 model/）照旧缺省为本包
    expect(readSourceTree(modelRoot, 'selfp', projectRoot, {})).toMatchObject({ status: 'local', root: projectRoot })
  })

  it('比对：落后、一致、不在历史中、只改描述不算落后、未写 commit、无 git 六态', () => {
    const tree = readSourceTree(modelRoot, 'ver', projectRoot, {})
    expect(tree).toMatchObject({ status: 'local', root: gitRepo, commitDelta: { described: first, head: second, ahead: 1 } })
    expect(sourceDeltaNote((tree as Extract<typeof tree, { status: 'local' }>).commitDelta!)).toBe(
      `描述基于 ${first.slice(0, 8)}，源码树在 ${second.slice(0, 8)}（差 1 个提交）`,
    )
    // 一致（HEAD 以描述的提交开头，容忍短哈希）不提示
    write(modelRoot, 'ver/system.yaml', `system: { id: ver, name: V, source: { repo: '${gitRepo}', commit: '${second.slice(0, 8)}' } }`)
    expect(readSourceTree(modelRoot, 'ver', projectRoot, {})).not.toHaveProperty('commitDelta')
    expect(sourceCommitDelta({ id: 'ver', name: 'V', source: { repo: 'x', commit: second } }, gitRepo)).toBeNull()
    // 描述的提交不在源码树历史中：提示不一致，差数缺省
    write(modelRoot, 'ver/system.yaml', `system: { id: ver, name: V, source: { repo: '${gitRepo}', commit: '${'f'.padEnd(40, '0')}' } }`)
    expect(readSourceTree(modelRoot, 'ver', projectRoot, {})).toMatchObject({ commitDelta: { described: 'f'.padEnd(40, '0'), head: second, ahead: null } })
    expect(sourceDeltaNote({ described: 'f'.padEnd(40, '0'), head: second, ahead: null })).toBe(
      `描述基于 f0000000，源码树在 ${second.slice(0, 8)}（描述的提交不在源码树历史中）`,
    )
    // 描述目录在源码树内（自项目）：只改了描述目录的提交不算落后；之后再改代码才算
    write(gitRepo, 'model/ver/system.yaml', 'system: { id: ver }\n')
    git(gitRepo, 'add', '-A')
    git(gitRepo, 'commit', '-qm', 'describe')
    const inModel = path.join(gitRepo, 'model')
    expect(sourceCommitDelta({ id: 'ver', name: 'V', source: { repo: 'x', commit: second } }, gitRepo, inModel)).toBeNull()
    expect(sourceCommitDelta({ id: 'ver', name: 'V', source: { repo: 'x', commit: second } }, gitRepo)).toMatchObject({ ahead: 1 })
    write(gitRepo, 'src/c.ts', 'export const c = 3\n')
    git(gitRepo, 'add', '-A')
    git(gitRepo, 'commit', '-qm', 'code')
    expect(sourceCommitDelta({ id: 'ver', name: 'V', source: { repo: 'x', commit: second } }, gitRepo, inModel)).toMatchObject({ ahead: 1 })
    // 未写 commit：静默跳过
    expect(readSourceTree(modelRoot, 'nocommit', projectRoot, {})).not.toHaveProperty('commitDelta')
    // 读不到 git（不在仓库内）：静默跳过
    expect(readHeadCommit(ws)).toBeNull()
    expect(sourceCommitDelta({ id: 'ver', name: 'V', source: { repo: 'x', commit: first } }, ws)).toBeNull()
  })
})
