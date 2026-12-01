<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import StatusView from './StatusView.vue';
import SongRow from './SongRow.vue';
import SlListView from '../ui/SlListView.vue';
import SlCheckbox from '../ui/SlCheckbox.vue';
import { onResize } from '../layout.js';
import {
  state,
  selected,
  allVisibleSelected,
  loadMoreSongs,
  refresh,
  toggleSelect,
  toggleSelectAllVisible,
} from '../store.js';

const listRef = ref(null);
const sentinel = ref(null);
let observer = null;
let onScrollFallback = null;
let removeResizeHook = null;

const emptyText = computed(() => {
  if (state.filter.keyword) return '没有匹配的搜索结果';
  if (state.filter.artist || state.filter.album || state.filter.playlistId) {
    return '当前筛选条件下没有匹配的歌曲';
  }
  return '没有可下载的网络歌曲';
});

const footerText = computed(() => {
  if (state.loadingMore) return '正在加载更多…';
  if (state.hasMore) return '继续向下滚动加载更多';
  return `已加载全部 ${state.loadedCount} 首`;
});

/** 已完成的结果优先；活动任务当前正在下载的歌曲显示为进行中。 */
function statusFor(song) {
  const result = state.dlStatus[song.id];
  if (result) return result;
  if (state.activeTaskCurrentSongId === song.id) return { status: 'running' };
  return null;
}

/**
 * 列表高度按真实视口填充，而不是用 `100vh - 固定值` 估算。
 * 头部会随宽度换行、任务横幅出现而变高，固定估算必然在底部留下空隙。
 */
function fitListHeight() {
  const el = listRef.value && listRef.value.root;
  if (!el) return;
  const container = el.closest('.dl-container');
  const paddingBottom = container
    ? parseFloat(getComputedStyle(container).paddingBottom) || 0
    : 0;
  const viewportHeight = window.innerHeight || document.documentElement.clientHeight;
  const scrollTop = window.scrollY || document.documentElement.scrollTop || 0;
  const documentTop = el.getBoundingClientRect().top + scrollTop;
  const height = Math.max(200, Math.round(viewportHeight - documentTop - paddingBottom - 2));
  el.style.height = `${height}px`;
}

function disconnect() {
  if (observer) {
    observer.disconnect();
    observer = null;
  }
  if (onScrollFallback && listRef.value && listRef.value.root) {
    listRef.value.root.removeEventListener('scroll', onScrollFallback);
    onScrollFallback = null;
  }
}

function ensureObserver() {
  if (observer || onScrollFallback || !sentinel.value || !listRef.value) return;
  const root = listRef.value.root;
  if (typeof IntersectionObserver === 'undefined') {
    onScrollFallback = () => {
      if (!root || state.loadingMore || !state.hasMore) return;
      if (root.scrollTop + root.clientHeight >= root.scrollHeight - 240) loadMoreSongs();
    };
    root.addEventListener('scroll', onScrollFallback);
    return;
  }
  observer = new IntersectionObserver(
    (entries) => {
      if (entries.some((entry) => entry.isIntersecting)) loadMoreSongs();
    },
    { root, rootMargin: '240px' },
  );
  observer.observe(sentinel.value);
}

watch(
  () => [state.songs.length, state.songsLoading, state.hasMore],
  async () => {
    await nextTick();
    fitListHeight();
    if (state.songs.length > 0 && !state.songsLoading && state.hasMore) ensureObserver();
    else disconnect();
  },
);

onMounted(() => {
  removeResizeHook = onResize(fitListHeight);
});

onBeforeUnmount(() => {
  if (removeResizeHook) removeResizeHook();
  disconnect();
});
</script>

<template>
  <div class="dl-song-area">
    <StatusView
      v-if="state.songsError"
      variant="error"
      title="加载歌曲失败"
      :detail="state.songsError"
      retry
      @retry="refresh"
    />

    <template v-else-if="state.songsLoading">
      <div class="dl-skeleton" aria-label="正在加载歌曲">
        <div v-for="n in 8" :key="n" class="dl-skeleton-row">
          <span class="dl-skeleton-cover" />
          <span class="dl-skeleton-text"><i /><i /></span>
        </div>
      </div>
    </template>

    <SlListView v-else-if="state.songs.length" ref="listRef">
      <div class="dl-list-head">
        <div class="dl-list-head-check">
          <SlCheckbox
            :model-value="allVisibleSelected"
            aria-label="全选当前列表"
            @update:model-value="toggleSelectAllVisible"
          />
        </div>
        <span class="dl-list-head-title">歌曲</span>
        <span class="dl-list-head-source">音源</span>
        <span class="dl-list-head-added">加入时间</span>
        <span class="dl-list-head-status" title="当前下载任务中该歌曲的下载结果">状态</span>
      </div>

      <SongRow
        v-for="song in state.songs"
        :key="song.id"
        :song="song"
        :checked="selected.has(song.id)"
        :status="statusFor(song)"
        @toggle="toggleSelect"
      />
      <template #footer>
        <div ref="sentinel" class="dl-list-sentinel">
          <span v-if="state.loadingMore" class="dl-mini-spinner" />
          <span>{{ footerText }}</span>
        </div>
      </template>
    </SlListView>

    <StatusView v-else variant="empty" :title="emptyText" />
  </div>
</template>
