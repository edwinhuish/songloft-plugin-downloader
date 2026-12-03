// 与插件后端（src/main.ts 的 router）通信。
//
// 走宿主注入的 window.SongloftPlugin.apiGet / apiPost —— 它们负责补 baseURL、
// 带上 access_token、以及在 WebView / iframe 两条路径上统一行为。
// 刻意不用裸 fetch：鉴权与 base path 的处理都在宿主那一层。

const P = () => window.SongloftPlugin;

export const EP = {
  settings: '/api/settings',
  playlists: '/api/playlists',
  songs: '/api/songs',
  songIds: '/api/song-ids',
  facets: '/api/facets',
  tasks: '/api/tasks',
  batch: '/api/download-batch',
  batchProgress: '/api/download-batch/progress',
  batchClear: '/api/download-batch/clear',
};

/** GET，失败返回 null（宿主的 apiGet 已经吞掉网络错误并返回 null）。 */
export function get(path) {
  return P().apiGet(path);
}

export function post(path, body) {
  return P().apiPost(path, body);
}

function queryString(params) {
  const parts = [];
  for (const key of Object.keys(params)) {
    const value = params[key];
    if (value === '' || value === null || value === undefined) continue;
    parts.push(`${encodeURIComponent(key)}=${encodeURIComponent(String(value))}`);
  }
  return parts.length ? `?${parts.join('&')}` : '';
}

export function fetchSettings() {
  return get(EP.settings);
}

/**
 * 把间隔输入框里的原始字符串收敛成合法秒数（为什么存字符串见 store.js）。
 */
export function normalizeInterval(raw) {
  const n = parseInt(raw, 10);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

/** 与后端 normalizeRules 一致的白名单，同时供设置页选项使用。 */
export const TARGET_FORMATS = ['mp3', 'm4a', 'ogg', 'flac', 'wav'];
export const QUALITIES = ['', '128', '192', '320'];
export const SOURCE_FORMATS = [
  'mov', 'mp4', 'm4v', 'webm', 'mkv', 'avi',
  'flac', 'mp3', 'm4a', 'aac', 'ogg', 'wav', 'wma',
];

/** 规则提交/指纹的规范化收口。与后端 src/main.ts 的 normalizeRules 语义一致。 */
export function normalizeConvertRules(rules) {
  if (!Array.isArray(rules)) return [];
  const out = [];
  for (const item of rules) {
    if (!item || typeof item !== 'object') continue;
    const rawSources = item.sources !== undefined ? item.sources : item.source;
    const sourceList = Array.isArray(rawSources) ? rawSources : [rawSources];
    const sources = [];
    for (const raw of sourceList) {
      if (typeof raw !== 'string') continue;
      const source = raw.trim().toLowerCase().replace(/^\.+/, '');
      if (source && source !== '*' && !sources.includes(source)) sources.push(source);
    }
    const target = String(item.target ?? '').trim().toLowerCase();
    const quality = String(item.quality ?? '').trim();
    if (sources.length === 0 || !TARGET_FORMATS.includes(target)) continue;
    out.push({
      sources,
      target,
      quality: QUALITIES.includes(quality) ? quality : '',
    });
  }
  return out;
}

export function saveSettings(s) {
  return post(EP.settings, {
    path_template: s.pathTemplate,
    embed_metadata: s.embedMetadata,
    download_interval: normalizeInterval(s.downloadInterval),
    auto_download: s.autoDownload,
    convert_rules: normalizeConvertRules(s.convertRules),
  });
}

export function fetchPlaylists() {
  return get(EP.playlists);
}

export function fetchFacets(refresh = false) {
  return get(EP.facets + queryString({ refresh: refresh ? '1' : '' }));
}

/**
 * 分页歌曲查询。排序/筛选/搜索全部由后端完成，前端只拼参数。
 */
export function fetchSongs({
  limit = 200,
  offset = 0,
  sort = 'added_at',
  order = 'desc',
  playlistId = '',
  q = '',
  artist = '',
  album = '',
} = {}) {
  return get(EP.songs + queryString({
    limit,
    offset,
    sort,
    order,
    playlist_id: playlistId,
    q,
    artist,
    album,
  }));
}

/** 当前筛选条件下的全部歌曲 ID（「全选全部」用）。 */
export function fetchSongIds({ playlistId = '', q = '', artist = '', album = '' } = {}) {
  return get(EP.songIds + queryString({ playlist_id: playlistId, q, artist, album }));
}

export function fetchTasks() {
  return get(EP.tasks);
}

export function fetchTask(id) {
  return get(`${EP.tasks}/${encodeURIComponent(id)}`);
}

export function startBatch(songIds) {
  return post(EP.tasks, { song_ids: songIds });
}

export function cancelTask(id) {
  return post(`${EP.tasks}/${encodeURIComponent(id)}/cancel`);
}

export function deleteTask(id) {
  return post(`${EP.tasks}/${encodeURIComponent(id)}/delete`);
}

export function clearFinishedTasks() {
  return post(`${EP.tasks}/clear-finished`);
}

// 兼容旧调用方：旧端点的语义现在落到任务队列上。
export function clearBatch() {
  return post(EP.batchClear);
}

export function fetchProgress() {
  return get(EP.batchProgress);
}
