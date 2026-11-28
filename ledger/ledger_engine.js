/* 客户现场问题闭环台账 · 浏览器引擎 v3.0
 * 与 Python 处理链（ledger_pipeline.py）同规则移植——由 tests/parity_node.mjs 黄金对拍锁行为：
 * 全字段（exit / items / alerts / weekly / moduleStats / gate）一致才允许发布。
 * 纪律：页面不另写第二套逻辑——所有台账/预警/周报/模块统计均出自本引擎聚合函数。 */
"use strict";

const MODULE_LEXICON = [
  ["账号权限", ["账号", "登录", "权限", "授权", "License", "license"]],
  ["真机部署", ["真机", "部署", "下发", "固件", "串口", "联调", "标定", "驱动"]],
  ["仿真训练", ["仿真", "训练", "MuJoCo", "物理", "碰撞", "强化学习", "内存"]],
  ["动作创作", ["动作创作", "动作编辑", "动作库", "导出动作", "动作数据", "动作导出", "BVH", "丢帧", "帧率"]],
  ["机型适配", ["机型适配", "URDF", "关节", "构型", "适配评估"]],
  ["数据管理", ["数据采集", "重定向", "数据上传", "数据同步", "数据导出", "数据工厂"]],
];
const SEV_HIGH = ["崩溃", "卡死", "无法启动", "全部进不去", "全部失败", "全部崩溃", "阻塞", "失控", "紧急", "比较急", "很急", "急需", "摔倒", "跌落", "进不去", "飙升", "严重"];
const SEV_MID = ["报错", "失败", "异常", "延迟", "超时", "丢失", "丢帧", "卡顿", "卡在", "卡住", "没反应", "无反应", "出错", "跑不起来", "连不上", "打不开", "升高"];
const SEV_LOW = ["请问", "怎么", "咨询", "询问", "希望", "建议", "需求", "支不支持", "什么时候", "评估"];
const RESPONDED = ["已回复", "已经回复", "已联系", "已经联系", "工程师已", "远程查看", "正在处理", "已排期", "已安排", "已经安排", "回复了", "给了排查", "正在定位", "已重新发"];
const RESOLVED = ["已解决", "已修复", "恢复了", "正常了", "搞定", "已恢复正常", "放出来了"];
const STILL_BAD = ["还是", "仍然", "仍出现", "又出现", "没好", "未解决", "依旧", "没用", "还是有"];
const PROMISE = ["承诺", "答应", "预计", "本周内", "明天", "今天下午", "今天内", "下周"];
const STARTS_RESP = ["已回复", "已经回复", "已联系", "已经联系", "工程师已", "已安排", "已经安排", "正在排查", "正在定位", "已排期"];
const SEV_RANK = { "低": 1, "中": 2, "高": 3 };
const CJK3 = /[\u4e00-\u9fff]{3}/;

const has = (clue, words) => words.some((w) => clue.includes(w));
const normD = (s) => s.replace(/[\s，。,.、；;：:！!？?（）()【】\[\]]+/g, "");
const normG = (s) => s.replace(/[\s，。,.、；;：:！!？?（）()【】\[\]/\-—*·•]+/g, "");
const stripModPrefix = (s) => s.replace(/^(?:账号权限|真机部署|仿真训练|动作创作|机型适配|数据管理)[:：]\s*/, "");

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
  let curExplicit = false;
  const metaPrefixes = ["客户：", "客户:", "日期：", "日期:", "类型：", "类型:"];
  for (const line of text.split(/\r\n|\r|\n/)) {
    const s = line.trim();
    if (!s || s.includes("模拟样例") || s.includes("非真实数据")) continue;
    if (metaPrefixes.some((p) => s.startsWith(p))) continue;
    const boundary = /^\d{1,2}[:：]\d{2}/.test(s)
      || ["-", "*", "·", "•"].some((m) => s.startsWith(m))
      || /^\d+[.、)]/.test(s);
    if (boundary && cur.length) {
      events.push([cur, curExplicit]);
      cur = [s];
      curExplicit = true;
    } else if (boundary) {
      cur = [s];
      curExplicit = true;
    } else {
      cur.push(s);
    }
  }
  if (cur.length) events.push([cur, curExplicit]);
  return events;
}

function splitFlowChunk(lines) {
  const joined = lines.map((l) => l.trim()).filter(Boolean).join(" ");
  if (joined.length <= 36) return [lines];
  // 兼容所有浏览器/IAB：不使用 lookbehind，通过标记换行再 split
  const marked = joined
    .replace(/([。；;])/g, "$1\n")
    .replace(/([，,]\s*(?:\d{1,2}[:：]\d{2}|下午|上午|晚上|随后|另外|此外|客户还|同时))/g, "\n$1");
  const parts = marked
    .split("\n")
    .map((p) => p.replace(/^[，,；;。\s]+|[，,；;。\s]+$/g, ""))
    .filter((p) => CJK3.test(p));
  if (parts.length <= 1) return [lines];
  const merged = [];
  for (const p of parts) {
    const hasSignal = has(p, SEV_HIGH) || has(p, SEV_MID) || has(p, SEV_LOW)
      || has(p, RESPONDED) || has(p, RESOLVED) || has(p, STILL_BAD);
    if (merged.length && p.length < 10 && !hasSignal) {
      merged[merged.length - 1] = merged[merged.length - 1] + "，" + p;
    } else {
      merged.push(p);
    }
  }
  return merged.length > 1 ? merged.map((p) => [p]) : [lines];
}

function fileDate(text) {
  let m = text.match(/日期[:：]\s*(20\d{2})[-/.](\d{1,2})[-/.](\d{1,2})/);
  if (!m) m = text.match(/(20\d{2})[-/.](\d{1,2})[-/.](\d{1,2})/);
  if (!m) return null;
  const yr = +m[1], mo = +m[2], da = +m[3];
  const d = new Date(yr, mo - 1, da);
  if (isNaN(d) || d.getMonth() !== mo - 1 || d.getDate() !== da) return null;
  return d;
}

function eventTime(clue, base) {
  if (!base) return null;
  const m = clue.match(/(\d{1,2})[:：](\d{2})/);
  if (m) {
    return new Date(base.getFullYear(), base.getMonth(), base.getDate(),
      Math.min(+m[1], 23), Math.min(+m[2], 59));
  }
  const m2 = clue.match(/(上午|早上|中午|下午|晚上)?\s*(\d{1,2})\s*点\s*(半|(\d{1,2})\s*分?)?/);
  if (m2 && (m2[1] || m2[3])) {
    const period = m2[1], minPart = m2[3], minNum = m2[4];
    let hr = +m2[2];
    if ((period === "下午" || period === "晚上") && hr >= 1 && hr <= 11) hr += 12;
    else if (period === "中午" && hr >= 1 && hr <= 10) hr += 12;
    const mn = minPart === "半" ? 30 : (minNum ? +minNum : 0);
    if (hr >= 0 && hr <= 23 && mn >= 0 && mn <= 59) {
      return new Date(base.getFullYear(), base.getMonth(), base.getDate(), hr, mn);
    }
  }
  return null;
}

function cleanDesc(lines) {
  const junk = ["客户：", "客户:", "日期：", "日期:", "类型：", "类型:"];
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

function extract(text, sourceFile, gate) {
  const base = fileDate(text);
  const out = [];
  for (const [lines, isExplicit] of splitEvents(text)) {
    const clueFull = lines.join("");
    if (!CJK3.test(clueFull)) {
      const rawSample = lines.map((l) => l.trim()).filter(Boolean).join(" / ").slice(0, 40);
      const isMeta = ["客户：", "客户:", "日期：", "日期:", "类型：", "类型:"].some((k) => rawSample.startsWith(k));
      if (rawSample && !isMeta && gate) {
        gate.skipped.push(sourceFile + ":" + rawSample);
      }
      continue;
    }
    const subChunks = isExplicit ? [lines] : splitFlowChunk(lines);
    for (const subLines of subChunks) {
      const clue = subLines.join("");
      if (!CJK3.test(clue)) continue;
      const quote = subLines.map((l) => l.trim()).filter(Boolean).join(" / ").slice(0, 70);
      const evTime = eventTime(clue, base);
      const desc = cleanDesc(subLines);
      if (!desc) continue;
      const symptom = has(clue, SEV_HIGH) || has(clue, SEV_MID);
      const hasStill = has(clue, STILL_BAD);
      const hasResolve = has(clue, RESOLVED);
      const hasResp = has(clue, RESPONDED);
      const startsResp = STARTS_RESP.some((w) => desc.startsWith(w));
      const startsCust = ["客户反馈", "客户说", "上午客户", "下午客户"].some((p) => desc.startsWith(p));
      let kind = "problem";
      if (!symptom && hasStill) kind = "bad_again";
      else if (!symptom && hasResolve) kind = "resolve";
      else if (!symptom && hasResp) kind = "resp";
      else if (hasResolve && !hasStill && !startsCust) kind = "resolve";
      else if (startsResp && !hasStill) kind = "resp";
      const promise = PROMISE.find((w) => clue.includes(w)) || null;
      out.push({
        kind, desc, module: moduleOf(clue),
        severity: severityOf(clue),
        sevDefault: !has(clue, SEV_HIGH) && !has(clue, SEV_MID) && !has(clue, SEV_LOW),
        t0: kind === "problem" ? evTime : null,
        evTime,
        responded: hasResp,
        resolved: hasResolve,
        stillBad: hasStill,
        promise, sourceFile, sourceQuote: quote,
      });
    }
  }
  return out;
}

function fmtHM(d) {
  if (!d) return null;
  const p = (n) => String(n).padStart(2, "0");
  return `${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

function appendNote(it, seg) {
  if (!seg) return;
  const segs = it.note ? it.note.split("；").filter(Boolean) : [];
  if (!segs.includes(seg)) segs.push(seg);
  it.note = segs.join("；");
}

function assemble(events, customer, gate, issueType) {
  const items = [];
  for (const ev of events) {
    if (ev.kind === "problem") {
      const fullQuote = ev.sourceFile ? `${ev.sourceFile}：${ev.sourceQuote}` : ev.sourceQuote;
      const it = {
        customer, issueType: issueType || "客户现场",
        t0: ev.t0, desc: ev.desc, module: ev.module,
        severity: ev.severity, t1: null, t2: null,
        sourceFile: ev.sourceFile, sourceQuote: ev.sourceQuote,
        sourceQuotes: fullQuote ? [fullQuote] : [],
        pending: false, note: "", mergedCount: 1,
        waitMin: null, slaState: "unknown",
      };
      if (ev.t0 === null) { it.pending = true; appendNote(it, "缺时间待确认"); }
      if (ev.sevDefault) appendNote(it, "默认定级");
      if (ev.promise) appendNote(it, `客户催办线索[${ev.promise}]`);
      if (ev.responded) appendNote(it, "同句含响应线索（时刻缺，未计响应时长）");
      if (ev.resolved) appendNote(it, "同句含恢复线索（时刻缺）");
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
        else appendNote(it, "有响应线索（时刻缺，未计响应时长）");
      } else if (ev.kind === "resolve") {
        if (tm && it.t0 && tm >= it.t0) it.t2 = tm;
        else appendNote(it, "有已恢复线索（时刻缺）");
      } else {
        if (it.t2) {
          it.t2 = null;
          appendNote(it, "状态矛盾待人工确认（解决后仍有问题）");
          it.pending = true;
        } else {
          appendNote(it, "后续记录仍有问题");
        }
      }
    }
  }
  return items;
}

function dedup(items) {
  const merged = new Map();
  const order = [];
  for (const it of items) {
    const key = it.customer + "|" + it.module + "|" + normD(stripModPrefix(it.desc)).slice(0, 10);
    if (!merged.has(key)) { merged.set(key, it); order.push(key); }
    else {
      const base = merged.get(key);
      base.mergedCount += 1;
      if (it.t0 && (!base.t0 || it.t0 < base.t0)) base.t0 = it.t0;
      if (it.t1 && (!base.t1 || it.t1 < base.t1)) base.t1 = it.t1;
      if (it.t2 && (!base.t2 || it.t2 > base.t2)) base.t2 = it.t2;
      if ((SEV_RANK[it.severity] || 2) > (SEV_RANK[base.severity] || 2)) base.severity = it.severity;
      base.pending = base.pending || it.pending;
      for (const q of it.sourceQuotes) {
        if (q && !base.sourceQuotes.includes(q)) base.sourceQuotes.push(q);
      }
      const segs = (base.note + "；" + it.note)
        .split("；")
        .filter((x) => x && !x.startsWith("合并自"));
      const uniq = [...new Set(segs)];
      uniq.push(`合并自${base.mergedCount}条记录`);
      base.note = uniq.join("；");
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

function respMinOf(it) {
  if (it.t0 && it.t1 && it.t1 >= it.t0) return Math.round((it.t1 - it.t0) / 60000);
  return null;
}

function markTimeout(items, asOf, slaHours) {
  for (const it of items) {
    if (!it.t0) {
      it.waitMin = null;
      it.slaState = "unknown";
      continue;
    }
    if (it.t1) {
      it.waitMin = null;
      if ((it.t1 - it.t0) / 3600000 > slaHours) {
        it.slaState = "first_over";
        appendNote(it, `首响超时（SLA${slaHours}h）`);
      } else {
        it.slaState = "met";
      }
    } else if (it.t2) {
      it.waitMin = null;
      it.slaState = "closed_no_t1";
    } else {
      const elapsedMin = Math.max(0, Math.round((asOf - it.t0) / 60000));
      it.waitMin = elapsedMin;
      if (elapsedMin / 60 > slaHours) {
        it.slaState = "timeout";
        appendNote(it, `响应超时（超SLA${slaHours}h）`);
      } else {
        it.slaState = "ok_window";
      }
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

function pctStr(num, den) {
  if (!den) return "—";
  return Math.round((num / den) * 100) + "%";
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
      total: its.length,
      closed,
      closed_rate: pctStr(closed, its.length),
      median_resp_min: resp.length ? String(Math.round(resp[Math.floor(resp.length / 2)])) : "缺记录",
      pending: its.filter((i) => i.pending).length,
    };
  }
  return stats;
}

function aggregateModules(items) {
  const byMod = new Map();
  for (const it of items) {
    if (!byMod.has(it.module)) byMod.set(it.module, []);
    byMod.get(it.module).push(it);
  }
  const totalAll = items.length;
  const ordered = [...byMod.entries()].sort((a, b) => {
    if (b[1].length !== a[1].length) return b[1].length - a[1].length;
    return a[0] < b[0] ? -1 : (a[0] > b[0] ? 1 : 0);
  });
  const stats = {};
  for (const [mod, its] of ordered) {
    const closed = its.filter((i) => statusOf(i) === "已闭环").length;
    const timeout = its.filter((i) => i.note.includes("响应超时") || i.note.includes("首响超时")).length;
    stats[mod] = {
      total: its.length,
      share_pct: totalAll ? pctStr(its.length, totalAll) : "0%",
      closed,
      closed_rate: pctStr(closed, its.length),
      pending: its.filter((i) => i.pending).length,
      high_sev: its.filter((i) => i.severity === "高").length,
      timeout,
    };
  }
  return stats;
}

function runPipelineFiles(files, asOf, slaHours) {
  asOf = asOf || new Date();
  slaHours = slaHours === undefined ? 1 : slaHours;
  const gate = { rejected: [], contradictions: [], orphans: [], skipped: [] };
  const rawItems = [];
  const fileEvents = [];
  for (const f of files) {
    const headerCust = f.text.match(/^\s*客户[:：]\s*(.+?)\s*$/m);
    const customer = headerCust ? headerCust[1].trim() : "未知客户(待补)";
    const headerType = f.text.match(/^\s*类型[:：]\s*(.+?)\s*$/m);
    const issueType = (headerType && headerType[1].includes("内部测试"))
      || customer.includes("内部测试")
      || (f.file && f.file.includes("内部测试"))
      ? "内部测试" : "客户现场";
    const events = extract(f.text, f.file, gate);
    for (const ev of events) fileEvents.push(ev);
    rawItems.push(...assemble(events, customer, gate, issueType));
  }
  const allItems = dedup(rawItems);
  allItems.forEach((it, i) => { it.iid = "P" + String(i + 1).padStart(3, "0"); it.status = statusOf(it); });
  for (const it of allItems) {
    if (it.note.includes("状态矛盾")) { gate.contradictions.push(it.iid); it.pending = true; }
  }
  markTimeout(allItems, asOf, slaHours);
  const items = gateCheck(allItems, gate);
  const eventCounts = { problem: 0, resp: 0, resolve: 0, bad_again: 0 };
  for (const ev of fileEvents) eventCounts[ev.kind]++;
  const exitCode = gate.rejected.length || gate.contradictions.length ? 2 : 0;
  return {
    items,
    gate,
    events: fileEvents,
    eventCounts,
    stats: aggregate(items),
    moduleStats: aggregateModules(items),
    exitCode,
  };
}

function runPipeline(text, sourceFile, asOf, slaHours) {
  return runPipelineFiles([{ text, file: sourceFile || "input.md" }], asOf, slaHours);
}

function serialize(result) {
  const items = result.items.map((it) => ({
    iid: it.iid,
    customer: it.customer,
    issue_type: it.issueType,
    t0: fmtHM(it.t0),
    t1: fmtHM(it.t1),
    t2: fmtHM(it.t2),
    resp_min: respMinOf(it),
    wait_min: it.waitMin,
    sla_state: it.slaState || "unknown",
    module: it.module,
    severity: it.severity,
    status: statusOf(it),
    pending: it.pending,
    note: it.note,
    merged: it.mergedCount,
    desc: it.desc,
    file: it.sourceFile,
    quote: it.sourceQuote,
    quotes: it.sourceQuotes,
  }));
  const A = result.items;
  const alerts = {
    timeout: A.filter((i) => i.note.includes("响应超时")).map((i) => i.iid),
    first_over: A.filter((i) => i.note.includes("首响超时")).map((i) => i.iid),
    contradiction: A.filter((i) => i.note.includes("状态矛盾")).map((i) => i.iid),
    pending: A.filter((i) => i.pending && !i.note.includes("状态矛盾")).map((i) => i.iid),
  };
  return {
    items,
    alerts,
    weekly: result.stats,
    moduleStats: result.moduleStats,
    gate: result.gate,
    exit: result.exitCode,
    eventCounts: result.eventCounts,
  };
}

function aggregateSerialized(items) {
  const byCust = new Map();
  for (const it of items) {
    if (!byCust.has(it.customer)) byCust.set(it.customer, []);
    byCust.get(it.customer).push(it);
  }
  const stats = {};
  for (const [cust, its] of byCust) {
    const closed = its.filter((i) => i.status === "已闭环").length;
    const resp = its.filter((i) => i.resp_min !== null && i.resp_min !== undefined)
      .map((i) => i.resp_min).sort((a, b) => a - b);
    stats[cust] = {
      total: its.length,
      closed,
      closed_rate: pctStr(closed, its.length),
      median_resp_min: resp.length ? String(Math.round(resp[Math.floor(resp.length / 2)])) : "缺记录",
      pending: its.filter((i) => i.pending).length,
    };
  }
  return stats;
}

function aggregateModulesSerialized(items) {
  const byMod = new Map();
  for (const it of items) {
    if (!byMod.has(it.module)) byMod.set(it.module, []);
    byMod.get(it.module).push(it);
  }
  const totalAll = items.length;
  const ordered = [...byMod.entries()].sort((a, b) => {
    if (b[1].length !== a[1].length) return b[1].length - a[1].length;
    return a[0] < b[0] ? -1 : (a[0] > b[0] ? 1 : 0);
  });
  const stats = {};
  for (const [mod, its] of ordered) {
    const closed = its.filter((i) => i.status === "已闭环").length;
    const timeout = its.filter((i) => (i.note || "").includes("响应超时") || (i.note || "").includes("首响超时")).length;
    stats[mod] = {
      total: its.length,
      share_pct: totalAll ? pctStr(its.length, totalAll) : "0%",
      closed,
      closed_rate: pctStr(closed, its.length),
      pending: its.filter((i) => i.pending).length,
      high_sev: its.filter((i) => i.severity === "高").length,
      timeout,
    };
  }
  return stats;
}

function buildHandoffTicket(it) {
  const t0 = it.t0 || "缺记录";
  const t1 = it.t1 || "未记录";
  const t2 = it.t2 || "未闭环";
  const resp = (it.resp_min !== null && it.resp_min !== undefined) ? (it.resp_min + " 分钟") : "待补时刻";
  const quotes = (it.quotes && it.quotes.length) ? it.quotes : (it.quote ? [it.file + "：" + it.quote] : []);
  const lines = [
    "【问题转交单】" + it.iid + "（" + (it.issue_type || "客户现场") + "）",
    "- 客户/来源：" + it.customer,
    "- 所属模块：" + it.module + "｜严重度：" + it.severity + "｜当前状态：" + it.status + (it.reviewed ? "（含人工核定）" : ""),
    "- 时间线：提出 " + t0 + " ｜ 首响 " + t1 + "（耗时 " + resp + "）｜ 闭环 " + t2,
    "- 合并次数：" + (it.merged || 1) + " 条记录",
    "- 现象描述：" + it.desc,
  ];
  if (it.note) lines.push("- 异常/风险提示：" + it.note);
  lines.push("- 原文溯源：");
  for (const q of quotes) lines.push("  * " + q);
  return lines.join("\n");
}

if (typeof module !== "undefined" && module.exports) {
  module.exports = {
    runPipeline, runPipelineFiles, serialize, aggregate, aggregateModules,
    aggregateSerialized, aggregateModulesSerialized, buildHandoffTicket, statusOf,
  };
}
if (typeof window !== "undefined") {
  window.LedgerEngine = {
    runPipeline, runPipelineFiles, serialize, aggregate, aggregateModules,
    aggregateSerialized, aggregateModulesSerialized, buildHandoffTicket, statusOf,
  };
}
