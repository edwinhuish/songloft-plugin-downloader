<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import SlIcon from './SlIcon.vue';

// 自定义下拉：触发按钮 + Teleport 到 body 的浮层。
// 用 Teleport 是为了不被设置卡片的 overflow:hidden 或列表滚动容器裁切。
const props = defineProps({
  modelValue: { type: String, default: '' },
  options: { type: Array, default: () => [] },
  placeholder: { type: String, default: '全部' },
  ariaLabel: { type: String, default: '' },
  disabled: { type: Boolean, default: false },
  /** 选项较多时显示搜索框；默认超过 12 项自动开启。 */
  searchable: { type: Boolean, default: false },
});
const emit = defineEmits(['update:modelValue']);

const open = ref(false);
const query = ref('');
const activeIndex = ref(0);
const triggerRef = ref(null);
const menuRef = ref(null);
const searchRef = ref(null);
const menuStyle = ref({});

const allOptions = computed(() => [
  { value: '', label: props.placeholder },
  ...props.options.filter((option) => String(option.value) !== ''),
]);

const showSearch = computed(() => props.searchable || props.options.length > 12);

const filteredOptions = computed(() => {
  const keyword = query.value.trim().toLowerCase();
  if (!keyword) return allOptions.value;
  return allOptions.value.filter((option) =>
    String(option.label || '').toLowerCase().indexOf(keyword) >= 0,
  );
});

const selectedOption = computed(() =>
  allOptions.value.find((option) => String(option.value) === String(props.modelValue)),
);

const displayLabel = computed(() =>
  props.modelValue && selectedOption.value ? selectedOption.value.label : props.placeholder,
);

watch(query, () => {
  activeIndex.value = 0;
});

function updatePosition() {
  const trigger = triggerRef.value;
  if (!trigger) return;
  // 有 data-select-anchor 时按整个控件（含左侧图标）对齐，否则按触发按钮对齐。
  const anchor = trigger.closest('[data-select-anchor]') || trigger;
  const rect = anchor.getBoundingClientRect();
  const viewportWidth = window.innerWidth;
  let width = Math.max(160, rect.width);
  width = Math.min(width, viewportWidth - 16);
  // 优先左边缘对齐；右侧放不下时改为右边缘对齐，保证总有一边与触发器对齐。
  let left = rect.left + width > viewportWidth - 8 ? rect.right - width : rect.left;
  left = Math.max(8, Math.min(left, viewportWidth - width - 8));
  let top = rect.bottom + 4;
  let maxHeight = Math.min(280, window.innerHeight - top - 8);
  if (maxHeight < 120 && rect.top > 160) {
    maxHeight = Math.min(280, rect.top - 12);
    top = rect.top - maxHeight - 4;
  }
  menuStyle.value = {
    top: `${Math.max(8, top)}px`,
    left: `${left}px`,
    width: `${width}px`,
    maxHeight: `${Math.max(120, maxHeight)}px`,
  };
}

function resetActive() {
  const index = filteredOptions.value.findIndex(
    (option) => String(option.value) === String(props.modelValue),
  );
  activeIndex.value = index >= 0 ? index : 0;
}

/** 只滚动浮层自身，避免 scrollIntoView 连带滚动页面并触发外部滚动关闭。 */
function scrollOptionIntoView(selector) {
  const menu = menuRef.value;
  if (!menu) return;
  const target = menu.querySelector(selector);
  if (!target) return;
  const top = target.offsetTop;
  const bottom = top + target.offsetHeight;
  if (top < menu.scrollTop) menu.scrollTop = top;
  else if (bottom > menu.scrollTop + menu.clientHeight) {
    menu.scrollTop = bottom - menu.clientHeight;
  }
}

async function openMenu() {
  if (props.disabled) return;
  open.value = true;
  query.value = '';
  resetActive();
  await nextTick();
  updatePosition();
  if (showSearch.value && searchRef.value) searchRef.value.focus();
  scrollOptionIntoView('.is-selected');
}

function closeMenu() {
  open.value = false;
}

function toggleMenu() {
  if (open.value) closeMenu();
  else openMenu();
}

function choose(option) {
  if (!option) return;
  emit('update:modelValue', option.value);
  closeMenu();
  if (triggerRef.value) triggerRef.value.focus();
}

function moveActive(delta) {
  const total = filteredOptions.value.length;
  if (!total) return;
  activeIndex.value = (activeIndex.value + delta + total) % total;
  scrollOptionIntoView('.is-active');
}

function onKeydown(event) {
  if (!open.value) {
    if (['ArrowDown', 'ArrowUp', 'Enter', ' ', 'Spacebar'].indexOf(event.key) >= 0) {
      event.preventDefault();
      openMenu();
    }
    return;
  }
  if (event.key === 'ArrowDown') {
    event.preventDefault();
    moveActive(1);
  } else if (event.key === 'ArrowUp') {
    event.preventDefault();
    moveActive(-1);
  } else if (event.key === 'Enter') {
    event.preventDefault();
    choose(filteredOptions.value[activeIndex.value]);
  } else if (event.key === 'Escape' || event.key === 'Tab') {
    closeMenu();
  }
}

function onDocumentPointerDown(event) {
  if (!open.value) return;
  if (triggerRef.value && triggerRef.value.contains(event.target)) return;
  if (menuRef.value && menuRef.value.contains(event.target)) return;
  closeMenu();
}

function onWindowScroll(event) {
  if (!open.value) return;
  if (menuRef.value && menuRef.value.contains(event.target)) return;
  closeMenu();
}

function onWindowResize() {
  if (open.value) updatePosition();
}

onMounted(() => {
  document.addEventListener('pointerdown', onDocumentPointerDown);
  window.addEventListener('scroll', onWindowScroll, true);
  window.addEventListener('resize', onWindowResize);
});

onBeforeUnmount(() => {
  document.removeEventListener('pointerdown', onDocumentPointerDown);
  window.removeEventListener('scroll', onWindowScroll, true);
  window.removeEventListener('resize', onWindowResize);
});
</script>

<template>
  <div class="dl-selectbox">
    <button
      ref="triggerRef"
      type="button"
      class="dl-select-trigger"
      :class="{ 'is-open': open, 'is-placeholder': !modelValue }"
      :disabled="disabled"
      :aria-label="ariaLabel || placeholder"
      aria-haspopup="listbox"
      :aria-expanded="open"
      @click.stop="toggleMenu"
      @keydown="onKeydown"
    >
      <span class="dl-select-value">{{ displayLabel }}</span>
      <SlIcon name="chevron" class="dl-select-chevron" />
    </button>

    <Teleport to="body">
      <div
        v-if="open"
        ref="menuRef"
        class="dl-select-menu"
        :style="menuStyle"
        role="listbox"
        :aria-label="ariaLabel || placeholder"
        @click.stop
      >
        <div v-if="showSearch" class="dl-select-search">
          <SlIcon name="search" />
          <input
            ref="searchRef"
            v-model="query"
            type="text"
            placeholder="搜索选项…"
            aria-label="搜索选项"
            @keydown="onKeydown"
          />
        </div>
        <button
          v-for="(option, index) in filteredOptions"
          :key="option.value || '__empty'"
          type="button"
          class="dl-select-option"
          :class="{ 'is-active': index === activeIndex, 'is-selected': String(option.value) === String(modelValue) }"
          role="option"
          :aria-selected="String(option.value) === String(modelValue)"
          @mouseenter="activeIndex = index"
          @click="choose(option)"
        >
          <span class="dl-select-option-label">{{ option.label }}</span>
          <SlIcon v-if="String(option.value) === String(modelValue)" name="check" />
        </button>
        <div v-if="!filteredOptions.length" class="dl-select-empty">没有匹配项</div>
      </div>
    </Teleport>
  </div>
</template>
