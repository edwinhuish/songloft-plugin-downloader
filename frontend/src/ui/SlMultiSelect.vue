<script setup>
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import SlIcon from './SlIcon.vue';

// 多选下拉：触发按钮显示已选项摘要，浮层内每项一个复选框。
// 不直接修改 props 数组，选中变化一律 emit 新数组，交给调用方走统一的保存链路。
const props = defineProps({
  modelValue: { type: Array, default: () => [] },
  options: { type: Array, default: () => [] },
  placeholder: { type: String, default: '请选择' },
  ariaLabel: { type: String, default: '' },
});
const emit = defineEmits(['update:modelValue']);

const open = ref(false);
const root = ref(null);

const summary = computed(() =>
  props.modelValue.length ? props.modelValue.join(' / ') : props.placeholder,
);

function toggleOpen() {
  open.value = !open.value;
}

function toggleOption(value) {
  const next = props.modelValue.includes(value)
    ? props.modelValue.filter((item) => item !== value)
    : [...props.modelValue, value];
  emit('update:modelValue', next);
}

function onDocumentClick(event) {
  if (root.value && !root.value.contains(event.target)) open.value = false;
}

onMounted(() => document.addEventListener('click', onDocumentClick));
onBeforeUnmount(() => document.removeEventListener('click', onDocumentClick));
</script>

<template>
  <div ref="root" class="dl-multiselect">
    <button
      type="button"
      class="dl-input dl-multiselect-trigger"
      :class="{ 'dl-multiselect-trigger--open': open }"
      :aria-label="ariaLabel || undefined"
      :aria-expanded="open"
      @click="toggleOpen"
    >
      <span
        class="dl-multiselect-value"
        :class="{ 'dl-multiselect-value--empty': modelValue.length === 0 }"
      >{{ summary }}</span>
      <SlIcon name="chevron" class="dl-multiselect-chevron" />
    </button>
    <div v-if="open" class="dl-multiselect-menu">
      <label
        v-for="option in options"
        :key="option.value"
        class="dl-multiselect-option"
      >
        <input
          type="checkbox"
          :checked="modelValue.includes(option.value)"
          @change="toggleOption(option.value)"
        />
        <span>{{ option.label }}</span>
      </label>
    </div>
  </div>
</template>
