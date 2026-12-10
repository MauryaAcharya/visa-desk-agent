#!/usr/bin/env node
// Browser simulator: a WhatsApp-style group where you can type as the applicant, the
// travel agency or the visa expert, and watch the bot reply, react, stay quiet or escalate.
//   npm run web   -> http://localhost:3030
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import { join } from "node:path";
import { createAgent } from "./app.js";
import { ROOT } from "./config.js";

const PORT = Number(process.env.PORT || 3030);
const scenario = JSON.parse(readFileSync(process.argv[2] || join(ROOT, "sim", "scenarios", "schengen-business.json"), "utf8").replace(/^\uFEFF/, ""));
const clients = new Set();
const broadcast = (event) => {
  const data = `data: ${JSON.stringify(event)}\n\n`;
  for (const res of clients) res.write(data);
};

const channel = {
  n: 0,
  async sendText(groupId, text, { quotedId } = {}) {
    const id = `bot-${++this.n}`;
    broadcast({ type: "text", id, from: "bot", text, quotedId });
    return id;
  },
  async react(groupId, messageId, emoji) {
    broadcast({ type: "react", messageId, emoji });
  },
  async notifyExpert(groupId, expert, summary) {
    broadcast({ type: "expert", expert: expert.name, summary });
  },
};

let agent;
let seq = 0;
function boot() {
  const groups = { [scenario.groupId]: { expert: scenario.expert, roles: Object.fromEntries(scenario.participants.map((p) => [p.id, p.role])) } };
  ({ agent } = createAgent({
    channel,
    groups,
    persist: false,
    configOverrides: { batchWindowMs: Number(process.env.BATCH_WINDOW_MS || 5000), staffCooldownMs: Number(process.env.STAFF_COOLDOWN_MS || 60000) },
    log: (d) => {
      if (typeof d !== "string") broadcast({ type: "decision", action: d.action, reason: d.reason, provider: d.provider });
    },
  }));
}
boot();

const page = () => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Visa Desk simulator</title>
<style>
:root{--bg:#efeae2;--me:#d9fdd3;--bot:#ffffff;--ink:#111b21;--muted:#667781;--head:#008069}
*{box-sizing:border-box}body{margin:0;font:14px/1.4 system-ui,-apple-system,Segoe UI,Roboto,sans-serif;color:var(--ink);background:#d1d7db;display:flex;justify-content:center}
.app{display:grid;grid-template-columns:minmax(0,1fr) 320px;gap:0;width:100%;max-width:1200px;height:100vh}
.chat{display:flex;flex-direction:column;background:var(--bg);min-width:0}
header{background:var(--head);color:#fff;padding:10px 16px}header b{display:block}header small{opacity:.85}
#log{flex:1;overflow:auto;padding:16px 6%;display:flex;flex-direction:column;gap:6px}
.msg{max-width:75%;padding:6px 9px 8px;border-radius:8px;background:#fff;box-shadow:0 1px .5px rgba(0,0,0,.13);position:relative;white-space:pre-wrap;word-wrap:break-word}
.msg .who{font-size:12.5px;font-weight:600;margin-bottom:2px}
.msg.bot{align-self:flex-end;background:var(--me)}.msg.bot .who{color:#008069}
.role-customer .who{color:#1f7aec}.role-agency .who{color:#c4432b}.role-staff .who{color:#9c27b0}
.react{position:absolute;bottom:-12px;right:8px;background:#fff;border-radius:12px;padding:0 5px;font-size:14px;box-shadow:0 1px 2px rgba(0,0,0,.2)}
.sys{align-self:center;font-size:12px;color:var(--muted);background:#ffffffcc;padding:3px 10px;border-radius:7px;max-width:90%;text-align:center}
form{display:flex;gap:8px;padding:10px;background:#f0f2f5;align-items:center}
select,input[type=text]{font:inherit;padding:9px 10px;border-radius:8px;border:1px solid #d1d7db;background:#fff}
input[type=text]{flex:1;min-width:0}button{font:inherit;padding:9px 14px;border:0;border-radius:8px;background:var(--head);color:#fff;cursor:pointer}
button.ghost{background:#fff;color:var(--ink);border:1px solid #d1d7db}
aside{background:#fff;border-left:1px solid #d1d7db;display:flex;flex-direction:column;min-height:0}
aside h2{font-size:13px;margin:0;padding:12px 14px;border-bottom:1px solid #eee;text-transform:uppercase;letter-spacing:.04em;color:var(--muted)}
#inbox,#trace{overflow:auto;padding:10px 14px;display:flex;flex-direction:column;gap:8px}#inbox{flex:1.2}#trace{flex:1;font-size:12.5px}
.note{background:#fff8e1;border:1px solid #ffe08a;border-radius:8px;padding:8px;white-space:pre-wrap;font-size:13px}
.t{color:var(--muted)}.t b{color:var(--ink)}
@media (max-width:820px){.app{grid-template-columns:1fr}aside{display:none}}
</style></head><body><div class="app">
<section class="chat"><header><b>${scenario.subject}</b><small>${scenario.participants.map((p) => p.name).join(", ")}, ${scenario.expert.name}, Visa Desk (bot)</small></header>
<div id="log"><div class="sys">Simulator. Type as anyone in the group. The bot waits a few seconds to batch messages, stays quiet while the visa expert is active, and escalates risky questions.</div></div>
<form id="f"><select id="who">${scenario.participants.map((p) => `<option value="${p.id}">${p.name} (${p.role})</option>`).join("")}</select>
<input type="text" id="t" placeholder="Type a message… (try: is insurance mandatory?)" autocomplete="off"><button class="ghost" type="button" id="doc" title="Send a document">📎</button><button>Send</button></form></section>
<aside><h2>Expert's private inbox</h2><div id="inbox"><div class="t">Escalations land here, sent to the expert's own WhatsApp.</div></div><h2>Decision trace</h2><div id="trace"></div></aside></div>
<script>
const P=${JSON.stringify(Object.fromEntries(scenario.participants.map((p) => [p.id, p])))};
const log=document.getElementById('log'),inbox=document.getElementById('inbox'),trace=document.getElementById('trace');
const el=(tag,cls,html)=>{const e=document.createElement(tag);if(cls)e.className=cls;if(html!==undefined)e.innerHTML=html;return e};
const esc=s=>String(s).replace(/[&<>]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;'}[c])).replace(/\\*(\\S[^*]*?)\\*/g,'<b>$1</b>');
function bubble(id,name,role,text,bot){const m=el('div','msg '+(bot?'bot':'role-'+role));m.id='m-'+id;m.appendChild(el('div','who',esc(name)));m.appendChild(el('div','',esc(text)));log.appendChild(m);log.scrollTop=log.scrollHeight}
new EventSource('/api/events').onmessage=e=>{const d=JSON.parse(e.data);
 if(d.type==='user'){const p=P[d.from];bubble(d.id,p.name,p.role,d.text||('📎 '+d.file),false)}
 if(d.type==='text')bubble(d.id,'Visa Desk','bot',d.text,true);
 if(d.type==='react'){const m=document.getElementById('m-'+d.messageId);if(m){let r=m.querySelector('.react');if(!r){r=el('span','react');m.appendChild(r)}r.textContent=d.emoji}}
 if(d.type==='expert'){inbox.prepend(el('div','note','🔔 To '+esc(d.expert)+':\\n'+esc(d.summary)))}
 if(d.type==='decision'){trace.prepend(el('div','t','<b>'+d.action+'</b> · '+esc(d.provider)+'<br>'+esc(d.reason)))}
 if(d.type==='reset'){location.reload()}};
const send=(body)=>fetch('/api/message',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)});
document.getElementById('f').onsubmit=e=>{e.preventDefault();const t=document.getElementById('t');if(!t.value.trim())return;send({from:document.getElementById('who').value,text:t.value});t.value=''};
document.getElementById('doc').onclick=()=>{const name=prompt('Document name','Bank statement.pdf');if(name)send({from:document.getElementById('who').value,file:name})};
</script></body></html>`;

createServer(async (req, res) => {
  if (req.method === "GET" && req.url === "/") {
    res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
    return res.end(page());
  }
  if (req.method === "GET" && req.url === "/api/events") {
    res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-cache", connection: "keep-alive" });
    res.write(": ok\n\n");
    clients.add(res);
    req.on("close", () => clients.delete(res));
    return;
  }
  if (req.method === "POST" && req.url === "/api/message") {
    let raw = "";
    for await (const chunk of req) raw += chunk;
    try {
      const { from, text = "", file } = JSON.parse(raw || "{}");
      const p = scenario.participants.find((x) => x.id === from);
      if (!p) throw new Error("unknown participant");
      const id = `u${++seq}`;
      const mentions = [...String(text).matchAll(/@(\w+)/g)].map((m) => m[1].toLowerCase()).filter((x) => scenario.participants.some((q) => q.id === x));
      broadcast({ type: "user", id, from, text: String(text).slice(0, 2000), file });
      await agent.onMessage({
        id,
        groupId: scenario.groupId,
        groupSubject: scenario.subject,
        senderId: p.id,
        senderName: p.name,
        text: String(text).slice(0, 2000),
        attachments: file ? [{ name: String(file).slice(0, 120), kind: "document" }] : [],
        mentions,
      });
      res.writeHead(204);
      return res.end();
    } catch (e) {
      res.writeHead(400, { "content-type": "text/plain" });
      return res.end(e.message);
    }
  }
  res.writeHead(404);
  res.end();
}).listen(PORT, "127.0.0.1", () => console.log(`Visa Desk simulator on http://localhost:${PORT}  (brain: ${agent.llm.name})`));
