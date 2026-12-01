<script setup lang="ts">
/**
 * 场景的筛选（R4、R4a、R17；LY-4d）：范围（本层相关 / 全部）、类别（主流程 / 全部类别）、模块（LY-33，描述「出现在 n 个场景 ›」带来，可去掉）、发起者。
 * 第二十八轮波 3 I（IA-39，H10）：发起者收在弹层里，写成一组芯片（全部 + 各发起者，单选），与范围、类别同一种控件；模块芯片、范围保留，语义不改。
 * 平铺在画布「场景 ▾」下拉的列表上方；在侧栏「筛选 ▾」弹层里按组竖排、带组名（stacked）。读写同一份 sideFilters。
 */
import { computed } from 'vue'
import { useDesk } from '@/state/inject'
import { useSideFilters } from '../shared/sideFilters'
import { scenarioListing } from './scenarioListing'

defineProps<{ stacked?: boolean }>()
const desk = useDesk()
const { scope, kinds, trigger, module } = useSideFilters()
const listing = computed(() => scenarioListing(desk, { scope: scope.value, kinds: kinds.value, trigger: trigger.value, module: module.value }))
</script>

<template>
  <div class="scenario-filters" :class="{ stacked }">
    <div class="grp">
      <div v-if="stacked" class="fl">范围</div>
      <div class="seg" role="group" aria-label="范围">
        <button :class="{ on: scope === 'level' }" :aria-pressed="scope === 'level'" @click="scope = 'level'">本层相关 {{ listing.related.size }}</button>
        <button :class="{ on: scope === 'all' }" :aria-pressed="scope === 'all'" @click="scope = 'all'">全部 {{ listing.all.length }}</button>
      </div>
    </div>
    <div class="grp">
      <div v-if="stacked" class="fl">类别</div>
      <div class="seg" role="group" aria-label="类别">
        <button :class="{ on: kinds === 'main' }" :aria-pressed="kinds === 'main'" title="只列主流程（kind: main）" @click="kinds = 'main'">
          主流程 {{ listing.mainCount }}
        </button>
        <button :class="{ on: kinds === 'all' }" :aria-pressed="kinds === 'all'" title="含异常处理与维护类流程" @click="kinds = 'all'">
          全部类别 {{ listing.inScope.length }}
        </button>
      </div>
    </div>
    <!-- LY-33：从描述「出现在 n 个场景 ›」带过来的模块筛选，✕ 去掉 -->
    <div v-if="module" class="grp" data-scene-module-filter>
      <div v-if="stacked" class="fl">模块</div>
      <span class="mod"
        >{{ desk.index.value?.modules.get(module)?.name ?? module }} <button class="x" aria-label="去掉模块筛选" @click="module = null">✕</button></span
      >
    </div>
    <div class="grp">
      <div v-if="stacked" class="fl">发起者</div>
      <div class="chips" role="group" aria-label="发起者">
        <button :class="{ on: !trigger }" :aria-pressed="!trigger" @click="trigger = ''">全部</button>
        <button
          v-for="[id, name] in listing.triggers"
          :key="id"
          :class="{ on: trigger === id }"
          :aria-pressed="trigger === id"
          :data-trigger="id"
          @click="trigger = id"
        >
          {{ name }}
        </button>
      </div>
    </div>
  </div>
</template>

<style scoped>
.mod {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: 12px;
}

.mod .x {
  padding: 0 3px;
  border: none;
  background: none;
  color: var(--text-3);
}

.scenario-filters {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  gap: 8px;
}

.scenario-filters.stacked {
  display: grid;
  gap: 10px;
}

.fl {
  margin-bottom: 4px;
  font-size: 11px;
  color: var(--text-3);
}

.seg {
  display: flex;
}

.stacked .seg {
  width: 100%;
}

.stacked .seg button {
  flex: 1 1 0;
  min-width: 0;
}

.seg button {
  font-size: 12px;
  border-radius: 0;
  white-space: nowrap;
}

.seg button:first-child {
  border-radius: 6px 0 0 6px;
}

.seg button:last-child {
  border-radius: 0 6px 6px 0;
  margin-left: -1px;
}

.seg button.on {
  background: var(--accent-soft);
  color: var(--accent);
  border-color: var(--accent);
  position: relative;
}

.chips {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
}

.chips button {
  padding: 1px 9px;
  font-size: 12px;
  border-radius: 999px;
  white-space: nowrap;
}

.chips button.on {
  background: var(--accent-soft);
  color: var(--accent);
  border-color: var(--accent);
}
</style>
