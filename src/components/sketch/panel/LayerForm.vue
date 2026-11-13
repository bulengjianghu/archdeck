<script setup lang="ts">
/**
 * 草图面板 · 层（present.panel.sketch，F-40 根挂载、X21）：根草图里选中层带——名称、ID、抽象原则（abstraction）、包含 / 不包含（一行一条）、
 * 可依赖的层（mayDependOn），失焦提交一步；「删层」经画布的级联确认。层是带不是层次：没有「进入下一层」。
 * X25（ADR-0066）：层的问题（asks）与判定问（admits）写在 strata.root 的层上（updateStratum，与非根的分层同一套）。
 */
import { computed, ref, watch } from 'vue'
import { ROOT_MOUNT, type ModuleDef } from '@/model'
import { useDesk } from '@/state/inject'
import { requestSketch } from '../actions'

const props = defineProps<{ layer: ModuleDef }>()
const emit = defineEmits<{ note: [text: string] }>()
const desk = useDesk()
const e = desk.edit
const l = computed(() => props.layer)
const name = ref('')
const id = ref('')
const abs = ref('')
const inc = ref('')
const exc = ref('')
watch(
  l,
  x => {
    name.value = x.name ?? ''
    id.value = x.id
    abs.value = x.abstraction ?? ''
    inc.value = (x.includes ?? []).join('\n')
    exc.value = (x.excludes ?? []).join('\n')
  },
  { immediate: true },
)
function report(r: { ok: boolean; reason?: string }) {
  emit('note', r.ok ? '' : (r.reason ?? ''))
  return r.ok
}
const lines = (s: string) =>
  s
    .split('\n')
    .map(x => x.trim())
    .filter(Boolean)
function commitName() {
  const v = name.value.trim()
  if (v && v !== l.value.name) report(e.updateModule(l.value.id, { name: v }))
}
function commitId() {
  const v = id.value.trim()
  if (v && v !== l.value.id && !report(e.rename(l.value.id, v))) id.value = l.value.id
}
function commitAbs() {
  if (abs.value.trim() !== (l.value.abstraction ?? '')) report(e.updateModule(l.value.id, { abstraction: abs.value.trim() || undefined }))
}
function commitList(key: 'includes' | 'excludes', text: string) {
  const now = lines(text)
  if (now.join('\n') !== (l.value[key] ?? []).join('\n')) report(e.updateModule(l.value.id, { [key]: now.length ? now : undefined }))
}
const others = computed(() => (e.sketch.value?.modules ?? []).filter(m => m.id !== l.value.id))
/** ADR-0052：可依赖的层写在根草图 strata 的层上（层 ID）；这里按带（成员模块 ID）列出与勾选 */
const deps = computed(() => {
  const def = e.sketch.value
  if (!def) return [] as string[]
  const list = def.strata?.[ROOT_MOUNT] ?? []
  const own = list.find(x => x.members?.includes(l.value.id) || x.id === l.value.stratum)
  return (own?.mayDependOn ?? []).flatMap(d => list.find(x => x.id === d)?.members ?? [])
})
function toggleDep(dep: string, on: boolean) {
  const cur = new Set(deps.value)
  if (on) cur.add(dep)
  else cur.delete(dep)
  report(e.edit({ op: 'setMayDependOn', id: l.value.id, layers: [...cur] }))
}
/** X25：本层在 strata.root 里的声明（层 ID 缺省同成员模块 ID） */
const stratum = computed(() => (e.sketch.value?.strata?.[ROOT_MOUNT] ?? []).find(x => x.members?.includes(l.value.id) || x.id === l.value.stratum))
function commitStratum(field: 'asks' | 'admits', ev: Event) {
  const v = (ev.target as HTMLInputElement).value.trim()
  if (v === (stratum.value?.[field] ?? '')) return
  report(e.edit({ op: 'updateStratum', parent: ROOT_MOUNT, id: stratum.value?.id ?? l.value.id, patch: { [field]: v } }))
}
const blur = (ev: KeyboardEvent) => (ev.target as HTMLElement).blur()
</script>

<template>
  <div class="skp-body" data-testid="sketch-layer-form">
    <h3>{{ l.name }} <span class="muted small">层</span></h3>
    <span class="cap">{{ (l.children ?? []).length }} 个第二级模块</span>
    <label class="f">名称 <input v-model="name" name="layer-name" @blur="commitName" @keydown.enter="blur" /></label>
    <label class="f">ID <input v-model="id" name="layer-id" @blur="commitId" @keydown.enter="blur" /></label>
    <label class="f">
      <span class="lab">抽象原则 <span class="muted">（这一层管什么、按什么划界）</span></span>
      <textarea v-model="abs" name="layer-abstraction" rows="4" @blur="commitAbs" />
    </label>
    <label class="f">
      <span class="lab">回答的问题 <span class="muted">（asks）</span></span>
      <input :value="stratum?.asks ?? ''" name="layer-asks" @blur="commitStratum('asks', $event)" @keydown.enter="blur" />
    </label>
    <label class="f">
      <span class="lab">判定问 <span class="muted">（admits：新模块只看职责就能答是 / 否）</span></span>
      <input :value="stratum?.admits ?? ''" name="layer-admits" @blur="commitStratum('admits', $event)" @keydown.enter="blur" />
    </label>
    <label class="f">
      <span class="lab">包含 <span class="muted">（一行一条）</span></span>
      <textarea v-model="inc" name="layer-includes" rows="2" @blur="commitList('includes', inc)" />
    </label>
    <label class="f">
      <span class="lab">不包含 <span class="muted">（一行一条）</span></span>
      <textarea v-model="exc" name="layer-excludes" rows="2" @blur="commitList('excludes', exc)" />
    </label>
    <div class="f">
      <span class="lab">可依赖的层</span>
      <label v-for="o in others" :key="o.id" class="inline">
        <input type="checkbox" :checked="deps.includes(o.id)" @change="toggleDep(o.id, ($event.target as HTMLInputElement).checked)" />
        {{ o.name }}
      </label>
    </div>
    <div class="actions">
      <button class="small danger" @click="requestSketch({ kind: 'remove', ids: [l.id] })">删层</button>
    </div>
  </div>
</template>
