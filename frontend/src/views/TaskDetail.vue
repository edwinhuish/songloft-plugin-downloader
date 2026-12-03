<script setup>
import SlIcon from '../ui/SlIcon.vue';

defineProps({
  task: { type: Object, required: true },
});

function formatTime(value) {
  if (!value) return '—';
  return String(value).slice(0, 19).replace('T', ' ');
}
</script>

<template>
  <div class="dl-detail">
    <div class="dl-detail-stats">
      <span class="dl-ok">成功 {{ task.success }}</span>
      <span class="dl-fail">失败 {{ task.failed }}</span>
      <span>共 {{ task.results.length }} 条结果</span>
    </div>

    <div v-if="task.resultTruncated" class="dl-detail-note">
      仅保留最近 200 条逐首结果，统计数字包含全部歌曲。
    </div>

    <div v-if="!task.results.length" class="dl-detail-empty">还没有逐首结果，任务开始后会实时更新。</div>

    <div v-else class="dl-result-list">
      <div v-for="(result, index) in task.results" :key="result.song_id + '-' + index" class="dl-result-row">
        <span class="dl-result-icon" :class="result.status === 'ok' ? 'dl-ok' : 'dl-fail'">
          <SlIcon :name="result.status === 'ok' ? 'check' : 'error'" />
        </span>
        <div class="dl-result-main">
          <div class="dl-result-title">{{ result.title || `歌曲 #${result.song_id}` }}</div>
          <div v-if="result.error" class="dl-result-error">{{ result.error }}</div>
          <div v-else-if="result.path" class="dl-result-path">{{ result.path }}</div>
          <div v-else class="dl-result-path">状态：{{ result.status }}</div>
        </div>
        <span class="dl-result-time">{{ formatTime(result.finished_at) }}</span>
      </div>
    </div>
  </div>
</template>
