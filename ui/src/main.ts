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

let state: DashboardSnapshot | null = null;
let activeTab: 'protect' | 'sessions' | 'trends' | 'events' = 'protect';
let selectedTrendModel = 'ALL';
let lang: Lang = (navigator.language || '').toLowerCase().startsWith('zh') ? 'zh' : 'en';
let toastTimer: number | null = null;
let backtestOutput: BacktestResult | null = null;
let backtestBusy = false;
let pendingForceRefresh = false;

let draftRule: CustomRule = {
  id: '',
  name: 'Neon 思考占比过低 (<15%)',
  enabled: true,
  metric: 'think_ratio_pct',
  operator: '<',
  threshold: 15,
  textPattern: '',
  minOutTok: 120,
  modelFilter: 'neon',
  message: '当前步思考 Token 占比跌破 15%，建议检查上下文水位或执行 /compact',
};

const CASE_EN: Record<string, { title: string; sub: string; mon: string; prot?: string }> = {
  pro_routing: {
    title: 'Pro Tier-Alias Guard',
    sub: 'Prevents "pro" alias calls in subagents, Swarm, or workflows from silently downgrading to Helium',
    mon: 'Logs unexpected Helium turns and "pro" alias usage with a gentle notice; never mutates arguments.',
    prot: 'Rewrites invoke_subagent(pro) -> inherit and swarm(pro) -> live parent flagship label; auto-disarms once upstream fixes "pro".',
  },
  cold_compact: {
    title: 'Cold Context & /compact Advisor',
    sub: 'Detects expired KV caches (>64K uncached prefill) after overnight idle, restarts, or model switches',
    mon: 'Shows a zero-token inline tip when resuming cold long threads or when cold prefill compresses thinking.',
    prot: 'Soft-pauses once before burning large cold token loads to suggest /compact (re-sending within 5 min passes straight through).',
  },
  zero_thinking: {
    title: 'Zero-Thinking Guard (Tiered High/XHigh)',
    sub: 'Separates strict High/XHigh 0-thinking lockouts from adaptive Medium / read-only research subagent runs',
    mon: 'Alerts immediately on High/XHigh think_tok == 0; logs Medium or research-subagent 0-thinking as mild observations.',
    prot: 'Auto-brakes runaway multi-step tool loops on High/XHigh 0-thinking turns before files are blindly edited.',
  },
  blind_edit: {
    title: 'Blind File-Edit Guard',
    sub: 'Catches edit_file calls on existing files (>2.5 KB) never read or created in the current session',
    mon: 'Silently tracks blind-edit frequency per model without interrupting tool execution.',
    prot: 'Converts unread large-file edits into an explicit user confirmation prompt (ask).',
  },
  backend_variant: {
    title: 'Silent Backend Variant Audit',
    sub: 'Compares UI model labels against gen_metadata.model_str to expose unannounced -s / -lite shifts',
    mon: 'Highlights cross-family redirects and unannounced backend suffixes in chat and the Routing Audit table.',
  },
};

const app = new App({ name: 'Model Watchdog', version: '1.2.0' }, {});

const t = (zh: string, en: string) => (lang === 'zh' ? zh : en);

// Updates #toast-root directly WITHOUT re-rendering #app so unsaved inputs and focus are never lost!
function showToast(msg: string) {
  const tr = document.getElementById('toast-root');
  if (!tr) return;
  tr.innerHTML = msg ? `<div class="toast">${esc(msg)}</div>` : '';
  if (toastTimer) window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => {
    tr.innerHTML = '';
  }, 2800);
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

function fmtAgo(unixSec: number): string {
  if (!unixSec) return '—';
  const diff = Math.max(0, Math.floor(Date.now() / 1000 - unixSec));
  if (diff < 60) return t(`${diff}秒前`, `${diff}s ago`);
  if (diff < 3600) return t(`${Math.floor(diff / 60)}分钟前`, `${Math.floor(diff / 60)}m ago`);
  if (diff < 86400) return t(`${(diff / 3600).toFixed(1)}小时前`, `${(diff / 3600).toFixed(1)}h ago`);
  return t(`${Math.floor(diff / 86400)}天前`, `${Math.floor(diff / 86400)}d ago`);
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
      return res.structuredContent as unknown as T;
    }
  } catch (err) {
    showToast(t('操作失败: ', 'Action failed: ') + (err instanceof Error ? err.message : String(err)));
  }
  return null;
}

async function refreshDashboard(force = false) {
  const snap = await callBackend<DashboardSnapshot>('app_get_dashboard', { forceRefresh: force });
  if (snap && !snap.lazyLoad) {
    state = snap;
    render();
    if (force) showToast(t(`已增量同步 (${snap.syncMs.toFixed(1)}ms)`, `Synced (${snap.syncMs.toFixed(1)}ms)`));
  }
}

function renderModeSwitch(caseId: string, current: ModuleMode, allowProtect: boolean): string {
  const btn = (mode: ModuleMode, label: string, cls: string) => {
    const active = current === mode ? `active ${cls}` : '';
    return `<button class="seg-btn ${active}" data-case-id="${esc(caseId)}" data-mode-val="${mode}">${label}</button>`;
  };
  return `
    <div class="seg-group">
      ${btn('off', t('关闭', 'Off'), 'is-off')}
      ${btn('monitor', t('👁 仅监控', '👁 Monitor'), 'is-monitor')}
      ${allowProtect ? btn('protect', t('🛡 主动守护', '🛡 Protect'), 'is-protect') : ''}
    </div>
  `;
}

function renderDynamicCaseCard(c: CaseCardView): string {
  const enMeta = lang === 'en' ? CASE_EN[c.id] : undefined;
  const title = enMeta?.title || c.title;
  const sub = enMeta?.sub || c.subtitle;
  const monDesc = enMeta?.mon || c.monitorDesc;
  const protDesc = enMeta?.prot || c.protectDesc;

  const pillCls =
    c.statusPill?.tone === 'ok'
      ? 'pill-ok'
      : c.statusPill?.tone === 'warn'
      ? 'pill-warn'
      : c.statusPill?.tone === 'crit'
      ? 'pill-crit'
      : '';

  return `
    <div class="mod-card ${c.mode === 'protect' ? 'card-armed' : ''}">
      <div class="mod-head">
        <div>
          <div class="mod-title">${c.index}. ${esc(title)} <span class="badge-count">${t(`${c.hits7d || 0} 次近7天记录`, `${c.hits7d || 0} hits (7d)`)}</span></div>
          <div class="mod-sub">${esc(sub)}</div>
        </div>
        ${renderModeSwitch(c.id, c.mode, c.allowProtect)}
      </div>
      ${c.statusPill ? `<div class="mod-meta"><span class="pill ${pillCls}">${esc(c.statusPill.text)}</span></div>` : ''}
      ${
        c.options && c.options.length > 0
          ? `<div class="mod-controls">
               ${c.options
                 .map(
                   (opt) => `
                 <label>${esc(opt.label)}:
                   <select data-param-key="${esc(opt.paramKey)}">
                     ${opt.choices
                       .map(
                         (ch) =>
                           `<option value="${ch.value}" ${opt.value === ch.value ? 'selected' : ''}>${esc(ch.label)}</option>`
                       )
                       .join('')}
                   </select>
                 </label>`
                 )
                 .join('')}
             </div>`
          : ''
      }
      <div class="mod-explain">
        <div><b>${t('👁 仅监控：', '👁 Monitor: ')}</b>${esc(monDesc)}</div>
        ${c.allowProtect && protDesc ? `<div><b>${t('🛡 主动守护：', '🛡 Protect: ')}</b>${esc(protDesc)}</div>` : ''}
      </div>
    </div>
  `;
}

function renderProtectTab(s: DashboardSnapshot): string {
  const cfg = s.config;
  return `
    <div class="info-strip">
      <span>${t(
        '💡 <b>产品设计原则：</b>所有内置与扩展 Case 默认均为 <b>「👁 仅监控」</b>（零参数改写、零阻断）；确认需要客户端自动修正或软熔断止损时，再开启对应卡片的 <b>「🛡 主动守护」</b>。',
        '💡 <b>Design Principle:</b> Every case defaults to <b>👁 Monitor</b> (zero mutation, zero blocking). Enable <b>🛡 Protect</b> on individual cards only when you want automatic client-side remediation.'
      )}</span>
    </div>

    ${
      s.standaloneGuardInstalled
        ? `<div class="coexist-banner">
             <span>${t(
               '🔗 检测到同时安装了独立版 <code>model-routing-guard</code>。下方「Pro 档位防降级」已完整内置其能力；在此开启<b>主动守护</b>后可随时停用旧独立版。',
               '🔗 Standalone <code>model-routing-guard</code> is also installed. Once you enable <b>Protect</b> on Pro Tier-Alias Guard below, you can disable the standalone plugin.'
             )}</span>
           </div>`
        : ''
    }

    <div class="cards-grid">
      ${(s.cases || []).map(renderDynamicCaseCard).join('')}
    </div>

    <div class="section-box">
      <div class="section-head">
        <div>
          <div class="section-title">${t('🧪 自定义监控 Case 工坊（免编译 + 一键 30 天回测）', '🧪 Custom Case Workshop (Zero-Compile + 30-Day Backtest)')}</div>
          <div class="section-sub">${t(
            '遇到纯指标型新特征直接在此配置并回测；如需带主动修复动作的新 Case，只需新增 cmd/watchdog/case_*.go 即自动渲染上方卡片',
            'Test metric/pattern rules against 30 days of local DBs before enabling, or add a single cmd/watchdog/case_*.go file for stateful active guards'
          )}</div>
        </div>
        <div class="preset-btns">
          <button class="btn-ghost" data-preset="low_think">${t('模板：Neon 思考 <15%', 'Preset: Neon Think <15%')}</button>
          <button class="btn-ghost" data-preset="slow_ttft">${t('模板：TTFT >90s', 'Preset: TTFT >90s')}</button>
          <button class="btn-ghost" data-preset="variant_s">${t('模板：模型含 -s', 'Preset: ID has -s')}</button>
        </div>
      </div>

      <div class="rule-builder">
        <input type="text" id="cr-name" placeholder="${t('规则名称', 'Rule name')}" value="${esc(draftRule.name)}" />
        <select id="cr-metric">
          <option value="think_ratio_pct" ${draftRule.metric === 'think_ratio_pct' ? 'selected' : ''}>${t('思考占比 (%)', 'Think Ratio (%)')}</option>
          <option value="think_tok" ${draftRule.metric === 'think_tok' ? 'selected' : ''}>${t('思考 Token 数', 'Think Tokens')}</option>
          <option value="uncached_in" ${draftRule.metric === 'uncached_in' ? 'selected' : ''}>${t('未缓存冷输入', 'Uncached Input')}</option>
          <option value="ttft_sec" ${draftRule.metric === 'ttft_sec' ? 'selected' : ''}>TTFT (s)</option>
          <option value="decode_tps" ${draftRule.metric === 'decode_tps' ? 'selected' : ''}>Decode (tok/s)</option>
          <option value="model_str" ${draftRule.metric === 'model_str' ? 'selected' : ''}>Backend model_str</option>
        </select>
        <select id="cr-op">
          ${
            draftRule.metric === 'model_str'
              ? `<option value="contains" ${draftRule.operator === 'contains' ? 'selected' : ''}>contains</option>
                 <option value="==" ${draftRule.operator === '==' ? 'selected' : ''}>==</option>
                 <option value="not_contains" ${draftRule.operator === 'not_contains' ? 'selected' : ''}>not_contains</option>`
              : ['<', '<=', '==', '>=', '>']
                  .map((op) => `<option value="${op}" ${draftRule.operator === op ? 'selected' : ''}>${esc(op)}</option>`)
                  .join('')
          }
        </select>
        ${
          draftRule.metric === 'model_str'
            ? `<input type="text" id="cr-pat" placeholder="-s / trial" value="${esc(draftRule.textPattern)}" />`
            : `<input type="number" step="any" id="cr-val" placeholder="${t('阈值', 'Threshold')}" value="${draftRule.threshold}" />`
        }
        <input type="text" id="cr-model" placeholder="${t('模型过滤(如 neon)', 'Model filter (neon)')}" value="${esc(draftRule.modelFilter)}" />
        <input type="number" id="cr-minout" placeholder="Min Out" value="${draftRule.minOutTok}" title="Minimum output tokens" />
      </div>
      <div class="rule-builder-row2">
        <input type="text" id="cr-msg" placeholder="${t('触发时展示的提示语', 'Alert message shown on match')}" value="${esc(draftRule.message)}" />
        <button class="btn-secondary" id="btn-backtest">${backtestBusy ? t('回测中...', 'Running...') : t('⚡ 近 30 天回测', '⚡ 30d Backtest')}</button>
        <button class="btn-primary" id="btn-save-rule">${t('＋ 保存并启用', '＋ Save & Enable')}</button>
      </div>

      ${
        backtestOutput
          ? `<div class="backtest-box">
               <div class="bt-summary">
                 ${t('回测结果', 'Backtest')} (${backtestOutput.windowDays}d): <b>${backtestOutput.totalChecked}</b> ${t('次请求中命中', 'turns checked, matched')}
                 <b class="${backtestOutput.matchedCount > 0 ? 'txt-warn' : 'txt-ok'}">${backtestOutput.matchedCount}</b>
                 (<b>${backtestOutput.matchRatePct.toFixed(2)}%</b>)
               </div>
               ${
                 backtestOutput.samples.length > 0
                   ? `<div class="bt-samples">
                        ${backtestOutput.samples
                          .slice(0, 6)
                          .map((x) => {
                            const dt = Number.isFinite(x.ts) && x.ts > 0 ? new Date(x.ts * 1000).toISOString().slice(5, 16).replace('T', ' ') : '—';
                            return `<span class="sample-chip">${esc(dt)} · ${esc(x.modelLabel || x.modelStr)} · ${(x.thinkRatio * 100).toFixed(0)}% (${x.thinkTok}/${x.outTok}) · Cold ${fmtK(x.uncachedIn)} · TTFT ${x.ttftSec.toFixed(1)}s</span>`;
                          })
                          .join('')}
                      </div>`
                   : ''
               }
             </div>`
          : ''
      }

      ${
        cfg.customRules && cfg.customRules.length > 0
          ? `<div class="custom-list">
               ${cfg.customRules
                 .map(
                   (r) => `
                 <div class="custom-item">
                   <div>
                     <b>${esc(r.name)}</b>
                     ${r.source === 'file' ? `<span class="pill">rules.d</span>` : ''}
                     <span class="muted"> · <code>${esc(r.metric)} ${esc(r.operator)} ${r.metric === 'model_str' ? esc(r.textPattern) : r.threshold}</code>${r.modelFilter ? ` (${esc(r.modelFilter)})` : ''}</span>
                   </div>
                   <div class="custom-actions">
                     <button class="btn-ghost" data-toggle-rule="${esc(r.id)}">${r.enabled ? t('✅ 已启用', '✅ Enabled') : t('⏸ 已暂停', '⏸ Paused')}</button>
                     ${r.source === 'file' ? '' : `<button class="btn-ghost txt-danger" data-del-rule="${esc(r.id)}">${t('删除', 'Delete')}</button>`}
                   </div>
                 </div>`
                 )
                 .join('')}
             </div>`
          : ''
      }
    </div>
  `;
}

function renderSessionsTab(s: DashboardSnapshot): string {
  const caps = app.getHostCapabilities();
  const canAttach = Boolean(caps?.updateModelContext);
  const coldThresh = s.config.params?.['cold_compact.threshold_tokens'] ?? 64000;
  const coldIdle = s.config.params?.['cold_compact.idle_minutes'] ?? 30;

  if (!s.sessions || s.sessions.length === 0) {
    return `<div class="empty-box">${t('暂无本地会话记录', 'No local sessions found')}</div>`;
  }

  return `
    <div class="info-strip">
      <span>${t(
        `🌡️ <b>怎么看要不要 <code>/compact</code>？</b> 绿色=命中服务端<b>热缓存</b>，橙色=<b>未缓存冷输入</b>。主会话超过 ${coldThresh / 1000}K 且闲置 ≥ ${coldIdle} 分钟时，恢复前先执行 <code>/compact</code> 效果最佳。`,
        `🌡️ <b>When to run <code>/compact</code>?</b> Green = warm KV cache hit; Amber = uncached cold prefill. Compact before resuming threads >${coldThresh / 1000}K idle for ≥${coldIdle}m.`
      )}</span>
    </div>
    <div class="session-list">
      ${s.sessions
        .map((sess) => {
          const total = Math.max(1, sess.lastTotalIn);
          const scaleMax = Math.max(total, 128000);
          const warmPct = Math.min(100, (sess.lastCachedIn / scaleMax) * 100);
          const coldPct = Math.min(100 - warmPct, (sess.lastUncachedIn / scaleMax) * 100);
          const badgeCls =
            sess.statusTag === 'anomaly'
              ? 'pill-crit'
              : sess.statusTag === 'cold_risk'
              ? 'pill-warn'
              : 'pill-ok';
          const bars = (sess.recentRatiosPct || [])
            .map((p) => {
              const h = Math.max(12, Math.min(100, Math.round(p)));
              const c = p === 0 ? 'bar-zero' : p < 20 ? 'bar-low' : 'bar-ok';
              return `<span class="spark-bar ${c}" style="height:${h}%" title="${p.toFixed(1)}%"></span>`;
            })
            .join('');

          return `
            <div class="sess-card">
              <div class="sess-top">
                <div class="sess-id-wrap">
                  <span class="sess-id">#${esc(sess.shortId)}</span>
                  ${sess.isSubagent ? `<span class="pill">${t('子代理', 'Subagent')}${sess.subagentType ? ': ' + esc(sess.subagentType) : ''}</span>` : ''}
                  <span class="pill ${badgeCls}">${esc(sess.statusText)}</span>
                  <span class="muted">${esc(sess.modelLabel || '—')} → <code>${esc(sess.modelStr || '—')}</code></span>
                </div>
                <div class="sess-right">
                  <span class="muted">${sess.turnCount} ${t('步', 'turns')} · ${fmtAgo(sess.lastActiveTs)}</span>
                  ${sess.needsCompact ? `<button class="btn-ghost" data-copy-compact="1">${t('复制 /compact', 'Copy /compact')}</button>` : ''}
                  ${canAttach ? `<button class="btn-ghost" data-attach-cid="${esc(sess.conversationId)}">${t('附带诊断到对话', 'Attach Diagnostic')}</button>` : ''}
                </div>
              </div>
              <div class="ctx-meter-row">
                <div class="ctx-bar-bg" title="Warm ${fmtK(sess.lastCachedIn)} + Cold ${fmtK(sess.lastUncachedIn)}">
                  <div class="ctx-bar-warm" style="width:${warmPct.toFixed(1)}%"></div>
                  <div class="ctx-bar-cold" style="width:${coldPct.toFixed(1)}%"></div>
                </div>
                <div class="ctx-numbers">
                  <span>${t('总计', 'Total')} <b>${fmtK(sess.lastTotalIn)}</b></span>
                  <span class="txt-ok">${t('热', 'Warm')} ${fmtK(sess.lastCachedIn)}</span>
                  <span class="${sess.lastUncachedIn >= coldThresh ? 'txt-warn' : 'muted'}">${t('冷', 'Cold')} ${fmtK(sess.lastUncachedIn)}</span>
                </div>
                <div class="spark-wrap">
                  <span class="muted">${t('思考', 'Think')} <b>${sess.avgThinkRatioPct.toFixed(0)}%</b></span>
                  <div class="spark-bars">${bars}</div>
                </div>
              </div>
            </div>
          `;
        })
        .join('')}
    </div>
  `;
}

function renderTrendsSVG(points: DailyTrendPoint[]): string {
  if (!points || points.length === 0) {
    return `<div class="empty-box">${t('所选窗口内暂无样本', 'No samples in selected window')}</div>`;
  }
  const w = 520;
  const h = 170;
  const padL = 38;
  const padR = 34;
  const padT = 16;
  const padB = 26;
  const plotW = w - padL - padR;
  const plotH = h - padT - padB;
  const stepX = points.length > 1 ? plotW / (points.length - 1) : plotW / 2;
  const maxTTFT = Math.max(15, ...points.map((p) => p.medTtftSec * 1.25));

  const ratioPts: string[] = [];
  const ttftPts: string[] = [];
  const labels: string[] = [];
  const dots: string[] = [];

  points.forEach((p, idx) => {
    const x = points.length > 1 ? padL + idx * stepX : padL + plotW / 2;
    const yRatio = padT + plotH - (Math.min(100, Math.max(0, p.thinkRatioPct)) / 100) * plotH;
    const yTtft = padT + plotH - (Math.min(maxTTFT, p.medTtftSec) / maxTTFT) * plotH;
    ratioPts.push(`${x.toFixed(1)},${yRatio.toFixed(1)}`);
    ttftPts.push(`${x.toFixed(1)},${yTtft.toFixed(1)}`);
    dots.push(
      `<circle cx="${x.toFixed(1)}" cy="${yRatio.toFixed(1)}" r="3.2" class="svg-dot-ratio"><title>${esc(p.date)}: ${p.thinkRatioPct.toFixed(1)}% (${p.requests} turns, strict 0-think:${p.zeroThinkCount})</title></circle>`
    );
    if (points.length <= 8 || idx % Math.ceil(points.length / 6) === 0 || idx === points.length - 1) {
      labels.push(`<text x="${x.toFixed(1)}" y="${h - 6}" text-anchor="middle" class="svg-axis-txt">${esc(p.date.slice(5))}</text>`);
    }
  });

  return `
    <svg viewBox="0 0 ${w} ${h}" class="trend-svg">
      <line x1="${padL}" y1="${padT}" x2="${w - padR}" y2="${padT}" class="svg-grid" />
      <line x1="${padL}" y1="${padT + plotH / 2}" x2="${w - padR}" y2="${padT + plotH / 2}" class="svg-grid" />
      <line x1="${padL}" y1="${padT + plotH}" x2="${w - padR}" y2="${padT + plotH}" class="svg-grid" />
      <text x="${padL - 5}" y="${padT + 4}" text-anchor="end" class="svg-axis-txt">100%</text>
      <text x="${padL - 5}" y="${padT + plotH / 2 + 4}" text-anchor="end" class="svg-axis-txt">50%</text>
      <text x="${padL - 5}" y="${padT + plotH + 4}" text-anchor="end" class="svg-axis-txt">0%</text>
      <text x="${w - padR + 5}" y="${padT + 4}" text-anchor="start" class="svg-axis-txt">${maxTTFT.toFixed(0)}s</text>
      <text x="${w - padR + 5}" y="${padT + plotH + 4}" text-anchor="start" class="svg-axis-txt">0s</text>
      ${points.length > 1 ? `<polyline fill="none" points="${ttftPts.join(' ')}" class="svg-line-ttft" />` : ''}
      ${points.length > 1 ? `<polyline fill="none" points="${ratioPts.join(' ')}" class="svg-line-ratio" />` : ''}
      ${dots.join('')}
      ${labels.join('')}
    </svg>
  `;
}

function renderTrendsTab(s: DashboardSnapshot): string {
  const modelKeys = Object.keys(s.trendsByModel || {}).sort();
  const pts =
    selectedTrendModel === 'ALL'
      ? s.dailyTrends
      : (s.trendsByModel && s.trendsByModel[selectedTrendModel]) || [];

  return `
    <div class="section-box">
      <div class="section-head">
        <div>
          <div class="section-title">${t('📈 近 14 天思考活力 & 首字延迟趋势', '📈 14-Day Thinking Vitality & TTFT Trend')}</div>
          <div class="section-sub">${t(
            '实线（蓝）= 思考占比 think_tok / out_tok；虚线（琥珀）= 中位首字响应 TTFT',
            'Solid blue = aggregate think_tok / out_tok; Dashed amber = median TTFT'
          )}</div>
        </div>
        <select id="sel-trend-model">
          <option value="ALL" ${selectedTrendModel === 'ALL' ? 'selected' : ''}>${t('全部模型汇总', 'All Models')}</option>
          ${modelKeys
            .map((k) => `<option value="${esc(k)}" ${selectedTrendModel === k ? 'selected' : ''}>${esc(k)}</option>`)
            .join('')}
        </select>
      </div>
      ${renderTrendsSVG(pts)}
    </div>

    <div class="section-box">
      <div class="section-head">
        <div>
          <div class="section-title">${t('🔍 界面显示模型 vs 实际接单引擎 (model_str) 审计表', '🔍 UI Model Label vs Actual Backend Engine (model_str)')}</div>
          <div class="section-sub">${t(
            '直接解包本地 SQLite gen_metadata，跨家族路由或未公告后缀（如 -s）自动高亮',
            'Decoded from local SQLite gen_metadata; cross-family or unannounced -s/-lite variants highlight automatically'
          )}</div>
        </div>
      </div>
      <div class="table-wrap">
        <table class="data-table">
          <thead>
            <tr>
              <th>${t('界面显示名称', 'UI Label')}</th>
              <th>${t('实际执行引擎', 'Backend model_str')}</th>
              <th>${t('请求数', 'Turns')}</th>
              <th>${t('思考占比', 'Think %')}</th>
              <th>High/XHigh 0-Think</th>
              <th>${t('中位解码', 'Decode Speed')}</th>
            </tr>
          </thead>
          <tbody>
            ${(s.routePairs || [])
              .map(
                (r) => `
              <tr class="${r.mismatch ? 'row-warn' : ''}">
                <td><b>${esc(r.modelLabel || '(unlabeled)')}</b></td>
                <td><code>${esc(r.modelStr || '(empty)')}</code> ${r.mismatch ? `<span class="pill pill-warn">${esc(r.mismatchNote)}</span>` : ''}</td>
                <td>${r.count}</td>
                <td>${r.thinkRatioPct.toFixed(1)}%</td>
                <td class="${r.zeroThinkCount > 0 ? 'txt-warn' : ''}">${r.zeroThinkCount}</td>
                <td>${r.medDecodeTps > 0 ? r.medDecodeTps.toFixed(0) + ' tok/s' : '—'}</td>
              </tr>`
              )
              .join('')}
          </tbody>
        </table>
      </div>
    </div>
  `;
}

function renderEventsTab(s: DashboardSnapshot): string {
  const evs = s.events || [];
  return `
    <div class="section-box">
      <div class="section-head">
        <div>
          <div class="section-title">${t(`📋 监控告警与主动守护记录簿（共 ${evs.length} 条）`, `📋 Monitor & Active Guard Log (${evs.length})`)}</div>
          <div class="section-sub">${t('记录所有生命周期 Hook 捕获的异常、观察记录与自动修正操作', 'Timeline of alerts, mild observations, and active guard interventions')}</div>
        </div>
        ${evs.length > 0 ? `<button class="btn-ghost" id="btn-clear-events">${t('清空记录', 'Clear Log')}</button>` : ''}
      </div>
      ${
        evs.length === 0
          ? `<div class="empty-box">${t('🎉 目前没有任何异常告警或拦截记录，模型运行非常健康！', '🎉 No anomalies or guard interventions recorded — everything looks healthy!')}</div>`
          : `<div class="event-list">
               ${evs
                 .map((e) => {
                   const tsStr = (e.ts || '').replace('T', ' ').slice(0, 19);
                   return `
                 <div class="event-item">
                   <div class="event-top">
                     <span class="pill ${e.mode === 'protect' ? 'pill-ok' : 'pill-warn'}">${e.mode === 'protect' ? t('🛡 主动守护', '🛡 Protect') : t('👁 仅监控', '👁 Monitor')}</span>
                     <b>${esc(e.summary)}</b>
                     <span class="muted event-time">${esc(tsStr)} UTC</span>
                   </div>
                   <div class="muted event-sub">
                     Case: <code>${esc(e.module)}</code> · Action: <code>${esc(e.action)}</code>
                     ${e.conversationId ? ` · #${esc(e.conversationId.slice(0, 8))}` : ''}
                     ${e.modelStr ? ` · <code>${esc(e.modelStr)}</code>` : ''}
                     ${e.detail ? ` — ${esc(e.detail)}` : ''}
                   </div>
                 </div>`;
                 })
                 .join('')}
             </div>`
      }
    </div>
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
    root.innerHTML = `<div class="loading-wrap">${t('正在读取本地增量健康索引...', 'Loading incremental local telemetry index...')}</div>`;
    return;
  }
  const s = state;
  const statusDot =
    s.overallStatus === 'critical' ? '🔴' : s.overallStatus === 'warning' ? '🟡' : '🟢';
  const statusCls =
    s.overallStatus === 'critical'
      ? 'hero-crit'
      : s.overallStatus === 'warning'
      ? 'hero-warn'
      : 'hero-ok';

  const activeProtectCount = (s.cases || []).filter((c) => c.mode === 'protect').length;
  const zeroValText =
    s.kpi7d.strictZeroSessions > 0
      ? t(`${s.kpi7d.strictZeroSessions} 会话 (${s.kpi7d.strictZeroTurns}步)`, `${s.kpi7d.strictZeroSessions} sess (${s.kpi7d.strictZeroTurns})`)
      : t('0 次硬故障', '0 Faults');
  const zeroFootText =
    s.kpi7d.adaptiveZeroSessions > 0
      ? t(
          `另有 ${s.kpi7d.adaptiveZeroSessions} 个动态档/子代理会话 (${s.kpi7d.adaptiveZeroTurns}步) 观察`,
          `+${s.kpi7d.adaptiveZeroSessions} adaptive/subagent sess (${s.kpi7d.adaptiveZeroTurns} turns)`
        )
      : s.schemaHealthy
      ? t('High/XHigh 全程思考正常', 'High/XHigh healthy')
      : t('⚠️ 协议字段需校准', '⚠️ Schema drift');

  const proValCls = !s.probe.probeKnown ? 'muted' : s.probe.bugActive ? 'txt-warn' : 'txt-ok';
  const proValTxt = !s.probe.probeKnown
    ? t('待探测', 'Pending')
    : s.probe.bugActive
    ? t('Helium (降级)', 'Helium (Drift)')
    : t('正常', 'Healthy');

  root.innerHTML = `
    <div class="shell">
      <header class="hero ${statusCls}">
        <div class="hero-main">
          <div class="hero-title">${statusDot} ${esc(s.headline)}</div>
          <div class="hero-sub">${esc(s.subheadline)}</div>
        </div>
        <div class="hero-actions">
          <span class="cache-tag" title="Cached ${s.cachedDbCount} DBs, parsed ${s.reindexedDbCount} active DBs">
            ⚡ ${s.cachedDbCount}/${s.cachedDbCount + s.reindexedDbCount} DBs · ${s.syncMs.toFixed(1)}ms
          </span>
          <button class="btn-ghost" id="btn-lang">${lang === 'zh' ? 'EN' : '中文'}</button>
          <button class="btn-secondary" id="btn-refresh">↻ ${t('刷新', 'Refresh')}</button>
        </div>
      </header>

      <section class="kpi-row">
        <div class="kpi-card">
          <div class="kpi-label">${t('近 7 天思考活力', '7d Thinking Vitality')}</div>
          <div class="kpi-val">${s.kpi7d.thinkRatioPct.toFixed(1)}%</div>
          <div class="kpi-foot">${t('14天基线', '14d base')} ${s.kpi7d.baselineThinkRatioPct.toFixed(1)}% · ${s.kpi7d.requests} ${t('步', 'turns')}</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">${t('High/XHigh 0思考故障', 'High/XHigh 0-Think')}</div>
          <div class="kpi-val ${s.kpi7d.strictZeroSessions > 0 ? 'txt-warn' : 'txt-ok'}">${esc(zeroValText)}</div>
          <div class="kpi-foot" title="${esc(zeroFootText)}">${esc(zeroFootText)}</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">${t('Pro 别名实时去向', 'Pro Alias Target')}</div>
          <div class="kpi-val kpi-mono ${proValCls}">${esc(proValTxt)}</div>
          <div class="kpi-foot">${esc(s.probe.proTarget || t('等待首次会话探测', 'Awaiting probe'))}</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">${t('中位响应 & 解码', 'Median TTFT & Speed')}</div>
          <div class="kpi-val">${s.kpi7d.medTtftSec.toFixed(1)}s</div>
          <div class="kpi-foot">${s.kpi7d.medDecodeTps.toFixed(0)} tok/s · ${t('大冷加载', 'Cold')} ${s.kpi7d.coldLargeCount}</div>
        </div>
      </section>

      <nav class="tabs">
        <button class="tab-btn ${activeTab === 'protect' ? 'active' : ''}" data-tab="protect">
          🛡 ${t('守护与治理', 'Protection')} <span class="tab-pill">${activeProtectCount > 0 ? t(`${activeProtectCount} 项主动守护`, `${activeProtectCount} Active`) : t('默认仅监控', 'Monitor')}</span>
        </button>
        <button class="tab-btn ${activeTab === 'sessions' ? 'active' : ''}" data-tab="sessions">
          🌡️ ${t('会话体检 (/compact)', 'Session Health')}
        </button>
        <button class="tab-btn ${activeTab === 'trends' ? 'active' : ''}" data-tab="trends">
          📈 ${t('趋势与路由透视', 'Trends & Routing')}
        </button>
        <button class="tab-btn ${activeTab === 'events' ? 'active' : ''}" data-tab="events">
          📋 ${t('事件记录簿', 'Event Log')} ${s.events.length > 0 ? `<span class="tab-pill">${s.events.length}</span>` : ''}
        </button>
      </nav>

      <main class="tab-body">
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
    </div>
  `;

  bindEvents();
}

function bindEvents() {
  document.getElementById('btn-refresh')?.addEventListener('click', () => refreshDashboard(true));
  document.getElementById('btn-lang')?.addEventListener('click', () => {
    lang = lang === 'zh' ? 'en' : 'zh';
    render();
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
          off: t('已关闭该监控项', 'Disabled module'),
          monitor: t('已切换为「仅监控」模式（零改写、零阻断）', 'Switched to Monitor mode (zero mutation)'),
          protect: t('已开启「主动守护」模式！', 'Enabled Active Protection!'),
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
        showToast(t('参数已更新并立即生效', 'Parameter updated'));
      }
    });
  });

  // Live sync draftRule on typing so no external update ever loses form state
  ['cr-name', 'cr-op', 'cr-pat', 'cr-val', 'cr-model', 'cr-minout', 'cr-msg'].forEach((id) => {
    document.getElementById(id)?.addEventListener('input', () => readDraftRuleFromDOM());
    document.getElementById(id)?.addEventListener('change', () => readDraftRuleFromDOM());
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
          name: 'Neon 思考占比过低 (<15%)',
          enabled: true,
          metric: 'think_ratio_pct',
          operator: '<',
          threshold: 15,
          textPattern: '',
          minOutTok: 120,
          modelFilter: 'neon',
          message: '当前步思考占比跌破 15%，建议执行 /compact',
        };
      } else if (p === 'slow_ttft') {
        draftRule = {
          id: '',
          name: '首字延迟严重卡顿 (>90s)',
          enabled: true,
          metric: 'ttft_sec',
          operator: '>',
          threshold: 90,
          textPattern: '',
          minOutTok: 10,
          modelFilter: '',
          message: '服务端首字耗时超过 90 秒，可能处于算力拥塞或超大冷预填状态',
        };
      } else if (p === 'variant_s') {
        draftRule = {
          id: '',
          name: '捕获 -s 后缀静默变体',
          enabled: true,
          metric: 'model_str',
          operator: 'contains',
          threshold: 0,
          textPattern: '-s',
          minOutTok: 1,
          modelFilter: '',
          message: '实际执行后端包含 -s 后缀变体',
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
      showToast(t(`已保存并启用规则「${toSave.name}」`, `Saved & enabled "${toSave.name}"`));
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
        showToast(t('已删除自定义规则', 'Deleted custom rule'));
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
      showToast(t('事件记录已清空', 'Cleared event log'));
    }
  });

  document.querySelectorAll<HTMLButtonElement>('[data-copy-compact]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const ok = await copyTextWithFallback('/compact');
      showToast(
        ok
          ? t('已复制 /compact，粘贴到对话框发送即可压缩上下文', 'Copied /compact to clipboard')
          : t('请在聊天输入框输入 /compact', 'Type /compact in the chat input')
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
              text: `[Model Watchdog Session Diagnostic #${sess.shortId}] conversationId="${sess.conversationId}", modelLabel="${sess.modelLabel}", modelStr="${sess.modelStr}", isSubagent=${sess.isSubagent}, subagentType="${sess.subagentType || ''}", totalTokens=${sess.lastTotalIn}, cached=${sess.lastCachedIn}, uncached=${sess.lastUncachedIn}, avgThinkRatio=${sess.avgThinkRatioPct.toFixed(1)}%, zeroThinkTurns=${sess.zeroThinkTurns}, status="${sess.statusText}"`,
              _meta: {
                'com.google.antigravity/ui': {
                  label: `Watchdog #${sess.shortId}`,
                  description: `${sess.modelLabel} · ${fmtK(sess.lastTotalIn)} tokens`,
                },
              },
            },
          ],
        });
        showToast(t(`已将 #${sess.shortId} 体检摘要挂载到下一条消息`, `Attached #${sess.shortId} diagnostic to next message`));
      } catch {
        showToast(t('当前全局视图无关联对话，请在聊天右侧分栏打开后挂载', 'Open in a chat side-pane to attach context'));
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
};

async function boot() {
  render();
  await app.connect();
  const ctx = app.getHostContext();
  if (ctx?.theme) {
    applyDocumentTheme(ctx.theme);
    document.documentElement.dataset.theme = ctx.theme;
  }
  if (ctx?.styles?.variables) applyHostStyleVariables(ctx.styles.variables);
  if (ctx?.locale) {
    lang = ctx.locale.toLowerCase().startsWith('zh') ? 'zh' : 'en';
  }
  await refreshDashboard(pendingForceRefresh);
  pendingForceRefresh = false;
}

boot();
