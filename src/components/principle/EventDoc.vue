<script setup lang="ts">
/**
 * 视图区「改了什么」（IA-90，高保真 ⑤b；M7、N3、E3）：主语是一次设计（履历事件）——同一事件的地图改动与结论改动。
 * 地图上和对比基线同一种画法（desk.principles.mapDiff：增 / 改用填充色，删除留淡影 +「删」）；Esc 或 ✕ 回到全部原则。
 */
import { computed } from 'vue'
import { useRouter } from 'vue-router'
import { useDesk } from '@/state/inject'
import { requestSidePage } from '../shared/navTab'
import { baseBefore } from '@/state/desk/browse/principles'
import { principleSubject } from './subject'
import './principle.css'

const desk = useDesk()
const router = useRouter()
const P = desk.principles
const id = computed(() => (desk.subject.value?.kind === 'design' ? desk.subject.value.id : ''))
const ev = computed(() => P.eventOf(id.value))
const sub = computed(() => principleSubject(P, desk.subject.value)?.sub ?? '')
const name = (m: string) => desk.index.value?.modules.get(m)?.name ?? m.split('.').pop() ?? m
const OPS = { add: ['新增', 'g'], revise: ['修订', 'w'], supersede: ['取代', ''], retire: ['退役', ''] } as const
const lineOf = (c: { conclusion: string; op: keyof typeof OPS; from?: number; to?: number }) => {
  const n = P.nameOf(c.conclusion)
  if (c.op === 'supersede') return `「${n}」被接替，不再有效`
  if (c.op === 'revise') {
    const now = P.conclusionById.value.get(c.conclusion)
    return `「${n}」出第 ${c.to ?? '?'} 版${now && c.to === now.version ? `：${now.text}` : ''}`
  }
  return n
}
const design = computed(() => desk.versions.designs.value.find(d => d.id === id.value) ?? null)
function openDesign() {
  const d = design.value
  if (!d) return
  requestSidePage('design')
  const revision = !d.sketch && d.revisions.length ? d.revisions[d.revisions.length - 1].id : 'sketch'
  void router.push({ name: 'design', params: { project: desk.project!, design: d.id, revision } })
}
const compareHere = () => ev.value && desk.setCompare(baseBefore(ev.value.at))
</script>

<template>
  <div class="pp body event-doc" data-testid="event-doc">
    <p v-if="sub" class="subt">{{ sub }}</p>
    <p v-if="!ev" class="empty">找不到这次设计的履历</p>
    <template v-else>
      <div v-if="ev.map" class="sec">
        <h4>地图（左侧已标出）</h4>
        <div v-if="ev.map.added.length" class="li">
          <span class="k"><span class="tg g">新增</span></span
          ><span>{{ ev.map.added.map(name).join(' · ') }}</span>
        </div>
        <div v-if="ev.map.changed.length" class="li">
          <span class="k"><span class="tg w">修改</span></span
          ><span>{{ ev.map.changed.map(name).join(' · ') }}</span>
        </div>
        <div v-if="ev.map.removed.length" class="li">
          <span class="k"><span class="tg">删除</span></span
          ><span>{{ ev.map.removed.map(name).join(' · ') }}</span>
        </div>
      </div>
      <div class="sec">
        <h4>结论</h4>
        <div v-for="c in ev.changes" :key="c.conclusion + c.op" class="li">
          <span class="k"
            ><span class="tg" :class="OPS[c.op][1]">{{ OPS[c.op][0] }}</span></span
          >
          <button class="link" style="text-align: left; color: var(--text); font-size: 12px" @click="desk.select({ kind: 'conclusion', id: c.conclusion })">
            {{ lineOf(c) }}
          </button>
        </div>
      </div>
      <div class="row" style="gap: 16px">
        <button v-if="design" class="link" data-testid="event-open-design" @click="openDesign">打开设计 ›</button>
        <button class="link" data-testid="event-compare" @click="compareHere">和这时比 ›</button>
      </div>
    </template>
  </div>
</template>
