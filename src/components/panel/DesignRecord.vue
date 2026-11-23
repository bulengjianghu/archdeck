<script setup lang="ts">
/**
 * 设计记录（DL-68，DA-16）：设计面板里列 notes.yaml 的三类条目——决定 / 血缘 / 待定，每条一行结论，点开看全部字段；
 * 可改（点「改」后就地改字段，提交后记成人写的）、可删（确认后删，号不复用）；设计已实现 / 已放弃时只看。
 * 只发意图（desk.record.update / remove），读到的条目由视图状态层解析好。
 */
import { computed, ref } from 'vue'
import { useDesk } from '@/state/inject'
import { ask } from '../edit/useEditDialog'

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
const editing = ref<string | null>(null)
const draft = ref<Record<string, string>>({})
const error = ref<Record<string, string>>({})

type Entry = NoteDecision | NoteLineage | NoteOpen
const list = (x: string[] | undefined) => (x ?? []).join('、')
const headOf = (k: 'd' | 'l' | 'q', e: Entry): string => {
  if (k === 'd') return `${(e as NoteDecision).question} → ${(e as NoteDecision).choice}`
  if (k === 'l') return `${list((e as NoteLineage).to)} ← ${list((e as NoteLineage).from)}`
  return (e as NoteOpen).question
}
/** 各类可改的字段（列表字段用「、」分隔） */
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
const kindOf = (id: string) => id[0] as 'd' | 'l' | 'q'
const valueOf = (e: Entry, key: string): string => {
  const v = (e as unknown as Record<string, unknown>)[key]
  return Array.isArray(v) ? v.join('、') : typeof v === 'string' ? v : ''
}
function startEdit(e: Entry) {
  editing.value = e.id
  opened.value = e.id
  draft.value = Object.fromEntries(FIELDS[kindOf(e.id)].map(f => [f.key, valueOf(e, f.key)]))
  error.value = { ...error.value, [e.id]: '' }
}
async function submit(e: Entry) {
  const patch: Record<string, unknown> = {}
  for (const f of FIELDS[kindOf(e.id)]) {
    const v = (draft.value[f.key] ?? '').trim()
    patch[f.key] = f.list
      ? v
          .split(/[、,，\n]/)
          .map(x => x.trim())
          .filter(Boolean)
      : v || undefined
  }
  const r = await rec.update(e.id, patch)
  if (r.ok) editing.value = null
  else error.value = { ...error.value, [e.id]: r.error }
}
async function remove(e: Entry) {
  if (!(await ask({ title: `删除设计记录 ${e.id}？`, lines: [headOf(kindOf(e.id), e), '删除后这个号不再使用'], ok: '删除', danger: true }))) return
  const r = await rec.remove(e.id)
  if (!r.ok) error.value = { ...error.value, [e.id]: r.error }
}
const groups = computed(() => [
  { k: 'd' as const, title: '决定', items: notes.value.decisions as Entry[] },
  { k: 'l' as const, title: '血缘', items: notes.value.lineage as Entry[] },
  { k: 'q' as const, title: '待定', items: notes.value.open as Entry[] },
])
</script>

<template>
  <div class="design-record" data-testid="design-record">
    <p class="cap">设计记录 {{ total }} 条 <span class="muted">· 讨论里定下的事，AI 每轮都读</span></p>
    <p v-if="!total" class="muted small">还没有。对话里定下的取舍、搬移与待定，AI 会记在这里。</p>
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
              <span v-if="e.by === 'human'" class="muted by" title="最后由人改过">人</span>
            </button>
            <div v-if="opened === e.id" class="detail">
              <template v-if="editing === e.id">
                <label v-for="f in FIELDS[g.k]" :key="f.key" class="field">
                  <span>{{ f.label }}</span>
                  <textarea v-if="f.multi" v-model="draft[f.key]" rows="2" :data-field="f.key" />
                  <input v-else v-model="draft[f.key]" :data-field="f.key" :placeholder="f.list ? '用「、」分隔' : ''" />
                </label>
                <p class="acts">
                  <button class="small" data-testid="record-save" @click="submit(e)">保存</button>
                  <button class="small" @click="editing = null">取消</button>
                </p>
              </template>
              <template v-else>
                <dl>
                  <template v-for="f in FIELDS[g.k]" :key="f.key">
                    <template v-if="valueOf(e, f.key)">
                      <dt>{{ f.label }}</dt>
                      <dd>{{ valueOf(e, f.key) }}</dd>
                    </template>
                  </template>
                  <template v-if="g.k === 'q' && (e as NoteOpen).closed">
                    <dt>结项</dt>
                    <dd>{{ (e as NoteOpen).closed!.decision ?? '已结' }}</dd>
                  </template>
                </dl>
                <p class="muted small">{{ e.by === 'human' ? '人' : 'AI' }} · {{ e.at }}</p>
                <p v-if="!rec.readonly.value" class="acts">
                  <button class="small" data-testid="record-edit" @click="startEdit(e)">改</button>
                  <button class="small danger" data-testid="record-remove" @click="remove(e)">删</button>
                </p>
              </template>
              <p v-if="error[e.id]" class="warn small">{{ error[e.id] }}</p>
            </div>
          </li>
        </ul>
      </section>
    </template>
  </div>
</template>

<style scoped>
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
