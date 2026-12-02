/// <reference types="@songloft/plugin-sdk" />
import { jsonResponse, createRouter, parseQuery } from '@songloft/plugin-sdk';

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

router.get('/api/settings', async () => {
    const template = (await songloft.storage.get('path_template') as string) || DEFAULT_TEMPLATE;
    const embedMetadata = (await songloft.storage.get('embed_metadata')) ?? true;
    const downloadInterval = (await songloft.storage.get('download_interval')) as number ?? 0;
    const autoDownload = (await songloft.storage.get('auto_download')) ?? false;
    const convertRules = await loadConvertRules();
    return jsonResponse({ path_template: template, embed_metadata: embedMetadata, download_interval: downloadInterval, auto_download: autoDownload, convert_rules: convertRules });
});

router.post('/api/settings', async (req) => {
    const body = JSON.parse(req.body);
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
    // 传了 playlist_id → 只取该歌单内的 remote 歌曲；否则取全部 remote 歌曲
    const playlistId = q.playlist_id ? parseInt(q.playlist_id) : 0;
    let songs: any[];
    if (playlistId > 0) {
        songs = await songloft.playlists.getSongs(playlistId);
    } else {
        const limit = parseInt(q.limit || '50');
        const offset = parseInt(q.offset || '0');
        songs = await songloft.songs.list({ limit, offset });
    }
    const remoteSongs = songs.filter((s: any) => s.type === 'remote');
    return jsonResponse({ songs: remoteSongs, total: remoteSongs.length });
});

router.post('/api/download', async (req) => {
    const { song_id } = JSON.parse(req.body);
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

interface BatchResult {
    song_id: number;
    path?: string;
    status: string;
    error?: string;
}

let batchTask: { results: BatchResult[]; current: number; total: number; done: boolean } | null = null;

router.post('/api/download-batch', async (req) => {
    const { song_ids } = JSON.parse(req.body) as { song_ids: number[] };
    if (!song_ids || song_ids.length === 0) {
        return jsonResponse({ error: 'song_ids is required' }, 400);
    }

    const template = (await songloft.storage.get('path_template') as string) || DEFAULT_TEMPLATE;
    const embedMetadata = (await songloft.storage.get('embed_metadata')) ?? true;
    const downloadInterval = (await songloft.storage.get('download_interval')) as number ?? 0;
    const convertRules = await loadConvertRules();

    batchTask = { results: [], current: 0, total: song_ids.length, done: false };

    (async () => {
        for (let i = 0; i < song_ids.length; i++) {
            if (!batchTask) break;
            const id = song_ids[i];
            batchTask.current++;
            try {
                const convert = await convertOptionsFor(id, convertRules);
                const result = await songloft.songs.download(id, {
                    path_template: template,
                    embed_metadata: embedMetadata as boolean,
                    ...convert,
                });
                batchTask.results.push({ song_id: id, ...result });
            } catch (e: any) {
                batchTask.results.push({ song_id: id, status: 'failed', error: e.message });
            }
            // 添加下载间隔（如果不是最后一首）
            if (i < song_ids.length - 1 && downloadInterval > 0) {
                await new Promise(resolve => setTimeout(resolve, downloadInterval * 1000));
            }
        }
        if (batchTask) batchTask.done = true;
    })();

    return jsonResponse({ started: true, total: song_ids.length });
});

router.get('/api/download-batch/progress', async () => {
    if (!batchTask) {
        return jsonResponse({ active: false });
    }
    const success = batchTask.results.filter(r => r.status === 'ok').length;
    const failed = batchTask.results.filter(r => r.status === 'failed').length;
    return jsonResponse({
        active: true,
        current: batchTask.current,
        total: batchTask.total,
        done: batchTask.done,
        success,
        failed,
        results: batchTask.results,
    });
});

router.post('/api/download-batch/clear', async () => {
    batchTask = null;
    return jsonResponse({ ok: true });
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
    await syncAutoDownloadConfig();
};

globalThis.onHTTPRequest = async (req: HTTPRequest) => router.handle(req);
