<script setup>
import { computed } from 'vue';
import SlButton from '../ui/SlButton.vue';
import { state, refresh, goSettings, openTasks } from '../store.js';

// 顶栏动作区（对齐客户端曲库/歌单详情页：操作收进顶栏，不再单占一行工具栏）。
//
// ── 双落点 ────────────────────────────────────────────────────────────────
// 这一组按钮在 tab/browser 模式落在自绘页头（AppBar 右侧插槽），fullscreen 模式
// 宿主已自绘 AppBar（显示插件名）、插件不画页头，于是整组落到一条右对齐的动作行
// （.dl-action-row）。挂载位置由 MainPage 按 mode 决定，两处是同一组按钮。
//
// 下载入口已移到多选底部悬浮栏，顶栏只保留刷新、任务与设置。
//
// 任务按钮上的角标显示进行中（排队 + 下载中）任务数量。
const activeCount = computed(() =>
  state.tasks.filter((task) => task.status === 'running' || task.status === 'queued').length,
);

// 组件多根（fragment）：这些按钮直接作为页头/动作行 flex 容器的子项排布。
// 图标按钮是 .dl-btn-icon（inline-block 安全）。
</script>

<template>
  <SlButton icon-only icon="refresh" label="刷新" @click="refresh" />
  <span class="dl-action-with-badge">
    <SlButton icon-only icon="tasks" label="任务队列" @click="openTasks" />
    <span v-if="activeCount" class="dl-action-badge">{{ activeCount }}</span>
  </span>
  <SlButton icon-only icon="settings" label="下载设置" @click="goSettings" />
</template>
