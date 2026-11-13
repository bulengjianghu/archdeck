<script setup lang="ts">
/**
 * 草图检视器 · 层（present.panel.sketch，F-40 根挂载、X21、X25；第二十四轮 R7 按节点族骨架重排，X40–X44、ADR-0071）：根草图里选中层带。
 * 身份卡：名称大字原地改、ID 小字原地改；徽标（层、第几层、几个第二级模块）；动作「删层」（经画布的级联确认）。层是带不是层次：没有「进入下一层」。
 * 分组卡：原则（抽象原则、问题 asks、判定问 admits）→ 边界（可依赖的层用开关芯片；包含 / 不包含一行一条、行内添加）→ 成员（只读：按本层的子分层列出，层内分层去下一张改）。
 */
import { computed, reactive } from 'vue'
import { ROOT_MOUNT, type ModuleDef } from '@/model'
import { useDesk } from '@/state/inject'
import { requestSketch } from '../actions'
import InsGroup from './ins/InsGroup.vue'
import RdText from './ins/RdText.vue'

const props = defineProps<{ layer: ModuleDef }>()
defineEmits<{ note: [text: string] }>()
const desk = useDesk()
const e = desk.edit
const l = computed(() => props.layer)
const errs = reactive<Record<string, string>>({})
function report(field: string, r: { ok: boolean; reason?: string }) {
  errs[field] = r.ok ? '' : (r.reason ?? '')
  return r.ok
}
const commitName = (v: string) => report('name', e.updateModule(l.value.id, { name: v }))
const commitId = (v: string) => report('id', e.rename(l.value.id, v))
const commitAbs = (v: string) => report('abs', e.updateModule(l.value.id, { abstraction: v || undefined }))

/** X25：本层在 strata.root 里的声明（层 ID 缺省同成员模块 ID） */
const rootStrata = computed(() => e.sketch.value?.strata?.[ROOT_MOUNT] ?? [])
const stratum = computed(() => rootStrata.value.find(x => x.members?.includes(l.value.id) || x.id === l.value.stratum))
const commitStratum = (field: 'asks' | 'admits') => (v: string) =>
  report(field, e.edit({ op: 'updateStratum', parent: ROOT_MOUNT, id: stratum.value?.id ?? l.value.id, patch: { [field]: v } }))
const position = computed(() => {
  const i = stratum.value ? rootStrata.value.indexOf(stratum.value) : -1
  return i < 0 ? '' : `第 ${i + 1} 层 / ${rootStrata.value.length}`
})

// ── 边界 ──
const others = computed(() => (e.sketch.value?.modules ?? []).filter(m => m.id !== l.value.id))
/** ADR-0052：可依赖的层写在根草图 strata 的层上（层 ID）；这里按带（成员模块 ID）列出与开关 */
const deps = computed(() => (stratum.value?.mayDependOn ?? []).flatMap(d => rootStrata.value.find(x => x.id === d)?.members ?? []))
function toggleDep(dep: string) {
  const cur = new Set(deps.value)
  if (cur.has(dep)) cur.delete(dep)
  else cur.add(dep)
  report('deps', e.edit({ op: 'setMayDependOn', id: l.value.id, layers: [...cur] }))
}
type ListKey = 'includes' | 'excludes'
const listOf = (key: ListKey) => l.value[key] ?? []
const setList = (key: ListKey, now: string[]) => report(key, e.updateModule(l.value.id, { [key]: now.length ? now : undefined }))
const replaceAt = (key: ListKey, i: number) => (v: string) =>
  setList(key, v ? listOf(key).map((x, k) => (k === i ? v : x)) : listOf(key).filter((_, k) => k !== i))
const adding = reactive<Record<ListKey, string>>({ includes: '', excludes: '' })
function addTo(key: ListKey) {
  const v = adding[key].trim()
  if (v && setList(key, [...listOf(key), v])) adding[key] = ''
}

// ── 成员（只读）：本层的子分层（strata 以层 ID 为键）；没有分层时平铺 ──
const children = computed(() => l.value.children ?? [])
const members = computed(() => {
  const list = e.sketch.value?.strata?.[l.value.id] ?? []
  const groups = list.map(s => ({
    id: s.id,
    name: s.name || s.id,
    hint: s.admits ?? s.asks ?? '',
    items: children.value.filter(c => s.members?.includes(c.id) || c.stratum === s.id),
  }))
  const placed = new Set(groups.flatMap(g => g.items.map(c => c.id)))
  const rest = children.value.filter(c => !placed.has(c.id))
  return { layered: list.length > 0, groups, rest }
})
const memberSummary = computed(() =>
  !children.value.length
    ? '没有'
    : members.value.layered
      ? `分 ${members.value.groups.length} 层：${members.value.groups.map(g => g.name).join(' → ')}`
      : `${children.value.length} 个`,
)
</script>

<template>
  <div class="ins" data-testid="sketch-layer-form">
    <div class="ins-card ins-id">
      <RdText :value="l.name ?? ''" :commit="commitName" name="layer-name" size="title" required label="名称" :error="errs.name" />
      <span v-if="errs.name" class="ferr">{{ errs.name }}</span>
      <span class="idline" title="层的 ID（根草图的顶层模块）"
        ><RdText :value="l.id" :commit="commitId" name="layer-id" size="inline" required label="ID" :error="errs.id"
      /></span>
      <span v-if="errs.id" class="ferr">{{ errs.id }}</span>
      <div class="badges">
        <span class="chip">层</span>
        <span v-if="position" class="chip">{{ position }}</span>
        <span class="chip">{{ children.length }} 个第二级模块</span>
      </div>
      <div class="acts">
        <button type="button" class="btn danger" @click="requestSketch({ kind: 'remove', ids: [l.id] })">删层</button>
      </div>
    </div>

    <InsGroup title="原则" group="principle" :summary="l.abstraction ? '' : '未填'">
      <RdText
        :value="l.abstraction ?? ''"
        :commit="commitAbs"
        name="layer-abstraction"
        multiline
        label="抽象原则"
        placeholder="这一层管什么、按什么划界"
        :error="errs.abs"
      />
      <span v-if="errs.abs" class="ferr">{{ errs.abs }}</span>
      <div class="field">
        <span class="lab" title="asks：这一层回答的问题">问题</span>
        <div class="val">
          <RdText
            :value="stratum?.asks ?? ''"
            :commit="commitStratum('asks')"
            name="layer-asks"
            label="问题"
            placeholder="这一层回答什么问题"
            :error="errs.asks"
          />
          <span v-if="errs.asks" class="ferr">{{ errs.asks }}</span>
        </div>
      </div>
      <div class="field">
        <span class="lab" title="admits：新模块只看职责就能答是 / 否">判定问</span>
        <div class="val">
          <RdText
            :value="stratum?.admits ?? ''"
            :commit="commitStratum('admits')"
            name="layer-admits"
            label="判定问"
            placeholder="一个是 / 否问题：新模块属于这层吗？"
            :error="errs.admits"
          />
          <span v-if="errs.admits" class="ferr">{{ errs.admits }}</span>
        </div>
      </div>
    </InsGroup>

    <InsGroup title="边界" group="bounds" :summary="deps.length ? `可依赖 ${deps.length} 层` : '不依赖别的层'">
      <div class="field">
        <span class="lab" title="只许向下依赖：选这层可以依赖的层">可依赖</span>
        <div class="val">
          <div class="chips" data-name="layer-deps">
            <button
              v-for="o in others"
              :key="o.id"
              type="button"
              class="chip toggle"
              :class="{ on: deps.includes(o.id) }"
              role="switch"
              :aria-checked="deps.includes(o.id)"
              :data-value="o.id"
              @click="toggleDep(o.id)"
            >
              {{ o.name }}
            </button>
            <span v-if="!others.length" class="hint">根草图里没有别的层</span>
          </div>
          <span v-if="errs.deps" class="ferr">{{ errs.deps }}</span>
        </div>
      </div>
      <div v-for="key in ['includes', 'excludes'] as const" :key="key" class="field">
        <span class="lab" :title="key === 'includes' ? '一行一条：属于这层的东西' : '一行一条：容易被误放进来、但不属于这层的东西'">{{
          key === 'includes' ? '包含' : '不包含'
        }}</span>
        <div class="val">
          <ul class="rows">
            <li v-for="(x, i) in listOf(key)" :key="`${i}:${x}`">
              <div class="row1">
                <RdText :value="x" :commit="replaceAt(key, i)" :name="`layer-${key}-item`" :label="key === 'includes' ? '包含' : '不包含'" />
                <button type="button" class="rm" :aria-label="`去掉 ${x}`" @click="replaceAt(key, i)('')">✕</button>
              </div>
            </li>
          </ul>
          <div class="add-row">
            <span class="plus">＋</span>
            <input
              v-model="adding[key]"
              :name="`layer-${key}`"
              placeholder="一条，回车添加"
              :aria-label="key === 'includes' ? '包含' : '不包含'"
              @keydown.enter.prevent="addTo(key)"
              @blur="addTo(key)"
            />
          </div>
          <span v-if="errs[key]" class="ferr">{{ errs[key] }}</span>
        </div>
      </div>
    </InsGroup>

    <InsGroup title="成员" group="members" :summary="memberSummary">
      <template v-if="members.layered">
        <div v-for="g in members.groups" :key="g.id" class="field" :data-stratum="g.id">
          <span class="lab" :title="g.hint || undefined">{{ g.name }}</span>
          <div class="val">
            <div class="chips">
              <button v-for="c in g.items" :key="c.id" type="button" class="chip" :title="c.id" @click="desk.select({ kind: 'module', id: c.id })">
                {{ c.name }}
              </button>
              <span v-if="!g.items.length" class="hint">没有</span>
            </div>
          </div>
        </div>
        <div v-if="members.rest.length" class="field">
          <span class="lab" title="还没归进本层的任何一层">未归层</span>
          <div class="val">
            <div class="chips">
              <span v-for="c in members.rest" :key="c.id" class="chip warn" :title="c.id">{{ c.name }}</span>
            </div>
          </div>
        </div>
      </template>
      <div v-else-if="children.length" class="chips">
        <button v-for="c in children" :key="c.id" type="button" class="chip" :title="c.id" @click="desk.select({ kind: 'module', id: c.id })">
          {{ c.name }}
        </button>
      </div>
      <span class="hint">{{ children.length ? '层内分层在下一级里编辑' : '还没有第二级模块' }}</span>
    </InsGroup>
  </div>
</template>
