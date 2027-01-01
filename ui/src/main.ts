import {
  App,
  applyDocumentTheme,
  applyHostStyleVariables,
} from '@modelcontextprotocol/ext-apps';

type ModuleMode = 'off' | 'monitor' | 'protect';
type Lang = 'zh' | 'en';

interface CustomRule {
  id: string;
  name: string;
  enabled: boolean;
  source?: 'user' | 'file';
  metric: string;
  operator: string;
  threshold: number;
  textPattern: string;
  minOutTok: number;
  modelFilter: string;
  message: string;
}

interface WatchdogConfig {
  updatedAt: number;
  locale?: string;
  hostLocale?: string;
  modes: Record<string, ModuleMode>;
  params: Record<string, number>;
  customRules: CustomRule[];
}

interface CaseCardView {
  index: number;
  id: string;
  title: string;
  subtitle: string;
  mode: ModuleMode;
  allowProtect: boolean;
  monitorDesc: string;
  protectDesc?: string;
  hits7d: number;
  statusPill?: { text: string; tone: 'ok' | 'warn' | 'crit' | 'neutral' };
  options?: Array<{
    paramKey: string;
    label: string;
    value: number;
    choices: Array<{ value: number; label: string }>;
  }>;
}

interface SessionSummary {
  conversationId: string;
  shortId: string;
  isSubagent: boolean;
  subagentType?: string;
  lastActiveTs: number;
  idleMinutes: number;
  turnCount: number;
  modelLabel: string;
  modelStr: string;
  lastTotalIn: number;
  lastCachedIn: number;
  lastUncachedIn: number;
  avgThinkRatioPct: number;
  zeroThinkTurns: number;
  recentRatiosPct: number[];
  needsCompact: boolean;
  statusTag: 'healthy' | 'cold_risk' | 'anomaly';
  statusText: string;
}

interface DailyTrendPoint {
  date: string;
  requests: number;
  thinkRatioPct: number;
  medTtftSec: number;
  p90TtftSec: number;
  zeroThinkCount: number;
  coldOver64k: number;
}

interface RoutePairStat {
  modelLabel: string;
  modelStr: string;
  count: number;
  thinkRatioPct: number;
  zeroThinkCount: number;
  medDecodeTps: number;
  mismatch: boolean;
  mismatchNote: string;
}

interface WatchdogEvent {
  ts: string;
  unixTs: number;
  module: string;
  mode: string;
  action: string;
  severity: string;
  conversationId?: string;
  modelLabel?: string;
  modelStr?: string;
  summary: string;
  summaryEn?: string;
  detail?: string;
}

interface DashboardSnapshot {
  lazyLoad?: boolean;
  forceRefresh?: boolean;
  generatedAt: number;
  syncMs: number;
  cachedDbCount: number;
  reindexedDbCount: number;
  totalTurns: number;
  overallStatus: 'healthy' | 'warning' | 'critical';
  headline: string;
  subheadline: string;
  standaloneGuardInstalled: boolean;
  schemaHealthy: boolean;
  probe: {
    proTarget: string;
    flashTarget: string;
    flashLiteTarget: string;
    bugActive: boolean;
    probeKnown: boolean;
    checkedAt: number;
  };
  kpi7d: {
    requests: number;
    thinkRatioPct: number;
    baselineThinkRatioPct: number;
    strictZeroSessions: number;
    strictZeroTurns: number;
    adaptiveZeroSessions: number;
    adaptiveZeroTurns: number;
    coldLargeCount: number;
    medTtftSec: number;
    medDecodeTps: number;
    variantMismatchCount: number;
  };
  config: WatchdogConfig;
  cases: CaseCardView[];
  sessions: SessionSummary[];
  dailyTrends: DailyTrendPoint[];
  trendsByModel: Record<string, DailyTrendPoint[]>;
  routePairs: RoutePairStat[];
  events: WatchdogEvent[];
}

interface BacktestResult {
  rule: CustomRule;
  windowDays: number;
  totalChecked: number;
  matchedCount: number;
  matchRatePct: number;
  samples: Array<{
    ts: number;
    conversationId: string;
    modelLabel: string;
    modelStr: string;
    uncachedIn: number;
    outTok: number;
    thinkTok: number;
    thinkRatio: number;
    ttftSec: number;
  }>;
}

// Unified 16x16 1.6px-stroke monochrome vector SVG icon set (zero emojis)
const ICON = {
  brand: `<svg class="icon" viewBox="0 0 16 16" aria-hidden="true"><path d="M8 1.75 13 3.6v3.9c0 3.25-2.15 5.85-5 6.85-2.85-1-5-3.6-5-6.85V3.6L8 1.75Z"/><path d="M4.6 8.2h1.7l.95-2.2 1.45 4 1.05-1.8h1.65"/></svg>`,
  refresh: `<svg class="icon" viewBox="0 0 16 16" aria-hidden="true"><path d="M13.25 8A5.25 5.25 0 1 1 11.7 4.3"/><path d="M13.25 2.75v2.6h-2.6"/></svg>`,
  route: `<svg class="icon" viewBox="0 0 16 16" aria-hidden="true"><circle cx="4" cy="4" r="1.5"/><circle cx="12" cy="4" r="1.5"/><circle cx="12" cy="12" r="1.5"/><path d="M5.5 4h5M4 5.5v2a2.5 2.5 0 0 0 2.5 2.5h1.5a2 2 0 0 1 2 2h.5"/></svg>`,
  layers: `<svg class="icon" viewBox="0 0 16 16" aria-hidden="true"><path d="M8 2.25 13.75 5.2 8 8.15 2.25 5.2 8 2.25Z"/><path d="m2.25 8.1 5.75 2.95 5.75-2.95"/><path d="m2.25 11 5.75 2.95L13.75 11"/></svg>`,
  cpu: `<svg class="icon" viewBox="0 0 16 16" aria-hidden="true"><rect x="4" y="4" width="8" height="8" rx="1.5"/><path d="M6.5 4V2.25M9.5 4V2.25M6.5 13.75V12M9.5 13.75V12M4 6.5H2.25M4 9.5H2.25M13.75 6.5H12M13.75 9.5H12"/></svg>`,
  fileCheck: `<svg class="icon" viewBox="0 0 16 16" aria-hidden="true"><path d="M9.5 2.25H4.75A1.5 1.5 0 0 0 3.25 3.75v8.5a1.5 1.5 0 0 0 1.5 1.5h6.5a1.5 1.5 0 0 0 1.5-1.5V5.5L9.5 2.25Z"/><path d="M9.25 2.25V5.5h3.5"/><path d="m6.2 9.4 1.35 1.35 2.45-2.5"/></svg>`,
  server: `<svg class="icon" viewBox="0 0 16 16" aria-hidden="true"><rect x="2.5" y="2.75" width="11" height="4.25" rx="1.2"/><rect x="2.5" y="9" width="11" height="4.25" rx="1.2"/><circle cx="4.75" cy="4.88" r=".65" fill="currentColor" stroke="none"/><circle cx="4.75" cy="11.12" r=".65" fill="currentColor" stroke="none"/></svg>`,
  sliders: `<svg class="icon" viewBox="0 0 16 16" aria-hidden="true"><path d="M2.5 4.5h7M11.5 4.5h2M2.5 8h2.5M7 8h6.5M2.5 11.5h5.5M10 11.5h3.5"/><circle cx="10.5" cy="4.5" r="1.25"/><circle cx="6" cy="8" r="1.25"/><circle cx="9" cy="11.5" r="1.25"/></svg>`,
  alert: `<svg class="icon" viewBox="0 0 16 16" aria-hidden="true"><path d="M7.13 3.1a1 1 0 0 1 1.74 0l4.86 8.5a1 1 0 0 1-.87 1.5H3.14a1 1 0 0 1-.87-1.5l4.86-8.5Z"/><path d="M8 6.5v2.75"/><circle cx="8" cy="11.2" r=".55" fill="currentColor" stroke="none"/></svg>`,
  check: `<svg class="icon icon-sm" viewBox="0 0 16 16" aria-hidden="true"><path d="m3.5 8.2 3 3 6-6.2"/></svg>`,
  copy: `<svg class="icon icon-sm" viewBox="0 0 16 16" aria-hidden="true"><rect x="5.5" y="5.5" width="8" height="8" rx="1.5"/><path d="M10.5 5.5V4a1.5 1.5 0 0 0-1.5-1.5H4A1.5 1.5 0 0 0 2.5 4v5A1.5 1.5 0 0 0 4 10.5h1.5"/></svg>`,
  attach: `<svg class="icon icon-sm" viewBox="0 0 16 16" aria-hidden="true"><path d="m13.2 7.4-5.4 5.4a3.2 3.2 0 0 1-4.5-4.5l5.6-5.6a2.1 2.1 0 1 1 3 3l-5.5 5.5a1 1 0 0 1-1.4-1.4l4.8-4.8"/></svg>`,
  history: `<svg class="icon icon-sm" viewBox="0 0 16 16" aria-hidden="true"><path d="M2.75 8a5.25 5.25 0 1 0 1.4-3.58L2.75 5.75"/><path d="M2.75 3v2.75H5.5"/><path d="M8 5.25V8l1.9 1.2"/></svg>`,
  plus: `<svg class="icon icon-sm" viewBox="0 0 16 16" aria-hidden="true"><path d="M8 3.25v9.5M3.25 8h9.5"/></svg>`,
  trash: `<svg class="icon icon-sm" viewBox="0 0 16 16" aria-hidden="true"><path d="M3.25 4.5h9.5M6.25 4.5V3.25a.75.75 0 0 1 .75-.75h2a.75.75 0 0 1 .75.75V4.5M4.5 4.5l.55 8.1a1.25 1.25 0 0 0 1.25 1.15h3.4a1.25 1.25 0 0 0 1.25-1.15l.55-8.1"/></svg>`,
  globe: `<svg class="icon icon-sm" viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="5.5"/><path d="M2.6 8h10.8M8 2.5c1.5 1.5 2.3 3.4 2.3 5.5S9.5 12 8 13.5M8 2.5C6.5 4 5.7 5.9 5.7 8S6.5 12 8 13.5"/></svg>`,
  arrowRight: `<svg class="icon icon-sm" viewBox="0 0 16 16" aria-hidden="true"><path d="M3.5 8h9M9 4.5 12.5 8 9 11.5"/></svg>`,
};

const CASE_ICON: Record<string, string> = {
  pro_routing: ICON.route,
  cold_compact: ICON.layers,
  zero_thinking: ICON.cpu,
  blind_edit: ICON.fileCheck,
  backend_variant: ICON.server,
};

const CASE_COPY: Record<
  string,
  {
    zh: { title: string; sub: string; mon: string; prot?: string };
    en: { title: string; sub: string; mon: string; prot?: string };
  }
> = {
  pro_routing: {
    zh: {
      title: 'Pro 别名路由保护',
      sub: '子代理或工作流指定 "pro" 模型时，防止被服务端静默分配至轻量模型 Helium。',
      mon: '记录降级调用并提示，不修改任何工具参数。',
      prot: '自动将子代理 "pro" 参数改写为继承当前主会话模型；上游修复后自动停用。',
    },
    en: {
      title: 'Pro Alias Routing',
      sub: 'Prevents subagents and workflows specifying "pro" from routing to lightweight Helium models.',
      mon: 'Logs downgraded calls and displays a non-intrusive notice without altering parameters.',
      prot: 'Automatically rewrites "pro" to inherit the parent session model; auto-disarms once fixed upstream.',
    },
  },
  cold_compact: {
    zh: {
      title: '长对话冷缓存提醒',
      sub: '长对话闲置后服务端 KV 缓存失效，继续发送容易导致响应变慢与推理深度下降。',
      mon: '缓存失效且思考率明显下滑时，在回复底部提示执行 /compact。',
      prot: '向冷缓存长对话发送消息前暂停提醒一次 /compact（5 分钟内重发直接放行）。',
    },
    en: {
      title: 'Cold Context Compact',
      sub: 'Long threads lose server KV cache after idle periods, causing high latency and reduced reasoning.',
      mon: 'Suggests /compact below the reply when uncached prefill spikes and thinking ratio drops.',
      prot: 'Pauses once before sending to a cold long thread to suggest /compact (resending within 5 min passes through).',
    },
  },
  zero_thinking: {
    zh: {
      title: '深度推理零思考保护',
      sub: '识别 High / XHigh 推理模型的思考 Token 异常归零，自动排除 Medium 与只读子代理的正常直出。',
      mon: 'High / XHigh 会话出现零思考回复时在对话内提示；Medium 与只读子代理仅作静默记录。',
      prot: 'High / XHigh 会话在连续工具调用中出现零思考时立即暂停后续操作，防止盲目修改代码。',
    },
    en: {
      title: 'Zero-Thinking Guard',
      sub: 'Detects zero thinking tokens on High / XHigh reasoning tiers while ignoring normal Medium or read-only runs.',
      mon: 'Shows an inline warning on High / XHigh zero-thinking turns; logs adaptive tiers quietly.',
      prot: 'Pauses consecutive multi-step tool loops when a High / XHigh turn emits zero thinking tokens.',
    },
  },
  blind_edit: {
    zh: {
      title: '大文件未读修改确认',
      sub: '检测模型在当前会话未读取文件内容就直接修改较大文件（> 2.5 KB）的高风险操作。',
      mon: '后台统计各模型未读直改频率，不打断正常执行。',
      prot: '修改未读大文件前弹出确认框，由你决定放行或要求模型先读取文件。',
    },
    en: {
      title: 'Unread File Edit Check',
      sub: 'Detects edit calls on existing files (> 2.5 KB) that have not been read in the active session.',
      mon: 'Records unread file edit frequency per model in the background without interruption.',
      prot: 'Prompts for user confirmation before allowing modifications to unread large files.',
    },
  },
  backend_variant: {
    zh: {
      title: '后端模型一致性审计',
      sub: '比对界面所选模型与服务端实际执行引擎（model_str），识别跨家族偏移或未公告后缀变体。',
      mon: '发现实际执行引擎与界面所选模型不一致（如 -s / -lite 变体）时，在对话与路由表中标记。',
    },
    en: {
      title: 'Backend Model Audit',
      sub: 'Verifies UI model selection against actual server execution metadata (model_str).',
      mon: 'Flags cross-family shifts and unannounced backend suffixes (-s / -lite) in chat and Analytics.',
    },
  },
};

const MODULE_LABEL: Record<string, { zh: string; en: string }> = {
  pro_routing: { zh: 'Pro 别名路由', en: 'Pro Routing' },
  cold_compact: { zh: '冷缓存提醒', en: 'Cold Context' },
  compact_advisor: { zh: '冷缓存提醒', en: 'Cold Context' },
  zero_thinking: { zh: '零思考保护', en: 'Zero-Thinking' },
  blind_edit: { zh: '未读修改确认', en: 'Unread Edit' },
  backend_variant: { zh: '后端一致性', en: 'Backend Audit' },
  custom_rule: { zh: '自定义规则', en: 'Custom Rule' },
};

let state: DashboardSnapshot | null = null;
let activeTab: 'protect' | 'sessions' | 'trends' | 'events' = 'protect';
let selectedTrendModel = 'ALL';
let detectedHostLocale = (navigator.language || 'en').toLowerCase();
let lang: Lang = detectedHostLocale.startsWith('zh') ? 'zh' : 'en';
let toastTimer: number | null = null;
let backtestOutput: BacktestResult | null = null;
let backtestBusy = false;
let pendingForceRefresh = false;
let userEditedDraft = false;

function defaultDraftForLang(l: Lang): CustomRule {
  return l === 'zh'
    ? {
        id: '',
        name: 'Neon 思考率过低 (<15%)',
        enabled: true,
        metric: 'think_ratio_pct',
        operator: '<',
        threshold: 15,
        textPattern: '',
        minOutTok: 120,
        modelFilter: 'neon',
        message: '当前步思考占比低于 15%，建议检查上下文长度或执行 /compact',
      }
    : {
        id: '',
        name: 'Low Neon Think Ratio (<15%)',
        enabled: true,
        metric: 'think_ratio_pct',
        operator: '<',
        threshold: 15,
        textPattern: '',
        minOutTok: 120,
        modelFilter: 'neon',
        message: 'Thinking ratio dropped below 15%; check context size or run /compact',
      };
}

let draftRule: CustomRule = defaultDraftForLang(lang);

function resolveEffectiveLang(cfgLocale?: string): Lang {
  if (cfgLocale === 'zh') return 'zh';
  if (cfgLocale === 'en') return 'en';
  return detectedHostLocale.startsWith('zh') ? 'zh' : 'en';
}

function applyLang(nextLang: Lang) {
  if (lang !== nextLang) {
    lang = nextLang;
    document.documentElement.lang = lang === 'zh' ? 'zh-CN' : 'en';
    if (!userEditedDraft) {
      draftRule = defaultDraftForLang(lang);
    }
  }
}

const app = new App({ name: 'Model Watchdog', version: '1.2.0' }, {});

const t = (zh: string, en: string) => (lang === 'zh' ? zh : en);

function showToast(msg: string) {
  const tr = document.getElementById('toast-root');
  if (!tr) return;
  tr.innerHTML = msg ? `<div class="toast">${esc(msg)}</div>` : '';
  if (toastTimer) window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => {
    tr.innerHTML = '';
  }, 2600);
}

function esc(s: unknown): string {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function fmtK(n: number): string {
  if (!n || n <= 0) return '0';
  if (n >= 1000) return (n / 1000).toFixed(n >= 10000 ? 0 : 1) + 'K';
  return String(n);
}

function fmtNum(n: number): string {
  return (n || 0).toLocaleString();
}

function fmtAgo(unixSec: number): string {
  if (!unixSec) return '—';
  const diff = Math.max(0, Math.floor(Date.now() / 1000 - unixSec));
  if (diff < 60) return t(`${diff} 秒前`, `${diff}s ago`);
  if (diff < 3600) return t(`${Math.floor(diff / 60)} 分钟前`, `${Math.floor(diff / 60)}m ago`);
  if (diff < 86400) return t(`${(diff / 3600).toFixed(1)} 小时前`, `${(diff / 3600).toFixed(1)}h ago`);
  return t(`${Math.floor(diff / 86400)} 天前`, `${Math.floor(diff / 86400)}d ago`);
}

function copyTextWithFallback(text: string): Promise<boolean> {
  if (navigator.clipboard && navigator.clipboard.writeText) {
    return navigator.clipboard
      .writeText(text)
      .then(() => true)
      .catch(() => legacyCopy(text));
  }
  return Promise.resolve(legacyCopy(text));
}

function legacyCopy(text: string): boolean {
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}

async function callBackend<T>(toolName: string, args: Record<string, unknown> = {}): Promise<T | null> {
  try {
    const res = await app.callServerTool({ name: toolName, arguments: args });
    if (res && res.structuredContent) {
      return res.structuredContent as T;
    }
    return null;
  } catch (err) {
    showToast(t('请求失败：', 'Request failed: ') + String(err));
    return null;
  }
}

async function refreshDashboard(force = false) {
  const snap = await callBackend<DashboardSnapshot>('app_get_dashboard', {
    forceRefresh: force,
    hostLocale: detectedHostLocale,
  });
  if (snap) {
    state = snap;
    applyLang(resolveEffectiveLang(snap.config?.locale));
    render();
    if (force) showToast(t('数据已刷新', 'Telemetry refreshed'));
  }
}

function renderCaseCard(c: CaseCardView): string {
  const copy = CASE_COPY[c.id]?.[lang];
  const title = copy ? copy.title : c.title;
  const sub = copy ? copy.sub : c.subtitle;
  const monDesc = copy ? copy.mon : c.monitorDesc;
  const protDesc = copy ? copy.prot : c.protectDesc;
  const iconSvg = CASE_ICON[c.id] || ICON.brand;

  const stateCls = c.mode === 'protect' ? 'is-protect' : c.mode === 'off' ? 'is-off' : '';

  const pillToneCls =
    c.statusPill?.tone === 'ok'
      ? 'badge-ok'
      : c.statusPill?.tone === 'warn'
      ? 'badge-warn'
      : c.statusPill?.tone === 'crit'
      ? 'badge-crit'
      : '';

  const optControls =
    c.options && c.options.length > 0
      ? `<div class="inline-options">
          ${c.options
            .map((o) => {
              const labelTxt =
                o.paramKey === 'cold_compact.threshold_tokens'
                  ? t('上下文阈值', 'Threshold')
                  : o.paramKey === 'cold_compact.idle_minutes'
                  ? t('闲置判定', 'Idle after')
                  : o.label;
              return `
              <label class="opt-field">
                <span>${esc(labelTxt)}</span>
                <select data-param-key="${esc(o.paramKey)}">
                  ${o.choices
                    .map((ch) => {
                      const chLabel =
                        lang === 'en' ? ch.label.replace('分钟', 'min').replace('闲置 ≥ ', '≥ ') : ch.label;
                      return `<option value="${ch.value}" ${o.value === ch.value ? 'selected' : ''}>${esc(chLabel)}</option>`;
                    })
                    .join('')}
                </select>
              </label>`;
            })
            .join('')}
        </div>`
      : '';

  let behaviorHtml = '';
  if (c.mode === 'off') {
    behaviorHtml = `
      <div class="behavior-active">
        <span class="behavior-tag">${t('已停用', 'Disabled')}</span>
        <span>${t('当前不采集或拦截此项。', 'Monitoring and active checks are turned off for this rule.')}</span>
      </div>`;
  } else if (c.mode === 'protect' && protDesc) {
    behaviorHtml = `
      <div class="behavior-active">
        <span class="behavior-tag">${t('主动保护中', 'Active Protection')}</span>
        <span>${esc(protDesc)}</span>
      </div>`;
  } else {
    behaviorHtml = `
      <div class="behavior-active">
        <span class="behavior-tag">${t('当前仅监控', 'Observing')}</span>
        <span>${esc(monDesc)}</span>
      </div>
      ${
        c.allowProtect && protDesc
          ? `<div class="behavior-upgrade">${t('开启主动保护后：', 'If set to Protect: ')}${esc(protDesc)}</div>`
          : ''
      }`;
  }

  return `
    <div class="rule-card ${stateCls}">
      <div class="rule-top">
        <div class="rule-info">
          <div class="rule-icon-box">${iconSvg}</div>
          <div>
            <div class="rule-title-row">
              <span class="rule-title">${esc(title)}</span>
              ${
                c.statusPill
                  ? `<span class="badge badge-mono ${pillToneCls}">${esc(c.statusPill.text)}</span>`
                  : ''
              }
              ${
                c.hits7d > 0
                  ? `<span class="badge">${t(`7日触发 ${c.hits7d} 次`, `${c.hits7d} hits (7d)`)}</span>`
                  : ''
              }
            </div>
            <div class="rule-desc">${esc(sub)}</div>
          </div>
        </div>
        <div class="segmented" role="group" aria-label="${esc(title)}">
          <button type="button" class="seg-item ${c.mode === 'off' ? 'active' : ''}" data-case-id="${esc(c.id)}" data-mode-val="off">
            ${c.mode === 'off' ? '<span class="status-dot"></span>' : ''}${t('关闭', 'Off')}
          </button>
          <button type="button" class="seg-item ${c.mode === 'monitor' ? 'active' : ''}" data-case-id="${esc(c.id)}" data-mode-val="monitor">
            ${c.mode === 'monitor' ? '<span class="status-dot info"></span>' : ''}${t('仅监控', 'Observe')}
          </button>
          ${
            c.allowProtect
              ? `<button type="button" class="seg-item ${c.mode === 'protect' ? 'active' : ''}" data-case-id="${esc(c.id)}" data-mode-val="protect">
                  ${c.mode === 'protect' ? '<span class="status-dot ok"></span>' : ''}${t('主动保护', 'Protect')}
                </button>`
              : ''
          }
        </div>
      </div>
      <div class="rule-footer">
        <div class="behavior-line">${behaviorHtml}</div>
        ${optControls}
      </div>
    </div>
  `;
}

function renderCustomWorkshop(s: DashboardSnapshot): string {
  const isStringMetric = draftRule.metric === 'model_str';
  const rules = s.config.customRules || [];

  return `
    <section class="panel">
      <div class="panel-head">
        <div>
          <div class="panel-title-wrap">
            ${ICON.sliders}
            <span class="panel-title">${t('自定义监控规则与历史回测', 'Custom Rules & 30-Day Backtest')}</span>
          </div>
          <div class="panel-sub">${t('按指标条件监控新异常，保存前可直接回测本机近 30 天历史请求数据。', 'Create threshold or model-ID monitors and validate them against 30 days of local logs.')}</div>
        </div>
        <div class="template-bar">
          <span class="template-label">${t('快速模板', 'Templates')}</span>
          <button type="button" class="ghost-btn" data-preset="low_think">${t('思考率 < 15%', 'Think < 15%')}</button>
          <button type="button" class="ghost-btn" data-preset="slow_ttft">${t('首字响应 > 90s', 'TTFT > 90s')}</button>
          <button type="button" class="ghost-btn" data-preset="variant_s">${t('后端含 -s 后缀', 'Backend -s suffix')}</button>
        </div>
      </div>

      <div class="form-grid">
        <label class="field">
          <span class="field-label">${t('规则名称', 'Rule Name')}</span>
          <input id="cr-name" type="text" value="${esc(draftRule.name)}" placeholder="${t('如：Neon 思考率偏低', 'e.g. Low Neon Thinking')}" />
        </label>
        <label class="field">
          <span class="field-label">${t('监控指标', 'Metric')}</span>
          <select id="cr-metric">
            <option value="think_ratio_pct" ${draftRule.metric === 'think_ratio_pct' ? 'selected' : ''}>${t('思考占比 (%)', 'Think Ratio (%)')}</option>
            <option value="think_tok" ${draftRule.metric === 'think_tok' ? 'selected' : ''}>${t('思考 Token 数', 'Thinking Tokens')}</option>
            <option value="uncached_in" ${draftRule.metric === 'uncached_in' ? 'selected' : ''}>${t('未缓存输入 Tokens', 'Uncached Input')}</option>
            <option value="ttft_sec" ${draftRule.metric === 'ttft_sec' ? 'selected' : ''}>${t('首字延迟 (秒)', 'TTFT (sec)')}</option>
            <option value="decode_tps" ${draftRule.metric === 'decode_tps' ? 'selected' : ''}>${t('解码速度 (tok/s)', 'Speed (tok/s)')}</option>
            <option value="model_str" ${draftRule.metric === 'model_str' ? 'selected' : ''}>${t('后端模型 ID', 'Backend Model ID')}</option>
          </select>
        </label>
        <label class="field">
          <span class="field-label">${t('条件', 'Operator')}</span>
          <select id="cr-op">
            ${
              isStringMetric
                ? `
              <option value="contains" ${draftRule.operator === 'contains' ? 'selected' : ''}>${t('包含', 'contains')}</option>
              <option value="not_contains" ${draftRule.operator === 'not_contains' ? 'selected' : ''}>${t('不包含', 'not contains')}</option>
              <option value="==" ${draftRule.operator === '==' ? 'selected' : ''}>==</option>
              <option value="!=" ${draftRule.operator === '!=' ? 'selected' : ''}>!=</option>`
                : `
              <option value="<" ${draftRule.operator === '<' ? 'selected' : ''}>&lt;</option>
              <option value="<=" ${draftRule.operator === '<=' ? 'selected' : ''}>&lt;=</option>
              <option value="==" ${draftRule.operator === '==' ? 'selected' : ''}>==</option>
              <option value=">=" ${draftRule.operator === '>=' ? 'selected' : ''}>&gt;=</option>
              <option value=">" ${draftRule.operator === '>' ? 'selected' : ''}>&gt;</option>`
            }
          </select>
        </label>
        <label class="field">
          <span class="field-label">${isStringMetric ? t('匹配文本', 'Pattern') : t('阈值', 'Threshold')}</span>
          ${
            isStringMetric
              ? `<input id="cr-pat" type="text" value="${esc(draftRule.textPattern)}" placeholder="-s" />`
              : `<input id="cr-val" type="number" step="any" value="${draftRule.threshold}" />`
          }
        </label>
        <label class="field">
          <span class="field-label">${t('适用模型（可选）', 'Model Filter')}</span>
          <input id="cr-model" type="text" value="${esc(draftRule.modelFilter)}" placeholder="${t('全部，或输入 neon', 'All, or e.g. neon')}" />
        </label>
        <label class="field">
          <span class="field-label">${t('最小输出 Tokens', 'Min Output Tok')}</span>
          <input id="cr-minout" type="number" value="${draftRule.minOutTok}" />
        </label>
      </div>

      <div class="form-row-bottom">
        <label class="field">
          <span class="field-label">${t('触发时提示文案', 'Alert Message')}</span>
          <input id="cr-msg" type="text" value="${esc(draftRule.message)}" placeholder="${t('命中条件时在对话底部展示的提示说明', 'Message shown when condition matches')}" />
        </label>
        <div class="form-btns">
          <button type="button" class="action-btn" id="btn-backtest" ${backtestBusy ? 'disabled' : ''}>
            ${ICON.history}
            <span>${backtestBusy ? t('正在回测...', 'Running...') : t('回测近 30 天', 'Backtest 30d')}</span>
          </button>
          <button type="button" class="primary-btn" id="btn-save-rule">
            ${ICON.plus}
            <span>${t('保存规则', 'Save Rule')}</span>
          </button>
        </div>
      </div>

      ${
        backtestOutput
          ? `<div class="bt-result">
              <div class="bt-summary">
                <span>${t('近 30 天历史回测：扫描', '30-day backtest: scanned')} <b class="tabular">${fmtNum(backtestOutput.totalChecked)}</b> ${t('次请求，命中', 'turns, matched')} <b class="tabular tone-warn">${fmtNum(backtestOutput.matchedCount)}</b> ${t('次', '')} (<span class="tabular">${backtestOutput.matchRatePct.toFixed(2)}%</span>)</span>
              </div>
              ${
                backtestOutput.samples && backtestOutput.samples.length > 0
                  ? `<div class="table-wrap">
                      <table class="data-table">
                        <thead>
                          <tr>
                            <th>${t('时间', 'Time')}</th>
                            <th>${t('模型', 'Model')}</th>
                            <th>${t('思考占比', 'Think Ratio')}</th>
                            <th>${t('未缓存输入', 'Uncached In')}</th>
                            <th>${t('首字延迟', 'TTFT')}</th>
                          </tr>
                        </thead>
                        <tbody>
                          ${backtestOutput.samples
                            .slice(0, 6)
                            .map((sp) => {
                              const dt = new Date(sp.ts * 1000).toISOString().slice(5, 16).replace('T', ' ');
                              return `
                                <tr>
                                  <td>${esc(dt)}</td>
                                  <td>${esc(sp.modelLabel || sp.modelStr)}</td>
                                  <td>${(sp.thinkRatio * 100).toFixed(1)}% <span style="color:var(--fg-muted)">(${sp.thinkTok}/${sp.outTok})</span></td>
                                  <td>${fmtK(sp.uncachedIn)}</td>
                                  <td>${sp.ttftSec.toFixed(1)}s</td>
                                </tr>`;
                            })
                            .join('')}
                        </tbody>
                      </table>
                    </div>`
                  : ''
              }
            </div>`
          : ''
      }

      ${
        rules.length > 0
          ? `<div class="bt-result">
              <div class="section-heading" style="margin-bottom:8px">${t('已配置的自定义规则', 'Configured Custom Rules')}</div>
              <div class="activity-list">
                ${rules
                  .map(
                    (r) => `
                  <div class="activity-row" style="flex-direction:row;align-items:center;justify-content:space-between;gap:10px">
                    <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
                      <span class="status-dot ${r.enabled ? 'ok' : ''}"></span>
                      <span style="font-weight:500">${esc(r.name)}</span>
                      ${r.source === 'file' ? `<span class="badge badge-mono">rules.d</span>` : ''}
                      <code>${esc(r.metric)} ${esc(r.operator)} ${r.metric === 'model_str' ? esc(r.textPattern) : r.threshold}</code>
                    </div>
                    <div style="display:flex;gap:6px">
                      <button type="button" class="ghost-btn" data-toggle-rule="${esc(r.id)}">${r.enabled ? t('暂停', 'Pause') : t('启用', 'Enable')}</button>
                      ${
                        r.source !== 'file'
                          ? `<button type="button" class="icon-btn" title="${t('删除', 'Delete')}" data-del-rule="${esc(r.id)}">${ICON.trash}</button>`
                          : ''
                      }
                    </div>
                  </div>`
                  )
                  .join('')}
              </div>
            </div>`
          : ''
      }
    </section>
  `;
}

function renderProtectTab(s: DashboardSnapshot): string {
  const proNotProtected = s.probe.bugActive && s.config.modes['pro_routing'] !== 'protect';

  return `
    ${
      proNotProtected
        ? `<div class="callout warn">
            <div class="callout-left">
              <span class="callout-icon">${ICON.alert}</span>
              <div class="callout-text">
                ${t(`服务端当前将 "pro" 别名分配至 ${s.probe.proTarget}，派发子代理时可能被静默降级。`, `Server currently routes "pro" alias to ${s.probe.proTarget}, which may downgrade subagents.`)}
                ${
                  s.standaloneGuardInstalled
                    ? `<span class="callout-muted">${t('（已检测到独立版 model-routing-guard，可在此统一接管）', '(Standalone model-routing-guard detected)')}</span>`
                    : ''
                }
              </div>
            </div>
            <button type="button" class="action-btn" data-case-id="pro_routing" data-mode-val="protect">
              <span>${t('开启路由保护', 'Enable Routing Guard')}</span>
            </button>
          </div>`
        : ''
    }

    <div class="section-bar">
      <span class="section-heading">${t('内置监控与防护规则', 'Built-in Monitoring & Protection Rules')}</span>
      <span class="section-note">${t('所有规则默认处于「仅监控」，不会修改请求参数或阻断发送', 'All rules default to Observe mode with zero request mutation')}</span>
    </div>

    <div class="rule-list">
      ${(s.cases || []).map(renderCaseCard).join('')}
    </div>

    ${renderCustomWorkshop(s)}
  `;
}

function renderSessionStatusBadge(sess: SessionSummary): string {
  if (sess.statusTag === 'anomaly') {
    return `<span class="badge badge-crit"><span class="status-dot crit"></span>${esc(
      lang === 'en' ? `0-Think Anomaly · ${sess.zeroThinkTurns}` : sess.statusText
    )}</span>`;
  }
  if (sess.needsCompact) {
    return `<span class="badge badge-warn"><span class="status-dot warn"></span>${esc(
      t(`建议压缩 · ${fmtK(sess.lastTotalIn)}`, `Compact Advised · ${fmtK(sess.lastTotalIn)}`)
    )}</span>`;
  }
  if (sess.statusTag === 'cold_risk') {
    return `<span class="badge"><span class="status-dot warn"></span>${esc(
      lang === 'en' ? `Direct Output · ${sess.zeroThinkTurns} turns` : sess.statusText
    )}</span>`;
  }
  return `<span class="badge badge-ok"><span class="status-dot ok"></span>${esc(
    t(`缓存有效 · ${fmtK(sess.lastTotalIn)}`, `Cache Warm · ${fmtK(sess.lastTotalIn)}`)
  )}</span>`;
}

function renderSessionsTab(s: DashboardSnapshot): string {
  const list = s.sessions || [];
  return `
    <div class="legend-strip">
      <div class="legend-items">
        <span class="legend-item"><span class="swatch warm"></span>${t('已命中服务端缓存', 'Server KV Cache Hit')}</span>
        <span class="legend-item"><span class="swatch cold"></span>${t('未缓存新增输入', 'Uncached Input')}</span>
      </div>
      <span>${t('上下文超过阈值且闲置较久时，恢复对话前执行 /compact 可避免高延迟与推理下降', 'Run /compact before resuming idle long threads to restore speed and reasoning')}</span>
    </div>

    ${
      list.length === 0
        ? `<div class="panel empty-state">${t('暂无本地会话遥测数据', 'No local session telemetry found')}</div>`
        : `<div class="session-rows">
            ${list
              .map((sess) => {
                const tot = Math.max(1, sess.lastTotalIn);
                const warmPct = Math.min(100, Math.round((sess.lastCachedIn / tot) * 100));
                const coldPct = Math.max(0, 100 - warmPct);
                const sparkBars = (sess.recentRatiosPct || [])
                  .map((v) => {
                    const h = Math.max(3, Math.min(14, Math.round((v / 75) * 14)));
                    const cls = v <= 0.1 ? 'spark-zero' : v < 18 ? 'spark-low' : 'spark-ok';
                    return `<span class="spark-col ${cls}" style="height:${h}px" title="${v.toFixed(1)}%"></span>`;
                  })
                  .join('');

                return `
                  <div class="session-row ${sess.needsCompact ? 'needs-compact' : ''}">
                    <div class="session-head">
                      <div class="session-ident">
                        <span class="session-id">#${esc(sess.shortId)}</span>
                        ${
                          sess.isSubagent
                            ? `<span class="badge">${t('子代理', 'Subagent')}${sess.subagentType ? ` · ${esc(sess.subagentType)}` : ''}</span>`
                            : ''
                        }
                        ${renderSessionStatusBadge(sess)}
                        <span class="session-model">
                          <span>${esc(sess.modelLabel || sess.modelStr)}</span>
                          ${
                            sess.modelLabel && sess.modelStr
                              ? `<span style="color:var(--fg-faint)">→</span><code>${esc(sess.modelStr)}</code>`
                              : ''
                          }
                        </span>
                      </div>
                      <div class="session-actions">
                        <span style="font-size:11.5px;color:var(--fg-muted)" class="tabular">${sess.turnCount} ${t('步', 'turns')} · ${fmtAgo(sess.lastActiveTs)}</span>
                        ${
                          sess.needsCompact
                            ? `<button type="button" class="action-btn" data-copy-compact="1">${ICON.copy}<span>${t('复制 /compact', 'Copy /compact')}</span></button>`
                            : ''
                        }
                        <button type="button" class="ghost-btn" data-attach-cid="${esc(sess.conversationId)}">${ICON.attach}<span>${t('附加诊断', 'Attach')}</span></button>
                      </div>
                    </div>

                    <div class="session-metrics">
                      <div class="bar-track">
                        <div class="bar-warm" style="width:${warmPct}%"></div>
                        <div class="bar-cold" style="width:${coldPct}%"></div>
                      </div>
                      <div class="metric-readouts">
                        <span>${t('总计', 'Total')} <b>${fmtK(sess.lastTotalIn)}</b></span>
                        <span>${t('缓存', 'Cached')} <b>${fmtK(sess.lastCachedIn)}</b></span>
                        <span>${t('新增', 'Uncached')} <b>${fmtK(sess.lastUncachedIn)}</b></span>
                        <span>${t('思考均值', 'Think Avg')} <b>${sess.avgThinkRatioPct.toFixed(0)}%</b></span>
                        ${sparkBars ? `<span class="spark" title="${t('近期每步思考占比', 'Recent per-turn think ratio')}">${sparkBars}</span>` : ''}
                      </div>
                    </div>
                  </div>`;
              })
              .join('')}
          </div>`
    }
  `;
}

function renderTrendChartSVG(pts: DailyTrendPoint[]): string {
  if (!pts || pts.length === 0) {
    return `<div class="empty-state">${t('暂无趋势数据', 'No trend data available')}</div>`;
  }
  const W = 760;
  const H = 190;
  const padL = 42;
  const padR = 42;
  const padT = 16;
  const padB = 28;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;

  const maxTTFT = Math.max(15, ...pts.map((p) => p.medTtftSec || 0));
  const xAt = (i: number) => (pts.length === 1 ? padL + plotW / 2 : padL + (i / (pts.length - 1)) * plotW);
  const yRatio = (v: number) => padT + plotH - (Math.min(100, Math.max(0, v)) / 100) * plotH;
  const yTTFT = (v: number) => padT + plotH - (Math.min(maxTTFT, Math.max(0, v)) / maxTTFT) * plotH;

  const ratioCoords = pts.map((p, i) => `${xAt(i).toFixed(1)},${yRatio(p.thinkRatioPct).toFixed(1)}`);
  const ratioLine = ratioCoords.join(' ');
  const areaPath = `M ${xAt(0).toFixed(1)},${(padT + plotH).toFixed(1)} L ${ratioCoords.join(' L ')} L ${xAt(pts.length - 1).toFixed(1)},${(padT + plotH).toFixed(1)} Z`;
  const ttftLine = pts.map((p, i) => `${xAt(i).toFixed(1)},${yTTFT(p.medTtftSec).toFixed(1)}`).join(' ');

  const step = Math.max(1, Math.ceil(pts.length / 6));
  const xLabels = pts
    .map((p, i) =>
      i % step === 0 || i === pts.length - 1
        ? `<text x="${xAt(i).toFixed(1)}" y="${H - 7}" text-anchor="middle" class="svg-axis">${esc(p.date.slice(5))}</text>`
        : ''
    )
    .join('');

  const dots = pts
    .map(
      (p, i) =>
        `<circle cx="${xAt(i).toFixed(1)}" cy="${yRatio(p.thinkRatioPct).toFixed(1)}" r="2.8" fill="var(--accent)"><title>${p.date}: ${p.thinkRatioPct.toFixed(1)}% · TTFT ${p.medTtftSec.toFixed(1)}s (${p.requests} turns)</title></circle>`
    )
    .join('');

  return `
    <svg viewBox="0 0 ${W} ${H}" class="trend-svg" role="img">
      <defs>
        <linearGradient id="wdAreaGrad" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="var(--accent)" stop-opacity="0.18"/>
          <stop offset="100%" stop-color="var(--accent)" stop-opacity="0.0"/>
        </linearGradient>
      </defs>
      <line x1="${padL}" y1="${padT}" x2="${W - padR}" y2="${padT}" class="svg-grid"/>
      <line x1="${padL}" y1="${padT + plotH / 2}" x2="${W - padR}" y2="${padT + plotH / 2}" class="svg-grid"/>
      <line x1="${padL}" y1="${padT + plotH}" x2="${W - padR}" y2="${padT + plotH}" class="svg-grid"/>
      <text x="${padL - 8}" y="${padT + 4}" text-anchor="end" class="svg-axis">100%</text>
      <text x="${padL - 8}" y="${padT + plotH / 2 + 4}" text-anchor="end" class="svg-axis">50%</text>
      <text x="${padL - 8}" y="${padT + plotH + 4}" text-anchor="end" class="svg-axis">0%</text>
      <text x="${W - padR + 8}" y="${padT + 4}" text-anchor="start" class="svg-axis">${maxTTFT.toFixed(0)}s</text>
      <text x="${W - padR + 8}" y="${padT + plotH + 4}" text-anchor="start" class="svg-axis">0s</text>
      <path d="${areaPath}" fill="url(#wdAreaGrad)"/>
      <polyline fill="none" points="${ttftLine}" class="svg-line-secondary"/>
      <polyline fill="none" points="${ratioLine}" class="svg-line-primary"/>
      ${dots}
      ${xLabels}
    </svg>
  `;
}

function renderTrendsTab(s: DashboardSnapshot): string {
  const modelKeys = Object.keys(s.trendsByModel || {}).sort();
  const series =
    selectedTrendModel !== 'ALL' && s.trendsByModel?.[selectedTrendModel]
      ? s.trendsByModel[selectedTrendModel]
      : s.dailyTrends || [];

  return `
    <section class="panel">
      <div class="panel-head">
        <div>
          <div class="panel-title">${t('近 14 天推理思考占比与响应延迟', '14-Day Thinking Ratio & Latency')}</div>
          <div class="chart-legend" style="margin-top:4px">
            <span><span class="line-swatch"></span>${t('思考 Token 占比 (think / out)', 'Thinking Ratio')}</span>
            <span><span class="line-swatch dashed"></span>${t('中位首字延迟 (TTFT)', 'Median TTFT')}</span>
          </div>
        </div>
        <select id="sel-trend-model">
          <option value="ALL" ${selectedTrendModel === 'ALL' ? 'selected' : ''}>${t('全部模型汇总', 'All Models')}</option>
          ${modelKeys
            .map((k) => `<option value="${esc(k)}" ${selectedTrendModel === k ? 'selected' : ''}>${esc(k)}</option>`)
            .join('')}
        </select>
      </div>
      ${renderTrendChartSVG(series)}
    </section>

    <section class="panel">
      <div class="panel-head">
        <div>
          <div class="panel-title">${t('模型路由一致性核对表（近 30 天）', 'Model Routing Verification (30 Days)')}</div>
          <div class="panel-sub">${t('对比客户端所选模型名称与本地 SQLite 记录的实际执行引擎 ID（model_str）。', 'Compares UI selected model labels against actual execution engine IDs recorded in local SQLite.')}</div>
        </div>
      </div>
      <div class="table-wrap">
        <table class="data-table">
          <thead>
            <tr>
              <th>${t('界面所选模型', 'Selected UI Model')}</th>
              <th>${t('实际执行引擎', 'Actual Engine ID')}</th>
              <th>${t('校验状态', 'Status')}</th>
              <th>${t('调用次数', 'Calls')}</th>
              <th>${t('思考占比', 'Think %')}</th>
              <th>${t('零思考', '0-Think')}</th>
              <th>${t('中位吞吐', 'Throughput')}</th>
            </tr>
          </thead>
          <tbody>
            ${(s.routePairs || [])
              .map(
                (r) => `
              <tr class="${r.mismatch ? 'is-mismatch' : ''}">
                <td style="font-weight:500">${esc(r.modelLabel || '—')}</td>
                <td><code>${esc(r.modelStr || '—')}</code></td>
                <td>
                  ${
                    r.mismatch
                      ? `<span class="badge badge-warn" title="${esc(r.mismatchNote)}">${t('路由偏移', 'Drift')}</span>`
                      : `<span class="badge badge-ok">${ICON.check}${t('一致', 'Verified')}</span>`
                  }
                </td>
                <td>${fmtNum(r.count)}</td>
                <td>${r.thinkRatioPct.toFixed(1)}%</td>
                <td class="${r.zeroThinkCount > 0 ? 'tone-crit' : ''}">${r.zeroThinkCount}</td>
                <td>${r.medDecodeTps > 0 ? r.medDecodeTps.toFixed(0) + ' tok/s' : '—'}</td>
              </tr>`
              )
              .join('')}
          </tbody>
        </table>
      </div>
    </section>
  `;
}

function translateHistoricalSummaryEn(e: WatchdogEvent): string {
  if (e.summaryEn) return e.summaryEn;
  const s = e.summary || '';
  let m = s.match(/未读(?:先改|直接修改)文件[：:]\s*(.+)/);
  if (m) return `Edited unread file: ${m[1]}`;
  m = s.match(/冷会话恢复[（(]闲置\s*(\d+)\s*分钟，约\s*(\d+K)\s*Tokens[）)]/);
  if (m) return `Resumed cold session (idle ${m[1]}m, ~${m[2]} tokens); /compact advised`;
  m = s.match(/观察记录.*?[：:]\s*(.+?)\s*\(.*?\).*?输出\s*(\d+)\s*Tokens/);
  if (m) return `Direct output observed: ${m[1]} (${m[2]} output tokens)`;
  m = s.match(/会话意外运行在 Helium\s*\((.+?)\)/);
  if (m) return `Session unexpectedly routed to Helium (${m[1]})`;
  return s;
}
function renderEventsTab(s: DashboardSnapshot): string {
  const evs = s.events || [];
  return `
    <section class="panel">
      <div class="panel-head">
        <div>
          <div class="panel-title">${t(`审计日志（共 ${evs.length} 条）`, `Activity Log (${evs.length})`)}</div>
          <div class="panel-sub">${t('生命周期 Hook 捕获的异常记录、观察事件与主动保护操作。', 'Chronological record of detected anomalies, observations, and active guard actions.')}</div>
        </div>
        ${
          evs.length > 0
            ? `<button type="button" class="ghost-btn" id="btn-clear-events">${ICON.trash}<span>${t('清空记录', 'Clear')}</span></button>`
            : ''
        }
      </div>
      ${
        evs.length === 0
          ? `<div class="empty-state">${t('当前无异常或拦截记录。', 'No anomalies or active interventions recorded.')}</div>`
          : `<div class="activity-list">
              ${evs
                .map((e) => {
                  const tsStr = (e.ts || '').replace('T', ' ').slice(0, 19);
                  const modName = MODULE_LABEL[e.module]?.[lang] || e.module;
                  const summaryText = lang === 'en' ? translateHistoricalSummaryEn(e) : e.summary;
                  return `
                    <div class="activity-row">
                      <div class="activity-top">
                        <span class="badge ${e.mode === 'protect' ? 'badge-ok' : ''}">
                          <span class="status-dot ${e.mode === 'protect' ? 'ok' : 'info'}"></span>
                          ${e.mode === 'protect' ? t('主动保护', 'Protect') : t('仅监控', 'Observe')}
                        </span>
                        <span class="badge">${esc(modName)}</span>
                        <span class="activity-title">${esc(summaryText)}</span>
                        <span class="activity-time">${esc(tsStr)}</span>
                      </div>
                      <div class="activity-meta">
                        ${e.conversationId ? `#${esc(e.conversationId.slice(0, 8))}` : ''}
                        ${e.modelStr ? ` · <code>${esc(e.modelStr)}</code>` : ''}
                        ${e.detail ? ` · ${esc(e.detail)}` : ''}
                      </div>
                    </div>`;
                })
                .join('')}
            </div>`
      }
    </section>
  `;
}

function readDraftRuleFromDOM() {
  if (!document.getElementById('cr-name')) return;
  const getVal = (id: string) => (document.getElementById(id) as HTMLInputElement | HTMLSelectElement | null)?.value;
  const name = getVal('cr-name');
  if (name !== undefined) draftRule.name = name;
  const metric = getVal('cr-metric');
  if (metric !== undefined) draftRule.metric = metric;
  const op = getVal('cr-op');
  if (op !== undefined) draftRule.operator = op;
  const pat = getVal('cr-pat');
  if (pat !== undefined) draftRule.textPattern = pat;
  const val = getVal('cr-val');
  if (val !== undefined) draftRule.threshold = Number(val) || 0;
  const mf = getVal('cr-model');
  if (mf !== undefined) draftRule.modelFilter = mf;
  const mo = getVal('cr-minout');
  if (mo !== undefined) draftRule.minOutTok = Number(mo) || 0;
  const msg = getVal('cr-msg');
  if (msg !== undefined) draftRule.message = msg;
}

function render() {
  const root = document.getElementById('app');
  if (!root) return;

  readDraftRuleFromDOM();

  if (!state) {
    root.innerHTML = `<div class="container"><div class="panel empty-state">${t('正在加载本地遥测索引...', 'Loading local telemetry index...')}</div></div>`;
    return;
  }

  const s = state;
  const dotTone = s.overallStatus === 'critical' ? 'crit' : s.overallStatus === 'warning' ? 'warn' : 'ok';
  const statusShort =
    s.overallStatus === 'critical'
      ? t('检测到异常', 'Action Needed')
      : s.overallStatus === 'warning'
      ? t('Pro 路由偏移', 'Pro Alias Drift')
      : t('运行正常', 'Healthy');

  const activeProtectCount = (s.cases || []).filter((c) => c.mode === 'protect').length;
  const compactNeededCount = (s.sessions || []).filter((x) => x.needsCompact).length;

  const strictVal =
    s.kpi7d.strictZeroSessions > 0
      ? t(`${s.kpi7d.strictZeroTurns} 次`, `${s.kpi7d.strictZeroTurns}`)
      : '0';
  const strictSub =
    s.kpi7d.adaptiveZeroTurns > 0
      ? t(`Medium / 子代理直出 ${s.kpi7d.adaptiveZeroTurns} 次`, `Adaptive direct turns: ${s.kpi7d.adaptiveZeroTurns}`)
      : t('High / XHigh 深度推理正常', 'High / XHigh tiers healthy');

  const proTone = !s.probe.probeKnown ? '' : s.probe.bugActive ? 'tone-warn' : 'tone-ok';
  const proVal = !s.probe.probeKnown
    ? t('待探测', 'Pending')
    : s.probe.bugActive
    ? 'Helium'
    : t('正常', 'Nominal');

  root.innerHTML = `
    <header class="topbar">
      <div class="topbar-inner">
        <div class="topbar-row">
          <div class="brand">
            <span class="brand-mark">${ICON.brand}</span>
            <span class="brand-title">Model Watchdog</span>
            <span class="status-chip" title="${esc(s.subheadline)}">
              <span class="status-dot ${dotTone}"></span>
              <span>${esc(statusShort)}</span>
            </span>
          </div>
          <div class="topbar-actions">
            <span class="sync-meta">${s.cachedDbCount + s.reindexedDbCount} ${t('会话', 'DBs')} · ${s.syncMs.toFixed(0)}ms</span>
            <select id="sel-locale" aria-label="Language" title="${t('界面与通知语言（默认跟随 Antigravity 客户端）', 'UI & alert language (follows Antigravity host by default)')}" style="height:26px;font-size:11.5px;padding:0 6px">
              <option value="auto" ${(s.config.locale || 'auto') === 'auto' ? 'selected' : ''}>${t('自动 (跟随客户端)', 'Auto (Host)')}</option>
              <option value="zh" ${s.config.locale === 'zh' ? 'selected' : ''}>简体中文</option>
              <option value="en" ${s.config.locale === 'en' ? 'selected' : ''}>English</option>
            </select>
            <button type="button" class="icon-btn" id="btn-refresh" title="${t('刷新数据', 'Refresh')}" aria-label="Refresh">
              ${ICON.refresh}
            </button>
          </div>
        </div>

        <nav class="tabs" role="tablist">
          <button type="button" role="tab" class="tab-btn ${activeTab === 'protect' ? 'active' : ''}" data-tab="protect">
            <span>${t('防护规则', 'Protection')}</span>
            ${activeProtectCount > 0 ? `<span class="tab-count">${activeProtectCount}</span>` : ''}
          </button>
          <button type="button" role="tab" class="tab-btn ${activeTab === 'sessions' ? 'active' : ''}" data-tab="sessions">
            <span>${t('会话缓存', 'Sessions')}</span>
            ${compactNeededCount > 0 ? `<span class="tab-count warn">${compactNeededCount}</span>` : ''}
          </button>
          <button type="button" role="tab" class="tab-btn ${activeTab === 'trends' ? 'active' : ''}" data-tab="trends">
            <span>${t('趋势与路由', 'Analytics')}</span>
          </button>
          <button type="button" role="tab" class="tab-btn ${activeTab === 'events' ? 'active' : ''}" data-tab="events">
            <span>${t('审计日志', 'Activity')}</span>
            ${s.events.length > 0 ? `<span class="tab-count">${s.events.length}</span>` : ''}
          </button>
        </nav>
      </div>
    </header>

    <main class="container">
      <section class="kpi-grid">
        <div class="kpi-tile">
          <div class="kpi-head"><span>${t('近 7 日思考占比', 'Thinking Ratio (7d)')}</span></div>
          <div class="kpi-value">${s.kpi7d.thinkRatioPct.toFixed(1)}%</div>
          <div class="kpi-sub">${t('14日均值', '14d avg')} ${s.kpi7d.baselineThinkRatioPct.toFixed(1)}% · ${fmtNum(s.kpi7d.requests)} ${t('次调用', 'calls')}</div>
        </div>
        <div class="kpi-tile">
          <div class="kpi-head"><span>${t('深度推理零思考', 'High-Tier 0-Think')}</span></div>
          <div class="kpi-value ${s.kpi7d.strictZeroSessions > 0 ? 'tone-crit' : 'tone-ok'}">${esc(strictVal)}</div>
          <div class="kpi-sub" title="${esc(strictSub)}">${esc(strictSub)}</div>
        </div>
        <div class="kpi-tile">
          <div class="kpi-head"><span>${t('Pro 别名实际路由', '"pro" Alias Target')}</span></div>
          <div class="kpi-value ${proTone}">${esc(proVal)}</div>
          <div class="kpi-sub" title="${esc(s.probe.proTarget)}">${esc(s.probe.proTarget || t('等待会话探测', 'Awaiting probe'))}</div>
        </div>
        <div class="kpi-tile">
          <div class="kpi-head"><span>${t('首字响应与吞吐', 'Median TTFT & Speed')}</span></div>
          <div class="kpi-value">${s.kpi7d.medTtftSec.toFixed(1)}s</div>
          <div class="kpi-sub">${s.kpi7d.medDecodeTps.toFixed(0)} tok/s · ${t('冷加载', 'Cold')} ${s.kpi7d.coldLargeCount}</div>
        </div>
      </section>

      ${
        activeTab === 'protect'
          ? renderProtectTab(s)
          : activeTab === 'sessions'
          ? renderSessionsTab(s)
          : activeTab === 'trends'
          ? renderTrendsTab(s)
          : renderEventsTab(s)
      }
    </main>
  `;

  bindEvents();
}

function bindEvents() {
  document.getElementById('btn-refresh')?.addEventListener('click', () => refreshDashboard(true));
  document.getElementById('sel-locale')?.addEventListener('change', async (e) => {
    const nextPref = (e.target as HTMLSelectElement).value;
    applyLang(resolveEffectiveLang(nextPref));
    const snap = await callBackend<DashboardSnapshot>('app_update_config', { setLocale: nextPref });
    if (snap) {
      state = snap;
      applyLang(resolveEffectiveLang(snap.config?.locale));
      render();
    } else {
      render();
    }
  });

  document.querySelectorAll<HTMLButtonElement>('[data-tab]').forEach((btn) => {
    btn.addEventListener('click', () => {
      activeTab = btn.dataset.tab as typeof activeTab;
      render();
    });
  });

  document.querySelectorAll<HTMLButtonElement>('[data-case-id]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const caseId = btn.dataset.caseId!;
      const mode = btn.dataset.modeVal as ModuleMode;
      const snap = await callBackend<DashboardSnapshot>('app_update_config', { setMode: { caseId, mode } });
      if (snap) {
        state = snap;
        render();
        const msgMap: Record<ModuleMode, string> = {
          off: t('已关闭该规则', 'Rule disabled'),
          monitor: t('已切换为仅监控模式', 'Switched to Observe mode'),
          protect: t('已启用主动保护', 'Active Protection enabled'),
        };
        showToast(msgMap[mode]);
      }
    });
  });

  document.querySelectorAll<HTMLSelectElement>('[data-param-key]').forEach((sel) => {
    sel.addEventListener('change', async () => {
      const key = sel.dataset.paramKey!;
      const value = Number(sel.value);
      const snap = await callBackend<DashboardSnapshot>('app_update_config', { setParam: { key, value } });
      if (snap) {
        state = snap;
        render();
        showToast(t('配置已更新', 'Configuration updated'));
      }
    });
  });

  ['cr-name', 'cr-op', 'cr-pat', 'cr-val', 'cr-model', 'cr-minout', 'cr-msg'].forEach((id) => {
    document.getElementById(id)?.addEventListener('input', () => {
      userEditedDraft = true;
      readDraftRuleFromDOM();
    });
    document.getElementById(id)?.addEventListener('change', () => {
      userEditedDraft = true;
      readDraftRuleFromDOM();
    });
  });

  document.getElementById('cr-metric')?.addEventListener('change', () => {
    readDraftRuleFromDOM();
    if (draftRule.metric === 'model_str') {
      draftRule.operator = 'contains';
      if (!draftRule.textPattern) draftRule.textPattern = '-s';
    } else if (!['<', '<=', '==', '>=', '>'].includes(draftRule.operator)) {
      draftRule.operator = '<';
    }
    render();
  });

  document.querySelectorAll<HTMLButtonElement>('[data-preset]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const p = btn.dataset.preset;
      if (p === 'low_think') {
        draftRule = {
          id: '',
          name: t('Neon 思考率过低 (<15%)', 'Low Neon Think Ratio (<15%)'),
          enabled: true,
          metric: 'think_ratio_pct',
          operator: '<',
          threshold: 15,
          textPattern: '',
          minOutTok: 120,
          modelFilter: 'neon',
          message: t('当前步思考占比低于 15%，建议执行 /compact', 'Thinking ratio dropped below 15%; consider /compact'),
        };
      } else if (p === 'slow_ttft') {
        draftRule = {
          id: '',
          name: t('首字响应过慢 (>90s)', 'High TTFT Latency (>90s)'),
          enabled: true,
          metric: 'ttft_sec',
          operator: '>',
          threshold: 90,
          textPattern: '',
          minOutTok: 10,
          modelFilter: '',
          message: t('首字响应超过 90 秒，可能处于大上下文冷加载状态', 'TTFT exceeded 90s; likely cold prefill or congestion'),
        };
      } else if (p === 'variant_s') {
        draftRule = {
          id: '',
          name: t('检测 -s 后缀后端变体', 'Detect -s Backend Variant'),
          enabled: true,
          metric: 'model_str',
          operator: 'contains',
          threshold: 0,
          textPattern: '-s',
          minOutTok: 1,
          modelFilter: '',
          message: t('实际执行引擎包含 -s 变体后缀', 'Actual backend model contains -s suffix'),
        };
      }
      backtestOutput = null;
      render();
    });
  });

  document.getElementById('btn-backtest')?.addEventListener('click', async () => {
    readDraftRuleFromDOM();
    backtestBusy = true;
    render();
    const res = await callBackend<BacktestResult>('app_backtest_rule', { rule: draftRule, days: 30 });
    backtestBusy = false;
    if (res) backtestOutput = res;
    render();
  });

  document.getElementById('btn-save-rule')?.addEventListener('click', async () => {
    readDraftRuleFromDOM();
    if (!draftRule.name.trim()) {
      showToast(t('请输入规则名称', 'Please enter a rule name'));
      return;
    }
    const toSave = { ...draftRule, id: 'rule_' + Date.now(), enabled: true };
    const snap = await callBackend<DashboardSnapshot>('app_save_custom_rule', { rule: toSave });
    if (snap) {
      state = snap;
      render();
      showToast(t(`已保存规则：${toSave.name}`, `Saved rule: ${toSave.name}`));
    }
  });

  document.querySelectorAll<HTMLButtonElement>('[data-toggle-rule]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      if (!state) return;
      const id = btn.dataset.toggleRule!;
      const target = state.config.customRules.find((r) => r.id === id);
      if (!target) return;
      const updated = { ...target, enabled: !target.enabled };
      const snap = await callBackend<DashboardSnapshot>('app_save_custom_rule', { rule: updated });
      if (snap) {
        state = snap;
        render();
      }
    });
  });

  document.querySelectorAll<HTMLButtonElement>('[data-del-rule]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const id = btn.dataset.delRule!;
      const snap = await callBackend<DashboardSnapshot>('app_delete_custom_rule', { id });
      if (snap) {
        state = snap;
        render();
        showToast(t('规则已删除', 'Rule deleted'));
      }
    });
  });

  document.getElementById('sel-trend-model')?.addEventListener('change', (e) => {
    selectedTrendModel = (e.target as HTMLSelectElement).value;
    render();
  });

  document.getElementById('btn-clear-events')?.addEventListener('click', async () => {
    const snap = await callBackend<DashboardSnapshot>('app_clear_events', {});
    if (snap) {
      state = snap;
      render();
      showToast(t('日志已清空', 'Activity log cleared'));
    }
  });

  document.querySelectorAll<HTMLButtonElement>('[data-copy-compact]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const ok = await copyTextWithFallback('/compact');
      showToast(
        ok
          ? t('已复制 /compact 命令', 'Copied /compact to clipboard')
          : t('请在对话框输入 /compact', 'Type /compact in chat')
      );
    });
  });

  document.querySelectorAll<HTMLButtonElement>('[data-attach-cid]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      if (!state) return;
      const cid = btn.dataset.attachCid!;
      const sess = state.sessions.find((x) => x.conversationId === cid);
      if (!sess) return;
      try {
        await app.updateModelContext({
          content: [
            {
              type: 'text',
              text: `[Model Watchdog Session #${sess.shortId}] conversationId="${sess.conversationId}", modelLabel="${sess.modelLabel}", modelStr="${sess.modelStr}", isSubagent=${sess.isSubagent}, subagentType="${sess.subagentType || ''}", totalTokens=${sess.lastTotalIn}, cached=${sess.lastCachedIn}, uncached=${sess.lastUncachedIn}, avgThinkRatio=${sess.avgThinkRatioPct.toFixed(1)}%, zeroThinkTurns=${sess.zeroThinkTurns}, status="${sess.statusText}"`,
              _meta: {
                'com.google.antigravity/ui': {
                  label: `Watchdog #${sess.shortId}`,
                  description: `${sess.modelLabel} · ${fmtK(sess.lastTotalIn)} tokens`,
                },
              },
            },
          ],
        });
        showToast(t(`已附加 #${sess.shortId} 诊断至下一条消息`, `Attached #${sess.shortId} diagnostic`));
      } catch {
        showToast(t('请在对话右侧分栏中打开面板以附加诊断', 'Open in a conversation side pane to attach context'));
      }
    });
  });
}

app.ontoolresult = (result) => {
  const sc = result?.structuredContent as Partial<DashboardSnapshot> | undefined;
  if (!sc) return;
  if (sc.lazyLoad) {
    if (sc.forceRefresh) pendingForceRefresh = true;
    return;
  }
  state = sc as DashboardSnapshot;
  render();
};

app.onhostcontextchanged = (ctx) => {
  if (ctx.theme) {
    applyDocumentTheme(ctx.theme);
    document.documentElement.dataset.theme = ctx.theme;
  }
  if (ctx.styles?.variables) applyHostStyleVariables(ctx.styles.variables);
  if (ctx.locale) {
    detectedHostLocale = ctx.locale.toLowerCase();
    if (!state || !state.config?.locale || state.config.locale === 'auto') {
      applyLang(resolveEffectiveLang('auto'));
      render();
    }
  }
};

async function boot() {
  render();
  await app.connect();
  const ctx = app.getHostContext();
  if (ctx?.theme) {
    applyDocumentTheme(ctx.theme);
    document.documentElement.dataset.theme = ctx.theme;
  } else {
    document.documentElement.dataset.theme = 'dark';
  }
  if (ctx?.styles?.variables) applyHostStyleVariables(ctx.styles.variables);
  if (ctx?.locale) {
    detectedHostLocale = ctx.locale.toLowerCase();
    applyLang(resolveEffectiveLang(state?.config?.locale));
  }
  await refreshDashboard(pendingForceRefresh);
  pendingForceRefresh = false;
}

boot();
