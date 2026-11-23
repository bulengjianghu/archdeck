<script setup lang="ts">
/**
 * 模块的面板（第二十二轮 LY-13；第二十七轮 ADR-0093 改写）：「描述」只留四块（ModuleDescribe）与设计说明，
 * 顶部的「图解 › 讨论 › 进入 ⌄ 在此设计」去掉（「在此设计」在画布右键菜单）；「核对」是一张卡（ModuleCheck → ScopeCheckCard）。
 * 单独挂面板时（单测、旧入口）保留头部徽标。换选中时面板整体重建。
 */
import { computed, ref } from 'vue'
import { usePanelPart } from '../shared/panelPart'
import { useDesk } from '@/state/inject'
import { stratumKey } from '@/model'
import ChangeBadge from './ChangeBadge.vue'
import DesignNote from './DesignNote.vue'
import ModuleCheck from './ModuleCheck.vue'
import ModuleDescribe from './ModuleDescribe.vue'
import NameActions from './NameActions.vue'
import { usePanelJump } from './panelNotices'

const props = defineProps<{ id: string }>()
const desk = useDesk()
/** LY-13、LY-7：哪一部分（描述 / 核对 / 单独挂） */
const pp = usePanelPart()
const idx = computed(() => desk.index.value!)
const m = computed(() => idx.value.modules.get(props.id)!)
// ADR-0052：单成员层的成员就是层（根的四层）
const stratum = computed(() => idx.value.stratumOf.get(props.id) ?? null)
const isLayer = computed(() => stratum.value?.members.length === 1)
const pickStratum = () => stratum.value && desk.select({ kind: 'stratum', id: stratumKey(idx.value, stratum.value) })
const STATUS: Record<string, string> = { current: '现状', target: '目标态', deprecated: '已废弃' }

// ── 头部徽标槽位表（V15a）：ID → 类别 → 状态 → 核心 → 标签 → 变更；标签静息态至多 2 个，其余收「+N」 ──
const TAG_CAP = 2
const tagsOpen = ref(false)
const tags = computed(() => m.value.tags ?? [])
const tagsShown = computed(() => (tagsOpen.value ? tags.value : tags.value.slice(0, TAG_CAP)))
const tagsHidden = computed(() => tags.value.length - tagsShown.value.length)

// 核对卡的异常条目单击跳到清单（展开并滚动到位，V15b）
const root = ref<HTMLElement | null>(null)
usePanelJump(root)
</script>

<template>
  <div v-if="m" ref="root" class="module-panel">
    <!-- 单独挂面板（pp.name，单测、旧入口）时保留头部；描述、核对里名称与 ID 在主语条（LY-13b） -->
    <header v-if="pp.name" class="head id-card" data-sec="head">
      <h2 v-if="pp.name">{{ m.name }}<NameActions :module="m.id" place="id-card" /></h2>
      <div class="badges">
        <code v-if="pp.name">{{ m.id }}</code>
        <span v-if="isLayer" class="badge">层</span>
        <span v-else-if="m.kind" class="badge">{{ m.kind }}</span>
        <button v-if="stratum && !isLayer" class="badge link" data-testid="module-stratum" @click="pickStratum">层 · {{ stratum.name }}</button>
        <span v-if="m.status && m.status !== 'current'" class="badge warn">{{ STATUS[m.status] }}</span>
        <span v-if="m.role === 'core'" class="badge accent">核心</span>
        <span v-for="t in tagsShown" :key="t" class="badge">{{ t }}</span>
        <button
          v-if="tagsHidden > 0 || tagsOpen"
          class="badge badge-more"
          :title="tagsOpen ? undefined : tags.slice(TAG_CAP).join('、')"
          :aria-expanded="tagsOpen"
          @click="tagsOpen = !tagsOpen"
        >
          {{ tagsOpen ? '收起' : `+${tagsHidden}` }}
        </button>
        <ChangeBadge entity="module" :id="m.id" detail />
      </div>
    </header>
    <!-- PC-14–PC-18（ADR-0093）：描述只留四块——做什么 / 怎么分 / 守住什么 / 在别处看 -->
    <ModuleDescribe v-if="pp.part !== 'check'" :id="m.id" />
    <DesignNote v-if="pp.part !== 'check'" :text="m.designNote" />
    <!-- CD-6（ADR-0093）：核对一张卡，范围是这个模块和它的子树 -->
    <ModuleCheck v-if="pp.part !== 'description'" :id="m.id" />
  </div>
</template>

<style scoped>
.badge-more {
  font: inherit;
  font-size: 11px;
  cursor: pointer;
}
</style>
