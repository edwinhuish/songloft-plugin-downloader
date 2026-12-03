<script setup>
import { computed, watch } from 'vue';
import SlButton from '../ui/SlButton.vue';
import {
  state,
  selected,
  allMatchingSelected,
  ensureMatchingSongs,
  selectAllMatching,
  clearSelection,
  startDownload,
} from '../store.js';

const count = computed(() => selected.value.size);
const selectAllLabel = computed(() => {
  if (state.allMatchingCount > 0) return `全选 ${state.allMatchingCount} 首`;
  return state.matchingLoading ? '统计中…' : '全选全部';
});

watch(
  count,
  (value) => {
    if (value > 0) ensureMatchingSongs();
  },
  { immediate: true },
);
</script>

<template>
  <Teleport to="body">
    <div v-if="count" class="dl-selection-bar" role="region" aria-label="已选歌曲操作">
      <div class="dl-selection-summary">
        <span class="dl-selection-count">已选 {{ count }} 首</span>
        <span v-if="state.allMatchingCount" class="dl-selection-total">
          / 共 {{ state.allMatchingCount }} 首
        </span>
      </div>

      <div class="dl-selection-actions">
        <button
          v-if="!allMatchingSelected"
          type="button"
          class="dl-selection-all"
          title="包含尚未加载的分页"
          :disabled="state.matchingLoading"
          @click="selectAllMatching"
        >
          {{ selectAllLabel }}
        </button>
        <button v-else type="button" class="dl-selection-all" @click="clearSelection">
          取消全选
        </button>
        <SlButton
          variant="filled"
          icon="download"
          :label="`下载 ${count}`"
          @click="startDownload"
        />
      </div>
    </div>
  </Teleport>
</template>
