// Wires config + knowledge base + LLM + store + channel into a DeskAgent.
import { existsSync, readFileSync } from "node:fs";
import { DeskAgent } from "./agent.js";
import { getConfig } from "./config.js";
import { loadKb } from "./kb.js";
import { makeLlm } from "./llm/index.js";
import { FileStore, MemoryStore } from "./store.js";

export function loadGroups(file) {
  return file && existsSync(file) ? JSON.parse(readFileSync(file, "utf8").replace(/^\uFEFF/, "")) : {};
}

export function createAgent({ channel, configOverrides = {}, groups, persist = true, clock, log } = {}) {
  const config = getConfig(configOverrides);
  const kb = loadKb();
  const llm = makeLlm(config.llm, kb, log || ((m) => console.error(m)));
  const store = persist ? new FileStore(config.dataDir) : new MemoryStore();
  const agent = new DeskAgent({
    config,
    kb,
    llm,
    store,
    channel,
    groups: groups || loadGroups(config.groupsFile),
    log: log || (() => {}),
    ...(clock ? { clock: clock.now, setTimer: clock.setTimer, clearTimer: clock.clearTimer } : {}),
  });
  return { agent, config, kb, llm, store };
}
