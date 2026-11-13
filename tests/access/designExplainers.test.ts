/** R1（ADR-0069）接入层：设计图解的写盘（DL-81）、读进载荷（EX-11）、上下文包材料（DL-82）、归档复制（EX-16） */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { DESIGN_EXPLAINER, readBasisMeta } from '../../src/model'
import { readDesignExplainers, sketchHash } from '../../vite/readModelDir'
import { readExplainContext, saveDesignExplainer } from '../../vite/designExplainers'
import { WriteError, archiveDesign } from '../../vite/writeModel'

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'arch-dex-'))
const modelRoot = path.join(root, 'model')
const P = path.join(modelRoot, 'p')
const D = path.join(P, 'designs/d')
afterAll(() => fs.rmSync(root, { recursive: true, force: true }))

function write(rel: string, text: string) {
  fs.mkdirSync(path.dirname(path.join(P, rel)), { recursive: true })
  fs.writeFileSync(path.join(P, rel), text)
}
const read = (rel: string) => fs.readFileSync(path.join(P, rel), 'utf8')
const page = (body: string) => `<!doctype html><html><head><meta name="arch-basis" content="d1 abc x=1"></head><body>${body}</body></html>`

beforeEach(() => {
  fs.rmSync(P, { recursive: true, force: true })
  write('system.yaml', 'system: { id: p, name: P }')
  write(
    'modules/m.yaml',
    'modules:\n  - { id: a, name: A, responsibility: x }\n  - { id: b, name: B, responsibility: y }\n  - { id: a.x, name: X, parent: a, responsibility: z }\n',
  )
  write('designs/d/design.yaml', 'design:\n  name: D\n')
})

describe('DL-81 写一份设计里的图解', () => {
  it('写到 designs/<设计>/explainers/<目标>.html；再写同目标即替换', () => {
    expect(saveDesignExplainer(modelRoot, 'p', 'd', { target: 'a.x', html: page('一') })).toEqual({ ok: true, file: 'explainers/a.x.html' })
    saveDesignExplainer(modelRoot, 'p', 'd', { target: 'a.x', html: page('二') })
    expect(read('designs/d/explainers/a.x.html')).toContain('二')
    saveDesignExplainer(modelRoot, 'p', 'd', { target: DESIGN_EXPLAINER, html: page('设计') })
    expect(fs.existsSync(path.join(D, 'explainers/_design.html'))).toBe(true)
  })
  it('目标不合法、HTML 不完整、设计不存在都拒绝且不写', () => {
    expect(() => saveDesignExplainer(modelRoot, 'p', 'd', { target: '../x', html: page('') })).toThrow(WriteError)
    expect(() => saveDesignExplainer(modelRoot, 'p', 'd', { target: 'a.x', html: '<p>半截</p>' })).toThrow('不完整')
    expect(() => saveDesignExplainer(modelRoot, 'p', 'nope', { target: 'a.x', html: page('') })).toThrow('设计不存在')
    expect(fs.existsSync(path.join(D, 'explainers'))).toBe(false)
  })
})

describe('EX-11 读进载荷', () => {
  it('只认 explainers/ 下一层的 .html，目标 = 文件名；没有目录为空', () => {
    expect(readDesignExplainers(D)).toEqual({})
    write('designs/d/explainers/a.x.html', page('甲'))
    write('designs/d/explainers/_design.html', page('设计'))
    write('designs/d/explainers/a.x.notes.md', '- 讲法')
    write('designs/d/explainers/sub/b.html', page('深一层'))
    expect(Object.keys(readDesignExplainers(D))).toEqual(['_design', 'a.x'])
  })
})

describe('DL-82 上下文包的图解材料', () => {
  it('缺省目标按锚点、已有目标、目标原文与设计记录全文', () => {
    write('designs/d/explainers/a.x.html', page('甲'))
    write('designs/d/notes.yaml', 'notes:\n  decisions: []\n')
    const ctx = readExplainContext(D, 'd', { kind: 'module', module: 'a.x', sheet: 'a' }, 'p')
    expect(ctx).toEqual({ design: 'd', target: 'a.x', existing: ['a.x'], html: page('甲'), notes: 'notes:\n  decisions: []\n' })
    const atMount = readExplainContext(D, 'd', { kind: 'module', module: 'a', sheet: 'a' }, 'p')
    expect(atMount).toEqual({ design: 'd', target: DESIGN_EXPLAINER, existing: ['a.x'], notes: 'notes:\n  decisions: []\n' })
  })
})

describe('EX-16 归档复制', () => {
  it('复制没有同名图解的模块图解（去掉设计依据）；同名不覆盖；模块不在当前版本不复制；结果进归档报告', () => {
    write('designs/d/sketches/a.yaml', 'sketch:\n  id: d\n  mount: a\n  modules:\n    - { id: a.x, name: X }\n')
    const dir = path.join(D, 'sketches')
    const lines = fs
      .readdirSync(dir)
      .map(f => `      sketches/${f}: ${sketchHash(fs.readFileSync(path.join(dir, f), 'utf8'))}`)
      .join('\n')
    fs.appendFileSync(path.join(D, 'design.yaml'), `  status: accepted\n  approval:\n    at: '2026-11-13'\n    sketches:\n${lines}\n`)
    write('explainers/a.html', '<html><body>当前版本的 A</body></html>')
    write('designs/d/explainers/a.html', page('设计里的 A'))
    write('designs/d/explainers/a.x.html', page('设计里的 X'))
    write('designs/d/explainers/zz.html', page('没实现'))
    write('designs/d/explainers/_design.html', page('设计'))
    const r = archiveDesign(modelRoot, 'p', 'd', root, { ratchet: () => ({ errors: [] }) })
    expect(r.explainers).toEqual({ copied: ['a.x'], kept: ['a'], skipped: ['zz'] })
    expect(read('explainers/a.html')).toContain('当前版本的 A')
    expect(read('explainers/a.x.html')).toContain('设计里的 X')
    expect(readBasisMeta(read('explainers/a.x.html'))).toBeNull()
    expect(fs.existsSync(path.join(P, 'explainers/zz.html'))).toBe(false)
    expect(fs.existsSync(path.join(P, 'explainers/_design.html'))).toBe(false)
    // 设计目录里的原样保留
    expect(read('designs/d/explainers/a.x.html')).toContain('arch-basis')
  })
})
