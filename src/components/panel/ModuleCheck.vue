<script setup lang="ts">
/**
 * 模块的核对卡（PC-6–PC-8，V15b、V15c；CD-6–CD-9 起只有一张卡）：核对行由 moduleCheckRowsOf 定状态与结论，交给 ScopeCheckCard 排成
 * 卡头结论、待确认 / 待修 / 提示与「证据与清单」折叠；下面的插槽是证据节，折叠带计数、计数为 0 不出现。清单与计数全部来自现有派生，不新算。
 * 第二十八轮 IA-21：证据节只留与核对直接相关的；代码与文档引用、相关决策只在视图区「+」里（一份清单）。
 * 画布单击本模块的表面元素（C9）时展开核对卡，让「表面元素」清单去定位。
 */
import { computed, ref, watch } from 'vue'
import { useDesk } from '@/state/inject'
import Markdown from './Markdown.vue'
import Section from './Section.vue'
import ScopeCheckCard from './ScopeCheckCard.vue'
import RelationRow from './RelationRow.vue'
import DataStructureItem from './DataStructureItem.vue'
import ModuleSource from './ModuleSource.vue'
import ModuleSplit from './ModuleSplit.vue'
import ModuleGovernance from './ModuleGovernance.vue'
import ModuleEvolution from './ModuleEvolution.vue'
import ModulePorts from './ModulePorts.vue'
import ModuleKnowledge from './ModuleKnowledge.vue'
import ModuleStructure from './ModuleStructure.vue'
import ModuleSurface from './ModuleSurface.vue'
import ReviewSection from './ReviewSection.vue'
import { moduleCheckRowsOf } from './checkRows'
import { useSurfaceFocus } from './surfaceFocus'
import { BASIS_CHANGE_TEXT } from '../shared/explainerText'

const props = defineProps<{ id: string }>()
const desk = useDesk()
const idx = computed(() => desk.index.value!)
const m = computed(() => idx.value.modules.get(props.id)!)
const rows = computed(() => moduleCheckRowsOf(desk, props.id))
const crossing = computed(() => desk.facts.collaborations(props.id).flatMap(c => c.relations))
/** EX-7：本模块图解的依据状态（没有图解为 null） */
const explainer = computed(() => desk.explainers.status(props.id))
/** 确认行：徽标（已确认 / 需复核 / 未确认）只在范围内或已有记录时出现（ReviewSection 同口径） */

// C9：画布单击本模块的表面元素时展开核对卡（「表面元素」清单收到后自己展开并定位）
const focus = useSurfaceFocus()
const force = ref(0)
watch(
  focus,
  f => {
    if (f?.module === props.id) force.value++
  },
  { immediate: true },
)

const refsCount = computed(() => (m.value.codeRefs?.length ?? 0) + (m.value.docRefs?.length ?? 0))
const hasAdrs = computed(() => desk.files.adrsOf(props.id).length > 0)
</script>

<template>
  <ScopeCheckCard :scope="id" :rows="rows" :force="force">
    <Section v-if="crossing.length" title="交互证据" fold :count="crossing.length" data-sec="evidence.relations">
      <ul class="plain">
        <RelationRow v-for="r in crossing" :key="r" :id="r" />
      </ul>
    </Section>
    <div data-sec="evidence.source"><ModuleSource :id="id" /></div>
    <ModuleEvolution :id="id" data-sec="evidence.evolution" />
    <!-- 27 U（ADR-0087）：影响面查询三态都可设（主张态按交互、对照 / 事实态按依赖），「结构」一节三态都给 -->
    <!-- CV-8（ADR-0096 能力去向）：表面在核对证据节，有代码事实就能打开，不再只限只看依赖 -->
    <ModuleStructure v-if="!desk.playing.value" :id="id" fold data-sec="boundary.structure" />
    <ModuleSurface v-if="!desk.lensAvailable.value.fact && !desk.playing.value" :id="id" fold data-sec="boundary.surface" />
    <ModulePorts :id="id" fold data-sec="boundary.ports" />
    <ModuleGovernance :id="id" fold data-sec="evidence.governance" />
    <ModuleSplit :id="id" fold data-sec="evidence.split" />
    <ModuleKnowledge :id="id" fold data-sec="evidence.knowledge" />
    <Section v-if="m.principle" title="实现原理" fold data-sec="evidence.principle"><Markdown :text="m.principle" /></Section>
    <Section v-if="m.dataStructures?.length" title="核心数据结构" fold :count="m.dataStructures.length" data-sec="evidence.data">
      <DataStructureItem v-for="x in m.dataStructures" :key="x" :id="x" :open="m.dataStructures.length <= 2" />
    </Section>
    <!-- IA-21（N8）：文档清单（源代码、设计说明、ADR、上级决策）只在视图区「+」里维护一份；这里不再另列 -->
    <p v-if="refsCount || hasAdrs" class="docs-hint muted" data-testid="check-docs-hint">代码与文档引用、相关决策在视图区右上「+」里</p>
    <div data-sec="review.diff">
      <ReviewSection :id="id" part="diff" fold />
    </div>
    <Section v-if="explainer?.changes.length" title="图解依据的改动" fold :count="explainer.changes.length" data-sec="review.explainer">
      <ul class="plain">
        <li v-for="c in explainer.changes" :key="c.key" class="basis">
          <span class="kind">{{ BASIS_CHANGE_TEXT[c.kind] }}</span> {{ c.label }}
        </li>
      </ul>
    </Section>
  </ScopeCheckCard>
</template>

<style scoped>
.basis {
  padding: 2px 0;
  font-size: 12.5px;
}

.basis .kind {
  display: inline-block;
  min-width: 1.4em;
  color: var(--warning);
}

.docs-hint {
  margin: 4px 0 0;
  font-size: 12px;
}
</style>
