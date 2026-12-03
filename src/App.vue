<script setup lang="ts">
import { RouterView } from 'vue-router'
import ServerBanner from './components/ServerBanner.vue'
import { taskQuery } from './state/useDeskState'

/** TV-11（联调 48 A-2）：任务视角的全部参数进 key——只改 hash 参数（如加 sketchFile）也重新解析深链 */
const taskKey = (query: Record<string, unknown>) => JSON.stringify(taskQuery(query))
</script>

<template>
  <!-- 切换项目或版本时重建视图，每个项目的每个版本一份独立状态；版本含持久草图版本（intent，ADR-0024）；
       任务视角（TV-1、TV-11）按任务号与全部任务参数各一份（换了提交即换了事实，换了约定草图即换了约定） -->
  <RouterView v-slot="{ Component, route }">
    <component
      :is="Component"
      :key="
        [
          route.params.project ?? 'home',
          route.params.design,
          route.params.revision,
          route.params.commit,
          route.params.base,
          route.params.intent,
          route.params.task,
          route.params.task ? taskKey(route.query) : '',
        ].join('|')
      "
    />
  </RouterView>
  <!-- DL-95：连不上服务时的全局横条（首页与项目视图都有） -->
  <ServerBanner />
</template>
