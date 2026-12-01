<script setup>
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import SlIcon from '../ui/SlIcon.vue';
import TaskDetail from './TaskDetail.vue';
import {
  state,
  closeTasks,
  openTaskDetail,
  closeTaskDetail,
  cancelTask,
  removeTask,
  clearFinishedTasks,
} from '../store.js';

const confirmId = ref('');

const STATUS_LABELS = {
  queued: '排队中',
  running: '下载中',
  done: '已完成',
  failed: '有失败',
  cancelled: '已取消',
  interrupted: '已中断',
};

const activeCount = computed(() =>
  state.tasks.filter((task) => task.status === 'running' || task.status === 'queued').length,
);
const finishedCount = computed(() => state.tasks.length - activeCount.value);
const detailMode = computed(() => !!state.taskDetailId);

function percent(task) {
  return task.total ? Math.min(100, Math.round((task.current / task.total) * 100)) : 0;
}

function shortId(id) {
  return String(id).replace(/^task-/, '').slice(-8);
}

function formatTime(value) {
  if (!value) return '—';
  return String(value).slice(5, 16).replace('T', ' ');
}

function isActive(task) {
  return task.status === 'running' || task.status === 'queued';
}

/** 取消与删除合并为一个按钮：未完成的任务为取消，其余为删除，均需二次确认。 */
function onAction(task) {
  if (confirmId.value === task.id) {
    confirmId.value = '';
    if (isActive(task)) cancelTask(task.id);
    else removeTask(task.id);
    return;
  }
  confirmId.value = task.id;
}

function onKeydown(event) {
  if (event.key === 'Escape') closeTasks();
}

onMounted(() => {
  document.documentElement.classList.add('dl-drawer-open');
  document.addEventListener('keydown', onKeydown);
});

onBeforeUnmount(() => {
  document.documentElement.classList.remove('dl-drawer-open');
  document.removeEventListener('keydown', onKeydown);
});
</script>

<template>
  <div class="dl-drawer-layer">
    <div class="dl-drawer-backdrop" @click="closeTasks" />
    <aside class="dl-drawer" aria-label="异步任务队列">
      <header class="dl-drawer-head">
        <div class="dl-drawer-head-main">
          <button
            v-if="detailMode"
            type="button"
            class="dl-drawer-action"
            title="返回任务列表"
            aria-label="返回任务列表"
            @click="closeTaskDetail"
          >
            <SlIcon name="back" />
          </button>
          <div class="dl-drawer-title-copy">
            <h2>{{ detailMode ? '任务详情' : '任务队列' }}</h2>
            <p v-if="detailMode && state.taskDetail">
              任务 #{{ shortId(state.taskDetail.id) }} ·
              {{ STATUS_LABELS[state.taskDetail.status] || state.taskDetail.status }}
            </p>
            <p v-else-if="detailMode">正在读取任务详情…</p>
            <p v-else>{{ activeCount }} 个进行中 · 共 {{ state.tasks.length }} 个任务</p>
          </div>
        </div>

        <div class="dl-drawer-head-actions">
          <button
            v-if="!detailMode"
            type="button"
            class="dl-drawer-action"
            :disabled="finishedCount === 0"
            :title="`清空已完成 (${finishedCount})`"
            :aria-label="`清空已完成，共 ${finishedCount} 个任务`"
            @click="clearFinishedTasks"
          >
            <SlIcon name="clearAll" />
          </button>
          <button
            type="button"
            class="dl-drawer-action"
            title="关闭任务队列"
            aria-label="关闭任务队列"
            @click="closeTasks"
          >
            <SlIcon name="close" />
          </button>
        </div>
      </header>

      <div v-if="detailMode" class="dl-drawer-body">
        <TaskDetail v-if="state.taskDetail" :task="state.taskDetail" />
        <div v-else class="dl-drawer-loading">
          <span class="dl-mini-spinner" /> 正在读取任务详情…
        </div>
      </div>

      <div v-else class="dl-drawer-body">
        <div v-if="!state.tasks.length" class="dl-drawer-empty">
          <span class="dl-drawer-orb"><SlIcon name="tasks" /></span>
          <p>还没有下载任务</p>
          <span>勾选歌曲后点击「下载」，任务会出现在这里。</span>
        </div>

        <div
          v-for="task in state.tasks"
          :key="task.id"
          class="dl-task-card"
          :class="`is-${task.status}`"
          role="button"
          tabindex="0"
          :aria-label="`查看任务 #${shortId(task.id)} 详情`"
          @click="openTaskDetail(task.id)"
          @keydown.enter="openTaskDetail(task.id)"
          @keydown.space.prevent="openTaskDetail(task.id)"
        >
          <div class="dl-task-card-line">
            <span class="dl-task-status" :class="`is-${task.status}`">
              {{ STATUS_LABELS[task.status] || task.status }}
            </span>
            <span class="dl-task-title">#{{ shortId(task.id) }}</span>
            <span class="dl-task-meta">{{ task.current }}/{{ task.total }} · {{ percent(task) }}%</span>
            <span class="dl-task-time">{{ formatTime(task.createdAt) }}</span>
            <span class="dl-task-actions">
              <button
                type="button"
                class="dl-task-icon is-danger"
                :class="{ 'is-confirm': confirmId === task.id }"
                :title="confirmId === task.id
                  ? (isActive(task) ? '确认取消？' : '确认删除？')
                  : (isActive(task) ? '取消任务' : '删除任务')"
                :aria-label="confirmId === task.id
                  ? (isActive(task) ? '确认取消任务' : '确认删除任务')
                  : (isActive(task) ? '取消任务' : '删除任务')"
                :disabled="state.taskActionPending === task.id"
                @click.stop="onAction(task)"
              >
                <SlIcon :name="confirmId === task.id ? 'check' : (isActive(task) ? 'cancel' : 'delete')" />
              </button>
            </span>
          </div>
          <div class="dl-progress-track"><span :style="{ width: percent(task) + '%' }" /></div>
        </div>
      </div>
    </aside>
  </div>
</template>
