<script setup>
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import SlIcon from '../ui/SlIcon.vue';
import { SORT_OPTIONS } from '../store.js';

const props = defineProps({
  value: { type: String, default: 'added_at:desc' },
});
const emit = defineEmits(['change']);

const open = ref(false);
const root = ref(null);
const currentLabel = computed(() => {
  const found = SORT_OPTIONS.find((item) => item.value === props.value);
  return found ? found.label : SORT_OPTIONS[0].label;
});

function onDocumentClick(event) {
  if (root.value && !root.value.contains(event.target)) open.value = false;
}

function choose(option) {
  open.value = false;
  emit('change', option.value);
}

onMounted(() => document.addEventListener('click', onDocumentClick));
onBeforeUnmount(() => document.removeEventListener('click', onDocumentClick));
</script>

<template>
  <div ref="root" class="dl-sort">
    <button
      type="button"
      class="dl-sort-trigger"
      :aria-label="`排序：${currentLabel}`"
      @click.stop="open = !open"
    >
      <SlIcon name="sort" />
      <span>{{ currentLabel }}</span>
    </button>
    <div v-if="open" class="dl-sort-menu">
      <button
        v-for="option in SORT_OPTIONS"
        :key="option.value"
        type="button"
        class="dl-sort-option"
        :class="{ 'is-active': option.value === value }"
        @click="choose(option)"
      >
        <span>{{ option.label }}</span>
        <SlIcon v-if="option.value === value" name="check" />
      </button>
    </div>
  </div>
</template>
