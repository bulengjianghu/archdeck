<script setup lang="ts">
/**
 * 草图检视器 · 关系（present.panel.sketch，F-42、X23；第二十四轮 R7 按线族骨架重排，X40–X44、ADR-0071）。
 * 身份卡：大字「起点 → 终点」，箭头取类型色；ID 小字（前缀灰显）；徽标给两端的完整 ID 与变更；待重连、待分类贴在身份卡下（警示色芯片）；
 * 动作：选中起点、选中终点、删除关系。分组卡：交互（类型、机制、修饰）→ 说明（一句「谁调谁做什么」）→ 经由接口（终点提供的接口，单选芯片组）。
 * 改动一步；改成同对同类型重复时模型层拒绝，原因贴在字段下。
 */
import { computed, reactive } from 'vue'
import type { RelationDef, RelationModifiers, RelationType } from '@/model'
import { useDesk } from '@/state/inject'
import { RELATION_TYPE_LABELS, VIA_KIND_LABELS } from '../../shared/labels'
import { requestSketch } from '../actions'
import RelationKindFields from './RelationKindFields.vue'
import InsGroup from './ins/InsGroup.vue'
import RdText from './ins/RdText.vue'
import SegPick from './ins/SegPick.vue'
import { changeBadge } from './ins/badges'

const props = defineProps<{ relation: RelationDef }>()
defineEmits<{ note: [text: string] }>()
const desk = useDesk()
const e = desk.edit
const r = computed(() => props.relation)
const name = (id: string) => e.nameOf(id) ?? id
const errs = reactive<Record<string, string>>({})
function report(field: string, x: { ok: boolean; reason?: string }) {
  errs[field] = x.ok ? '' : (x.reason ?? '')
  return x.ok
}
const prefix = computed(() => r.value.id.slice(0, r.value.id.indexOf('.') + 1))
const onKind = (patch: { type?: RelationType } & RelationModifiers) => report('kind', e.edit({ op: 'updateRelation', id: r.value.id, patch }))
const commitDesc = (v: string) => report('desc', e.edit({ op: 'updateRelation', id: r.value.id, patch: { description: v } }))
/** 终点提供的接口：本张里的与当前版本里的 */
const targetIfaces = computed(() => {
  const own = e.lookup.interfaces(r.value.to).map(x => x.id)
  const cur = [...(e.currentIndex.value?.interfaces.values() ?? [])].filter(x => x.owner === r.value.to).map(x => x.id)
  return [...new Set([...own, ...cur, ...(r.value.interface ? [r.value.interface] : [])])]
})
const ifaceOptions = computed(() => [{ value: '', label: '不经由接口' }, ...targetIfaces.value.map(x => ({ value: x, label: x }))])
const setIf = (v: string) => v !== (r.value.interface ?? '') && report('iface', e.edit({ op: 'updateRelation', id: r.value.id, patch: { interface: v } }))
const pending = computed(() => e.pending.value.includes(r.value.id))
const change = computed(() => changeBadge(e, 'relation', r.value.id))
const kindSummary = computed(() => {
  const via = r.value.via?.split(':')[0] as keyof typeof VIA_KIND_LABELS | undefined
  return [
    RELATION_TYPE_LABELS[r.value.type as RelationType] ?? r.value.type,
    via ? (VIA_KIND_LABELS[via] ?? via) : '直接',
    r.value.mode === 'async' ? '异步' : r.value.type === 'notifies' ? '' : '同步',
    r.value.pull ? '拉取' : '',
  ]
    .filter(Boolean)
    .join(' · ')
})
const pick = (id: string) => desk.select({ kind: 'module', id })
</script>

<template>
  <div class="ins" data-testid="sketch-relation-form">
    <div class="ins-card ins-id" :class="`rel-${r.type}`">
      <div class="ins-ends" data-testid="relation-ends">
        <span>{{ name(r.from) }}</span
        ><span class="arrow">→</span><span>{{ name(r.to) }}</span>
      </div>
      <span class="idline"
        ><span class="pre">{{ prefix }}</span
        >{{ r.id.slice(prefix.length) }}</span
      >
      <div class="badges">
        <span v-if="change" class="chip" :class="change.kind === 'added' ? 'ok' : 'warn'" :title="`相对当前版本：${change.title}`">{{ change.text }}</span>
        <span class="chip" title="起点"
          ><code>{{ r.from }}</code></span
        >
        <span class="chip" title="终点"
          ><code>{{ r.to }}</code></span
        >
        <span v-if="pending" class="chip warn" data-testid="relation-pending" title="一端已不在本层：重连或删除">待重连</span>
        <span v-if="r.type === 'calls'" class="chip warn" data-testid="unclassified" title="按三问定为查询或委托，写进草图即确认（X23，只提示）">待分类</span>
      </div>
      <div class="acts">
        <button type="button" class="btn" @click="pick(r.from)">选中起点</button>
        <button type="button" class="btn" @click="pick(r.to)">选中终点</button>
        <button type="button" class="btn danger" @click="requestSketch({ kind: 'remove', ids: [r.id] })">删除关系</button>
      </div>
    </div>

    <InsGroup title="交互" group="kind" :summary="kindSummary">
      <RelationKindFields :type="r.type as RelationType" :via="r.via" :mode="r.mode" :pull="r.pull" :to="r.to" @change="onKind" />
      <span v-if="errs.kind" class="ferr">{{ errs.kind }}</span>
    </InsGroup>

    <InsGroup title="说明" group="desc" :summary="r.description ? '' : '未填'">
      <RdText
        :value="r.description ?? ''"
        :commit="commitDesc"
        name="relation-description"
        multiline
        label="说明"
        placeholder="谁调谁做什么，一句话"
        :error="errs.desc"
      />
      <span v-if="errs.desc" class="ferr">{{ errs.desc }}</span>
      <span class="hint">选中后可拖动画布上的标签调整位置</span>
    </InsGroup>

    <InsGroup title="经由接口" group="iface" :summary="r.interface ?? '不经由'">
      <SegPick :options="ifaceOptions" :value="r.interface ?? ''" name="relation-interface" label="经由接口" chips @pick="setIf" />
      <span class="hint">终点「{{ name(r.to) }}」提供的接口（本张里的与当前版本里的）</span>
      <span v-if="errs.iface" class="ferr">{{ errs.iface }}</span>
    </InsGroup>
  </div>
</template>
