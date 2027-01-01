import fs from 'node:fs';
import path from 'node:path';

const uiDir = import.meta.dirname;

const css = `
:root {
  color-scheme: light;
  --bg: var(--color-background-primary, #f6f8fb);
  --surface: var(--color-background-secondary, #ffffff);
  --surface-subtle: var(--color-background-tertiary, #eef1f6);
  --fg: var(--color-text-primary, #161920);
  --fg-secondary: #373f4d;
  --fg-muted: var(--color-text-secondary, #626b7a);
  --fg-faint: #9098a8;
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

  --radar-ring: rgba(37, 99, 235, 0.16);
  --radar-bg: radial-gradient(circle at 50% 50%, rgba(37, 99, 235, 0.08) 0%, rgba(37, 99, 235, 0.01) 68%, transparent 72%);

  --font-sans: var(--font-sans, "Google Sans Flex", "Inter", -apple-system, BlinkMacSystemFont, "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", "Segoe UI", sans-serif);
  --font-mono: "Google Sans Code", "JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;

  --r-sm: 5px;
  --r-md: 8px;
  --r-lg: 12px;
}

[data-theme="dark"] {
  color-scheme: dark;
  --bg: var(--color-background-primary, #0b0e14);
  --surface: var(--color-background-secondary, #121620);
  --surface-subtle: var(--color-background-tertiary, #191e2c);
  --fg: var(--color-text-primary, #eef2f8);
  --fg-secondary: #c6cddc;
  --fg-muted: var(--color-text-secondary, #8992a6);
  --fg-faint: #5e677b;
  --border: var(--color-border-primary, rgba(255, 255, 255, 0.08));
  --border-strong: rgba(255, 255, 255, 0.15);
  --hover: rgba(255, 255, 255, 0.05);

  --accent: #3b82f6;
  --accent-soft: rgba(59, 130, 246, 0.15);
  --ok: #34d399;
  --ok-soft: rgba(52, 211, 153, 0.13);
  --ok-border: rgba(52, 211, 153, 0.30);
  --warn: #fbbf24;
  --warn-soft: rgba(251, 191, 36, 0.12);
  --warn-border: rgba(251, 191, 36, 0.30);
  --crit: #f87171;
  --crit-soft: rgba(248, 113, 113, 0.13);
  --crit-border: rgba(248, 113, 113, 0.30);

  --radar-ring: rgba(96, 165, 250, 0.18);
  --radar-bg: radial-gradient(circle at 50% 50%, rgba(56, 189, 248, 0.11) 0%, rgba(30, 58, 138, 0.05) 55%, transparent 72%);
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
  stroke-width: 1.65;
  stroke-linecap: round;
  stroke-linejoin: round;
}
.icon-sm { width: 13.5px; height: 13.5px; }

/* Sticky Header */
.topbar {
  position: sticky;
  top: 0;
  z-index: 20;
  background: var(--bg);
  border-bottom: 1px solid var(--border);
  padding: 12px 18px 0;
}
.topbar-inner { max-width: 1000px; margin: 0 auto; }
.topbar-row { display: flex; align-items: center; justify-content: space-between; gap: 12px; }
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
.status-dot { width: 6.5px; height: 6.5px; border-radius: 50%; flex: none; background: var(--fg-faint); }
.status-dot.ok { background: var(--ok); }
.status-dot.warn { background: var(--warn); }
.status-dot.crit { background: var(--crit); }
.status-dot.info { background: var(--accent); }

.topbar-actions { display: flex; align-items: center; gap: 6px; flex: none; }

.icon-btn, .ghost-btn, .action-btn, .primary-btn, .success-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  border-radius: var(--r-md);
  font-size: 12px;
  font-weight: 500;
  transition: all 0.14s ease;
  white-space: nowrap;
}
.icon-btn { width: 28px; height: 28px; border: 1px solid transparent; background: transparent; color: var(--fg-muted); }
.icon-btn:hover { background: var(--hover); color: var(--fg); }

.ghost-btn { height: 27px; padding: 0 10px; border: 1px solid var(--border); background: transparent; color: var(--fg-muted); }
.ghost-btn:hover { background: var(--hover); color: var(--fg); border-color: var(--border-strong); }
.ghost-btn.is-on { background: var(--accent-soft); color: var(--accent); border-color: rgba(59, 130, 246, 0.35); }

.action-btn { height: 32px; padding: 0 13px; border: 1px solid var(--border-strong); background: var(--surface-subtle); color: var(--fg); }
.action-btn:hover { border-color: var(--accent); }

.primary-btn {
  height: 34px;
  padding: 0 16px;
  border: 0;
  background: linear-gradient(135deg, #2563eb, #3b82f6);
  color: #ffffff;
  font-weight: 600;
  box-shadow: 0 4px 14px rgba(37, 99, 235, 0.28);
}
.primary-btn:hover { filter: brightness(1.08); transform: translateY(-0.5px); }

.success-btn {
  height: 34px;
  padding: 0 15px;
  border: 1px solid var(--ok-border);
  background: var(--ok-soft);
  color: var(--ok);
  font-weight: 600;
}

/* Underline Tabs */
.tabs { display: flex; gap: 22px; margin-top: 8px; overflow-x: auto; scrollbar-width: none; }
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

.container {
  max-width: 1000px;
  margin: 0 auto;
  padding: 18px 18px 34px;
  display: flex;
  flex-direction: column;
  gap: 14px;
}

/* ===================================================================== */
/* RADAR HERO STAGE (First-open experience: visual, alive, 1-click fix)  */
/* ===================================================================== */
.radar-hero {
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: 14px;
  padding: 22px 24px;
  display: grid;
  grid-template-columns: 300px minmax(0, 1fr);
  gap: 26px;
  align-items: center;
}
@media (max-width: 720px) {
  .radar-hero {
    grid-template-columns: 1fr;
    justify-items: center;
    padding: 18px 16px;
    gap: 18px;
  }
}

.radar-stage {
  position: relative;
  width: 286px;
  height: 266px;
  display: flex;
  align-items: center;
  justify-content: center;
  background: var(--radar-bg);
  border-radius: 50%;
  flex: none;
}

.radar-svg {
  width: 236px;
  height: 236px;
  overflow: visible;
}

/* Rotating Radar Sweep Beam */
@keyframes radarSpin {
  from { transform: rotate(0deg); }
  to { transform: rotate(360deg); }
}
.radar-beam {
  transform-origin: 120px 120px;
  animation: radarSpin 4.2s linear infinite;
}
.radar-hero.is-scanning .radar-beam {
  animation-duration: 1.35s;
}

/* Sequential Blip Pop-In ("哒、哒、哒、哒、哒") */
@keyframes blipAppear {
  0% { opacity: 0; transform: scale(0.2); }
  65% { opacity: 1; transform: scale(1.22); }
  100% { opacity: 1; transform: scale(1); }
}
@keyframes blipPing {
  0% { transform: scale(1); opacity: 0.65; }
  80%, 100% { transform: scale(2.7); opacity: 0; }
}

.blip-node {
  position: absolute;
  transform: translate(-50%, -50%);
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 3px 9px 3px 7px;
  border-radius: 999px;
  background: var(--surface);
  border: 1px solid var(--border-strong);
  box-shadow: 0 4px 12px rgba(0, 0, 0, 0.22);
  font-size: 11.5px;
  font-weight: 550;
  color: var(--fg);
  cursor: pointer;
  white-space: nowrap;
  opacity: 0;
  animation: blipAppear 0.36s cubic-bezier(0.22, 1, 0.36, 1) forwards;
  transition: border-color 0.14s ease, transform 0.14s ease;
}
.blip-node:hover {
  border-color: var(--accent);
}
.blip-node.tone-warn {
  border-color: var(--warn-border);
  background: var(--surface);
}
.blip-node.tone-crit {
  border-color: var(--crit-border);
}
.blip-node.tone-ok {
  border-color: var(--ok-border);
}

.blip-dot {
  position: relative;
  width: 8px;
  height: 8px;
  border-radius: 50%;
  flex: none;
}
.blip-dot.ok { background: var(--ok); }
.blip-dot.warn { background: var(--warn); }
.blip-dot.crit { background: var(--crit); }

.blip-dot.warn::after, .blip-dot.crit::after {
  content: "";
  position: absolute;
  inset: 0;
  border-radius: 50%;
  background: inherit;
  animation: blipPing 2s cubic-bezier(0.22, 1, 0.36, 1) infinite;
}

/* Center Core Emblem inside Radar */
.radar-core-btn {
  position: absolute;
  left: 50%;
  top: 50%;
  transform: translate(-50%, -50%);
  width: 54px;
  height: 54px;
  border-radius: 50%;
  background: var(--surface);
  border: 1.5px solid var(--border-strong);
  box-shadow: 0 0 24px rgba(59, 130, 246, 0.18);
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  color: var(--accent);
  cursor: pointer;
  transition: border-color 0.15s ease, transform 0.15s ease;
}
.radar-core-btn:hover {
  border-color: var(--accent);
  transform: translate(-50%, -50%) scale(1.05);
}
.radar-core-txt {
  font-size: 9.5px;
  font-weight: 600;
  color: var(--fg-muted);
  margin-top: 1px;
}

/* Right Side of Radar Hero: Plain Verdict & 1-Click Actions */
.radar-summary {
  display: flex;
  flex-direction: column;
  gap: 14px;
  min-width: 0;
  width: 100%;
}
.verdict-kicker {
  font-size: 11.5px;
  font-weight: 600;
  color: var(--fg-muted);
  display: flex;
  align-items: center;
  gap: 8px;
}
.verdict-title {
  font-size: 20px;
  font-weight: 700;
  letter-spacing: -0.02em;
  line-height: 1.3;
  margin-top: 2px;
}
.verdict-sub {
  font-size: 12.5px;
  color: var(--fg-muted);
  margin-top: 3px;
}

/* Concise Finding Rows inside Radar Hero */
.finding-stack {
  display: flex;
  flex-direction: column;
  gap: 7px;
}
.finding-item {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 9px 12px;
  border-radius: var(--r-md);
  background: var(--surface-subtle);
  border: 1px solid var(--border);
  cursor: pointer;
  transition: border-color 0.12s ease;
}
.finding-item:hover { border-color: var(--border-strong); }
.finding-item.is-warn {
  background: var(--warn-soft);
  border-color: var(--warn-border);
}
.finding-item.is-crit {
  background: var(--crit-soft);
  border-color: var(--crit-border);
}
.finding-item.is-ok {
  background: var(--ok-soft);
  border-color: var(--ok-border);
}
.finding-left {
  display: flex;
  align-items: center;
  gap: 9px;
  min-width: 0;
}
.finding-main {
  font-size: 12.5px;
  font-weight: 600;
  color: var(--fg);
}
.finding-why {
  font-size: 12px;
  color: var(--fg-secondary);
  margin-left: 4px;
}
.finding-tag {
  font-size: 11px;
  font-weight: 500;
  color: var(--fg-muted);
  white-space: nowrap;
  flex: none;
}

.cta-bar {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
  padding-top: 2px;
}
.cta-hint {
  font-size: 11.5px;
  color: var(--fg-muted);
}

/* Compact 3-Metric Strip Under Radar */
.mini-vitals {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 10px;
}
@media (max-width: 600px) {
  .mini-vitals { grid-template-columns: 1fr; }
}
.vital-card {
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: var(--r-lg);
  padding: 11px 14px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  cursor: pointer;
  transition: border-color 0.12s ease;
}
.vital-card:hover { border-color: var(--border-strong); }
.vital-label { font-size: 11.5px; color: var(--fg-muted); }
.vital-desc { font-size: 12px; font-weight: 600; color: var(--fg); margin-top: 1px; }
.vital-val { font-size: 16px; font-weight: 700; font-variant-numeric: tabular-nums; white-space: nowrap; }

.tone-ok { color: var(--ok); }
.tone-warn { color: var(--warn); }
.tone-crit { color: var(--crit); }

/* Advanced Rules & Drill-Down Views */
.section-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  flex-wrap: wrap;
}
.section-bar-left { display: flex; align-items: baseline; gap: 10px; flex-wrap: wrap; }
.section-heading { font-size: 13px; font-weight: 600; color: var(--fg); }
.section-note { font-size: 11.5px; color: var(--fg-muted); }

.rule-list { display: flex; flex-direction: column; gap: 9px; }
.rule-card {
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: var(--r-lg);
  padding: 14px 16px;
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.rule-card.is-protect { border-color: var(--ok-border); }
.rule-card.is-highlighted { box-shadow: 0 0 0 2px var(--accent); }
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
.rule-desc { font-size: 12.5px; color: var(--fg-secondary); margin-top: 3px; }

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
}
.seg-item:hover { color: var(--fg); }
.seg-item.active { background: var(--surface); color: var(--fg); box-shadow: 0 1px 2px rgba(0, 0, 0, 0.12); }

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
.behavior-line { display: flex; flex-direction: column; gap: 2px; min-width: 0; flex: 1 1 280px; }
.behavior-active { color: var(--fg-secondary); display: flex; align-items: baseline; gap: 7px; }
.behavior-tag { font-size: 11.5px; font-weight: 600; color: var(--accent); flex: none; }
.rule-card.is-protect .behavior-tag { color: var(--ok); }
.rule-card.is-off .behavior-tag { color: var(--fg-muted); }
.behavior-upgrade { font-size: 11.5px; color: var(--fg-muted); }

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
.tech-label { font-family: var(--font-sans); font-weight: 600; color: var(--fg-secondary); }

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

.panel { background: var(--surface); border: 1px solid var(--border); border-radius: var(--r-lg); padding: 15px 16px; }
.panel-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; flex-wrap: wrap; margin-bottom: 12px; }
.panel-title-wrap { display: flex; align-items: center; gap: 8px; }
.panel-title { font-size: 13.5px; font-weight: 600; }
.panel-sub { font-size: 12px; color: var(--fg-muted); margin-top: 2px; }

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

/* Sessions Cleanup */
.legend-strip {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
  padding: 11px 14px;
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
.bar-expired { background: repeating-linear-gradient(135deg, rgba(245, 158, 11, 0.78), rgba(245, 158, 11, 0.78) 6px, rgba(245, 158, 11, 0.36) 6px, rgba(245, 158, 11, 0.36) 12px); height: 100%; }
.session-topic { font-size: 12px; color: var(--fg-secondary); font-weight: 500; max-width: 280px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.guard-pill {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 34px;
  padding: 0 14px;
  border-radius: var(--r-md);
  border: 1px solid var(--ok-border);
  background: var(--ok-soft);
  color: var(--ok);
  font-size: 12px;
  font-weight: 600;
  white-space: nowrap;
}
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
