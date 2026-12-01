<script setup>
import { ref } from 'vue';

// 纵向滚动列表容器。root 暴露给无限滚动哨兵作为 IntersectionObserver 的 root。
const root = ref(null);
defineExpose({ root });
</script>

<template>
  <div ref="root" class="dl-listview">
    <slot />
    <div v-if="$slots.footer" class="dl-list-footer">
      <slot name="footer" />
    </div>
  </div>
</template>
