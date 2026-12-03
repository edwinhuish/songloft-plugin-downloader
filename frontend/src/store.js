import { reactive, computed, ref, watch } from 'vue';
import * as api from './api.js';

// 单页应用、单份全局状态、无跨路由复用 —— 刻意不引 Pinia，一个模块级 reactive 够了。

export const PAGE_SIZE = 200;

export const SORT_OPTIONS = [
  { value: 'added_at:desc', label: '最新加入', sort: 'added_at', order: 'desc' },
  { value: 'added_at:asc', label: '最早加入', sort: 'added_at', order: 'asc' },
  { value: 'title:asc', label: '歌名 A–Z', sort: 'title', order: 'asc' },
  { value: 'artist:asc', label: '歌手 A–Z', sort: 'artist', order: 'asc' },
  { value: 'album:asc', label: '专辑 A–Z', sort: 'album', order: 'asc' },
];

export const DEFAULT_TEMPLATE = 'downloads/{artist}-{album}/{title}';

/** 与后端 DEFAULT_CONVERT_RULES 一致；仅在旧后端没返回该字段时兜底。 */
export const DEFAULT_CONVERT_RULES = [
  { sources: ['mov'], target: 'm4a', quality: '' },
];

let uidSeed = 0;
export function tagRules(rules) {
  for (const rule of rules) {
    if (!rule._uid) rule._uid = `rule-${Date.now()}-${++uidSeed}`;
  }
  return rules;
}

const TERMINAL_STATUSES = ['done', 'failed', 'cancelled', 'interrupted'];

export const state = reactive({
  settings: {
    pathTemplate: '',
    downloadInterval: '0',
    embedMetadata: true,
    autoDownload: false,
    convertRules: [],
  },
  settingsLoaded: false,
  settingsError: null,
  playlists: [],
  songs: [],
  songsLoading: true,
  songsError: null,
  loadingMore: false,
  hasMore: true,
  nextOffset: 0,
  loadedCount: 0,
  page: 'main',
  tasksOpen: false,
  tasks: [],
  activeTaskId: null,
  taskDetail: null,
  taskDetailId: null,
  taskDetailLoading: false,
  taskActionPending: '',
  dlStatus: {},
  /** 当前活动任务正在下载的歌曲 ID，用于状态列的「进行中」图标。 */
  activeTaskCurrentSongId: null,
  /** 当前筛选条件下的全部歌曲 ID 与数量；首次选中时预取。 */
  allMatchingIds: [],
  allMatchingCount: 0,
  allMatchingCapped: false,
  matchingLoading: false,
  filter: {
    playlistId: '',
    artist: '',
    album: '',
    keyword: '',
  },
  sort: 'added_at',
  order: 'desc',
  facets: { artists: [], albums: [], playlists: [], updatedAt: null },
  facetsError: null,
  snackbar: null,
});

export const selected = ref(new Set());
export const keywordGen = ref(0);

function replaceSelected(mutate) {
  const next = new Set(selected.value);
  mutate(next);
  selected.value = next;
}

/** 筛选与搜索已在服务端完成，这里只保留兼容旧视图的只读视图。 */
export const visibleSongs = computed(() => state.songs);
export const artistOptions = computed(() => state.facets.artists);
export const albumOptions = computed(() => state.facets.albums);

export const allVisibleSelected = computed(() => {
  const list = state.songs;
  return list.length > 0 && list.every((song) => selected.value.has(song.id));
});

export const allMatchingSelected = computed(
  () => state.allMatchingCount > 0 && selected.value.size >= state.allMatchingCount,
);

watch(
  () => [
    state.filter.playlistId,
    state.filter.artist,
    state.filter.album,
    state.filter.keyword,
    state.sort,
    state.order,
  ],
  ([playlistId, artist, album, keyword, sort, order]) => {
    if (typeof console === 'undefined' || !console.log) return;
    console.log(
      '[downloader] query changed: playlist=' + JSON.stringify(playlistId) +
        ' artist=' + JSON.stringify(artist) + ' album=' + JSON.stringify(album) +
        ' keyword=' + JSON.stringify(keyword) + ' sort=' + sort + '/' + order +
        ' → loaded=' + state.songs.length,
    );
  },
);

export function showSnackbar(text, type) {
  state.snackbar = { text, type };
  setTimeout(() => {
    if (state.snackbar && state.snackbar.text === text) state.snackbar = null;
  }, 3000);
}

function navigate(page) {
  state.page = page;
}

export function goSettings() {
  state.tasksOpen = false;
  navigate('settings');
}

export function goMain() {
  navigate('main');
}

// ── 设置 ──────────────────────────────────────────────────────────────────

export async function loadSettings() {
  state.settingsError = null;
  const r = await api.fetchSettings();
  if (!r) {
    state.settingsError = '读取设置失败，请检查网络后重试';
    return;
  }
  state.settings.pathTemplate = r.path_template || '';
  state.settings.embedMetadata = r.embed_metadata !== false;
  state.settings.downloadInterval = String(r.download_interval ?? 0);
  state.settings.autoDownload = !!r.auto_download;
  state.settings.convertRules = tagRules(
    r.convert_rules === undefined
      ? DEFAULT_CONVERT_RULES.map((rule) => ({ ...rule, sources: [...rule.sources] }))
      : api.normalizeConvertRules(r.convert_rules),
  );
  savedFingerprint = settingsFingerprint();
  state.settingsLoaded = true;
}

let savedFingerprint = null;

function settingsFingerprint() {
  const s = state.settings;
  return JSON.stringify([
    s.pathTemplate,
    api.normalizeInterval(s.downloadInterval),
    s.embedMetadata,
    s.autoDownload,
    api.normalizeConvertRules(s.convertRules),
  ]);
}

export function saveSettings() {
  const fp = settingsFingerprint();
  if (fp === savedFingerprint) return Promise.resolve(null);
  const prev = savedFingerprint;
  savedFingerprint = fp;
  return Promise.resolve(api.saveSettings(state.settings)).catch((e) => {
    savedFingerprint = prev;
    throw e;
  });
}

// ── 歌曲查询 ──────────────────────────────────────────────────────────────

export async function loadPlaylists() {
  const r = await api.fetchPlaylists();
  state.playlists = r && r.playlists ? r.playlists : [];
}

export async function loadFacets(refresh = false) {
  state.facetsError = null;
  const r = await api.fetchFacets(refresh);
  if (!r) {
    state.facetsError = '读取筛选项失败';
    return;
  }
  state.facets = {
    artists: Array.isArray(r.artists) ? r.artists : [],
    albums: Array.isArray(r.albums) ? r.albums : [],
    playlists: Array.isArray(r.playlists) ? r.playlists : [],
    updatedAt: r.updatedAt || null,
  };
}

let songRequestId = 0;
let matchingRequestId = 0;

/**
 * reset=true 重拉第一页；reset=false 追加下一页。
 * requestId 让快速切换筛选/排序时的旧响应直接丢弃，避免列表回退。
 */
export async function loadSongs({ reset = true } = {}) {
  if (!reset && (!state.hasMore || state.loadingMore || state.songsLoading)) return;
  const requestId = ++songRequestId;
  if (reset) {
    state.songsLoading = true;
    state.songsError = null;
    state.songs = [];
    state.nextOffset = 0;
    state.hasMore = true;
    state.loadedCount = 0;
    selected.value = new Set();
    state.allMatchingIds = [];
    state.allMatchingCount = 0;
    state.allMatchingCapped = false;
    state.matchingLoading = false;
    matchingRequestId++;
  } else {
    state.loadingMore = true;
  }
  const r = await api.fetchSongs({
    limit: PAGE_SIZE,
    offset: reset ? 0 : state.nextOffset,
    sort: state.sort,
    order: state.order,
    playlistId: state.filter.playlistId,
    q: state.filter.keyword,
    artist: state.filter.artist,
    album: state.filter.album,
  });
  if (requestId !== songRequestId) return;
  if (reset) state.songsLoading = false;
  state.loadingMore = false;
  if (!r) {
    if (reset) {
      state.songsError = '加载歌曲失败，请检查网络后重试';
    } else {
      showSnackbar('加载更多歌曲失败', 'error');
    }
    return;
  }
  const rows = Array.isArray(r.songs) ? r.songs : [];
  state.songs = reset ? rows : state.songs.concat(rows);
  state.loadedCount = state.songs.length;
  state.nextOffset = typeof r.nextOffset === 'number' ? r.nextOffset : state.songs.length;
  state.hasMore = !!r.hasMore;
}

export function loadMoreSongs() {
  return loadSongs({ reset: false });
}

export async function changePlaylist(id) {
  state.filter.playlistId = id || '';
  if (state.filter.keyword !== '') {
    state.filter.keyword = '';
    keywordGen.value++;
  }
  await loadSongs();
}

export async function setArtist(value) {
  state.filter.artist = value || '';
  await loadSongs();
}

export async function setAlbum(value) {
  state.filter.album = value || '';
  await loadSongs();
}

export async function setKeyword(value) {
  state.filter.keyword = (value || '').trim().slice(0, 100);
  await loadSongs();
}

export async function setSort(value) {
  const option = SORT_OPTIONS.find((item) => item.value === value) || SORT_OPTIONS[0];
  if (state.sort === option.sort && state.order === option.order) return;
  state.sort = option.sort;
  state.order = option.order;
  await loadSongs();
}

export async function clearFilters() {
  state.filter.playlistId = '';
  state.filter.artist = '';
  state.filter.album = '';
  state.filter.keyword = '';
  keywordGen.value++;
  await loadSongs();
}

export async function refresh() {
  loadFacets(true);
  await loadSongs();
}

export function toggleSelect(id, on) {
  replaceSelected((set) => (on ? set.add(id) : set.delete(id)));
}

export function toggleSelectAllVisible(on) {
  const target = on === undefined ? !allVisibleSelected.value : on;
  replaceSelected((set) => {
    for (const song of state.songs) {
      if (target) set.add(song.id);
      else set.delete(song.id);
    }
  });
}

export function clearSelection() {
  selected.value = new Set();
}

/** 预取当前筛选条件下的全部歌曲 ID，用于显示真实总数与一键全选。 */
export async function ensureMatchingSongs() {
  if (state.allMatchingCount > 0 || state.matchingLoading) return;
  const requestId = ++matchingRequestId;
  state.matchingLoading = true;
  const r = await api.fetchSongIds({
    playlistId: state.filter.playlistId,
    q: state.filter.keyword,
    artist: state.filter.artist,
    album: state.filter.album,
  });
  if (requestId !== matchingRequestId) return;
  state.matchingLoading = false;
  if (!r) return;
  const ids = Array.isArray(r.song_ids) ? r.song_ids : [];
  state.allMatchingIds = ids;
  state.allMatchingCount = ids.length;
  state.allMatchingCapped = !!r.capped;
}

/** 全选当前筛选条件下的所有歌曲，包含尚未加载的分页。 */
export async function selectAllMatching() {
  if (state.allMatchingIds.length === 0) await ensureMatchingSongs();
  const ids = state.allMatchingIds;
  if (ids.length === 0) {
    showSnackbar('当前筛选条件下没有歌曲', 'error');
    return;
  }
  selected.value = new Set(ids);
  showSnackbar(
    state.allMatchingCapped ? `已达到上限，已选中 ${ids.length} 首` : `已选中全部 ${ids.length} 首`,
    'success',
  );
}

// ── 任务队列 ──────────────────────────────────────────────────────────────

let pollTimer = null;
const taskStatusSeen = new Map();

function applyTaskData(payload) {
  if (!payload) return;
  const hadActive = !!state.activeTaskId;
  state.tasks = Array.isArray(payload.tasks) ? payload.tasks : [];
  state.activeTaskId = payload.activeTaskId || null;
  const active = payload.activeTask;
  state.activeTaskCurrentSongId =
    active && typeof active.currentSongId === 'number' ? active.currentSongId : null;
  const statuses = {};
  if (active && Array.isArray(active.results)) {
    for (const result of active.results) statuses[result.song_id] = result;
  }
  state.dlStatus = statuses;

  for (const task of state.tasks) {
    const previous = taskStatusSeen.get(task.id);
    if (
      previous && previous !== task.status &&
      TERMINAL_STATUSES.indexOf(task.status) >= 0 && task.status !== 'interrupted'
    ) {
      showSnackbar(
        `任务完成：${task.success} 成功，${task.failed} 失败`,
        task.failed > 0 ? 'error' : 'success',
      );
    }
    taskStatusSeen.set(task.id, task.status);
  }
  if (hadActive && !state.activeTaskId) {
    loadSongs();
    loadFacets(true);
  }
}

export async function loadTasks() {
  const r = await api.fetchTasks();
  applyTaskData(r);
  if (state.taskDetailId) refreshTaskDetail();
  if (r && !r.activeTaskId) stopPolling();
}

export function startPolling() {
  if (pollTimer) return;
  pollTimer = setInterval(() => {
    loadTasks();
  }, 1000);
}

export function stopPolling() {
  if (pollTimer) {
    clearInterval(pollTimer);
    pollTimer = null;
  }
}

export async function checkActiveDownload() {
  const r = await api.fetchTasks();
  applyTaskData(r);
  if (r && r.activeTaskId) startPolling();
}

export function openTasks() {
  state.tasksOpen = true;
}

export function closeTasks() {
  state.tasksOpen = false;
  state.taskDetail = null;
  state.taskDetailId = null;
}

export async function openTaskDetail(id) {
  state.taskDetailId = id;
  state.taskDetail = null;
  state.taskDetailLoading = true;
  const r = await api.fetchTask(id);
  state.taskDetailLoading = false;
  if (r && r.task) state.taskDetail = r.task;
  else showSnackbar('读取任务详情失败', 'error');
}

export function closeTaskDetail() {
  state.taskDetail = null;
  state.taskDetailId = null;
}

/** 轮询时静默刷新详情；任务已被删除时只清掉面板，不弹错误。 */
export async function refreshTaskDetail() {
  if (!state.taskDetailId) return;
  const r = await api.fetchTask(state.taskDetailId);
  if (r && r.task) state.taskDetail = r.task;
  else state.taskDetail = null;
}

export async function startDownload() {
  if (selected.value.size === 0) return;
  const ids = [...selected.value];
  await saveSettings();
  const r = await api.startBatch(ids);
  if (!r || !r.task_id) {
    showSnackbar('创建下载任务失败', 'error');
    return;
  }
  selected.value = new Set();
  showSnackbar(`已加入下载队列：${ids.length} 首`, 'success');
  await loadTasks();
  startPolling();
}

export async function cancelTask(id) {
  state.taskActionPending = id;
  const r = await api.cancelTask(id);
  state.taskActionPending = '';
  if (!r) {
    showSnackbar('取消任务失败', 'error');
    return;
  }
  showSnackbar('已请求取消任务', 'success');
  if (state.taskDetailId === id) openTaskDetail(id);
  await loadTasks();
}

export async function removeTask(id) {
  state.taskActionPending = id;
  const r = await api.deleteTask(id);
  state.taskActionPending = '';
  if (!r) {
    showSnackbar('删除任务失败', 'error');
    return;
  }
  if (r.cancelled) showSnackbar('已取消运行中的任务', 'success');
  else {
    showSnackbar('已删除任务', 'success');
    if (state.taskDetailId === id) closeTaskDetail();
  }
  await loadTasks();
}

export async function clearFinishedTasks() {
  const r = await api.clearFinishedTasks();
  if (!r) {
    showSnackbar('清空任务失败', 'error');
    return;
  }
  closeTaskDetail();
  showSnackbar(`已清空 ${r.removed} 个任务`, 'success');
  await loadTasks();
}
