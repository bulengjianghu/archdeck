<script setup lang="ts">
/**
 * 依据（预览位，H25；第二十八轮 IA-20，ADR-0095 决策 5、ADR-0098 决策 4，EV-1–EV-7）：一个锚点的第一层原样证据。
 * 上面是结论、对象（锚点）、等价命令、「复制给智能体的引用」；下面按 模型片段 → 代码事实 → 规则 → 检查 原样列出（EV-3），缺的那条标出来。
 * 内容就是 `arch evidence <锚点>` 的返回（desk.basis.read，与 CLI / MCP 同一个出口），界面只展示、不加工。
 * 只读：自己只持有这一次读取的结果；锚点变了重读。
 */
import { computed, ref, watch } from 'vue'
import { useDesk } from '@/state/inject'
import type { DocRef } from '@/state/useDeskState'
import type { EvidenceDoc, EvidenceItem } from '@/model'
import CopyRef from '../shared/CopyRef.vue'

const props = defineProps<{ doc: DocRef }>()
const desk = useDesk()
const anchor = computed(() => (props.doc.kind === 'evidence' ? props.doc.anchor : ''))
const state = ref<{ status: 'loading' } | { status: 'ok'; doc: EvidenceDoc } | { status: 'error'; error: string }>({ status: 'loading' })
let seq = 0
async function load() {
  const my = ++seq
  state.value = { status: 'loading' }
  const r = await desk.basis.read(anchor.value)
  if (my !== seq) return
  state.value = r.ok ? { status: 'ok', doc: r.doc } : { status: 'error', error: r.error }
}
watch(anchor, load, { immediate: true })
// 描述或代码变了（模型重读）时依据也跟着重读
watch(() => desk.index.value, load)

type Of<K extends EvidenceItem['kind']> = Extract<EvidenceItem, { kind: K }>
const ev = computed(() => (state.value.status === 'ok' ? state.value.doc : null))
const pick = <K extends EvidenceItem['kind']>(k: K) => (ev.value?.items.filter(i => i.kind === k) ?? []) as Of<K>[]
const models = computed(() => pick('model'))
const facts = computed(() => pick('fact'))
const rules = computed(() => pick('rule'))
const checks = computed(() => pick('check'))
const commit = computed(() => {
  const c = ev.value?.context
  return !c ? null : c.kind === 'commit' ? c.commit : c.kind === 'current' ? c.commit : null
})
const contextText = computed(() => {
  const c = ev.value?.context
  return !c ? '' : c.kind === 'design' ? `设计 ${c.design}` : c.kind === 'commit' ? `提交 ${c.commit.slice(0, 8)}` : '当前版本'
})
/** 模型片段带行号（原文不改） */
const numbered = (m: Of<'model'>) => m.text.split('\n').map((t, i) => ({ n: m.line === null ? null : m.line + i, t }))
const range = (m: Of<'model'>) => (m.line === null ? '' : m.endLine && m.endLine !== m.line ? `:${m.line}–${m.endLine}` : `:${m.line}`)
</script>

<template>
  <div class="evidence-doc" data-testid="evidence-doc" :data-anchor="anchor">
    <p v-if="state.status === 'loading'" class="muted pad" data-testid="evidence-loading">正在读依据…</p>
    <p v-else-if="state.status === 'error'" class="bad pad" data-testid="evidence-error">取不到依据：{{ state.error }}</p>
    <template v-else-if="ev">
      <header class="head">
        <p class="conclusion" data-testid="evidence-conclusion">{{ ev.conclusion }}</p>
        <dl class="kv">
          <dt>对象</dt>
          <dd>
            <code data-testid="evidence-anchor">{{ ev.anchor }}</code>
            <span class="muted"> · {{ contextText }}</span>
          </dd>
          <dt>命令</dt>
          <dd>
            <code class="cmd" data-testid="evidence-command">{{ ev.command }}</code>
          </dd>
        </dl>
        <CopyRef :text="ev.copyRef" label="复制给智能体的引用" title="复制给你的智能体：带锚点与等价命令" />
      </header>
      <p class="note muted">以下是第一层原样内容，与 CLI / MCP 查询 <code>arch evidence</code> 返回的是同一份，界面只展示，不加工。</p>

      <p v-if="!ev.items.length" class="muted pad" data-testid="evidence-empty">{{ ev.conclusion }}</p>

      <section v-if="models.length" class="sec" data-ev="model">
        <h4>
          模型文件 <span class="muted">{{ models.length }} 段</span>
        </h4>
        <div v-for="(m, i) in models" :key="i" class="block">
          <div class="loc mono">{{ m.path }}{{ range(m) }}</div>
          <pre class="code"><span v-for="l in numbered(m)" :key="l.n ?? l.t" class="ln"><span class="no">{{ l.n }}</span>{{ l.t }}
</span></pre>
        </div>
      </section>

      <section v-if="facts.length" class="sec" data-ev="fact">
        <h4>
          代码事实
          <span class="muted"
            ><template v-if="commit">提交 {{ commit.slice(0, 8) }} · </template>{{ facts.length }} 条</span
          >
        </h4>
        <ul class="facts">
          <li v-for="(f, i) in facts" :key="i" :class="{ missing: f.missing }" :data-missing="f.missing ? '' : undefined">
            <template v-if="f.missing">
              <span class="mono">缺</span> <span>{{ f.expected ?? '没有对应的代码事实' }}</span>
            </template>
            <template v-else>
              <span class="mono"
                >{{ f.file }}<template v-if="f.line !== null">:{{ f.line }}</template></span
              >
              <span v-if="f.form" class="muted"> · {{ f.form }}</span>
              <span v-if="f.carriedBy" class="muted"> · 承载 {{ f.carriedBy }}</span>
            </template>
          </li>
        </ul>
      </section>

      <section v-if="rules.length" class="sec" data-ev="rule">
        <h4>
          规则 <span class="muted">{{ rules.length }} 条</span>
        </h4>
        <div v-for="r in rules" :key="r.id" class="block">
          <div class="loc mono">{{ r.id }}</div>
          <pre v-if="r.raw" class="code">{{ r.raw }}</pre>
        </div>
      </section>

      <section v-if="checks.length" class="sec" data-ev="check">
        <h4>
          检查 <span class="muted">{{ checks.length }} 条</span>
        </h4>
        <div v-for="(c, i) in checks" :key="i" class="block">
          <div class="loc mono">{{ c.tool }} · {{ c.code }}</div>
          <pre class="code">{{ c.raw }}</pre>
        </div>
      </section>

      <p v-if="ev.todo.length" class="todo muted" data-testid="evidence-todo">
        对应核对 {{ ev.todo.length }} 件：<code v-for="t in ev.todo" :key="t">{{ t }}</code>
      </p>
    </template>
  </div>
</template>

<style scoped>
.evidence-doc {
  flex: 1 1 auto;
  min-height: 0;
  overflow: auto;
  padding: 10px 14px 16px;
  font-size: 13px;
  scrollbar-width: thin;
}
.pad {
  margin: 0;
  padding: 24px 4px;
}
.muted {
  color: var(--text-2);
}
.bad {
  color: var(--danger);
}
.head {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding-bottom: 8px;
  border-bottom: 1px solid var(--border);
}
.conclusion {
  margin: 0;
  font-size: 14px;
  font-weight: 600;
}
.kv {
  display: grid;
  grid-template-columns: auto 1fr;
  gap: 3px 10px;
  margin: 0;
  font-size: 12px;
}
.kv dt {
  color: var(--text-2);
}
.kv dd {
  margin: 0;
  min-width: 0;
  word-break: break-all;
}
code,
.mono {
  font-family: ui-monospace, 'SF Mono', Menlo, monospace;
  font-size: 12px;
}
.cmd {
  background: var(--surface-2);
  padding: 1px 4px;
  border-radius: 4px;
}
.note {
  margin: 8px 0 4px;
  font-size: 12px;
}
.sec {
  margin-top: 12px;
}
.sec h4 {
  margin: 0 0 6px;
  font-size: 12.5px;
  font-weight: 600;
}
.block {
  margin-bottom: 8px;
}
.loc {
  color: var(--text-2);
  margin-bottom: 2px;
}
.code {
  margin: 0;
  padding: 6px 8px;
  background: var(--surface-2);
  border-radius: 6px;
  font-family: ui-monospace, 'SF Mono', Menlo, monospace;
  font-size: 12px;
  line-height: 1.5;
  white-space: pre-wrap;
  word-break: break-all;
}
.ln .no {
  display: inline-block;
  min-width: 2.6em;
  color: var(--text-2);
  user-select: none;
}
.facts {
  list-style: none;
  margin: 0;
  padding: 0;
}
.facts li {
  padding: 2px 0;
  word-break: break-all;
}
.facts li.missing {
  color: var(--danger);
}
.todo {
  margin-top: 12px;
  font-size: 12px;
}
.todo code {
  margin-right: 6px;
}
</style>
