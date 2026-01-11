import fs from "fs";
import express from "express";
import path from "path";
import { fileURLToPath } from "url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = Number(process.env.PORT || 8080);

const CSV = path.join(__dirname, "aztec_epoch_profile.csv");

function tailLines(filePath, n = 300) {
  if (!fs.existsSync(filePath)) return [];
  const data = fs.readFileSync(filePath, "utf8").trim();
  if (!data) return [];
  const lines = data.split("\n");
  return lines.slice(Math.max(1, lines.length - n)); // skip header
}

function parseRow(line) {
  const p = line.split(",");
  return {
    local_iso_ms: p[0],
    block_number: Number(p[1]),
    block_timestamp_s: Number(p[2]),
    epoch: Number(p[3]),
    event: p[4],
    tx_hash: p[5],
    tx_from: p[6],
    tx_to: p[7],
    tx_selector: p[8]
  };
}

app.get("/api/status", (req, res) => {
  const rows = tailLines(CSV, 500).map(parseRow);

  const last = rows[rows.length - 1] || null;
  const lastEpochStart = [...rows].reverse().find(r => r.event.startsWith("epoch_start")) || null;
  const lastFirstFlush = [...rows].reverse().find(r => r.event === "first_flush_seen") || null;

  // measured epoch seconds from last 3 epoch_start events (no assumptions)
  const starts = rows.filter(r => r.event.startsWith("epoch_start"));
  let measuredEpochSeconds = null;
  if (starts.length >= 4) {
    const s = starts.slice(-4).map(x => x.block_timestamp_s);
    const deltas = [s[1]-s[0], s[2]-s[1], s[3]-s[2]].filter(d => d > 0 && d < 100000);
    if (deltas.length) measuredEpochSeconds = deltas.reduce((a,b)=>a+b,0) / deltas.length;
  }

  res.json({
    ok: true,
    now_server_ms: Date.now(),
    last_row: last,
    last_epoch_start: lastEpochStart,
    last_first_flush: lastFirstFlush,
    measured_epoch_seconds: measuredEpochSeconds,
    recent: rows.slice(-80)
  });
});

app.get("/", (req, res) => {
  res.sendFile(path.join(__dirname, "web", "index.html"));
});

app.use("/web", express.static(path.join(__dirname, "web")));

app.listen(PORT, "0.0.0.0", () => {
  console.log(`Dashboard running on http://0.0.0.0:${PORT}`);
});
