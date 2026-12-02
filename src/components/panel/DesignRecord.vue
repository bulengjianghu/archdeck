<script setup lang="ts">
/**
 * 设计记录（DL-68，DA-16）：设计面板里列 notes.yaml 的三类条目——决定 / 血缘 / 待定，每条一行结论，点开看全部字段；
 * 第二十八轮（ADR-0098 决策 3；DR 组，L-UI DR-23）：只看——改、删设计记录归智能体（design note，带你的原话）；
 * 记录之下是这份设计的决定记录（governance/decisions.jsonl 按设计过滤），分两组：你在界面上认可的、智能体带你的原话执行的。
 * 读到的条目由视图状态层解析好（desk.record、desk.decisions）。
 */
import { computed, ref } from 'vue'
import { useDesk } from '@/state/inject'
import { UNROOTED_TEXT } from '@/state/desk/browse/basisView'
import { localDate } from '@/state/desk/browse/principles'

const desk = useDesk()
const rec = desk.record
const NOTE_LINEAGE_LABEL = rec.lineageLabel
type Notes = typeof rec.notes.value
type NoteDecision = Notes['decisions'][number]
type NoteLineage = Notes['lineage'][number]
type NoteOpen = Notes['open'][number]
const notes = computed(() => rec.notes.value)
const total = computed(() => notes.value.decisions.length + notes.value.lineage.length + notes.value.open.length)
const opened = ref<string | null>(null)
/** ⑨（SY-44）：决定的依据视图（记号、已生效的约束 / 还没生效的目标） */
const basisOf = (id: string) => rec.basis.value.get(id)
/** DR-23：决定记录两组 */
const dec = desk.decisions
const byHuman = computed(() => dec.rows.value.filter(r => r.byHuman))
const byAgent = computed(() => dec.rows.value.filter(r => !r.byHuman))
const decOpen = ref(false)
const dgroups = computed(() => [
  { k: 'human', title: '你在界面上认可的', rows: byHuman.value },
  { k: 'agent', title: '智能体带你的原话执行的', rows: byAgent.value },
])

type Entry = NoteDecision | NoteLineage | NoteOpen
const list = (x: string[] | undefined) => (x ?? []).join('、')
const headOf = (k: 'd' | 'l' | 'q', e: Entry): string => {
  if (k === 'd') return `${(e as NoteDecision).question} → ${(e as NoteDecision).choice}`
  if (k === 'l') return `${list((e as NoteLineage).to)} ← ${list((e as NoteLineage).from)}`
  return (e as NoteOpen).question
}
/** 各类的字段（列表字段用「、」分隔） */
const FIELDS: Record<'d' | 'l' | 'q', { key: string; label: string; list?: boolean; multi?: boolean }[]> = {
  d: [
    { key: 'question', label: '问题' },
    { key: 'options', label: '选项', list: true },
    { key: 'choice', label: '选择' },
    { key: 'why', label: '理由', multi: true },
  ],
  l: [
    { key: 'from', label: '旧 ID', list: true },
    { key: 'to', label: '新 ID', list: true },
    { key: 'kind', label: '关系（move / merge / split）' },
    { key: 'note', label: '说明', multi: true },
  ],
  q: [
    { key: 'question', label: '问题' },
    { key: 'options', label: '选项', list: true },
    { key: 'recommend', label: '推荐' },
  ],
}
const valueOf = (e: Entry, key: string): string => {
  const v = (e as unknown as Record<string, unknown>)[key]
  return Array.isArray(v) ? v.join('、') : typeof v === 'string' ? v : ''
}
const groups = computed(() => [
  { k: 'd' as const, title: '决定', items: notes.value.decisions as Entry[] },
  { k: 'l' as const, title: '血缘', items: notes.value.lineage as Entry[] },
  { k: 'q' as const, title: '待定', items: notes.value.open as Entry[] },
])
</script>

<template>
  <div class="design-record" data-testid="design-record">
    <p class="cap">
      设计记录 {{ total }} 条 <span class="muted">· 讨论里定下的事，AI 每轮都读</span>
      <button v-if="rec.design && notes.decisions.length" class="link plan" data-testid="open-plan" @click="rec.openPlan()">看方案 ›</button>
    </p>
    <p v-if="!total" class="muted small">还没有。讨论里定下的取舍、搬移与待定，智能体会记在这里。</p>
    <p v-for="(x, n) in rec.issues.value" :key="`i${n}`" class="warn small" data-testid="record-issue">{{ x }}</p>
    <template v-for="g in groups" :key="g.k">
      <section v-if="g.items.length" class="grp" :data-group="g.k">
        <h4>
          {{ g.title }} <span class="n">{{ g.items.length }}</span>
        </h4>
        <ul>
          <li v-for="e in g.items" :key="e.id" data-testid="record-entry" :data-id="e.id">
            <button class="row" :aria-expanded="opened === e.id" @click="opened = opened === e.id ? null : e.id">
              <code class="id">{{ e.id }}</code>
              <span class="nm">{{ headOf(g.k, e) }}</span>
              <span v-if="g.k === 'l'" class="tag">{{ NOTE_LINEAGE_LABEL[(e as NoteLineage).kind] }}</span>
              <span v-if="g.k === 'q' && (e as NoteOpen).closed" class="tag done">已结</span>
              <template v-if="g.k === 'd'">
                <span v-for="x in basisOf(e.id)?.chips ?? []" :key="x.kind" class="tag" :class="x.kind" data-testid="record-basis-chip">{{ x.text }}</span>
              </template>
              <span v-if="e.by === 'human'" class="muted by" title="最后由人改过">人</span>
            </button>
            <div v-if="opened === e.id" class="detail">
              <dl>
                <template v-for="f in FIELDS[g.k]" :key="f.key">
                  <template v-if="valueOf(e, f.key)">
                    <dt>{{ f.label }}</dt>
                    <dd>{{ valueOf(e, f.key) }}</dd>
                  </template>
                </template>
                <template v-if="g.k === 'd' && basisOf(e.id)">
                  <template v-if="basisOf(e.id)!.principles.length">
                    <dt class="wide">基于的原则</dt>
                    <dd class="wide">
                      {{
                        basisOf(e.id)!
                          .principles.map(p => `${p.label} ${p.text}`.trim())
                          .join('、')
                      }}
                    </dd>
                  </template>
                  <template v-if="basisOf(e.id)!.constraints.length">
                    <dt class="wide">已生效的约束（管着这里）</dt>
                    <dd class="wide" data-testid="record-constraints">
                      <span v-for="c in basisOf(e.id)!.constraints" :key="c.ref" class="ref">{{ c.label }} {{ c.text }}</span>
                    </dd>
                  </template>
                  <template v-if="basisOf(e.id)!.targets.length">
                    <dt class="wide">已认可、还没生效的目标</dt>
                    <dd class="wide" data-testid="record-targets">
                      <span v-for="c in basisOf(e.id)!.targets" :key="c.ref" class="ref">{{ c.label }} {{ c.text }}</span>
                    </dd>
                  </template>
                  <template v-if="basisOf(e.id)!.conclusion">
                    <dt class="wide">立的结论</dt>
                    <dd class="wide">{{ basisOf(e.id)!.conclusion!.name }}：{{ basisOf(e.id)!.conclusion!.text }}</dd>
                  </template>
                </template>
                <template v-if="g.k === 'q' && (e as NoteOpen).closed">
                  <dt>结项</dt>
                  <dd>{{ (e as NoteOpen).closed!.decision ?? '已结' }}</dd>
                </template>
              </dl>
              <p v-if="g.k === 'd' && basisOf(e.id)?.unrooted" class="warn small" data-testid="record-unrooted">{{ UNROOTED_TEXT }}</p>
              <p class="muted small">{{ e.by === 'human' ? '人' : 'AI' }} · {{ localDate(e.at) }}</p>
            </div>
          </li>
        </ul>
      </section>
    </template>
    <!-- DR-23：决定记录（界面认可与智能体执行同一格式、同一存放位置） -->
    <section class="grp decisions" data-testid="decision-records">
      <h4>
        <button class="link plain" :aria-expanded="decOpen" @click="decOpen = !decOpen">
          {{ decOpen ? '▾' : '▸' }} 决定记录 <span class="n">{{ dec.rows.value.length }}</span>
        </button>
      </h4>
      <template v-if="decOpen">
        <p v-if="dec.error.value" class="warn small">{{ dec.error.value }}</p>
        <p v-else-if="!dec.rows.value.length" class="muted small">
          还没有：认可、写理由放行、认可偏差，以及智能体带你的原话执行的回到起草、交接结项、提前生效、归档，都记在这里。
        </p>
        <template v-for="g in dgroups" :key="g.k">
          <div v-if="g.rows.length" class="dgrp" :data-group="g.k">
            <p class="sub">{{ g.title }} {{ g.rows.length }}</p>
            <ul>
              <li v-for="r in g.rows" :key="r.id" class="drow" data-testid="decision-row" :data-action="r.action" :data-outcome="r.outcome">
                <span class="nm">{{ r.label }}</span>
                <span class="muted"> · {{ r.who }} · {{ r.when }}</span>
                <span v-if="r.reason" class="q"> · 理由「{{ r.reason }}」</span>
                <span v-else-if="r.said" class="q"> · 原话「{{ r.said }}」</span>
                <span v-if="r.outcome !== 'applied'" class="tag">{{ r.outcome === 'partial' ? '部分没落' : '没落' }}</span>
                <span class="muted sm"> · {{ r.summary }}</span>
              </li>
            </ul>
          </div>
        </template>
        <p v-for="(w, n) in dec.warnings.value" :key="`w${n}`" class="warn small">{{ w }}</p>
      </template>
    </section>
  </div>
</template>

<style scoped>
.cap .plan {
  margin-left: 6px;
  font-size: 12px;
}
.tag.unrooted {
  color: var(--warn, #c80);
  border-color: var(--warn, #c80);
}
.ref {
  display: block;
}
dt.wide,
dd.wide {
  grid-column: 1 / -1;
}
dd.wide {
  padding-left: 8px;
}
.decisions .link.plain {
  border: none;
  background: none;
  padding: 0;
  font: inherit;
  color: inherit;
  cursor: pointer;
}
.dgrp .sub {
  margin: 4px 0 2px;
  font-size: 11px;
  color: var(--text-2);
}
.drow {
  padding: 2px 6px;
  font-size: 12px;
  line-height: 1.5;
}
.drow .q {
  color: var(--text);
}
.drow .sm {
  font-size: 11px;
}

.cap {
  margin: 8px 0 4px;
  font-size: 12px;
  color: var(--text-3);
}
.muted {
  color: var(--text-3);
}
.small {
  font-size: 11.5px;
}
.warn {
  margin: 2px 0;
  color: var(--danger);
}
.grp h4 {
  margin: 6px 0 2px;
  font-size: 11.5px;
  font-weight: 600;
  color: var(--text-2);
}
.grp .n {
  color: var(--text-3);
  font-weight: 400;
}
ul {
  margin: 0;
  padding: 0;
  list-style: none;
}
.row {
  display: grid;
  grid-template-columns: auto 1fr auto auto;
  align-items: baseline;
  gap: 6px;
  width: 100%;
  padding: 3px 6px;
  border: none;
  background: none;
  text-align: left;
  border-radius: 5px;
  font-size: 12.5px;
}
.row:hover {
  background: var(--surface-2);
}
.id {
  font-size: 11px;
  color: var(--text-3);
}
.nm {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.tag {
  font-size: 10.5px;
  padding: 0 5px;
  border-radius: 8px;
  background: var(--surface-2);
  color: var(--text-2);
}
.tag.done {
  color: var(--success, var(--text-3));
}
.by {
  font-size: 10.5px;
}
.detail {
  margin: 2px 0 6px 6px;
  padding: 4px 8px;
  border-left: 2px solid var(--border);
  font-size: 12px;
}
dl {
  display: grid;
  grid-template-columns: auto 1fr;
  gap: 2px 8px;
  margin: 0;
}
dt {
  color: var(--text-3);
}
dd {
  margin: 0;
  white-space: pre-wrap;
}
.field {
  display: grid;
  gap: 2px;
  margin-bottom: 4px;
}
.field span {
  font-size: 11px;
  color: var(--text-3);
}
.field input,
.field textarea {
  font: inherit;
  font-size: 12px;
}
.acts {
  display: flex;
  gap: 6px;
  margin: 4px 0 0;
}
.danger {
  color: var(--danger);
}
</style>
