<script setup>
import SlIcon from '../ui/SlIcon.vue';

// 分组标题：图标 + 标题 + 一行说明，右侧插槽保留给操作入口。
defineProps({
  title: { type: String, required: true },
  detail: { type: String, default: '' },
  icon: { type: String, default: '' },
});
</script>

<template>
  <div class="dl-section-head">
    <span v-if="icon" class="dl-section-icon"><SlIcon :name="icon" /></span>
    <div class="dl-section-copy">
      <span class="section-title">{{ title }}</span>
      <span v-if="detail" class="dl-section-detail">{{ detail }}</span>
    </div>
    <slot />
  </div>
</template>
