/**
 * GIX 的 TAP 解析（照抄 gix3 packages/core/src/modules/evidence/tap.ts @ ced9f22，类型内联）：契约 X3 §3.7 的对接测试用，
 * 验证 arch gate 写的 TAP 在 GIX 那边能逐条读出。只用于测试；GIX 改了解析时同步这份。
 */
export type FailureKind = 'assertion' | 'load' | 'runtime'
export interface JunitCase {
  classname: string
  name: string
  time: number
  status: 'passed' | 'failed' | 'skipped'
  failure?: { kind: FailureKind; type: string; message: string }
}

const SKIP_RE = /\s+#\s*(?:skip|todo)\b/i
const DUR_RE = /\s+\(\d+(?:\.\d+)?(?:ms|s)\)(?=\s|$)/ // vitest 套件名尾部的 (12ms)
const TIME_RE = /\s+#\s*time=[\d.]+m?s(?=\s|$)/i // vitest 的 # time=121.02ms（后面可能还有子测试块的开括号）
const SUBTEST_RE = /^(\s*)#\s*Subtest:\s*(.+?)\s*$/
const YAML_START_RE = /^\s*---\s*$/
const YAML_END_RE = /^\s*\.\.\.\s*$/
const indentOf = (s: string) => s.length - s.trimStart().length

interface ResultLine {
  indent: number
  ok: boolean
  name: string // 结果行自带的名字（node：与声明同名；vitest：就是用例名）
  skip: boolean
}

/** 「ok 1 - 名字」/「not ok 2 - 名字 # SKIP」；返回 null = 不是用例行 */
function parseLine(line: string): ResultLine | null {
  const m = /^(\s*)(not\s+)?ok\s+\d+(?:\s+-\s+)?(.*)$/.exec(line)
  if (!m) return null
  let rest = m[3] ?? ''
  const skip = SKIP_RE.test(rest)
  rest = rest.replace(SKIP_RE, '').replace(TIME_RE, '').replace(DUR_RE, '').trim()
  if (rest.endsWith('{')) rest = rest.slice(0, -1).trim() // vitest 子测试块的开括号
  return { indent: indentOf(line), ok: !m[2], name: rest, skip }
}

interface TapNode {
  indent: number
  name: string
  result: ResultLine | null
  message: string | null
  failName: string | null
  parent: TapNode | null
  children: TapNode[]
}

export function parseTap(text: string): JunitCase[] {
  const root: TapNode = { indent: -1, name: '', result: null, message: null, failName: null, parent: null, children: [] }
  const stack: TapNode[] = [] // 声明 / 已建节点的路径栈（栈顶 = 当前最深）
  let last: TapNode | null = null // 最近出结果的节点（紧随其后的 YAML 块归它）
  let inYaml = false
  let yamlMessage: string | null = null
  let yamlErrorName: string | null = null

  const declare = (m: RegExpExecArray) => {
    const indent = indentOf(m[1]!)
    while (stack.length && stack[stack.length - 1]!.indent >= indent && stack[stack.length - 1]!.result !== null) stack.pop()
    const node: TapNode = { indent, name: m[2]!.trim(), result: null, message: null, failName: null, parent: stack[stack.length - 1] ?? root, children: [] }
    node.parent!.children.push(node)
    stack.push(node)
  }

  const attach = (r: ResultLine) => {
    // node 风格：结果行与同缩进的未决声明配对（子先出、父后出，栈顶往下找）
    for (let i = stack.length - 1; i >= 0; i--) {
      const n = stack[i]!
      if (n.indent === r.indent && n.result === null) {
        n.result = r
        last = n
        return
      }
    }
    // vitest / 平铺：清掉更深的已决层，自建节点挂在栈顶下
    while (stack.length && stack[stack.length - 1]!.indent >= r.indent && stack[stack.length - 1]!.result !== null) stack.pop()
    const node: TapNode = { indent: r.indent, name: r.name, result: r, message: null, failName: null, parent: stack[stack.length - 1] ?? root, children: [] }
    node.parent!.children.push(node)
    stack.push(node)
    last = node
  }

  for (const raw of text.split('\n')) {
    const line = raw.replace(/\t/g, '    ')
    if (inYaml) {
      if (YAML_END_RE.test(line)) {
        const n = last as TapNode | null // attach / declare 的闭包里赋的值，TS 流程分析看不到
        if (n) {
          if (yamlMessage !== null && n.message === null) n.message = yamlMessage
          if (yamlErrorName !== null && n.failName === null) n.failName = yamlErrorName
        }
        inYaml = false
        yamlMessage = null
        yamlErrorName = null
      } else {
        const msg = /^\s*(?:message|error):\s*(.*)$/.exec(line)
        if (msg && yamlMessage === null) yamlMessage = msg[1]!.trim().replace(/^['"]|['"],?$/g, '')
        const name = /^\s*name:\s*(.*)$/.exec(line)
        if (name && yamlErrorName === null) yamlErrorName = name[1]!.trim().replace(/^['"]|['"],?$/g, '')
      }
      continue
    }
    if (YAML_START_RE.test(line)) {
      inYaml = true
      continue
    }
    const sub = SUBTEST_RE.exec(line)
    if (sub) {
      declare(sub)
      continue
    }
    const r = parseLine(line)
    if (!r || !r.name) continue
    attach(r)
  }

  const out: JunitCase[] = []
  const walk = (n: TapNode, chain: string[]) => {
    const full = [...chain, n.name].join(' > ')
    if (!n.children.length) {
      // 叶 = 用例；classname = 顶层祖先名（没有祖先就用例自身名）
      const top = (() => {
        let x: TapNode = n
        while (x.parent && x.parent !== root) x = x.parent!
        return x.name
      })()
      const item: JunitCase = {
        classname: top,
        name: full,
        time: 0,
        status: n.result ? (!n.result.ok ? 'failed' : n.result.skip ? 'skipped' : 'passed') : 'skipped',
      }
      if (item.status === 'failed') {
        const kind: FailureKind = /AssertionError/i.test(`${n.message ?? ''} ${n.failName ?? ''}`) ? 'assertion' : 'runtime'
        item.failure = { kind, type: n.failName ?? 'TestFailure', message: (n.message ?? '').slice(0, 500) }
      }
      out.push(item)
      return
    }
    for (const c of n.children) walk(c, [...chain, n.name])
  }
  for (const c of root.children) walk(c, [])
  return out
}
