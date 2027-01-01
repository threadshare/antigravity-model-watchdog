import fs from 'node:fs';
import path from 'node:path';

const uiDir = import.meta.dirname;

const css = `
:root {
  --bg-primary: var(--color-background-primary, #0f1117);
  --bg-secondary: var(--color-background-secondary, #171a23);
  --bg-tertiary: var(--color-background-tertiary, #202432);
  --txt-primary: var(--color-text-primary, #eceff6);
  --txt-secondary: var(--color-text-secondary, #9da5b8);
  --border-primary: var(--color-border-primary, rgba(140, 152, 180, 0.24));
  --accent: #3b82f6;
  --ok: var(--color-text-success, #22c55e);
  --warn: var(--color-text-warning, #f59e0b);
  --crit: var(--color-text-danger, #ef4444);
  --pill-ok-fg: var(--color-text-success, #16a34a);
  --pill-warn-fg: var(--color-text-warning, #d97706);
  --pill-crit-fg: var(--color-text-danger, #dc2626);
  --seg-mon-fg: var(--color-text-info, #2563eb);
  font-family: var(--font-sans, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif);
}
[data-theme="dark"] {
  --pill-ok-fg: #4ade80;
  --pill-warn-fg: #fbbf24;
  --pill-crit-fg: #f87171;
  --seg-mon-fg: #7cb0ff;
}
* { box-sizing: border-box; }
html, body {
  margin: 0;
  padding: 0;
  overflow-y: auto;
  background: var(--bg-primary);
  color: var(--txt-primary);
  font-size: 13px;
  line-height: 1.5;
}
body { padding: 14px 16px 28px; }
code {
  font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
  font-size: 11.5px;
  padding: 1px 5px;
  border-radius: 4px;
  background: var(--bg-tertiary);
}
.shell { max-width: 1080px; margin: 0 auto; display: flex; flex-direction: column; gap: 12px; }
.loading-wrap, .empty-box {
  padding: 32px; text-align: center; color: var(--txt-secondary);
  background: var(--bg-secondary); border: 1px solid var(--border-primary); border-radius: 10px;
}
#toast-root { position: fixed; top: 12px; right: 16px; z-index: 999; pointer-events: none; }
.toast {
  background: #1e293b; color: #f8fafc; border: 1px solid rgba(59,130,246,0.55);
  padding: 8px 14px; border-radius: 8px; font-size: 12.5px; box-shadow: 0 6px 20px rgba(0,0,0,0.3);
}
.hero {
  display: flex; justify-content: space-between; align-items: center; gap: 12px; flex-wrap: wrap;
  padding: 14px 16px; border-radius: 12px; background: var(--bg-secondary); border: 1px solid var(--border-primary);
}
.hero-ok { border-left: 4px solid var(--ok); }
.hero-warn { border-left: 4px solid var(--warn); }
.hero-crit { border-left: 4px solid var(--crit); }
.hero-title { font-size: 15px; font-weight: 650; }
.hero-sub { font-size: 12.5px; color: var(--txt-secondary); margin-top: 2px; }
.hero-actions { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.cache-tag {
  font-size: 11.5px; color: var(--txt-secondary); background: var(--bg-tertiary);
  padding: 4px 9px; border-radius: 999px; border: 1px solid var(--border-primary);
}
.kpi-row { display: grid; grid-template-columns: repeat(auto-fit, minmax(145px, 1fr)); gap: 10px; }
.kpi-card {
  background: var(--bg-secondary); border: 1px solid var(--border-primary);
  border-radius: 10px; padding: 11px 13px; min-width: 0;
}
.kpi-label { font-size: 11.5px; color: var(--txt-secondary); }
.kpi-val { font-size: 19px; font-weight: 700; margin: 3px 0 2px; }
.kpi-mono { font-size: 15px; }
.kpi-foot { font-size: 11.5px; color: var(--txt-secondary); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.txt-ok { color: var(--pill-ok-fg); }
.txt-warn { color: var(--pill-warn-fg); }
.txt-danger { color: var(--pill-crit-fg); }
.muted { color: var(--txt-secondary); font-size: 12px; }

.tabs { display: flex; gap: 6px; flex-wrap: wrap; border-bottom: 1px solid var(--border-primary); padding-bottom: 8px; }
.tab-btn {
  background: transparent; color: var(--txt-secondary); border: 1px solid transparent;
  padding: 7px 11px; border-radius: 8px; cursor: pointer; font-size: 12.5px; font-weight: 550;
  display: inline-flex; align-items: center; gap: 6px;
}
.tab-btn:hover { background: var(--bg-secondary); color: var(--txt-primary); }
.tab-btn.active {
  background: var(--bg-secondary); color: var(--txt-primary);
  border-color: var(--accent); box-shadow: 0 0 0 1px rgba(59,130,246,0.2);
}
.tab-pill {
  font-size: 11px; padding: 1px 7px; border-radius: 999px;
  background: var(--bg-tertiary); color: var(--txt-secondary);
}
.info-strip, .coexist-banner {
  padding: 10px 13px; border-radius: 9px; font-size: 12.5px;
  background: var(--bg-secondary); border: 1px solid var(--border-primary);
}
.coexist-banner { border-color: rgba(245, 158, 11, 0.45); margin-top: 8px; }

.cards-grid { display: flex; flex-direction: column; gap: 10px; margin-top: 10px; }
.mod-card {
  background: var(--bg-secondary); border: 1px solid var(--border-primary);
  border-radius: 11px; padding: 13px 15px; display: flex; flex-direction: column; gap: 9px;
}
.mod-card.card-armed { border-color: rgba(34, 197, 94, 0.5); }
.mod-head { display: flex; justify-content: space-between; align-items: flex-start; gap: 10px; flex-wrap: wrap; }
.mod-title { font-size: 14px; font-weight: 650; display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.mod-sub { font-size: 12px; color: var(--txt-secondary); margin-top: 2px; }
.badge-count {
  font-size: 11px; font-weight: 500; padding: 1px 8px; border-radius: 999px;
  background: var(--bg-tertiary); color: var(--txt-secondary);
}
.seg-group {
  display: inline-flex; background: var(--bg-tertiary); padding: 3px;
  border-radius: 8px; border: 1px solid var(--border-primary); flex-shrink: 0;
}
.seg-btn {
  border: none; background: transparent; color: var(--txt-secondary);
  padding: 5px 9px; border-radius: 6px; font-size: 12px; cursor: pointer; font-weight: 550;
}
.seg-btn.active.is-off { background: rgba(148,163,184,0.22); color: var(--txt-primary); }
.seg-btn.active.is-monitor { background: rgba(59,130,246,0.18); color: var(--seg-mon-fg); }
.seg-btn.active.is-protect { background: rgba(34,197,94,0.20); color: var(--pill-ok-fg); }

.mod-controls { display: flex; gap: 12px; flex-wrap: wrap; align-items: center; font-size: 12px; }
.mod-explain {
  font-size: 12px; color: var(--txt-secondary); background: var(--bg-tertiary);
  padding: 8px 11px; border-radius: 8px; display: flex; flex-direction: column; gap: 3px;
}
.pill {
  display: inline-block; font-size: 11px; padding: 2px 8px; border-radius: 999px;
  background: var(--bg-tertiary); border: 1px solid var(--border-primary);
}
.pill-ok { color: var(--pill-ok-fg); border-color: rgba(34,197,94,0.4); background: rgba(34,197,94,0.12); }
.pill-warn { color: var(--pill-warn-fg); border-color: rgba(245,158,11,0.45); background: rgba(245,158,11,0.12); }
.pill-crit { color: var(--pill-crit-fg); border-color: rgba(239,68,68,0.45); background: rgba(239,68,68,0.12); }

select, input[type="text"], input[type="number"] {
  background: var(--bg-tertiary); color: var(--txt-primary); border: 1px solid var(--border-primary);
  border-radius: 6px; padding: 5px 8px; font-size: 12px; max-width: 100%;
}
.btn-primary, .btn-secondary, .btn-ghost {
  border-radius: 7px; padding: 6px 11px; font-size: 12px; cursor: pointer; font-weight: 550;
}
.btn-primary { background: var(--accent); color: #fff; border: none; }
.btn-secondary { background: var(--bg-tertiary); color: var(--txt-primary); border: 1px solid var(--border-primary); }
.btn-ghost { background: transparent; color: var(--txt-secondary); border: 1px solid var(--border-primary); padding: 4px 8px; font-size: 11.5px; }
.btn-ghost:hover, .btn-secondary:hover { border-color: var(--accent); color: var(--txt-primary); }

.section-box {
  margin-top: 12px; background: var(--bg-secondary); border: 1px solid var(--border-primary);
  border-radius: 11px; padding: 14px 15px; min-width: 0;
}
.section-head { display: flex; justify-content: space-between; align-items: flex-start; gap: 10px; flex-wrap: wrap; margin-bottom: 10px; }
.section-title { font-size: 14px; font-weight: 650; }
.section-sub { font-size: 12px; color: var(--txt-secondary); }
.preset-btns { display: flex; gap: 6px; flex-wrap: wrap; }
.rule-builder { display: grid; grid-template-columns: 1.5fr 1.2fr 0.8fr 0.8fr 1fr 0.7fr; gap: 7px; }
.rule-builder > *, .rule-builder-row2 > * { width: 100%; min-width: 0; }
.rule-builder-row2 { display: grid; grid-template-columns: 1fr auto auto; gap: 7px; margin-top: 7px; }
@media (max-width: 720px) {
  .rule-builder { grid-template-columns: 1fr 1fr; }
  .rule-builder-row2 { grid-template-columns: 1fr; }
}
@media (max-width: 440px) {
  .rule-builder { grid-template-columns: 1fr; }
}
.backtest-box {
  margin-top: 10px; padding: 10px 12px; border-radius: 8px;
  background: var(--bg-tertiary); border: 1px solid var(--border-primary);
}
.bt-samples { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 7px; }
.sample-chip {
  font-size: 11px; padding: 2px 8px; border-radius: 6px;
  background: var(--bg-secondary); border: 1px solid var(--border-primary);
}
.custom-list { margin-top: 10px; display: flex; flex-direction: column; gap: 6px; }
.custom-item {
  display: flex; justify-content: space-between; align-items: center; gap: 8px; flex-wrap: wrap;
  padding: 7px 10px; border-radius: 7px; background: var(--bg-tertiary);
}
.custom-actions { display: flex; gap: 6px; flex-shrink: 0; white-space: nowrap; }

.session-list { display: flex; flex-direction: column; gap: 8px; margin-top: 10px; }
.sess-card {
  background: var(--bg-secondary); border: 1px solid var(--border-primary);
  border-radius: 10px; padding: 11px 13px; display: flex; flex-direction: column; gap: 8px;
}
.sess-top { display: flex; justify-content: space-between; align-items: center; gap: 8px; flex-wrap: wrap; }
.sess-id-wrap, .sess-right { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.sess-id { font-family: ui-monospace, monospace; font-weight: 700; }
.ctx-meter-row { display: flex; align-items: center; gap: 12px; flex-wrap: wrap; }
.ctx-bar-bg {
  flex: 1; min-width: 130px; height: 9px; border-radius: 999px; overflow: hidden;
  background: var(--bg-tertiary); display: flex;
}
.ctx-bar-warm { background: var(--ok); height: 100%; }
.ctx-bar-cold { background: var(--warn); height: 100%; }
.ctx-numbers { display: flex; gap: 9px; font-size: 12px; flex-wrap: wrap; }
.spark-wrap { display: flex; align-items: center; gap: 7px; margin-left: auto; }
.spark-bars { display: inline-flex; align-items: flex-end; gap: 2px; height: 20px; padding: 2px 4px; background: var(--bg-tertiary); border-radius: 4px; }
.spark-bar { width: 4px; border-radius: 2px; display: inline-block; }
.bar-ok { background: var(--accent); }
.bar-low { background: var(--warn); }
.bar-zero { background: var(--crit); }

.trend-svg { width: 100%; height: auto; display: block; }
.svg-grid { stroke: var(--border-primary); stroke-dasharray: 3 3; stroke-width: 1; }
.svg-axis-txt { fill: var(--txt-secondary); font-size: 11px; }
.svg-line-ratio { stroke: var(--accent); stroke-width: 2.3; }
.svg-line-ttft { stroke: var(--warn); stroke-width: 1.6; stroke-dasharray: 4 3; opacity: 0.85; }
.svg-dot-ratio { fill: var(--accent); }

.table-wrap { width: 100%; overflow-x: auto; -webkit-overflow-scrolling: touch; }
.data-table { width: 100%; min-width: 500px; border-collapse: collapse; font-size: 12px; }
.data-table th, .data-table td { text-align: left; padding: 8px 9px; border-bottom: 1px solid var(--border-primary); }
.data-table th { color: var(--txt-secondary); font-weight: 600; font-size: 11.5px; }
.row-warn { background: rgba(245, 158, 11, 0.08); }

.event-list { display: flex; flex-direction: column; gap: 7px; }
.event-item { padding: 9px 11px; border-radius: 8px; background: var(--bg-tertiary); }
.event-top { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.event-time { margin-left: auto; }
.event-sub { margin-top: 4px; word-break: break-word; }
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
<html lang="zh-CN">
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
