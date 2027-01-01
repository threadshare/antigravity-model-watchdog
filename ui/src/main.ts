import {
  App,
  applyDocumentTheme,
  applyHostStyleVariables,
} from '@modelcontextprotocol/ext-apps';

type ModuleMode = 'off' | 'monitor' | 'protect';
type Lang = 'zh' | 'en';
type ViewTab = 'radar' | 'sessions' | 'trends' | 'advanced' | 'events';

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
  title?: string;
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
    maxParallelTools: number;
    parallelProbeKnown: boolean;
    serialToolsBug: boolean;
    checkedAt: number;
  };
  kpi7d: {
    requests: number;
    thinkRatioPct: number;
    baselineThinkRatioPct: number;
    strictZeroSessions: number;
    strictZeroTurns: number;
    shallowLoopSessions: number;
    shallowLoopHits: number;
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
  radar: `<svg class="icon" viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="5.75"/><circle cx="8" cy="8" r="2.6"/><path d="M8 8 12.1 3.9"/></svg>`,
  shieldBolt: `<svg class="icon" viewBox="0 0 16 16" aria-hidden="true"><path d="M8 1.75 13 3.6v3.9c0 3.25-2.15 5.85-5 6.85-2.85-1-5-3.6-5-6.85V3.6L8 1.75Z"/><path d="M8.4 5.1 6.4 8.2h2l-.8 2.9 2.2-3.2H7.8l.6-2.8Z"/></svg>`,
  refresh: `<svg class="icon" viewBox="0 0 16 16" aria-hidden="true"><path d="M13.25 8A5.25 5.25 0 1 1 11.7 4.3"/><path d="M13.25 2.75v2.6h-2.6"/></svg>`,
  route: `<svg class="icon" viewBox="0 0 16 16" aria-hidden="true"><circle cx="4" cy="4" r="1.5"/><circle cx="12" cy="4" r="1.5"/><circle cx="12" cy="12" r="1.5"/><path d="M5.5 4h5M4 5.5v2a2.5 2.5 0 0 0 2.5 2.5h1.5a2 2 0 0 1 2 2h.5"/></svg>`,
  layers: `<svg class="icon" viewBox="0 0 16 16" aria-hidden="true"><path d="M8 2.25 13.75 5.2 8 8.15 2.25 5.2 8 2.25Z"/><path d="m2.25 8.1 5.75 2.95 5.75-2.95"/><path d="m2.25 11 5.75 2.95L13.75 11"/></svg>`,
  cpu: `<svg class="icon" viewBox="0 0 16 16" aria-hidden="true"><rect x="4" y="4" width="8" height="8" rx="1.5"/><path d="M6.5 4V2.25M9.5 4V2.25M6.5 13.75V12M9.5 13.75V12M4 6.5H2.25M4 9.5H2.25M13.75 6.5H12M13.75 9.5H12"/></svg>`,
  fileCheck: `<svg class="icon" viewBox="0 0 16 16" aria-hidden="true"><path d="M9.5 2.25H4.75A1.5 1.5 0 0 0 3.25 3.75v8.5a1.5 1.5 0 0 0 1.5 1.5h6.5a1.5 1.5 0 0 0 1.5-1.5V5.5L9.5 2.25Z"/><path d="M9.25 2.25V5.5h3.5"/><path d="m6.2 9.4 1.35 1.35 2.45-2.5"/></svg>`,
  server: `<svg class="icon" viewBox="0 0 16 16" aria-hidden="true"><rect x="2.5" y="2.75" width="11" height="4.25" rx="1.2"/><rect x="2.5" y="9" width="11" height="4.25" rx="1.2"/><circle cx="4.75" cy="4.88" r=".65" fill="currentColor" stroke="none"/><circle cx="4.75" cy="11.12" r=".65" fill="currentColor" stroke="none"/></svg>`,
  sliders: `<svg class="icon" viewBox="0 0 16 16" aria-hidden="true"><path d="M2.5 4.5h7M11.5 4.5h2M2.5 8h2.5M7 8h6.5M2.5 11.5h5.5M10 11.5h3.5"/><circle cx="10.5" cy="4.5" r="1.25"/><circle cx="6" cy="8" r="1.25"/><circle cx="9" cy="11.5" r="1.25"/></svg>`,
  check: `<svg class="icon icon-sm" viewBox="0 0 16 16" aria-hidden="true"><path d="m3.5 8.2 3 3 6-6.2"/></svg>`,
  copy: `<svg class="icon icon-sm" viewBox="0 0 16 16" aria-hidden="true"><rect x="5.5" y="5.5" width="8" height="8" rx="1.5"/><path d="M10.5 5.5V4a1.5 1.5 0 0 0-1.5-1.5H4A1.5 1.5 0 0 0 2.5 4v5A1.5 1.5 0 0 0 4 10.5h1.5"/></svg>`,
  attach: `<svg class="icon icon-sm" viewBox="0 0 16 16" aria-hidden="true"><path d="m13.2 7.4-5.4 5.4a3.2 3.2 0 0 1-4.5-4.5l5.6-5.6a2.1 2.1 0 1 1 3 3l-5.5 5.5a1 1 0 0 1-1.4-1.4l4.8-4.8"/></svg>`,
  history: `<svg class="icon icon-sm" viewBox="0 0 16 16" aria-hidden="true"><path d="M2.75 8a5.25 5.25 0 1 0 1.4-3.58L2.75 5.75"/><path d="M2.75 3v2.75H5.5"/><path d="M8 5.25V8l1.9 1.2"/></svg>`,
  plus: `<svg class="icon icon-sm" viewBox="0 0 16 16" aria-hidden="true"><path d="M8 3.25v9.5M3.25 8h9.5"/></svg>`,
  trash: `<svg class="icon icon-sm" viewBox="0 0 16 16" aria-hidden="true"><path d="M3.25 4.5h9.5M6.25 4.5V3.25a.75.75 0 0 1 .75-.75h2a.75.75 0 0 1 .75.75V4.5M4.5 4.5l.55 8.1a1.25 1.25 0 0 0 1.25 1.15h3.4a1.25 1.25 0 0 0 1.25-1.15l.55-8.1"/></svg>`,
  code: `<svg class="icon icon-sm" viewBox="0 0 16 16" aria-hidden="true"><path d="m5.5 4.75-3.25 3.25 3.25 3.25M10.5 4.75l3.25 3.25-3.25 3.25"/></svg>`,
  arrowRight: `<svg class="icon icon-sm" viewBox="0 0 16 16" aria-hidden="true"><path d="M3.5 8h9M9 4.5 12.5 8 9 11.5"/></svg>`,
};

const CASE_ICON: Record<string, string> = {
  pro_routing: ICON.route,
  cold_compact: ICON.layers,
  zero_thinking: ICON.cpu,
  blind_edit: ICON.fileCheck,
  backend_variant: ICON.server,
};

// Crystal-clear everyday language (zero jargon!) + optional technical layer for power users
const CASE_COPY: Record<
  string,
  {
    zh: { title: string; sub: string; mon: string; prot?: string; tech: (s: DashboardSnapshot) => string };
    en: { title: string; sub: string; mon: string; prot?: string; tech: (s: DashboardSnapshot) => string };
  }
> = {
  pro_routing: {
    zh: {
      title: '分身助手被换成小模型',
      sub: 'AI 派分身助手帮你查代码或拆任务时，系统默认可能悄悄换成轻量小模型顶替，导致助手干活明显变水。',
      mon: '发现助手掉到小模型时在聊天框提醒你，不改动任何请求。',
      prot: '自动让所有分身助手继承主对话的大模型，杜绝掉档（官方修复后自动停用）。',
      tech: (s) => `检测内部 "pro" 别名去向（当前：pro → ${s.probe.proTarget || '待探测'}），自动将 invoke_subagent / swarm 改写为继承父模型`,
    },
    en: {
      title: 'Helper Agents Swapped to Smaller Model',
      sub: 'When AI spawns helper agents to search or split coding tasks, they can silently drop to a smaller lightweight model and return shallow results.',
      mon: 'Alerts you in chat when a helper drops to a smaller model, without altering requests.',
      prot: 'Automatically locks helper agents onto your main chat flagship model (auto-disarms once fixed upstream).',
      tech: (s) => `Tracks internal "pro" tier alias (currently: pro → ${s.probe.proTarget || 'pending'}); rewrites invoke_subagent(Model="pro") to "inherit"`,
    },
  },
  cold_compact: {
    zh: {
      title: '老对话聊太久，记忆过载变笨',
      sub: '一个对话聊得太长且隔夜/搁置后，临时记忆会过期；每次重读整篇长文不仅巨慢，还会挤压模型的思考空间。',
      mon: '发现老对话变慢且思考量缩水时，在回复下方提示你用 /compact 给对话瘦身。',
      prot: '向搁置已久的超长对话发消息前先暂停提醒一次瘦身（不想瘦身时 5 分钟内再发一次直接放行）。',
      tech: () => `监测服务端 KV Cache 失效后的 >64K 未缓存冷预填（uncached_in）及思考占比相对 14 日基线的跌幅`,
    },
    en: {
      title: 'Long Chats Getting Slow & Forgetful',
      sub: 'After a long chat sits idle overnight, temporary memory expires — re-reading huge history slows replies and squeezes reasoning space.',
      mon: 'Suggests /compact below the reply when a long chat slows down and thinking drops.',
      prot: 'Pauses once before sending to an idle long chat to suggest /compact (resending within 5 min passes straight through).',
      tech: () => `Monitors expired server KV-cache uncached prefill (>64K tokens) paired with thinking-ratio drop vs. 14-day baseline`,
    },
  },
  zero_thinking: {
    zh: {
      title: '跳过思考或连续浅思考敷衍',
      sub: '高阶推理模型偶发零思考卡壳，或在连续调工具改码时思考量塌缩（如 XHigh thinkingLevel:100 退化队列），表面不报错实则敷衍乱改。',
      mon: '主力模型出现“零思考”或连续多步“浅思考塌缩”时立即提示（自动排除简单任务与只读搜索助手）。',
      prot: '连续自动改代码过程中一旦发现“零思考”或“连续浅思考敷衍”，立刻暂停连环操作防止改坏项目。',
      tech: () => `解码 gen_metadata Protobuf，捕获 High / XHigh 档位 think_tok == 0 及连续实质步骤浅思考塌缩（<75 tok 且 <12%）`,
    },
    en: {
      title: 'Zero or Collapsed Shallow-Loop Thinking',
      sub: 'Reasoning models can stall with 0 thinking or collapse into <75-token shallow tool loops (e.g. XHigh thinkingLevel:100 regression), chaining careless edits.',
      mon: 'Warns in chat on 0-thinking turns or consecutive shallow-thinking coding loops.',
      prot: 'Pauses consecutive multi-step edits on 0-thinking or sustained shallow-thinking collapse to protect your code.',
      tech: () => `Decodes SQLite gen_metadata protobufs for think_tok == 0 and consecutive shallow tool-loop streaks (<75 tok & <12%) on High / XHigh tiers`,
    },
  },
  blind_edit: {
    zh: {
      title: '没看文件就凭猜测乱改',
      sub: '模型变浮躁时的典型表现：在当前对话里根本没打开读过某个大文件，凭印象就直接动手改，极易改坏原有功能。',
      mon: '后台统计“没看文件就直接改”的次数，帮你看清模型最近是否开始敷衍。',
      prot: '模型试图直接修改没读过的大文件前弹窗问你（点拒绝即可逼它先老老实实读完文件再改）。',
      tech: () => `追踪会话内 read_file / view_file 记录，对未读且 >2.5 KB 的 edit_file 返回 PreToolUse decision="ask"`,
    },
    en: {
      title: 'Guessing & Editing Unread Files',
      sub: 'A classic sign of careless AI behavior: modifying an existing large file in the current chat without ever reading it first.',
      mon: 'Counts unread file edits in the background so you can spot quality decay.',
      prot: 'Asks for your confirmation before allowing edits to unread large files (deny to force reading first).',
      tech: () => `Tracks per-session file-read markers; intercepts edit_file on unread files >2.5 KB with PreToolUse decision="ask"`,
    },
  },
  backend_variant: {
    zh: {
      title: '后台偷偷换成缩水版或低档模型',
      sub: '你在界面上选的是满血高阶模型，但服务端可能切到带 -s / -lite / -low 后缀的减配版或低档模型接单，体感智商跳水。',
      mon: '实时核对“界面选的模型”与“后台实际跑的模型”，一旦货不对板或暗降档位立即在聊天框和验真表中标黄。',
      tech: () => `比对 UI modelLabel 与 SQLite gen_metadata.model_str，识别跨家族偏移、同系 -low 暗降档及 -s / -lite 减配后缀`,
    },
    en: {
      title: 'Silent Swap to Downsized or Low-Tier Model',
      sub: 'You picked a full flagship model in the UI, but the backend may route requests to a smaller -s / -lite or downgraded -low variant.',
      mon: 'Checks your selected UI model against the actual backend model on every turn, flagging cross-family and -low downgrades.',
      tech: () => `Compares UI modelLabel against SQLite gen_metadata.model_str to expose cross-family shifts, -low tier downgrades, and -s / -lite variants`,
    },
  },
};

const MODULE_LABEL: Record<string, { zh: string; en: string }> = {
  pro_routing: { zh: '分身助手掉档', en: 'Helper Downgrade' },
  cold_compact: { zh: '老对话过载', en: 'Long-Chat Fatigue' },
  compact_advisor: { zh: '老对话过载', en: 'Long-Chat Fatigue' },
  zero_thinking: { zh: '零思考/浅思考', en: '0 / Shallow Think' },
  blind_edit: { zh: '没看就改', en: 'Unread File Edit' },
  backend_variant: { zh: '偷换模型', en: 'Model Swap' },
  custom_rule: { zh: '自定义规则', en: 'Custom Rule' },
};

let state: DashboardSnapshot | null = null;
let activeTab: ViewTab = 'radar';
let highlightedCaseId = '';
let isScanningAnim = true;
let scanAnimKey = 1;
let selectedTrendModel = 'ALL';
let detectedHostLocale = (navigator.language || 'en').toLowerCase();
let lang: Lang = detectedHostLocale.startsWith('zh') ? 'zh' : 'en';
let showTechDetails = false;
let toastTimer: number | null = null;
let backtestOutput: BacktestResult | null = null;
let backtestBusy = false;
let pendingForceRefresh = false;
let bootCompleted = false;
let canAttachContext = true;
let userEditedDraft = false;

function defaultDraftForLang(l: Lang): CustomRule {
  return l === 'zh'
    ? {
        id: '',
        name: '回答变水预警（思考量 <15%）',
        enabled: true,
        metric: 'think_ratio_pct',
        operator: '<',
        threshold: 15,
        textPattern: '',
        minOutTok: 120,
        modelFilter: '',
        message: '当前回复思考量低于 15%，若感觉回答变水建议用 /compact 瘦身',
      }
    : {
        id: '',
        name: 'Shallow Reply Alert (Think <15%)',
        enabled: true,
        metric: 'think_ratio_pct',
        operator: '<',
        threshold: 15,
        textPattern: '',
        minOutTok: 120,
        modelFilter: '',
        message: 'Thinking dropped below 15%; run /compact if replies feel shallow',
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

const app = new App({ name: 'Model Watchdog', version: '1.4.0' }, {});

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

function triggerRadarSweepPulse() {
  isScanningAnim = true;
  scanAnimKey++;
  window.setTimeout(() => {
    isScanningAnim = false;
    const hero = document.querySelector('.radar-hero');
    hero?.classList.remove('is-scanning');
  }, 1450);
}

async function refreshDashboard(force = false) {
  if (force) triggerRadarSweepPulse();
  const snap = await callBackend<DashboardSnapshot>('app_get_dashboard', {
    forceRefresh: force,
    hostLocale: detectedHostLocale,
  });
  if (snap) {
    state = snap;
    applyLang(resolveEffectiveLang(snap.config?.locale));
    render();
    if (force) showToast(t('雷达重新扫描完成', 'Radar scan complete'));
  }
}

function isSmartGuardFullyArmed(s: DashboardSnapshot): boolean {
  const m = s.config.modes || {};
  return m['pro_routing'] === 'protect' && m['zero_thinking'] === 'protect' && m['blind_edit'] === 'protect';
}

// =========================================================================
// TAB 1 (DEFAULT HOME): WATCHDOG RADAR SCANNER + 1-CLICK SMART OPTIMIZATION
// =========================================================================
function renderRadarHomeTab(s: DashboardSnapshot): string {
  const modes = s.config.modes || {};
  const compactCount = (s.sessions || []).filter((x) => x.needsCompact).length;
  const blindHits = (s.cases || []).find((c) => c.id === 'blind_edit')?.hits7d || 0;
  const helperRisk = s.probe.bugActive && modes['pro_routing'] !== 'protect';
  const zeroFaults = s.kpi7d.strictZeroTurns;
  const shallowFaults = s.kpi7d.shallowLoopHits || 0;
  const customHits7d = (s.events || []).filter((e) => e.module === 'custom_rule' && e.unixTs >= s.generatedAt - 7 * 86400).length;
  const thinkFaults = zeroFaults + shallowFaults;
  const swapFaults = s.kpi7d.variantMismatchCount;
  const blindRisk = blindHits > 0 && modes['blind_edit'] !== 'protect';
  const smartArmed = isSmartGuardFullyArmed(s);

  // Fixed 5-Dimension Pentagon Health Model (NEVER scales 1:1 with rule count — new rules/custom rules roll into these 5 pillars)
  const blips: Array<{
    id: string;
    label: string;
    tone: 'ok' | 'warn' | 'crit';
    xPct: number;
    yPct: number;
    delayMs: number;
    targetTab: ViewTab;
    caseId?: string;
  }> = [
    {
      id: 'zero_thinking',
      label:
        zeroFaults > 0
          ? t(`跳过思考 (${zeroFaults})`, `0-Think (${zeroFaults})`)
          : shallowFaults > 0
          ? t(`浅思考 (${shallowFaults})`, `Shallow (${shallowFaults})`)
          : customHits7d > 0
          ? t(`自建命中 (${customHits7d})`, `Custom (${customHits7d})`)
          : t('思考充足', 'Thinking OK'),
      tone: zeroFaults > 0 ? 'crit' : shallowFaults > 0 || customHits7d > 0 ? 'warn' : 'ok',
      xPct: 50,
      yPct: 11,
      delayMs: 120,
      targetTab: 'advanced',
      caseId: 'zero_thinking',
    },
    {
      id: 'pro_routing',
      label: helperRisk ? t('分身掉小模型', 'Helper Downgrade') : modes['pro_routing'] === 'protect' ? t('分身已锁大模型', 'Helpers Locked') : t('分身模型正常', 'Helpers OK'),
      tone: helperRisk ? 'warn' : 'ok',
      xPct: 84,
      yPct: 37,
      delayMs: 320,
      targetTab: 'advanced',
      caseId: 'pro_routing',
    },
    {
      id: 'cold_compact',
      label: compactCount > 0 ? t(`${compactCount} 个老对话过载`, `${compactCount} Bloated Chats`) : t('对话记忆清爽', 'Memory Fresh'),
      tone: compactCount > 0 ? 'warn' : 'ok',
      xPct: 76,
      yPct: 81,
      delayMs: 520,
      targetTab: 'sessions',
    },
    {
      id: 'blind_edit',
      label: modes['blind_edit'] === 'protect' ? t('盲改已受控', 'Edits Guarded') : blindRisk ? t(`没看就改 (${blindHits}次)`, `Blind Edits (${blindHits})`) : t('改码习惯良好', 'Safe Edits'),
      tone: blindRisk ? 'warn' : 'ok',
      xPct: 24,
      yPct: 81,
      delayMs: 720,
      targetTab: 'advanced',
      caseId: 'blind_edit',
    },
    {
      id: 'backend_variant',
      label: swapFaults > 0 ? t(`暗换模型 (${swapFaults})`, `Model Swapped`) : t('模型原版一致', 'Model Authentic'),
      tone: swapFaults > 0 ? 'crit' : 'ok',
      xPct: 16,
      yPct: 37,
      delayMs: 920,
      targetTab: 'trends',
    },
  ];

  // Build concise plain-language findings list (max 3 clear rows!)
  const findings: Array<{
    tone: 'ok' | 'warn' | 'crit';
    title: string;
    why: string;
    actionHint: string;
    targetTab: ViewTab;
    caseId?: string;
  }> = [];

  if (zeroFaults > 0) {
    findings.push({
      tone: 'crit',
      title: t(`抓到 ${zeroFaults} 次「不思考直接瞎答」`, `${zeroFaults} replies skipped thinking completely`),
      why: t('容易连环把代码改坏', 'Risks careless multi-file edits'),
      actionHint: t('查看细项 →', 'Details →'),
      targetTab: 'advanced',
      caseId: 'zero_thinking',
    });
  } else if (shallowFaults > 0) {
    findings.push({
      tone: 'warn',
      title: t(`抓到 ${shallowFaults} 次「连续多步浅思考敷衍」`, `${shallowFaults} shallow-thinking tool loops detected`),
      why: t('连续调工具时思考塌缩', 'Collapsed reasoning during coding loops'),
      actionHint: t('查看细项 →', 'Details →'),
      targetTab: 'advanced',
      caseId: 'zero_thinking',
    });
  }
  if (swapFaults > 0) {
    findings.push({
      tone: 'crit',
      title: t(`发现 ${swapFaults} 次后台偷偷换成缩水版模型`, `${swapFaults} turns ran on a downsized backend model`),
      why: t('界面选的与后台跑的不一致', 'Selected model differed from backend'),
      actionHint: t('去验真 →', 'Verify →'),
      targetTab: 'trends',
    });
  }
  if (helperRisk) {
    findings.push({
      tone: 'warn',
      title: t('派出去干活的分身助手会被换成小模型', 'Helper agents default to a smaller lightweight model'),
      why: t('导致搜索和拆分任务变敷衍', 'Makes delegated research & coding shallower'),
      actionHint: t('去设置 →', 'Configure →'),
      targetTab: 'advanced',
      caseId: 'pro_routing',
    });
  }
  if (blindRisk) {
    findings.push({
      tone: 'warn',
      title: t(`近期有 ${blindHits} 次「没看原文件就直接改代码」`, `Model edited unread large files ${blindHits} times recently`),
      why: t('凭猜测盲改容易破坏原有功能', 'Guessing file contents can break logic'),
      actionHint: t('去设置 →', 'Configure →'),
      targetTab: 'advanced',
      caseId: 'blind_edit',
    });
  }
  if (compactCount > 0) {
    findings.push({
      tone: 'warn',
      title: t(`有 ${compactCount} 个老对话聊太久，记忆过载变慢`, `${compactCount} old long chats have stale, overloaded memory`),
      why: t('继续聊容易变水，建议瘦身', 'Run /compact to restore speed & sharpness'),
      actionHint: t('去瘦身 →', 'Clean up →'),
      targetTab: 'sessions',
    });
  }

  const issueCount = findings.length;
  if (findings.length === 0) {
    findings.push({
      tone: 'ok',
      title: t('主力模型思考充分，分身助手与改码保护均已就位', 'Reasoning is deep, helpers are locked, and safe-edit guards are active'),
      why: '',
      actionHint: t('查看趋势 →', 'Trends →'),
      targetTab: 'trends',
    });
  } else if (findings.length === 1 && thinkFaults === 0 && swapFaults === 0) {
    findings.push({
      tone: 'ok',
      title: t('主力模型日常思考充分，未发现后台偷换缩水模型', 'Main model thinking is healthy with no silent backend swaps'),
      why: '',
      actionHint: t('验真表 →', 'Verify →'),
      targetTab: 'trends',
    });
  }

  const verdictTitle =
    issueCount === 0
      ? t('当前 AI 状态满血，未发现降智隐患', 'AI is at Full Intelligence — No Risks Found')
      : smartArmed && thinkFaults === 0 && swapFaults === 0 && compactCount > 0
      ? t(`防降智守护已开启 · 剩 ${compactCount} 个老对话建议瘦身`, `Smart Guard Active · ${compactCount} Old Chats Need Cleanup`)
      : t(`雷达扫出 ${issueCount} 处让 AI「变笨 / 变水」的隐患`, `Radar Found ${issueCount} Issues Lowering AI Quality`);

  const verdictSub =
    issueCount === 0
      ? t(
          `已扫描本地 ${fmtNum(s.totalTurns)} 次历史回复 · 近 7 日平均思考量 ${s.kpi7d.thinkRatioPct.toFixed(0)}%`,
          `Scanned ${fmtNum(s.totalTurns)} local replies · 7-day thinking effort ${s.kpi7d.thinkRatioPct.toFixed(0)}%`
        )
      : smartArmed
      ? t('分身助手锁定与防乱改保护已就位；给过载老对话执行一次瘦身即可恢复满血体验。', 'Helper lock & edit guards are active; clean up bloated old chats below for peak quality.')
      : t('无需了解底层原理，点击下方按钮即可一键开启客户端防降智保护。', 'No technical setup needed — click below to enable automatic quality protection.');

  const beamColor = zeroFaults > 0 || swapFaults > 0 ? '#ef4444' : smartArmed || issueCount === 0 ? '#10b981' : '#f59e0b';

  return `
    <section class="radar-hero ${isScanningAnim ? 'is-scanning' : ''}" data-scan-key="${scanAnimKey}">
      <div class="radar-stage">
        <svg class="radar-svg" viewBox="0 0 240 240" aria-hidden="true">
          <defs>
            <linearGradient id="radarBeamGrad" x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stop-color="${beamColor}" stop-opacity="0.34"/>
              <stop offset="65%" stop-color="${beamColor}" stop-opacity="0.06"/>
              <stop offset="100%" stop-color="${beamColor}" stop-opacity="0"/>
            </linearGradient>
          </defs>
          <circle cx="120" cy="120" r="106" fill="none" stroke="var(--radar-ring)" stroke-width="1"/>
          <circle cx="120" cy="120" r="74" fill="none" stroke="var(--radar-ring)" stroke-width="1" stroke-dasharray="3 3"/>
          <circle cx="120" cy="120" r="42" fill="none" stroke="var(--radar-ring)" stroke-width="1"/>
          <line x1="14" y1="120" x2="226" y2="120" stroke="var(--radar-ring)" stroke-width="1"/>
          <line x1="120" y1="14" x2="120" y2="226" stroke="var(--radar-ring)" stroke-width="1"/>
          <g class="radar-beam">
            <path d="M120,120 L120,14 A106,106 0 0,1 212,67 Z" fill="url(#radarBeamGrad)"/>
            <line x1="120" y1="120" x2="120" y2="14" stroke="${beamColor}" stroke-width="1.6" stroke-opacity="0.75"/>
          </g>
        </svg>

        <button type="button" class="radar-core-btn" id="btn-radar-rescan" title="${t('点击重新扫描', 'Click to rescan')}">
          ${ICON.brand}
          <span class="radar-core-txt">${t('重扫', 'Scan')}</span>
        </button>

        ${blips
          .map(
            (b) => `
          <button
            type="button"
            class="blip-node tone-${b.tone}"
            style="left:${b.xPct}%;top:${b.yPct}%;animation-delay:${b.delayMs}ms"
            data-jump-tab="${b.targetTab}"
            ${b.caseId ? `data-focus-case="${b.caseId}"` : ''}
          >
            <span class="blip-dot ${b.tone}"></span>
            <span>${esc(b.label)}</span>
          </button>`
          )
          .join('')}
      </div>

      <div class="radar-summary">
        <div>
          <div class="verdict-kicker">
            <span>${t('WATCHDOG 实时降智雷达体检', 'WATCHDOG LIVE QUALITY RADAR')}</span>
            <span>·</span>
            <span class="tabular">${s.cachedDbCount + s.reindexedDbCount} ${t('个对话已扫描', 'chats scanned')}</span>
          </div>
          <div class="verdict-title">${esc(verdictTitle)}</div>
          <div class="verdict-sub">${esc(verdictSub)}</div>
        </div>

        <div class="finding-stack">
          ${findings
            .slice(0, 3)
            .map(
              (f) => `
            <div class="finding-item is-${f.tone}" data-jump-tab="${f.targetTab}" ${f.caseId ? `data-focus-case="${f.caseId}"` : ''}>
              <div class="finding-left">
                <span class="status-dot ${f.tone}"></span>
                <div>
                  <span class="finding-main">${esc(f.title)}</span>
                  ${f.why ? `<span class="finding-why">— ${esc(f.why)}</span>` : ''}
                </div>
              </div>
              <span class="finding-tag">${esc(f.actionHint)}</span>
            </div>`
            )
            .join('')}
        </div>

        <div class="cta-bar">
          ${
            !smartArmed
              ? `<button type="button" class="primary-btn" id="btn-oneclick-optimize">
                  ${ICON.shieldBolt}
                  <span>${t('一键开启防降智守护', '1-Click Enable Smart Guard')}</span>
                </button>`
              : `<span class="guard-pill">
                  ${ICON.check}
                  <span>${t('防降智守护运行中', 'Smart Guard Active')}</span>
                </span>`
          }
          ${
            compactCount > 0
              ? `<button type="button" class="action-btn" data-jump-tab="sessions">
                  ${ICON.layers}
                  <span>${t(`去给 ${compactCount} 个老对话瘦身`, `Clean Up ${compactCount} Old Chats`)}</span>
                </button>`
              : ''
          }
          <button type="button" class="ghost-btn" data-jump-tab="advanced" style="height:32px">
            <span>${t('高级细项设置', 'Detailed Settings')}</span>
            ${ICON.arrowRight}
          </button>
          ${
            smartArmed
              ? `<button type="button" class="ghost-btn" id="btn-oneclick-reset" style="height:32px" title="${t('将所有自动保护切回默认仅提醒模式', 'Revert all protections to observe-only Alert mode')}">
                  <span>${t('切回仅提醒', 'Alert-Only')}</span>
                </button>`
              : ''
          }
        </div>
      </div>
    </section>

    <section class="mini-vitals">
      <div class="vital-card" data-jump-tab="trends">
        <div>
          <div class="vital-label">${t('思考积极度（近 7 日）', 'Thinking Effort (7d)')}</div>
          <div class="vital-desc">${
            s.kpi7d.thinkRatioPct >= 25
              ? t('回答前思考充沛（正常 ≥25%）', 'Healthy reasoning depth (normal ≥25%)')
              : t('近期思考偏少，留意回答变水', 'Below 25% — watch for shallow replies')
          }</div>
        </div>
        <div class="vital-val ${s.kpi7d.thinkRatioPct >= 25 ? 'tone-ok' : 'tone-warn'}">${s.kpi7d.thinkRatioPct.toFixed(0)}%</div>
      </div>
      <div class="vital-card" data-jump-tab="trends">
        <div>
          <div class="vital-label">${t('后台模型验真（近 7 日）', 'Model Authenticity (7d)')}</div>
          <div class="vital-desc">${swapFaults > 0 ? t('发现减配变体模型', 'Downsized swap detected') : t('未发现偷偷换缩水模型', 'Matches what you picked')}</div>
        </div>
        <div class="vital-val ${swapFaults > 0 ? 'tone-crit' : 'tone-ok'}">${swapFaults > 0 ? `${swapFaults}` : t('原版', 'Pure')}</div>
      </div>
      <div class="vital-card" data-jump-tab="advanced">
        <div>
          <div class="vital-label">${t('主动防降智保护', 'Active Auto-Guards')}</div>
          <div class="vital-desc">${t(`平均首字 ${s.kpi7d.medTtftSec.toFixed(1)}s · 点击自定义细项`, `Wait ${s.kpi7d.medTtftSec.toFixed(1)}s · Click to customize`)}</div>
        </div>
        <div class="vital-val ${(s.cases || []).some((c) => c.mode === 'protect') ? 'tone-ok' : ''}">${t(
          `${(s.cases || []).filter((c) => c.mode === 'protect').length} 项开启`,
          `${(s.cases || []).filter((c) => c.mode === 'protect').length} On`
        )}</div>
      </div>
    </section>
  `;
}

// =========================================================================
// TAB 4 (POWER USERS): GRANULAR 5-RULE CONTROLS, TECH DETAILS & BACKTESTER
// =========================================================================
function renderCaseCard(c: CaseCardView, s: DashboardSnapshot): string {
  const copy = CASE_COPY[c.id]?.[lang];
  const title = copy ? copy.title : c.title;
  const sub = copy ? copy.sub : c.subtitle;
  const monDesc = copy ? copy.mon : c.monitorDesc;
  const protDesc = copy ? copy.prot : c.protectDesc;
  const techText = copy ? copy.tech(s) : '';
  const iconSvg = CASE_ICON[c.id] || ICON.brand;

  const stateCls = [
    c.mode === 'protect' ? 'is-protect' : c.mode === 'off' ? 'is-off' : '',
    highlightedCaseId === c.id ? 'is-highlighted' : '',
  ]
    .filter(Boolean)
    .join(' ');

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
                  : o.paramKey === 'zero_thinking.shallow_tokens'
                  ? t('浅思考判定', 'Shallow <')
                  : o.paramKey === 'zero_thinking.shallow_streak'
                  ? t('连续步数', 'Streak ≥')
                  : o.label;
              return `
              <label class="opt-field">
                <span>${esc(labelTxt)}</span>
                <select data-param-key="${esc(o.paramKey)}">
                  ${o.choices
                    .map((ch) => {
                      let chLabel = ch.label.replace(/^闲置\s*≥\s*/, '').replace(/\s*Tokens$/i, '');
                      if (lang === 'en') {
                        chLabel = chLabel
                          .replace('分钟', 'min')
                          .replace(/^连续\s*(\d+)\s*步$/, '$1 steps')
                          .replace('仅测 0 思考', '0-think only');
                      } else {
                        chLabel = chLabel.replace(/^连续\s*(\d+)\s*步$/, '$1 步');
                      }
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
        <span>${t('不检测此项。', 'Disabled.')}</span>
      </div>`;
  } else if (c.mode === 'protect' && protDesc) {
    behaviorHtml = `
      <div class="behavior-active">
        <span class="behavior-tag">${t('自动保护中', 'Auto-Guard On')}</span>
        <span>${esc(protDesc)}</span>
      </div>`;
  } else {
    behaviorHtml = `
      <div class="behavior-active">
        <span class="behavior-tag">${t('仅提醒', 'Alert Only')}</span>
        <span>${esc(monDesc)}</span>
      </div>
      ${
        c.allowProtect && protDesc
          ? `<div class="behavior-upgrade">${t('开启自动保护后：', 'If set to Auto-Guard: ')}${esc(protDesc)}</div>`
          : ''
      }`;
  }

  return `
    <div class="rule-card ${stateCls}" id="card-${esc(c.id)}">
      <div class="rule-top">
        <div class="rule-info">
          <div class="rule-icon-box">${iconSvg}</div>
          <div>
            <div class="rule-title-row">
              <span class="rule-title">${esc(title)}</span>
              ${
                c.statusPill && c.mode !== 'off'
                  ? `<span class="badge ${
                      c.statusPill.tone === 'ok'
                        ? 'badge-ok'
                        : c.statusPill.tone === 'warn'
                        ? 'badge-warn'
                        : c.statusPill.tone === 'crit'
                        ? 'badge-crit'
                        : ''
                    }"><span class="status-dot ${c.statusPill.tone === 'neutral' ? '' : c.statusPill.tone}"></span>${esc(c.statusPill.text)}</span>`
                  : ''
              }
              ${(() => {
                const hitCount =
                  c.id === 'zero_thinking' ? s.kpi7d.strictZeroTurns + (s.kpi7d.shallowLoopHits || 0) : c.hits7d;
                return hitCount > 0
                  ? `<span class="badge">${t(`近7日遇到 ${hitCount} 次`, `Seen ${hitCount}× (7d)`)}</span>`
                  : '';
              })()}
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
                  ${c.mode === 'protect' ? '<span class="status-dot ok"></span>' : ''}${t('自动保护', 'Auto-Guard')}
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

  return `
    <section class="panel">
      <div class="panel-head">
        <div>
          <div class="panel-title-wrap">
            ${ICON.sliders}
            <span class="panel-title">${t('自定义检测规则与 30 天历史回测', 'Custom Rules & 30-Day Historical Backtest')}</span>
          </div>
          <div class="panel-sub">${t('按思考量、等待时长或后台模型名自建监控规则，保存前可直接用本机近 30 天记录验证命中频率。', 'Build custom threshold or model-ID monitors and test them against 30 days of local logs before saving.')}</div>
        </div>
        <div class="template-bar">
          <span class="template-label">${t('模板：', 'Templates:')}</span>
          <button type="button" class="ghost-btn" data-preset="low_think">${t('思考量 < 15%', 'Think < 15%')}</button>
          <button type="button" class="ghost-btn" data-preset="slow_ttft">${t('等待 > 90s', 'Wait > 90s')}</button>
          <button type="button" class="ghost-btn" data-preset="variant_s">${t('模型含 -s', 'Model -s')}</button>
        </div>
      </div>

      <div class="form-grid">
        <label class="field">
          <span class="field-label">${t('规则名称', 'Rule Name')}</span>
          <input id="cr-name" type="text" value="${esc(draftRule.name)}" />
        </label>
        <label class="field">
          <span class="field-label">${t('检测维度', 'Dimension')}</span>
          <select id="cr-metric">
            <option value="think_ratio_pct" ${draftRule.metric === 'think_ratio_pct' ? 'selected' : ''}>${t('思考量占比 (%)', 'Thinking Effort (%)')}</option>
            <option value="think_tok" ${draftRule.metric === 'think_tok' ? 'selected' : ''}>${t('思考字数 (Tokens)', 'Thinking Tokens')}</option>
            <option value="uncached_in" ${draftRule.metric === 'uncached_in' ? 'selected' : ''}>${t('重读冷历史长度', 'Uncached History')}</option>
            <option value="ttft_sec" ${draftRule.metric === 'ttft_sec' ? 'selected' : ''}>${t('首字等待 (秒)', 'Wait Time (sec)')}</option>
            <option value="decode_tps" ${draftRule.metric === 'decode_tps' ? 'selected' : ''}>${t('输出速度 (tok/s)', 'Speed (tok/s)')}</option>
            <option value="model_str" ${draftRule.metric === 'model_str' ? 'selected' : ''}>${t('后台实际模型名', 'Backend Model ID')}</option>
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
          <span class="field-label">${isStringMetric ? t('关键词', 'Keyword') : t('数值', 'Value')}</span>
          ${
            isStringMetric
              ? `<input id="cr-pat" type="text" value="${esc(draftRule.textPattern)}" placeholder="-s" />`
              : `<input id="cr-val" type="number" step="any" value="${draftRule.threshold}" />`
          }
        </label>
        <label class="field">
          <span class="field-label">${t('限定模型（可选）', 'Model Filter')}</span>
          <input id="cr-model" type="text" value="${esc(draftRule.modelFilter)}" placeholder="${t('全部，或 neon', 'All, or neon')}" />
        </label>
        <label class="field">
          <span class="field-label">${t('忽略短回复 (<Tok)', 'Min Reply Tok')}</span>
          <input id="cr-minout" type="number" value="${draftRule.minOutTok}" />
        </label>
      </div>

      <div class="form-row-bottom">
        <label class="field">
          <span class="field-label">${t('触发提醒语', 'Alert Message')}</span>
          <input id="cr-msg" type="text" value="${esc(draftRule.message)}" />
        </label>
        <div class="form-btns">
          <button type="button" class="action-btn" id="btn-backtest" ${backtestBusy ? 'disabled' : ''}>
            ${ICON.history}
            <span>${backtestBusy ? t('回测中...', 'Testing...') : t('回测近 30 天', 'Backtest 30d')}</span>
          </button>
          <button type="button" class="primary-btn" style="height:32px" id="btn-save-rule">
            ${ICON.plus}
            <span>${t('保存启用', 'Save Rule')}</span>
          </button>
        </div>
      </div>

      ${
        backtestOutput
          ? `<div class="bt-result">
              <div class="bt-summary">
                <span>${t('近 30 天回测：在', '30-day replay: out of')} <b class="tabular">${fmtNum(backtestOutput.totalChecked)}</b> ${t('次回复中命中', 'replies, matched')} <b class="tabular tone-warn">${fmtNum(backtestOutput.matchedCount)}</b> ${t('次', '')} (<span class="tabular">${backtestOutput.matchRatePct.toFixed(2)}%</span>)</span>
              </div>
              ${
                backtestOutput.samples && backtestOutput.samples.length > 0
                  ? `<div class="table-wrap">
                      <table class="data-table">
                        <thead>
                          <tr>
                            <th>${t('时间', 'Time')}</th>
                            <th>${t('模型', 'Model')}</th>
                            <th>${t('思考量占比', 'Thinking %')}</th>
                            <th>${t('重读历史', 'Uncached')}</th>
                            <th>${t('首字等待', 'Wait')}</th>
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
              <div class="section-heading" style="margin-bottom:8px">${t('已启用的自定义规则', 'Active Custom Rules')}</div>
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
    </section>
  `;
}

function renderAdvancedTab(s: DashboardSnapshot): string {
  const parallelDiag = s.probe.parallelProbeKnown
    ? s.probe.serialToolsBug
      ? t('宿主工具并发: 1× 串行退化 (Desktop v2.43.1 max-parallel-tools=-1 Bug)', 'Host tool dispatch: 1× serial fallback (Desktop v2.43.1 bug)')
      : t(`宿主工具并发: ${s.probe.maxParallelTools}× 并行正常`, `Host tool dispatch: ${s.probe.maxParallelTools}× parallel`)
    : '';

  return `
    <div class="section-bar">
      <div class="section-bar-left">
        <span class="section-heading">${t('5 项防降智规则独立控制', 'Granular Protection Controls')}</span>
        <span class="section-note">${t('在此单独开关每一项规则、调整阈值，或查看底层检测字段', 'Toggle individual rules, tune thresholds, or inspect underlying telemetry')}</span>
      </div>
      <button type="button" class="ghost-btn ${showTechDetails ? 'is-on' : ''}" id="btn-toggle-tech">
        ${ICON.code}
        <span>${showTechDetails ? t('隐藏技术原理', 'Hide Tech Details') : t('显示技术原理', 'Technical Details')}</span>
      </button>
    </div>

    ${
      showTechDetails && parallelDiag
        ? `<div class="tech-strip"><span class="tech-label">${t('宿主执行器探测 (1h 缓存)：', 'Host Executor Probe (1h cache):')}</span><span>pro → ${esc(
            s.probe.proTarget || '—'
          )} · ${esc(parallelDiag)}</span></div>`
        : ''
    }

    <div class="rule-list">
      ${(s.cases || []).map((c) => renderCaseCard(c, s)).join('')}
    </div>

    ${renderCustomWorkshop(s)}
  `;
}

function renderSessionStatusBadge(sess: SessionSummary): string {
  if (sess.statusTag === 'anomaly') {
    if (sess.zeroThinkTurns > 0) {
      return `<span class="badge badge-crit"><span class="status-dot crit"></span>${esc(
        t(`跳过思考 · ${sess.zeroThinkTurns} 次`, `Skipped Thinking · ${sess.zeroThinkTurns}×`)
      )}</span>`;
    }
    return `<span class="badge badge-warn"><span class="status-dot warn"></span>${esc(
      sess.statusText || t('连续浅思考', 'Shallow Loop')
    )}</span>`;
  }
  if (sess.needsCompact) {
    return `<span class="badge badge-warn"><span class="status-dot warn"></span>${esc(
      t(`建议瘦身 · ${fmtK(sess.lastTotalIn)}`, `Bloated · ${fmtK(sess.lastTotalIn)}`)
    )}</span>`;
  }
  return `<span class="badge badge-ok"><span class="status-dot ok"></span>${esc(
    t(`记忆清爽 · ${fmtK(sess.lastTotalIn)}`, `Fresh · ${fmtK(sess.lastTotalIn)}`)
  )}</span>`;
}

function renderSessionsTab(s: DashboardSnapshot): string {
  const list = s.sessions || [];
  return `
    <div class="legend-strip">
      <span>${t('怎么给变笨的老对话瘦身？点击标黄对话右侧的「复制瘦身指令」，切回那个聊天框粘贴发送（/compact），AI 就会把冗长历史浓缩成摘要，立刻恢复速度和智商。', 'How to fix a sluggish old chat: click "Copy /compact", paste and send it in that conversation — AI will summarize bloated history and restore full sharpness.')}</span>
      <div class="legend-items">
        <span class="legend-item"><span class="swatch warm"></span>${t('热记忆（秒回）', 'Warm Memory')}</span>
        <span class="legend-item"><span class="swatch cold"></span>${t('需重读的冷历史（易变笨）', 'Cold Re-read (Slow)')}</span>
      </div>
    </div>

    ${
      list.length === 0
        ? `<div class="panel empty-state">${t('暂无本地对话记录', 'No local conversations recorded yet')}</div>`
        : `<div class="session-rows">
            ${list
              .map((sess) => {
                const idleLimit = (s.config.params?.['cold_compact.idle_minutes'] as number) || 30;
                const isMemoryExpired = sess.needsCompact && sess.idleMinutes >= idleLimit;
                const tot = Math.max(1, sess.lastTotalIn);
                const warmPct = isMemoryExpired ? 0 : Math.min(100, Math.round((sess.lastCachedIn / tot) * 100));
                const coldPct = isMemoryExpired ? 0 : Math.max(0, 100 - warmPct);
                const sparkBars = (sess.recentRatiosPct || [])
                  .map((v) => {
                    const h = Math.max(3, Math.min(14, Math.round((v / 75) * 14)));
                    const cls = v <= 0.1 ? 'spark-zero' : v < 18 ? 'spark-low' : 'spark-ok';
                    return `<span class="spark-col ${cls}" style="height:${h}px" title="${t('思考量', 'Thinking')}: ${v.toFixed(1)}%"></span>`;
                  })
                  .join('');

                return `
                  <div class="session-row ${sess.needsCompact ? 'needs-compact' : ''}">
                    <div class="session-head">
                      <div class="session-ident">
                        <span class="session-id">#${esc(sess.shortId)}</span>
                        ${
                          sess.title
                            ? `<span class="session-topic" title="${esc(sess.title)}">「${esc(sess.title)}」</span>`
                            : ''
                        }
                        ${
                          sess.isSubagent
                            ? `<span class="badge">${t('分身助手', 'Helper')}${sess.subagentType ? ` · ${esc(sess.subagentType)}` : ''}</span>`
                            : ''
                        }
                        ${renderSessionStatusBadge(sess)}
                        <span class="session-model">${esc(sess.modelLabel || sess.modelStr)}</span>
                      </div>
                      <div class="session-actions">
                        <span style="font-size:11.5px;color:var(--fg-muted)" class="tabular">${sess.turnCount} ${t('轮', 'turns')} · ${fmtAgo(sess.lastActiveTs)}</span>
                        ${
                          sess.needsCompact
                            ? `<button type="button" class="primary-btn" style="height:28px;padding:0 11px" data-copy-compact="1">${ICON.copy}<span>${t('复制瘦身指令 (/compact)', 'Copy /compact')}</span></button>`
                            : ''
                        }
                        ${
                          canAttachContext
                            ? `<button type="button" class="ghost-btn" title="${t('将该对话的长度与思考量数据附加到当前聊天输入框', 'Attach diagnostic stats for this chat to your next prompt')}" data-attach-cid="${esc(sess.conversationId)}">${ICON.attach}<span>${t('带入聊天分析', 'Attach Info')}</span></button>`
                            : ''
                        }
                      </div>
                    </div>

                    <div class="session-metrics">
                      <div class="bar-track">
                        ${
                          isMemoryExpired
                            ? `<div class="bar-expired" style="width:100%" title="${t('搁置超时，热记忆已冷却过期，下次发消息将重读全文', 'Idle past cache TTL — next message will re-read full history')}"></div>`
                            : `<div class="bar-warm" style="width:${warmPct}%"></div><div class="bar-cold" style="width:${coldPct}%"></div>`
                        }
                      </div>
                      <div class="metric-readouts">
                        <span>${t('对话总长', 'Length')} <b>${fmtK(sess.lastTotalIn)}</b></span>
                        ${
                          isMemoryExpired
                            ? `<span class="tone-warn">${t('热记忆已过期（下次重读全文）', 'Memory Expired (Full Re-read Next)')}</span>`
                            : `<span>${t('热记忆', 'Warm')} <b>${fmtK(sess.lastCachedIn)}</b></span><span>${t('冷重读', 'Cold')} <b>${fmtK(sess.lastUncachedIn)}</b></span>`
                        }
                        <span>${t('思考量', 'Thinking')} <b>${sess.avgThinkRatioPct.toFixed(0)}%</b></span>
                        ${sparkBars ? `<span class="spark">${sparkBars}</span>` : ''}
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
        `<circle cx="${xAt(i).toFixed(1)}" cy="${yRatio(p.thinkRatioPct).toFixed(1)}" r="2.8" fill="var(--accent)"><title>${p.date}: ${p.thinkRatioPct.toFixed(1)}% · ${p.medTtftSec.toFixed(1)}s</title></circle>`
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
          <div class="panel-title">${t('近 14 天模型思考积极度趋势', '14-Day Model Thinking Effort Trend')}</div>
          <div class="chart-legend" style="margin-top:4px">
            <span><span class="line-swatch"></span>${t('思考量占比（越高越认真）', 'Thinking Effort % (higher = deeper)')}</span>
            <span><span class="line-swatch dashed"></span>${t('首字等待耗时（秒）', 'First-Token Wait (sec)')}</span>
          </div>
        </div>
        <select id="sel-trend-model">
          <option value="ALL" ${selectedTrendModel === 'ALL' ? 'selected' : ''}>${t('全部模型', 'All Models')}</option>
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
          <div class="panel-title">${t('模型真伪核对表（近 30 天记录）：界面选的模型 vs 后台真正在跑的模型', 'Model Authenticity Check (Last 30 Days): Selected Model vs. Actual Backend')}</div>
          <div class="panel-sub">${t('如果后台偷偷切成了带 -s / -lite 等后缀的减配版模型，这里会直接标黄提示。', 'Highlights any turns where the backend ran a downsized -s / -lite variant instead of what you selected.')}</div>
        </div>
      </div>
      <div class="table-wrap">
        <table class="data-table">
          <thead>
            <tr>
              <th>${t('你在界面选的模型', 'What You Picked')}</th>
              <th>${t('后台实际运行的模型', 'Actual Backend Model')}</th>
              <th>${t('验真结果', 'Result')}</th>
              <th>${t('回复次数', 'Replies')}</th>
              <th>${t('思考量', 'Thinking %')}</th>
              <th>${t('零思考', '0-Think')}</th>
              <th>${t('速度', 'Speed')}</th>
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
                      ? `<span class="badge badge-warn" title="${esc(r.mismatchNote)}">${t('疑似缩水版', 'Downsized Swap')}</span>`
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
  if (m) return `Resumed long idle chat (idle ${m[1]}m, ~${m[2]} tokens); /compact advised`;
  m = s.match(/(?:观察记录|常规直出观察).*?[：:]\s*(.+?)\s*[（(].*?[）)].*?输出\s*(\d+)\s*Tokens/);
  if (m) return `Lightweight direct reply observed: ${m[1]} (${m[2]} tokens)`;
  m = s.match(/(?:会话意外运行在 Helium|上一轮对话意外掉到了轻量小模型)\s*\((.+?)\)/);
  if (m) return `Helper downgraded to smaller Helium model (${m[1]})`;
  m = s.match(/(?:未公告后端变体|疑似暗换缩水版模型|模型家族不一致|后台模型货不对板)[：:].*?(?:选择|选的是)\s*(.+?)[，,].*?(?:路由至|运行的是.*?)\s*(.+)/);
  if (m) return `Model mismatch: picked ${m[1]}, backend ran ${m[2]}`;
  return s;
}

function renderEventsTab(s: DashboardSnapshot): string {
  const evs = s.events || [];
  return `
    <section class="panel">
      <div class="panel-head">
        <div>
          <div class="panel-title">${t(`捕获记录（共 ${evs.length} 条）`, `Detection History (${evs.length})`)}</div>
          <div class="panel-sub">${t('按时间记录雷达捕获到的每一次降智隐患与自动保护操作。', 'Chronological log of detected quality risks and automatic guard interventions.')}</div>
        </div>
        ${
          evs.length > 0
            ? `<button type="button" class="ghost-btn" id="btn-clear-events">${ICON.trash}<span>${t('清空', 'Clear')}</span></button>`
            : ''
        }
      </div>
      ${
        evs.length === 0
          ? `<div class="empty-state">${t('近期无异常记录，模型运行很健康。', 'No degradation events recorded recently.')}</div>`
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
    root.innerHTML = `<div class="container"><div class="panel empty-state">${t('雷达正在扫描本地对话状态...', 'Radar scanning local model quality...')}</div></div>`;
    return;
  }

  const s = state;
  const activeProtectCount = (s.cases || []).filter((c) => c.mode === 'protect').length;
  const compactNeededCount = (s.sessions || []).filter((x) => x.needsCompact).length;
  const helperRisk = s.probe.bugActive && s.config.modes['pro_routing'] !== 'protect';
  const blindHits = (s.cases || []).find((c) => c.id === 'blind_edit')?.hits7d || 0;
  const blindRisk = blindHits > 0 && s.config.modes['blind_edit'] !== 'protect';

  const riskCount =
    (s.kpi7d.strictZeroTurns + (s.kpi7d.shallowLoopHits || 0) > 0 ? 1 : 0) +
    (s.kpi7d.variantMismatchCount > 0 ? 1 : 0) +
    (helperRisk ? 1 : 0) +
    (blindRisk ? 1 : 0) +
    (compactNeededCount > 0 ? 1 : 0);

  const dotTone = s.overallStatus === 'critical' ? 'crit' : riskCount > 0 ? 'warn' : 'ok';
  const statusShort =
    s.overallStatus === 'critical'
      ? t('发现降智异常', 'Degradation Found')
      : riskCount > 0
      ? t(`${riskCount} 项待优化`, `${riskCount} to Optimize`)
      : t('状态满血', 'Peak Quality');

  root.innerHTML = `
    <header class="topbar">
      <div class="topbar-inner">
        <div class="topbar-row">
          <div class="brand">
            <span class="brand-mark">${ICON.brand}</span>
            <span class="brand-title">Model Watchdog</span>
            <span class="status-chip">
              <span class="status-dot ${dotTone}"></span>
              <span>${esc(statusShort)}</span>
            </span>
          </div>
          <div class="topbar-actions">
            <select id="sel-locale" aria-label="Language" style="height:26px;font-size:11.5px;padding:0 6px">
              <option value="auto" ${(s.config.locale || 'auto') === 'auto' ? 'selected' : ''}>${t('自动 (跟随软件)', 'Auto (Host)')}</option>
              <option value="zh" ${s.config.locale === 'zh' ? 'selected' : ''}>简体中文</option>
              <option value="en" ${s.config.locale === 'en' ? 'selected' : ''}>English</option>
            </select>
            <button type="button" class="icon-btn" id="btn-refresh" title="${t('重新扫描', 'Rescan')}" aria-label="Refresh">
              ${ICON.refresh}
            </button>
          </div>
        </div>

        <nav class="tabs" role="tablist">
          <button type="button" role="tab" class="tab-btn ${activeTab === 'radar' ? 'active' : ''}" data-tab="radar">
            <span>${t('雷达体检', 'Radar Scan')}</span>
          </button>
          <button type="button" role="tab" class="tab-btn ${activeTab === 'sessions' ? 'active' : ''}" data-tab="sessions">
            <span>${t('老对话瘦身', 'Chat Cleanup')}</span>
            ${compactNeededCount > 0 ? `<span class="tab-count warn">${compactNeededCount}</span>` : ''}
          </button>
          <button type="button" role="tab" class="tab-btn ${activeTab === 'trends' ? 'active' : ''}" data-tab="trends">
            <span>${t('模型验真与趋势', 'Model Check')}</span>
          </button>
          <button type="button" role="tab" class="tab-btn ${activeTab === 'advanced' ? 'active' : ''}" data-tab="advanced">
            <span>${t('高级细项', 'Advanced')}</span>
            ${activeProtectCount > 0 ? `<span class="tab-count">${activeProtectCount}</span>` : ''}
          </button>
          <button type="button" role="tab" class="tab-btn ${activeTab === 'events' ? 'active' : ''}" data-tab="events">
            <span>${t('记录', 'Log')}</span>
            ${(s.events?.length || 0) > 0 ? `<span class="tab-count">${s.events.length}</span>` : ''}
          </button>
        </nav>
      </div>
    </header>

    <main class="container">
      ${
        activeTab === 'radar'
          ? renderRadarHomeTab(s)
          : activeTab === 'sessions'
          ? renderSessionsTab(s)
          : activeTab === 'trends'
          ? renderTrendsTab(s)
          : activeTab === 'advanced'
          ? renderAdvancedTab(s)
          : renderEventsTab(s)
      }
    </main>
  `;

  bindEvents();
}

function bindEvents() {
  document.getElementById('btn-refresh')?.addEventListener('click', () => refreshDashboard(true));
  document.getElementById('btn-radar-rescan')?.addEventListener('click', () => refreshDashboard(true));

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

  // 1-Click Smart Guard Optimize (for everyday users!)
  document.getElementById('btn-oneclick-optimize')?.addEventListener('click', async () => {
    triggerRadarSweepPulse();
    const snap = await callBackend<DashboardSnapshot>('app_update_config', {
      setModes: {
        pro_routing: 'protect',
        zero_thinking: 'protect',
        blind_edit: 'protect',
      },
    });
    if (snap) {
      state = snap;
      render();
      showToast(t('已一键开启防降智守护（锁定分身大模型 + 拦截零思考与盲改）', 'Smart Guard enabled (helpers locked + reckless edits guarded)'));
    }
  });

  document.getElementById('btn-oneclick-reset')?.addEventListener('click', async () => {
    triggerRadarSweepPulse();
    const snap = await callBackend<DashboardSnapshot>('app_update_config', {
      setModes: {
        pro_routing: 'monitor',
        cold_compact: 'monitor',
        zero_thinking: 'monitor',
        blind_edit: 'monitor',
        backend_variant: 'monitor',
      },
    });
    if (snap) {
      state = snap;
      render();
      showToast(t('已恢复为默认「仅提醒」模式', 'Reverted all rules to observe-only Alert mode'));
    }
  });

  document.getElementById('btn-toggle-tech')?.addEventListener('click', () => {
    showTechDetails = !showTechDetails;
    render();
  });

  document.querySelectorAll<HTMLElement>('[data-jump-tab]').forEach((el) => {
    el.addEventListener('click', () => {
      activeTab = el.dataset.jumpTab as ViewTab;
      highlightedCaseId = el.dataset.focusCase || '';
      render();
      if (highlightedCaseId) {
        window.setTimeout(() => {
          document.getElementById('card-' + highlightedCaseId)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }, 50);
      }
    });
  });

  document.querySelectorAll<HTMLButtonElement>('[data-tab]').forEach((btn) => {
    btn.addEventListener('click', () => {
      activeTab = btn.dataset.tab as ViewTab;
      highlightedCaseId = '';
      if (activeTab === 'radar') triggerRadarSweepPulse();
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
          off: t('已关闭该项', 'Turned off'),
          monitor: t('已切为「仅提醒」', 'Set to Alert Only'),
          protect: t('已开启「自动保护」', 'Auto-Guard enabled'),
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
        showToast(t('已保存设置', 'Setting saved'));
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
    userEditedDraft = true;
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
      userEditedDraft = true;
      const p = btn.dataset.preset;
      if (p === 'low_think') {
        draftRule = {
          id: '',
          name: t('回答变水预警（思考量 <15%）', 'Shallow Reply (Think <15%)'),
          enabled: true,
          metric: 'think_ratio_pct',
          operator: '<',
          threshold: 15,
          textPattern: '',
          minOutTok: 120,
          modelFilter: 'neon',
          message: t('当前回复思考量低于 15%，若感觉变水建议用 /compact 瘦身', 'Thinking dropped below 15%; run /compact if replies feel shallow'),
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
          message: t('首字等待超过 90 秒，建议检查对话是否太长需要瘦身', 'Wait exceeded 90s; consider /compact on long chats'),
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
      const target = (state.config.customRules || []).find((r) => r.id === id);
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
          ? t('已复制 /compact，切回该聊天框粘贴发送即可瘦身', 'Copied /compact — paste & send in that chat to clean up')
          : t('请在该聊天框输入 /compact', 'Type /compact in that chat')
      );
    });
  });

  document.querySelectorAll<HTMLButtonElement>('[data-attach-cid]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      if (!state) return;
      const cid = btn.dataset.attachCid!;
      const sess = (state.sessions || []).find((x) => x.conversationId === cid);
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
        showToast(t(`已将 #${sess.shortId} 诊断附带至下一条消息`, `Attached #${sess.shortId} info to next message`));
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
    if (bootCompleted) {
      void refreshDashboard(Boolean(sc.forceRefresh));
    } else if (sc.forceRefresh) {
      pendingForceRefresh = true;
    }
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
  triggerRadarSweepPulse();
  await app.connect();
  const caps = app.getHostCapabilities() as Record<string, unknown> | undefined;
  if (caps && !('updateModelContext' in caps)) {
    canAttachContext = false;
  }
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
  bootCompleted = true;
}

boot();
