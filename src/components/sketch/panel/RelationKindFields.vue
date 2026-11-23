<script setup lang="ts">
/**
 * X23：连线的类型与修饰——类型选查 / 托 / 通知 / 流（三问定类型；迁移期的 calls 显示「待分类」，可改不可新选），
 * 机制选直接 / 端口（再选端口）/ 总线（再选 role: bus 的模块）/ 通道（填通道名），修饰：异步（查询 / 委托）、拉取（流）。
 * 新建连线（ConnectPopover）与草图检视器的关系（RelationForm）共用；每次改动 emit 一份补丁，由调用方提交。
 * 第二十四轮 R7（X42，ADR-0071）：类型是四色分段按钮、机制是分段按钮、端口与总线是单选芯片组、修饰是开关芯片——不用原生下拉与复选框。
 */
import { computed, ref, watch } from 'vue'
import { INTERACTION_TYPES, isCallLike, parseVia, type RelationModifiers, type RelationType } from '@/model'
import { useDesk } from '@/state/inject'
import { RELATION_TYPE_HINTS, RELATION_TYPE_LABELS, RELATION_TYPE_SHORT, VIA_KIND_HINTS, VIA_KIND_LABELS } from '../../shared/labels'
import SegPick from './ins/SegPick.vue'
import RdText from './ins/RdText.vue'
import './ins/inspector.css'

const props = defineProps<{
  type: RelationType
  via?: string
  mode?: 'sync' | 'async'
  pull?: boolean
  /** 终点：端口候选把终点子树里的排在前面 */ to: string
}>()
const emit = defineEmits<{ change: [patch: { type?: RelationType } & RelationModifiers] }>()
const desk = useDesk()
const e = desk.edit

type Kind = 'direct' | 'port' | 'bus' | 'channel' | 'legacy'
const parsed = computed(() => parseVia(props.via))
const kind = ref<Kind>('direct')
const target = ref('')
watch(
  () => props.via,
  () => {
    kind.value = props.via === undefined ? 'direct' : (parsed.value?.kind ?? 'legacy')
    target.value = parsed.value?.target ?? ''
  },
  { immediate: true },
)
const inTarget = (owner?: string) => !!owner && (owner === props.to || owner.startsWith(`${props.to}.`))
const ports = computed(() => [...e.lookup.ports.value].sort((a, b) => Number(inTarget(b.owner)) - Number(inTarget(a.owner)) || a.id.localeCompare(b.id)))
const buses = computed(() => e.lookup.buses.value)
const name = (id: string) => e.nameOf(id) ?? id

const TYPE_OPTIONS = computed(() =>
  INTERACTION_TYPES.map(t => ({
    value: t as RelationType,
    label: RELATION_TYPE_SHORT[t],
    title: `${RELATION_TYPE_LABELS[t]}（${t}）：${RELATION_TYPE_HINTS[t]}`,
    cls: `rel-${t}`,
  })),
)
const KIND_OPTIONS = computed(() => [
  ...(['direct', 'port', 'bus', 'channel'] as const).map(k => ({ value: k as Kind, label: VIA_KIND_LABELS[k], title: VIA_KIND_HINTS[k] })),
  ...(kind.value === 'legacy' ? [{ value: 'legacy' as Kind, label: `旧写法：${props.via}` }] : []),
])
const portOptions = computed(() => ports.value.map(p => ({ value: p.id, label: p.name, title: `${p.id}${p.owner ? ` · ${name(p.owner)}` : ''}` })))
const busOptions = computed(() => buses.value.map(b => ({ value: b, label: name(b), title: b })))

function setKind(k: Kind) {
  kind.value = k
  target.value = k === 'port' ? (ports.value[0]?.id ?? '') : k === 'bus' ? (buses.value[0] ?? '') : ''
  commitVia()
}
function setTarget(v: string) {
  target.value = v
  commitVia()
}
function commitVia() {
  const v = kind.value === 'direct' ? '' : kind.value === 'legacy' ? (props.via ?? '') : target.value.trim() ? `${kind.value}:${target.value.trim()}` : ''
  if (kind.value === 'channel' && !target.value.trim()) return
  if (v !== (props.via ?? '')) emit('change', { via: v })
}
const setType = (t: RelationType) => t !== props.type && emit('change', { type: t })
const asyncable = computed(() => isCallLike(props.type))
</script>

<template>
  <div class="ins kind-fields">
    <div class="field">
      <span class="lab" title="三问定类型：要结果吗？交出去就不管了吗？是连续的数据吗？">类型</span>
      <div class="val">
        <div class="type-row">
          <SegPick :options="TYPE_OPTIONS" :value="type" name="rel-type" label="类型（三问）" rel @pick="setType" />
          <span v-if="type === 'calls'" class="chip warn" title="迁移期的 calls：按三问定为查询或委托，写进草图即确认（X23）">待分类</span>
        </div>
        <span class="hint">{{ RELATION_TYPE_LABELS[type] }}：{{ RELATION_TYPE_HINTS[type] }}</span>
      </div>
    </div>
    <div class="field">
      <span class="lab" title="直接调用、经端口、经事件总线、经通道">机制</span>
      <div class="val">
        <SegPick :options="KIND_OPTIONS" :value="kind" name="rel-via-kind" label="机制" @pick="setKind" />
        <template v-if="kind === 'port'">
          <SegPick :options="portOptions" :value="target || null" name="rel-via-port" label="端口" chips @pick="setTarget" />
          <span class="hint">{{ ports.length ? '本层可用的端口（终点子树里的在前）' : '没有端口：先在模块的「对外接口」里加一个' }}</span>
        </template>
        <template v-else-if="kind === 'bus'">
          <SegPick :options="busOptions" :value="target || null" name="rel-via-bus" label="总线" chips @pick="setTarget" />
          <span v-if="!buses.length" class="hint">没有 role: bus 的模块</span>
        </template>
        <RdText
          v-else-if="kind === 'channel'"
          :value="target"
          :commit="setTarget"
          name="rel-via-channel"
          placeholder="通道名，如 http、hmr、inject"
          label="通道名"
        />
      </div>
    </div>
    <div v-if="asyncable || type === 'streams' || type === 'notifies'" class="field">
      <span class="lab">修饰</span>
      <div class="val">
        <div class="chips">
          <button
            v-if="asyncable"
            type="button"
            class="chip toggle"
            :class="{ on: mode === 'async' }"
            role="switch"
            :aria-checked="mode === 'async'"
            data-name="rel-async"
            @click="emit('change', { mode: mode === 'async' ? '' : 'async' })"
          >
            异步
          </button>
          <span v-else-if="type === 'notifies'" class="hint">通知一律异步</span>
          <button
            v-if="type === 'streams'"
            type="button"
            class="chip toggle"
            :class="{ on: !!pull }"
            role="switch"
            :aria-checked="!!pull"
            data-name="rel-pull"
            @click="emit('change', { pull: !pull })"
          >
            拉取
          </button>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.kind-fields {
  gap: 8px;
}

.type-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
}
</style>
