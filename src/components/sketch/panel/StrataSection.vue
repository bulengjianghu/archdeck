<script setup lang="ts">
/**
 * 草图面板 · 分层（present.panel.sketch，X25，ADR-0066）：没有选中时、非根草图里列挂载点对子模块的分层——
 * 每层：名称、问题（asks）、判定问（admits）、原则（abstraction），失焦提交一步；上移 / 下移；可依赖的层（勾选）；删层（成员可并进另一层，否则成为没归层的）；
 * 底部「＋ 层」与没归层的子模块数。根的层即模块，在选中层带的层表单里改（LayerForm）。层是分类不是节点（ADR-0052）：这里不画框、不下钻。
 */
import { computed, ref } from 'vue'
import type { StratumDef } from '@/model'
import { useDesk } from '@/state/inject'

const emit = defineEmits<{ note: [text: string] }>()
const desk = useDesk()
const e = desk.edit
const key = computed(() => e.mount.value)
const list = computed<StratumDef[]>(() => (key.value ? (e.sketch.value?.strata?.[key.value] ?? []) : []))
const kids = computed(() => (e.sketch.value?.modules ?? []).map(m => ({ id: m.id, name: m.name, stratum: m.stratum })))
const loose = computed(() => kids.value.filter(k => !list.value.some(s => s.members?.includes(k.id) || s.id === k.stratum)))
const open = ref<string | null>(null)
const fresh = ref('')

function report(r: { ok: boolean; reason?: string }) {
  emit('note', r.ok ? '' : (r.reason ?? ''))
  return r.ok
}
const parent = () => key.value!
function patch(s: StratumDef, field: 'name' | 'asks' | 'admits' | 'abstraction', ev: Event) {
  const v = (ev.target as HTMLInputElement | HTMLTextAreaElement).value.trim()
  if (v === (s[field] ?? '')) return
  if (field === 'name' && !v) return void ((ev.target as HTMLInputElement).value = s.name)
  report(e.edit({ op: 'updateStratum', parent: parent(), id: s.id, patch: { [field]: v } }))
}
const move = (s: StratumDef, to: number) => report(e.edit({ op: 'reorderStratum', parent: parent(), id: s.id, to }))
function toggleDep(s: StratumDef, dep: string, on: boolean) {
  const cur = new Set(s.mayDependOn ?? [])
  if (on) cur.add(dep)
  else cur.delete(dep)
  report(e.edit({ op: 'setStratumDeps', parent: parent(), id: s.id, mayDependOn: [...cur] }))
}
function remove(s: StratumDef, moveTo: string) {
  report(e.edit({ op: 'removeStratum', parent: parent(), id: s.id, ...(moveTo ? { moveTo } : {}) }))
}
function add() {
  const name = fresh.value.trim()
  if (!name) return
  if (report(e.edit({ op: 'addStratum', parent: parent(), name, ...(e.suggestShort(name) ? { id: e.suggestShort(name) } : {}) }))) fresh.value = ''
}
const count = (s: StratumDef) => kids.value.filter(k => s.members?.includes(k.id) || k.stratum === s.id).length
const blur = (ev: KeyboardEvent) => (ev.target as HTMLElement).blur()
</script>

<template>
  <section v-if="key" class="skp-body" data-testid="sketch-strata">
    <h3>
      分层 <span class="muted small">「{{ e.nameOf(key) ?? key }}」对子模块的分类</span>
    </h3>
    <p v-if="!list.length" class="cap">还没有分层：加一层即声明（之后每个子模块都要归一层）。</p>
    <ol class="strata">
      <li v-for="(s, i) in list" :key="s.id" :data-stratum="s.id">
        <div class="row">
          <input :value="s.name" name="stratum-name" :aria-label="`层 ${s.id} 的名称`" @blur="patch(s, 'name', $event)" @keydown.enter="blur" />
          <span class="muted small">{{ count(s) }} 个</span>
          <button class="mini" title="上移" :disabled="i === 0" @click="move(s, i - 1)">↑</button>
          <button class="mini" title="下移" :disabled="i === list.length - 1" @click="move(s, i + 1)">↓</button>
          <button class="mini" :aria-expanded="open === s.id" @click="open = open === s.id ? null : s.id">{{ open === s.id ? '收起' : '详情' }}</button>
        </div>
        <div v-if="open === s.id" class="detail">
          <code class="cap">{{ s.id }}</code>
          <label class="f">
            <span class="lab">回答的问题 <span class="muted">（asks）</span></span>
            <input :value="s.asks ?? ''" name="stratum-asks" @blur="patch(s, 'asks', $event)" @keydown.enter="blur" />
          </label>
          <label class="f">
            <span class="lab">判定问 <span class="muted">（admits：新模块只看职责就能答是 / 否）</span></span>
            <input :value="s.admits ?? ''" name="stratum-admits" @blur="patch(s, 'admits', $event)" @keydown.enter="blur" />
          </label>
          <label class="f">
            <span class="lab">原则 <span class="muted">（abstraction）</span></span>
            <textarea :value="s.abstraction ?? ''" name="stratum-abstraction" rows="3" @blur="patch(s, 'abstraction', $event)" />
          </label>
          <div v-if="list.length > 1" class="f">
            <span class="lab">可依赖的层</span>
            <label v-for="o in list.filter(x => x.id !== s.id)" :key="o.id" class="inline">
              <input
                type="checkbox"
                :checked="(s.mayDependOn ?? []).includes(o.id)"
                @change="toggleDep(s, o.id, ($event.target as HTMLInputElement).checked)"
              />
              {{ o.name }}
            </label>
          </div>
          <div class="actions">
            <select v-if="count(s) && list.length > 1" :name="`stratum-move-${s.id}`" aria-label="删层时成员并进">
              <option value="">成员成为没归层的</option>
              <option v-for="o in list.filter(x => x.id !== s.id)" :key="o.id" :value="o.id">成员并进「{{ o.name }}」</option>
            </select>
            <button
              class="small danger"
              data-testid="remove-stratum"
              @click="remove(s, (($event.target as HTMLElement).previousElementSibling as HTMLSelectElement | null)?.value ?? '')"
            >
              删层
            </button>
          </div>
        </div>
      </li>
    </ol>
    <p v-if="list.length && loose.length" class="cap warn" data-testid="strata-loose">
      没归层：{{ loose.map(k => k.name || k.id).join('、') }}（选中框后在「层」里指定）
    </p>
    <div class="row">
      <input v-model="fresh" name="stratum-new" placeholder="新层的名称" @keydown.enter="add" />
      <button class="small" data-testid="add-stratum" :disabled="!fresh.trim()" @click="add">＋ 层</button>
    </div>
  </section>
</template>

<style scoped>
.strata {
  margin: 0;
  padding-left: 18px;
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.row {
  display: flex;
  gap: 6px;
  align-items: center;
}
.row input {
  flex: 1;
  min-width: 0;
}
.detail {
  margin: 6px 0 2px;
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.warn {
  color: var(--warning, var(--text-2));
}
</style>
