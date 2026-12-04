# Songloft 歌曲下载插件

将用户自有网络存储（NAS、WebDAV、Subsonic 等）中的歌曲下载到 Songloft 服务端本地。

## 使用场景

Songloft 通过 WebDAV、Subsonic 等插件可以接入用户自己的网络音乐库。这些歌曲以 `remote` 类型存储在数据库中，播放时服务端从用户的网络存储实时拉取音频流。

本插件的作用是将这些**来自用户自有网络存储**的歌曲下载到服务端本地 `music_path` 目录，转为 `local` 类型。适用场景：

- 家里的 NAS 通过 WebDAV 挂载，希望将歌曲固化到 Songloft 服务端，脱离对 NAS 在线的依赖
- Subsonic 服务器上的音乐库，希望迁移到 Songloft 本地管理
- 网络存储不稳定或带宽有限，想避免每次播放都远程拉取

> **本插件仅适用于用户自有的本地网络资源**（WebDAV、Subsonic、SMB 等），不支持也不应用于第三方音乐平台的歌曲下载。

### 典型流程

```
用户的 NAS / WebDAV / Subsonic
        │
   (音源插件导入)
        │
        ▼
Songloft 数据库（type=remote, url 指向用户自有存储）
        │
  (歌曲下载插件)
        │
        ▼
Songloft 服务端 music_path 本地目录（type=local）
```

### 示例

假设你通过 DAV 插件挂载了家里 NAS 的 WebDAV 共享（`http://192.168.1.100:5005/dav/music`），导入了一批歌曲：

| 字段 | 值 |
|------|-----|
| title |Erta Strada |
| artist | My Band |
| album | Demo Album |
| type | remote |
| plugin_entry_path | dav |
| source_data | `{"configName":"家庭NAS","path":"/music/My Band/Terra Strada.flac"}` |

使用本插件下载后（路径模板 `{artist}-{album}/{title}`）：

| 字段 | 值 |
|------|-----|
| type | **local** |
| file_path | `/data/music/My Band-Demo Album/Terra Strada.flac` |
| plugin_entry_path | *(已清空)* |
| source_data | *(已清空)* |

歌曲文件已存储在服务端本地，不再依赖 NAS 在线。

又如通过 Subsonic 插件接入了另一台 Navidrome 服务器（`http://192.168.1.200:4533`），想把歌曲迁移到本机：

| 字段 | 下载前 | 下载后 |
|------|--------|--------|
| type | remote | **local** |
| plugin_entry_path | subsonic | *(清空)* |
| file_path | *(空)* | `/data/music/Artist-Album/Song.mp3` |

## 安装

从 Songloft 插件市场安装，或手动构建：

```bash
cd jsplugins-src/songloft-plugin-downloader
pnpm install
pnpm run build
# 产物：dist/song-downloader.jsplugin.zip
```

将 zip 文件上传到 Songloft 的「JS 插件」管理页面即可。

## 使用说明

1. 打开插件页面，默认按**加入时间倒序**加载首批 **200 首** `remote` 歌曲；滚动到列表底部会自动加载下一页，页脚显示「已加载全部 N 首」。
2. **搜索 / 筛选 / 排序**（列表上方命令栏）：
   - 搜索框防抖 300ms，可同时搜索歌名、歌手、专辑和**歌单名**；命中的歌单成员会并入搜索结果。输入时还会给出歌单/歌手/专辑建议，点击建议即可一键设为筛选条件。
   - 歌单、歌手、专辑三个筛选维度可叠加；筛选与排序都在服务端生效，翻页不影响结果顺序。
   - 排序支持：最新加入（默认）、最早加入、歌名 A–Z、歌手 A–Z、专辑 A–Z。
3. 勾选歌曲后点击「下载」，任务会进入**异步任务队列**；可同时提交多个任务，队列串行执行。
4. 顶栏的任务按钮（有进行中任务时显示角标）打开任务抽屉，可查看任务列表、取消/删除任务、清空已完成任务，并查看逐首结果（目标路径或失败原因、完成时间）。
5. **设置**（右上角齿轮）：改完即存，无需保存按钮。
   - **路径模板**：控制下载后的目录结构，默认 `{artist}-{album}/{title}`
     - 支持占位符：`{title}`（必填）、`{artist}`、`{album}`、`{year}`、`{genre}`
     - 示例：`{artist}/{album}/{title}` → `My Band/Demo Album/Terra Strada.flac`
   - **嵌入元数据**：是否将标题、艺术家、专辑、封面等写入音频文件标签（MP3/FLAC）
   - **播放时自动下载**：同样按格式转换规则转码（需宿主支持 `convert_rules`，旧宿主会忽略规则并保留源格式）
   - **格式转换**：配置下载时的转码规则（见下节），默认预置 `mov → m4a`

### 任务队列

- 任务状态：`queued`（排队）、`running`（下载中）、`done`（完成）、`failed`（有失败）、`cancelled`（已取消）、`interrupted`（插件重启后中断）。
- 取消在两首歌之间生效；下载间隔等待期间也会检查取消请求。
- 任务历史（含逐首结果，最多 200 条）写入插件存储，重启后保留最近 50 个任务；运行中的任务重启后标记为 `interrupted`。
- 旧端点 `/api/download-batch*` 保留为兼容别名，内部转发到新任务队列。

### 前端插件 API

| 端点 | 用途 |
|------|------|
| `GET /api/songs?limit=200&offset=0&sort=added_at&order=desc&playlist_id=&q=&artist=&album=` | 分页歌曲；返回 `{ songs, hasMore, nextOffset, count, scope, sort, order }` |
| `GET /api/song-ids?playlist_id=&q=&artist=&album=` | 当前筛选条件下的全部歌曲 ID（「全选全部」用），返回 `{ song_ids, total, capped }` |
| `GET /api/facets` | 歌手/专辑/歌单候选，供筛选与搜索建议使用；`?refresh=1` 强制重扫 |
| `GET /api/playlists` | 歌单列表 |
| `POST /api/tasks` | 创建下载任务，请求 `{ song_ids }`，返回 `{ task_id, total }` |
| `GET /api/tasks` | 任务摘要与活动任务详情 |
| `GET /api/tasks/:id` | 单个任务详情（逐首结果） |
| `POST /api/tasks/:id/cancel` | 请求取消任务 |
| `DELETE /api/tasks/:id` 或 `POST /api/tasks/:id/delete` | 删除任务（运行中则先取消） |
| `POST /api/tasks/clear-finished` | 清空已结束任务 |

### 格式转换规则

插件在**下载时**按规则把音频转成标准容器，底层使用宿主服务的 FFmpeg（通过 `songs.download` 的 `format`/`quality` 参数）。设置页的「格式转换」分区可自由增加、修改、删除规则，拖动左侧手柄可调整顺序，修改后立即保存，无需额外保存按钮。

每条规则包含三个字段：

| 字段 | 说明 |
|------|------|
| 源格式（多选） | 在下拉列表中多选，其中任一命中即生效 |
| 目标格式 | `mp3` / `m4a` / `ogg` / `flac` / `wav` |
| 码率 | 留空为最高质量，或 `128` / `192` / `320` kbps |

可选源格式：`mov` / `mp4` / `m4v` / `webm` / `mkv` / `avi` / `flac` / `mp3` / `m4a` / `aac` / `ogg` / `wav` / `wma`。

匹配顺序：按规则列表**从上到下**取第一条命中的规则。源格式依次从歌曲的 `format` 字段、URL 扩展名、`source_data` 里的路径扩展名识别；没有命中任何规则时保留源格式，不转码。

典型配置：

- `mov → m4a`（默认预置）：把视频容器里的音轨转成标准音频容器，便于刮削封面和歌词
- `flac → mp3`，码率 `320`：减小体积、提高兼容性

注意事项：

- 转码依赖宿主已安装 FFmpeg；宿主缺少 FFmpeg 或转码失败时**保留原格式，不阻断下载**
- 规则没有启用开关，列表中所有规则都参与匹配；旧版本中禁用的规则升级后会变为启用
- 「播放时自动下载」同样按上述规则转码；需宿主支持 `convert_rules` 配置，旧宿主会忽略规则并保留源格式
- 规则数量通常很小，批量下载时只对每首歌做一次本地匹配，不会带来明显开销

## 所需权限

| 权限 | 用途 |
|------|------|
| `storage` | 存储插件设置（路径模板、元数据开关、格式转换规则） |
| `songs.read` | 读取歌曲列表 |
| `songs.write` | 下载后更新歌曲类型和路径 |
| `playlists.read` | 读取歌单列表及歌单内歌曲（用于按歌单筛选） |

## 注意事项

- 下载目标目录固定为服务端的 `music_path`（通过 Songloft 设置页配置的音乐目录）
- 下载后歌曲变为 `local` 类型，原有的插件来源信息会被清除
- 如果服务端已有该歌曲的透明缓存，下载时会直接复制缓存文件，无需重新拉取
- 仅支持 `remote` 类型歌曲，`local` 和 `radio` 类型不可下载
- M4A/OGG 格式的元数据嵌入暂不支持，会自动跳过（不影响下载本身）

## 开发

```bash
npm install
npm run dev    # 开发模式（热重载）
npm run build  # 构建生产版本 → dist/downloader.jsplugin.zip
```

### 目录结构

```
src/main.ts          后端插件逻辑（QuickJS 沙盒内运行，分页/搜索/任务队列与 /api/* 路由）
frontend/            前端源码（Vue 3 + Vite）
  src/api.js         调用后端 /api/* 的薄封装（分页、facets、任务 CRUD）
  src/store.js       全局状态与 actions（分页加载器、竞态序号、任务轮询）
  src/layout.js      打开方式判定（tab/fullscreen/browser）与 resize 钩子
  src/style.css      基础布局与宿主组件对齐
  src/modern.css     主页命令栏/列表现代样式
  src/tasks.css      任务队列与任务抽屉样式
  src/settings.css   设置页现代样式
  src/ui/            表单控件薄包装（统一走宿主 components.css 组件类）
  src/views/         业务区块（SearchBox/SortMenu/TasksDrawer/TaskDetail 等）
  public/icon.svg    插件图标（Vite 原样拷到产物根）
static/              ⚠️ Vite 产物（build.outDir），**已 gitignore，不要手改**
```

**`static/` 不再手写。** `npm run build` 时 `@songloft/plugin-builder` 会先在 `frontend/`
里跑 `npm install`（仅当 `node_modules` 缺失）+ `npm run build`，Vite 把产物写进 `static/`，
然后 builder 继续处理（esbuild 重打成 IIFE、注入内容 hash）。

因此 **`@songloft/plugin-builder` 必须 ≥ 2.13.1** —— `frontend/` 构建钩子是那个版本才有的。
更早的版本会**静默跳过**整个前端构建，产出一个没有前端资源的包。

`frontend/vite.config.js` 里有三条不能改的约束（产物必须是单个 `js/app.js`、文件名不带
hash、HTML 引用必须是 `static/xxx` 形式），每条的理由都写在那个文件的头注释里。

### 本地反复构建时记得 `rm -rf dist`

builder 的临时目录是 `dist/_build/`（`@songloft/plugin-builder` 2.13.1 的
`buildDir = join(outDir, '_build')`），它只 `mkdirSync(recursive)` **不清理**，而往
`dist/_build/static/` 是用增量拷贝（`cpSync`）。所以本地改过 CSS/JS 之后重新构建，
上一次那份**带旧内容 hash 的文件会残留**并一起被打进 zip —— 表现是包里出现两个
`style.<hash>.css`。`index.html` 引用的仍是新的那份，功能不受影响，只是包白白变大、看着费解。

```bash
rm -rf dist && npm run build   # 本地要产出干净的包时这么跑
```

CI 是全新 checkout、`dist/` 不会预先存在，所以**正式发布不受影响**。

## License

Apache-2.0
