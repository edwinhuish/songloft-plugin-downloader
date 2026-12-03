<script setup>
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import SlIcon from '../ui/SlIcon.vue';

// 单一搜索框：防抖触发全库搜索，同时从 facets 里给出歌单/歌手/专辑建议。
const props = defineProps({
  modelValue: { type: String, default: '' },
  playlists: { type: Array, default: () => [] },
  artists: { type: Array, default: () => [] },
  albums: { type: Array, default: () => [] },
});
const emit = defineEmits(['search', 'pick']);

const input = ref(props.modelValue);
const open = ref(false);
let timer = null;

watch(() => props.modelValue, (value) => {
  if (value !== input.value) input.value = value;
});

function scheduleSearch() {
  if (timer) clearTimeout(timer);
  timer = setTimeout(() => {
    timer = null;
    emit('search', input.value);
  }, 300);
}

function onInput(event) {
  input.value = event.target.value;
  open.value = true;
  scheduleSearch();
}

function commit() {
  if (timer) {
    clearTimeout(timer);
    timer = null;
  }
  emit('search', input.value);
  open.value = false;
}

function clear() {
  input.value = '';
  commit();
}

function onBlur() {
  setTimeout(() => {
    open.value = false;
  }, 120);
}

const suggestions = computed(() => {
  const q = input.value.trim().toLowerCase();
  if (!q) return [];
  const out = [];
  for (const playlist of props.playlists) {
    if ((playlist.name || '').toLowerCase().indexOf(q) >= 0) {
      out.push({
        type: 'playlist',
        value: String(playlist.id),
        label: playlist.name,
        meta: `歌单 · ${playlist.song_count} 首`,
      });
    }
  }
  for (const artist of props.artists) {
    if (artist.toLowerCase().indexOf(q) >= 0) {
      out.push({ type: 'artist', value: artist, label: artist, meta: '歌手' });
    }
  }
  for (const album of props.albums) {
    if (album.toLowerCase().indexOf(q) >= 0) {
      out.push({ type: 'album', value: album, label: album, meta: '专辑' });
    }
  }
  return out.slice(0, 8);
});

function pick(item) {
  // 选中建议后清空搜索框，让筛选 chip 成为当前条件的唯一来源。
  input.value = '';
  open.value = false;
  if (timer) {
    clearTimeout(timer);
    timer = null;
  }
  emit('pick', item);
}

onBeforeUnmount(() => {
  if (timer) clearTimeout(timer);
});
</script>

<template>
  <div class="dl-search">
    <span class="dl-search-icon"><SlIcon name="search" /></span>
    <input
      class="dl-search-input"
      type="search"
      :value="input"
      placeholder="搜索歌名、歌单、歌手或专辑"
      aria-label="搜索歌曲、歌单、歌手或专辑"
      autocomplete="off"
      @input="onInput"
      @focus="open = true"
      @blur="onBlur"
      @keydown.enter.prevent="commit"
      @keydown.esc.prevent="open = false"
    />
    <button
      v-if="input"
      type="button"
      class="dl-search-clear"
      aria-label="清除搜索"
      @click="clear"
    >
      <SlIcon name="close" />
    </button>
    <div v-if="open && suggestions.length" class="dl-suggest">
      <button
        v-for="item in suggestions"
        :key="item.type + item.value"
        type="button"
        class="dl-suggest-item"
        @mousedown.prevent="pick(item)"
      >
        <span class="dl-suggest-kind"><SlIcon :name="item.type" /></span>
        <span class="dl-suggest-label">{{ item.label }}</span>
        <span class="dl-suggest-meta">{{ item.meta }}</span>
      </button>
    </div>
  </div>
</template>
