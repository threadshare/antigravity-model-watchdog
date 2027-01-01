import fs from 'node:fs';
import path from 'node:path';

const uiDir = import.meta.dirname;

const css = `
:root {
  color-scheme: light;
  --bg: var(--color-background-primary, #f7f8fa);
  --surface: var(--color-background-secondary, #ffffff);
  --surface-subtle: var(--color-background-tertiary, #f1f3f7);
  --fg: var(--color-text-primary, #181b20);
  --fg-secondary: #3b4250;
  --fg-muted: var(--color-text-secondary, #636c7a);
  --fg-faint: #8e96a4;
  --border: var(--color-border-primary, rgba(15, 23, 42, 0.09));
  --border-strong: rgba(15, 23, 42, 0.16);
  --hover: rgba(15, 23, 42, 0.045);

  --accent: #2563eb;
  --accent-soft: rgba(37, 99, 235, 0.10);
  --ok: #16a34a;
  --ok-soft: rgba(22, 163, 74, 0.10);
  --ok-border: rgba(22, 163, 74, 0.28);
  --warn: #d97706;
  --warn-soft: rgba(217, 119, 6, 0.10);
  --warn-border: rgba(217, 119, 6, 0.30);
  --crit: #dc2626;
  --crit-soft: rgba(220, 38, 38, 0.10);
  --crit-border: rgba(220, 38, 38, 0.30);

  --font-sans: var(--font-sans, "Google Sans Flex", "Inter", -apple-system, BlinkMacSystemFont, "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", "Segoe UI", sans-serif);
  --font-mono: "Google Sans Code", "JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;

  --r-sm: 5px;
  --r-md: 7px;
  --r-lg: 10px;
}

[data-theme="dark"] {
  color-scheme: dark;
  --bg: var(--color-background-primary, #0c0e14);
  --surface: var(--color-background-secondary, #13161f);
  --surface-subtle: var(--color-background-tertiary, #1a1e2b);
  --fg: var(--color-text-primary, #eef1f7);
  --fg-secondary: #c8cedc;
  --fg-muted: var(--color-text-secondary, #8b93a6);
  --fg-faint: #646d82;
  --border: var(--color-border-primary, rgba(255, 255, 255, 0.08));
  --border-strong: rgba(255, 255, 255, 0.15);
  --hover: rgba(255, 255, 255, 0.05);

  --accent: #3b82f6;
  --accent-soft: rgba(59, 130, 246, 0.15);
  --ok: #34d399;
  --ok-soft: rgba(52, 211, 153, 0.12);
  --ok-border: rgba(52, 211, 153, 0.28);
  --warn: #fbbf24;
  --warn-soft: rgba(251, 191, 36, 0.11);
  --warn-border: rgba(251, 191, 36, 0.28);
  --crit: #f87171;
  --crit-soft: rgba(248, 113, 113, 0.12);
  --crit-border: rgba(248, 113, 113, 0.28);
}

* { box-sizing: border-box; }

html, body {
  margin: 0;
  padding: 0;
  background: var(--bg);
  color: var(--fg);
  font-family: var(--font-sans);
  font-size: 13px;
  line-height: 1.52;
  -webkit-font-smoothing: antialiased;
  text-rendering: optimizeLegibility;
}

button, input, select { font: inherit; color: inherit; }
button { cursor: pointer; }
:focus { outline: none; }
:focus-visible { outline: 2px solid var(--accent); outline-offset: 1px; }

* { scrollbar-width: thin; scrollbar-color: rgba(140, 150, 170, 0.25) transparent; }
::-webkit-scrollbar { width: 8px; height: 8px; }
::-webkit-scrollbar-thumb { background: rgba(140, 150, 170, 0.25); border-radius: 8px; }

code {
  font-family: var(--font-mono);
  font-size: 11.5px;
  padding: 1px 5px;
  border-radius: 4px;
  background: var(--surface-subtle);
  color: var(--fg-secondary);
}

.tabular { font-variant-numeric: tabular-nums; }

.icon {
  width: 15px;
  height: 15px;
  flex: none;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.6;
  stroke-linecap: round;
  stroke-linejoin: round;
}
.icon-sm { width: 13.5px; height: 13.5px; }

/* Sticky Top Header */
.topbar {
  position: sticky;
  top: 0;
  z-index: 20;
  background: var(--bg);
  border-bottom: 1px solid var(--border);
  padding: 12px 18px 0;
}
.topbar-inner { max-width: 1040px; margin: 0 auto; }
.topbar-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  min-width: 0;
}
.brand { display: flex; align-items: center; gap: 9px; min-width: 0; }
.brand-mark {
  width: 24px;
  height: 24px;
  border-radius: 6px;
  background: var(--accent-soft);
  color: var(--accent);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex: none;
}
.brand-title { font-size: 14px; font-weight: 600; white-space: nowrap; }
.status-chip {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 22px;
  padding: 0 9px;
  border-radius: 999px;
  font-size: 11.5px;
  font-weight: 500;
  border: 1px solid var(--border);
  background: var(--surface);
  white-space: nowrap;
}
.status-dot {
  width: 6.5px;
  height: 6.5px;
  border-radius: 50%;
  flex: none;
  background: var(--fg-faint);
}
.status-dot.ok { background: var(--ok); }
.status-dot.warn { background: var(--warn); }
.status-dot.crit { background: var(--crit); }
.status-dot.info { background: var(--accent); }

.topbar-actions { display: flex; align-items: center; gap: 6px; flex: none; }

.icon-btn, .ghost-btn, .action-btn, .primary-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 5px;
  border-radius: var(--r-md);
  font-size: 12px;
  font-weight: 500;
  transition: background-color 0.12s ease, border-color 0.12s ease, color 0.12s ease;
  white-space: nowrap;
}
.icon-btn { width: 28px; height: 28px; border: 1px solid transparent; background: transparent; color: var(--fg-muted); }
.icon-btn:hover { background: var(--hover); color: var(--fg); }

.ghost-btn { height: 26px; padding: 0 9px; border: 1px solid var(--border); background: transparent; color: var(--fg-muted); }
.ghost-btn:hover { background: var(--hover); color: var(--fg); border-color: var(--border-strong); }
.ghost-btn.is-on { background: var(--accent-soft); color: var(--accent); border-color: rgba(59, 130, 246, 0.35); }

.action-btn { height: 28px; padding: 0 11px; border: 1px solid var(--border-strong); background: var(--surface); color: var(--fg); }
.action-btn:hover { background: var(--surface-subtle); }

.primary-btn { height: 30px; padding: 0 13px; border: 1px solid transparent; background: var(--accent); color: #ffffff; }
.primary-btn:hover { filter: brightness(1.07); }

/* Tabs */
.tabs { display: flex; gap: 20px; margin-top: 8px; overflow-x: auto; scrollbar-width: none; }
.tabs::-webkit-scrollbar { display: none; }
.tab-btn {
  position: relative;
  flex: none;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 34px;
  padding: 0;
  border: 0;
  background: transparent;
  color: var(--fg-muted);
  font-size: 12.5px;
  font-weight: 500;
  transition: color 0.12s ease;
}
.tab-btn:hover { color: var(--fg); }
.tab-btn.active { color: var(--fg); font-weight: 600; }
.tab-btn::after {
  content: "";
  position: absolute;
  left: 0;
  right: 0;
  bottom: 0;
  height: 2px;
  border-radius: 2px 2px 0 0;
  background: transparent;
}
.tab-btn.active::after { background: var(--fg); }
.tab-count {
  font-size: 11px;
  font-weight: 500;
  font-variant-numeric: tabular-nums;
  padding: 0 6px;
  height: 17px;
  line-height: 17px;
  border-radius: 999px;
  background: var(--surface-subtle);
  color: var(--fg-muted);
}
.tab-count.warn { background: var(--warn-soft); color: var(--warn); }

/* Container */
.container {
  max-width: 1040px;
  margin: 0 auto;
  padding: 16px 18px 32px;
  display: flex;
  flex-direction: column;
  gap: 14px;
}

/* 4 Human-First Health Tiles */
.kpi-grid { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 10px; }
@media (max-width: 720px) { .kpi-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
.kpi-tile {
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: var(--r-lg);
  padding: 12px 14px;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 3px;
}
.kpi-tile.clickable { cursor: pointer; transition: border-color 0.12s ease; }
.kpi-tile.clickable:hover { border-color: var(--border-strong); }
.kpi-head { color: var(--fg-muted); font-size: 11.5px; font-weight: 500; }
.kpi-value { font-size: 18px; font-weight: 650; line-height: 1.25; font-variant-numeric: tabular-nums; }
.kpi-sub {
  font-size: 11.5px;
  color: var(--fg-muted);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.tone-ok { color: var(--ok); }
.tone-warn { color: var(--warn); }
.tone-crit { color: var(--crit); }

/* Plain-Language Degradation Risk Banner */
.callout {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 14px;
  flex-wrap: wrap;
  padding: 12px 15px;
  border-radius: var(--r-lg);
  background: var(--surface);
  border: 1px solid var(--border);
}
.callout.warn { background: var(--warn-soft); border-color: var(--warn-border); }
.callout.crit { background: var(--crit-soft); border-color: var(--crit-border); }
.callout-left { display: flex; align-items: flex-start; gap: 11px; min-width: 0; flex: 1 1 300px; }
.callout-icon { color: var(--warn); display: flex; flex: none; margin-top: 2px; }
.callout.crit .callout-icon { color: var(--crit); }
.callout-title { font-size: 13px; font-weight: 600; color: var(--fg); }
.callout-desc { font-size: 12px; color: var(--fg-secondary); margin-top: 2px; }
.callout-tech { font-size: 11px; color: var(--fg-muted); font-family: var(--font-mono); margin-top: 4px; }

/* Section Header with Technical Details Toggle */
.section-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  flex-wrap: wrap;
  margin-top: 2px;
}
.section-bar-left { display: flex; align-items: baseline; gap: 10px; flex-wrap: wrap; }
.section-heading { font-size: 12.5px; font-weight: 600; color: var(--fg); }
.section-note { font-size: 11.5px; color: var(--fg-muted); }

/* Rule Cards */
.rule-list { display: flex; flex-direction: column; gap: 9px; }
.rule-card {
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: var(--r-lg);
  padding: 14px 16px;
  display: flex;
  flex-direction: column;
  gap: 10px;
  transition: border-color 0.15s ease;
}
.rule-card.is-protect { border-color: var(--ok-border); }
.rule-card.is-off { opacity: 0.68; }
.rule-top { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; flex-wrap: wrap; }
.rule-info { display: flex; align-items: flex-start; gap: 11px; min-width: 0; flex: 1 1 280px; }
.rule-icon-box {
  width: 30px;
  height: 30px;
  border-radius: 7px;
  background: var(--surface-subtle);
  border: 1px solid var(--border);
  color: var(--fg-secondary);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex: none;
  margin-top: 1px;
}
.rule-card.is-protect .rule-icon-box { background: var(--ok-soft); border-color: var(--ok-border); color: var(--ok); }
.rule-title-row { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.rule-title { font-size: 13.5px; font-weight: 600; color: var(--fg); }
.rule-symptom-tag {
  font-size: 11px;
  color: var(--fg-muted);
  background: var(--surface-subtle);
  padding: 1px 7px;
  border-radius: 4px;
}
.rule-desc { font-size: 12.5px; color: var(--fg-secondary); margin-top: 3px; }

/* Badges */
.badge {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 20px;
  padding: 0 7px;
  border-radius: 5px;
  font-size: 11px;
  font-weight: 500;
  background: var(--surface-subtle);
  color: var(--fg-muted);
  border: 1px solid transparent;
  font-variant-numeric: tabular-nums;
}
.badge-ok { background: var(--ok-soft); color: var(--ok); border-color: var(--ok-border); }
.badge-warn { background: var(--warn-soft); color: var(--warn); border-color: var(--warn-border); }
.badge-crit { background: var(--crit-soft); color: var(--crit); border-color: var(--crit-border); }

/* Segmented Mode Control */
.segmented {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  padding: 2px;
  border-radius: var(--r-md);
  background: var(--surface-subtle);
  border: 1px solid var(--border);
  flex: none;
}
.seg-item {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 25px;
  padding: 0 10px;
  border: 0;
  border-radius: var(--r-sm);
  background: transparent;
  color: var(--fg-muted);
  font-size: 12px;
  font-weight: 500;
  transition: background-color 0.12s ease, color 0.12s ease;
}
.seg-item:hover { color: var(--fg); }
.seg-item.active { background: var(--surface); color: var(--fg); box-shadow: 0 1px 2px rgba(0, 0, 0, 0.12); }

/* Rule Footer */
.rule-footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
  padding-top: 9px;
  border-top: 1px solid var(--border);
  font-size: 12px;
}
.behavior-line { display: flex; flex-direction: column; gap: 3px; min-width: 0; flex: 1 1 280px; }
.behavior-active { color: var(--fg-secondary); display: flex; align-items: baseline; gap: 7px; }
.behavior-tag { font-size: 11.5px; font-weight: 600; color: var(--accent); flex: none; }
.rule-card.is-protect .behavior-tag { color: var(--ok); }
.rule-card.is-off .behavior-tag { color: var(--fg-muted); }
.behavior-upgrade { font-size: 11.5px; color: var(--fg-muted); }

/* Secondary Technical Basis Strip (hidden unless Technical Details toggled on) */
.tech-strip {
  font-size: 11px;
  color: var(--fg-muted);
  background: var(--surface-subtle);
  padding: 6px 10px;
  border-radius: var(--r-sm);
  font-family: var(--font-mono);
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}
.tech-label {
  font-family: var(--font-sans);
  font-weight: 600;
  color: var(--fg-secondary);
}

.inline-options { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
.opt-field { display: inline-flex; align-items: center; gap: 6px; font-size: 11.5px; color: var(--fg-muted); }

select, input[type="text"], input[type="number"] {
  height: 28px;
  padding: 0 9px;
  border-radius: var(--r-md);
  border: 1px solid var(--border-strong);
  background: var(--surface-subtle);
  color: var(--fg);
  font-size: 12px;
  max-width: 100%;
}
select:focus, input:focus { border-color: var(--accent); background: var(--surface); }

/* Panels & Collapsible Advanced Workshop */
.panel { background: var(--surface); border: 1px solid var(--border); border-radius: var(--r-lg); padding: 15px 16px; }
.panel-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; flex-wrap: wrap; margin-bottom: 12px; }
.panel-title-wrap { display: flex; align-items: center; gap: 8px; }
.panel-title { font-size: 13.5px; font-weight: 600; }
.panel-sub { font-size: 12px; color: var(--fg-muted); margin-top: 2px; }

.adv-toggle-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  cursor: pointer;
  user-select: none;
}

.template-bar { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
.template-label { font-size: 11.5px; color: var(--fg-muted); }

.form-grid { display: grid; grid-template-columns: 1.5fr 1.2fr 0.7fr 0.8fr 1fr 0.8fr; gap: 8px; }
@media (max-width: 780px) { .form-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
@media (max-width: 440px) { .form-grid { grid-template-columns: 1fr; } }
.field { display: flex; flex-direction: column; gap: 4px; min-width: 0; }
.field-label { font-size: 11px; font-weight: 500; color: var(--fg-muted); }
.field input, .field select { width: 100%; }

.form-row-bottom { display: grid; grid-template-columns: 1fr auto; gap: 8px; align-items: end; margin-top: 9px; }
@media (max-width: 640px) { .form-row-bottom { grid-template-columns: 1fr; } }
.form-btns { display: flex; gap: 8px; flex-wrap: wrap; }

.bt-result { margin-top: 12px; padding-top: 12px; border-top: 1px solid var(--border); }
.bt-summary { display: flex; align-items: center; justify-content: space-between; font-size: 12.5px; margin-bottom: 8px; }

/* Sessions Tab */
.legend-strip {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
  padding: 10px 14px;
  border-radius: var(--r-md);
  background: var(--surface);
  border: 1px solid var(--border);
  font-size: 12px;
  color: var(--fg-secondary);
}
.legend-items { display: flex; align-items: center; gap: 14px; flex-wrap: wrap; font-size: 11.5px; color: var(--fg-muted); }
.legend-item { display: inline-flex; align-items: center; gap: 6px; }
.swatch { width: 8px; height: 8px; border-radius: 2px; display: inline-block; }
.swatch.warm { background: var(--ok); }
.swatch.cold { background: var(--warn); }

.session-rows { display: flex; flex-direction: column; gap: 8px; }
.session-row {
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: var(--r-lg);
  padding: 12px 14px;
  display: flex;
  flex-direction: column;
  gap: 9px;
}
.session-row.needs-compact { border-color: var(--warn-border); }
.session-head { display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap; }
.session-ident { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; min-width: 0; }
.session-id { font-family: var(--font-mono); font-size: 12.5px; font-weight: 600; }
.session-model { font-size: 12px; color: var(--fg-muted); display: inline-flex; align-items: center; gap: 5px; }
.session-actions { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
.session-metrics { display: flex; align-items: center; gap: 14px; flex-wrap: wrap; }
.bar-track { flex: 1 1 160px; height: 6px; border-radius: 999px; background: var(--surface-subtle); overflow: hidden; display: flex; }
.bar-warm { background: var(--ok); height: 100%; }
.bar-cold { background: var(--warn); height: 100%; }
.metric-readouts { display: flex; align-items: center; gap: 12px; font-size: 11.5px; color: var(--fg-muted); font-variant-numeric: tabular-nums; flex-wrap: wrap; }
.metric-readouts b { color: var(--fg-secondary); font-weight: 600; }

.spark { display: inline-flex; align-items: flex-end; gap: 2px; height: 18px; padding: 2px 4px; border-radius: 4px; background: var(--surface-subtle); }
.spark-col { width: 3.5px; border-radius: 1.5px; }
.spark-ok { background: var(--accent); }
.spark-low { background: var(--warn); }
.spark-zero { background: var(--crit); }

/* Charts & Tables */
.chart-legend { display: flex; align-items: center; gap: 14px; font-size: 11.5px; color: var(--fg-muted); }
.line-swatch { width: 16px; height: 2px; background: var(--accent); display: inline-block; vertical-align: middle; margin-right: 5px; }
.line-swatch.dashed { background: transparent; border-top: 2px dashed var(--warn); }
.trend-svg { width: 100%; height: auto; display: block; margin-top: 4px; }
.svg-grid { stroke: var(--border); stroke-width: 1; }
.svg-axis { fill: var(--fg-muted); font-size: 11px; font-variant-numeric: tabular-nums; }
.svg-line-primary { stroke: var(--accent); stroke-width: 2; }
.svg-line-secondary { stroke: var(--warn); stroke-width: 1.5; stroke-dasharray: 4 3; }

.table-wrap { width: 100%; overflow-x: auto; }
.data-table { width: 100%; min-width: 520px; border-collapse: collapse; font-size: 12px; font-variant-numeric: tabular-nums; }
.data-table th { text-align: left; padding: 8px 10px; font-size: 11px; font-weight: 600; color: var(--fg-muted); border-bottom: 1px solid var(--border-strong); }
.data-table td { padding: 9px 10px; border-bottom: 1px solid var(--border); vertical-align: middle; }
.data-table tr:last-child td { border-bottom: 0; }
.data-table tr.is-mismatch td { background: var(--warn-soft); }

/* Activity Log */
.activity-list { display: flex; flex-direction: column; }
.activity-row { display: flex; flex-direction: column; gap: 4px; padding: 10px 4px; border-bottom: 1px solid var(--border); }
.activity-row:last-child { border-bottom: 0; }
.activity-top { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.activity-title { font-size: 12.5px; font-weight: 500; color: var(--fg); }
.activity-time { margin-left: auto; font-size: 11.5px; color: var(--fg-muted); font-variant-numeric: tabular-nums; }
.activity-meta { font-size: 11.5px; color: var(--fg-muted); word-break: break-all; }

.empty-state { padding: 36px 20px; text-align: center; color: var(--fg-muted); font-size: 12.5px; }

#toast-root { position: fixed; bottom: 16px; right: 18px; z-index: 999; pointer-events: none; }
.toast {
  background: var(--fg);
  color: var(--bg);
  padding: 8px 13px;
  border-radius: var(--r-md);
  font-size: 12px;
  font-weight: 500;
  box-shadow: 0 6px 20px rgba(0, 0, 0, 0.25);
}
`;

const result = await Bun.build({
  entrypoints: [path.join(uiDir, 'src/main.ts')],
  minify: true,
  target: 'browser',
});

if (!result.success) {
  console.error(result.logs);
  process.exit(1);
}

const jsCode = await result.outputs[0].text();
const safeJs = jsCode.replace(/<\/script>/gi, '<\\/script>');

const html = `<!doctype html>
<html lang="zh-CN" data-theme="dark">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Model Watchdog</title>
  <style>${css}</style>
</head>
<body>
  <div id="toast-root"></div>
  <div id="app"></div>
  <script type="module">${safeJs}</script>
</body>
</html>
`;

const outDir = path.join(uiDir, '../cmd/watchdog/ui_dist');
fs.mkdirSync(outDir, { recursive: true });
const outFile = path.join(outDir, 'app.html');
fs.writeFileSync(outFile, html, 'utf-8');
console.log(`Built single-file MCP App HTML: ${outFile} (${(html.length / 1024).toFixed(1)} KiB)`);
