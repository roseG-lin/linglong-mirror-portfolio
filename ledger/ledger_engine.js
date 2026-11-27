/* 客户现场问题闭环台账 · 浏览器引擎 v2.0
 * 与 Python 处理链（ledger_pipeline.py）同规则移植——由 tests/parity_node.mjs 黄金对拍锁行为：
 * 6 份样例（含未特调/矛盾/乱码防御）逐条目与 Python 输出全字段一致才允许发布。
 * 纪律：页面不另写第二套逻辑——所有台账/预警/周报数字均出自本引擎聚合函数。 */
"use strict";

const MODULE_LEXICON = [
  ["账号权限", ["账号", "登录", "权限", "授权", "License", "license"]],
  ["真机部署", ["真机", "部署", "下发", "固件", "串口", "联调"]],
  ["仿真训练", ["仿真", "训练", "MuJoCo", "物理", "碰撞", "强化学习"]],
  ["动作创作", ["动作创作", "动作编辑", "动作库", "导出动作", "动作数据", "动作导出"]],
  ["机型适配", ["机型适配", "URDF", "关节", "构型", "适配评估"]],
  ["数据管理", ["数据采集", "重定向", "数据上传", "数据同步", "数据导出", "数据工厂"]],
];
const SEV_HIGH = ["崩溃", "卡死", "无法启动", "全部", "阻塞", "失控", "紧急", "摔", "进不去"];
const SEV_MID = ["报错", "失败", "异常", "延迟", "超时", "丢失", "卡", "没反应", "无反应", "出错", "跑不起来", "连不上", "打不开"];
const SEV_LOW = ["请问", "怎么", "咨询", "询问", "希望", "建议", "需求", "支不支持", "什么时候"];
const RESPONDED = ["已回复", "已联系", "工程师已", "远程查看", "正在处理", "已排期", "已安排", "回复了", "给了排查"];
const RESOLVED = ["已解决", "已修复", "恢复了", "正常了", "搞定", "已恢复正常", "放出来了"];
const STILL_BAD = ["还是", "仍然", "仍出现", "又出现", "没好", "未解决", "依旧", "没用", "还是有"];
const PROMISE = ["承诺", "答应", "预计", "本周内", "明天", "今天下午", "今天内"];
const CJK3 = /[\u4e00-\u9fff]{3}/;

const has = (clue, words) => words.some((w) => clue.includes(w));
const normD = (s) => s.replace(/[\s，。,.、；;：:！!？?（）()【】\[\]]+/g, "");
const normG = (s) => s.replace(/[\s，。,.、；;：:！!？?（）()【】\[\]/\-—*·•]+/g, "");

function isSubseq(needle, hay) {
  let i = 0;
  for (const c of hay) {
    if (i < needle.length && c === needle[i]) i++;
  }
  return i >= needle.length;
}

function splitEvents(text) {
  const events = [];
  let cur = [];
  for (const line of text.split(/\r\n|\r|\n/)) {
    const s = line.trim();
    if (!s || s.includes("模拟样例") || s.includes("非真实数据")) continue;
    const boundary = /^\d{1,2}[:：]\d{2}/.test(s) || ["-", "*", "·", "•"].some((m) => s.startsWith(m)) || /^\d+[.、)]/.test(s);
    if (boundary && cur.length) { events.push(cur); cur = [s]; }
    else if (boundary) { cur = [s]; }
    else cur.push(s);
  }
  if (cur.length) events.push(cur);
  return events;
}

function fileDate(text) {
  let m = text.match(/日期[:：]\s*(20\d{2})[-/.](\d{1,2})[-/.](\d{1,2})/);
  if (!m) m = text.match(/(20\d{2})[-/.](\d{1,2})[-/.](\d{1,2})/);
  if (!m) return null;
  const d = new Date(+m[1], +m[2] - 1, +m[3]);
  return isNaN(d) ? null : d;
}

function eventTime(clue, base) {
  const m = clue.match(/(\d{1,2})[:：](\d{2})/);
  if (!m || !base) return null;
  return new Date(base.getFullYear(), base.getMonth(), base.getDate(),
    Math.min(+m[1], 23), Math.min(+m[2], 59));
}

function cleanDesc(lines) {
  const junk = ["客户：", "客户:", "日期：", "日期:"];
  const buf = [];
  for (const l of lines) {
    let s = l.trim();
    if (junk.some((j) => s.startsWith(j))) continue;
    s = s.replace(/^[-*·•\s]+/, "").replace(/^\d{1,2}[:：]\d{2}\s*/, "").replace(/^\d+[.、)]\s*/, "");
    if (s) buf.push(s.replace(/^[:：\s]+|[:：\s]+$/g, ""));
  }
  return buf.join("；").slice(0, 80);
}

function moduleOf(clue) {
  let best = "其他", bestHits = 0;
  for (const [name, words] of MODULE_LEXICON) {
    let hits = words.filter((w) => clue.includes(w)).length;
    if (clue.includes(name + "：") || clue.includes(name + ":")) hits += 2;
    if (hits > bestHits) { best = name; bestHits = hits; }
  }
  return best;
}

function severityOf(clue) {
  if (has(clue, SEV_HIGH)) return "高";
  if (has(clue, SEV_MID)) return "中";
  if (has(clue, SEV_LOW)) return "低";
  return "中";
}

function extract(text, sourceFile) {
  const base = fileDate(text);
  const out = [];
  for (const lines of splitEvents(text)) {
    const clue = lines.join("");
    if (!CJK3.test(clue)) continue;
    const quote = lines.map((l) => l.trim()).filter(Boolean).join(" / ").slice(0, 70);
    const evTime = eventTime(clue, base);
    const symptom = has(clue, SEV_HIGH) || has(clue, SEV_MID);
    let kind = "problem";
    if (!symptom && has(clue, STILL_BAD)) kind = "bad_again";
    else if (!symptom && has(clue, RESOLVED)) kind = "resolve";
    else if (!symptom && has(clue, RESPONDED)) kind = "resp";
    const desc = cleanDesc(lines);
    if (!desc) continue;
    const promise = PROMISE.find((w) => clue.includes(w)) || null;
    out.push({
      kind, desc, module: moduleOf(clue),
      severity: severityOf(clue),
      sevDefault: !has(clue, SEV_HIGH) && !has(clue, SEV_MID) && !has(clue, SEV_LOW),
      t0: kind === "problem" ? evTime : null,
      evTime,
      promise, sourceFile, sourceQuote: quote,
    });
  }
  return out;
}

function fmtDT(d) {
  if (!d) return null;
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

function fmtHM(d) {
  if (!d) return null;
  const p = (n) => String(n).padStart(2, "0");
  return `${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

function assemble(events, customer, gate) {
  const items = [];
  for (const ev of events) {
    if (ev.kind === "problem") {
      const it = {
        customer, t0: ev.t0, desc: ev.desc, module: ev.module,
        severity: ev.severity, t1: null, t2: null,
        sourceFile: ev.sourceFile, sourceQuote: ev.sourceQuote,
        pending: false, note: "", mergedCount: 1,
      };
      if (ev.t0 === null) { it.pending = true; it.note = "缺时间待确认"; }
      if (ev.sevDefault) it.note = (it.note ? it.note + "；" : "") + "默认定级";
      if (ev.promise) it.note = (it.note ? it.note + "；" : "") + `客户催办线索[${ev.promise}]`;
      items.push(it);
    } else {
      if (!items.length) { gate.orphans.push(ev.kind + ":" + ev.desc.slice(0, 20)); continue; }
      let it = items[items.length - 1];
      if (ev.module !== "其他") {
        for (let k = items.length - 1; k >= 0; k--) {
          if (items[k].module === ev.module) { it = items[k]; break; }
        }
      }
      const tm = ev.evTime;
      if (ev.kind === "resp") {
        if (tm && it.t0 && tm >= it.t0 && !it.t1) it.t1 = tm;
        else it.note = (it.note ? it.note + "；" : "") + "有响应线索（时刻缺，未计响应时长）";
      } else if (ev.kind === "resolve") {
        if (tm && it.t0 && tm >= it.t0) it.t2 = tm;
        else it.note = (it.note ? it.note + "；" : "") + "有已恢复线索（时刻缺）";
      } else { // bad_again
        if (it.t2) {
          it.t2 = null;
          it.note = (it.note ? it.note + "；" : "") + "状态矛盾待人工确认（解决后仍有问题）";
          it.pending = true;
        } else {
          it.note = (it.note ? it.note + "；" : "") + "后续记录仍有问题";
        }
      }
    }
  }
  return items;
}

function dedup(items, gate) {
  const merged = new Map();
  const order = [];
  for (const it of items) {
    const key = it.customer + "|" + it.module + "|" + normD(it.desc).slice(0, 10);
    if (!merged.has(key)) { merged.set(key, it); order.push(key); }
    else {
      const base = merged.get(key);
      base.mergedCount += 1;
      if (it.t0 && (!base.t0 || it.t0 < base.t0)) base.t0 = it.t0;
      if (it.t1 && (!base.t1 || it.t1 < base.t1)) base.t1 = it.t1;
      if (it.t2 && (!base.t2 || it.t2 > base.t2)) base.t2 = it.t2;
      base.pending = base.pending || it.pending;
      const segs = (base.note + "；" + it.note).split("；").filter(Boolean);
      base.note = [...new Set(segs)].join("；");
      base.note = (base.note ? base.note + "；" : "") + `合并自${base.mergedCount}条记录`;
    }
  }
  return order.map((k) => merged.get(k));
}

function statusOf(it) {
  if (it.t0 === null) return "待人工确认";
  if (it.t2) return "已闭环";
  if (it.t1) return "跟进中";
  return "未响应";
}

function markTimeout(items, asOf, slaHours) {
  for (const it of items) {
    if (!it.t0) continue;
    const elapsedH = (asOf - it.t0) / 3600000;
    if (it.t1) {
      if ((it.t1 - it.t0) / 3600000 > slaHours)
        it.note = (it.note ? it.note + "；" : "") + `首响超时（SLA${slaHours}h）`;
    } else if (!it.t2 && elapsedH > slaHours) {
      it.note = (it.note ? it.note + "；" : "") + `响应超时（超SLA${slaHours}h）`;
    }
  }
}

function gateCheck(items, gate) {
  const ok = [];
  for (const it of items) {
    if (!it.sourceFile || !it.sourceQuote) {
      gate.rejected.push([it.desc.slice(0, 30) || "?", "无源引用", it.sourceFile]); continue;
    }
    if (!isSubseq(normG(it.desc).slice(0, 20), normG(it.sourceQuote))) {
      gate.rejected.push([it.desc.slice(0, 30), "描述对不回原文", it.sourceFile]); continue;
    }
    ok.push(it);
  }
  return ok;
}

function aggregate(items) {
  const byCust = new Map();
  for (const it of items) {
    if (!byCust.has(it.customer)) byCust.set(it.customer, []);
    byCust.get(it.customer).push(it);
  }
  const stats = {};
  for (const [cust, its] of byCust) {
    const closed = its.filter((i) => statusOf(i) === "已闭环").length;
    const resp = its.filter((i) => i.t1 && i.t0)
      .map((i) => (i.t1 - i.t0) / 60000).sort((a, b) => a - b);
    stats[cust] = {
      total: its.length, closed,
      closed_rate: its.length ? Math.round((closed / its.length) * 100) + "%" : "—",
      median_resp_min: resp.length ? String(Math.round(resp[Math.floor(resp.length / 2)])) : "缺记录",
      pending: its.filter((i) => i.pending).length,
    };
  }
  return stats;
}

function runPipelineFiles(files, asOf, slaHours) {
  asOf = asOf || new Date();
  slaHours = slaHours === undefined ? 1 : slaHours;
  const gate = { rejected: [], contradictions: [], orphans: [] };
  let allItems = [];
  const fileEvents = [];
  for (const f of files) {
    const events = extract(f.text, f.file);
    fileEvents.push(...events);
    allItems.push(...dedup(assemble(events, null, gate), gate));
  }
  // assemble 时客户名在 Python 侧按文件头解析后传入；这里为保持同构，按事件重跑客户归属
  allItems = [];
  for (const f of files) {
    const header = f.text.match(/^\s*客户[:：]\s*(.+?)\s*$/m);
    const customer = header ? header[1].trim() : "未知客户(待补)";
    const events = extract(f.text, f.file);
    fileEvents.length = 0; // 占位
  }
  // 上面两段合并为正式实现：
  allItems = [];
  for (const f of files) {
    const header = f.text.match(/^\s*客户[:：]\s*(.+?)\s*$/m);
    const customer = header ? header[1].trim() : "未知客户(待补)";
    const events = extract(f.text, f.file);
    for (const ev of events) fileEvents.push(ev);
    allItems.push(...dedup(assemble(events, customer, gate), gate));
  }
  allItems.forEach((it, i) => { it.iid = "P" + String(i + 1).padStart(3, "0"); it.status = statusOf(it); });
  for (const it of allItems) {
    if (it.note.includes("状态矛盾")) { gate.contradictions.push(it.iid); it.pending = true; }
  }
  markTimeout(allItems, asOf, slaHours);
  const items = gateCheck(allItems, gate);
  const eventCounts = { problem: 0, resp: 0, resolve: 0, bad_again: 0 };
  for (const ev of fileEvents) eventCounts[ev.kind]++;
  const exitCode = gate.rejected.length || gate.contradictions.length ? 2 : 0;
  return { items, gate, events: fileEvents, eventCounts, stats: aggregate(items), exitCode };
}

/* 单文件便捷入口（页面自由输入用） */
function runPipeline(text, sourceFile, asOf, slaHours) {
  return runPipelineFiles([{ text, file: sourceFile || "input.md" }], asOf, slaHours);
}

/* 供页面/对拍使用：把内部 Date 序列化成 Python 同构字符串 */
function serialize(result) {
  const items = result.items.map((it) => ({
    iid: it.iid, customer: it.customer,
    t0: fmtHM(it.t0), module: it.module, severity: it.severity,
    status: statusOf(it), note: it.note, merged: it.mergedCount,
    desc: it.desc, file: it.sourceFile, quote: it.sourceQuote,
  }));
  const A = result.items;
  const alerts = {
    timeout: A.filter((i) => i.note.includes("响应超时")).map((i) => i.iid),
    first_over: A.filter((i) => i.note.includes("首响超时")).map((i) => i.iid),
    contradiction: A.filter((i) => i.note.includes("状态矛盾")).map((i) => i.iid),
    pending: A.filter((i) => i.pending && !i.note.includes("状态矛盾")).map((i) => i.iid),
  };
  return { items, alerts, weekly: result.stats, exit: result.exitCode,
           eventCounts: result.eventCounts };
}

if (typeof module !== "undefined" && module.exports) module.exports = { runPipeline, runPipelineFiles, serialize };
if (typeof window !== "undefined") window.LedgerEngine = { runPipeline, runPipelineFiles, serialize };
