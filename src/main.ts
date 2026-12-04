/// <reference types="@songloft/plugin-sdk" />
import {
    jsonResponse,
    createRouter,
    parseQuery,
    type HTTPRequest,
    type Song,
    type Playlist,
} from '@songloft/plugin-sdk';

const router = createRouter();
const DEFAULT_TEMPLATE = 'downloads/{artist}-{album}/{title}';

type ConvertRule = {
    sources: string[];
    target: 'mp3' | 'm4a' | 'ogg' | 'flac' | 'wav';
    quality: '' | '128' | '192' | '320';
};

type ConvertOptions = { format?: string; quality?: string };

const DEFAULT_CONVERT_RULES: ConvertRule[] = [
    { sources: ['mov'], target: 'm4a', quality: '' },
];
const TARGET_FORMATS = ['mp3', 'm4a', 'ogg', 'flac', 'wav'];
const QUALITIES = ['', '128', '192', '320'];

function defaultConvertRules(): ConvertRule[] {
    return DEFAULT_CONVERT_RULES.map(rule => ({ ...rule, sources: [...rule.sources] }));
}

/** 格式名统一为小写、去前导点；不是字符串时返回空串。 */
function normalizeFormat(value: unknown): string {
    return typeof value === 'string' ? value.trim().toLowerCase().replace(/^\.+/, '') : '';
}

/**
 * 请求体解析。宿主调度层把 HTTP body 作为 UTF-8 字符串传给 onHTTPRequest
 * （见 jsplugin/service.go 的 __dispatchHTTP；base64 二进制场景会先 atob 成 latin1 字符串），
 * SDK 类型声明的 Uint8Array 与实际运行不符，所以这里两种形态都兼容。
 */
function parseRequestBody<T = any>(req: HTTPRequest): T {
    const raw = (req as unknown as { body?: unknown }).body;
    if (raw === null || raw === undefined || raw === '') return {} as T;
    if (typeof raw === 'string') return JSON.parse(raw) as T;
    const bytes = raw as { length: number; subarray?: (start: number, end: number) => ArrayLike<number> };
    if (typeof bytes.length !== 'number') return JSON.parse(String(raw)) as T;
    let binary = '';
    const chunkSize = 0x8000;
    for (let i = 0; i < bytes.length; i += chunkSize) {
        const chunk = bytes.subarray
            ? bytes.subarray(i, i + chunkSize)
            : Array.prototype.slice.call(raw, i, i + chunkSize) as ArrayLike<number>;
        for (let j = 0; j < chunk.length; j++) binary += String.fromCharCode(chunk[j]);
    }
    try {
        return JSON.parse(decodeURIComponent(escape(binary))) as T;
    } catch {
        return JSON.parse(binary) as T;
    }
}

/** URL / 路径里的扩展名，去掉 query 与 fragment。 */
function extensionOf(value: unknown): string {
    if (typeof value !== 'string') return '';
    const path = value.split(/[?#]/)[0];
    const match = path.match(/\.([a-z0-9]+)$/i);
    return match ? match[1].toLowerCase() : '';
}

/** 源格式列表：新结构取 sources，旧结构 { source } 兼容为单项，去重去空。 */
function normalizeSources(value: unknown): string[] {
    const list = Array.isArray(value) ? value : typeof value === 'string' ? [value] : [];
    const sources: string[] = [];
    for (const item of list) {
        const source = normalizeFormat(item);
        // `*` 通配已移除，旧规则里的值一并丢弃。
        if (source && source !== '*' && !sources.includes(source)) sources.push(source);
    }
    return sources;
}

/**
 * 规则入库/出库的唯一收口：丢弃无法匹配的项，白名单之外的目标格式与码率归零。
 * 旧规则里的 enabled 开关已移除，读入的规则一律启用。
 */
function normalizeRules(input: unknown): ConvertRule[] {
    if (!Array.isArray(input)) return defaultConvertRules();
    const rules: ConvertRule[] = [];
    for (const item of input) {
        if (!item || typeof item !== 'object') continue;
        const raw = item as Record<string, unknown>;
        const sources = normalizeSources(raw.sources !== undefined ? raw.sources : raw.source);
        const target = normalizeFormat(raw.target);
        if (sources.length === 0 || !TARGET_FORMATS.includes(target)) continue;
        const quality = String(raw.quality ?? '').trim();
        rules.push({
            sources,
            target: target as ConvertRule['target'],
            quality: (QUALITIES.includes(quality) ? quality : '') as ConvertRule['quality'],
        });
    }
    return rules;
}

async function loadConvertRules(): Promise<ConvertRule[]> {
    const stored = await songloft.storage.get('convert_rules');
    if (stored === null || stored === undefined || stored === '') {
        return defaultConvertRules();
    }
    try {
        const parsed = typeof stored === 'string' ? JSON.parse(stored) : stored;
        return normalizeRules(parsed);
    } catch {
        return defaultConvertRules();
    }
}

/** 源格式识别：库里的 format → URL 扩展名 → source_data 里的路径扩展名。 */
function sourceFormatOf(song: any): string {
    const direct = normalizeFormat(song && song.format);
    if (direct) return direct;
    const fromUrl = extensionOf(song && song.url);
    if (fromUrl) return fromUrl;
    let sourceData: any = null;
    if (song && typeof song.source_data === 'string') {
        try {
            sourceData = JSON.parse(song.source_data);
        } catch {
            sourceData = null;
        }
    } else if (song && song.source_data) {
        sourceData = song.source_data;
    }
    if (sourceData && typeof sourceData === 'object') {
        return extensionOf(sourceData.path) || extensionOf(sourceData.url) || extensionOf(sourceData.file_path);
    }
    return '';
}

/** 按顺序取第一条命中的规则；规则内任一源格式命中即可。 */
function matchConvertRule(song: any, rules: ConvertRule[]): ConvertOptions {
    const source = sourceFormatOf(song);
    for (const rule of rules) {
        if (!rule.sources.includes(source)) continue;
        return rule.quality ? { format: rule.target, quality: rule.quality } : { format: rule.target };
    }
    return {};
}

/** 歌曲信息读取失败不应阻断下载：拿不到信息就当作没有匹配规则。 */
async function convertOptionsFor(songId: number, rules: ConvertRule[]): Promise<ConvertOptions> {
    try {
        const song = await songloft.songs.getById(songId);
        return song ? matchConvertRule(song, rules) : {};
    } catch {
        return {};
    }
}

// ── 歌曲查询：分页 / 排序 / 搜索 / facets ─────────────────────────────────

type SongSort = 'added_at' | 'title' | 'artist' | 'album';
type SortOrder = 'asc' | 'desc';

interface BridgeSongListOptions {
    type?: string;
    orderBy?: string;
    order?: string;
    limit: number;
    offset: number;
}

interface BridgePlaylistSongOptions {
    limit: number;
    offset: number;
    sort?: string;
    order?: string;
}

interface FacetsPayload {
    artists: string[];
    albums: string[];
    playlists: Array<{ id: number; name: string; song_count: number }>;
    updatedAt: string;
}

const PAGE_SIZE = 200;
const MAX_PAGE_SIZE = 500;
const SCAN_PAGE_SIZE = 1000;
const MAX_SCAN = 6000;
const MAX_ID_SCAN = 50000;
const MAX_SEARCH_CANDIDATES = 2000;
const MAX_TASK_RESULTS = 200;
const MAX_TASK_HISTORY = 50;
const SEARCH_CACHE_TTL = 60_000;

const SONG_SORT_COLUMNS: Record<SongSort, string> = {
    added_at: 'added_at',
    title: 'title',
    artist: 'artist',
    album: 'album',
};
const SONG_SORT_KEYS = Object.keys(SONG_SORT_COLUMNS);

function toSongSort(raw: unknown): SongSort {
    const value = typeof raw === 'string' ? raw : '';
    return SONG_SORT_KEYS.indexOf(value) >= 0 ? value as SongSort : 'added_at';
}

function toSortOrder(raw: unknown): SortOrder {
    return typeof raw === 'string' && raw.toLowerCase() === 'asc' ? 'asc' : 'desc';
}

function clampInt(raw: unknown, fallback: number, min: number, max: number): number {
    const n = typeof raw === 'number' ? raw : parseInt(String(raw ?? ''), 10);
    if (!Number.isFinite(n)) return fallback;
    return Math.max(min, Math.min(max, Math.trunc(n)));
}

function nowIso(): string {
    return new Date().toISOString();
}

function compareText(a: string, b: string): number {
    const left = String(a || '').toLowerCase();
    const right = String(b || '').toLowerCase();
    if (left < right) return -1;
    if (left > right) return 1;
    return 0;
}

function compareSongs(a: Song, b: Song, sort: SongSort, order: SortOrder): number {
    let cmp = 0;
    if (sort === 'added_at') {
        const left = a.added_at || '';
        const right = b.added_at || '';
        cmp = left < right ? -1 : left > right ? 1 : 0;
    } else if (sort === 'title') {
        cmp = compareText(a.title, b.title);
    } else if (sort === 'artist') {
        cmp = compareText(a.artist, b.artist);
    } else {
        cmp = compareText(a.album, b.album);
    }
    if (cmp === 0) cmp = (a.id || 0) - (b.id || 0);
    return order === 'desc' ? -cmp : cmp;
}

/**
 * 宿主桥接实际支持 type/orderBy/order，但 SDK 类型只声明了 limit/offset。
 * 所有额外选项只在这里收口，避免调用点散落 as any。
 */
async function bridgeListSongs(options: BridgeSongListOptions): Promise<Song[]> {
    const api = songloft.songs as unknown as { list(options: BridgeSongListOptions): Promise<Song[]> };
    return await api.list(options);
}

async function bridgeGetPlaylistSongs(id: number, options: BridgePlaylistSongOptions): Promise<Song[]> {
    const api = songloft.playlists as unknown as {
        getSongs(id: number, options: BridgePlaylistSongOptions): Promise<Song[]>;
    };
    return await api.getSongs(id, options);
}

/** 歌单里混有 local 歌曲时逐块跳过，直到凑够一页 remote 歌曲。 */
async function listRemotePage(
    playlistId: number,
    offset: number,
    limit: number,
    sort: SongSort,
    order: SortOrder,
): Promise<{ songs: Song[]; hasMore: boolean }> {
    const column = SONG_SORT_COLUMNS[sort];
    const direction = order === 'desc' ? 'DESC' : 'ASC';
    if (playlistId > 0) {
        const collected: Song[] = [];
        let cursor = 0;
        let exhausted = false;
        const chunk = Math.min(Math.max(limit + 1, PAGE_SIZE), MAX_PAGE_SIZE);
        while (collected.length < limit + 1 && !exhausted) {
            const rows = await bridgeGetPlaylistSongs(playlistId, {
                limit: chunk,
                offset: cursor,
                sort: column,
                order: direction,
            });
            if (rows.length === 0) break;
            cursor += rows.length;
            for (const row of rows) {
                if (row.type === 'remote') collected.push(row);
            }
            if (rows.length < chunk) exhausted = true;
        }
        return { songs: collected.slice(0, limit), hasMore: collected.length > limit };
    }
    const rows = await bridgeListSongs({
        type: 'remote',
        limit: limit + 1,
        offset,
        orderBy: column,
        order: direction,
    });
    return { songs: rows.slice(0, limit), hasMore: rows.length > limit };
}

async function scanRemoteSongs(max: number, sort: SongSort, order: SortOrder): Promise<Song[]> {
    const all: Song[] = [];
    let offset = 0;
    while (all.length < max) {
        const rows = await bridgeListSongs({
            type: 'remote',
            limit: Math.min(SCAN_PAGE_SIZE, max - all.length),
            offset,
            orderBy: SONG_SORT_COLUMNS[sort],
            order: order === 'desc' ? 'DESC' : 'ASC',
        });
        if (rows.length === 0) break;
        for (const row of rows) all.push(row);
        offset += rows.length;
    }
    return all;
}

async function scanPlaylistSongs(
    playlistId: number,
    max: number,
    sort: SongSort,
    order: SortOrder,
): Promise<Song[]> {
    const all: Song[] = [];
    let offset = 0;
    const direction = order === 'desc' ? 'DESC' : 'ASC';
    while (all.length < max) {
        const rows = await bridgeGetPlaylistSongs(playlistId, {
            limit: Math.min(SCAN_PAGE_SIZE, max - all.length),
            offset,
            sort: SONG_SORT_COLUMNS[sort],
            order: direction,
        });
        if (rows.length === 0) break;
        offset += rows.length;
        for (const row of rows) {
            if (row.type === 'remote') all.push(row);
        }
    }
    return all;
}

/** 只收集 ID，避免「全选全部」时为几万首歌保留完整对象。 */
async function collectSongIds(playlistId: number, max: number): Promise<number[]> {
    const ids: number[] = [];
    let offset = 0;
    while (ids.length < max) {
        const limit = Math.min(SCAN_PAGE_SIZE, max - ids.length);
        const rows = playlistId > 0
            ? await bridgeGetPlaylistSongs(playlistId, { limit, offset })
            : await bridgeListSongs({ type: 'remote', limit, offset });
        if (rows.length === 0) break;
        offset += rows.length;
        for (const row of rows) {
            if (row.type !== 'remote') continue;
            if (ids.length >= max) break;
            ids.push(row.id);
        }
    }
    return ids;
}

let facetsCache: FacetsPayload | null = null;
const searchCache = new Map<string, { items: Song[]; at: number }>();

function invalidateDataCaches(): void {
    facetsCache = null;
    searchCache.clear();
}

function cachedSearch(key: string): Song[] | null {
    const hit = searchCache.get(key);
    if (!hit) return null;
    if (Date.now() - hit.at > SEARCH_CACHE_TTL) {
        searchCache.delete(key);
        return null;
    }
    return hit.items;
}

function rememberSearch(key: string, items: Song[]): void {
    while (searchCache.size >= 8) {
        const oldest = searchCache.keys().next().value;
        if (oldest === undefined) break;
        searchCache.delete(oldest);
    }
    searchCache.set(key, { items, at: Date.now() });
}

/**
 * 关键词同时命中歌名/歌手/专辑和歌单名：歌单名命中的歌单成员也并入候选集。
 * 歌手/专辑维度走精确匹配，与关键词共用同一次扫描，保证分页顺序一致。
 * 宿主 songs.search 的桥接固定只返回 20 条，因此这里改为扫描 remote 歌曲，
 * 用上限保护 QuickJS 的内存与响应时间。
 */
async function buildCandidateItems(
    keyword: string,
    artist: string,
    album: string,
    playlistId: number,
    sort: SongSort,
    order: SortOrder,
): Promise<Song[]> {
    const key = `${playlistId}|${keyword}|${artist}|${album}|${sort}|${order}`;
    const cached = cachedSearch(key);
    if (cached) return cached;

    const needle = keyword.toLowerCase();
    const byId = new Map<number, Song>();
    const all = playlistId > 0
        ? await scanPlaylistSongs(playlistId, MAX_SCAN, sort, order)
        : await scanRemoteSongs(MAX_SCAN, sort, order);
    for (const song of all) {
        if (artist && (song.artist || '') !== artist) continue;
        if (album && (song.album || '') !== album) continue;
        if (needle) {
            const hay = `${song.title || ''} ${song.artist || ''} ${song.album || ''}`.toLowerCase();
            if (hay.indexOf(needle) < 0) continue;
        }
        byId.set(song.id, song);
    }

    let playlists: Playlist[] = [];
    if (needle && playlistId === 0) {
        try {
            playlists = await songloft.playlists.search(keyword, { limit: 100, offset: 0 });
        } catch {
            playlists = [];
        }
    }
    let slots = MAX_SEARCH_CANDIDATES - byId.size;
    for (const playlist of playlists) {
        if (slots <= 0 || playlist.type !== 'normal') break;
        const rows = await bridgeGetPlaylistSongs(playlist.id, {
            limit: Math.min(MAX_PAGE_SIZE, slots),
            offset: 0,
            sort: 'added_at',
            order: 'DESC',
        });
        for (const row of rows) {
            if (row.type !== 'remote' || byId.has(row.id)) continue;
            if (artist && (row.artist || '') !== artist) continue;
            if (album && (row.album || '') !== album) continue;
            if (byId.size >= MAX_SEARCH_CANDIDATES) break;
            byId.set(row.id, row);
            slots--;
        }
    }

    const items = Array.from(byId.values())
        .sort((a, b) => compareSongs(a, b, sort, order))
        .slice(0, MAX_SEARCH_CANDIDATES);
    rememberSearch(key, items);
    return items;
}

router.get('/api/settings', async () => {
    const template = (await songloft.storage.get('path_template') as string) || DEFAULT_TEMPLATE;
    const embedMetadata = (await songloft.storage.get('embed_metadata')) ?? true;
    const downloadInterval = (await songloft.storage.get('download_interval')) as number ?? 0;
    const autoDownload = (await songloft.storage.get('auto_download')) ?? false;
    const convertRules = await loadConvertRules();
    return jsonResponse({ path_template: template, embed_metadata: embedMetadata, download_interval: downloadInterval, auto_download: autoDownload, convert_rules: convertRules });
});

router.post('/api/settings', async (req) => {
    const body = parseRequestBody(req);
    if (body.path_template !== undefined) {
        await songloft.storage.set('path_template', body.path_template);
    }
    if (body.embed_metadata !== undefined) {
        await songloft.storage.set('embed_metadata', body.embed_metadata);
    }
    if (body.download_interval !== undefined) {
        await songloft.storage.set('download_interval', body.download_interval);
    }
    if (body.auto_download !== undefined) {
        await songloft.storage.set('auto_download', body.auto_download);
        await syncAutoDownloadConfig();
    }
    if (body.convert_rules !== undefined) {
        await songloft.storage.set('convert_rules', JSON.stringify(normalizeRules(body.convert_rules)));
        // 规则变化需立即重新下发，否则缓存完成后的自动下载仍用旧规则。
        await syncAutoDownloadConfig();
    }
    return jsonResponse({ ok: true });
});

// 歌单列表：仅返回 normal 类型（radio 歌单里是电台流，不可下载），供前端筛选下拉
router.get('/api/playlists', async () => {
    const playlists = await songloft.playlists.list();
    const normal = playlists
        .filter((p: any) => p.type === 'normal')
        .map((p: any) => ({ id: p.id, name: p.name, song_count: p.song_count }));
    return jsonResponse({ playlists: normal });
});

router.get('/api/songs', async (req) => {
    const q = parseQuery(req.query);
    const playlistId = clampInt(q.playlist_id, 0, 0, Number.MAX_SAFE_INTEGER);
    const limit = clampInt(q.limit, PAGE_SIZE, 1, MAX_PAGE_SIZE);
    const offset = clampInt(q.offset, 0, 0, Number.MAX_SAFE_INTEGER);
    const sort = toSongSort(q.sort);
    const order = toSortOrder(q.order);
    const keyword = typeof q.q === 'string' ? q.q.trim().slice(0, 100) : '';
    const artist = typeof q.artist === 'string' ? q.artist.trim().slice(0, 100) : '';
    const album = typeof q.album === 'string' ? q.album.trim().slice(0, 100) : '';
    const scope = keyword
        ? 'search'
        : playlistId > 0
            ? 'playlist'
            : artist || album
                ? 'filter'
                : 'all';

    let songs: Song[];
    let hasMore = false;
    if (keyword || artist || album) {
        const items = await buildCandidateItems(keyword, artist, album, playlistId, sort, order);
        songs = items.slice(offset, offset + limit);
        hasMore = offset + limit < items.length;
    } else {
        const page = await listRemotePage(playlistId, offset, limit, sort, order);
        songs = page.songs;
        hasMore = page.hasMore;
    }
    return jsonResponse({
        songs,
        hasMore,
        nextOffset: offset + songs.length,
        count: songs.length,
        scope,
        sort,
        order,
        limit,
        offset,
        q: keyword,
        artist,
        album,
    });
});

/** 「全选全部」用：返回当前筛选条件下的全部歌曲 ID（不受分页限制）。 */
router.get('/api/song-ids', async (req) => {
    const q = parseQuery(req.query);
    const playlistId = clampInt(q.playlist_id, 0, 0, Number.MAX_SAFE_INTEGER);
    const keyword = typeof q.q === 'string' ? q.q.trim().slice(0, 100) : '';
    const artist = typeof q.artist === 'string' ? q.artist.trim().slice(0, 100) : '';
    const album = typeof q.album === 'string' ? q.album.trim().slice(0, 100) : '';

    let songIds: number[];
    let capped = false;
    if (keyword || artist || album) {
        const items = await buildCandidateItems(keyword, artist, album, playlistId, 'added_at', 'desc');
        songIds = items.map((song) => song.id);
        capped = items.length >= MAX_SEARCH_CANDIDATES;
    } else {
        songIds = await collectSongIds(playlistId, MAX_ID_SCAN);
        capped = songIds.length >= MAX_ID_SCAN;
    }
    return jsonResponse({ song_ids: songIds, total: songIds.length, capped });
});

router.get('/api/facets', async (req) => {
    const q = parseQuery(req.query);
    if (q.refresh === '1') facetsCache = null;
    if (!facetsCache) {
        const songs = await scanRemoteSongs(MAX_SCAN, 'added_at', 'desc');
        const artistSet = new Set<string>();
        const albumSet = new Set<string>();
        for (const song of songs) {
            if (song.artist) artistSet.add(song.artist);
            if (song.album) albumSet.add(song.album);
        }
        const rawPlaylists = await songloft.playlists.list();
        const playlists = rawPlaylists
            .filter((p) => p.type === 'normal')
            .map((p) => ({ id: p.id, name: p.name, song_count: p.song_count }));
        facetsCache = {
            artists: Array.from(artistSet).sort(compareText),
            albums: Array.from(albumSet).sort(compareText),
            playlists,
            updatedAt: nowIso(),
        };
    }
    return jsonResponse(facetsCache);
});

router.post('/api/download', async (req) => {
    const { song_id } = parseRequestBody<{ song_id: number }>(req);
    const template = (await songloft.storage.get('path_template') as string) || DEFAULT_TEMPLATE;
    const embedMetadata = (await songloft.storage.get('embed_metadata')) ?? true;
    const convert = await convertOptionsFor(song_id, await loadConvertRules());

    const result = await songloft.songs.download(song_id, {
        path_template: template,
        embed_metadata: embedMetadata as boolean,
        ...convert,
    });
    return jsonResponse(result);
});

// ── 异步任务队列 ──────────────────────────────────────────────────────────

type TaskStatus = 'queued' | 'running' | 'done' | 'failed' | 'cancelled' | 'interrupted';

interface TaskResult {
    song_id: number;
    title: string;
    status: string;
    path?: string;
    error?: string;
    finished_at: string;
}

interface DownloadTask {
    id: string;
    status: TaskStatus;
    songIds: number[];
    results: TaskResult[];
    resultTruncated: boolean;
    current: number;
    total: number;
    success: number;
    failed: number;
    createdAt: string;
    startedAt: string;
    finishedAt: string | null;
    currentSongId: number | null;
    cancelRequested: boolean;
}

const tasks: DownloadTask[] = [];
let activeTaskId: string | null = null;
let taskSeq = 0;

function isTerminal(status: TaskStatus): boolean {
    return status !== 'queued' && status !== 'running';
}

function taskSummary(task: DownloadTask) {
    return {
        id: task.id,
        status: task.status,
        total: task.total,
        current: task.current,
        success: task.success,
        failed: task.failed,
        createdAt: task.createdAt,
        startedAt: task.startedAt,
        finishedAt: task.finishedAt,
        resultCount: task.results.length,
    };
}

/** 对前端隐藏 songIds：全选全部时它可能有几万项，轮询与详情都不需要。 */
function publicTask(task: DownloadTask) {
    return {
        id: task.id,
        status: task.status,
        results: task.results,
        resultTruncated: task.resultTruncated,
        current: task.current,
        total: task.total,
        success: task.success,
        failed: task.failed,
        createdAt: task.createdAt,
        startedAt: task.startedAt,
        finishedAt: task.finishedAt,
        currentSongId: task.currentSongId,
    };
}

function pushTaskResult(task: DownloadTask, result: TaskResult): void {
    task.results.push(result);
    if (task.results.length > MAX_TASK_RESULTS) {
        task.results.shift();
        task.resultTruncated = true;
    }
}

/** 只在状态迁移时落盘，不在进度轮询里反复写 storage。 */
async function persistTasks(): Promise<void> {
    try {
        const active = tasks.filter((task) => !isTerminal(task.status));
        const finishedCount = Math.max(0, MAX_TASK_HISTORY - active.length);
        const finished = tasks
            .filter((task) => isTerminal(task.status))
            .slice(-finishedCount);
        const snapshot = active.concat(finished).map((task) => ({ ...task, songIds: [] }));
        await songloft.storage.set('task_history', JSON.stringify(snapshot));
    } catch (e) {
        songloft.log.warn('[downloader] failed to persist task history: ' + String(e));
    }
}

async function restoreTasks(): Promise<void> {
    let stored: unknown;
    try {
        stored = await songloft.storage.get('task_history');
    } catch {
        return;
    }
    if (typeof stored !== 'string' || stored === '') return;
    let parsed: unknown;
    try {
        parsed = JSON.parse(stored);
    } catch {
        return;
    }
    if (!Array.isArray(parsed)) return;
    tasks.length = 0;
    for (const value of parsed) {
        const raw = value as Partial<DownloadTask>;
        if (!raw || typeof raw.id !== 'string' || !Array.isArray(raw.songIds)) continue;
        const status: TaskStatus = isTerminal(raw.status as TaskStatus)
            ? raw.status as TaskStatus
            : 'interrupted';
        tasks.push({
            id: raw.id,
            status,
            songIds: [],
            results: Array.isArray(raw.results) ? raw.results : [],
            resultTruncated: !!raw.resultTruncated,
            current: typeof raw.current === 'number' ? raw.current : 0,
            total: typeof raw.total === 'number' ? raw.total : 0,
            success: typeof raw.success === 'number' ? raw.success : 0,
            failed: typeof raw.failed === 'number' ? raw.failed : 0,
            createdAt: typeof raw.createdAt === 'string' ? raw.createdAt : nowIso(),
            startedAt: typeof raw.startedAt === 'string' ? raw.startedAt : '',
            finishedAt:
                status === 'interrupted'
                    ? nowIso()
                    : typeof raw.finishedAt === 'string'
                        ? raw.finishedAt
                        : null,
            currentSongId: null,
            cancelRequested: false,
        });
    }
    activeTaskId = null;
}

/** 间隔等待切成小片，让取消请求能在间隔期间立即生效。 */
async function waitInterval(task: DownloadTask, ms: number): Promise<void> {
    let waited = 0;
    while (waited < ms && !task.cancelRequested) {
        const step = Math.min(200, ms - waited);
        await new Promise<void>((resolve) => setTimeout(resolve, step));
        waited += step;
    }
}

async function runTask(task: DownloadTask): Promise<void> {
    const template = (await songloft.storage.get('path_template') as string) || DEFAULT_TEMPLATE;
    const embedMetadata = (await songloft.storage.get('embed_metadata')) ?? true;
    const downloadInterval = clampInt(await songloft.storage.get('download_interval'), 0, 0, 3600);
    const convertRules = await loadConvertRules();

    for (let i = 0; i < task.songIds.length; i++) {
        if (task.cancelRequested) break;
        const id = task.songIds[i];
        task.current++;
        task.currentSongId = id;
        let title = '';
        try {
            const song = await songloft.songs.getById(id);
            title = song ? song.title : '';
        } catch {
            title = '';
        }
        try {
            const convert = await convertOptionsFor(id, convertRules);
            const result = await songloft.songs.download(id, {
                path_template: template,
                embed_metadata: embedMetadata as boolean,
                ...convert,
            });
            const ok = !!result && result.status === 'ok';
            if (ok) task.success++;
            else task.failed++;
            pushTaskResult(task, {
                song_id: id,
                title,
                status: result && result.status ? result.status : 'failed',
                path: result && result.path ? result.path : undefined,
                error: result && result.error ? result.error : undefined,
                finished_at: nowIso(),
            });
        } catch (e) {
            task.failed++;
            pushTaskResult(task, {
                song_id: id,
                title,
                status: 'failed',
                error: e instanceof Error ? e.message : String(e),
                finished_at: nowIso(),
            });
        }
        if (i < task.songIds.length - 1 && downloadInterval > 0) {
            await waitInterval(task, downloadInterval * 1000);
        }
    }

    task.currentSongId = null;
    task.status = task.cancelRequested ? 'cancelled' : task.failed > 0 ? 'failed' : 'done';
    task.finishedAt = nowIso();
    activeTaskId = null;
    invalidateDataCaches();
    await persistTasks();
    await drainQueue();
}

/** 任务串行执行：同一时刻只有一个 running，其余保持 queued。 */
async function drainQueue(): Promise<void> {
    if (activeTaskId) return;
    const next = tasks.find((task) => task.status === 'queued');
    if (!next) return;
    activeTaskId = next.id;
    next.status = 'running';
    next.startedAt = nowIso();
    await persistTasks();
    try {
        await runTask(next);
    } catch (e) {
        const message = e instanceof Error ? e.message : String(e);
        songloft.log.error('[downloader] task crashed: ' + message);
        next.status = 'failed';
        next.failed++;
        pushTaskResult(next, {
            song_id: 0,
            title: '',
            status: 'failed',
            error: message,
            finished_at: nowIso(),
        });
        next.finishedAt = nowIso();
        activeTaskId = null;
        await persistTasks();
        await drainQueue();
    }
}

function enqueueTask(songIds: number[]): DownloadTask {
    const task: DownloadTask = {
        id: `task-${Date.now()}-${++taskSeq}`,
        status: 'queued',
        songIds: [...songIds],
        results: [],
        resultTruncated: false,
        current: 0,
        total: songIds.length,
        success: 0,
        failed: 0,
        createdAt: nowIso(),
        startedAt: '',
        finishedAt: null,
        currentSongId: null,
        cancelRequested: false,
    };
    tasks.push(task);
    void persistTasks();
    void drainQueue().catch((e) => songloft.log.error('[downloader] drainQueue: ' + String(e)));
    return task;
}

function parseSongIds(raw: unknown): number[] {
    if (!Array.isArray(raw)) return [];
    const ids: number[] = [];
    for (const value of raw) {
        if (typeof value !== 'number' || !Number.isFinite(value)) continue;
        const id = Math.trunc(value);
        if (id > 0 && ids.indexOf(id) < 0) ids.push(id);
    }
    return ids;
}

function clearFinishedTasks(): number {
    let removed = 0;
    for (let i = tasks.length - 1; i >= 0; i--) {
        if (isTerminal(tasks[i].status)) {
            tasks.splice(i, 1);
            removed++;
        }
    }
    void persistTasks();
    return removed;
}

router.post('/api/tasks', async (req) => {
    const body = parseRequestBody<{ song_ids?: unknown }>(req);
    const songIds = parseSongIds(body.song_ids);
    if (songIds.length === 0) {
        return jsonResponse({ error: 'song_ids is required' }, 400);
    }
    if (tasks.filter((task) => !isTerminal(task.status)).length >= 20) {
        return jsonResponse({ error: 'too many pending tasks' }, 429);
    }
    const task = enqueueTask(songIds);
    return jsonResponse({ task_id: task.id, total: task.total });
});

router.get('/api/tasks', async () => {
    const summaries = tasks
        .map((task, index) => ({ task, index }))
        .sort((a, b) => {
            const aActive = a.task.status === 'running' || a.task.status === 'queued';
            const bActive = b.task.status === 'running' || b.task.status === 'queued';
            if (aActive !== bActive) return aActive ? -1 : 1;
            return b.index - a.index;
        })
        .map((item) => taskSummary(item.task));
    const active = activeTaskId ? tasks.find((item) => item.id === activeTaskId) : undefined;
    return jsonResponse({ tasks: summaries, activeTaskId, activeTask: active ? publicTask(active) : null });
});

router.get('/api/tasks/:id', async (_req, params) => {
    const task = tasks.find((item) => item.id === params.id);
    if (!task) return jsonResponse({ error: 'task not found' }, 404);
    return jsonResponse({ task: publicTask(task) });
});

router.post('/api/tasks/:id/cancel', async (_req, params) => {
    const task = tasks.find((item) => item.id === params.id);
    if (!task) return jsonResponse({ error: 'task not found' }, 404);
    task.cancelRequested = true;
    if (task.status === 'queued') {
        task.status = 'cancelled';
        task.finishedAt = nowIso();
        void persistTasks();
    }
    return jsonResponse({ ok: true });
});

function removeTask(id: string): { ok: boolean; cancelled: boolean; removed: boolean } | null {
    const index = tasks.findIndex((item) => item.id === id);
    if (index < 0) return null;
    const task = tasks[index];
    if (task.status === 'running' || task.status === 'queued') {
        task.cancelRequested = true;
        if (task.status === 'queued') {
            task.status = 'cancelled';
            task.finishedAt = nowIso();
            void persistTasks();
        }
        return { ok: true, cancelled: true, removed: false };
    }
    tasks.splice(index, 1);
    void persistTasks();
    return { ok: true, cancelled: false, removed: true };
}

router.delete('/api/tasks/:id', async (_req, params) => {
    const result = removeTask(params.id);
    if (!result) return jsonResponse({ error: 'task not found' }, 404);
    return jsonResponse(result);
});

router.post('/api/tasks/:id/delete', async (_req, params) => {
    const result = removeTask(params.id);
    if (!result) return jsonResponse({ error: 'task not found' }, 404);
    return jsonResponse(result);
});

router.post('/api/tasks/clear-finished', async () => {
    const removed = clearFinishedTasks();
    return jsonResponse({ ok: true, removed });
});

// 旧端点保留为兼容别名，旧客户端升级前不会拿到 404。
router.post('/api/download-batch', async (req) => {
    const body = parseRequestBody<{ song_ids?: unknown }>(req);
    const songIds = parseSongIds(body.song_ids);
    if (songIds.length === 0) {
        return jsonResponse({ error: 'song_ids is required' }, 400);
    }
    const task = enqueueTask(songIds);
    return jsonResponse({ started: true, task_id: task.id, total: task.total });
});

router.get('/api/download-batch/progress', async () => {
    const task = activeTaskId ? tasks.find((item) => item.id === activeTaskId) : undefined;
    if (!task) return jsonResponse({ active: false });
    return jsonResponse({
        active: true,
        task_id: task.id,
        current: task.current,
        total: task.total,
        done: isTerminal(task.status),
        success: task.success,
        failed: task.failed,
        results: task.results,
    });
});

router.post('/api/download-batch/clear', async () => {
    const removed = clearFinishedTasks();
    return jsonResponse({ ok: true, removed });
});

async function syncAutoDownloadConfig() {
    const template = (await songloft.storage.get('path_template') as string) || DEFAULT_TEMPLATE;
    const embedMetadata = (await songloft.storage.get('embed_metadata')) ?? true;
    const autoDownload = (await songloft.storage.get('auto_download')) ?? false;
    const convertRules = await loadConvertRules();
    await songloft.songs.setAutoDownload({
        enabled: !!autoDownload,
        path_template: template,
        embed_metadata: !!embedMetadata,
        convert_rules: convertRules,
    });
}

globalThis.onInit = async () => {
    await restoreTasks();
    await syncAutoDownloadConfig();
};

globalThis.onHTTPRequest = async (req: HTTPRequest) => router.handle(req);
