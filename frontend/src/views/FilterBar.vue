<script setup>
import { computed } from 'vue';
import SlSelect from '../ui/SlSelect.vue';
import SlIcon from '../ui/SlIcon.vue';
import SearchBox from './SearchBox.vue';
import SortMenu from './SortMenu.vue';
import {
  state,
  keywordGen,
  changePlaylist,
  setArtist,
  setAlbum,
  setKeyword,
  setSort,
} from '../store.js';

const playlistOptions = computed(() =>
  state.playlists.map((playlist) => ({
    value: String(playlist.id),
    label: playlist.name,
  })),
);
const artistChoices = computed(() => state.facets.artists.map((value) => ({ value, label: value })));
const albumChoices = computed(() => state.facets.albums.map((value) => ({ value, label: value })));
const sortValue = computed(() => `${state.sort}:${state.order}`);
const searchSuggestions = computed(() =>
  state.facets.playlists.length ? state.facets.playlists : state.playlists,
);

function onPick(item) {
  if (item.type === 'playlist') changePlaylist(item.value);
  else if (item.type === 'artist') setArtist(item.value);
  else if (item.type === 'album') setAlbum(item.value);
}
</script>

<template>
  <div class="dl-filter-bar">
    <div class="dl-filter-search dl-filter-z5">
      <SearchBox
        :key="'dl-kw-' + keywordGen"
        :model-value="state.filter.keyword"
        :playlists="searchSuggestions"
        :artists="state.facets.artists"
        :albums="state.facets.albums"
        @search="setKeyword"
        @pick="onPick"
      />
    </div>

    <div class="dl-filter-command-row">
      <div class="dl-filter-chips">
        <div data-select-anchor class="dl-filter-item dl-filter-chip dl-filter-z4" :class="{ 'is-active': !!state.filter.playlistId }">
          <SlIcon name="playlist" />
          <SlSelect
            :model-value="state.filter.playlistId"
            :options="playlistOptions"
            placeholder="全部歌单"
            aria-label="按歌单筛选"
            @update:model-value="changePlaylist"
          />
        </div>
        <div data-select-anchor class="dl-filter-item dl-filter-chip dl-filter-z3" :class="{ 'is-active': !!state.filter.artist }">
          <SlIcon name="artist" />
          <SlSelect
            :model-value="state.filter.artist"
            :options="artistChoices"
            placeholder="全部歌手"
            aria-label="按歌手筛选"
            @update:model-value="setArtist"
          />
        </div>
        <div data-select-anchor class="dl-filter-item dl-filter-chip dl-filter-z2" :class="{ 'is-active': !!state.filter.album }">
          <SlIcon name="album" />
          <SlSelect
            :model-value="state.filter.album"
            :options="albumChoices"
            placeholder="全部专辑"
            aria-label="按专辑筛选"
            @update:model-value="setAlbum"
          />
        </div>
      </div>
      <SortMenu class="dl-filter-z6" :value="sortValue" @change="setSort" />
    </div>
  </div>
</template>
