<script setup>
import { computed, ref, onMounted, onUnmounted } from 'vue';
import SlCheckbox from '../ui/SlCheckbox.vue';
import SlIcon from '../ui/SlIcon.vue';
import { coverUrl, acquireCoverSlot } from '../covers.js';

const props = defineProps({
  song: { type: Object, required: true },
  checked: { type: Boolean, default: false },
  status: { type: Object, default: null },
});
const emit = defineEmits(['toggle']);

const source = computed(() => props.song.plugin_entry_path || 'URL');
const coverIcon = computed(() => (props.song.type === 'remote' ? 'cloud' : 'music'));
const subtitle = computed(() =>
  [props.song.artist, props.song.album].filter(Boolean).join(' · '),
);
const added = computed(() => {
  const value = String(props.song.added_at || '');
  return value ? value.slice(0, 10).replace(/-/g, '.') : '';
});
const statusKind = computed(() => {
  if (!props.status) return '';
  if (props.status.status === 'ok') return 'ok';
  if (props.status.status === 'running') return 'running';
  return 'fail';
});
const statusTitle = computed(() => {
  if (statusKind.value === 'ok') return '下载成功';
  if (statusKind.value === 'running') return '下载中';
  if (statusKind.value === 'fail') return '下载失败';
  return '';
});
const statusIcon = computed(() => {
  if (statusKind.value === 'ok') return 'check';
  if (statusKind.value === 'running') return 'running';
  return 'close';
});

const coverSrc = ref('');
let slot = null;

function releaseSlot() {
  if (slot) {
    slot.release();
    slot = null;
  }
}

onMounted(() => {
  const url = coverUrl(props.song);
  if (!url) return;
  slot = acquireCoverSlot();
  slot.promise.then(() => {
    coverSrc.value = url;
  });
});

onUnmounted(releaseSlot);

function onCoverLoad() {
  releaseSlot();
}

function onCoverError() {
  coverSrc.value = '';
  releaseSlot();
}
</script>

<template>
  <div class="dl-row">
    <div class="dl-row-checkbox">
      <SlCheckbox
        class="dl-row-cb"
        :model-value="checked"
        :aria-label="`选择 ${song.title}`"
        @update:model-value="emit('toggle', song.id, $event)"
      />
    </div>

    <div class="dl-cover">
      <img
        v-if="coverSrc"
        class="dl-cover-img"
        :src="coverSrc"
        :alt="song.title"
        @load="onCoverLoad"
        @error="onCoverError"
      />
      <SlIcon v-else :name="coverIcon" />
    </div>

    <div class="dl-main">
      <div class="dl-title" :title="song.title">{{ song.title }}</div>
      <div class="dl-sub" :title="subtitle">{{ subtitle }}</div>
    </div>

    <span class="dl-source" :title="source">{{ source }}</span>
    <span class="dl-added" :title="song.added_at">{{ added }}</span>
    <span
      class="dl-status-icon"
      :class="statusKind ? `is-${statusKind}` : ''"
      :title="statusTitle || undefined"
      :aria-label="statusTitle || undefined"
    >
      <SlIcon v-if="statusKind" :name="statusIcon" />
    </span>
  </div>
</template>
