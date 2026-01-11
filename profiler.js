import "dotenv/config";
import { ethers } from "ethers";
import fs from "fs";

const ROLLUP   = "0x603bb2c05d474794ea97805e8de69bccfb3bca12";
const REWARDER = "0x7c9a7130379f1b5dd6e7a53af84fc0fe32267b65";

const WS_RPC = process.env.WS_RPC;
if (!WS_RPC) { console.error("Missing WS_RPC in .env"); process.exit(1); }

const rollupAbi = [
  "function getGenesisTime() view returns (uint256)",
  "function getSlotDuration() view returns (uint256)",
  "function getEpochDuration() view returns (uint256)"
];

const FLUSH_SEL_0 = ethers.id("flushEntryQueue()").slice(0, 10);
const FLUSH_SEL_1 = ethers.id("flushEntryQueue(uint256)").slice(0, 10);

const provider = new ethers.WebSocketProvider(WS_RPC);
const rollup = new ethers.Contract(ROLLUP, rollupAbi, provider);

const OUT = "aztec_epoch_profile.csv";

function isoMs() { return new Date().toISOString(); }

function ensureHeader() {
  if (!fs.existsSync(OUT)) {
    fs.writeFileSync(
      OUT,
      "local_iso_ms,block_number,block_timestamp_s,epoch,event,tx_hash,tx_from,tx_to,tx_selector\n"
    );
  }
}

function appendRow(a) {
  fs.appendFileSync(OUT, a.join(",") + "\n");
}

let genesisTime=0, slotDuration=0, epochSlots=0, epochSeconds=0;
let lastEpoch=null;
const firstFlushByEpoch = new Map();

function epochFromTs(ts){
  if (ts < genesisTime) return 0;
  return Math.floor((ts - genesisTime) / epochSeconds);
}

async function getBlockWithTxs(bn){
  const hex = ethers.toBeHex(bn);
  return await provider.send("eth_getBlockByNumber", [hex, true]);
}

async function main(){
  ensureHeader();

  genesisTime = Number(await rollup.getGenesisTime());
  slotDuration = Number(await rollup.getSlotDuration());
  epochSlots = Number(await rollup.getEpochDuration()); // slots per epoch
  epochSeconds = slotDuration * epochSlots;             // seconds per epoch

  console.log("✅ PROFILER STARTED");
  console.log("genesisTime:", genesisTime);
  console.log("slotDuration(s):", slotDuration);
  console.log("epochSlots:", epochSlots);
  console.log("epochSeconds:", epochSeconds);
  console.log("Rollup:", ROLLUP);
  console.log("Rewarder:", REWARDER);
  console.log("Logging:", OUT);

  provider.on("block", async (bn) => {
    const local = isoMs();
    try {
      const block = await getBlockWithTxs(bn);
      const ts = Number(block.timestamp);
      const epoch = epochFromTs(ts);

      // epoch start marker: first block we see in that epoch
      if (lastEpoch === null) {
        lastEpoch = epoch;
        appendRow([local,bn,ts,epoch,"epoch_start(first_seen)","","","",""]);
      } else if (epoch !== lastEpoch) {
        lastEpoch = epoch;
        appendRow([local,bn,ts,epoch,"epoch_start","","","",""]);
      }

      // first flush tx per epoch
      const txs = block.transactions || [];
      for (const tx of txs) {
        if (!tx || !tx.to) continue;
        if (String(tx.to).toLowerCase() !== REWARDER.toLowerCase()) continue;

        const data = tx.input || tx.data || "0x";
        const sel = data.slice(0, 10);
        if (sel !== FLUSH_SEL_0 && sel !== FLUSH_SEL_1) continue;

        if (!firstFlushByEpoch.has(epoch)) {
          firstFlushByEpoch.set(epoch, tx.hash);
          appendRow([local,bn,ts,epoch,"first_flush_seen",tx.hash,tx.from,tx.to,sel]);
        }
      }
    } catch (e) {
      // keep running even on errors
      console.error("profiler error:", e?.message || e);
    }
  });
}

main();
