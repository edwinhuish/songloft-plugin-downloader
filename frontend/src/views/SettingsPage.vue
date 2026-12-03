<script setup>
import { ref } from 'vue';
import AppBar from './AppBar.vue';
import SectionHead from './SectionHead.vue';
import StatusView from './StatusView.vue';
import SlInput from '../ui/SlInput.vue';
import SlSwitch from '../ui/SlSwitch.vue';
import SlSelect from '../ui/SlSelect.vue';
import SlButton from '../ui/SlButton.vue';
import SlIcon from '../ui/SlIcon.vue';
import SlMultiSelect from '../ui/SlMultiSelect.vue';
import { state, saveSettings, loadSettings, goMain, DEFAULT_TEMPLATE, tagRules } from '../store.js';
import { normalizeInterval, TARGET_FORMATS, QUALITIES, SOURCE_FORMATS } from '../api.js';

// 独立设置页：改完即存，所有保存请求统一经 persist() 给出轻量反馈。
// 页头三种打开方式都画；设置页是全屏覆盖层，主页始终挂在底下不丢状态。

const saveNotice = ref('');
let noticeTimer = null;

function persist() {
  const result = saveSettings();
  if (!result || typeof result.then !== 'function') return;
  result.then(() => {
    saveNotice.value = '已保存';
    if (noticeTimer) clearTimeout(noticeTimer);
    noticeTimer = setTimeout(() => {
      saveNotice.value = '';
    }, 1600);
  });
}

function onSwitch(key, value) {
  state.settings[key] = value;
  persist();
}

function onIntervalCommit() {
  const normalized = String(normalizeInterval(state.settings.downloadInterval));
  if (normalized !== state.settings.downloadInterval) {
    state.settings.downloadInterval = normalized;
  }
  persist();
}

const sourceOptions = SOURCE_FORMATS.map((value) => ({ value, label: value }));
const targetOptions = TARGET_FORMATS.map((value) => ({ value, label: value.toUpperCase() }));
const qualityOptions = QUALITIES.filter(Boolean).map((value) => ({
  value,
  label: `${value} kbps`,
}));

function onRuleField(index, key, value) {
  state.settings.convertRules[index][key] = value;
  persist();
}

function addRule() {
  const rule = tagRules([{ sources: [], target: 'm4a', quality: '' }])[0];
  state.settings.convertRules.push(rule);
  persist();
}

function removeRule(index) {
  state.settings.convertRules.splice(index, 1);
  persist();
}

// 自定义指针拖拽：HTML5 拖放的幽灵图像与光标有固定偏移且无法实时控制。
const drag = ref(null);
const rowEls = new Map();

function setRowEl(uid, el) {
  if (el) rowEls.set(uid, el);
  else rowEls.delete(uid);
}

function onRulePointerDown(index, event) {
  if (event.button !== 0) return;
  const rules = state.settings.convertRules;
  const rects = rules.map((rule) => {
    const el = rowEls.get(rule._uid);
    return el ? el.getBoundingClientRect() : null;
  });
  if (!rects[index]) return;
  const rect = rects[index];
  drag.value = {
    from: index,
    to: index,
    startX: event.clientX,
    startY: event.clientY,
    dx: 0,
    dy: 0,
    rects,
    rowHeight: rect.height,
    gap: rects.length > 1 ? rects[1].top - rects[0].bottom : 0,
  };
  if (event.currentTarget.setPointerCapture) {
    event.currentTarget.setPointerCapture(event.pointerId);
  }
  document.addEventListener('pointermove', onRulePointerMove);
  document.addEventListener('pointerup', onRulePointerUp);
  document.addEventListener('pointercancel', onRulePointerUp);
  event.preventDefault();
}

function resolveDropIndex(d, dx, dy) {
  const centerY = d.rects[d.from].top + d.rowHeight / 2 + dy;
  for (let i = 0; i < d.rects.length; i++) {
    if (centerY < d.rects[i].top + d.rects[i].height / 2) return i;
  }
  return d.rects.length - 1;
}

function onRulePointerMove(event) {
  const d = drag.value;
  if (!d) return;
  d.dx = event.clientX - d.startX;
  d.dy = event.clientY - d.startY;
  d.to = resolveDropIndex(d, d.dx, d.dy);
  event.preventDefault();
}

function onRulePointerUp(event) {
  const d = drag.value;
  document.removeEventListener('pointermove', onRulePointerMove);
  document.removeEventListener('pointerup', onRulePointerUp);
  document.removeEventListener('pointercancel', onRulePointerUp);
  if (!d) return;
  if (event && typeof event.clientY === 'number') {
    d.to = resolveDropIndex(d, event.clientX - d.startX, event.clientY - d.startY);
  }
  drag.value = null;
  if (d.to === d.from) return;
  const rules = state.settings.convertRules;
  const [moved] = rules.splice(d.from, 1);
  rules.splice(d.to, 0, moved);
  persist();
}

function rowStyle(index) {
  const d = drag.value;
  if (!d) return {};
  if (index === d.from) {
    return {
      position: 'relative',
      zIndex: 40,
      transform: `translate3d(${d.dx}px, ${d.dy}px, 0) scale(1.01)`,
    };
  }
  const step = d.rowHeight + d.gap;
  let shift = 0;
  if (d.from < d.to && index > d.from && index <= d.to) shift = -step;
  else if (d.from > d.to && index >= d.to && index < d.from) shift = step;
  return shift ? { transform: `translate3d(0, ${shift}px, 0)` } : {};
}
</script>

<template>
  <div class="dl-page-overlay dl-settings-overlay">
    <div class="dl-settings-appbar">
      <div class="dl-settings-appbar-inner">
        <AppBar title="下载设置" subtitle="修改后立即保存，无需手动确认" back @back="goMain" />
      </div>
    </div>

    <div class="dl-overlay-body dl-settings-body">
      <Transition name="dl-save">
        <div v-if="saveNotice" class="dl-save-badge"><SlIcon name="check" /> {{ saveNotice }}</div>
      </Transition>

      <template v-if="state.settingsError">
        <div class="card dl-card dl-modern-card">
          <div class="dl-card-body">
            <StatusView
              variant="error"
              title="读取设置失败"
              :detail="state.settingsError"
              retry
              @retry="loadSettings"
            />
          </div>
        </div>
      </template>

      <template v-else-if="!state.settingsLoaded">
        <div class="card dl-card dl-modern-card">
          <div class="dl-card-body">
            <StatusView variant="loading" title="正在读取设置…" />
          </div>
        </div>
      </template>

      <template v-else>
        <SectionHead
          icon="folder"
          title="路径与命名"
          detail="决定下载到服务端音乐目录的哪个位置"
        />
        <div class="card dl-card dl-modern-card">
          <div class="dl-card-body">
            <div class="dl-field">
              <label class="dl-label">路径模板</label>
              <SlInput
                v-model="state.settings.pathTemplate"
                :placeholder="DEFAULT_TEMPLATE"
                aria-label="路径模板"
                @change="persist"
              />
              <div class="dl-hint">
                相对音乐库目录的保存路径，无需写扩展名（系统自动补全）。可用变量：{title}
                标题（必填）、{artist} 艺术家、{album} 专辑、{year} 年份、{genre}
                流派。留空则使用默认值 {{ DEFAULT_TEMPLATE }}。
              </div>
            </div>
          </div>
        </div>

        <SectionHead icon="download" title="下载行为" detail="控制批量下载的节奏与文件元数据" />
        <div class="card dl-card dl-modern-card">
          <div class="dl-card-body">
            <div class="dl-field dl-field-inline">
              <div class="dl-field-copy">
                <label class="dl-label">批量下载间隔</label>
                <div class="dl-hint">0 表示无间隔；建议 1–5 秒，减少服务器负载。</div>
              </div>
              <div class="dl-input-unit">
                <SlInput
                  v-model="state.settings.downloadInterval"
                  type="number"
                  placeholder="0"
                  aria-label="批量下载间隔"
                  @change="onIntervalCommit"
                />
                <span>秒</span>
              </div>
            </div>

            <div class="dl-switch-row dl-modern-switch">
              <span class="dl-switch-icon"><SlIcon name="check" /></span>
              <div class="dl-switch-label">
                <span class="dl-switch-title">嵌入元数据</span>
                <span class="dl-switch-sub">写入标题、艺术家、封面等到音频文件标签</span>
              </div>
              <SlSwitch
                class="dl-switch-control"
                :model-value="state.settings.embedMetadata"
                aria-label="嵌入元数据"
                @update:model-value="onSwitch('embedMetadata', $event)"
              />
            </div>

            <div class="dl-switch-row dl-modern-switch">
              <span class="dl-switch-icon"><SlIcon name="cloud" /></span>
              <div class="dl-switch-label">
                <span class="dl-switch-title">播放时自动下载</span>
                <span class="dl-switch-sub">播放网络歌曲时自动保存到本地（仅限插件来源歌曲）</span>
              </div>
              <SlSwitch
                class="dl-switch-control"
                :model-value="state.settings.autoDownload"
                aria-label="播放时自动下载"
                @update:model-value="onSwitch('autoDownload', $event)"
              />
            </div>
            <div class="dl-hint dl-hint-box">
              自动下载同样应用下方的格式转换规则；旧版宿主会忽略规则并保留源格式。
            </div>
          </div>
        </div>

        <SectionHead icon="sort" title="格式转换" detail="从上到下匹配，命中第一条即生效" />
        <div class="card dl-card dl-modern-card">
          <div class="dl-card-body">
            <div class="dl-field">
              <TransitionGroup name="dl-rule" tag="div" class="dl-rule-list">
                <div
                  v-for="(rule, index) in state.settings.convertRules"
                  :key="rule._uid"
                  :ref="(el) => setRowEl(rule._uid, el)"
                  class="dl-rule-row"
                  :class="{ 'dl-rule-row--dragging': drag && drag.from === index }"
                  :style="rowStyle(index)"
                >
                  <div class="dl-rule-cell dl-rule-cell--drag">
                    <div class="dl-rule-control">
                      <SlIcon
                        name="drag"
                        class="dl-drag-handle"
                        title="按住拖动排序"
                        @pointerdown="onRulePointerDown(index, $event)"
                      />
                    </div>
                  </div>
                  <div class="dl-rule-cell dl-rule-cell--source">
                    <label class="dl-label">源格式（可多选）</label>
                    <SlMultiSelect
                      :model-value="rule.sources"
                      :options="sourceOptions"
                      placeholder="选择源格式"
                      :aria-label="`第 ${index + 1} 条规则的源格式`"
                      @update:model-value="onRuleField(index, 'sources', $event)"
                    />
                  </div>
                  <div class="dl-rule-cell">
                    <label class="dl-label">目标格式</label>
                    <SlSelect
                      :model-value="rule.target"
                      :options="targetOptions"
                      placeholder="选择格式"
                      :aria-label="`第 ${index + 1} 条规则的目标格式`"
                      @update:model-value="onRuleField(index, 'target', $event)"
                    />
                  </div>
                  <div class="dl-rule-cell">
                    <label class="dl-label">码率</label>
                    <SlSelect
                      :model-value="rule.quality"
                      :options="qualityOptions"
                      placeholder="默认（最高质量）"
                      :aria-label="`第 ${index + 1} 条规则的码率`"
                      @update:model-value="onRuleField(index, 'quality', $event)"
                    />
                  </div>
                  <div class="dl-rule-cell dl-rule-cell--delete">
                    <div class="dl-rule-control">
                      <SlButton variant="plain" label="删除" @click="removeRule(index)" />
                    </div>
                  </div>
                </div>
              </TransitionGroup>

              <div v-if="state.settings.convertRules.length === 0" class="dl-rule-empty">
                当前没有转换规则，下载将保留源格式。
              </div>

              <div class="dl-rule-actions">
                <SlButton variant="tinted" icon="add" label="添加规则" @click="addRule" />
              </div>

              <div class="dl-hint">
                拖动左侧手柄可调整顺序，一条规则可多选源格式，其中任一命中即生效。目标格式支持
                mp3 / m4a / ogg / flac / wav，码率留空为最高质量。
              </div>
              <div class="dl-hint">
                转码由宿主 FFmpeg 完成；宿主缺少 FFmpeg 或转码失败时保留原格式，不会阻断下载。
              </div>
            </div>
          </div>
        </div>
      </template>
    </div>
  </div>
</template>
