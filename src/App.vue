<script setup lang="ts">
import { RouterView } from 'vue-router'
import ServerBanner from './components/ServerBanner.vue'
</script>

<template>
  <!-- 切换项目或版本时重建视图，每个项目的每个版本一份独立状态；版本含持久草图版本（intent，ADR-0024） -->
  <RouterView v-slot="{ Component, route }">
    <component
      :is="Component"
      :key="[route.params.project ?? 'home', route.params.design, route.params.revision, route.params.commit, route.params.base, route.params.intent].join('|')"
    />
  </RouterView>
  <!-- DL-95：连不上服务时的全局横条（首页与项目视图都有） -->
  <ServerBanner />
</template>
