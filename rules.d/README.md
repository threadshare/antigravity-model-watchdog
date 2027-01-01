# Declarative Custom Detection Rules (`rules.d/`)

Drop `*.json` files into this directory (or `$PLUGIN_DATA/rules.d/`) to register zero-recompile custom anomaly monitors. File-backed rules are loaded dynamically on every check (tagged `source: "file"`), can be paused or backtested across 30 days of local logs in the **Model Watchdog** UI, and never overwrite user-created UI rules.

Example (`neon-low-think.json`):

```json
{
  "id": "neon_low_think",
  "name": "Neon High Thinking Compression (<12%)",
  "enabled": true,
  "metric": "think_ratio_pct",
  "operator": "<",
  "threshold": 12,
  "minOutTok": 120,
  "modelFilter": "neon",
  "message": "Thinking ratio dropped below 12% on Neon; consider /compact if context exceeds 64K."
}
```
