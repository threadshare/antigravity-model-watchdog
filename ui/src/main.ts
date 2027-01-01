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
  code: `<svg class="icon icon-sm" viewBox="0 0 16 16" aria-hidden="true"><path d="m5.5 4.75-3.25 3.25 3.25 3.25M10.5 4.75l3.25 3.25-3.25 3.25"/></svg>`,
  chevronDown: `<svg class="icon icon-sm" viewBox="0 0 16 16" aria-hidden="true"><path d="m4.25 6.25 3.75 3.75 3.75-3.75"/></svg>`,
};

const CASE_ICON: Record<string, string> = {
  pro_routing: ICON.route,
  cold_compact: ICON.layers,
  zero_thinking: ICON.cpu,
  blind_edit: ICON.fileCheck,
  backend_variant: ICON.server,
};

// Two-layer copy: Layer 1 = plain user-perceived degradation problem & remedy; Layer 2 = technical mechanism (shown only when Technical Details is toggled on!)
const CASE_COPY: Record<
  string,
  {
    zh: { title: string; symptom: string; sub: string; mon: string; prot?: string; tech: (s: DashboardSnapshot) => string };
    en: { title: string; symptom: string; sub: string; mon: string; prot?: string; tech: (s: DashboardSnapshot) => string };
  }
> = {
  pro_routing: {
    zh: {
      title: '子代理掉档降智',
      symptom: '派出去干活的助手变弱',
      sub: '主对话明明选了聪明的大模型，但派出子代理查代码或拆任务时，系统默认可能悄悄换成轻量小模型顶替，导致分析变粗糙。',
      mon: '发现子代理被换成小模型时在聊天框提醒你，不改动任何请求。',
      prot: '自动让子代理强制继承你当前选的主力大模型，杜绝掉档（官方修复后自动停用）。',
      tech: (s) => `检测内部 "pro" 档位别名去向（当前：pro → ${s.probe.proTarget || '待探测'}），自动将 invoke_subagent / swarm 改写为继承父模型`,
    },
    en: {
      title: 'Subagent Model Downgrade',
      symptom: 'Helper agents feel weaker',
      sub: 'Even when your main chat runs a flagship model, spawned subagents can be silently assigned to a smaller lightweight model, lowering code quality.',
      mon: 'Alerts you in chat when a subagent drops to a smaller model, without altering requests.',
      prot: 'Forces subagents to inherit your active main-chat model automatically (auto-disarms once fixed upstream).',
      tech: (s) => `Tracks internal "pro" tier alias (currently: pro → ${s.probe.proTarget || 'pending'}); rewrites invoke_subagent(Model="pro") to "inherit"`,
    },
  },
  cold_compact: {
    zh: {
      title: '长对话隔夜变笨',
      symptom: '聊久了或隔夜后又慢又水',
      sub: '一个对话聊得太长且搁置过久后，临时记忆会失效；重读整段超长历史不仅响应巨慢，还会挤压模型的思考空间，导致回答变水、漏掉细节。',
      mon: '发现长对话变慢且思考量明显缩水时，在回复下方提示你输入 /compact 瘦身恢复智商。',
      prot: '向搁置已久的超长对话发消息前，先暂停提醒一次 /compact（不想压缩时 5 分钟内再发一次直接放行）。',
      tech: () => `监测服务端 KV Cache 失效后的 >64K 未缓存冷预填（uncached_in）及思考占比相对 14 日基线的跌幅`,
    },
    en: {
      title: 'Long-Chat Context Fatigue',
      symptom: 'Slow & shallow after idle',
      sub: 'When a long conversation sits idle overnight or across restarts, temporary memory expires — re-reading huge history slows replies and squeezes reasoning depth.',
      mon: 'Suggests /compact below the reply when a long thread slows down and thinking effort drops.',
      prot: 'Pauses once before sending to an idle long thread to suggest /compact (resending within 5 min passes straight through).',
      tech: () => `Monitors expired server KV-cache uncached prefill (>64K tokens) paired with thinking-ratio drop vs. 14-day baseline`,
    },
  },
  zero_thinking: {
    zh: {
      title: '跳过思考直接瞎答',
      symptom: '不经推理盲目连续改码',
      sub: '深度推理模型偶发“偷懒卡壳”，完全跳过内部思考直接甩出代码或连环调用工具——表面不报错，实际上逻辑漏洞百出。',
      mon: '主力推理模型一旦出现“零思考回复”，立即在对话内提示（自动排除轻量任务与只读搜索子代理）。',
      prot: '在连续自动改代码过程中一旦测到某一步“零思考”，立刻暂停后续连环操作，防止把代码越改越乱。',
      tech: () => `解码本地 SQLite gen_metadata Protobuf，捕获 High / XHigh 档位 think_tok == 0（自动豁免 Medium 与只读 research 子代理）`,
    },
    en: {
      title: 'Skipped-Thinking Replies',
      symptom: 'Reckless edits without reasoning',
      sub: 'Reasoning models occasionally skip internal thinking altogether and dump code or chain tool calls blindly — valid JSON on the surface, broken logic underneath.',
      mon: 'Warns in chat whenever a flagship reasoning model emits a zero-thinking reply (ignores lightweight/read-only helpers).',
      prot: 'Automatically pauses multi-step tool loops when a zero-thinking step occurs so files are not corrupted.',
      tech: () => `Decodes SQLite gen_metadata protobufs for think_tok == 0 on High / XHigh tiers (exempting Medium & read-only research subagents)`,
    },
  },
  blind_edit: {
    zh: {
      title: '没看文件就盲目乱改',
      symptom: '模型偷懒凭印象改大文件',
      sub: '模型降智时的典型坏习惯：在当前对话里根本没打开读过某个大文件，凭猜测就直接动手改代码，极易破坏原有功能。',
      mon: '后台统计模型“没读文件就直接改”的次数，帮你判断当前对话质量是否在下滑。',
      prot: '模型试图直接修改没读过的大文件前弹窗让你确认（点拒绝即可逼它先读完文件再改）。',
      tech: () => `追踪会话内 read_file / view_file 记录，对未读且 >2.5 KB 的 edit_file 返回 PreToolUse decision="ask"`,
    },
    en: {
      title: 'Editing Files Without Reading',
      symptom: 'Guessing file contents blindly',
      sub: 'A classic sign of model degradation: modifying an existing large file in the current chat without ever reading it first, risking broken logic.',
      mon: 'Counts unread file edits per model in the background so you can spot quality decay.',
      prot: 'Prompts for your confirmation before allowing edits to unread large files (deny to make the model read it first).',
      tech: () => `Tracks per-session file-read markers; intercepts edit_file on unread files >2.5 KB with PreToolUse decision="ask"`,
    },
  },
  backend_variant: {
    zh: {
      title: '后台暗换缩水模型',
      symptom: '所选模型与实际运行货不对板',
      sub: '你在界面上选的是满血高阶模型，但高峰期后台可能悄悄切成了带缩水后缀的减配版本接单，导致体感智商无征兆跳水。',
      mon: '实时核对“界面选的模型”与“后台真正在跑的模型”，一旦货不对板立即在聊天框和验真表中标出。',
      tech: () => `比对 UI modelLabel 与本地 SQLite gen_metadata.model_str，识别跨家族偏移及 -s / -lite 等未公告后缀`,
    },
    en: {
      title: 'Silent Backend Model Swap',
      symptom: 'UI picker vs. actual model mismatch',
      sub: 'You selected a full-power flagship model in the UI, but the server may route requests to a downsized variant during peak load, causing sudden quality drops.',
      mon: 'Verifies your selected UI model against the actual model serving each turn, flagging mismatches in chat and Model Check.',
      tech: () => `Compares UI modelLabel against SQLite gen_metadata.model_str to expose cross-family shifts and unannounced -s / -lite variants`,
    },
  },
};

const MODULE_LABEL: Record<string, { zh: string; en: string }> = {
  pro_routing: { zh: '子代理掉档', en: 'Subagent Downgrade' },
  cold_compact: { zh: '长对话变笨', en: 'Long-Chat Fatigue' },
  compact_advisor: { zh: '长对话变笨', en: 'Long-Chat Fatigue' },
  zero_thinking: { zh: '跳过思考', en: 'Skipped Thinking' },
  blind_edit: { zh: '未读盲改', en: 'Unread File Edit' },
  backend_variant: { zh: '暗换模型', en: 'Model Swap' },
  custom_rule: { zh: '自定义规则', en: 'Custom Rule' },
};

let state: DashboardSnapshot | null = null;
let activeTab: 'protect' | 'sessions' | 'trends' | 'events' = 'protect';
let selectedTrendModel = 'ALL';
let detectedHostLocale = (navigator.language || 'en').toLowerCase();
let lang: Lang = detectedHostLocale.startsWith('zh') ? 'zh' : 'en';
let showTechDetails = false;
let showAdvancedWorkshop = false;
let toastTimer: number | null = null;
let backtestOutput: BacktestResult | null = null;
let backtestBusy = false;
let pendingForceRefresh = false;
let userEditedDraft = false;

function defaultDraftForLang(l: Lang): CustomRule {
  return l === 'zh'
    ? {
        id: '',
        name: '思考投入过低预警 (<15%)',
        enabled: true,
        metric: 'think_ratio_pct',
        operator: '<',
        threshold: 15,
        textPattern: '',
        minOutTok: 120,
        modelFilter: 'neon',
        message: '当前回复思考投入低于 15%，若感觉回答变水建议执行 /compact',
      }
    : {
        id: '',
        name: 'Low Thinking Effort (<15%)',
        enabled: true,
        metric: 'think_ratio_pct',
        operator: '<',
        threshold: 15,
        textPattern: '',
        minOutTok: 120,
        modelFilter: 'neon',
        message: 'Thinking effort dropped below 15%; run /compact if replies feel shallow',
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

const app = new App({ name: 'Model Watchdog', version: '1.2.2' }, {});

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
    if (force) showToast(t('体检数据已更新', 'Health check updated'));
  }
}

function renderCaseCard(c: CaseCardView, s: DashboardSnapshot): string {
  const copy = CASE_COPY[c.id]?.[lang];
  const title = copy ? copy.title : c.title;
  const symptom = copy ? copy.symptom : '';
  const sub = copy ? copy.sub : c.subtitle;
  const monDesc = copy ? copy.mon : c.monitorDesc;
  const protDesc = copy ? copy.prot : c.protectDesc;
  const techText = copy ? copy.tech(s) : '';
  const iconSvg = CASE_ICON[c.id] || ICON.brand;

  const stateCls = c.mode === 'protect' ? 'is-protect' : c.mode === 'off' ? 'is-off' : '';

  let statusBadgeHtml = '';
  if (c.id === 'pro_routing' && s.probe.probeKnown) {
    if (s.probe.bugActive) {
      statusBadgeHtml = `<span class="badge badge-warn">${t('当前存在掉档风险', 'Downgrade Risk Active')}</span>`;
    } else {
      statusBadgeHtml = `<span class="badge badge-ok">${t('当前未掉档', 'No Downgrade')}</span>`;
    }
  }

  const optControls =
    c.options && c.options.length > 0
      ? `<div class="inline-options">
          ${c.options
            .map((o) => {
              const labelTxt =
                o.paramKey === 'cold_compact.threshold_tokens'
                  ? t('对话长度超过', 'Chat length >')
                  : o.paramKey === 'cold_compact.idle_minutes'
                  ? t('搁置超过', 'Idle >')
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
        <span class="behavior-tag">${t('已关闭', 'Off')}</span>
        <span>${t('不检测、不提醒此项。', 'Checks and alerts are turned off for this scenario.')}</span>
      </div>`;
  } else if (c.mode === 'protect' && protDesc) {
    behaviorHtml = `
      <div class="behavior-active">
        <span class="behavior-tag">${t('自动防降质已开启', 'Auto-Guard Active')}</span>
        <span>${esc(protDesc)}</span>
      </div>`;
  } else {
    behaviorHtml = `
      <div class="behavior-active">
        <span class="behavior-tag">${t('当前：仅提醒', 'Current: Alert Only')}</span>
        <span>${esc(monDesc)}</span>
      </div>
      ${
        c.allowProtect && protDesc
          ? `<div class="behavior-upgrade">${t('切到「自动防降质」后：', 'When Auto-Guard is enabled: ')}${esc(protDesc)}</div>`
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
              ${symptom ? `<span class="rule-symptom-tag">${esc(symptom)}</span>` : ''}
              ${statusBadgeHtml}
              ${
                c.hits7d > 0
                  ? `<span class="badge">${t(`近7日遇到 ${c.hits7d} 次`, `Seen ${c.hits7d}× (7d)`)}</span>`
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
            ${c.mode === 'monitor' ? '<span class="status-dot info"></span>' : ''}${t('仅提醒', 'Alert Only')}
          </button>
          ${
            c.allowProtect
              ? `<button type="button" class="seg-item ${c.mode === 'protect' ? 'active' : ''}" data-case-id="${esc(c.id)}" data-mode-val="protect">
                  ${c.mode === 'protect' ? '<span class="status-dot ok"></span>' : ''}${t('自动防降质', 'Auto-Guard')}
                </button>`
              : ''
          }
        </div>
      </div>

      ${
        showTechDetails && techText
          ? `<div class="tech-strip"><span class="tech-label">${t('技术原理：', 'Technical basis:')}</span><span>${esc(techText)}</span></div>`
          : ''
      }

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
  const isOpen = showAdvancedWorkshop || backtestOutput !== null || rules.length > 0;

  return `
    <section class="panel">
      <div class="adv-toggle-bar" id="btn-toggle-workshop">
        <div>
          <div class="panel-title-wrap">
            ${ICON.sliders}
            <span class="panel-title">${t('进阶：自定义降智检测规则与 30 天历史回测', 'Advanced: Custom Degradation Rules & 30-Day Backtest')}</span>
            ${rules.length > 0 ? `<span class="badge">${rules.length}</span>` : ''}
          </div>
          <div class="panel-sub">${t('遇到新的疑似降智现象时，可按思考占比、响应延迟或后台模型名自建规则，并回测本机近 30 天发生频率。', 'Define custom threshold or model-ID monitors and test how often they occurred across your last 30 days of logs.')}</div>
        </div>
        <button type="button" class="ghost-btn">
          <span>${isOpen ? t('收起', 'Collapse') : t('展开配置', 'Expand')}</span>
          ${ICON.chevronDown}
        </button>
      </div>

      ${
        isOpen
          ? `<div style="margin-top:14px;padding-top:14px;border-top:1px solid var(--border)">
              <div class="template-bar" style="margin-bottom:10px">
                <span class="template-label">${t('常用模板：', 'Quick templates:')}</span>
                <button type="button" class="ghost-btn" data-preset="low_think">${t('回答变水（思考投入 < 15%）', 'Shallow Reply (Think < 15%)')}</button>
                <button type="button" class="ghost-btn" data-preset="slow_ttft">${t('严重卡顿（首字等待 > 90s）', 'Severe Lag (Wait > 90s)')}</button>
                <button type="button" class="ghost-btn" data-preset="variant_s">${t('暗换缩水版（模型名含 -s）', 'Downsized Model (-s suffix)')}</button>
              </div>

              <div class="form-grid">
                <label class="field">
                  <span class="field-label">${t('规则名称', 'Rule Name')}</span>
                  <input id="cr-name" type="text" value="${esc(draftRule.name)}" />
                </label>
                <label class="field">
                  <span class="field-label">${t('检测维度', 'Check Dimension')}</span>
                  <select id="cr-metric">
                    <option value="think_ratio_pct" ${draftRule.metric === 'think_ratio_pct' ? 'selected' : ''}>${t('思考投入占比 (%)', 'Thinking Effort (%)')}</option>
                    <option value="think_tok" ${draftRule.metric === 'think_tok' ? 'selected' : ''}>${t('思考字数 (Tokens)', 'Thinking Tokens')}</option>
                    <option value="uncached_in" ${draftRule.metric === 'uncached_in' ? 'selected' : ''}>${t('重读冷历史长度', 'Uncached History Tokens')}</option>
                    <option value="ttft_sec" ${draftRule.metric === 'ttft_sec' ? 'selected' : ''}>${t('首字等待耗时 (秒)', 'First-Token Wait (sec)')}</option>
                    <option value="decode_tps" ${draftRule.metric === 'decode_tps' ? 'selected' : ''}>${t('输出速度 (tok/s)', 'Output Speed (tok/s)')}</option>
                    <option value="model_str" ${draftRule.metric === 'model_str' ? 'selected' : ''}>${t('后台实际模型名', 'Actual Backend Model ID')}</option>
                  </select>
                </label>
                <label class="field">
                  <span class="field-label">${t('条件', 'Condition')}</span>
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
                  <span class="field-label">${isStringMetric ? t('包含关键词', 'Keyword') : t('触发数值', 'Value')}</span>
                  ${
                    isStringMetric
                      ? `<input id="cr-pat" type="text" value="${esc(draftRule.textPattern)}" placeholder="-s" />`
                      : `<input id="cr-val" type="number" step="any" value="${draftRule.threshold}" />`
                  }
                </label>
                <label class="field">
                  <span class="field-label">${t('限定模型（可选）', 'Model Filter')}</span>
                  <input id="cr-model" type="text" value="${esc(draftRule.modelFilter)}" placeholder="${t('全部，或如 neon', 'All, or e.g. neon')}" />
                </label>
                <label class="field">
                  <span class="field-label">${t('忽略短回复 (<Tokens)', 'Ignore Short Replies')}</span>
                  <input id="cr-minout" type="number" value="${draftRule.minOutTok}" />
                </label>
              </div>

              <div class="form-row-bottom">
                <label class="field">
                  <span class="field-label">${t('触发时给你的提醒语', 'Alert Shown in Chat')}</span>
                  <input id="cr-msg" type="text" value="${esc(draftRule.message)}" />
                </label>
                <div class="form-btns">
                  <button type="button" class="action-btn" id="btn-backtest" ${backtestBusy ? 'disabled' : ''}>
                    ${ICON.history}
                    <span>${backtestBusy ? t('正在回测...', 'Testing...') : t('回测近 30 天记录', 'Backtest 30 Days')}</span>
                  </button>
                  <button type="button" class="primary-btn" id="btn-save-rule">
                    ${ICON.plus}
                    <span>${t('保存启用', 'Save Rule')}</span>
                  </button>
                </div>
              </div>

              ${
                backtestOutput
                  ? `<div class="bt-result">
                      <div class="bt-summary">
                        <span>${t('近 30 天历史回测：在', '30-day replay: out of')} <b class="tabular">${fmtNum(backtestOutput.totalChecked)}</b> ${t('次回复中，有', 'replies,')} <b class="tabular tone-warn">${fmtNum(backtestOutput.matchedCount)}</b> ${t('次符合该降智特征', 'matched this degradation pattern')} (<span class="tabular">${backtestOutput.matchRatePct.toFixed(2)}%</span>)</span>
                      </div>
                      ${
                        backtestOutput.samples && backtestOutput.samples.length > 0
                          ? `<div class="table-wrap">
                              <table class="data-table">
                                <thead>
                                  <tr>
                                    <th>${t('发生时间', 'Time')}</th>
                                    <th>${t('当时模型', 'Model')}</th>
                                    <th>${t('思考投入占比', 'Thinking Effort')}</th>
                                    <th>${t('重读历史量', 'Uncached History')}</th>
                                    <th>${t('首字等待', 'Wait Time')}</th>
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
                      <div class="section-heading" style="margin-bottom:8px">${t('已启用的自定义规则', 'Saved Custom Rules')}</div>
                      <div class="activity-list">
                        ${rules
                          .map(
                            (r) => `
                          <div class="activity-row" style="flex-direction:row;align-items:center;justify-content:space-between;gap:10px">
                            <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
                              <span class="status-dot ${r.enabled ? 'ok' : ''}"></span>
                              <span style="font-weight:500">${esc(r.name)}</span>
                              ${r.source === 'file' ? `<span class="badge">rules.d</span>` : ''}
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
              <div>
                <div class="callout-title">${t('发现 1 项常见降智隐患：派出的「子代理」会被系统换成轻量小模型', 'Quality Risk Detected: Helper subagents are being routed to a smaller lightweight model')}</div>
                <div class="callout-desc">
                  ${t('当主对话把搜索、审查或编码子任务交给子代理时，默认会被分配给小模型顶替，导致子代理结果明显变水。', 'When your main chat delegates research or coding tasks to a subagent, it can silently drop to a smaller model and return shallow results.')}
                </div>
                ${
                  showTechDetails
                    ? `<div class="callout-tech">${t(`技术细节：内部 "pro" 档位当前指向 ${s.probe.proTarget}`, `Technical detail: internal "pro" alias currently resolves to ${s.probe.proTarget}`)}</div>`
                    : ''
                }
              </div>
            </div>
            <button type="button" class="primary-btn" data-case-id="pro_routing" data-mode-val="protect">
              <span>${t('一键锁定主力模型', 'Lock Main Model')}</span>
            </button>
          </div>`
        : ''
    }

    <div class="section-bar">
      <div class="section-bar-left">
        <span class="section-heading">${t('5 大常见「模型降智 / 降质」场景与自救开关', '5 Common Model Degradation Scenarios & Auto-Guards')}</span>
        <span class="section-note">${t('默认全部为「仅提醒」（不改任何请求）；需要客户端自动兜底时再切到「自动防降质」', 'All rules default to Alert Only (zero mutation); switch to Auto-Guard for automatic protection')}</span>
      </div>
      <button type="button" class="ghost-btn ${showTechDetails ? 'is-on' : ''}" id="btn-toggle-tech">
        ${ICON.code}
        <span>${showTechDetails ? t('隐藏技术原理', 'Hide Tech Details') : t('显示技术原理', 'Technical Details')}</span>
      </button>
    </div>

    <div class="rule-list">
      ${(s.cases || []).map((c) => renderCaseCard(c, s)).join('')}
    </div>

    ${renderCustomWorkshop(s)}
  `;
}

function renderSessionStatusBadge(sess: SessionSummary): string {
  if (sess.statusTag === 'anomaly') {
    return `<span class="badge badge-crit"><span class="status-dot crit"></span>${esc(
      t(`跳过思考 · ${sess.zeroThinkTurns} 次`, `Skipped Thinking · ${sess.zeroThinkTurns}×`)
    )}</span>`;
  }
  if (sess.needsCompact) {
    return `<span class="badge badge-warn"><span class="status-dot warn"></span>${esc(
      t(`易变笨 · 建议瘦身 (${fmtK(sess.lastTotalIn)})`, `Fatigued · Run /compact (${fmtK(sess.lastTotalIn)})`)
    )}</span>`;
  }
  return `<span class="badge badge-ok"><span class="status-dot ok"></span>${esc(
    t(`状态清爽 · ${fmtK(sess.lastTotalIn)}`, `Fresh · ${fmtK(sess.lastTotalIn)}`)
  )}</span>`;
}

function renderSessionsTab(s: DashboardSnapshot): string {
  const list = s.sessions || [];
  return `
    <div class="legend-strip">
      <span>${t('对话聊太长且隔夜/搁置后，模型重读庞大历史会变慢变笨。对标黄对话发送一次 /compact 压缩历史，就能立刻恢复满血思考。', 'Long chats become slow and forgetful after sitting idle. Run /compact on amber threads before continuing to restore full reasoning.')}</span>
      <div class="legend-items">
        <span class="legend-item"><span class="swatch warm"></span>${t('热记忆（秒回）', 'Warm Memory')}</span>
        <span class="legend-item"><span class="swatch cold"></span>${t('需重读的冷历史（易降智）', 'Cold Re-read (Fatigue Risk)')}</span>
      </div>
    </div>

    ${
      list.length === 0
        ? `<div class="panel empty-state">${t('暂无本地对话记录', 'No local conversations recorded yet')}</div>`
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
                    return `<span class="spark-col ${cls}" style="height:${h}px" title="${t('思考投入', 'Thinking')}: ${v.toFixed(1)}%"></span>`;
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
                            showTechDetails && sess.modelLabel && sess.modelStr
                              ? `<span style="color:var(--fg-faint)">→</span><code>${esc(sess.modelStr)}</code>`
                              : ''
                          }
                        </span>
                      </div>
                      <div class="session-actions">
                        <span style="font-size:11.5px;color:var(--fg-muted)" class="tabular">${sess.turnCount} ${t('轮', 'turns')} · ${fmtAgo(sess.lastActiveTs)}</span>
                        ${
                          sess.needsCompact
                            ? `<button type="button" class="primary-btn" style="height:27px;padding:0 10px" data-copy-compact="1">${ICON.copy}<span>${t('复制 /compact 去瘦身', 'Copy /compact')}</span></button>`
                            : ''
                        }
                        <button type="button" class="ghost-btn" data-attach-cid="${esc(sess.conversationId)}">${ICON.attach}<span>${t('带入对话分析', 'Attach Info')}</span></button>
                      </div>
                    </div>

                    <div class="session-metrics">
                      <div class="bar-track">
                        <div class="bar-warm" style="width:${warmPct}%"></div>
                        <div class="bar-cold" style="width:${coldPct}%"></div>
                      </div>
                      <div class="metric-readouts">
                        <span>${t('上下文总长', 'Context')} <b>${fmtK(sess.lastTotalIn)}</b></span>
                        <span>${t('热记忆', 'Warm')} <b>${fmtK(sess.lastCachedIn)}</b></span>
                        <span>${t('冷重读', 'Cold')} <b>${fmtK(sess.lastUncachedIn)}</b></span>
                        <span>${t('平均思考投入', 'Avg Thinking')} <b>${sess.avgThinkRatioPct.toFixed(0)}%</b></span>
                        ${sparkBars ? `<span class="spark" title="${t('最近每轮思考投入趋势', 'Recent per-turn thinking trend')}">${sparkBars}</span>` : ''}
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
        `<circle cx="${xAt(i).toFixed(1)}" cy="${yRatio(p.thinkRatioPct).toFixed(1)}" r="2.8" fill="var(--accent)"><title>${p.date}: ${p.thinkRatioPct.toFixed(1)}% · ${p.medTtftSec.toFixed(1)}s (${p.requests})</title></circle>`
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
          <div class="panel-title">${t('近 14 天模型思考投入趋势（有没有偷偷变懒？）', '14-Day Model Thinking Effort (Is Reasoning Dropping?)')}</div>
          <div class="chart-legend" style="margin-top:4px">
            <span><span class="line-swatch"></span>${t('思考投入占比（越高代表推理越充分）', 'Thinking Effort % (higher = deeper reasoning)')}</span>
            <span><span class="line-swatch dashed"></span>${t('首字等待耗时（秒）', 'First-Token Wait (sec)')}</span>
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
          <div class="panel-title">${t('模型验真表：界面选的模型 vs 后台实际接单模型（近 30 天）', 'Model Authenticity Check: Selected Model vs. Actual Backend (30 Days)')}</div>
          <div class="panel-sub">${t('帮你确认后台跑的是不是满血原版，一旦出现带 -s / -lite 后缀的减配缩水版或跨家族掉包会直接标黄。', 'Verifies whether the server actually ran the full model you selected or silently swapped in a downsized -s / -lite variant.')}</div>
        </div>
      </div>
      <div class="table-wrap">
        <table class="data-table">
          <thead>
            <tr>
              <th>${t('你在界面选的模型', 'What You Selected in UI')}</th>
              <th>${t('后台实际运行的模型', 'Actual Backend Model')}</th>
              <th>${t('验真结果', 'Authenticity')}</th>
              <th>${t('回复次数', 'Replies')}</th>
              <th>${t('思考投入', 'Thinking %')}</th>
              <th>${t('跳过思考', '0-Think')}</th>
              <th>${t('生成速度', 'Speed')}</th>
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
                      ? `<span class="badge badge-warn" title="${esc(r.mismatchNote)}">${t('货不对板（疑似缩水版）', 'Downsized / Swapped')}</span>`
                      : `<span class="badge badge-ok">${ICON.check}${t('原版一致', 'Authentic')}</span>`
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
  if (m) return `Edited file without reading first: ${m[1]}`;
  m = s.match(/冷会话恢复[（(]闲置\s*(\d+)\s*分钟，约\s*(\d+K)\s*Tokens[）)]/);
  if (m) return `Resumed long idle chat (idle ${m[1]}m, ~${m[2]} tokens); /compact recommended`;
  m = s.match(/(?:观察记录|常规直出观察).*?[：:]\s*(.+?)\s*[（(].*?[）)].*?输出\s*(\d+)\s*Tokens/);
  if (m) return `Lightweight direct reply observed: ${m[1]} (${m[2]} tokens)`;
  m = s.match(/会话意外运行在 Helium\s*\((.+?)\)/);
  if (m) return `Chat unexpectedly downgraded to smaller Helium model (${m[1]})`;
  return s;
}

function renderEventsTab(s: DashboardSnapshot): string {
  const evs = s.events || [];
  return `
    <section class="panel">
      <div class="panel-head">
        <div>
          <div class="panel-title">${t(`降智隐患与自动保护记录（共 ${evs.length} 条）`, `Degradation Alerts & Auto-Guard History (${evs.length})`)}</div>
          <div class="panel-sub">${t('按时间记录每次抓到的降智苗头（长对话过载、未读乱改、子代理掉档等）及处理动作。', 'Timeline of detected quality risks (idle long chats, unread edits, subagent downgrades) and automatic fixes.')}</div>
        </div>
        ${
          evs.length > 0
            ? `<button type="button" class="ghost-btn" id="btn-clear-events">${ICON.trash}<span>${t('清空记录', 'Clear')}</span></button>`
            : ''
        }
      </div>
      ${
        evs.length === 0
          ? `<div class="empty-state">${t('近期未捕获任何降智或异常记录，模型表现很稳定。', 'No degradation signals recorded recently — model quality looks solid.')}</div>`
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
                          ${e.mode === 'protect' ? t('已自动保护', 'Auto-Guarded') : t('仅提醒', 'Alert Only')}
                        </span>
                        <span class="badge">${esc(modName)}</span>
                        <span class="activity-title">${esc(summaryText)}</span>
                        <span class="activity-time">${esc(tsStr)}</span>
                      </div>
                      <div class="activity-meta">
                        ${e.conversationId ? `${t('对话', 'Chat')} #${esc(e.conversationId.slice(0, 8))}` : ''}
                        ${showTechDetails && e.modelStr ? ` · <code>${esc(e.modelStr)}</code>` : ''}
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
    root.innerHTML = `<div class="container"><div class="panel empty-state">${t('正在体检本地对话质量...', 'Checking local model quality...')}</div></div>`;
    return;
  }

  const s = state;
  const activeProtectCount = (s.cases || []).filter((c) => c.mode === 'protect').length;
  const compactNeededCount = (s.sessions || []).filter((x) => x.needsCompact).length;
  const proDowngradeExposed = s.probe.bugActive && s.config.modes['pro_routing'] !== 'protect';

  const riskCount =
    (s.kpi7d.strictZeroSessions > 0 ? 1 : 0) +
    (s.kpi7d.variantMismatchCount > 0 ? 1 : 0) +
    (proDowngradeExposed ? 1 : 0);

  const dotTone = s.overallStatus === 'critical' ? 'crit' : riskCount > 0 ? 'warn' : 'ok';
  const statusShort =
    s.overallStatus === 'critical'
      ? t('检测到明显降智', 'Degradation Detected')
      : riskCount > 0
      ? t(`发现 ${riskCount} 项降智隐患`, `${riskCount} Quality Risk`)
      : t('智商在线（无降智）', 'Full Quality');

  // Tile 1: Thinking Effort
  const thinkDropped =
    s.kpi7d.baselineThinkRatioPct > 10 && s.kpi7d.thinkRatioPct < s.kpi7d.baselineThinkRatioPct * 0.72;
  const tile1Val = thinkDropped
    ? t(`偏低 · ${s.kpi7d.thinkRatioPct.toFixed(0)}%`, `Low · ${s.kpi7d.thinkRatioPct.toFixed(0)}%`)
    : t(`正常 · ${s.kpi7d.thinkRatioPct.toFixed(0)}%`, `Healthy · ${s.kpi7d.thinkRatioPct.toFixed(0)}%`);
  const tile1Sub = t(
    `回答前有充分推理（日常 ${s.kpi7d.baselineThinkRatioPct.toFixed(0)}%）`,
    `14-day normal level: ${s.kpi7d.baselineThinkRatioPct.toFixed(0)}%`
  );

  // Tile 2: Skipped-Thinking Replies
  const tile2Val =
    s.kpi7d.strictZeroTurns > 0
      ? t(`${s.kpi7d.strictZeroTurns} 次异常`, `${s.kpi7d.strictZeroTurns} Faults`)
      : t('0 次', '0');
  const tile2Sub =
    s.kpi7d.strictZeroTurns > 0
      ? t('主力模型出现不思考直接作答', 'Main model skipped reasoning')
      : t('近 7 日未出现“不思考瞎改”', 'No skipped-thinking replies (7d)');

  // Tile 3: Long-Chat Fatigue
  const tile3Val =
    compactNeededCount > 0
      ? t(`${compactNeededCount} 个需瘦身`, `${compactNeededCount} Need /compact`)
      : t('全部清爽', 'All Fresh');
  const tile3Sub =
    compactNeededCount > 0
      ? t('聊太长搁置后会变笨，点此去压缩', 'Click to view & copy /compact')
      : t('当前无过载变冷的超长老对话', 'No overloaded cold long chats');

  // Tile 4: Silent Model Swap / Downgrade
  let tile4Tone = 'tone-ok';
  let tile4Val = t('未发现', 'None');
  let tile4Sub = t('所选模型与后台运行一致', 'Selected & actual models match');
  if (s.kpi7d.variantMismatchCount > 0) {
    tile4Tone = 'tone-crit';
    tile4Val = t(`抓到 ${s.kpi7d.variantMismatchCount} 次`, `${s.kpi7d.variantMismatchCount} Swaps`);
    tile4Sub = t('发现后台切换减配变体，点此核对', 'Click to inspect swapped models');
  } else if (proDowngradeExposed) {
    tile4Tone = 'tone-warn';
    tile4Val = t('子代理易掉档', 'Subagent Risk');
    tile4Sub = t('派出的子代理默认会被换成小模型', 'Subagents default to smaller model');
  }

  root.innerHTML = `
    <header class="topbar">
      <div class="topbar-inner">
        <div class="topbar-row">
          <div class="brand">
            <span class="brand-mark">${ICON.brand}</span>
            <span class="brand-title">Model Watchdog</span>
            <span class="status-chip" title="${esc(s.headline)}">
              <span class="status-dot ${dotTone}"></span>
              <span>${esc(statusShort)}</span>
            </span>
          </div>
          <div class="topbar-actions">
            <select id="sel-locale" aria-label="Language" title="${t('界面与通知语言（默认跟随客户端）', 'Language (follows Antigravity host by default)')}" style="height:26px;font-size:11.5px;padding:0 6px">
              <option value="auto" ${(s.config.locale || 'auto') === 'auto' ? 'selected' : ''}>${t('自动 (跟随软件)', 'Auto (Host)')}</option>
              <option value="zh" ${s.config.locale === 'zh' ? 'selected' : ''}>简体中文</option>
              <option value="en" ${s.config.locale === 'en' ? 'selected' : ''}>English</option>
            </select>
            <button type="button" class="icon-btn" id="btn-refresh" title="${t('重新体检', 'Re-check')}" aria-label="Refresh">
              ${ICON.refresh}
            </button>
          </div>
        </div>

        <nav class="tabs" role="tablist">
          <button type="button" role="tab" class="tab-btn ${activeTab === 'protect' ? 'active' : ''}" data-tab="protect">
            <span>${t('防降智保护', 'Quality Guards')}</span>
            ${activeProtectCount > 0 ? `<span class="tab-count">${activeProtectCount}</span>` : ''}
          </button>
          <button type="button" role="tab" class="tab-btn ${activeTab === 'sessions' ? 'active' : ''}" data-tab="sessions">
            <span>${t('长对话瘦身 (/compact)', 'Long Chats')}</span>
            ${compactNeededCount > 0 ? `<span class="tab-count warn">${compactNeededCount}</span>` : ''}
          </button>
          <button type="button" role="tab" class="tab-btn ${activeTab === 'trends' ? 'active' : ''}" data-tab="trends">
            <span>${t('智商趋势与验真', 'Trends & Model Check')}</span>
          </button>
          <button type="button" role="tab" class="tab-btn ${activeTab === 'events' ? 'active' : ''}" data-tab="events">
            <span>${t('捕获记录', 'History')}</span>
            ${s.events.length > 0 ? `<span class="tab-count">${s.events.length}</span>` : ''}
          </button>
        </nav>
      </div>
    </header>

    <main class="container">
      <section class="kpi-grid">
        <div class="kpi-tile clickable" data-jump-tab="trends">
          <div class="kpi-head">${t('模型思考投入', 'Thinking Effort')}</div>
          <div class="kpi-value ${thinkDropped ? 'tone-warn' : 'tone-ok'}">${esc(tile1Val)}</div>
          <div class="kpi-sub" title="${esc(tile1Sub)}">${esc(tile1Sub)}</div>
        </div>
        <div class="kpi-tile">
          <div class="kpi-head">${t('跳过思考瞎答', 'Skipped Thinking')}</div>
          <div class="kpi-value ${s.kpi7d.strictZeroTurns > 0 ? 'tone-crit' : 'tone-ok'}">${esc(tile2Val)}</div>
          <div class="kpi-sub" title="${esc(tile2Sub)}">${esc(tile2Sub)}</div>
        </div>
        <div class="kpi-tile clickable" data-jump-tab="sessions">
          <div class="kpi-head">${t('长对话变笨风险', 'Long-Chat Fatigue')}</div>
          <div class="kpi-value ${compactNeededCount > 0 ? 'tone-warn' : 'tone-ok'}">${esc(tile3Val)}</div>
          <div class="kpi-sub" title="${esc(tile3Sub)}">${esc(tile3Sub)}</div>
        </div>
        <div class="kpi-tile clickable" data-jump-tab="${s.kpi7d.variantMismatchCount > 0 ? 'trends' : 'protect'}">
          <div class="kpi-head">${t('偷换缩水模型', 'Silent Model Swap')}</div>
          <div class="kpi-value ${tile4Tone}">${esc(tile4Val)}</div>
          <div class="kpi-sub" title="${esc(tile4Sub)}">${esc(tile4Sub)}</div>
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

  document.getElementById('btn-toggle-tech')?.addEventListener('click', () => {
    showTechDetails = !showTechDetails;
    render();
  });

  document.getElementById('btn-toggle-workshop')?.addEventListener('click', () => {
    showAdvancedWorkshop = !showAdvancedWorkshop;
    render();
  });

  document.querySelectorAll<HTMLElement>('[data-jump-tab]').forEach((el) => {
    el.addEventListener('click', () => {
      activeTab = el.dataset.jumpTab as typeof activeTab;
      render();
    });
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
          off: t('已关闭该项提醒', 'Turned off'),
          monitor: t('已切换为「仅提醒」（不改任何请求）', 'Switched to Alert Only (zero mutation)'),
          protect: t('已开启「自动防降质」保护', 'Auto-Guard protection enabled'),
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
        showToast(t('设置已保存', 'Setting updated'));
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
          name: t('思考投入过低预警 (<15%)', 'Shallow Reply (Think <15%)'),
          enabled: true,
          metric: 'think_ratio_pct',
          operator: '<',
          threshold: 15,
          textPattern: '',
          minOutTok: 120,
          modelFilter: 'neon',
          message: t('当前回复思考投入低于 15%，若感觉变水建议执行 /compact', 'Thinking effort dropped below 15%; run /compact if replies feel shallow'),
        };
      } else if (p === 'slow_ttft') {
        draftRule = {
          id: '',
          name: t('严重卡顿预警 (>90s)', 'Severe Lag (>90s)'),
          enabled: true,
          metric: 'ttft_sec',
          operator: '>',
          threshold: 90,
          textPattern: '',
          minOutTok: 10,
          modelFilter: '',
          message: t('首字等待超过 90 秒，建议检查对话是否过长需要 /compact', 'Wait exceeded 90s; consider /compact on long chats'),
        };
      } else if (p === 'variant_s') {
        draftRule = {
          id: '',
          name: t('抓出 -s 减配缩水模型', 'Catch Downsized -s Model'),
          enabled: true,
          metric: 'model_str',
          operator: 'contains',
          threshold: 0,
          textPattern: '-s',
          minOutTok: 1,
          modelFilter: '',
          message: t('后台实际接单模型带有 -s 缩水后缀', 'Actual backend model has a downsized -s suffix'),
        };
      }
      backtestOutput = null;
      render();
    });
  });

  document.getElementById('btn-backtest')?.addEventListener('click', async () => {
    readDraftRuleFromDOM();
    showAdvancedWorkshop = true;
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
      showToast(t('请填写规则名称', 'Please enter a rule name'));
      return;
    }
    const toSave = { ...draftRule, id: 'rule_' + Date.now(), enabled: true };
    const snap = await callBackend<DashboardSnapshot>('app_save_custom_rule', { rule: toSave });
    if (snap) {
      state = snap;
      render();
      showToast(t(`已启用规则：${toSave.name}`, `Rule enabled: ${toSave.name}`));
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
        showToast(t('已删除规则', 'Rule deleted'));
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
      showToast(t('记录已清空', 'History cleared'));
    }
  });

  document.querySelectorAll<HTMLButtonElement>('[data-copy-compact]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const ok = await copyTextWithFallback('/compact');
      showToast(
        ok
          ? t('已复制 /compact，粘贴到该对话发送即可恢复状态', 'Copied /compact — paste in that chat to restore quality')
          : t('请在该对话框输入 /compact', 'Type /compact in that chat')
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
        showToast(t(`已把 #${sess.shortId} 体检情况附带到下一条消息`, `Attached #${sess.shortId} info to next message`));
      } catch {
        showToast(t('请在聊天右侧分栏打开面板后点击附带', 'Open in a chat side pane to attach'));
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
