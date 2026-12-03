<script setup>
import { computed } from 'vue';

// 图标：语义名 → Material Symbols ligature。
// 字体由宿主提供，尺寸/颜色由 CSS 控制。
const MAP = {
  settings: 'settings',
  refresh: 'refresh',
  download: 'download',
  selectAll: 'select_all',
  empty: 'cloud_off',
  chevron: 'expand_more',
  back: 'arrow_back',
  error: 'error_outline',
  drag: 'drag_indicator',
  cloud: 'cloud',
  music: 'music_note',
  search: 'search',
  close: 'close',
  sort: 'swap_vert',
  tasks: 'pending_actions',
  playlist: 'queue_music',
  artist: 'person_outline',
  album: 'album',
  cancel: 'cancel',
  delete: 'delete_outline',
  clearAll: 'delete_sweep',
  check: 'check_circle_outline',
  running: 'refresh',
  add: 'add',
  info: 'info',
  filter: 'filter_list',
  folder: 'folder_open',
  clock: 'schedule',
  chevronRight: 'chevron_right',
};

const props = defineProps({
  name: { type: String, required: true },
});

const glyph = computed(() => MAP[props.name] || 'help');
</script>

<template>
  <span class="material-symbols-outlined dl-icon" aria-hidden="true">{{ glyph }}</span>
</template>
